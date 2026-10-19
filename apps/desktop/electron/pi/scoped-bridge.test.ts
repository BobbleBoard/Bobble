import { describe, expect, it } from 'vitest';
import { SCOPED_PI_ARGS, scopedPiBridgeOptions } from './scoped-bridge';

const base = {
  cwd: '/Users/p/Bobble/chat',
  env: { PATH: '/usr/bin', BOBBLE_TOOL_CLI: '1', BOBBLE_FS_FENCE: '1' },
  extensionPaths: ['/app/harness/src/index.ts', '/app/web-tools/src/index.ts'],
  killGraceMs: 1500,
  appRoot: '/app',
};

/*
 * `createChildBridge` and `createScheduledRunBridge` used to spell these
 * options out by hand. The literals below are what they built before the
 * extraction (pi-main.ts at 6eb58aaf); the scoped builder must reproduce them
 * exactly, so the extraction changed nothing a child or a scheduled run sees.
 */
describe('scopedPiBridgeOptions', () => {
  it('builds exactly what createChildBridge built', () => {
    const childEnv = {
      BOBBLE_SUBAGENT_DEPTH: '1',
      BOBBLE_AGENT_ID: 'child-7',
      BOBBLE_SPECIALIST: 'image',
      BOBBLE_TOOL_CLI: '0',
    };
    expect(scopedPiBridgeOptions(base, { env: childEnv })).toEqual({
      cwd: base.cwd,
      env: { ...base.env, ...childEnv },
      noSession: true,
      extensionPaths: base.extensionPaths,
      extraArgs: ['--no-extensions', '--no-skills'],
      killGraceMs: 1500,
      detached: true,
      appRoot: '/app',
    });
  });

  it('builds exactly what createScheduledRunBridge built', () => {
    const env = { BOBBLE_FORBID_TOOLS: 'messages_send' };
    expect(scopedPiBridgeOptions(base, { env })).toEqual({
      cwd: base.cwd,
      env: { ...base.env, ...env },
      noSession: true,
      extensionPaths: base.extensionPaths,
      extraArgs: ['--no-extensions', '--no-skills'],
      killGraceMs: 1500,
      detached: true,
      appRoot: '/app',
    });
  });

  it('lets the scoped help pi bring its own extensions and resume its own session', () => {
    const opts = scopedPiBridgeOptions(base, {
      extensionPaths: ['/app/help-tools/src/index.ts'],
      sessionPath: '/h/.bobble/help/threads/a.jsonl',
    });
    expect(opts.extensionPaths).toEqual(['/app/help-tools/src/index.ts']);
    expect(opts.sessionPath).toBe('/h/.bobble/help/threads/a.jsonl');
    expect(opts.noSession).toBeUndefined();
    expect(opts.env).toEqual(base.env);
  });

  it('never shares its argument arrays with the caller', () => {
    const opts = scopedPiBridgeOptions(base);
    opts.extraArgs?.push('--x');
    opts.extensionPaths?.push('/y');
    expect(SCOPED_PI_ARGS).toEqual(['--no-extensions', '--no-skills']);
    expect(base.extensionPaths).toHaveLength(2);
  });
});
