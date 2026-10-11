import { readFileSync } from 'node:fs';
import type {
  AgentToolResult,
  ExtensionAPI,
  ExtensionContext,
  ToolDefinition,
} from '@mariozechner/pi-coding-agent';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AddressBook } from './address-book.js';
import {
  APPLE_APPS,
  APPLE_APPS_ENV,
  APPLE_CALENDAR_LIST_TOOL,
  APPLE_CONNECTOR_TOOLS,
  APPLE_CONTACTS_SEARCH_TOOL,
  APPLE_MESSAGES_RECENT_TOOL,
  APPLE_MESSAGES_SEND_TOOL,
  APPLE_STATUS_TOOL,
  type MacConnectorsOptions,
  parseAppleReadOnly,
  registerMacConnectors,
} from './index.js';
import { type SqliteProcessResult, type SqliteRunner, systemSqliteRunner } from './messages.js';
import type { OsascriptProcessResult, OsascriptRunner } from './osascript.js';
import { addressBookSql, buildDb, chatDbSql, SAM } from './test-chatdb.js';

const calendarOut = readFileSync(
  new URL('./fixtures/calendar-events.txt', import.meta.url),
  'utf8',
);

// biome-ignore lint/suspicious/noExplicitAny: tool params/details vary per tool in this registry map.
type AnyTool = ToolDefinition<any, any, any>;

/** A Contacts view that knows nobody and never touches a real database. */
const emptyBook = () =>
  new AddressBook({
    sqlite: deniedSqlite(),
    osascript: osaReturning({}),
    dbPaths: () => [],
  });

function collectPi(options: MacConnectorsOptions): Map<string, AnyTool> {
  const tools = new Map<string, AnyTool>();
  const pi = {
    registerTool(def: AnyTool): void {
      tools.set(def.name, def);
    },
  } as unknown as ExtensionAPI;
  registerMacConnectors(pi, { addressBook: emptyBook(), ...options });
  return tools;
}

function osaReturning(over: Partial<OsascriptProcessResult>): OsascriptRunner {
  return {
    async run() {
      return { stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false, ...over };
    },
  };
}
function sqliteReturning(over: Partial<SqliteProcessResult>): SqliteRunner {
  return {
    async query() {
      return { stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false, ...over };
    },
  };
}
function deniedSqlite(): SqliteRunner {
  return sqliteReturning({ exitCode: 1, stderr: 'Error: unable to open database file' });
}

const ctx = {} as unknown as ExtensionContext;
function run(tool: AnyTool, params: unknown, c = ctx): Promise<AgentToolResult<unknown>> {
  return tool.execute('call-1', params, undefined, undefined, c);
}
const text = (r: AgentToolResult<unknown>) => {
  const first = r.content[0];
  return first?.type === 'text' ? first.text : '';
};

describe('Apple apps is a connector, off unless switched on', () => {
  afterEach(() => {
    delete process.env[APPLE_APPS_ENV];
  });

  it('with nothing on, only `apple status` registers — and it says where to turn it on', async () => {
    const tools = collectPi({ platform: 'darwin', apps: [] });
    expect([...tools.keys()]).toEqual([APPLE_STATUS_TOOL]);
    const out = text(await run(tools.get(APPLE_STATUS_TOOL) as AnyTool, {}));
    expect(out).toMatch(/Apple apps is OFF/);
    expect(out).toMatch(/Settings → Extensions → Apple apps/);
  });

  it('absent env means off (a pi started outside the app)', () => {
    const tools = collectPi({ platform: 'darwin' });
    expect([...tools.keys()]).toEqual([APPLE_STATUS_TOOL]);
  });

  it('registers exactly the ticked apps, read from PI_DESKTOP_APPLE_APPS', () => {
    process.env[APPLE_APPS_ENV] = 'calendar, notes, nonsense';
    const tools = collectPi({ platform: 'darwin' });
    expect([...tools.keys()]).toEqual([
      'apple_status',
      'apple_calendar_list',
      'apple_calendar_create',
      'apple_notes_search',
      'apple_notes_read',
      'apple_notes_create',
    ]);
  });

  it('with everything on and sending switched on, every tool registers', () => {
    const tools = collectPi({ platform: 'darwin', apps: APPLE_APPS, readOnly: [] });
    expect(new Set(tools.keys())).toEqual(new Set(APPLE_CONNECTOR_TOOLS));
  });

  it('status names what is on, what is off, and the Messages history state', async () => {
    const tools = collectPi({
      platform: 'darwin',
      apps: ['calendar', 'messages'],
      readOnly: [],
      sqlite: deniedSqlite(),
    });
    const out = text(await run(tools.get(APPLE_STATUS_TOOL) as AnyTool, {}));
    expect(out).toMatch(/ON for: Calendar, Messages/);
    expect(out).toMatch(/Off: Mail, Contacts, Reminders, Notes/);
    expect(out).toMatch(/Messages history: not readable yet — .*Full Disk Access/);
    expect(out).toMatch(/always asks the user first/);
  });
});

describe('the apps, through their tools', () => {
  it('calendar list returns structured events + a readable summary', async () => {
    const tools = collectPi({
      platform: 'darwin',
      apps: ['calendar'],
      osascript: osaReturning({ stdout: calendarOut }),
    });
    const result = await run(tools.get(APPLE_CALENDAR_LIST_TOOL) as AnyTool, { calendar: 'Work' });
    expect((result.details as { count: number }).count).toBe(2);
    expect(text(result)).toContain('Team Standup');
  });

  it('degrades off-platform (macOS-only), never throwing', async () => {
    const tools = collectPi({ platform: 'linux', apps: ['calendar'] });
    expect(text(await run(tools.get(APPLE_CALENDAR_LIST_TOOL) as AnyTool, {}))).toContain(
      'macOS-only',
    );
  });

  it('contacts search reports an empty query as a normal result', async () => {
    const tools = collectPi({ platform: 'darwin', apps: ['contacts'] });
    expect(
      text(await run(tools.get(APPLE_CONTACTS_SEARCH_TOOL) as AnyTool, { query: '' })),
    ).toContain('non-empty query');
  });

  it('messages recent surfaces the Full Disk Access gate in text + details', async () => {
    const tools = collectPi({ platform: 'darwin', apps: ['messages'], sqlite: deniedSqlite() });
    const result = await run(tools.get(APPLE_MESSAGES_RECENT_TOOL) as AnyTool, {});
    expect((result.details as { needsFullDiskAccess: boolean }).needsFullDiskAccess).toBe(true);
    expect(text(result)).toContain('Full Disk Access');
  });

  describe('on a fake chat.db', () => {
    let chatDbPath: string;
    let book: AddressBook;
    beforeAll(() => {
      chatDbPath = buildDb(chatDbSql(), 'chat.db');
      const ab = buildDb(addressBookSql(), 'AddressBook-v22.abcddb');
      book = new AddressBook({
        sqlite: systemSqliteRunner(),
        osascript: osaReturning({}),
        dbPaths: () => [ab],
      });
    });

    it('recent --with a contact name reads that person, named, with decoded text', async () => {
      const tools = collectPi({
        platform: 'darwin',
        apps: ['messages'],
        sqlite: systemSqliteRunner(),
        chatDbPath,
        addressBook: book,
      });
      const out = text(
        await run(tools.get(APPLE_MESSAGES_RECENT_TOOL) as AnyTool, { with: 'Sam Rivera' }),
      );
      expect(out).toMatch(/with Sam Rivera/);
      expect(out).toContain('Sam Rivera (unread)\n    Running late \u{1F604} save me a seat');
      expect(out).not.toContain(SAM);
    });

    it('chats lists conversations by name', async () => {
      const tools = collectPi({
        platform: 'darwin',
        apps: ['messages'],
        sqlite: systemSqliteRunner(),
        chatDbPath,
        addressBook: book,
      });
      const out = text(await run(tools.get('apple_messages_chats') as AnyTool, {}));
      expect(out).toMatch(/\[1\] Sam Rivera · 1 unread/);
      expect(out).toMatch(
        /\[2\] Weekend Trip \(group\) · 1 unread[\s\S]*id: iMessage;\+;chat900001/,
      );
    });
  });
});

describe('apple messages send asks every time (tool-bus confirmOutward)', () => {
  let book: AddressBook;
  beforeAll(() => {
    const ab = buildDb(addressBookSql(), 'AddressBook-v22.abcddb');
    book = new AddressBook({
      sqlite: systemSqliteRunner(),
      osascript: osaReturning({}),
      dbPaths: () => [ab],
    });
  });
  afterEach(() => {
    delete process.env.PI_DESKTOP_SUBAGENT_DEPTH;
  });

  const sendTool = (calls: { script: string; args: string[] }[]) =>
    collectPi({
      platform: 'darwin',
      apps: ['messages'],
      // Sending switched on (the default is read only — see the test below).
      readOnly: [],
      addressBook: book,
      sqlite: deniedSqlite(),
      osascript: {
        async run(scriptLines: readonly string[], args: readonly string[]) {
          calls.push({ script: scriptLines.join('\n'), args: [...args] });
          return { stdout: 'OK', stderr: '', exitCode: 0, timedOut: false, truncated: false };
        },
      },
    }).get(APPLE_MESSAGES_SEND_TOOL) as AnyTool;
  const askCtx = (answer: boolean, asked: string[]) =>
    ({
      hasUI: true,
      ui: {
        async confirm(title: string, body: string) {
          asked.push(`${title} | ${body}`);
          return answer;
        },
      },
    }) as unknown as ExtensionContext;

  it('sends only after a yes, to the one resolved handle, and showed the name, handle and exact text', async () => {
    const calls: { script: string; args: string[] }[] = [];
    const asked: string[] = [];
    const msg = 'Running ten minutes late — order for me?';
    const res = await run(sendTool(calls), { to: 'Jo Park', text: msg }, askCtx(true, asked));
    expect(asked).toEqual([`Send this iMessage to Jo Park (Jo.Park@example.com)? | ${msg}`]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual(['Jo.Park@example.com', msg]);
    expect((res.details as { sent: boolean }).sent).toBe(true);
  });

  it('a no sends nothing and says so', async () => {
    const calls: { script: string; args: string[] }[] = [];
    const res = await run(sendTool(calls), { to: '+15555550100', text: 'hi' }, askCtx(false, []));
    expect(calls).toHaveLength(0);
    expect(text(res)).toMatch(/Not sent: the user chose not to send/);
  });

  it('with nobody to ask (no UI, or inside a subagent), nothing is sent', async () => {
    const calls: { script: string; args: string[] }[] = [];
    const res = await run(sendTool(calls), { to: '+15555550100', text: 'hi' }, ctx);
    expect(calls).toHaveLength(0);
    expect(text(res)).toMatch(/nobody is here to approve/);
    process.env.PI_DESKTOP_SUBAGENT_DEPTH = '1';
    const asked: string[] = [];
    await run(sendTool(calls), { to: '+15555550100', text: 'hi' }, askCtx(true, asked));
    expect(asked).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('a name that means two people never reaches the dialog or the send', async () => {
    const calls: { script: string; args: string[] }[] = [];
    const asked: string[] = [];
    const res = await run(sendTool(calls), { to: 'Sam', text: 'hi' }, askCtx(true, asked));
    expect(asked).toHaveLength(0);
    expect(calls).toHaveLength(0);
    expect(text(res)).toMatch(/several contacts match "Sam"/);
  });

  it('a group send goes to the chat id and asks with the group in the title', async () => {
    const calls: { script: string; args: string[] }[] = [];
    const asked: string[] = [];
    await run(
      sendTool(calls),
      { chat: 'iMessage;+;chat900001', text: 'tent is packed' },
      askCtx(true, asked),
    );
    expect(asked[0]).toBe(
      'Send this iMessage to the group "iMessage;+;chat900001"? | tent is packed',
    );
    expect(calls[0]?.script).toContain('send (item 2 of argv) to chat id (item 1 of argv)');
    expect(calls[0]?.args).toEqual(['iMessage;+;chat900001', 'tent is packed']);
  });
});

describe('Messages is read only by default (the user, 2026-10-10)', () => {
  const tools = (options: MacConnectorsOptions) =>
    collectPi({
      platform: 'darwin',
      apps: ['messages', 'mail'],
      sqlite: deniedSqlite(),
      ...options,
    });

  it('with no setting at all, there is no send command — only reading', () => {
    const saved = process.env.PI_DESKTOP_APPLE_READ_ONLY;
    delete process.env.PI_DESKTOP_APPLE_READ_ONLY;
    try {
      const names = [...tools({}).keys()];
      expect(names).not.toContain(APPLE_MESSAGES_SEND_TOOL);
      expect(names).toContain('apple_messages_recent');
      expect(names).toContain('apple_mail_read');
    } finally {
      if (saved !== undefined) process.env.PI_DESKTOP_APPLE_READ_ONLY = saved;
    }
  });

  it('the env the app sets decides: "messages" keeps it read only, empty turns sending on', () => {
    expect(parseAppleReadOnly('messages')).toEqual(['messages']);
    expect(parseAppleReadOnly('')).toEqual([]);
    expect(parseAppleReadOnly(undefined)).toEqual(['messages']);
    // Only apps that can send are governed.
    expect(parseAppleReadOnly('mail,calendar')).toEqual([]);
    expect([...tools({ readOnly: [] }).keys()]).toContain(APPLE_MESSAGES_SEND_TOOL);
  });

  it('status says Messages is read only, and where to change it', async () => {
    const status = tools({ readOnly: ['messages'] }).get('apple_status') as AnyTool;
    const r = await status.execute('s', {}, undefined, undefined, undefined as never);
    const text = (r.content[0] as { text: string }).text;
    expect(text).toMatch(/Messages is READ ONLY/);
    expect(text).toMatch(/Settings → Extensions → Apple apps/);
  });
});
