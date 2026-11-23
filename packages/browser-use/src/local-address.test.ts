import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { localAddress } from './local-address.js';

describe('a file in the workspace is opened, never searched for (2026-11-22)', () => {
  const ws = mkdtempSync(path.join(tmpdir(), 'ws-'));
  mkdirSync(path.join(ws, 'test'));
  writeFileSync(path.join(ws, 'test', 'preview.html'), '<p>x</p>');
  writeFileSync(path.join(ws, 'index.html'), '<p>x</p>');

  it('opens the measured relative path as a file, query kept', () => {
    expect(localAddress('test/preview.html?t=14.5', ws)).toEqual({
      url: `${pathToFileURL(path.join(ws, 'test', 'preview.html')).href}?t=14.5`,
    });
  });

  it('opens index.html as the file, not as a domain; a folder as its index', () => {
    expect(localAddress('index.html', ws)).toEqual({
      url: pathToFileURL(path.join(ws, 'index.html')).href,
    });
    expect(localAddress('.', ws)).toEqual({ url: pathToFileURL(path.join(ws, 'index.html')).href });
  });

  it('says a missing local file is missing instead of searching for it', () => {
    const r = localAddress('test/nothing.html', ws);
    expect('error' in r && r.error).toContain('There is no test/nothing.html in your workspace');
  });

  it('leaves real addresses alone', () => {
    expect(localAddress('https://example.com/a.html', ws)).toEqual({
      url: 'https://example.com/a.html',
    });
    expect(localAddress('example.com', ws)).toEqual({ url: 'example.com' });
    expect(localAddress('localhost:3000', ws)).toEqual({ url: 'localhost:3000' });
    expect(localAddress('weather in lisbon', ws)).toEqual({ url: 'weather in lisbon' });
  });
});
