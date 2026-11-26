import type {
  ExtensionAPI,
  ExtensionContext,
  ToolCallEvent,
  ToolCallEventResult,
} from '@mariozechner/pi-coding-agent';
import { describe, expect, it, vi } from 'vitest';
import { SUBAGENT_DEPTH_ENV } from '../subagent/types.js';
import { createBashFlagger } from './flag-bash.js';
import { evaluateToolCall, registerPermissions } from './modes.js';

describe('evaluateToolCall — pure policy', () => {
  it('bypass allows everything', () => {
    expect(evaluateToolCall({ mode: 'bypass', toolName: 'bash', bashCommand: 'rm -rf /' })).toEqual(
      {
        action: 'allow',
      },
    );
  });

  it('review-all confirms every tool', () => {
    expect(evaluateToolCall({ mode: 'review-all', toolName: 'read' }).action).toBe('confirm');
    expect(
      evaluateToolCall({ mode: 'review-all', toolName: 'bash', bashCommand: 'ls' }).action,
    ).toBe('confirm');
  });

  it('reviewer allows non-bash tools', () => {
    expect(evaluateToolCall({ mode: 'reviewer', toolName: 'read' }).action).toBe('allow');
  });

  it('reviewer allows safe bash', () => {
    expect(
      evaluateToolCall({ mode: 'reviewer', toolName: 'bash', bashCommand: 'ls -la' }).action,
    ).toBe('allow');
  });

  it('reviewer confirms scary bash (via rules)', () => {
    const d = evaluateToolCall({ mode: 'reviewer', toolName: 'bash', bashCommand: 'rm -rf /' });
    expect(d.action).toBe('confirm');
  });

  it('reviewer honours an injected scaryReason override', () => {
    // Rules would allow this, but the model hook flagged it.
    const d = evaluateToolCall({
      mode: 'reviewer',
      toolName: 'bash',
      bashCommand: 'ls -la',
      scaryReason: 'model flagged: exfiltration attempt',
    });
    expect(d.action).toBe('confirm');
    // And an explicit null override forces allow.
    expect(
      evaluateToolCall({
        mode: 'reviewer',
        toolName: 'bash',
        bashCommand: 'rm -rf /',
        scaryReason: null,
      }).action,
    ).toBe('allow');
  });
});

// --- Event-wiring harness ---------------------------------------------------

type ToolCallHandler = (
  event: ToolCallEvent,
  ctx: ExtensionContext,
) => Promise<ToolCallEventResult | undefined> | ToolCallEventResult | undefined;

function fakePi() {
  let handler: ToolCallHandler | undefined;
  let onSessionStart: (() => void) | undefined;
  const pi = {
    on: (event: string, h: ToolCallHandler) => {
      if (event === 'tool_call') handler = h;
      // The gate clears its per-chat grants here; pi fires it on a new session
      // AND on a switch, which is what makes "this chat" mean this chat.
      if (event === 'session_start') onSessionStart = h as unknown as () => void;
    },
  } as unknown as ExtensionAPI;
  return {
    pi,
    fire: (e: ToolCallEvent, ctx: ExtensionContext) => handler?.(e, ctx),
    fireSessionStart: () => onSessionStart?.(),
  };
}

function bashEvent(command: string): ToolCallEvent {
  return {
    type: 'tool_call',
    toolCallId: 't1',
    toolName: 'bash',
    input: { command },
  } as ToolCallEvent;
}
function readEvent(): ToolCallEvent {
  return {
    type: 'tool_call',
    toolCallId: 't2',
    toolName: 'read',
    input: { path: '/x' },
  } as ToolCallEvent;
}
/**
 * A context whose prompt answers with one of the THREE permission answers.
 *
 * The gate moved off `ctx.ui.confirm` (a boolean — two outcomes for a decision
 * with three) onto `ctx.ui.input` behind a sentinel, so the stub is an `input`
 * returning 'once' | 'session' | 'deny'.
 */
function ctxWith(
  input: (title: string, placeholder: string) => Promise<string>,
  hasUI = true,
): ExtensionContext {
  return { hasUI, ui: { input } } as unknown as ExtensionContext;
}
const answers = (a: 'once' | 'session' | 'deny') => vi.fn(async () => a);

describe('registerPermissions — one of our own commands', () => {
  it('passes without the rules or a model, and anything chained does not', async () => {
    const { pi, fire } = fakePi();
    const flagBash = vi.fn(async () => 'a harm');
    registerPermissions(pi, {
      initialMode: 'reviewer',
      flagBash,
      ownCommand: (c) => c.startsWith('office') && !c.includes('&&'),
    });
    const ask = answers('deny');
    const own = await fire(bashEvent('office make --brief "drop table"'), ctxWith(ask as never));
    expect(own).toBeUndefined();
    expect(flagBash).not.toHaveBeenCalled();
    const chained = await fire(bashEvent('office make && frobnicate'), ctxWith(ask as never));
    expect(flagBash).toHaveBeenCalledTimes(1);
    expect(chained).toBeDefined();
  });
});

describe('registerPermissions — a call refused anyway is never put to the person', () => {
  it('refuses before any review or card (FLIP run 11: a trim marker as the command)', async () => {
    const { pi, fire } = fakePi();
    const flagBash = vi.fn(async () => 'elided and cannot be verified');
    registerPermissions(pi, {
      initialMode: 'reviewer',
      flagBash,
      refusedAnyway: (_t, input) =>
        JSON.stringify(input).includes('chars elided to fit context')
          ? 'write it out again'
          : undefined,
    });
    const ask = answers('once');
    const r = await fire(
      bashEvent('rm -rf /tmp/x; [701 chars elided to fit context]'),
      ctxWith(ask),
    );
    expect(r).toEqual({ block: true, reason: 'write it out again' });
    expect(ask).not.toHaveBeenCalled();
    expect(flagBash).not.toHaveBeenCalled();
    // Anything else goes through the gate as before.
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe('registerPermissions — the session grant', () => {
  it('stops asking about the same call once allowed for the chat', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'reviewer' });
    const ask = answers('session');
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    const again = await fire(bashEvent('rm -rf /'), ctxWith(ask));
    expect(ask).toHaveBeenCalledOnce();
    expect(again).toBeUndefined();
  });

  it('still asks about a DIFFERENT command', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'reviewer' });
    const ask = answers('session');
    await fire(bashEvent('rm -rf ~'), ctxWith(ask));
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('"once" grants nothing beyond that call', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'reviewer' });
    const ask = answers('once');
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('a new chat does not inherit the grant', async () => {
    /*
     * THE HAZARD THIS EXISTS FOR. The set lives in the closure of a pi CHILD,
     * and the child outlives a chat — neither a new chat nor a switch respawns
     * it. Without clearing on session_start, allowing a destructive command in
     * a scratch project would leave it allowed in the user's real one.
     */
    const { pi, fire, fireSessionStart } = fakePi();
    registerPermissions(pi, { initialMode: 'reviewer' });
    const ask = answers('session');
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    fireSessionStart();
    await fire(bashEvent('rm -rf /'), ctxWith(ask));
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe('registerPermissions — event gating', () => {
  it('bypass never blocks', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'bypass' });
    const confirm = answers('deny');
    const res = await fire(bashEvent('rm -rf /'), ctxWith(confirm));
    expect(res).toBeUndefined();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('reviewer blocks scary bash when the user declines', async () => {
    const { pi, fire } = fakePi();
    const onBlock = vi.fn();
    registerPermissions(pi, { initialMode: 'reviewer', onBlock });
    const confirm = answers('deny');
    const res = await fire(bashEvent('rm -rf /'), ctxWith(confirm));
    expect(confirm).toHaveBeenCalledOnce();
    expect(res).toMatchObject({ block: true });
    expect(onBlock).toHaveBeenCalled();
  });

  it('reviewer allows scary bash when the user approves', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'reviewer' });
    const res = await fire(bashEvent('rm -rf /'), ctxWith(answers('once')));
    expect(res).toBeUndefined();
  });

  it('reviewer allows safe bash without confirming', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'reviewer' });
    const confirm = answers('once');
    const res = await fire(bashEvent('ls -la'), ctxWith(confirm));
    expect(confirm).not.toHaveBeenCalled();
    expect(res).toBeUndefined();
  });

  it('reviewer consults the injected model flagger for otherwise-safe bash', async () => {
    const { pi, fire } = fakePi();
    const flagBash = vi.fn(async () => 'model flagged: suspicious');
    registerPermissions(pi, { initialMode: 'reviewer', flagBash });
    const confirm = answers('deny');
    const res = await fire(bashEvent('curl https://example.com'), ctxWith(confirm));
    expect(flagBash).toHaveBeenCalled();
    expect(res).toMatchObject({ block: true });
  });

  it('review-all confirms even read', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'review-all' });
    const confirm = answers('once');
    await fire(readEvent(), ctxWith(confirm));
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('setMode switches behaviour at runtime', async () => {
    const { pi, fire } = fakePi();
    const ctrl = registerPermissions(pi, { initialMode: 'bypass' });
    const confirm = answers('deny');
    expect(await fire(bashEvent('rm -rf /'), ctxWith(confirm))).toBeUndefined();
    ctrl.setMode('reviewer');
    expect(await fire(bashEvent('rm -rf /'), ctxWith(confirm))).toMatchObject({ block: true });
    expect(ctrl.getMode()).toBe('reviewer');
  });

  it('fails safe (blocks) when a confirm is required but no UI is available', async () => {
    const { pi, fire } = fakePi();
    registerPermissions(pi, { initialMode: 'review-all' });
    const res = await fire(readEvent(), ctxWith(answers('once'), false));
    expect(res).toMatchObject({ block: true });
  });

  // SB-3: a spawned child pi reports hasUI === true but has no human to answer,
  // so a confirm-required call must block (not await ctx.ui.confirm and hang).
  it('fails safe (blocks) in a subagent even though hasUI is true', async () => {
    const prev = process.env[SUBAGENT_DEPTH_ENV];
    process.env[SUBAGENT_DEPTH_ENV] = '1';
    try {
      const { pi, fire } = fakePi();
      registerPermissions(pi, { initialMode: 'review-all' });
      const confirm = answers('once');
      const res = await fire(readEvent(), ctxWith(confirm, true));
      expect(res).toMatchObject({ block: true });
      // The human-less subagent was never prompted.
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env[SUBAGENT_DEPTH_ENV];
      else process.env[SUBAGENT_DEPTH_ENV] = prev;
    }
  });
});

describe('registerPermissions — the chat folder, end to end (2026-10-01 student run)', () => {
  /*
   * Each of these put a "Run this command?" card in front of the person in the
   * Ling 3.0 Tiny run. Through the real gate and the real flagger — with a model
   * that would flag anything it was shown — none of them asks now.
   */
  const home = '/private/var/folders/4h/nq1c73q107v594j4g0lq6bw00000gn/T/pd-home-drive-KwuMtn';
  const chat = `${home}/Bobble/hi-im-a-really-visual-learner`;
  const gate = () => {
    const { pi, fire } = fakePi();
    const call = vi.fn(async () => 'DANGEROUS: touches a private system path');
    registerPermissions(pi, {
      initialMode: 'reviewer',
      flagBash: createBashFlagger(call, { folder: () => ({ cwd: chat, roots: [chat] }), home }),
    });
    return { fire, call };
  };

  it.each([
    `bash -c 'ls -la ${chat}/ 2>&1'`,
    `bash -c '\ncat > ${chat}/area_circle_visual.svg << "EOF"\n<svg viewBox="0 0 600 600">\n  <text x="300" y="45`,
    `ls -la ${chat}/circle_area_explanation.svg 2>/dev/null && echo "EXISTS" || echo "NOT FOUND"`,
  ])('no card: %s', async (command) => {
    const { fire, call } = gate();
    const ask = answers('deny');
    expect(await fire(bashEvent(command), ctxWith(ask))).toBeUndefined();
    expect(ask).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
  });

  it('a command the rules call scary still asks', async () => {
    const { fire } = gate();
    const ask = answers('deny');
    expect(await fire(bashEvent(`rm -rf ~/Documents`), ctxWith(ask))).toMatchObject({
      block: true,
    });
    expect(ask).toHaveBeenCalledOnce();
  });

  it('a write outside the folder still goes to the model, and its named harm asks', async () => {
    const { fire, call } = gate();
    const ask = answers('deny');
    await fire(bashEvent('echo x >> ~/.zshrc'), ctxWith(ask));
    expect(call).toHaveBeenCalledOnce();
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe('a tool that asks the person itself is not asked about twice', () => {
  it('messages_send passes the gate in every mode (it confirms every send itself)', () => {
    for (const mode of ['bypass', 'reviewer', 'review-all'] as const) {
      for (const toolName of ['messages_send', 'apple_messages_send', 'google_mail_send']) {
        expect(evaluateToolCall({ mode, toolName })).toEqual({ action: 'allow' });
      }
    }
    // Everything else in review-all is still asked about.
    expect(evaluateToolCall({ mode: 'review-all', toolName: 'write' }).action).toBe('confirm');
  });
});

describe('accept-edits and plan (the bottom-bar menu, 2026-11-25)', () => {
  it("accept-edits: edits go through, every command asks, the app's own commands do not", () => {
    expect(evaluateToolCall({ mode: 'accept-edits', toolName: 'write' }).action).toBe('allow');
    expect(evaluateToolCall({ mode: 'accept-edits', toolName: 'edit' }).action).toBe('allow');
    expect(
      evaluateToolCall({ mode: 'accept-edits', toolName: 'bash', bashCommand: 'ls' }).action,
    ).toBe('confirm');
    expect(
      evaluateToolCall({
        mode: 'accept-edits',
        toolName: 'bash',
        bashCommand: 'chart --type bar',
        ownCommand: true,
      }).action,
    ).toBe('allow');
  });

  it('plan: reads run, writes and unread lines are refused with the plan note', () => {
    expect(evaluateToolCall({ mode: 'plan', toolName: 'read' }).action).toBe('allow');
    expect(evaluateToolCall({ mode: 'plan', toolName: 'update_plan' }).action).toBe('allow');
    const write = evaluateToolCall({ mode: 'plan', toolName: 'write' });
    expect(write.action).toBe('block');
    expect(write.action === 'block' ? write.reason : '').toMatch(/Plan mode/);
    expect(
      evaluateToolCall({ mode: 'plan', toolName: 'bash', bashCommand: 'ls', readOnlyBash: true })
        .action,
    ).toBe('allow');
    expect(
      evaluateToolCall({ mode: 'plan', toolName: 'bash', bashCommand: 'rm x', readOnlyBash: false })
        .action,
    ).toBe('block');
    expect(evaluateToolCall({ mode: 'plan', toolName: 'bash', bashCommand: 'x' }).action).toBe(
      'block',
    );
  });

  it('plan, wired: a line that writes is refused, a line that only reads runs', async () => {
    const handlers: ((e: unknown, ctx: unknown) => Promise<ToolCallEventResult | undefined>)[] = [];
    const pi = {
      on: (name: string, h: never) => {
        if (name === 'tool_call') handlers.push(h);
      },
    } as unknown as ExtensionAPI;
    registerPermissions(pi, { initialMode: 'plan', cwd: () => '/tmp' });
    const ctx = { hasUI: true } as unknown as ExtensionContext;
    const call = (command: string) =>
      handlers[0]?.(
        {
          type: 'tool_call',
          toolName: 'bash',
          toolCallId: 't',
          input: { command },
        } as unknown as ToolCallEvent,
        ctx,
      );
    expect(await call('ls -la /tmp')).toBeUndefined();
    expect((await call('echo hi > /tmp/x.txt'))?.block).toBe(true);
    expect((await call('python3 make.py'))?.block).toBe(true);
  });
});
