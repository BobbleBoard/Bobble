/**
 * MODELS ANOTHER COMPUTER SERVES (the start of the Linux port's "use the box from the
 * Mac"): a Linux box on the tailnet runs the model (Strata, llama-server, anything
 * OpenAI-compatible) and this Mac picks it like any other model. Nothing is downloaded
 * or launched here; the supervisor points pi at the box's URL.
 *
 * The list lives in `~/.bobble/remote-models.json`, written by the user (or a later
 * pairing screen, devices-tailscale §4.12), never in the repo, so no address or key is
 * committed:
 *
 *   [{ "id": "flash-next-box", "name": "Qwen3.8 Flash-Next (box)",
 *      "baseUrl": "http://<tailnet address>:8095", "apiKey": "…", "contextWindow": 131072 }]
 *
 * Pure except for reading the file and the reachability probe.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { CatalogFile, CatalogModel } from '@bobble/inference';

export interface RemoteModelEntry {
  readonly id: string;
  readonly name: string;
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly contextWindow?: number;
  readonly vision?: boolean;
}

export const REMOTE_MODEL_PREFIX = 'remote:';

export function remoteModelsFile(home: string = homedir()): string {
  return join(home, '.bobble', 'remote-models.json');
}

/** The entries in the file's text; anything malformed is dropped, never thrown. */
export function parseRemoteModels(text: string): RemoteModelEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: RemoteModelEntry[] = [];
  for (const e of parsed) {
    if (typeof e !== 'object' || e === null) continue;
    const r = e as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id === '' || typeof r.baseUrl !== 'string') continue;
    if (!/^https?:\/\/[^/\s]+/.test(r.baseUrl)) continue;
    out.push({
      id: r.id,
      name: typeof r.name === 'string' && r.name !== '' ? r.name : r.id,
      baseUrl: r.baseUrl,
      ...(typeof r.apiKey === 'string' && r.apiKey !== '' ? { apiKey: r.apiKey } : {}),
      ...(typeof r.contextWindow === 'number' && r.contextWindow > 0
        ? { contextWindow: r.contextWindow }
        : {}),
      ...(r.vision === true ? { vision: true } : {}),
    });
  }
  return out;
}

/** The server's OpenAI base: the address as given, with `/v1` once at the end. */
export function remoteApiBase(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return /\/v1$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

export const REMOTE_FILE: CatalogFile = { name: 'remote', bytes: 0, quant: 'remote' };

/** A remote entry in the catalog's shape, so every list and the picker take it as is. */
export function remoteCatalogModel(e: RemoteModelEntry): CatalogModel {
  return {
    id: `${REMOTE_MODEL_PREFIX}${e.id}`,
    displayName: e.name,
    hfRepo: 'remote',
    files: [REMOTE_FILE],
    license: 'remote',
    minRamGB: 0,
    contextWindow: e.contextWindow ?? 131_072,
    input: e.vision === true ? ['text', 'image'] : ['text'],
    verified: false,
    remote: {
      baseUrl: remoteApiBase(e.baseUrl),
      ...(e.apiKey !== undefined ? { apiKey: e.apiKey } : {}),
    },
  };
}

/** Every remote model in the file, as catalog entries (empty when there is no file). */
export function loadRemoteModels(file: string = remoteModelsFile()): CatalogModel[] {
  try {
    return parseRemoteModels(readFileSync(file, 'utf8')).map(remoteCatalogModel);
  } catch {
    return [];
  }
}

/**
 * Is the box answering, and under which model id? `GET <base>/models` with the key.
 * The error is in words, for the status line: never a raw "fetch failed".
 */
export async function probeRemote(
  model: CatalogModel,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8_000,
): Promise<{ ok: true; servedModelId: string } | { ok: false; error: string }> {
  const remote = model.remote;
  if (remote === undefined) return { ok: false, error: 'not a remote model' };
  try {
    const res = await fetchImpl(`${remote.baseUrl}/models`, {
      headers: remote.apiKey !== undefined ? { Authorization: `Bearer ${remote.apiKey}` } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, error: `${model.displayName}: the box refused the key` };
    }
    if (!res.ok)
      return { ok: false, error: `${model.displayName}: the box answered ${res.status}` };
    const body = (await res.json().catch(() => ({}))) as { data?: { id?: string }[] };
    const id = body.data?.[0]?.id;
    return { ok: true, servedModelId: typeof id === 'string' && id !== '' ? id : model.id };
  } catch {
    return {
      ok: false,
      error: `${model.displayName}: the box is not answering at ${remote.baseUrl.replace(/\/v1$/, '')}. Is it on, on the tailnet, and serving?`,
    };
  }
}
