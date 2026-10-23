import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
  AgentToolResult,
  ExtensionAPI,
  ExtensionContext,
  ToolDefinition,
} from '@mariozechner/pi-coding-agent';
import { describe, expect, it } from 'vitest';
import { eventBody, eventFromRaw } from './api/calendar.js';
import { parseRows } from './api/sheets.js';
import { apiErrorText, signedOutText } from './errors.js';
import { GoogleClient, googleId } from './http.js';
import { type GoogleWorkspaceOptions, insideWorkspace, registerGoogleWorkspace } from './index.js';
import { missingServices, scopesFor } from './scopes.js';
import { b64u, fakeGoogle, type Route } from './test-fetch.js';
import { GOOGLE_CONNECTOR_TOOLS, googleToolsFor, parseGoogleReadOnly } from './tool-names.js';

// biome-ignore lint/suspicious/noExplicitAny: tool params/details vary per tool.
type AnyTool = ToolDefinition<any, any, any>;

function tools(opts: GoogleWorkspaceOptions): Map<string, AnyTool> {
  const map = new Map<string, AnyTool>();
  const pi = {
    registerTool(def: AnyTool) {
      map.set(def.name, def);
    },
  } as unknown as ExtensionAPI;
  registerGoogleWorkspace(pi, { env: {}, bridge: null, ...opts });
  return map;
}

const text = (r: AgentToolResult<unknown>) => {
  const c = r.content[0];
  return c?.type === 'text' ? c.text : '';
};
const run = (t: AnyTool | undefined, params: unknown, ctx: unknown = {}) =>
  (t as AnyTool).execute('c', params, undefined, undefined, ctx as ExtensionContext);

const askCtx = (answer: boolean, asked: string[]) => ({
  hasUI: true,
  ui: {
    async confirm(title: string, body: string) {
      asked.push(`${title} | ${body}`);
      return answer;
    },
  },
});

function client(routes: readonly Route[]) {
  const google = fakeGoogle(routes);
  let tokens = 0;
  const g = new GoogleClient({
    fetch: google.fetch,
    tokens: {
      async token(force) {
        tokens += 1;
        return force ? 'fresh-token' : 'fake-token';
      },
    },
  });
  return { g, seen: google.seen, tokenCalls: () => tokens };
}

const MESSAGE = {
  id: 'm1',
  threadId: 't1',
  labelIds: ['UNREAD', 'INBOX'],
  snippet: 'Are we still on for six?',
  payload: {
    mimeType: 'multipart/alternative',
    headers: [
      { name: 'From', value: 'Sam Rivera <sam@example.com>' },
      { name: 'To', value: 'me@example.com' },
      { name: 'Subject', value: 'Dinner' },
      { name: 'Date', value: 'Thu, 8 Oct 2026 18:00:00 -0700' },
      { name: 'Message-ID', value: '<m1@mail.example.com>' },
    ],
    parts: [{ mimeType: 'text/plain', body: { data: b64u('Are we still on for six?') } }],
  },
};

const GMAIL: Route[] = [
  { method: 'GET', match: /\/messages\?/, reply: () => ({ json: { messages: [{ id: 'm1' }] } }) },
  { method: 'GET', match: /\/messages\/m1\?/, reply: () => ({ json: MESSAGE }) },
  { method: 'POST', match: /\/messages\/send/, reply: () => ({ json: { id: 'sent1' } }) },
  {
    method: 'POST',
    match: /\/drafts$/,
    reply: () => ({ json: { id: 'd1', message: { id: 'm9' } } }),
  },
  {
    method: 'GET',
    match: /\/drafts\/d1/,
    reply: () => ({
      json: {
        id: 'd1',
        message: {
          ...MESSAGE,
          id: 'm9',
          payload: {
            ...MESSAGE.payload,
            headers: [
              { name: 'To', value: 'jo@example.com' },
              { name: 'Subject', value: 'Re: Dinner' },
            ],
            parts: [{ mimeType: 'text/plain', body: { data: b64u('Yes — see you at six.') } }],
          },
        },
      },
    }),
  },
  { method: 'POST', match: /\/drafts\/send/, reply: () => ({ json: { id: 'sent2' } }) },
];

describe('what registers', () => {
  it('off: only `google status`, which says where to turn it on', async () => {
    const t = tools({ state: 'off' });
    expect([...t.keys()]).toEqual(['google_status']);
    expect(text(await run(t.get('google_status'), {}))).toMatch(
      /Google Workspace is OFF[\s\S]*Settings → Extensions → Google Workspace/,
    );
  });
  it('on but not signed in: only `google status`, saying to finish setup', async () => {
    const t = tools({ state: 'setup' });
    expect([...t.keys()]).toEqual(['google_status']);
    expect(text(await run(t.get('google_status'), {}))).toMatch(/not signed in yet/);
  });
  it('signed in: the ticked services; read-only registers nothing that writes', () => {
    const { g } = client([]);
    const ro = tools({ state: 'on', services: ['mail', 'calendar'], access: 'read', client: g });
    expect([...ro.keys()]).toEqual([
      'google_status',
      'google_mail_search',
      'google_mail_read',
      'google_calendar_list',
    ]);
    const all = tools({
      state: 'on',
      services: ['mail', 'calendar', 'drive', 'docs', 'sheets', 'tasks', 'contacts'],
      access: 'read-write',
      // Gmail sending switched on (it is read only by default — see below).
      readOnly: [],
      client: g,
    });
    expect(new Set(all.keys())).toEqual(new Set(GOOGLE_CONNECTOR_TOOLS));
  });
  it('Gmail is read only by default: read-write access still registers no draft or send', () => {
    const { g } = client([]);
    const names = [
      ...tools({
        state: 'on',
        services: ['mail', 'calendar'],
        access: 'read-write',
        client: g,
      }).keys(),
    ];
    expect(names).toContain('google_mail_read');
    expect(names).not.toContain('google_mail_draft');
    expect(names).not.toContain('google_mail_send');
    // Other services still write at read-write.
    expect(names).toContain('google_calendar_create');
    expect(parseGoogleReadOnly(undefined)).toEqual(['mail']);
    expect(parseGoogleReadOnly('')).toEqual([]);
    expect(parseGoogleReadOnly('mail,drive')).toEqual(['mail']);
    expect(googleToolsFor(['mail'], 'read-write', ['mail'])).toEqual([
      'google_mail_search',
      'google_mail_read',
    ]);
  });
  it('a read-only Gmail signs in asking Google only to read mail', () => {
    const ro = scopesFor(['mail'], 'read-write', ['mail']);
    expect(ro.some((sc) => sc.endsWith('gmail.readonly'))).toBe(true);
    expect(ro.some((sc) => sc.endsWith('gmail.compose'))).toBe(false);
    expect(scopesFor(['mail'], 'read-write').some((sc) => sc.endsWith('gmail.compose'))).toBe(true);
    // A grant of reading alone is enough while read only; sending needs one more sign-in.
    const grant = ['openid', ...ro];
    expect(missingServices(grant, ['mail'], 'read-write', ['mail'])).toEqual([]);
    expect(missingServices(grant, ['mail'], 'read-write')).toEqual(['mail']);
  });
  it('reads the services from the env main publishes', () => {
    const { g } = client([]);
    const t = tools({
      env: {
        BOBBLE_GOOGLE: 'tasks,nonsense',
        BOBBLE_GOOGLE_STATE: 'on',
        BOBBLE_GOOGLE_ACCESS: 'read',
      },
      client: g,
    });
    expect([...t.keys()]).toEqual(['google_status', 'google_tasks_list']);
  });
});

describe('Gmail', () => {
  it('search lists headers with the id to read', async () => {
    const { g, seen } = client(GMAIL);
    const t = tools({ state: 'on', services: ['mail'], readOnly: [], client: g });
    const out = text(await run(t.get('google_mail_search'), { query: 'from:sam' }));
    expect(out).toContain('[1] Dinner (unread)');
    expect(out).toContain('from Sam Rivera <sam@example.com>');
    expect(out).toContain('id: m1');
    expect(new URL(seen[0]?.url ?? '').searchParams.get('q')).toBe('from:sam');
  });

  it('send with no yes never reaches the send endpoint', async () => {
    for (const ctx of [{}, askCtx(false, [])]) {
      const { g, seen } = client(GMAIL);
      const t = tools({ state: 'on', services: ['mail'], readOnly: [], client: g });
      const res = await run(
        t.get('google_mail_send'),
        { to: 'jo@example.com', subject: 'Hi', body: 'Hello' },
        ctx,
      );
      expect(seen.some((r) => /\/send/.test(r.url))).toBe(false);
      expect(text(res)).toMatch(/^Not sent:/);
    }
  });

  it('a yes sends exactly once, after showing the recipients and exact text; a reply is threaded', async () => {
    const { g, seen } = client(GMAIL);
    const asked: string[] = [];
    const t = tools({ state: 'on', services: ['mail'], readOnly: [], client: g });
    const res = await run(
      t.get('google_mail_send'),
      { to: 'sam@example.com', body: 'Yes, six works.', reply_to: 'm1' },
      askCtx(true, asked),
    );
    expect(asked).toEqual([
      'Send this email to sam@example.com? | Subject: Re: Dinner\n\nYes, six works.',
    ]);
    const sends = seen.filter((r) => /\/messages\/send/.test(r.url));
    expect(sends).toHaveLength(1);
    const sent = JSON.parse(sends[0]?.body ?? '{}') as { raw: string; threadId: string };
    expect(sent.threadId).toBe('t1');
    const mime = Buffer.from(sent.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
      'utf8',
    );
    expect(mime).toContain('In-Reply-To: <m1@mail.example.com>');
    expect(mime).toContain('Subject: Re: Dinner');
    expect(text(res)).toMatch(/^Sent the email/);
  });

  it('a draft is saved without asking; sending it asks with the draft’s own words', async () => {
    const { g, seen } = client(GMAIL);
    const asked: string[] = [];
    const t = tools({ state: 'on', services: ['mail'], readOnly: [], client: g });
    expect(
      text(
        await run(t.get('google_mail_draft'), {
          to: 'jo@example.com',
          subject: 'Re: Dinner',
          body: 'Yes',
        }),
      ),
    ).toMatch(/Nothing was sent\. draft id: d1/);
    await run(t.get('google_mail_send'), { draft: 'd1' }, askCtx(true, asked));
    expect(asked).toEqual([
      'Send this email to jo@example.com? | Subject: Re: Dinner\n\nYes — see you at six.',
    ]);
    expect(seen.filter((r) => /\/drafts\/send/.test(r.url))).toHaveLength(1);
  });
});

describe('Calendar', () => {
  const routes: Route[] = [
    {
      method: 'GET',
      match: /\/calendars\/primary\/events\?/,
      reply: () => ({
        json: {
          items: [
            {
              id: 'e1',
              summary: 'Holiday',
              start: { date: '2026-10-12' },
              end: { date: '2026-10-13' },
            },
            {
              id: 'e2',
              summary: 'Standup',
              start: { dateTime: '2026-10-12T09:00:00-07:00' },
              end: { dateTime: '2026-10-12T09:15:00-07:00' },
              attendees: [{ email: 'me@example.com', self: true }, { email: 'jo@example.com' }],
            },
            { id: 'e3', status: 'cancelled' },
          ],
        },
      }),
    },
    {
      method: 'POST',
      match: /\/calendars\/primary\/events/,
      reply: (req) => ({ json: { id: 'new', ...JSON.parse(req.body ?? '{}') } }),
    },
  ];

  it('lists all-day (end shown inclusive) and timed events; drops cancelled', async () => {
    const { g } = client(routes);
    const t = tools({ state: 'on', services: ['calendar'], client: g });
    const out = text(
      await run(t.get('google_calendar_list'), { from: '2026-10-12', to: '2026-10-13' }),
    );
    expect(out).toContain('[1] Holiday\n    2026-10-12 (all day)');
    expect(out).toContain(
      '[2] Standup\n    2026-10-12T09:00:00-07:00 → 2026-10-12T09:15:00-07:00\n    with jo@example.com',
    );
    expect(out).not.toContain('e3');
  });

  it('with attendees it asks first (Google emails invitations); without, it just adds the event', async () => {
    const { g, seen } = client(routes);
    const t = tools({ state: 'on', services: ['calendar'], access: 'read-write', client: g });
    const asked: string[] = [];
    await run(
      t.get('google_calendar_create'),
      { title: 'Lunch', start: '2026-10-14 12:00', end: '2026-10-14 13:00' },
      askCtx(true, asked),
    );
    expect(asked).toHaveLength(0);
    const refused = await run(
      t.get('google_calendar_create'),
      {
        title: 'Review',
        start: '2026-10-15 10:00',
        end: '2026-10-15 11:00',
        attendees: 'jo@example.com, sam@example.com',
      },
      askCtx(false, asked),
    );
    expect(asked[0]).toMatch(
      /^Add "Review" and email invitations to jo@example\.com, sam@example\.com\?/,
    );
    expect(text(refused)).toMatch(/Not sent/);
    const posts = seen.filter((r) => r.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(new URL(posts[0]?.url ?? '').searchParams.get('sendUpdates')).toBe('none');
  });

  it('a bare date makes an all-day event whose end is the day after the last day', () => {
    expect(eventBody({ title: 'Trip', start: '2026-10-20', end: '2026-10-22' })).toMatchObject({
      start: { date: '2026-10-20' },
      end: { date: '2026-10-23' },
    });
    expect(
      eventFromRaw({ id: 'x', start: { date: '2026-10-20' }, end: { date: '2026-10-23' } }).end,
    ).toBe('2026-10-22');
  });
});

describe('Drive, Sheets, Tasks, Contacts', () => {
  it('reads a Doc as Markdown through Drive’s export when Docs is off', async () => {
    const { g, seen } = client([
      {
        method: 'GET',
        match: /\/files\/1DocIdAbCdEfGh\?/,
        reply: () => ({
          json: {
            id: '1DocIdAbCdEfGh',
            name: 'Plan',
            mimeType: 'application/vnd.google-apps.document',
          },
        }),
      },
      {
        method: 'GET',
        match: /\/files\/1DocIdAbCdEfGh\/export/,
        reply: () => ({ text: '# Plan\n\n- tent\n' }),
      },
    ]);
    const t = tools({ state: 'on', services: ['drive'], client: g });
    const out = text(
      await run(t.get('google_drive_read'), {
        id: 'https://docs.google.com/document/d/1DocIdAbCdEfGh/edit',
      }),
    );
    expect(out).toContain('Plan (markdown)');
    expect(out).toContain('- tent');
    expect(new URL(seen[1]?.url ?? '').searchParams.get('mimeType')).toBe('text/markdown');
  });

  it('download writes inside the working folder only', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'pd-gws-'));
    const { g } = client([
      {
        method: 'GET',
        match: /\/files\/f1\?fields/,
        reply: () => ({ json: { id: 'f1', name: 'notes.txt', mimeType: 'text/plain' } }),
      },
      { method: 'GET', match: /\/files\/f1\?alt=media/, reply: () => ({ text: 'hello' }) },
    ]);
    const t = tools({
      state: 'on',
      services: ['drive'],
      client: g,
      env: { BOBBLE_FS_FENCE: '1', BOBBLE_WORKSPACE_ROOT: root },
    });
    expect(
      text(await run(t.get('google_drive_download'), { id: 'f1', out: '../escape.txt' })),
    ).toMatch(/inside the working folder/);
    expect(
      text(await run(t.get('google_drive_download'), { id: 'f1', out: 'in/notes.txt' })),
    ).toMatch(/Saved notes\.txt as in\/notes\.txt/);
    expect(readFileSync(path.join(root, 'in/notes.txt'), 'utf8')).toBe('hello');
    expect(insideWorkspace('/etc/hosts', root, true)).toBeNull();
    expect(insideWorkspace('/etc/hosts', root, false)).toBe('/etc/hosts');
  });

  it('upload: a .md becomes a Google Doc in the person’s own Drive', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'pd-gws-'));
    writeFileSync(path.join(root, 'plan.md'), '# Plan');
    const { g, seen } = client([
      {
        method: 'POST',
        match: /upload\/drive\/v3\/files/,
        reply: () => ({
          json: { id: 'u1', name: 'plan', mimeType: 'application/vnd.google-apps.document' },
        }),
      },
    ]);
    const t = tools({
      state: 'on',
      services: ['drive'],
      access: 'read-write',
      client: g,
      env: { BOBBLE_FS_FENCE: '1', BOBBLE_WORKSPACE_ROOT: root },
    });
    expect(text(await run(t.get('google_drive_upload'), { path: 'plan.md' }))).toMatch(
      /a Google Doc\)\. Shared with nobody/,
    );
    expect(seen[0]?.body).toContain('"mimeType":"application/vnd.google-apps.document"');
    expect(seen[0]?.body).toContain('Content-Type: text/markdown');
  });

  it('upload: a .pptx becomes Google Slides, a .docx a Doc; a mismatch is refused', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'pd-gws-'));
    writeFileSync(path.join(root, 'deck.pptx'), 'PK');
    writeFileSync(path.join(root, 'report.docx'), 'PK');
    const { g, seen } = client([
      {
        method: 'POST',
        match: /upload\/drive\/v3\/files/,
        reply: () => ({ json: { id: 'u2', name: 'deck', mimeType: 'x' } }),
      },
    ]);
    const t = tools({
      state: 'on',
      services: ['drive'],
      access: 'read-write',
      client: g,
      env: { BOBBLE_FS_FENCE: '1', BOBBLE_WORKSPACE_ROOT: root },
    });
    const up = t.get('google_drive_upload');
    expect(text(await run(up, { path: 'deck.pptx', as: 'slides' }))).toMatch(
      /a Google Slides deck\)\. Shared with nobody/,
    );
    expect(seen[0]?.body).toContain('"name":"deck"');
    expect(seen[0]?.body).toContain('"mimeType":"application/vnd.google-apps.presentation"');
    expect(seen[0]?.body).toContain('presentationml.presentation');
    expect(text(await run(up, { path: 'report.docx', as: 'doc' }))).toMatch(/a Google Doc\)/);
    expect(seen[1]?.body).toContain('"mimeType":"application/vnd.google-apps.document"');
    // Kept as the file it is unless asked.
    await run(up, { path: 'report.docx' });
    expect(seen[2]?.body).not.toContain('vnd.google-apps');
    expect(text(await run(up, { path: 'report.docx', as: 'slides' }))).toMatch(
      /Not uploaded: Drive cannot turn a \.docx into a Google Slides deck\. --as slides takes \.pptx/,
    );
    expect(seen).toHaveLength(3);
  });

  it('sheets read as CSV from the first sheet; write takes CSV or JSON rows', async () => {
    const { g, seen } = client([
      {
        method: 'GET',
        match: /spreadsheets\/s1\?fields/,
        reply: () => ({ json: { sheets: [{ properties: { title: "Q4 'plan'" } }] } }),
      },
      {
        method: 'GET',
        match: /spreadsheets\/s1\/values\//,
        reply: () => ({
          json: {
            range: "'Q4 ''plan'''!A1:B2",
            values: [
              ['Item', 'Cost'],
              ['Tent, 2p', '120'],
            ],
          },
        }),
      },
      {
        method: 'POST',
        match: /:append/,
        reply: () => ({ json: { updates: { updatedRange: 'A3:B3', updatedCells: 2 } } }),
      },
    ]);
    const t = tools({ state: 'on', services: ['sheets'], access: 'read-write', client: g });
    expect(text(await run(t.get('google_sheets_read'), { id: 's1' }))).toContain(
      'Item,Cost\n"Tent, 2p",120',
    );
    expect(decodeURIComponent(seen[1]?.url ?? '')).toContain("values/'Q4 ''plan'''");
    expect(
      text(
        await run(t.get('google_sheets_write'), {
          id: 's1',
          range: 'A1',
          values: 'Stove,40',
          append: true,
        }),
      ),
    ).toBe('Appended 2 cell(s) at A3:B3.');
    expect(parseRows('[["a",1],["b",2]]')).toEqual([
      ['a', '1'],
      ['b', '2'],
    ]);
    expect(parseRows('x,"y, z"\n"q""r",s')).toEqual([
      ['x', 'y, z'],
      ['q"r', 's'],
    ]);
  });

  it('tasks and contacts', async () => {
    const { g } = client([
      {
        method: 'GET',
        match: /users\/@me\/lists/,
        reply: () => ({ json: { items: [{ id: 'L1', title: 'My Tasks' }] } }),
      },
      {
        method: 'GET',
        match: /lists\/L1\/tasks/,
        reply: () => ({
          json: {
            items: [{ id: 'k', title: 'Call the plumber', due: '2026-10-12T00:00:00.000Z' }],
          },
        }),
      },
      {
        method: 'GET',
        match: /searchContacts/,
        reply: () => ({
          json: {
            results: [
              {
                person: {
                  names: [{ displayName: 'Jo Park' }],
                  emailAddresses: [{ value: 'jo@example.com' }],
                },
              },
            ],
          },
        }),
      },
    ]);
    const t = tools({ state: 'on', services: ['tasks', 'contacts'], client: g });
    expect(text(await run(t.get('google_tasks_list'), {}))).toContain(
      '[1] [ ] Call the plumber (due 2026-10-12)',
    );
    expect(text(await run(t.get('google_contacts_search'), { query: 'jo' }))).toContain(
      '[1] Jo Park\n    emails: jo@example.com',
    );
  });
});

describe('every failure is a sentence with its fix', () => {
  it('a 401 refreshes once and retries', async () => {
    let calls = 0;
    const { g, tokenCalls } = client([
      { method: 'GET', match: /lists\/L\/tasks/, reply: () => ({ json: { items: [] } }) },
      {
        method: 'GET',
        match: /users\/@me\/lists/,
        reply: (req) => {
          calls += 1;
          return req.headers.Authorization === 'Bearer fresh-token'
            ? { json: { items: [{ id: 'L', title: 'T' }] } }
            : { status: 401, json: { error: { code: 401 } } };
        },
      },
    ]);
    const t = tools({ state: 'on', services: ['tasks'], client: g });
    expect(text(await run(t.get('google_tasks_list'), {}))).toBe('No tasks in "T".');
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(tokenCalls()).toBeGreaterThanOrEqual(2);
  });

  it('an API that is off names it and gives Google’s link', () => {
    const body = {
      error: {
        code: 403,
        message:
          'Gmail API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=123 then retry.',
        errors: [{ reason: 'accessNotConfigured' }],
        details: [
          {
            reason: 'SERVICE_DISABLED',
            metadata: {
              activationUrl:
                'https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=123',
            },
          },
        ],
      },
    };
    expect(apiErrorText(403, body, 'mail')).toBe(
      "The Gmail API is turned off in the Google Cloud project behind Bobble's sign-in key. Turn it on here: https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=123 — then try again.",
    );
  });

  it('a missing grant says to sign in again and tick it; offline says so', async () => {
    expect(
      apiErrorText(403, { error: { errors: [{ reason: 'insufficientPermissions' }] } }, 'drive'),
    ).toMatch(/wasn't given Google Drive access.*Sign in again.*leave that box ticked/);
    const g = new GoogleClient({
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
      tokens: { token: async () => 't' },
    });
    const t = tools({ state: 'on', services: ['tasks'], client: g });
    expect(text(await run(t.get('google_tasks_list'), {}))).toMatch(
      /^Google commands need the internet/,
    );
  });

  it('signed out about a week in: the key is in Testing mode, Publish it', () => {
    const day = 86_400_000;
    expect(signedOutText(0, 7 * day)).toMatch(/Testing mode.*Publish app/);
    expect(signedOutText(0, 30 * day)).not.toMatch(/Testing/);
  });

  it('a link is reduced to its id', () => {
    expect(googleId('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit#gid=0')).toBe(
      '1AbCdEfGhIjKlMn',
    );
    expect(googleId('plainid')).toBe('plainid');
  });
});
