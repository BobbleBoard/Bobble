/**
 * The sidebar's read of a chat file: only what was appended, in slices, and the
 * same answer a whole read would give.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scanSessionFile } from './session-scan';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tempFile(lines: readonly unknown[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-scan-'));
  dirs.push(dir);
  const file = path.join(dir, 's.jsonl');
  fs.writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  return file;
}

const header = {
  type: 'session',
  id: 'abc',
  cwd: '/tmp/project',
  timestamp: '2026-11-30T00:00:00.000Z',
};
const user = (text: string) => ({ type: 'message', message: { role: 'user', content: text } });
const reply = (text: string) => ({
  type: 'message',
  message: { role: 'assistant', content: [{ type: 'text', text }] },
});
const tool = { type: 'message', message: { role: 'toolResult', content: 'ignored' } };

describe('scanSessionFile', () => {
  it('reads the header, counts messages and keeps the first user words', async () => {
    const file = tempFile([header, user('hello there'), reply('hi'), tool, user('again')]);
    const scan = await scanSessionFile(file, null);
    expect(scan.id).toBe('abc');
    expect(scan.cwd).toBe('/tmp/project');
    expect(scan.messageCount).toBe(3);
    expect(scan.firstUserText).toBe('hello there');
    expect(scan.searchable).toEqual(['hello there', 'hi', 'again']);
    expect(scan.offset).toBe(fs.statSync(file).size);
  });

  it('reads only what was appended, and agrees with a whole read', async () => {
    const file = tempFile([header, user('first')]);
    const before = await scanSessionFile(file, null);
    const appended = [reply('one'), user('two'), reply('three')];
    fs.appendFileSync(file, appended.map((l) => `${JSON.stringify(l)}\n`).join(''));
    let reads = 0;
    const after = await scanSessionFile(file, before, {
      yieldNow: async () => {
        reads += 1;
      },
    });
    const whole = await scanSessionFile(file, null);
    expect(after.messageCount).toBe(whole.messageCount);
    expect(after.searchable).toEqual(whole.searchable);
    expect(after.offset).toBe(whole.offset);
    // The kept scan is never changed in place.
    expect(before.messageCount).toBe(1);
    expect(reads).toBe(0);
  });

  it('starts over when the file was rewritten rather than appended to', async () => {
    const file = tempFile([header, user('first'), reply('one')]);
    const before = await scanSessionFile(file, null);
    fs.writeFileSync(
      file,
      [{ ...header, id: 'xyz' }, user('other'), reply('a'), reply('b')]
        .map((l) => `${JSON.stringify(l)}\n`)
        .join(''),
    );
    const after = await scanSessionFile(file, before);
    expect(after.id).toBe('xyz');
    expect(after.firstUserText).toBe('other');
    expect(after.messageCount).toBe(3);
  });

  it('starts over when the file got shorter', async () => {
    const file = tempFile([header, user('first'), reply('one'), reply('two')]);
    const before = await scanSessionFile(file, null);
    fs.writeFileSync(file, [header, user('first')].map((l) => `${JSON.stringify(l)}\n`).join(''));
    const after = await scanSessionFile(file, before);
    expect(after.messageCount).toBe(1);
  });

  it('leaves a half-written last line for the next scan', async () => {
    const file = tempFile([header, user('first')]);
    const line = JSON.stringify(reply('streaming'));
    fs.appendFileSync(file, line.slice(0, 20));
    const partial = await scanSessionFile(file, null);
    expect(partial.messageCount).toBe(1);
    fs.appendFileSync(file, `${line.slice(20)}\n`);
    const done = await scanSessionFile(file, partial);
    expect(done.messageCount).toBe(2);
    expect(done.searchable).toEqual(['first', 'streaming']);
  });

  it('reads a complete last line that has no newline', async () => {
    const file = tempFile([header]);
    fs.appendFileSync(file, JSON.stringify(user('no newline')));
    const scan = await scanSessionFile(file, null);
    expect(scan.messageCount).toBe(1);
    expect(scan.offset).toBe(fs.statSync(file).size);
  });

  it('carries a line across chunk boundaries, multi-byte characters included', async () => {
    const long = `${'é'.repeat(3000)} ünïcödé ${'z'.repeat(5000)}`;
    const file = tempFile([header, user(long), reply('after')]);
    const scan = await scanSessionFile(file, null, { chunkBytes: 1000 });
    expect(scan.firstUserText).toBe(long);
    expect(scan.messageCount).toBe(2);
  });

  it('gives way to the event loop on a big file instead of parsing it in one go', async () => {
    const lines: unknown[] = [header];
    for (let i = 0; i < 4000; i++) lines.push(i % 2 === 0 ? user(`q ${i}`) : reply(`a ${i}`));
    const file = tempFile(lines);
    let yields = 0;
    const scan = await scanSessionFile(file, null, {
      sliceMs: 0,
      yieldNow: async () => {
        yields += 1;
      },
    });
    expect(scan.messageCount).toBe(4000);
    expect(yields).toBeGreaterThan(100);
  });
});
