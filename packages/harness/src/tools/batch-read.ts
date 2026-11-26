/**
 * `read` TAKES SEVERAL FILES IN ONE CALL.
 *
 * The user (2026-11-25): "can the read tool take multiple file inputs, so it can read
 * in batches?" A model looking over a project, or at a contact sheet of frames, read
 * them one call (and one request) at a time.
 *
 * `paths` (a list) sits beside `path`. Each file in it goes through what a single read
 * goes through: the refusals the tool_call hook gives one path (a web address, a folder,
 * a command line), the fenced read itself, then the shaping the tool_result hook gives
 * one result (a binary file as one line, a long document as its outline). Each file's
 * part starts with its own header ("<path> — 84 lines, …, below:" or "— a picture,
 * below."), so the answers are told apart, and pictures come in order after their file.
 * A file that fails is one line naming it, and the rest still come back. One `path` is
 * the tool exactly as before.
 */
import { Type } from '@sinclair/typebox';

/** The most files one call reads; the rest are named, to read in another call. */
export const MAX_BATCH_READ = 20;

type Part = { type: string; text?: string; [k: string]: unknown };
type ReadResult = { content: Part[]; details?: unknown };

export interface BatchReadHooks {
  /** Why this path is not read (a web address, a folder, a command), or null to read it. */
  readonly refuse?: (path: string) => string | null;
  /** The file's answer as the model should get it; the parts unchanged by default. */
  readonly shape?: (path: string, content: Part[]) => Part[];
}

/** The paths a call asks for: `path` first when both are given, each once. Empty for a plain single read. */
export function batchPaths(params: unknown): string[] {
  const p = (params ?? {}) as { path?: unknown; paths?: unknown };
  /* SEVERAL PATHS ON SEPARATE LINES OF `path` ARE A BATCH. MEASURED 2026-11-25
     (Inkling Fast, a motion graphic): it asked for four frames that way and was
     refused ("That path contains a line break"), then read them one call each. */
  const lines =
    typeof p.path === 'string' && /[\r\n]/.test(p.path) && !/<\/?(?:parameter|function|tool_call)\b|<\|/.test(p.path)
      ? p.path
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l !== '')
      : null;
  const multiLine = lines !== null && lines.length >= 2;
  if (!Array.isArray(p.paths) && !multiLine) return [];
  const all = [...(multiLine ? lines : [p.path]), ...(Array.isArray(p.paths) ? p.paths : [])].filter(
    (x): x is string => typeof x === 'string' && x.trim() !== '',
  );
  return [...new Set(all.map((x) => x.trim()))];
}

interface ToolLike {
  name: string;
  description?: string;
  parameters?: unknown;
  execute: (...args: never[]) => Promise<unknown>;
}

/** The read schema with `paths` beside `path`, neither required on its own. */
function withPathsParam(schema: unknown): unknown {
  const s = (schema ?? {}) as { properties?: Record<string, unknown>; required?: unknown };
  const properties = s.properties ?? {};
  const path = properties.path as Record<string, unknown> | undefined;
  return {
    ...s,
    properties: {
      ...properties,
      ...(path !== undefined ? { path: { ...path } } : {}),
      paths: Type.Array(Type.String(), {
        description: 'Several files to read in one call, instead of path',
      }),
    },
    required: Array.isArray(s.required) ? s.required.filter((r) => r !== 'path') : [],
  };
}

/** Wrap the registered `read` so it takes `paths` too. Any other tool is returned as it is. */
export function withBatchRead<T extends ToolLike>(tool: T, hooks: BatchReadHooks = {}): T {
  if (tool.name !== 'read') return tool;
  const base = tool.execute as unknown as (...args: unknown[]) => Promise<ReadResult>;
  return {
    ...tool,
    description: `${tool.description ?? ''} To read several files in one call, give \`paths\`, a list, instead of \`path\`.`.trim(),
    parameters: withPathsParam(tool.parameters),
    async execute(...args: unknown[]) {
      const [id, params, signal, onUpdate, ctx] = args;
      const list = batchPaths(params);
      if (list.length === 0) {
        const p = (params ?? {}) as { path?: unknown };
        if (typeof p.path !== 'string' || p.path.trim() === '') {
          throw new Error('read needs `path` (one file) or `paths` (a list of files).');
        }
        return base(id, params, signal, onUpdate, ctx);
      }
      const asked = list.slice(0, MAX_BATCH_READ);
      const parts: Part[] = [];
      let failed = 0;
      for (const path of asked) {
        if ((signal as AbortSignal | undefined)?.aborted === true) throw new Error('Operation aborted');
        const refusal = hooks.refuse?.(path) ?? null;
        if (refusal !== null) {
          failed += 1;
          parts.push({ type: 'text', text: `${path} — not read: ${refusal}` });
          continue;
        }
        try {
          const r = await base(id, { path }, signal, undefined, ctx);
          const content = Array.isArray(r?.content) ? r.content : [];
          parts.push(...(hooks.shape?.(path, content) ?? content));
        } catch (e) {
          failed += 1;
          parts.push({
            type: 'text',
            text: `${path} — not read: ${e instanceof Error ? e.message : String(e)}`,
          });
        }
      }
      if (list.length > asked.length) {
        const rest = list.slice(asked.length);
        parts.push({
          type: 'text',
          text: `Read the first ${asked.length} of ${list.length}. Not read yet: ${rest.join(', ')}.`,
        });
      }
      const offset = (params as { offset?: unknown; limit?: unknown }) ?? {};
      if (offset.offset !== undefined || offset.limit !== undefined) {
        parts.push({ type: 'text', text: '(offset and limit apply to one `path`; each file above is read from its start.)' });
      }
      if (failed === asked.length) {
        throw new Error(
          parts
            .filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join('\n'),
        );
      }
      return { content: parts, details: undefined };
    },
  } as T;
}
