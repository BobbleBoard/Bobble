/**
 * THE CHAT'S MODEL, AS AN AGENT OUTSIDE pi NEEDS IT.
 *
 * pi's `models.json` (which the app writes for every model it runs, on this Mac or on
 * another computer) already says where each model answers and with what key. An external
 * agent such as Claude Code is pointed at the same server: the model the chat selected
 * (`set_model`), else the one the app is serving now.
 */
import { readFileSync } from 'node:fs';
import type { ChatEndpoint } from './claude-code-bridge';

interface ProviderEntry {
  baseUrl?: string;
  apiKey?: string;
  models?: Array<{ id?: string; contextWindow?: number; maxTokens?: number }>;
}

/** Providers that are a model server an Anthropic-style client can reach, in order. */
const SERVED = ['llamacpp', 'mlx'];

export function chatEndpointFrom(
  modelsJson: string,
  sel: { provider: string; modelId: string } | null,
): ChatEndpoint | null {
  let providers: Record<string, ProviderEntry>;
  try {
    providers =
      (JSON.parse(modelsJson) as { providers?: Record<string, ProviderEntry> }).providers ?? {};
  } catch {
    return null;
  }
  const pick = (name: string, id?: string): ChatEndpoint | null => {
    const p = providers[name];
    if (p === undefined || typeof p.baseUrl !== 'string' || !/^https?:\/\//.test(p.baseUrl))
      return null;
    const m = (p.models ?? []).find((x) => id === undefined || x.id === id) ?? null;
    if (m === null || typeof m.id !== 'string') return null;
    return {
      baseUrl: p.baseUrl.replace(/\/v1\/?$/, '').replace(/\/$/, ''),
      model: m.id,
      apiKey: typeof p.apiKey === 'string' && p.apiKey !== '' ? p.apiKey : 'local',
      contextWindow: m.contextWindow ?? 32_768,
      maxTokens: m.maxTokens ?? 8_192,
    };
  };
  if (sel !== null) {
    const chosen = pick(sel.provider, sel.modelId);
    if (chosen !== null) return chosen;
  }
  for (const name of SERVED) {
    const found = pick(name);
    if (found !== null) return found;
  }
  return null;
}

export function readChatEndpoint(
  modelsFile: string,
  sel: { provider: string; modelId: string } | null,
): ChatEndpoint | null {
  try {
    return chatEndpointFrom(readFileSync(modelsFile, 'utf8'), sel);
  } catch {
    return null;
  }
}
