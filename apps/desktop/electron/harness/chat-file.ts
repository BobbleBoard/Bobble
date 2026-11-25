/**
 * AN EXTERNAL AGENT'S CHAT IS A pi SESSION FILE.
 *
 * Claude Code and Codex run in Bobble's chat through bridges (claude-code-bridge.ts,
 * codex-bridge.ts). Every turn they take is written here in pi's own format, so the
 * sidebar lists the chat, reopening rehydrates it, an edit forks it, and switching the
 * harness back to pi carries on with the whole history. The agent's own session or
 * thread id is kept beside the file (`ExternalIds`), so the next message resumes it.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** A finished message in pi's session format. */
export type PiMessage = { role: string; [key: string]: unknown };

interface Entry {
  type: string;
  id?: string;
  parentId?: string | null;
  message?: PiMessage;
  [key: string]: unknown;
}

const hex8 = (): string => randomBytes(4).toString('hex');

/** pi's folder name for a working directory (session-manager getDefaultSessionDir). */
export function sessionDirFor(sessionsDir: string, cwd: string): string {
  return path.join(sessionsDir, `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`);
}

function readEntries(file: string): Entry[] {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .map((l) => JSON.parse(l) as Entry);
  } catch {
    return [];
  }
}

export function textOf(m: PiMessage): string {
  const c = m.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return (c as Array<{ type?: string; text?: string }>)
    .filter((p) => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('');
}

/** About 6k tokens of an earlier chat, at most. */
const TRANSCRIPT_MAX = 24_000;

/** A chat the agent has not seen, as words it can read on its first message. */
export function transcriptOf(messages: readonly PiMessage[]): string {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.role === 'user') lines.push(`User: ${textOf(m)}`);
    else if (m.role === 'assistant') {
      const t = textOf(m).trim();
      const calls = Array.isArray(m.content)
        ? (m.content as Array<{ type?: string; name?: string }>).filter(
            (p) => p.type === 'toolCall',
          )
        : [];
      if (t !== '') lines.push(`Assistant: ${t}`);
      for (const c of calls) lines.push(`(Assistant used ${c.name ?? 'a tool'})`);
    }
  }
  // The newest part when it is long: a handover must fit the model's window.
  const text = lines.join('\n\n');
  return text.length > TRANSCRIPT_MAX ? `…\n\n${text.slice(text.length - TRANSCRIPT_MAX)}` : text;
}

export class ChatFile {
  file: string;
  cwd: string;
  #lastId: string | null = null;
  readonly #sessionsDir: string;

  constructor(sessionsDir: string, cwd: string, file?: string) {
    this.#sessionsDir = sessionsDir;
    this.cwd = cwd;
    this.file = file ?? this.#newPath();
    this.#loadTail();
  }

  #newPath(): string {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(sessionDirFor(this.#sessionsDir, this.cwd), `${ts}_${randomUUID()}.jsonl`);
  }

  #loadTail(): void {
    const entries = readEntries(this.file);
    const header = entries.find((e) => e.type === 'session');
    if (typeof header?.cwd === 'string' && header.cwd !== '' && fs.existsSync(header.cwd)) {
      this.cwd = header.cwd;
    }
    this.#lastId = [...entries].reverse().find((e) => typeof e.id === 'string')?.id ?? null;
  }

  get id(): string {
    return path.basename(this.file, '.jsonl').split('_').pop() ?? '';
  }

  /** Open another chat file. */
  open(file: string): void {
    this.file = file;
    this.#loadTail();
  }

  /** Start a new chat file (written with its first message). */
  fresh(): void {
    this.file = this.#newPath();
    this.#lastId = null;
  }

  #append(entry: Entry): void {
    if (!fs.existsSync(this.file)) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const header = {
        type: 'session',
        version: 3,
        id: this.id || randomUUID(),
        timestamp: new Date().toISOString(),
        cwd: this.cwd,
      };
      fs.writeFileSync(this.file, `${JSON.stringify(header)}\n`);
    }
    fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
  }

  /** Write one finished message after the last one. */
  record(message: PiMessage): void {
    const id = hex8();
    this.#append({
      type: 'message',
      id,
      parentId: this.#lastId,
      timestamp: new Date().toISOString(),
      message,
    });
    this.#lastId = id;
  }

  messages(): PiMessage[] {
    return readEntries(this.file)
      .filter((e) => e.type === 'message' && e.message !== undefined)
      .map((e) => e.message as PiMessage);
  }

  /** The person's messages, for an edit (pi's get_fork_messages). */
  forkMessages(): Array<{ entryId: string | undefined; text: string }> {
    return readEntries(this.file)
      .filter((e) => e.type === 'message' && e.message?.role === 'user')
      .map((e) => ({ entryId: e.id, text: textOf(e.message as PiMessage) }));
  }

  /** A new chat file holding everything before `entryId` (an edit's branch). */
  fork(entryId: string): { text: string; cancelled: boolean } {
    const entries = readEntries(this.file);
    const at = entries.findIndex((e) => e.id === entryId);
    const target = entries[at];
    const before = (at < 0 ? entries : entries.slice(0, at)).filter((e) => e.type !== 'session');
    const parent = this.file;
    this.file = this.#newPath();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const header = {
      type: 'session',
      version: 3,
      id: this.id,
      timestamp: new Date().toISOString(),
      cwd: this.cwd,
      parentSession: parent,
    };
    fs.writeFileSync(
      this.file,
      `${[header, ...before].map((e) => JSON.stringify(e)).join('\n')}\n`,
    );
    this.#lastId = [...before].reverse().find((e) => typeof e.id === 'string')?.id ?? null;
    return { text: target?.message !== undefined ? textOf(target.message) : '', cancelled: false };
  }
}

/** The agent's own session/thread id per chat file, kept in one small JSON file. */
export class ExternalIds {
  readonly #file: string;
  constructor(file: string) {
    this.#file = file;
  }
  #read(): Record<string, string> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.#file, 'utf8')) as unknown;
      return raw !== null && typeof raw === 'object' ? (raw as Record<string, string>) : {};
    } catch {
      return {};
    }
  }
  #write(map: Record<string, string>): void {
    try {
      fs.mkdirSync(path.dirname(this.#file), { recursive: true });
      fs.writeFileSync(this.#file, `${JSON.stringify(map, null, 2)}\n`);
    } catch {
      /* the next message hands the chat over as a transcript instead */
    }
  }
  get(chat: string): string | null {
    return this.#read()[chat] ?? null;
  }
  set(chat: string, id: string): void {
    const map = this.#read();
    if (map[chat] !== id) this.#write({ ...map, [chat]: id });
  }
  forget(chat: string): void {
    const map = this.#read();
    if (map[chat] === undefined) return;
    delete map[chat];
    this.#write(map);
  }
}
