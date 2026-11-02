/**
 * Before a turn: is this a question for the health model? If so, look it up and
 * leave the route for the provider (shared turn-route.ts). If anything fails, or
 * the model is not on this Mac, there is no route and the chat's own model answers
 * with the harness's note, as it did before there was one.
 */
import { medicalTopic, setTurnRoute } from '@bobble/shared';
import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';
import type { GenBridge } from '../gen-bridge-client.js';
import { GEN_AGENT_ENV, type HealthPrepared } from '../gen-contract.js';
import {
  healthClosing,
  healthOpening,
  healthQuestion,
  healthSystem,
  wantsHealthRoute,
} from './route.js';

/** The last few turns, so "and with alcohol?" means something. Text only. */
const HISTORY_MESSAGES = 4;
const HISTORY_CHARS = 1500;

type Said = { readonly role: 'user' | 'assistant'; readonly content: string };

export function historyOf(entries: readonly unknown[]): Said[] {
  const out: Said[] = [];
  for (const entry of entries) {
    const message = (entry as { type?: string; message?: { role?: string; content?: unknown } })
      .message;
    if (message?.role !== 'user' && message?.role !== 'assistant') continue;
    const text =
      typeof message.content === 'string'
        ? message.content
        : Array.isArray(message.content)
          ? (message.content as { type?: string; text?: string }[])
              .filter((c) => c.type === 'text')
              .map((c) => c.text ?? '')
              .join('\n')
          : '';
    if (text.trim() !== '') out.push({ role: message.role, content: text.slice(0, HISTORY_CHARS) });
  }
  return out.slice(-HISTORY_MESSAGES);
}

export function registerHealthRoute(pi: ExtensionAPI, bridge: GenBridge | null): void {
  // The chat's own pi: a subagent or a corp role has work to do and tools to do it.
  if (bridge === null || process.env[GEN_AGENT_ENV] !== undefined) return;
  /*
   * OFF UNTIL THERE IS A MODEL FOR IT. MEASURED 2026-11-01, MedGemma 1.5 4B at Q6 and LFM3
   * 1.7B at Q8, each answering from the FDA label in front of it: "6 tablets (3600 mg)",
   * "240 mg per tablet", "sleeping pills (opioids)". The user: "pause on medical stuffs
   * we'll tune a model for it later". The chat's model answers until then, with the banner
   * and the note. `BOBBLE_HEALTH_ROUTE=1` brings this back for that work.
   */
  if (process.env.BOBBLE_HEALTH_ROUTE !== '1') return;
  pi.on('before_agent_start', async (event, ctx) => {
    setTurnRoute(null);
    if ((event.images?.length ?? 0) > 0 || !wantsHealthRoute(event.prompt)) return;
    try {
      const r = await bridge.request<HealthPrepared>('prepareHealthAnswer', {
        question: event.prompt,
      });
      if (!r.ready || r.baseUrl === undefined) {
        console.log(`[health] not routed: ${r.why ?? 'unknown'}`);
        return;
      }
      const sources = r.sources ?? [];
      const modelName = r.modelName ?? 'the health model';
      const urgent = medicalTopic(event.prompt).urgent;
      const opening = healthOpening(urgent);
      setTurnRoute({
        forPrompt: event.prompt,
        baseUrl: r.baseUrl,
        modelId: r.modelId ?? 'health',
        window: r.window ?? 16_384,
        system: healthSystem(sources, urgent),
        messages: [
          ...historyOf(ctx.sessionManager.getBranch()),
          { role: 'user', content: healthQuestion(event.prompt, sources) },
        ],
        temperature: 0.2,
        maxTokens: 500,
        ...(opening !== undefined ? { opening } : {}),
        closing: (reply) => healthClosing(reply, sources, modelName),
      });
      console.log(`[health] routed to ${modelName}, ${sources.length} sources`);
    } catch (err) {
      console.log(`[health] not routed: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}
