/**
 * A WEB PAGE READ WITH curl WHILE `web fetch` IS ONE COMMAND AWAY.
 *
 * MEASURED on a 4B asked how tall the Eiffel Tower is: `curl -s
 * https://en.wikipedia.org/wiki/Eiffel_Tower | grep -A 5 -B 5 height` — four
 * times, each answered with kilobytes of `<meta>`, `<style>` and infobox
 * template markup on lines a screen wide. The height is in that page; the
 * model never saw it, the context filled with HTML, and the turn ran to its
 * twelve-minute cap without a reply. The same finding as handmade-office.ts,
 * one modality over: `curl` is what a model already knows how to type, and a
 * command list does not outweigh the habit.
 *
 * `web fetch <url>` returns the page as readable text — readability, then
 * markdown: the article, not the markup, size-capped. `web search "…"` finds
 * the page. This answers the reflex with those two commands.
 *
 * ## What makes this narrow enough to be safe
 * The test is the conjunction of:
 *   1. the line runs `curl` or `wget` against an http(s) URL, and
 *   2. it READS the response — prints it, pipes it into grep/sed/head/less/
 *      python, or greps a file it just saved — rather than downloading a file
 *      (`-o name.zip`, `-O`, `--output`, `--remote-name`) or calling an API
 *      (`-X POST`, `-d`, `--data`, `-H` … `Authorization`, a `.json` endpoint), and
 *   3. `web_fetch` is actually registered.
 *
 * A download goes through untouched: that is a file, not a page. An API call
 * goes through: JSON is what curl is for. A page saved to a file and then
 * grepped is a page read (the second form the model wrote), and is refused.
 */

const FETCH_CMD = /(?:^|[\s;&|(])(?:curl|wget)\s+([^\n;&|]*)/g;

function fetchesPage(args: string): boolean {
  if (!/https?:\/\/[^\s'"]+/i.test(args)) return false;
  // A download, not a read.
  if (
    /(?:^|\s)(?:-o\s+\S+|-O\b|--output(?:=|\s)\S+|--remote-name\b|-P\s|--directory-prefix)/.test(
      args,
    )
  ) {
    // …unless the saved file is then read as text (grep/cat/head on it) —
    // checked by the caller on the whole line.
    return false;
  }
  /*
   * Headers only (`-I`, `-sI`, `--head`), or a plain-text FILE: neither is a page.
   * SEEN 2026-10-19 (Nanbeige, a word list for a Wordle clone): `curl -sI` on
   * raw.githubusercontent.com was refused as a page read, and the model never
   * learnt the URL was a 404 — which is exactly what the header check was for.
   */
  if (/(?:^|\s)(?:--head\b|-[a-zA-Z]*I[a-zA-Z]*\b)/.test(args)) return false;
  // The model's OWN server: checking that it answers is the point (the same
  // run had `curl http://localhost:8080/` refused twice and never learnt the
  // server was up).
  if (/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:[/\s'"]|$)/i.test(args))
    return false;
  if (
    /https?:\/\/(?:raw\.githubusercontent\.com|gist\.githubusercontent\.com)\//i.test(args) ||
    /https?:\/\/[^\s'"]+\.(?:txt|csv|tsv|md|ya?ml)(?:\?|$|\s|['"])/i.test(args)
  ) {
    return false;
  }
  // An API call: a method, a body, an auth header, or a JSON endpoint.
  if (
    /(?:^|\s)(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--request\b|-d\s|--data\b|--json\b|-F\s|--form\b)/i.test(
      args,
    )
  ) {
    return false;
  }
  if (/-H\s*['"]?(?:Authorization|X-Api-Key|Content-Type:\s*application\/json)/i.test(args))
    return false;
  if (
    /https?:\/\/[^\s'"]+\.json(?:\?|$|\s)|https?:\/\/api\.|\/api\/|\/v\d+\/|\/graphql\b/i.test(args)
  ) {
    return false;
  }
  return true;
}

/** The URL of the page a command reads with curl/wget, or null. */
export function rawPageFetchUrl(command: string): string | null {
  const text = command.trim();
  // Piped into a JSON reader: an API response, whatever the URL looks like.
  if (/\|\s*(?:jq\b|python3?\s+-m\s+json\.tool)/.test(text)) return null;
  FETCH_CMD.lastIndex = 0;
  let m: RegExpExecArray | null = FETCH_CMD.exec(text);
  while (m !== null) {
    const args = m[1] ?? '';
    const url = /https?:\/\/[^\s'"]+/i.exec(args)?.[0];
    if (url !== undefined) {
      if (fetchesPage(args)) return url;
      // Saved to a file and then read in the same line: `curl … -o page.html
      // && grep -i height page.html` — a page read with a detour.
      const saved = /(?:-o|--output)[=\s]+(\S+\.html?)\b/i.exec(args)?.[1];
      if (
        saved !== undefined &&
        new RegExp(
          `\\b(?:grep|cat|head|sed|awk|less|python3?)\\b[^\\n]*${saved.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
        ).test(text)
      ) {
        return url;
      }
    }
    m = FETCH_CMD.exec(text);
  }
  FETCH_CMD.lastIndex = 0;
  return null;
}

export function rawPageFetchRefusal(url: string, opts: { cli: boolean }): string {
  const fetch = opts.cli ? `web fetch ${url}` : `web_fetch with url ${url}`;
  const search = opts.cli ? 'web search "…"' : 'web_search';
  return (
    `Not run: curl returns that page as raw HTML — meta tags, styles and template markup that fill the context and hide the text (MEASURED: twelve minutes of grep on one Wikipedia page and no answer). ` +
    `Read it as text instead: \`${fetch}\` returns the article — title, headings, paragraphs, tables — as markdown, and \`${search}\` finds the page and its URL to cite. ` +
    `curl is for downloading a file (-o name) or calling an API, and those still run.`
  );
}

/*
 * …AND A PAGE HANDED TO `read`, THE FILE READER.
 *
 * MEASURED in the training gym (2026-11-16, Spark-X2.6 4B, tools/harness-train):
 * 137 `read` calls on an http(s) URL across the run sets. Each came back as
 * ENOENT on the URL joined to the working folder (`…/<folder>/http:/host/page.html`),
 * which says nothing about pages, so the model read the same URL again — five
 * times in one run before it tried `web fetch`. The answer names the right
 * command for the URL it was given.
 */

/** The URL when a `read` path is a web address rather than a file, or null. */
export function urlAsReadPath(path: string): string | null {
  const p = path.trim();
  return /^https?:\/\/[^\s]+$/i.test(p) ? p : null;
}

export function urlReadRefusal(url: string, opts: { cli: boolean }): string {
  const fetch = opts.cli ? `web fetch ${url}` : `web_fetch with url ${url}`;
  return (
    `Not run: \`read\` opens files on this Mac, and ${url} is a web page. ` +
    `\`${fetch}\` returns it as text — title, headings, paragraphs, tables.`
  );
}
