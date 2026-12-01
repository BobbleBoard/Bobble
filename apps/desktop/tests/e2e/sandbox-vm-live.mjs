/**
 * THE SANDBOX COMPUTER, LIVE: a real model, a real pi, the real VM (2026-11-30).
 *
 * The user (2026-11-28): "real sandbox, VM that everything runs in by default,
 * real computer control eg. computer use, bash, on user's system is not available
 * by default". Without INSTALLED it is set up as a person would: the folder
 * chip's "Set up a sandbox computer…", the sheet's Download, the progress (shot
 * at each step) to Ready. With INSTALLED=<a VM folder whose first start
 * finished> that is skipped. Then one chat:
 *
 *   1  where commands run — the model runs `uname`/os-release and the result is
 *      Linux aarch64 / Debian; the folder chip wears the sandbox computer.
 *   2  the folder is shared — the model writes a file with a shell command and
 *      it is on the Mac, in the chat's folder.
 *   3  the desktop — the model opens a page in the sandbox desktop and reads its
 *      heading with `sandbox_screen` (`sandbox screen` with the tool interface on
 *      bash, the default); the Activity tab shows the VM's screen.
 *      (The first use installs the desktop in the VM: minutes. DESKTOP=0 skips.)
 *
 * A MODEL RUN and a VM: HEADED, under the heavy lock.
 *   INSTALLED=<dir> node scripts/with-lock.mjs heavy -- node apps/desktop/tests/e2e/sandbox-vm-live.mjs
 *
 * MODEL (default spark-x2.6-4b) · OUT (shots + report) · DESKTOP=0 to skip turn 3.
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const INSTALLED = process.env.INSTALLED;
const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'sandbox-vm', 'live');
mkdirSync(OUT, { recursive: true });
const TURN_CAP_MS = Number(process.env.TURN_CAP_S ?? 420) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${a.join(' ')}`;
  console.log(line);
  appendFileSync(path.join(OUT, 'run.log'), `${line}\n`);
};
if (INSTALLED !== undefined && !existsSync(path.join(INSTALLED, 'disk.raw'))) {
  console.error(`INSTALLED=${INSTALLED} holds no disk.raw`);
  process.exit(2);
}

const home = probeHome('sandbox-vm-live');
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      userMode: 'power',
      modelSelection: { mode: 'model', modelId: MODEL },
      contextOverrides: { [MODEL]: 32_768 },
      permissionMode: 'bypass',
    },
    null,
    2,
  )}\n`,
);
const vmDir = path.join(home, 'Bobble', 'Sandbox');
if (INSTALLED !== undefined) {
  mkdirSync(path.dirname(vmDir), { recursive: true });
  // An APFS clone: the disk stays sparse (a plain copy writes every byte).
  execFileSync('cp', ['-c', '-R', INSTALLED, vmDir]);
  const rec = JSON.parse(readFileSync(path.join(vmDir, 'sandbox.json'), 'utf8'));
  writeFileSync(
    path.join(vmDir, 'sandbox.json'),
    JSON.stringify({ ...rec, setUp: true, enabled: true }),
  );
}

const { app, page, check, finish } = await launchApp('sandbox-vm-live', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    PI_E2E_HEADED: '1',
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    /* Setup takes 5–12 minutes with nothing typed, which unloads the model, and
       a probe sends faster than anyone types: the first turn then hit the reload
       (HTTP 503, 2026-11-30). This probe is about the sandbox, so the model stays. */
    PI_IDLE_UNLOAD_MS: String(60 * 60_000),
  },
  timeout: 120_000,
});
for (const stream of [app.process().stderr, app.process().stdout]) {
  stream?.on('data', (chunk) => appendFileSync(path.join(OUT, 'main.log'), chunk));
}
const cdp = await page.context().newCDPSession(page);
const png = async (name) => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
};

const turnDone = (k) => {
  const s = window.__pi_store().getState();
  const m = s.messages.slice(k);
  const replied = m.some(
    (x) =>
      x.kind === 'assistant' &&
      (x.errorMessage !== undefined || (x.blocks ?? []).some((b) => (b.text ?? '').length > 0)),
  );
  return (
    replied &&
    !s.messages.some((x) => x.isStreaming) &&
    s.promptInFlight !== true &&
    s.agent?.isStreaming !== true
  );
};
const turnOf = (k) =>
  page.evaluate((from) => {
    const m = window.__pi_store().getState().messages.slice(from);
    const results = new Map();
    for (const x of m) if (x.kind === 'toolResult') results.set(x.toolCallId, x);
    const calls = [];
    for (const x of m) {
      if (x.kind !== 'assistant') continue;
      for (const b of x.blocks ?? []) {
        if (b.type !== 'toolCall') continue;
        const r = results.get(b.id);
        calls.push({
          name: b.name,
          args: JSON.stringify(b.arguments ?? {}).slice(0, 300),
          result: String(r?.text ?? '').slice(0, 800),
          images: (r?.images ?? r?.blocks?.filter?.((c) => c.type === 'image') ?? []).length,
        });
      }
    }
    const text = m
      .filter((x) => x.kind === 'assistant')
      .flatMap((x) => (x.blocks ?? []).filter((b) => b.type === 'text').map((b) => b.text))
      .join('\n');
    const errors = m
      .filter((x) => x.kind === 'assistant' && x.errorMessage)
      .map((x) => x.errorMessage);
    return { calls, text, errors };
  }, k);

async function ask(prompt) {
  const n = await page.evaluate(() => window.__pi_store().getState().messages.length);
  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(prompt);
  await page.keyboard.press('Enter');
  const t0 = Date.now();
  await page
    .waitForFunction(turnDone, n, { timeout: TURN_CAP_MS, polling: 1000 })
    .catch(() => log('turn hit its cap'));
  const turn = await turnOf(n);
  log(`turn (${((Date.now() - t0) / 1000).toFixed(0)}s): ${prompt}`);
  for (const c of turn.calls)
    log(
      `  ${c.name} ${c.args} → ${c.result.replace(/\n/g, ' | ').slice(0, 300)}${c.images ? ` [${c.images} image]` : ''}`,
    );
  log(`  reply: ${turn.text.replace(/\n/g, ' ').slice(0, 400)}`);
  for (const e of turn.errors) log(`  ERROR ${e}`);
  return turn;
}

try {
  await page.waitForSelector('[data-testid="composer-input"]', { timeout: 60_000 });
  if (INSTALLED === undefined) {
    // ── 0: set it up, as a person would ──
    await page.click('[data-testid="composer-folders"]');
    await sleep(400);
    await page.click('[data-testid="composer-folders-vm-setup"]');
    await page.waitForSelector('[data-testid="sandbox-download"]', { timeout: 15_000 });
    await sleep(600);
    await png('0a-sheet');
    const t0 = Date.now();
    await page.click('[data-testid="sandbox-download"]');
    const shotAt = new Set();
    let last = '';
    for (;;) {
      const st = await page.evaluate(() => window.__pi_vm().getState().status);
      const step = st?.install?.step ?? st?.phase;
      if (step !== last) {
        log(`setup: ${st?.line}`);
        last = step;
      }
      const pct = st?.install?.total
        ? Math.floor((st.install.received / st.install.total) * 100)
        : -1;
      const key = step === 'download' ? (pct >= 40 && pct < 70 ? 'download' : '') : step;
      if (key !== '' && !shotAt.has(key)) {
        shotAt.add(key);
        await sleep(300);
        await png(`0b-progress-${key}`);
      }
      if (st?.phase === 'running' || st?.phase === 'error') break;
      if (Date.now() - t0 > 25 * 60_000) break;
      await sleep(1000);
    }
    const st = await page.evaluate(() => window.__pi_vm().getState().status);
    log(`setup took ${((Date.now() - t0) / 1000).toFixed(0)}s: ${st?.phase} ${st?.error ?? ''}`);
    check(
      st?.phase === 'running',
      `set up from the sheet to running (${st?.phase} ${st?.error ?? ''})`,
    );
    await sleep(800);
    await png('0c-ready');
    await page.click('[data-testid="sandbox-done"]').catch(() => undefined);
    // pi is restarted onto the VM when the setup finishes; give it a moment.
    await sleep(4000);
  } else {
    await page.waitForFunction(
      () => window.__pi_vm?.().getState().status?.phase === 'stopped',
      undefined,
      { timeout: 30_000 },
    );
  }
  await sleep(1500);
  const chip = await page.evaluate(() =>
    document.querySelector('[data-testid="composer-folders"]')?.getAttribute('data-vm'),
  );
  check(chip === 'true', 'the folder chip wears the sandbox computer');
  await png('1-ready');

  // ── 1: where commands run ──
  const t1 = await ask(
    'Run `uname -sm` and `head -2 /etc/os-release` in the shell and tell me which operating system the commands ran on.',
  );
  const bash1 = t1.calls.filter((c) => c.name === 'bash');
  check(
    bash1.some((c) => /Linux aarch64/.test(c.result)) && bash1.some((c) => /Debian/.test(c.result)),
    `commands ran in the Linux VM (${bash1.map((c) => c.result.slice(0, 80)).join(' / ')})`,
  );
  check(/linux|debian/i.test(t1.text), 'the reply says Linux');
  await png('2-uname');

  // ── 2: the folder is shared ──
  const t2 = await ask(
    'Using a shell command (echo), create a file named from-sandbox.txt containing the words "made in the sandbox", then cat it.',
  );
  // A chat works in its own folder under ~/Bobble (or a sandbox one); never the VM's disk.
  const found = [path.join(home, 'Bobble'), path.join(home, '.bobble', 'sandbox')]
    .filter((d) => existsSync(d))
    .flatMap((d) =>
      readdirSync(d, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith('from-sandbox.txt') && !f.startsWith('Sandbox/'))
        .map((f) => path.join(d, f)),
    );
  const text = found.length > 0 ? readFileSync(found[0], 'utf8').trim() : '';
  check(
    /made in the sandbox/.test(text),
    `the file is on the Mac in the chat's folder (${found[0] ?? 'missing'}: ${text})`,
  );
  check(
    t2.calls.some((c) => c.name === 'bash'),
    'it was a shell command',
  );
  await png('3-file');

  // ── 3: the desktop ──
  if (process.env.DESKTOP !== '0') {
    const activity = () =>
      page.evaluate(() => {
        const c = window.__pi_canvas?.();
        const tab = c?.getState().tabs.find((t) => t.key === 'pi:activity');
        if (tab !== undefined && c.getState().activeTabId !== tab.id) c.focusTab(tab.id);
        return { kind: tab?.kind, subtitle: tab?.subtitle };
      });
    /* The Activity tab follows the LATEST call, so it is watched while the turn
       runs: the sandbox desktop must be what it shows when the model is on it. */
    // The canvas open beside the chat, as a person watching would have it.
    if ((await page.$('[data-testid="canvas-toggle"]')) !== null) {
      await page.click('[data-testid="canvas-toggle"]');
      await sleep(800);
    }
    let sawDesktop = null;
    let watching = true;
    let sawFrame = false;
    const unavailable = () =>
      page.evaluate(() => document.body.innerText.includes('Live view unavailable'));
    const watcher = (async () => {
      while (watching) {
        const s = await activity().catch(() => ({}));
        const onDesktop = s.kind === 'computer-use' && s.subtitle === 'Sandbox desktop';
        if (onDesktop && sawDesktop === null) {
          sawDesktop = s;
          await png('4a-desktop-waiting');
        }
        // The picture once there is one (the first look installs the desktop: minutes).
        if (onDesktop && !sawFrame && !(await unavailable().catch(() => true))) {
          sawFrame = true;
          await sleep(1500);
          await png('4-desktop-in-canvas');
        }
        await sleep(1000);
      }
    })();
    const t3 = await ask(
      'Use the sandbox desktop to open https://example.com in Firefox, then tell me the big heading on the page.',
    );
    watching = false;
    await watcher;
    // The tool, or its command (`sandbox screen …`) with the tool interface on bash.
    const onScreen = (c) =>
      c.name === 'sandbox_screen' || (c.name === 'bash' && /\bsandbox\s+screen\b/.test(c.args));
    check(
      t3.calls.some(onScreen),
      `it used the sandbox desktop (${t3.calls.map((c) => (c.name === 'bash' ? c.args.slice(12, 60) : c.name)).join(', ')})`,
    );
    check(
      /example domain/i.test(t3.text),
      `it read the page off the screen (${t3.text.slice(0, 120)})`,
    );
    if (!sawFrame) await png('4-desktop-in-canvas');
    const last = await activity();
    check(
      sawDesktop !== null && sawFrame,
      `the Activity tab showed the sandbox desktop's picture while the model used it (tab ${sawDesktop !== null}, picture ${sawFrame}; last: ${last.kind} · ${last.subtitle})`,
    );
  }
} catch (e) {
  check(false, `ran to the end — ${String(e).slice(0, 300)}`);
}
// The guest's console goes with the probe's home: keep it beside the shots.
try {
  copyFileSync(path.join(vmDir, 'console.log'), path.join(OUT, 'guest-console.log'));
} catch {
  /* no VM was started */
}
await finish();
