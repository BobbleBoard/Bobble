import { describe, expect, it } from 'vitest';
import { docToMarkdown } from './docs-markdown.js';
import { htmlToText } from './html-text.js';
import {
  buildMimeMessage,
  buildRawMessage,
  decodeBase64Url,
  extractBodies,
  readableBody,
} from './mime.js';
import { b64u } from './test-fetch.js';

const decodeBody = (mime: string) => {
  const [, body] = mime.split('\r\n\r\n');
  return Buffer.from((body ?? '').replace(/\r\n/g, ''), 'base64').toString('utf8');
};

describe('building a message', () => {
  it('a reply carries Re:, In-Reply-To and References', () => {
    const mime = buildMimeMessage({
      to: 'jo@example.com',
      subject: 'Trip plan',
      body: 'Sounds good.',
      inReplyTo: '<abc@mail.example.com>',
      references: '<root@mail.example.com> <abc@mail.example.com>',
    });
    expect(mime).toContain('Subject: Re: Trip plan');
    expect(mime).toContain('In-Reply-To: <abc@mail.example.com>');
    expect(mime).toContain('References: <root@mail.example.com> <abc@mail.example.com>');
    expect(decodeBody(mime)).toBe('Sounds good.');
  });
  it('no header can be injected through a value, and a non-ASCII subject is encoded', () => {
    const mime = buildMimeMessage({
      to: 'jo@example.com\r\nBcc: someone@example.com',
      subject: 'Café plans 😄',
      body: 'hi\nBcc: nope@example.com',
    });
    expect(mime.split('\r\n\r\n')[0]).not.toMatch(/^Bcc:/m);
    expect(mime).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=/);
    expect(decodeBody(mime)).toBe('hi\r\nBcc: nope@example.com');
  });
  it('raw is base64url', () => {
    expect(buildRawMessage({ to: 'a@example.com', subject: 's', body: 'b' })).not.toMatch(/[+/=]/);
  });
});

describe('reading a message', () => {
  it('walks multipart breadth-first and prefers the plain part', () => {
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', body: { data: b64u('Plain words here.') } },
            { mimeType: 'text/html', body: { data: b64u('<p>HTML words</p>') } },
          ],
        },
        { mimeType: 'application/pdf', filename: 'plan.pdf', body: { attachmentId: 'a1' } },
      ],
    };
    const bodies = extractBodies(payload);
    expect(bodies).toEqual({ text: 'Plain words here.', html: '<p>HTML words</p>' });
    expect(readableBody(bodies)).toBe('Plain words here.');
  });
  it('falls back to the HTML when the plain part is a placeholder or empty', () => {
    const html =
      '<html><style>p{}</style><p>Your order shipped.</p><p>Track it <a href="https://example.com/t">here</a>.</p></html>';
    expect(readableBody({ text: 'View this email in your browser', html })).toBe(
      'Your order shipped.\n\nTrack it here (https://example.com/t).',
    );
    expect(readableBody({ text: '', html: '<div>Only HTML</div>' })).toBe('Only HTML');
    expect(readableBody({ text: '', html: '' })).toMatch(/no readable text/);
  });
  it('a single-part HTML message', () => {
    expect(extractBodies({ mimeType: 'text/html', body: { data: b64u('<b>x</b>') } }).html).toBe(
      '<b>x</b>',
    );
    expect(decodeBase64Url(b64u('é ok'))).toBe('é ok');
  });
  it('html → text keeps paragraphs apart and decodes entities', () => {
    expect(
      htmlToText('<p>One &amp; two</p><p>Three&nbsp;&#8212; four</p><script>x()</script>'),
    ).toBe('One & two\n\nThree — four');
  });
});

describe('a Google Doc as Markdown', () => {
  const run = (content: string, textStyle: Record<string, unknown> = {}) => ({
    textRun: { content, textStyle },
  });
  const doc = {
    lists: {
      b: {
        listProperties: {
          nestingLevels: [{ glyphType: 'GLYPH_TYPE_UNSPECIFIED', glyphSymbol: '●' }],
        },
      },
      n: { listProperties: { nestingLevels: [{ glyphType: 'DECIMAL' }] } },
      c: { listProperties: { nestingLevels: [{ glyphType: 'GLYPH_TYPE_UNSPECIFIED' }] } },
    },
    body: {
      content: [
        { sectionBreak: {} },
        {
          paragraph: {
            paragraphStyle: { namedStyleType: 'TITLE' },
            elements: [run('Trip plan\n')],
          },
        },
        {
          paragraph: {
            elements: [
              run('Bring '),
              run('the tent', { bold: true }),
              run(' and '),
              run('docs', { link: { url: 'https://example.com/d' } }),
              run('\n'),
            ],
          },
        },
        { paragraph: { bullet: { listId: 'b' }, elements: [run('Stove\n')] } },
        { paragraph: { bullet: { listId: 'n' }, elements: [run('Pack\n')] } },
        { paragraph: { bullet: { listId: 'n' }, elements: [run('Drive\n')] } },
        {
          paragraph: {
            bullet: { listId: 'c' },
            elements: [run('Book site\n', { strikethrough: true })],
          },
        },
        {
          table: {
            tableRows: [
              {
                tableCells: [
                  { content: [{ paragraph: { elements: [run('Day')] } }] },
                  { content: [{ paragraph: { elements: [run('Where')] } }] },
                ],
              },
              {
                tableCells: [
                  { content: [{ paragraph: { elements: [run('Fri')] } }] },
                  { content: [{ paragraph: { elements: [run('Lake | north')] } }] },
                ],
              },
            ],
          },
        },
      ],
    },
  };
  it('keeps headings, styles, links, lists, checklists and tables', () => {
    expect(docToMarkdown(doc)).toBe(
      [
        '# Trip plan',
        '',
        'Bring **the tent** and [docs](https://example.com/d)',
        '',
        '- Stove',
        '1. Pack',
        '2. Drive',
        '- [x] Book site',
        '',
        '| Day | Where |',
        '| --- | --- |',
        '| Fri | Lake \\| north |',
        '',
      ].join('\n'),
    );
  });
  it('several tabs get a heading each', () => {
    const tabbed = {
      tabs: [
        {
          tabProperties: { title: 'One' },
          documentTab: { body: { content: [{ paragraph: { elements: [run('a\n')] } }] } },
        },
        {
          tabProperties: { title: 'Two' },
          documentTab: { body: { content: [{ paragraph: { elements: [run('b\n')] } }] } },
        },
      ],
    };
    expect(docToMarkdown(tabbed)).toBe('# One\n\na\n\n# Two\n\nb\n');
  });
});
