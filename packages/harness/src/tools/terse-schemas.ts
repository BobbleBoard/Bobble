/**
 * THE FOUR TOOL SCHEMAS, IN AS FEW WORDS AS DO THE JOB (minimal prompt only).
 *
 * MEASURED 2026-11-22 off the live request body: read 706, write 453, edit 1281
 * and bash 818 characters — 3,266 in all, more than twice the minimal system
 * prompt (1,322) they ride beside. Their descriptions are pi's, written for a
 * coding agent that reads them once in a long session; on a 4B every word is
 * attention it spends before acting.
 *
 * Only the DESCRIPTIONS change. Names, types, required fields and nesting stay
 * exactly as pi declares them, so every call still validates against the same
 * schema and every write/edit repair downstream sees the same arguments.
 */

const TOOL_TEXT: Readonly<Record<string, string>> = {
  read: 'Read a file: text, or a picture you will see. offset and limit for a long file. Several files: paths.',
  write: 'Write a whole file (folders are made for it).',
  edit: 'Replace exact text in a file. Several changes to one file go in one call; each oldText must appear once.',
  bash: 'Run a shell command in the working folder.',
};

const PARAM_TEXT: Readonly<Record<string, string>> = {
  path: 'File path',
  paths: 'Several file paths, instead of path',
  offset: 'First line, from 1',
  limit: 'How many lines',
  content: 'The whole file',
  command: 'The command',
  timeout: 'Seconds',
  background: 'Return at once, output to a log (servers, watchers)',
  edits: 'The replacements',
  oldText: 'Exact text now in the file',
  newText: 'What replaces it',
};

function terseSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(terseSchema);
  if (schema === null || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === 'properties' && v !== null && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [name, prop] of Object.entries(v as Record<string, unknown>)) {
        const p = terseSchema(prop) as Record<string, unknown>;
        props[name] =
          PARAM_TEXT[name] !== undefined &&
          p !== null &&
          typeof p === 'object' &&
          'description' in p
            ? { ...p, description: PARAM_TEXT[name] }
            : p;
      }
      out[k] = props;
    } else {
      out[k] = terseSchema(v);
    }
  }
  return out;
}

/** The same for pi-shaped definitions ({ name, description, parameters }): the warm-up's and the prefill's. */
export function terseToolDefs<
  T extends { name: string; description?: string; parameters?: unknown },
>(defs: readonly T[]): T[] {
  return defs.map((d) =>
    TOOL_TEXT[d.name] === undefined
      ? d
      : { ...d, description: TOOL_TEXT[d.name], parameters: terseSchema(d.parameters) },
  );
}

/** The request's `tools`, with the four known ones in their short words. */
export function terseTools(tools: readonly unknown[]): unknown[] {
  return tools.map((t) => {
    const fn = (t as { function?: { name?: unknown } } | null)?.function;
    const name = typeof fn?.name === 'string' ? fn.name : '';
    if (TOOL_TEXT[name] === undefined) return t;
    const f = fn as Record<string, unknown>;
    return {
      ...(t as Record<string, unknown>),
      function: { ...f, description: TOOL_TEXT[name], parameters: terseSchema(f.parameters) },
    };
  });
}
