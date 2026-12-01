/**
 * THE SANDBOX DESKTOP — computer use inside the sandbox computer.
 *
 * The user (2026-11-28): "real computer control eg. computer use, bash, on user's
 * system is not available by default, this can be for UX so that they don't have
 * to give permissions to experience a lot of the app right away". When commands
 * run in the sandbox VM, the model gets a desktop there instead of the Mac's
 * apps: a Linux screen (Xfce, Firefox, a terminal) it can look at and use, with
 * nothing for the person to grant. A program a command starts (`firefox &`)
 * opens on it.
 *
 * One tool, `sandbox_screen`: `screenshot`, or an action at x,y in the last
 * screenshot's pixels, after which it returns the screen again. The first use
 * installs the desktop in the VM (a few minutes, once); the call waits for it.
 * Registered only when the app runs this chat's commands in the VM.
 */
import { type AgentAddress, agentRequest, ensureVmAgent } from '@bobble/vm';
import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';
import { inVm, VM_CONTROL_ENV } from './vm-shell.js';

export const SANDBOX_SCREEN_TOOL = 'sandbox_screen';

const ACTIONS = [
  'screenshot',
  'click',
  'double_click',
  'right_click',
  'move',
  'drag',
  'type',
  'key',
  'scroll',
] as const;
type Action = (typeof ACTIONS)[number];

interface Params {
  action: Action;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  text?: string;
  key?: string;
  amount?: number;
}

interface DesktopStatus {
  ok: boolean;
  installed: boolean;
  running: boolean;
  job: string;
  message?: string;
  width: number;
  height: number;
}

const INSTALL_WAIT_MS = 15 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Up, with its desktop installed and running (installing it the first time). */
async function desktopReady(
  at: AgentAddress,
  signal?: AbortSignal,
): Promise<{ ok: true; status: DesktopStatus } | { ok: false; why: string }> {
  let st = await agentRequest<DesktopStatus>(at, 'desktop-status');
  if (st.installed && st.running) return { ok: true, status: st };
  st = await agentRequest<DesktopStatus>(at, 'desktop-install');
  const until = Date.now() + INSTALL_WAIT_MS;
  while (Date.now() < until && signal?.aborted !== true) {
    if (st.job === 'error')
      return { ok: false, why: `The desktop could not be installed: ${st.message ?? ''}` };
    if (st.installed && st.running) {
      await sleep(2500);
      return { ok: true, status: st };
    }
    await sleep(2000);
    st = await agentRequest<DesktopStatus>(at, 'desktop-status');
  }
  return { ok: false, why: 'The sandbox desktop is still being installed; try again in a minute.' };
}

const toInput = (p: Params): Record<string, unknown> => {
  const action =
    p.action === 'double_click' ? 'double' : p.action === 'right_click' ? 'right' : p.action;
  return {
    action,
    ...(p.x !== undefined ? { x: Math.round(p.x) } : {}),
    ...(p.y !== undefined ? { y: Math.round(p.y) } : {}),
    ...(p.x2 !== undefined ? { x2: Math.round(p.x2) } : {}),
    ...(p.y2 !== undefined ? { y2: Math.round(p.y2) } : {}),
    ...(p.text !== undefined ? { text: p.text } : {}),
    ...(p.key !== undefined ? { key: p.key } : {}),
    ...(p.amount !== undefined ? { amount: Math.round(p.amount) } : {}),
  };
};

/** What is missing for an action, in a sentence, or null. */
/**
 * The windows, in words — what a model without vision has to go on (the default
 * chat model is text-only: MEASURED 2026-11-30, it said "I can't view the
 * screenshot" and spent ten minutes probing windows with xdotool).
 */
export function windowsLine(
  windows: ReadonlyArray<{ title: string; x: number; y: number; w: number; h: number }> | undefined,
  focused: string | undefined,
): string {
  if (windows === undefined) return '';
  /* Nothing but the desktop itself: say how a program opens, at the moment it is
     needed (MEASURED 2026-11-30, Spark 4B: with only the bare desktop on screen it
     clicked the panel blind for ten minutes instead of starting Firefox). */
  const bare = windows.every((w) => /^(Desktop|xfce4-panel|xfdesktop)$/i.test(w.title));
  const start = bare
    ? ' Only the bare desktop is showing: start a program from bash with `&` (`firefox-esr https://example.com &`), then look again.'
    : '';
  if (windows.length === 0) return ` No windows are open.${start}`;
  const list = windows
    .map(
      (w) =>
        `"${w.title}" at ${w.x},${w.y} (${w.w}×${w.h})${w.title === focused ? ', focused' : ''}`,
    )
    .join('; ');
  return ` Windows: ${list}.${start}`;
}

export function missingFor(p: Params): string | null {
  const needsXY = ['click', 'double_click', 'right_click', 'move', 'drag', 'scroll'];
  if (needsXY.includes(p.action) && (p.x === undefined || p.y === undefined)) {
    return `${p.action} needs x and y (pixels of the last screenshot).`;
  }
  if (p.action === 'drag' && (p.x2 === undefined || p.y2 === undefined)) {
    return 'drag needs x2 and y2 (where to let go).';
  }
  if (p.action === 'type' && (p.text ?? '') === '') return 'type needs text.';
  if (p.action === 'key' && (p.key ?? '') === '')
    return 'key needs key, e.g. "ctrl+l" or "Return".';
  return null;
}

export function registerSandboxScreen(pi: ExtensionAPI): void {
  if (!inVm()) return;
  pi.registerTool({
    name: SANDBOX_SCREEN_TOOL,
    label: 'Sandbox desktop',
    description:
      "See and use the sandbox computer's Linux desktop (Firefox, a terminal, files). action: screenshot, " +
      'or click / double_click / right_click / move / drag (x2,y2) / scroll (amount: +down, -up) at x,y in ' +
      'the last screenshot, type (text), key (xdotool names: ctrl+l, Return, alt+F4). Returns the screen after.',
    parameters: Type.Object({
      action: Type.Union(ACTIONS.map((a) => Type.Literal(a))),
      x: Type.Optional(Type.Number()),
      y: Type.Optional(Type.Number()),
      x2: Type.Optional(Type.Number()),
      y2: Type.Optional(Type.Number()),
      text: Type.Optional(Type.String()),
      key: Type.Optional(Type.String()),
      amount: Type.Optional(Type.Number()),
    }),
    async execute(_id, raw, signal) {
      const p = raw as Params;
      const text = (t: string) => ({
        content: [{ type: 'text' as const, text: t }],
        details: undefined,
      });
      const missing = missingFor(p);
      if (missing !== null) return text(missing);
      try {
        const at = await ensureVmAgent(process.env[VM_CONTROL_ENV] as string);
        const ready = await desktopReady(at, signal);
        if (!ready.ok) return text(ready.why);
        if (p.action !== 'screenshot') {
          const r = await agentRequest<{ ok: boolean; message?: string }>(at, 'input', toInput(p));
          if (!r.ok) return text(`That did not work: ${r.message ?? 'no reason given'}.`);
          await sleep(600);
        }
        const shot = await agentRequest<{
          ok: boolean;
          png?: string;
          width?: number;
          height?: number;
          message?: string;
          windows?: ReadonlyArray<{ title: string; x: number; y: number; w: number; h: number }>;
          focused?: string;
        }>(at, 'screenshot', {}, 30_000);
        if (!shot.ok || shot.png === undefined)
          return text(shot.message ?? 'No screenshot came back.');
        return {
          content: [
            {
              type: 'text' as const,
              text: `The sandbox desktop (${shot.width}×${shot.height}) after ${p.action}. x,y are pixels of this picture.${windowsLine(shot.windows, shot.focused)}`,
            },
            { type: 'image' as const, data: shot.png, mimeType: 'image/png' },
          ],
          details: undefined,
        };
      } catch (e) {
        return text(
          `The sandbox computer did not answer: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    },
  });
}
