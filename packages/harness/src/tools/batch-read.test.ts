import { describe, expect, it, vi } from 'vitest';
import { batchPaths, MAX_BATCH_READ, withBatchRead } from './batch-read.js';

type Part = { type: string; text?: string; data?: string };

/** A read tool that answers like the fenced one: a header, then the body or a picture. */
function fakeRead(files: Record<string, string | 'PICTURE'>) {
  const execute = vi.fn(async (_id: string, params: { path: string }) => {
    const body = files[params.path];
    if (body === undefined) throw new Error(`ENOENT: no such file or directory, access '${params.path}'`);
    if (body === 'PICTURE') {
      return {
        content: [
          { type: 'text', text: `${params.path} — a picture, below.` },
          { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' },
        ],
        details: undefined,
      };
    }
    return { content: [{ type: 'text', text: `${params.path} — 1 line, below:\n${body}` }], details: undefined };
  });
  return {
    name: 'read',
    description: 'Read a file.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'File path' }, offset: { type: 'number' } },
      required: ['path'],
    },
    execute,
  };
}

const run = (tool: { execute: (...a: never[]) => Promise<unknown> }, params: unknown) =>
  (tool.execute as unknown as (...a: unknown[]) => Promise<{ content: Part[] }>)('id', params, undefined, undefined, {});

describe('batch read', () => {
  it('reads every file in one call, each with its own header, pictures after their file', async () => {
    const base = fakeRead({ 'a.ts': 'const a = 1;', 'f0.png': 'PICTURE', 'b.ts': 'const b = 2;' });
    const tool = withBatchRead(base);
    const r = await run(tool, { paths: ['a.ts', 'f0.png', 'b.ts'] });
    expect(r.content.map((p) => p.type)).toEqual(['text', 'text', 'image', 'text']);
    expect(r.content[0]?.text).toContain('a.ts — 1 line, below:');
    expect(r.content[1]?.text).toBe('f0.png — a picture, below.');
    expect(r.content[3]?.text).toContain('const b = 2;');
    expect(base.execute).toHaveBeenCalledTimes(3);
  });

  it('one plain path is the tool exactly as before', async () => {
    const base = fakeRead({ 'a.ts': 'x' });
    const tool = withBatchRead(base);
    await run(tool, { path: 'a.ts', offset: 3 });
    expect(base.execute).toHaveBeenCalledWith('id', { path: 'a.ts', offset: 3 }, undefined, undefined, {});
  });

  it('a missing file is one line, and the rest still come back', async () => {
    const tool = withBatchRead(fakeRead({ 'a.ts': 'x' }));
    const r = await run(tool, { paths: ['nope.ts', 'a.ts'] });
    expect(r.content[0]?.text).toMatch(/^nope\.ts — not read: ENOENT/);
    expect(r.content[1]?.text).toContain('a.ts — 1 line');
  });

  it('every file failing is an error, naming each', async () => {
    const tool = withBatchRead(fakeRead({}));
    await expect(run(tool, { paths: ['x.ts', 'y.ts'] })).rejects.toThrow(/x\.ts — not read[\s\S]*y\.ts — not read/);
  });

  it('asks the refusals and the shaping a single read gets, per file', async () => {
    const tool = withBatchRead(fakeRead({ 'big.md': 'long', 'a.ts': 'x' }), {
      refuse: (p) => (p.startsWith('https://') ? 'that is a web page: use web read' : null),
      shape: (p, content) => (p === 'big.md' ? [{ type: 'text', text: 'big.md — its outline' }] : content),
    });
    const r = await run(tool, { paths: ['https://example.com', 'big.md', 'a.ts'] });
    expect(r.content[0]?.text).toBe('https://example.com — not read: that is a web page: use web read');
    expect(r.content[1]?.text).toBe('big.md — its outline');
    expect(r.content[2]?.text).toContain('a.ts — 1 line');
  });

  it(`reads at most ${MAX_BATCH_READ} and names the rest`, async () => {
    const files = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`f${i}.ts`, 'x']));
    const base = fakeRead(files);
    const r = await run(withBatchRead(base), { paths: Object.keys(files) });
    expect(base.execute).toHaveBeenCalledTimes(MAX_BATCH_READ);
    expect(r.content.at(-1)?.text).toBe(
      `Read the first ${MAX_BATCH_READ} of 25. Not read yet: f20.ts, f21.ts, f22.ts, f23.ts, f24.ts.`,
    );
  });

  it('several paths on separate lines of `path` are a batch (MEASURED 2026-11-25, Inkling Fast)', async () => {
    const base = fakeRead({ 'f0.png': 'PICTURE', 'f1.png': 'PICTURE' });
    const r = await run(withBatchRead(base), { path: 'f0.png\nf1.png\n' });
    expect(r.content.filter((p) => p.type === 'image')).toHaveLength(2);
    expect(batchPaths({ path: 'one.png' })).toEqual([]);
    // Tool-call markup run into the path is not a list: the fence refuses it as before.
    expect(batchPaths({ path: 'a.png\n</parameter>' })).toEqual([]);
  });

  it('path and paths together read path first, each file once', () => {
    expect(batchPaths({ path: 'a', paths: ['b', 'a', ' c '] })).toEqual(['a', 'b', 'c']);
    expect(batchPaths({ path: 'a' })).toEqual([]);
  });

  it('the schema takes paths and no longer requires path; the description says so', () => {
    const tool = withBatchRead(fakeRead({}));
    const schema = tool.parameters as { properties: Record<string, unknown>; required: string[] };
    expect(schema.properties.paths).toMatchObject({ type: 'array', items: { type: 'string' } });
    expect(schema.required).toEqual([]);
    expect(tool.description).toContain('`paths`');
  });

  it('neither path nor paths is a clear error', async () => {
    await expect(run(withBatchRead(fakeRead({})), {})).rejects.toThrow(/needs `path`.*or `paths`/);
  });

  it('leaves every other tool alone', () => {
    const write = { name: 'write', execute: async () => ({}) };
    expect(withBatchRead(write)).toBe(write);
  });
});

describe('batch read through the real fenced read', () => {
  it('reads two text files and a picture from the workspace in one call', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { createSandboxFileTools, FS_FENCE_ENV } = await import('./sandbox-fs.js');
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'batchread-'));
    process.env[FS_FENCE_ENV] = '1';
    try {
      fs.writeFileSync(path.join(ws, 'a.txt'), 'alpha\n');
      fs.mkdirSync(path.join(ws, 'src'));
      fs.writeFileSync(path.join(ws, 'src', 'b.txt'), 'beta\nbeta2\n');
      // A 1×1 PNG.
      fs.writeFileSync(
        path.join(ws, 'dot.png'),
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64',
        ),
      );
      const read = createSandboxFileTools({ getRoot: () => ws }).find((t) => t.name === 'read');
      if (read === undefined) throw new Error('read tool missing');
      const tool = withBatchRead(read as never);
      const r = await run(tool, { paths: ['a.txt', 'src/b.txt', 'dot.png', 'missing.txt'] });
      const texts = r.content.filter((p) => p.type === 'text').map((p) => p.text ?? '');
      expect(texts[0]).toMatch(/^a\.txt — \d+ lines?,[\s\S]*alpha/);
      expect(texts[1]).toMatch(/^src\/b\.txt — \d+ lines,[\s\S]*beta2/);
      expect(texts[2]).toBe('dot.png — a picture, below.');
      expect(r.content.filter((p) => p.type === 'image')).toHaveLength(1);
      expect(texts[3]).toMatch(/^missing\.txt — not read:/);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
      delete process.env[FS_FENCE_ENV];
    }
  });
});
