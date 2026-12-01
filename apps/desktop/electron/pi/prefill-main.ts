/**
 * Main-process wiring for PREDICTIVE PREFILL.
 *
 * `pi:prefill` primes the running llama-server's KV cache with the message the
 * user is composing, BEFORE they press Enter, so the real turn reuses it and
 * first-token latency collapses. Like resume (see resume-main.ts) it talks to the
 * llama-server DIRECTLY (the utility base URL the pi child also uses), NOT through
 * the pi bridge — the separated adapter (@bobble/provider-llamacpp/prefill)
 * fires the same one-token, no-thinking `/v1/chat/completions` warm-up the harness
 * uses on model-load, but carrying the in-progress `[system, tools, …history,
 * draft]`. llama.cpp's default longest-common-prefix reuse does the rest.
 *
 * Fire-and-forget: only ONE prefill runs per sender at a time — a fresh call (or
 * `pi:prefill-abort` when the turn is actually sent) cancels the in-flight one, so
 * a fast typist never stacks requests on the single slot. Gated to trusted app
 * frames like the other model-driving channels.
 */
import { prefillCompletion } from '@bobble/provider-llamacpp/prefill';
import { createIpcEventSender, createLogger } from '@bobble/shared';
import { type IpcMainInvokeEvent, ipcMain, type WebContents } from 'electron';
import { chatActivity } from '../activity/chat-activity';
import { noteMainWork, notePrime } from '../diagnostics/stall-log';
import { getInferenceUtility } from '../inference/llm-main';
import type { AppEventMap } from '../ipc-contract';
import { isTrustedIpcEvent } from '../trusted-senders';
import type { PiInvokeMap } from './contract';
import { endsPrime, primeRefusal } from './prefill-busy';

const log = createLogger('desktop:pi-prefill');
const events = createIpcEventSender<AppEventMap>();

/** Messages, pictures and MB a prime carries — string lengths summed, nothing copied. */
function primeSize(messages: readonly unknown[]): {
  messages: number;
  pictures: number;
  mb: number;
} {
  let chars = 0;
  let pictures = 0;
  const walk = (v: unknown, depth: number): void => {
    if (typeof v === 'string') {
      chars += v.length;
      if (v.startsWith('data:image/')) pictures += 1;
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
    } else if (v !== null && typeof v === 'object' && depth < 8) {
      const o = v as Record<string, unknown>;
      if (o.type === 'image' && typeof o.data === 'string') pictures += 1;
      for (const x of Object.values(o)) walk(x, depth + 1);
    }
  };
  walk(messages, 0);
  return { messages: messages.length, pictures, mb: +(chars / 1e6).toFixed(1) };
}

/** Register the predictive-prefill channels (guarded like the other pi channels). */
export function registerPrefillIpc(): void {
  /** In-flight prefill per sender (WebContents id) — aborted on a new prefill or
   * an explicit `pi:prefill-abort` (the turn was sent). */
  const controllers = new Map<number, AbortController>();
  /** Windows whose prime was refused because the model was in use — told when
   * it is free again, so they prime then (prefill-busy.ts). */
  const refused = new Map<number, WebContents>();

  /*
   * A RUN STARTING ENDS A PRIME, AND A RUN ENDING INVITES ONE. A prime that
   * started on a free model is cancelled the moment a run takes it (it would
   * hold the run's first request behind it, then be overwritten by it), and a
   * window that was turned away hears when the model is free.
   */
  chatActivity.onChange((snap) => {
    if (snap.busy) {
      if (!endsPrime(snap.active)) return;
      for (const [wcId, controller] of controllers) {
        controller.abort();
        controllers.delete(wcId);
      }
      return;
    }
    for (const wc of refused.values()) {
      if (!wc.isDestroyed()) events.send(wc, 'pi:prefill-ready', undefined);
    }
    refused.clear();
  });

  const guard = (event: IpcMainInvokeEvent, channel: string): void => {
    if (!isTrustedIpcEvent(event)) {
      log.warn('rejected prefill invoke from untrusted sender', {
        channel,
        wcId: event.sender.id,
      });
      throw new Error(`[pi] rejected "${channel}": untrusted sender`);
    }
  };

  ipcMain.handle('pi:prefill', async (event, req: PiInvokeMap['pi:prefill']['request']) => {
    guard(event, 'pi:prefill');
    const utility = getInferenceUtility();
    // No server yet ⇒ nothing to prime. Not an error — the caller ignores it.
    if (utility === null) return { success: false, error: 'no local model server is running' };
    const wcId = event.sender.id;
    /* Not while anything else holds the model: it would only queue behind it. */
    const busy = primeRefusal(chatActivity.snapshot().active);
    if (busy !== null) {
      refused.set(wcId, event.sender);
      return { success: false, busy: true, error: busy };
    }
    // One prefill at a time per window: cancel any prior in-flight one so a fast
    // typist can't queue requests behind each other on the single slot.
    controllers.get(wcId)?.abort();
    const controller = new AbortController();
    controllers.set(wcId, controller);
    // What this prime carries, for the stall log (pictures dominate its size).
    const size = primeSize(req.messages);
    const at = Date.now();
    const t0 = performance.now();
    try {
      const sending = prefillCompletion({
        baseUrl: utility.baseUrl,
        model: utility.model,
        messages: req.messages,
        ...(req.tools !== undefined ? { tools: req.tools } : {}),
        signal: controller.signal,
      });
      const blockMs = performance.now() - t0;
      noteMainWork({ what: 'pi:prefill build', at, blockMs, info: size });
      notePrime({ ...size, blockMs: Math.round(blockMs) });
      const result = await sending;
      return {
        success: true,
        aborted: result.aborted,
        ...(result.promptN !== undefined ? { promptN: result.promptN } : {}),
        // The server's own prompt-reading rate, passed through so the renderer
        // can say "about 18s" from a measurement instead of a guess.
        ...(result.processedN !== undefined ? { processedN: result.processedN } : {}),
        ...(result.processedMs !== undefined ? { processedMs: result.processedMs } : {}),
      };
    } catch (error) {
      // A real failure (server hiccup) — non-fatal by design; the send path still
      // works, it just pays the full prefill. Surface a clean string, no throw.
      return { success: false, error: String(error instanceof Error ? error.message : error) };
    } finally {
      if (controllers.get(wcId) === controller) controllers.delete(wcId);
    }
  });

  ipcMain.handle('pi:prefill-abort', (event) => {
    guard(event, 'pi:prefill-abort');
    const controller = controllers.get(event.sender.id);
    if (controller === undefined) return { ok: false };
    controller.abort();
    return { ok: true };
  });
}
