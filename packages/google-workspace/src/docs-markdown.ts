/**
 * A Google Doc (the Docs API's JSON) as Markdown — what `google drive read`
 * hands the model for a Doc, so headings, lists and tables survive.
 *
 * Ported from google_workspace_mcp's `gdocs/docs_markdown.py` (MIT — see
 * ../NOTICE), the parts a reader needs: headings (Title, Subtitle, H1–H6),
 * bold / italic / strikethrough, code fonts, URL links, nested bullet and
 * ordered lists, checklists (checked = struck through), tables with a header
 * separator, horizontal rules, and tabs (one heading per tab when there are
 * several). Smart chips become their text; anything unknown is skipped rather
 * than guessed at.
 */

const MONO_FONTS = new Set(['Courier New', 'Consolas', 'Roboto Mono', 'Source Code Pro']);

const HEADING: Readonly<Record<string, string>> = {
  TITLE: '#',
  SUBTITLE: '##',
  HEADING_1: '#',
  HEADING_2: '##',
  HEADING_3: '###',
  HEADING_4: '####',
  HEADING_5: '#####',
  HEADING_6: '######',
};

// biome-ignore lint/suspicious/noExplicitAny: the Docs API JSON is deep and open-ended.
type J = any;

export function docToMarkdown(doc: J): string {
  const tabs: [string, J][] = [];
  const collect = (list: J[]) => {
    for (const tab of list ?? []) {
      if (tab?.documentTab !== undefined) {
        tabs.push([tab.tabProperties?.title ?? 'Untitled tab', tab.documentTab]);
      }
      collect(tab?.childTabs ?? []);
    }
  };
  collect(doc?.tabs ?? []);
  if (tabs.length === 0) return bodyToMarkdown(doc);
  if (tabs.length === 1) return bodyToMarkdown((tabs[0] as [string, J])[1]);
  return `${tabs
    .map(([title, tab]) => `# ${title}\n\n${bodyToMarkdown(tab)}`)
    .join('\n')
    .trimEnd()}\n`;
}

function bodyToMarkdown(doc: J): string {
  const content: J[] = doc?.body?.content ?? [];
  const lists = doc?.lists ?? {};
  const lines: string[] = [];
  const counters = new Map<string, number>();
  let inList = false;

  content.forEach((element, position) => {
    if (element.paragraph !== undefined) {
      const para = element.paragraph;
      const text = paragraphText(para);
      if (text.trim() === '') {
        inList = false;
        return;
      }
      const bullet = para.bullet;
      if (bullet !== undefined) {
        const listId: string = bullet.listId;
        const nesting: number = bullet.nestingLevel ?? 0;
        const level = lists[listId]?.listProperties?.nestingLevels?.[nesting] ?? {};
        const glyph: string = level.glyphType ?? '';
        const unspecified = glyph === '' || glyph === 'GLYPH_TYPE_UNSPECIFIED';
        if (unspecified && level.glyphSymbol === undefined) {
          const checked = isChecked(para);
          lines.push(
            `${'  '.repeat(nesting)}- [${checked ? 'x' : ' '}] ${checked ? paragraphText(para, true) : text}`,
          );
        } else if (!unspecified) {
          const key = `${listId}:${nesting}`;
          const n = (counters.get(key) ?? 0) + 1;
          counters.set(key, n);
          lines.push(`${'   '.repeat(nesting)}${n}. ${text}`);
        } else {
          lines.push(`${'  '.repeat(nesting)}- ${text}`);
        }
        inList = true;
        return;
      }
      if (inList) {
        counters.clear();
        lines.push('');
        inList = false;
      }
      const prefix = HEADING[para.paragraphStyle?.namedStyleType ?? ''] ?? '';
      lines.push(prefix === '' ? text : `${prefix} ${text}`, '');
    } else if (element.table !== undefined) {
      if (inList) {
        counters.clear();
        lines.push('');
        inList = false;
      }
      lines.push(tableToMarkdown(element.table), '');
    } else if (element.sectionBreak !== undefined && position > 0) {
      lines.push('[Section break]', '');
    }
  });
  return `${lines.join('\n').trimEnd()}\n`;
}

function isChecked(para: J): boolean {
  for (const el of para.elements ?? []) {
    const run = el.textRun;
    if (run !== undefined && String(run.content ?? '').trim() !== '') {
      return run.textStyle?.strikethrough === true;
    }
  }
  return false;
}

function paragraphText(para: J, skipStrike = false): string {
  const parts: string[] = [];
  for (const el of para.elements ?? []) {
    if (el.textRun !== undefined) parts.push(textRun(el.textRun, skipStrike));
    else if (el.person !== undefined) {
      const p = el.person.personProperties ?? {};
      parts.push(p.name ?? p.email ?? '');
    } else if (el.richLink !== undefined) {
      const r = el.richLink.richLinkProperties ?? {};
      parts.push(r.uri !== undefined ? `[${r.title ?? r.uri}](${r.uri})` : (r.title ?? ''));
    } else if (el.horizontalRule !== undefined) parts.push('\n---\n');
    else if (el.pageBreak !== undefined) parts.push('[Page break]');
    else if (el.inlineObjectElement !== undefined) parts.push('[Image]');
  }
  return parts.join('').trim();
}

function textRun(run: J, skipStrike: boolean): string {
  let text = String(run.content ?? '')
    .replace(/\n+$/, '')
    .replace(//g, '[Smart chip]');
  if (text === '') return '';
  const style = run.textStyle ?? {};
  if (MONO_FONTS.has(style.weightedFontFamily?.fontFamily ?? '')) {
    const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
    const tick = '`'.repeat(longest + 1);
    text = `${tick}${text.startsWith('`') || text.endsWith('`') ? ` ${text} ` : text}${tick}`;
  }
  if (style.bold === true && style.italic === true) text = `***${text}***`;
  else if (style.bold === true) text = `**${text}**`;
  else if (style.italic === true) text = `*${text}*`;
  if (style.strikethrough === true && !skipStrike) text = `~~${text}~~`;
  const url = style.link?.url;
  if (typeof url === 'string' && url !== '') {
    const dest = /[\s()<>\\]/.test(url) ? `<${encodeURI(url)}>` : url;
    text = `[${text}](${dest})`;
  }
  return text;
}

function tableToMarkdown(table: J): string {
  const rows: J[] = table.tableRows ?? [];
  const out: string[] = [];
  rows.forEach((row, i) => {
    const cells = (row.tableCells ?? []).map((cell: J) =>
      (cell.content ?? [])
        .filter((c: J) => c.paragraph !== undefined)
        .map((c: J) => paragraphText(c.paragraph).trim())
        .filter((t: string) => t !== '')
        .join(' ')
        .replace(/\|/g, '\\|'),
    );
    out.push(`| ${cells.join(' | ')} |`);
    if (i === 0) out.push(`| ${cells.map(() => '---').join(' | ')} |`);
  });
  return out.join('\n');
}
