/**
 * A LISTING READS ONLY WHAT CHANGED, HOWEVER MANY CHATS THERE ARE.
 *
 * The cache held 400 chats and a listing walks them in the same order every time, so
 * with more than that each insert evicted the next file to be read and every listing
 * re-read the whole history (the d57 freeze investigation, a 1.3 s listing at launch
 * with 419 chats). fs-handlers reads HOME once, at load, so it is imported here only
 * after HOME points at a throwaway directory.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const scans = vi.hoisted(() => ({ files: [] as string[] }));
vi.mock('./session-scan', async (importOriginal) => {
  const real = await importOriginal<typeof import('./session-scan')>();
  return {
    ...real,
    scanSessionFile: (file: string, ...rest: unknown[]) => {
      scans.files.push(file);
      return (real.scanSessionFile as (...a: unknown[]) => unknown)(file, ...rest);
    },
  };
});

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-cache-home-')));
const realHome = process.env.HOME;
process.env.HOME = home;
vi.resetModules();
const { fsHandlers } = await import('./fs-handlers');

afterAll(() => {
  process.env.HOME = realHome;
  fs.rmSync(home, { recursive: true, force: true });
});

const CHATS = 450;
const dir = path.join(home, '.pi', 'agent', 'sessions', '--many--');
fs.mkdirSync(dir, { recursive: true });
const fileOf = (i: number) =>
  path.join(dir, `2026-11-30T00-00-${String(i).padStart(3, '0')}_s${i}.jsonl`);
for (let i = 0; i < CHATS; i++) {
  fs.writeFileSync(
    fileOf(i),
    `${JSON.stringify({ type: 'session', id: `s${i}`, cwd: home, timestamp: '2026-11-30T00:00:00.000Z' })}\n${JSON.stringify({ type: 'message', message: { role: 'user', content: `chat number ${i}` } })}\n`,
  );
}

describe('fs:list-sessions with more chats than the old cap', () => {
  it('reads every chat once, then only the one that changed', async () => {
    scans.files.length = 0;
    expect(await fsHandlers['fs:list-sessions']({})).toHaveLength(CHATS);
    expect(scans.files).toHaveLength(CHATS);

    scans.files.length = 0;
    expect(await fsHandlers['fs:list-sessions']({})).toHaveLength(CHATS);
    expect(scans.files).toHaveLength(0);

    fs.appendFileSync(
      fileOf(7),
      `${JSON.stringify({ type: 'message', message: { role: 'assistant', content: 'a reply' } })}\n`,
    );
    // A later mtime than the first write, whatever the clock's resolution.
    const later = new Date(Date.now() + 5_000);
    fs.utimesSync(fileOf(7), later, later);
    const listing = await fsHandlers['fs:list-sessions']({});
    expect(scans.files).toEqual([fileOf(7)]);
    expect(listing.find((s) => s.file === fileOf(7))?.messageCount).toBe(2);
  });

  it('forgets a chat whose file is gone', async () => {
    fs.rmSync(fileOf(3));
    const listing = await fsHandlers['fs:list-sessions']({});
    expect(listing.some((s) => s.file === fileOf(3))).toBe(false);
    expect(listing).toHaveLength(CHATS - 1);
  });
});
