/**
 * The sandbox computer without the app: install it, boot it, run commands in it.
 *
 *   jiti packages/vm/scripts/sandbox-dev.ts install <dir> [diskGiB]
 *   jiti packages/vm/scripts/sandbox-dev.ts boot <dir> <shared-folder> [memoryMiB] [cpus]
 *
 * `boot` starts the VM, waits for the agent and the first boot's setup, mounts
 * the shared folder at its own path, then checks what the app relies on:
 * a command runs in the folder and its file shows up on the Mac; the exit code
 * comes back; stdin goes through; a call killed on the Mac (SIGKILL) leaves
 * nothing running in the guest; the guest is Linux arm64. It prints one line per
 * check and stops the VM. Run it under `with-lock heavy` (a VM is heavy).
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { type AgentAddress, agentRequest, agentUp } from '../src/agent-client';
import { parseHelperEvent } from '../src/helper-events';
import { DEFAULT_IMAGE, guestImage } from '../src/image';
import { installGuest, readToken } from '../src/install';
import { agentSocketPath, assignSlots } from '../src/shares';

const here = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(here, '..');
const HELPER = path.join(PKG, 'swift/.build/release/bobble-vm');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
let failures = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${at()} ${what}`);
};

const [cmd, dir, ...rest] = process.argv.slice(2);
if (cmd === undefined || dir === undefined) {
  console.error(
    'usage: sandbox-dev.ts install <dir> [diskGiB] | boot <dir> <shared> [memoryMiB] [cpus]',
  );
  process.exit(2);
}

if (cmd === 'install') {
  const image = guestImage(DEFAULT_IMAGE);
  if (image === undefined) throw new Error('no image');
  let last = '';
  await installGuest(
    {
      dir,
      image,
      sizes: { memoryMiB: 4096, cpus: 4, diskGiB: Number(rest[0] ?? 16) },
      agentSource: readFileSync(path.join(PKG, 'guest/agent.py'), 'utf8'),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    (p) => {
      const line =
        p.step === 'download' && p.total !== undefined
          ? `download ${Math.floor(((p.received ?? 0) / p.total) * 10) * 10}%`
          : p.step;
      if (line !== last) console.log(`${at()} ${line}`);
      last = line;
    },
  );
  console.log(`${at()} installed in ${dir}`);
  process.exit(0);
}

if (cmd === 'boot') {
  const shared = rest[0];
  if (shared === undefined || !existsSync(shared))
    throw new Error('boot needs an existing shared folder');
  // A second folder, shared too: a command in the first must not see it.
  const other = `${shared}-other`;
  spawnSync('mkdir', ['-p', other]);
  writeFileSync(path.join(other, 'secret.txt'), 'another chat\n');
  const shares = assignSlots({}, [shared, other]).slots;
  const token = readToken(dir);
  if (token === null) throw new Error('no token: install first');
  const child = spawn(
    HELPER,
    [
      'run',
      '--dir',
      dir,
      '--memory',
      rest[1] ?? '4096',
      '--cpus',
      rest[2] ?? '4',
      '--agent-socket',
      agentSocketPath(dir),
      ...Object.entries(shares).flatMap(([n, p]) => ['--share', `${n}=${p}`]),
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  let ip: string | null = null;
  let relay: string | null = null;
  let vmpid: number | null = null;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const e = parseHelperEvent(line);
    if (e === null) return;
    if (e.event === 'ip') ip = e.ip;
    if (e.event === 'agent-socket') relay = e.path;
    if (e.event === 'vmpid') vmpid = e.pid;
    console.log(`     ${at()} helper: ${line}`);
  });
  const stop = async () => {
    child.stdin.write('{"op":"stop"}\n');
    await new Promise((r) => child.on('exit', r));
  };
  try {
    for (let i = 0; i < 240 && relay === null; i++) await sleep(500);
    check(relay !== null, `the relay into the agent is open (${relay})`);
    check(vmpid !== null, `the VM's own process is known (${vmpid})`);
    console.log(`     guest address (information only): ${ip}`);
    if (relay === null) throw new Error('no relay');
    const addr: AgentAddress = { socket: relay, token };
    let st = null;
    for (let i = 0; i < 600 && st === null; i++) {
      st = await agentUp(addr);
      if (st === null) await sleep(500);
    }
    check(st !== null, `the agent answers (${JSON.stringify(st)})`);
    let state = st?.cloudInit ?? '';
    let lastSaid = '';
    for (let i = 0; i < 1200 && !/done|error|disabled/.test(state); i++) {
      await sleep(1000);
      state = (await agentUp(addr, 3000))?.cloudInit ?? state;
      if (state !== lastSaid) console.log(`     ${at()} first boot: ${state}`);
      lastSaid = state;
    }
    check(/done/.test(state), `the first boot's setup finished (${state})`);
    // An agent from an older setup gets the bundled one (what the app does at boot).
    const source = readFileSync(path.join(PKG, 'guest/agent.py'), 'utf8');
    const want = createHash('sha256').update(source, 'utf8').digest('hex');
    const had = (await agentUp(addr, 3000))?.agent;
    if (had !== want) {
      let u = await agentRequest<{ ok: boolean; message?: string }>(addr, 'update', {
        source: Buffer.from(source, 'utf8').toString('base64'),
      }).catch((e) => ({ ok: false, message: String(e) }));
      if (!u.ok) {
        // Older than the update op (a dev install): put it in place with a command.
        const put = spawnSync(
          HELPER,
          [
            'exec',
            '-c',
            /* Only the restart goes to the background: a background list's stdin is
               /dev/null, which would install an empty agent. */
            'sudo install -m 755 /dev/stdin /usr/local/lib/bobble/agent.py && { (sleep 0.5; sudo systemctl restart bobble-agent) >/dev/null 2>&1 & }',
          ],
          {
            cwd: '/',
            env: { ...process.env, BOBBLE_VM_SOCKET: relay, BOBBLE_VM_TOKEN: token },
            input: source,
            encoding: 'utf8',
          },
        );
        u = { ok: put.status === 0, message: `by a command (${put.status}) ${put.stderr.trim()}` };
      }
      let now: string | undefined;
      for (let i = 0; i < 60 && now !== want; i++) {
        await sleep(400);
        now = (await agentUp(addr, 1500))?.agent;
      }
      check(
        u.ok && now === want,
        `an older agent takes the bundled one (${had ?? 'none'} → ${now?.slice(0, 12)}; ${u.message ?? 'ok'})`,
      );
    } else {
      console.log('     the agent is already the bundled one');
    }
    const m = await agentRequest<{
      ok: boolean;
      mounted?: string[];
      failed?: string[];
      message?: string;
    }>(addr, 'mounts', { map: shares });
    check(m.ok, `the shared folder is mounted at its own path (${JSON.stringify(m)})`);

    const env = {
      ...process.env,
      BOBBLE_VM_SOCKET: relay,
      BOBBLE_VM_TOKEN: token,
    };
    const exec = (command: string, input?: string) =>
      spawnSync(HELPER, ['exec', '-c', command], {
        cwd: shared,
        env,
        input,
        encoding: 'utf8',
        timeout: 60_000,
      });

    const u = exec('uname -sm; pwd; id -un');
    check(
      u.status === 0 &&
        /Linux aarch64/.test(u.stdout) &&
        u.stdout.includes(shared) &&
        /bobble/.test(u.stdout),
      `a command runs in Linux, in the shared folder, as bobble (${u.stdout.trim().replace(/\n/g, ' | ')})`,
    );
    const stamp = `made-in-vm-${Date.now()}`;
    const w = exec(`echo ${stamp} > from-vm.txt && cat from-vm.txt`);
    const onMac = existsSync(path.join(shared, 'from-vm.txt'))
      ? readFileSync(path.join(shared, 'from-vm.txt'), 'utf8').trim()
      : '';
    check(w.status === 0 && onMac === stamp, `its file is on the Mac (${onMac})`);
    writeFileSync(path.join(shared, 'from-mac.txt'), 'hello from the mac\n');
    const r = exec('cat from-mac.txt');
    check(
      r.stdout.trim() === 'hello from the mac',
      `a file the Mac wrote is in the guest (${r.stdout.trim()})`,
    );
    const e = exec('echo out; echo err >&2; exit 7');
    check(
      e.status === 7 && e.stdout.trim() === 'out' && e.stderr.trim() === 'err',
      `stdout, stderr and the exit code come back (${e.status})`,
    );
    const s = exec('read x; echo "got $x"', 'answer\n');
    check(s.stdout.trim() === 'got answer', `stdin goes through (${s.stdout.trim()})`);
    const iso = exec(
      `cat ${JSON.stringify(path.join(other, 'secret.txt'))} 2>&1; ls /mnt/bobble 2>&1 | head -3`,
    );
    check(
      !iso.stdout.includes('another chat'),
      `a command cannot see another chat's folder (${iso.stdout.trim().replace(/\n/g, ' | ')})`,
    );
    const both = spawnSync(
      HELPER,
      ['exec', '-c', `cat ${JSON.stringify(path.join(other, 'secret.txt'))}`],
      {
        cwd: shared,
        env: { ...env, BOBBLE_VM_ROOTS: JSON.stringify([shared, other]) },
        encoding: 'utf8',
      },
    );
    check(
      both.stdout.trim() === 'another chat',
      `…and can when it is one of its folders (${both.stdout.trim()})`,
    );
    const outside = exec('ls /Users 2>&1; ls ~ | head -3');
    console.log(`     guest view of /Users: ${outside.stdout.trim().replace(/\n/g, ' | ')}`);
    // A call killed on the Mac leaves nothing in the guest.
    const long = spawn(HELPER, ['exec', '-c', 'sleep 300 & sleep 301; echo never'], {
      cwd: shared,
      env,
    });
    await sleep(1500);
    const before = exec('pgrep -c -f "sleep 30[01]" || true').stdout.trim();
    long.kill('SIGKILL');
    await sleep(3500);
    const after = exec('pgrep -c -f "sleep 30[01]" || true').stdout.trim();
    check(
      Number(before) >= 2 && after === '0',
      `a call killed on the Mac ends in the guest (${before} → ${after})`,
    );
    const sp = exec('python3 -c "print(2+2)"; git --version; node --version');
    check(
      sp.status === 0 && sp.stdout.startsWith('4'),
      `tools are there (${sp.stdout.trim().replace(/\n/g, ' | ')})`,
    );
    // The share changes while a command runs (another chat's folder added): the
    // running command's folder keeps working, and the new folder is there after.
    const third = `${shared}-third`;
    spawnSync('mkdir', ['-p', third]);
    writeFileSync(path.join(third, 'hello.txt'), 'third\n');
    const during = spawn(HELPER, ['exec', '-c', 'sleep 4; cat from-mac.txt; ls | wc -l'], {
      cwd: shared,
      env,
    });
    let duringOut = '';
    during.stdout.on('data', (d) => {
      duringOut += String(d);
    });
    await sleep(1000);
    const grow = assignSlots(shares, [shared, other, third]);
    for (const [tag, p] of grow.added)
      child.stdin.write(`${JSON.stringify({ op: 'share', tag, path: p })}\n`);
    await sleep(400);
    const grown = grow.slots;
    const m2 = await agentRequest<{ ok: boolean }>(addr, 'mounts', { map: grown });
    const code = await new Promise<number | null>((r) => during.on('exit', r));
    check(
      code === 0 && duringOut.includes('hello from the mac'),
      `a running command keeps its folder while the share grows (${code}, ${duringOut.trim().replace(/\n/g, ' | ')})`,
    );
    const t3 = spawnSync(HELPER, ['exec', '-c', 'cat hello.txt'], {
      cwd: third,
      env,
      encoding: 'utf8',
    });
    check(
      m2.ok && t3.stdout.trim() === 'third',
      `a folder shared later is there (${t3.stdout.trim()})`,
    );
    const oom = exec(
      'cat /proc/self/oom_score_adj; cat /proc/$(pgrep -o -f bobble/agent.py)/oom_score_adj',
    );
    check(
      oom.stdout.trim().split('\n').join(' ') === '0 -900',
      `the agent stays out of the OOM killer's way, a command does not (${oom.stdout.trim().replace(/\n/g, ' / ')})`,
    );
    const ros = exec('cat /proc/sys/fs/binfmt_misc/rosetta 2>&1 | head -1');
    console.log(`     rosetta for x86-64 programs: ${ros.stdout.trim() || 'not registered'}`);
    const t = Date.now();
    for (let i = 0; i < 5; i++) exec('true');
    console.log(`     ${at()} a command's round trip: ${((Date.now() - t) / 5).toFixed(0)} ms`);
    await bobbleCommands(shared, env);
  } catch (err) {
    check(false, `ran to the end — ${String(err).slice(0, 300)}`);
  } finally {
    await stop();
    console.log(`${at()} stopped`);
  }
  console.log(failures === 0 ? 'sandbox OK' : `sandbox: ${failures} failure(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

/**
 * BOBBLE'S OWN COMMANDS FROM THE GUEST. A stand-in for the harness's tool socket
 * (tool-cli-bridge.ts: one JSON line in — token, argv, cwd — then `{note}` lines
 * and one `{text, isError}`), and shims in a pi-toolcli-… folder as the harness
 * writes them. A command in the guest runs `browser …` and the request reaches
 * the Mac's socket with the token added here, never inside the guest.
 */
async function bobbleCommands(shared: string, base: NodeJS.ProcessEnv): Promise<void> {
  const id = randomBytes(4).toString('hex');
  const shimDir = path.join(tmpdir(), `pi-toolcli-dev-${id}`);
  const sock = path.join(tmpdir(), `pi-toolcli-dev-${id}.sock`);
  const token = randomBytes(16).toString('hex');
  mkdirSync(shimDir, { recursive: true });
  const marker = (name: string) => `# ${name} — a Bobble tool, reachable as a command.`;
  writeFileSync(path.join(shimDir, 'browser'), `#!/bin/sh\n${marker('browser')}\nexit 99\n`, {
    mode: 0o755,
  });
  writeFileSync(
    path.join(shimDir, 'file'),
    `#!/bin/sh\n${marker('file')}\ncase "$1" in\n  read|write|help|-h|--help|"") ;;\n  *) exec "/usr/bin/file" "$@" ;;\nesac\nexit 99\n`,
    { mode: 0o755 },
  );
  writeFileSync(path.join(shimDir, 'open'), '#!/bin/sh\nexec /usr/bin/open "$@"\n', {
    mode: 0o755,
  });
  const seen: Array<{ token?: string; argv?: string[]; cwd?: string }> = [];
  let cancelled = 0;
  const server = net.createServer((c) => {
    let buf = '';
    let answered = false;
    c.on('data', (d) => {
      buf += String(d);
      const nl = buf.indexOf('\n');
      if (nl === -1) return;
      const req = JSON.parse(buf.slice(0, nl)) as { token?: string; argv?: string[]; cwd?: string };
      buf = '';
      seen.push(req);
      if (req.token !== token) {
        answered = true;
        c.end(`${JSON.stringify({ text: 'unauthorized', isError: true })}\n`);
        return;
      }
      const argv = req.argv ?? [];
      if (argv[1] === 'slow') return; // answers never: the guest gives up first
      c.write(`${JSON.stringify({ note: 'working' })}\n`);
      setTimeout(() => {
        answered = true;
        c.end(
          `${JSON.stringify({ text: `ran ${argv.join(' ')} in ${req.cwd}`, isError: argv[1] === 'fail' })}\n`,
        );
      }, 150);
    });
    c.on('close', () => {
      if (!answered) cancelled++;
    });
  });
  await new Promise<void>((r) => server.listen(sock, r));
  const env = {
    ...base,
    PATH: `${shimDir}:${base.PATH ?? ''}`,
    PI_TOOLCLI_SOCK: sock,
    PI_TOOLCLI_TOKEN: token,
  };
  const run = (command: string, timeout = 60_000) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const c = spawn(HELPER, ['exec', '-c', command], { cwd: shared, env });
      let stdout = '';
      let stderr = '';
      c.stdout.on('data', (d) => {
        stdout += String(d);
      });
      c.stderr.on('data', (d) => {
        stderr += String(d);
      });
      const t = setTimeout(() => c.kill('SIGKILL'), timeout);
      c.on('exit', (status) => {
        clearTimeout(t);
        resolve({ status, stdout, stderr });
      });
    });
  try {
    const realShared = spawnSync('realpath', [shared], { encoding: 'utf8' }).stdout.trim();
    const a = await run('browser open https://example.com | tr a-z A-Z; which browser');
    const last = seen.at(-1);
    check(
      a.stdout.includes('WORKING') &&
        a.stdout.includes('RAN BROWSER OPEN HTTPS://EXAMPLE.COM IN') &&
        last?.token === token &&
        last.cwd === realShared &&
        /\/var\/lib\/bobble-cli\/[0-9a-f]+\/browser/.test(a.stdout),
      `a Bobble command in the guest reaches the Mac with its token and folder (${a.stdout.trim().replace(/\n/g, ' | ')}; cwd ${last?.cwd})`,
    );
    const f = await run('browser fail; echo "rc=$?"');
    check(
      /rc=1$/m.test(f.stdout),
      `its error is an exit code of 1 (${f.stdout.trim().replace(/\n/g, ' | ')})`,
    );
    const before = seen.length;
    const g = await run('file read notes.md; file /etc/hostname');
    check(
      seen.length === before + 1 &&
        JSON.stringify(seen.at(-1)?.argv) === '["file","read","notes.md"]' &&
        /ASCII text|empty/.test(g.stdout),
      `a group named like a Unix command keeps the Unix one for other words (${g.stdout.trim().replace(/\n/g, ' | ')})`,
    );
    const o = await run('type open 2>&1 | head -1');
    check(
      !o.stdout.includes('/bobble-cli/'),
      `only Bobble's commands are shimmed (${o.stdout.trim()})`,
    );
    const leak = await run(`env | grep -c -e PI_TOOLCLI -e ${token} || true`);
    check(
      leak.stdout.trim() === '0',
      `the token never enters the guest (${leak.stdout.trim()} lines)`,
    );
    const t0c = Date.now();
    const s = await run('timeout 2 browser slow; echo "rc=$?"');
    await sleep(800);
    check(
      /rc=124/.test(s.stdout) && cancelled >= 1 && Date.now() - t0c < 10_000,
      `a Bobble command stopped in the guest ends its call on the Mac (${s.stdout.trim()}, ${cancelled} ended)`,
    );
    const bare = spawnSync(HELPER, ['exec', '-c', 'browser open x; echo "rc=$?"'], {
      cwd: shared,
      env: base,
      encoding: 'utf8',
    });
    check(
      /rc=127/.test(bare.stdout),
      `without the harness's socket there are none (${bare.stdout.trim()})`,
    );
  } finally {
    server.close();
    rmSync(shimDir, { recursive: true, force: true });
    rmSync(sock, { force: true });
  }
}
