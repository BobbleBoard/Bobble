/**
 * THE PERMISSION EXPLAINER, MAIN SIDE — one question to the small local model.
 *
 * Local only: it asks the model server already running on this Mac (or the one
 * `PI_DESKTOP_EXPLAINER_BASE_URL` names, e.g. a tiny model kept for side
 * jobs), never anything online. The system prompt holds the permission's facts
 * and nothing else (explain-topic.ts); thinking is switched off and the answer
 * is short, so it comes back in a second or two on a small model.
 *
 * A side request on the chat's own server costs that server's prompt cache for
 * the chat; its RAM cache brings most of it back when the turn goes on (see
 * the prompt-cache notes), and a person reading a permission is not mid-reply.
 */
import { createLogger, type IpcHandlers, registerIpcHandlers } from '@pi-desktop/shared';
import type { IpcMain } from 'electron';
import { getInferenceUtility } from '../inference/llm-main';
import type { ExplainInvokeMap } from './explain-contract';
import { cleanExplanation, explainSystemPrompt } from './explain-topic';

const log = createLogger('explain');

function endpoint(): { baseUrl: string; model: string } | null {
  const base = process.env.PI_DESKTOP_EXPLAINER_BASE_URL;
  if (base !== undefined && base !== '') {
    return { baseUrl: base, model: process.env.PI_DESKTOP_EXPLAINER_MODEL ?? 'explainer' };
  }
  return getInferenceUtility();
}

const handlers: IpcHandlers<ExplainInvokeMap> = {
  'explain:ask': async (req) => {
    const at = endpoint();
    if (at === null) return { ok: false, reason: 'no-model' };
    const history = (req.history ?? []).slice(-4).flatMap((t) => [
      { role: 'user' as const, content: t.question },
      { role: 'assistant' as const, content: t.answer },
    ]);
    try {
      const res = await fetch(`${at.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          model: at.model,
          messages: [
            { role: 'system', content: explainSystemPrompt(req.topic) },
            ...history,
            { role: 'user', content: req.question.slice(0, 500) },
          ],
          temperature: 0.2,
          max_tokens: 260,
          stream: false,
          chat_template_kwargs: { enable_thinking: false },
        }),
      });
      if (!res.ok) {
        log.warn('explainer answered with an error', { status: res.status });
        return { ok: false, reason: 'failed' };
      }
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const answer = cleanExplanation(body.choices?.[0]?.message?.content ?? '');
      return answer === '' ? { ok: false, reason: 'empty' } : { ok: true, answer };
    } catch (error) {
      log.warn('explainer did not answer', { error: String(error) });
      return { ok: false, reason: 'failed' };
    }
  },
};

export function registerExplainIpc(
  ipcMain: IpcMain,
  allowSender: (event: unknown) => boolean,
): void {
  registerIpcHandlers<ExplainInvokeMap>(ipcMain, handlers, { allowSender });
}
