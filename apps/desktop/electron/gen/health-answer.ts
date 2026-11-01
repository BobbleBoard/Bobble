/**
 * THE HEALTH MODEL'S SERVER, AND THE LOOKUP BEFORE IT ANSWERS.
 *
 * The route itself is gen-tools health/route.ts; the reply streams through the
 * chat's own turn (shared turn-route.ts). Here: the app's llama-server on the
 * health model's GGUF, up on the first health question and gone five minutes after
 * the last, since a follow-up is likely and it holds under 3 GB; the question
 * turned into search terms on that server; and the library on this Mac searched
 * (resources/health-library.json.gz). Nothing about the question leaves the Mac.
 * The chat's own server never hears of it, so its saved prefix stays warm.
 *
 * Not on disk, or not up in time: this says so and the chat's own model answers,
 * with its note and the banner.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { fallbackTerms, HEALTH_TERMS_SYSTEM, parseTerms } from '@bobble/gen-tools/health/route';
import {
  type HealthSource,
  type LibraryDoc,
  searchHealthLibrary,
} from '@bobble/gen-tools/health/sources';
import { ensureEngineFor, getCatalogModel, modelDir } from '@bobble/inference';
import { createLogger } from '@bobble/shared';
import { app } from 'electron';
import { IdleServer } from './idle-server';

const log = createLogger('desktop:health-answer');

export const HEALTH_MODEL_ID = process.env.BOBBLE_HEALTH_MODEL ?? 'medgemma-1.5-4b';
const WINDOW = 16_384;
const IDLE_MS = 5 * 60_000;
const UP_TIMEOUT_MS = 45_000;

export interface HealthPrepared {
  readonly ready: boolean;
  /** Why not, when it is not. */
  readonly why?: string;
  readonly baseUrl?: string;
  readonly modelId?: string;
  readonly modelName?: string;
  readonly window?: number;
  readonly terms?: readonly string[];
  readonly sources?: readonly HealthSource[];
}

function healthGguf(): string | null {
  const model = getCatalogModel(HEALTH_MODEL_ID);
  const quant = process.env.BOBBLE_HEALTH_QUANT;
  const name = (model?.files.find((f) => f.quant === quant) ?? model?.files[0])?.name;
  if (name === undefined) return null;
  const file = path.join(modelDir(HEALTH_MODEL_ID), name);
  return existsSync(file) ? file : null;
}

const server = new IdleServer({
  name: 'the health model',
  idleMs: IDLE_MS,
  upTimeoutMs: UP_TIMEOUT_MS,
  command: async () => ({
    serverPath: (
      await ensureEngineFor(getCatalogModel(HEALTH_MODEL_ID) ?? { displayName: HEALTH_MODEL_ID }, {
        execFileImpl: promisify(execFile),
      })
    ).serverPath,
    args: [
      '-m',
      healthGguf() ?? '',
      '-c',
      String(WINDOW),
      '-ngl',
      '99',
      '--parallel',
      '1',
      '--jinja',
    ],
  }),
});

export const stopHealthServer = (): Promise<void> => server.stop();

/** The model's own short list of search terms; the question's words if it has none. */
async function termsFor(root: string, question: string): Promise<string[]> {
  try {
    const r = await fetch(`${root}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: HEALTH_TERMS_SYSTEM },
          { role: 'user', content: question },
        ],
        temperature: 0,
        max_tokens: 40,
        // With thinking on, the 40 tokens were all thought and no terms came back.
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const terms = parseTerms(j.choices?.[0]?.message?.content ?? '');
    if (terms.length > 0) return terms;
  } catch {
    /* the question's own words, below */
  }
  return fallbackTerms(question);
}

/** The library, read once. In the app's resources, or beside the source in a dev run. */
let library: readonly LibraryDoc[] | null = null;
function healthLibrary(): readonly LibraryDoc[] {
  if (library !== null) return library;
  const file = [
    path.join(process.resourcesPath ?? '', 'health-library.json.gz'),
    path.join(app.getAppPath(), 'resources', 'health-library.json.gz'),
  ].find((f) => existsSync(f));
  if (file === undefined) {
    log.warn('the health library is missing');
    library = [];
    return library;
  }
  library = (JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as { docs: LibraryDoc[] })
    .docs;
  return library;
}

export async function prepareHealthAnswer(question: string): Promise<HealthPrepared> {
  if (healthGguf() === null) return { ready: false, why: 'the health model is not on this Mac' };
  try {
    const root = await server.root();
    const terms = await termsFor(root, question);
    const sources = searchHealthLibrary(healthLibrary(), terms);
    server.touch();
    log.info('health lookup', { terms, sources: sources.length });
    return {
      ready: true,
      baseUrl: `${root}/v1`,
      modelId: HEALTH_MODEL_ID,
      modelName: getCatalogModel(HEALTH_MODEL_ID)?.displayName ?? HEALTH_MODEL_ID,
      window: WINDOW,
      terms,
      sources,
    };
  } catch (err) {
    return { ready: false, why: err instanceof Error ? err.message : String(err) };
  }
}
