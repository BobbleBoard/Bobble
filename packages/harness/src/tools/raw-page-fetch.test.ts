import { describe, expect, it } from 'vitest';
import {
  rawPageFetchRefusal,
  rawPageFetchUrl,
  urlAsReadPath,
  urlReadRefusal,
} from './raw-page-fetch.js';

describe('rawPageFetchUrl — a page read with curl', () => {
  it('catches the four lines the 4B wrote for the Eiffel Tower', () => {
    const url = 'https://en.wikipedia.org/wiki/Eiffel_Tower';
    expect(rawPageFetchUrl(`curl -s "${url}" | grep -A 5 -B 5 "height" | head -50`)).toBe(url);
    expect(
      rawPageFetchUrl(
        `curl -s "${url}" -o /tmp/eiffel.html && grep -i "height" /tmp/eiffel.html | head -20`,
      ),
    ).toBe(url);
    expect(rawPageFetchUrl(`curl -s ${url}`)).toBe(url);
    expect(rawPageFetchUrl(`wget -qO- ${url} | sed -n '1,40p'`)).toBe(url);
  });

  it('lets a download through — that is a file, not a page', () => {
    expect(
      rawPageFetchUrl('curl -L -o model.gguf https://huggingface.co/x/y/resolve/main/model.gguf'),
    ).toBeNull();
    expect(rawPageFetchUrl('curl -O https://example.com/archive.zip')).toBeNull();
    expect(rawPageFetchUrl('wget -P downloads https://example.com/data.csv')).toBeNull();
    // Saved as HTML but never read in the line: still a download.
    expect(rawPageFetchUrl('curl -s https://example.com -o page.html')).toBeNull();
  });

  it('lets a header check and a plain-text file through (Nanbeige, 2026-10-19)', () => {
    const raw = 'https://raw.githubusercontent.com/o/r/main/Lists/six.txt';
    expect(rawPageFetchUrl(`curl -sI "${raw}" 2>&1 | head -20`)).toBeNull();
    expect(rawPageFetchUrl('curl --head https://www.nytimes.com/games/wordle')).toBeNull();
    expect(rawPageFetchUrl(`curl -sL "${raw}" | head -40`)).toBeNull();
    expect(rawPageFetchUrl('curl -s https://example.com/words.txt | wc -l')).toBeNull();
    expect(rawPageFetchUrl('curl -s http://localhost:8080/index.html | head -5')).toBeNull();
    expect(
      rawPageFetchUrl('curl -s -w "%{http_code}" http://127.0.0.1:3000/ | tail -5'),
    ).toBeNull();
    // A page is still a page.
    expect(rawPageFetchUrl('curl -sL "https://www.nytimes.com/games/wordle" | head -200')).toBe(
      'https://www.nytimes.com/games/wordle',
    );
  });

  it('lets an API call through — JSON is what curl is for', () => {
    expect(
      rawPageFetchUrl(`curl -X POST https://api.example.com/v1/items -d '{"a":1}'`),
    ).toBeNull();
    expect(
      rawPageFetchUrl('curl -s https://api.github.com/repos/o/r/issues | python3 -m json.tool'),
    ).toBeNull();
    expect(rawPageFetchUrl('curl -s https://example.com/data.json')).toBeNull();
    expect(rawPageFetchUrl(`curl -H "Authorization: Bearer x" https://example.com/me`)).toBeNull();
  });

  it('ignores lines without curl or a URL', () => {
    expect(rawPageFetchUrl('grep -r height notes.txt')).toBeNull();
    expect(rawPageFetchUrl('curl --version')).toBeNull();
  });

  it('names the two commands in the refusal, in the mode the model uses', () => {
    const r = rawPageFetchRefusal('https://en.wikipedia.org/wiki/Eiffel_Tower', { cli: true });
    expect(r).toContain('web fetch https://en.wikipedia.org/wiki/Eiffel_Tower');
    expect(r).toContain('web search');
    expect(rawPageFetchRefusal('https://x.y', { cli: false })).toContain('web_fetch');
  });
});

describe('urlAsReadPath — a web page handed to the file reader', () => {
  it('catches the gym runs: an http(s) URL as the read path', () => {
    const url = 'http://gym-pages.localhost:50981/library.html';
    expect(urlAsReadPath(url)).toBe(url);
    expect(urlAsReadPath(`  ${url}\n`)).toBe(url);
    expect(urlAsReadPath('https://en.wikipedia.org/wiki/Eiffel_Tower')).toBe(
      'https://en.wikipedia.org/wiki/Eiffel_Tower',
    );
  });

  it('leaves files alone, including ones named after a site', () => {
    expect(urlAsReadPath('notes/http-status.md')).toBeNull();
    expect(urlAsReadPath('~/Bobble/reading/page-3.md')).toBeNull();
    expect(urlAsReadPath('/tmp/https.txt')).toBeNull();
    expect(urlAsReadPath('see https://example.com later')).toBeNull();
  });

  it('names the command for the mode the chat is in', () => {
    const url = 'https://example.com/a';
    expect(urlReadRefusal(url, { cli: true })).toContain('`web fetch https://example.com/a`');
    expect(urlReadRefusal(url, { cli: false })).toContain(
      '`web_fetch with url https://example.com/a`',
    );
  });
});
