#!/usr/bin/env node
/**
 * THE SAME TEST ON ANY ENGINE. It only speaks the OpenAI streaming API, so llama.cpp and
 * Kapitsa get the same prompts and the same clock: prompts of real text at SIZES thousands
 * of characters per ~4 chars a token, a fixed answer, T 0.6, then a one-line follow-up to
 * see what the saved prefix is worth. Time to first token, and decode tok/s from the first
 * token to the last. Appends to OUT.
 *
 *   URL=http://127.0.0.1:8000 MODEL=<id> LABEL=<row> SIZES=4000,30000 ANSWER=512 OUT=<jsonl> \
 *     node tools/speed-bench/engine-compare.mjs
 */
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';

const { URL: url, MODEL, LABEL, OUT } = process.env;
const SIZES = (process.env.SIZES ?? '4000,30000').split(',').map(Number);
const ANSWER = Number(process.env.ANSWER ?? 512);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TEXT = ['STATUS.md', 'ROADMAP-LATEST.md', 'STATUS.md', 'ROADMAP-LATEST.md']
  .map((f) => readFileSync(path.join(root, f), 'utf8'))
  .join('\n\n');

async function ask(messages) {
  let t0 = performance.now();
  const send = () =>
    fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0.6,
        max_tokens: ANSWER,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
  // llama-server answers /v1/models while the weights are still loading.
  let r = await send();
  while (r.status === 503) {
    await new Promise((d) => setTimeout(d, 1000));
    r = await send();
  }
  t0 = performance.now();
  r = r.ok ? r : await send();
  if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 300)}`);
  let first = null;
  let last = null;
  let text = '';
  let chunks = 0;
  let usage = null;
  let held = '';
  const dec = new TextDecoder();
  for await (const c of r.body) {
    held += dec.decode(c, { stream: true });
    const lines = held.split('\n');
    held = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ') || line.includes('[DONE]')) continue;
      const j = JSON.parse(line.slice(6));
      if (j.usage) usage = j.usage;
      const d = j.choices?.[0]?.delta;
      const piece = (d?.content ?? '') + (d?.reasoning_content ?? '');
      if (piece !== '') {
        first ??= performance.now();
        last = performance.now();
        chunks += 1;
        text += piece;
      }
    }
  }
  const out = usage?.completion_tokens ?? chunks;
  return {
    ttftS: Math.round(((first ?? performance.now()) - t0) / 100) / 10,
    tokPerS: first !== null && last > first ? Math.round((out - 1) / ((last - first) / 1000)) : 0,
    out,
    promptTokens: usage?.prompt_tokens ?? null,
    text,
  };
}

const CODE = 'Write a complete Python module implementing a red-black tree with insert, delete and search, with a docstring on every function, then a unittest suite for it.';
for (const size of SIZES) {
  // Size 0 is a short request for code, where a drafter has the most to guess.
  const body = TEXT.slice(0, size * 4);
  const messages = [
    {
      role: 'user',
      content: size === 0 ? CODE : `${body}\n\nSummarise the above at length, in order.`,
    },
  ];
  const a = await ask(messages);
  const b = await ask([
    ...messages,
    { role: 'assistant', content: a.text },
    { role: 'user', content: 'Now say it again in one line.' },
  ]);
  const row = {
    label: LABEL,
    size,
    promptTokens: a.promptTokens,
    ttftS: a.ttftS,
    prefillTps: a.promptTokens ? Math.round(a.promptTokens / Math.max(a.ttftS, 0.01)) : null,
    tokPerS: a.tokPerS,
    answer: a.out,
    followTtftS: b.ttftS,
  };
  console.log(JSON.stringify(row));
  if (OUT) appendFileSync(OUT, `${JSON.stringify(row)}\n`);
}
