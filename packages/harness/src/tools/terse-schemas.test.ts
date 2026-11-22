import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { terseTools } from './terse-schemas.js';

const LIVE = [
  {
    type: 'function',
    function: {
      name: 'edit',
      description:
        'Edit a single file using exact text replacement. Every edits[].oldText must match …',
      parameters: {
        type: 'object',
        required: ['path', 'edits'],
        properties: {
          path: { type: 'string', description: 'Path to the file to edit (relative or absolute)' },
          edits: {
            type: 'array',
            description: 'One or more targeted replacements …',
            items: {
              type: 'object',
              required: ['oldText', 'newText'],
              properties: {
                oldText: {
                  type: 'string',
                  description: 'Exact text for one targeted replacement …',
                },
                newText: { type: 'string', description: 'Replacement text …' },
              },
            },
          },
        },
      },
    },
  },
  { type: 'function', function: { name: 'see', description: 'kept', parameters: {} } },
];

describe('terseTools', () => {
  it('shortens the words and keeps the shape', () => {
    const [edit, see] = terseTools(LIVE) as typeof LIVE;
    expect(edit?.function.description).toMatch(/^Replace exact text/);
    // biome-ignore lint/suspicious/noExplicitAny: walking a JSON schema in a test.
    const p = edit?.function.parameters as any;
    expect(p.required).toEqual(['path', 'edits']);
    expect(p.properties.path).toEqual({ type: 'string', description: 'File path' });
    expect(p.properties.edits.items.required).toEqual(['oldText', 'newText']);
    expect(p.properties.edits.items.properties.oldText.description).toBe(
      'Exact text now in the file',
    );
    expect(see).toEqual(LIVE[1]);
  });
  it('cuts the measured live schemas by close to half (3,137 → 1,674 chars)', () => {
    const f = '../../deliverables/session-2026-11-22/baseline-prompt/tools.json';
    let live: unknown[];
    try {
      live = JSON.parse(readFileSync(f, 'utf8'));
    } catch {
      return; // the measurement file is local to this machine
    }
    const before = JSON.stringify(live).length;
    const after = JSON.stringify(terseTools(live)).length;
    expect(after).toBeLessThan(before * 0.6);
  });
});

describe('terseToolDefs', () => {
  it('is idempotent, so every caller can apply it', async () => {
    const { terseToolDefs } = await import('./terse-schemas.js');
    const defs = [
      {
        name: 'bash',
        description: 'Execute a bash command in the current working directory. Returns stdout …',
        parameters: {
          type: 'object',
          properties: { command: { type: 'string', description: 'Bash command to execute' } },
        },
      },
    ];
    const once = terseToolDefs(defs);
    expect(terseToolDefs(once)).toEqual(once);
    expect(once[0]?.description).toBe('Run a shell command in the working folder.');
  });
});
