/**
 * WHAT A PRIME COSTS MAIN, MEASURED (the d57 freeze report, item 4).
 *
 * Off unless PRIME_BENCH_CHAT names a pi session file (a long chat with
 * screenshots is the point). It replays main's side of a run of primes on that
 * chat — decoding the IPC request (v8 deserialize, as Electron does), rebuilding
 * the messages, and prefillCompletion's encoding — against a stub llama-server in a
 * child process, and prints main's CPU and its worst single block per prime:
 *
 *   PRIME_BENCH_CHAT=<session.jsonl> ./node_modules/.bin/vitest run \
 *     electron/pi/prefill-prime-bench.test.ts
 *
 * PRIME_BENCH_FULL=1 sends every prime whole, as before the delta.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as v8 from 'node:v8';
import { prefillCompletion } from '@bobble/provider-llamacpp/prefill';
import { afterAll, describe, expect, it } from 'vitest';
import { type HeldPrime, primeMessagesFrom, primeRequestParts } from './prefill-delta';

const CHAT = process.env.PRIME_BENCH_CHAT;
const FULL = process.env.PRIME_BENCH_FULL === '1';

/** pi's session lines → the provider's wire shape (pictures as data URLs). */
function wireMessages(file: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [{ role: 'system', content: 'You are a helpful agent.' }];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line === '') continue;
    let o: { type?: string; message?: { role?: string; content?: unknown } };
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (o.type !== 'message' || o.message === undefined) continue;
    const m = o.message;
    const content = Array.isArray(m.content)
      ? (m.content as Array<Record<string, unknown>>).map((p) =>
          p.type === 'image'
            ? { type: 'image_url', image_url: { url: `data:${p.mimeType};base64,${p.data}` } }
            : p.type === 'text'
              ? { type: 'text', text: p.text }
              : { type: 'text', text: JSON.stringify(p).slice(0, 2000) },
        )
      : m.content;
    out.push({ role: m.role === 'toolResult' ? 'user' : m.role, content });
  }
  // A resident conversation ends on the reply.
  while (out.length > 1 && out.at(-1)?.role !== 'assistant') out.pop();
  return out;
}

const STUB = `
const http = require('node:http');
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    res.setHeader('content-type', 'application/json');
    if (req.url === '/apply-template') {
      let pics = 0;
      for (const m of body.messages) if (Array.isArray(m.content)) for (const p of m.content) if (p && p.type === 'image_url') pics++;
      const last = body.messages[body.messages.length - 1];
      const mark = typeof last.content === 'string' ? last.content : '';
      res.end(JSON.stringify({ prompt: '<__media__>'.repeat(pics) + ' text ' + mark + ' tail' }));
    } else {
      res.end(JSON.stringify({ tokens_evaluated: 1, timings: { prompt_n: 1, prompt_ms: 1 } }));
    }
  });
});
server.listen(0, '127.0.0.1', () => process.stdout.write(String(server.address().port) + '\\n'));
`;

let stub: ChildProcess | null = null;
afterAll(() => {
  stub?.kill();
});

describe.skipIf(CHAT === undefined)('what a prime costs main', () => {
  it('a turn, three typed primes and a return to the window', async () => {
    const port = await new Promise<number>((resolve, reject) => {
      stub = spawn(process.execPath, ['-e', STUB], { stdio: ['ignore', 'pipe', 'inherit'] });
      stub.stdout?.once('data', (d: Buffer) => resolve(Number(d.toString().trim())));
      stub.once('error', reject);
    });
    const baseUrl = `http://127.0.0.1:${port}/v1`;
    const history = wireMessages(CHAT as string);

    let rendererLast: HeldPrime | null = null;
    let mainHeld: HeldPrime | undefined;
    const rows: Record<string, unknown>[] = [];
    const drafts = ['', 'Wh', 'What abo', 'What about the', 'What about the'];
    const labels = ['after a turn', 'typed 1', 'typed 2', 'typed 3', 'return to window'];
    for (let i = 0; i < drafts.length; i++) {
      // Renderer: the history array is one object for the turn; the draft moves.
      const draft = drafts[i] as string;
      const messages = draft === '' ? history : [...history, { role: 'user', content: draft }];
      const token = `bench:${i}`;
      const parts = FULL
        ? { messages: [...messages], token }
        : primeRequestParts(rendererLast, messages, token);
      rendererLast = { token, messages };
      const wire = v8.serialize(parts);

      // Main: what the handler does with it, timed.
      let worst = 0;
      let last = performance.now();
      const timer = setInterval(() => {
        const now = performance.now();
        worst = Math.max(worst, now - last - 1);
        last = now;
      }, 1);
      const cpu0 = process.cpuUsage();
      const t0 = performance.now();
      const req = v8.deserialize(wire) as Parameters<typeof primeMessagesFrom>[1];
      const whole = primeMessagesFrom(mainHeld, req);
      expect(whole).not.toBeNull();
      mainHeld = { token, messages: whole as Record<string, unknown>[] };
      const result = await prefillCompletion({
        baseUrl,
        messages: whole as Record<string, unknown>[],
      });
      const wall = performance.now() - t0;
      const cpu = process.cpuUsage(cpu0);
      clearInterval(timer);
      expect(result.aborted).toBe(false);
      rows.push({
        prime: labels[i],
        sentMB: +(wire.length / 1e6).toFixed(1),
        mainCpuMs: Math.round((cpu.user + cpu.system) / 1000),
        mainWorstBlockMs: Math.round(worst),
        wallMs: Math.round(wall),
      });
    }
    const pictures = history.reduce(
      (n, m) =>
        n +
        (Array.isArray(m.content)
          ? (m.content as Array<{ type?: string }>).filter((p) => p.type === 'image_url').length
          : 0),
      0,
    );
    console.log(
      JSON.stringify({ mode: FULL ? 'whole' : 'delta', messages: history.length, pictures }),
    );
    console.table(rows);
  }, 120_000);
});
