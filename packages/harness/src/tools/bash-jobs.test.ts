import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBashToolDefinition } from '@mariozechner/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  backgroundedText,
  createJobBashOperations,
  finishedNotice,
  JOB_TOOL_NAMES,
  type JobProbe,
  JobRegistry,
  jobToolDefinitions,
  looksLikePrompt,
  parseListeners,
  runJobAction,
  stopJobById,
  typeIntoJob,
  withJobs,
} from './bash-jobs';
import { buildCli, resolveCli } from './tool-cli';

const FAST = {
  lookEveryMs: 80,
  serverQuietMs: 250,
  promptQuietMs: 250,
  idleQuietMs: 500,
  askedSettleMs: 250,
  inputEchoMs: 250,
  stopGraceMs: 300,
};

/** A probe that sees every job as idle (CPU flat), with an optional listener. */
function fakeProbe(reg: () => JobRegistry, listen?: { port: string }): JobProbe {
  return {
    parents: async () => {
      const m = new Map<number, number>();
      for (const j of reg().jobs.values()) if (j.pid !== undefined) m.set(j.pid, process.pid);
      return m;
    },
    cpu: async () => {
      const m = new Map<number, number>();
      for (const j of reg().jobs.values()) if (j.pid !== undefined) m.set(j.pid, 1);
      return m;
    },
    listeners: async () =>
      listen === undefined
        ? []
        : [...reg().jobs.values()]
            .filter((j) => j.pid !== undefined)
            .map((j) => ({ pid: j.pid as number, port: listen.port })),
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'bash-jobs-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function bashWith(reg: JobRegistry, cli = true, own?: (command: string) => boolean) {
  const base = createBashToolDefinition(dir, {
    operations: createJobBashOperations(reg, () => ({ shell: '/bin/bash', args: ['-c'] })),
  });
  return withJobs(base as never, reg, {
    cli: () => cli,
    ...(own !== undefined ? { own } : {}),
  }) as unknown as {
    parameters: { properties: Record<string, unknown> };
    execute: (
      id: string,
      p: Record<string, unknown>,
      signal?: AbortSignal,
      onUpdate?: unknown,
      ctx?: unknown,
    ) => Promise<{ content: { text: string }[]; details?: { backgroundJob?: number } }>;
  };
}

const textOf = (r: { content: { text: string }[] }) => r.content.map((c) => c.text).join('');

describe('a command that finishes in its call', () => {
  it('returns as before and is not a background job', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    const r = await bash.execute('c1', { command: 'echo hello' });
    expect(textOf(r)).toContain('hello');
    expect(reg.list()).toHaveLength(0);
  });

  it('a failing command still fails', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    await expect(bash.execute('c1', { command: 'echo nope; exit 3' })).rejects.toThrow(
      /exited with code 3/,
    );
  });
});

describe('the clock gives control back and the command keeps running', () => {
  it('becomes job 1, keeps printing into its log, and can be stopped', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    const r = await bash.execute('c1', {
      command: 'echo start; for i in 1 2 3 4 5 6 7 8 9 10; do echo tick $i; sleep 0.2; done',
      timeout: 0.5,
    });
    const text = textOf(r);
    expect(r.details?.backgroundJob).toBe(1);
    expect(text).toContain('start');
    expect(text).toContain('background job 1, still running');
    expect(text).toContain('`job stop 1`');
    const [job] = reg.list();
    expect(job?.state).toBe('running');
    expect(job?.reason).toBe('clock');
    await new Promise((res) => setTimeout(res, 500));
    const out = await runJobAction(reg, 'output', { id: 1 }, undefined);
    expect(out).toMatch(/tick \d/);
    expect(await stopJobById(reg, 1)).toBe(true);
    expect(reg.get(1)?.state).toBe('stopped');
    const log = path.join(dir, '.logs', 'echo-1.log');
    expect(existsSync(log)).toBe(true);
    expect(readFileSync(log, 'utf8')).toContain('start');
  });
});

describe('a question at a prompt', () => {
  it('is handed back as waiting for input, and an answer reaches it', async () => {
    let reg = new JobRegistry({ timings: FAST });
    reg = new JobRegistry({ timings: FAST, probe: fakeProbe(() => reg) });
    const bash = bashWith(reg);
    const r = await bash.execute('c1', {
      command: 'printf "Proceed? [y/N] "; read answer; echo "got $answer"',
    });
    expect(reg.get(1)?.reason).toBe('prompt');
    expect(textOf(r)).toContain('waiting for an answer');
    expect(textOf(r)).toContain('`job input 1 "y"`');
    const back = await runJobAction(reg, 'input', { id: 1, text: 'y' }, undefined);
    expect(back).toContain('got y');
    expect(reg.get(1)?.state).toBe('done');
  });

  it('is not judged while the command is working (CPU climbing)', async () => {
    let reg = new JobRegistry({ timings: FAST });
    let cpu = 0;
    reg = new JobRegistry({
      timings: FAST,
      probe: {
        ...fakeProbe(() => reg),
        cpu: async () => {
          cpu += 1;
          const m = new Map<number, number>();
          for (const j of reg.jobs.values()) if (j.pid !== undefined) m.set(j.pid, cpu);
          return m;
        },
      },
    });
    const bash = bashWith(reg);
    const r = await bash.execute('c1', { command: 'printf "working: "; sleep 0.8; echo done' });
    expect(textOf(r)).toContain('done');
    expect(reg.list()).toHaveLength(0);
  });
});

describe('a command stuck reading input, with no prompt', () => {
  it('is handed back as idle, and typed text reaches it', async () => {
    let reg = new JobRegistry({ timings: FAST });
    reg = new JobRegistry({ timings: FAST, probe: fakeProbe(() => reg) });
    const bash = bashWith(reg);
    const r = await bash.execute('c1', { command: 'cat' });
    expect(reg.get(1)?.reason).toBe('idle');
    expect(textOf(r)).toContain('may be waiting for input, or stuck');
    const back = await runJobAction(reg, 'input', { id: 1, text: 'hello there' }, undefined);
    expect(back).toContain('hello there');
    await stopJobById(reg, 1);
  });
});

describe('one of our own commands waiting for memory', () => {
  // MEASURED 2026-11-29: `3d generate` held for memory kept the model in its
  // call, or showed "nothing new" in the background, for ten minutes.
  it('is handed back at once with the reason, and keeps running', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg, true, (c) => c.includes('waiting-tool'));
    const r = await bash.execute('c1', {
      command:
        'echo waiting-tool >/dev/null; echo "Waiting for memory — needs about 8.3 GB and only 5.1 GB is available."; sleep 5',
    });
    expect(reg.get(1)?.reason).toBe('waiting');
    const text = textOf(r);
    expect(text).toContain('Waiting for memory — needs about 8.3 GB');
    expect(text).toContain('It is waiting for memory and starts by itself when there is room');
    expect(text).toContain('background job 1, still running');
    expect(reg.get(1)?.state).toBe('running');
    await stopJobById(reg, 1);
  });

  it('a command of the person’s own that prints the same words is left alone', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg, true, () => false);
    const r = await bash.execute('c1', {
      command: 'echo "Waiting for memory — not ours"; sleep 0.3',
    });
    expect(textOf(r)).toContain('not ours');
    expect(reg.list()).toHaveLength(0);
  });
});

describe('a server', () => {
  it('is kept running as a job instead of being stopped', async () => {
    let reg = new JobRegistry({ timings: FAST });
    reg = new JobRegistry({ timings: FAST, probe: fakeProbe(() => reg, { port: '8080' }) });
    const bash = bashWith(reg);
    const r = await bash.execute('c1', { command: 'echo serving; sleep 5' });
    expect(reg.get(1)?.reason).toBe('server');
    expect(textOf(r)).toContain('listening on port 8080');
    expect(reg.get(1)?.state).toBe('running');
    await stopJobById(reg, 1);
  });
});

describe('the person moves it to the background', () => {
  it('releases the running call at once', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    const pending = bash.execute('call-42', { command: 'sleep 5' });
    await new Promise((res) => setTimeout(res, 150));
    expect(reg.backgroundCall('call-42')).toBe(true);
    const r = await pending;
    expect(textOf(r)).toContain('The person moved it to the background');
    expect(reg.get(1)?.callId).toBe('call-42');
    expect(reg.backgroundCall('call-42')).toBe(false);
    await stopJobById(reg, 1);
  });
});

describe('background: true', () => {
  it('is offered, starts, shows its first output, and becomes a job', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    expect(bash.parameters.properties.background).toBeDefined();
    const r = await bash.execute('c1', {
      command: 'echo up on 3000; sleep 5',
      background: true,
    });
    expect(textOf(r)).toContain('up on 3000');
    expect(reg.get(1)?.reason).toBe('asked');
    await stopJobById(reg, 1);
  });

  it('a command that fails at once is reported, not hidden', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    await expect(
      bash.execute('c1', { command: 'echo bad flag; exit 2', background: true }),
    ).rejects.toThrow(/bad flag[\s\S]*exited with code 2/);
    expect(reg.list()).toHaveLength(0);
  });
});

describe('who stopped it', () => {
  it('the person stopping a job is news for the model; the model stopping it is not', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    await bash.execute('c1', { command: 'sleep 5', timeout: 0.1 });
    await bash.execute('c2', { command: 'sleep 5', timeout: 0.1 });
    await stopJobById(reg, 1); // the person (the panel's Stop)
    await runJobAction(reg, 'stop', { id: 2 }, undefined); // the model
    await new Promise((res) => setTimeout(res, 200));
    const notes = reg.takeNotices();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('Background job 1');
    expect(notes[0]).toContain('was stopped by the person');
  });

  it('the person typing does not use up what the model has not read', async () => {
    let reg = new JobRegistry({ timings: FAST });
    reg = new JobRegistry({ timings: FAST, probe: fakeProbe(() => reg) });
    const bash = bashWith(reg);
    await bash.execute('c1', { command: 'cat' });
    expect(typeIntoJob(reg, 1, 'from the person')).toBe(true);
    await new Promise((res) => setTimeout(res, 200));
    expect(await runJobAction(reg, 'output', { id: 1 }, undefined)).toContain('from the person');
    await stopJobById(reg, 1);
  });
});

describe('when a background job ends', () => {
  it('leaves a notice for the model', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    await bash.execute('c1', { command: 'sleep 0.6; echo built ok', timeout: 0.2 });
    await new Promise((res) => setTimeout(res, 900));
    expect(reg.get(1)?.state).toBe('done');
    const notes = reg.takeNotices();
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('Background job 1');
    expect(notes[0]).toContain('finished');
    expect(notes[0]).toContain('built ok');
    expect(reg.takeNotices()).toHaveLength(0);
  });
});

describe('the turn is stopped while the command is in the foreground', () => {
  it('stops the command', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    const ac = new AbortController();
    const pending = bash.execute('c1', { command: 'sleep 5' }, ac.signal);
    setTimeout(() => ac.abort(), 100);
    await expect(pending).rejects.toThrow(/aborted/);
    expect(reg.list()).toHaveLength(0);
  });
});

describe('the job tools', () => {
  it('wait returns when the job ends', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    await bash.execute('c1', { command: 'sleep 0.5; echo all done', timeout: 0.1 });
    const out = await runJobAction(reg, 'wait', { id: 1, seconds: 5 }, undefined);
    expect(out).toContain('Job 1 finished');
    expect(out).toContain('all done');
  });

  it('list names each job and an unknown number says which exist', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    await bash.execute('c1', { command: 'sleep 3', timeout: 0.1 });
    expect(await runJobAction(reg, 'list', {}, undefined)).toMatch(/^1 {2}running .* {2}sleep 3/);
    expect(await runJobAction(reg, 'stop', { id: 9 }, undefined)).toContain('The jobs are 1.');
    await stopJobById(reg, 1);
  });

  it('a job belongs to the chat that started it', async () => {
    const reg = new JobRegistry({ timings: FAST });
    const bash = bashWith(reg);
    const ctx = { sessionManager: { getSessionId: () => 'chat-a' } };
    await bash.execute('c1', { command: 'sleep 3', timeout: 0.1 }, undefined, undefined, ctx);
    expect(await runJobAction(reg, 'list', {}, 'chat-b')).toBe('No background jobs.');
    expect(await runJobAction(reg, 'list', {}, 'chat-a')).toContain('sleep 3');
    await stopJobById(reg, 1);
  });

  it('read as `job list|output|input|stop|wait` in CLI mode', () => {
    const reg = new JobRegistry();
    const cli = buildCli(
      [{ name: 'job', summary: 's', tools: [...JOB_TOOL_NAMES] }],
      jobToolDefinitions(reg).map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters as never,
      })),
    );
    expect(resolveCli(cli, ['job', 'input', '3', 'yes', 'please'])).toMatchObject({
      kind: 'call',
      tool: 'job_input',
      args: { id: 3, text: 'yes please' },
    });
    expect(resolveCli(cli, ['job', 'stop', '2'])).toMatchObject({
      tool: 'job_stop',
      args: { id: 2 },
    });
    expect(resolveCli(cli, ['job', 'wait', '2', '--seconds', '20'])).toMatchObject({
      tool: 'job_wait',
      args: { id: 2, seconds: 20 },
    });
    expect(resolveCli(cli, ['job', 'list'])).toMatchObject({ tool: 'job_list' });
  });
});

describe('words', () => {
  it('a prompt is a line with no end that closes like a question', () => {
    expect(looksLikePrompt('Proceed? [y/N] ')).toBe(true);
    expect(looksLikePrompt('Password:')).toBe(true);
    expect(looksLikePrompt('building...\n')).toBe(false);
    expect(looksLikePrompt('50% done')).toBe(false);
  });

  it('schema mode names the tools, CLI mode the commands', () => {
    const j = {
      id: 4,
      callId: 'c',
      command: 'npm run dev',
      state: 'running' as const,
      reason: 'server' as const,
      startedAt: 0,
      cwd: '/x',
      tail: 'ready on :5173',
      port: '5173',
      log: '.logs/npm-4.log',
    };
    expect(backgroundedText(j, true)).toContain('`job stop 4`');
    expect(backgroundedText(j, false)).toContain('job_stop(id: 4)');
    expect(backgroundedText(j, true)).toContain('.logs/npm-4.log');
    expect(finishedNotice({ ...j, state: 'error', exitCode: 1 })).toContain('failed (exit 1)');
  });

  it('lsof output → listeners', () => {
    expect(parseListeners('p12\nn*:8080\np13\nn127.0.0.1:5173\n')).toEqual([
      { pid: 12, port: '8080' },
      { pid: 13, port: '5173' },
    ]);
  });
});
