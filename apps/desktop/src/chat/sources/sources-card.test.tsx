// @vitest-environment jsdom
/**
 * The Sources card in the overview rail: every page the chat read, newest turn
 * first, five on show and the rest one "Show all" away — and nothing at all for
 * a chat that read none. And the letter a site's tile shows before (or instead
 * of) its icon.
 */
import type { AssistantMsg, ChatMsg, ToolResultMsg } from '@bobble/engine';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SOURCES_FIRST, SourcesList } from '../overview/SourcesCard';
import { tileLetter } from './SourceFavicon';
import { chatSources } from './turn-sources';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const rows = Array.from({ length: 5 }, (_, i) => ({
  title: `Page ${i + 1}`,
  url: `https://site${i + 1}.example/p`,
  snippet: `About page ${i + 1}.`,
}));
const SEARCH = `5 result(s) via duckduckgo\n\n${rows
  .map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}\n    ${r.snippet}`)
  .join('\n\n')}`;

function turn(answer: string): { group: AssistantMsg[]; results: Map<string, ToolResultMsg> } {
  return {
    group: [
      {
        kind: 'assistant',
        id: 'a1',
        timestamp: 1,
        blocks: [{ type: 'toolCall', id: 'c1', name: 'web_search', arguments: { query: 'q' } }],
      },
      { kind: 'assistant', id: 'a2', timestamp: 2, blocks: [{ type: 'text', text: answer }] },
    ],
    results: new Map([
      [
        'c1',
        {
          kind: 'toolResult',
          id: 'tr-a1-c1',
          toolCallId: 'c1',
          toolName: 'web_search',
          text: SEARCH,
          isError: false,
          timestamp: 1,
        } satisfies ToolResultMsg,
      ],
    ]),
  };
}

/** A whole chat: a user message, then a turn's messages in the order they land. */
function chat(...turns: ReturnType<typeof turn>[]): ChatMsg[] {
  return turns.flatMap(({ group, results }, i) => [
    { kind: 'user', id: `u${i}`, text: 'q', timestamp: i * 10 } satisfies ChatMsg,
    ...group.map((m) => ({ ...m, id: `${m.id}-${i}` })),
    ...[...results.values()],
  ]);
}

describe('chatSources — the overview rail list', () => {
  it('lists the newest turn first, each in its card order, a page seen twice once', () => {
    const first = turn('Claim. [Five](https://site5.example/p)');
    const later = {
      group: [
        {
          kind: 'assistant',
          id: 'b1',
          timestamp: 20,
          blocks: [
            { type: 'toolCall', id: 'f1', name: 'bash', arguments: { command: 'web fetch x' } },
          ],
        },
      ] satisfies AssistantMsg[],
      results: new Map([
        [
          'f1',
          {
            kind: 'toolResult',
            id: 'tr-b1-f1',
            toolCallId: 'f1',
            toolName: 'bash',
            text: '# New page\nURL: https://new.example/a\n\nFresh.\n\n# Page 2\nURL: https://site2.example/p\n\nAgain.',
            isError: false,
            timestamp: 21,
          } satisfies ToolResultMsg,
        ],
      ]),
    };
    const titles = chatSources(chat(first, later)).map((s) => s.title);
    expect(titles).toEqual(['New page', 'Page 2', 'Page 5', 'Page 1', 'Page 3', 'Page 4']);
  });

  it('is empty for a chat that read no web pages', () => {
    expect(chatSources([{ kind: 'user', id: 'u', text: 'hi', timestamp: 1 }])).toEqual([]);
  });

  it('draws nothing at all when there are no sources', () => {
    expect(renderToStaticMarkup(<SourcesList sources={[]} />)).toBe('');
  });

  it('shows five with the count in the head, and "Show all" lists the rest', async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      key: `s${i}.example/p`,
      url: `https://s${i}.example/p`,
      host: `s${i}.example`,
      title: `Page ${i}`,
      read: false,
      seen: i,
    }));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SourcesList sources={many} />);
    });
    const rows = () => container.querySelectorAll('[data-testid="overview-source"]').length;
    expect(container.querySelector('.pd-overview-card-meta')?.textContent).toBe('7');
    expect(rows()).toBe(SOURCES_FIRST);
    const more = container.querySelector<HTMLButtonElement>(
      '[data-testid="overview-sources-more"]',
    );
    expect(more?.textContent).toBe('Show all');
    await act(async () => {
      more?.click();
    });
    expect(rows()).toBe(7);
    expect(more?.textContent).toBe('Show less');
    await act(async () => root.unmount());
    container.remove();
  });
});

describe('tileLetter', () => {
  it("takes the site's name, else its own label — not `www.` or `en.`", () => {
    expect(tileLetter('Neuro Journal', 'journal.example')).toBe('N');
    expect(tileLetter(undefined, 'en.wikipedia.org')).toBe('W');
    expect(tileLetter(undefined, 'nature.com')).toBe('N');
    expect(tileLetter('  «Le Monde»', 'lemonde.fr')).toBe('L');
  });
});
