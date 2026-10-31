/**
 * A COMPOSER MODEL, BENCHED ON THE REAL RENDERER (COMPOSE_BENCH=1).
 *
 * The user (2026-10-25): "additional model to test: cristianoaredes/orqo-hype-v1"
 * — a 7B made only to write HyperFrames compositions (design → storyboard →
 * scene HTML with a GSAP timeline). A composer is judged by what renders, so
 * every reply goes through what `motion_make` itself uses: CDN scripts made
 * local (cdn.ts), HyperFrames `lint` and `render`, sealed (seal.ts: no network
 * but localhost, its own home, telemetry off three ways). Frames are cut from
 * the MP4 to look at.
 *
 * Any local OpenAI-compatible server (LLM_URL, a llama-server); nothing about
 * the model is assumed but that it writes HTML. Modes:
 *   raw      the brief alone, no system prompt (the model card's own example)
 *   staged   art director → design.json, scene director → storyboard.json,
 *            motion designer → one composition. The card names these stages
 *            but does not publish its prompts; these are ours (STAGE_*).
 *   guided   staged, with what our renderer needs said at each stage: the fonts
 *            it bundles, every word in the brief's language, the brief's
 *            quoted words exactly, a page short enough to finish.
 *   blocks   no model: what the app makes today (makeFromPrompt, a registry
 *            block with the brief's quoted words) — the baseline.
 *
 *   COMPOSE_BENCH=1 LLM_URL=http://127.0.0.1:18431 OUT=<dir> BRIEFS=<briefs.json> \
 *     MODES=raw,staged,blocks SAMPLES=1 npx vitest run src/motion/compose-bench.live.test.ts
 *
 * BRIEFS is a JSON array of { id, brief }. Writes <OUT>/<id>-<mode>-<n>/ (the
 * project, reply.md, frames/) and <OUT>/results.json.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { rewriteCdn } from './cdn.js';
import { composeVideo } from './compose.js';
import { isInstalled, type MotionInstall, readMotionInstall } from './manifest.js';
import { runSealed } from './seal.js';
import { makeFromPrompt } from './tools.js';

const install = readMotionInstall();
const live = process.env.COMPOSE_BENCH === '1' && isInstalled(install);
/** Read only when `live`, which has checked it is installed. */
const motion = install as MotionInstall;
const LLM_URL = process.env.LLM_URL ?? 'http://127.0.0.1:18431';
const OUT = process.env.OUT ?? path.join(process.cwd(), 'compose-bench');
const MODES = (process.env.MODES ?? 'raw,staged,guided,blocks').split(',').filter(Boolean);
const SAMPLES = Number(process.env.SAMPLES ?? 1);
const TEMP = Number(process.env.TEMP ?? 0.7);
const MAX_TOKENS = Number(process.env.MAX_TOKENS ?? 4096);

export const STAGE_A =
  'You are the art director for a short HyperFrames motion-graphics video. Read the brief and ' +
  'reply with ONLY a JSON object, design.json: {"format":"16:9|9:16|1:1","width":1920,' +
  '"height":1080,"duration":<seconds>,"palette":{"background","primary","accent","text"},' +
  '"typography":{"display","body"},"motion":{"style","easing","energy"},"style":"<one line>"}.';
export const STAGE_B =
  'You are the scene director. From the brief and design.json, reply with ONLY a JSON object, ' +
  'storyboard.json: {"scenes":[{"id","start","duration","beat","text"}]} — at most 4 scenes, ' +
  'their durations adding up to the design duration.';
export const STAGE_C =
  'You are the motion designer. Write the full HTML of ONE HyperFrames composition that plays the ' +
  'whole storyboard: a root element with data-composition-id, data-width, data-height and ' +
  'data-duration; every timed element with class="clip", data-start and data-duration; GSAP from ' +
  'the CDN; one paused timeline registered as window.__timelines["<composition id>"]. Reply with ' +
  'the HTML only.';

/** The renderer's bundled fonts (HyperFrames references/format.md): any other fails lint. */
const BUNDLED_FONTS =
  'Inter, Montserrat, Outfit, Oswald, League Gothic, Archivo Black, Poppins, Playfair Display, Space Mono';
export const GUIDE_A = ` Typography only from these fonts: ${BUNDLED_FONTS}.`;
export const GUIDE_C =
  ' Every word on screen is in English, the language of the brief; any words the brief quotes ' +
  `appear exactly as written, spelled the same. Fonts only from: ${BUNDLED_FONTS}. Keep the ` +
  'page short: at most about 120 lines.';

/** The composition in a reply: the longest fenced HTML, else the document itself. */
export function extractHtml(reply: string): { html: string; cut: boolean } | null {
  const fenced = [...reply.matchAll(/```(?:html)?[^\n]*\n([\s\S]*?)```/gi)]
    .map((m) => m[1] as string)
    .filter((h) => /<(?:!doctype|html|body|div|template)\b/i.test(h));
  if (fenced.length > 0) {
    return { html: fenced.reduce((a, b) => (b.length > a.length ? b : a)), cut: false };
  }
  const open = reply.match(/```(?:html)?[^\n]*\n([\s\S]*)$/i);
  if (open?.[1] !== undefined && /<(?:!doctype|html)\b/i.test(open[1])) {
    return { html: open[1], cut: true };
  }
  const doc =
    reply.match(/<!doctype html[\s\S]*?(?:<\/html>|$)/i) ??
    reply.match(/<html[\s\S]*?(?:<\/html>|$)/i);
  return doc === null ? null : { html: doc[0], cut: !/<\/html>\s*$/i.test(doc[0]) };
}

/** The first JSON object in a reply, as text (the next stage reads it as text either way). */
export function extractJson(reply: string): string {
  const fenced = reply.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1];
  const body = fenced ?? reply;
  const a = body.indexOf('{');
  const b = body.lastIndexOf('}');
  return a >= 0 && b > a ? body.slice(a, b + 1) : body.trim();
}

interface Turn {
  text: string;
  finish: string;
  promptTokens: number;
  outTokens: number;
  tokPerS: number;
  ms: number;
}

async function chat(
  messages: { role: string; content: string }[],
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<Turn> {
  const t0 = Date.now();
  const r = await fetch(`${LLM_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages,
      temperature: opts.temperature ?? TEMP,
      max_tokens: opts.maxTokens ?? MAX_TOKENS,
      /* Streamed: fetch gives up on a response whose headers take over 300 s, and
         a non-streamed reply sends none until it is done. MEASURED 2026-10-31:
         Code2Video at 15 tok/s lost its first reply that way. */
      stream: true,
      stream_options: { include_usage: true },
    }),
    signal: AbortSignal.timeout(1_800_000),
  });
  let text = '';
  let finish = 'none';
  let timings: { prompt_n?: number; predicted_n?: number; predicted_per_second?: number } = {};
  let held = '';
  const decoder = new TextDecoder();
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    held += decoder.decode(chunk, { stream: true });
    const lines = held.split('\n');
    held = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;
      const j = JSON.parse(line.slice(6)) as {
        choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
        timings?: typeof timings;
      };
      const c = j.choices?.[0];
      text += c?.delta?.content ?? '';
      if (typeof c?.finish_reason === 'string') finish = c.finish_reason;
      if (j.timings !== undefined) timings = j.timings;
    }
  }
  return {
    text,
    finish,
    promptTokens: timings.prompt_n ?? 0,
    outTokens: timings.predicted_n ?? 0,
    tokPerS: Math.round((timings.predicted_per_second ?? 0) * 10) / 10,
    ms: Date.now() - t0,
  };
}

/** The page as the project's index.html, its CDN libraries made local. */
function writeProject(dir: string, html: string): { unvendored: string[] } {
  mkdirSync(dir, { recursive: true });
  const r = rewriteCdn(html);
  writeFileSync(path.join(dir, 'index.html'), r.html);
  for (const c of r.copies) {
    const from = path.join(motion.vendor, c.pkgDir, c.file);
    const to = path.join(dir, c.dest);
    if (!existsSync(from) || existsSync(to)) continue;
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  return { unvendored: r.unvendored };
}

/** Five frames across the video and a strip of them; its length from ffprobe. */
function cutFrames(mp4: string, dir: string, count = 5): { seconds: number; frames: string[] } {
  const seconds = Number(
    execFileSync(motion.ffprobe, [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=nw=1:nk=1',
      mp4,
    ])
      .toString()
      .trim(),
  );
  const fdir = path.join(dir, 'frames');
  mkdirSync(fdir, { recursive: true });
  const frames: string[] = [];
  for (let i = 0; i < count; i++) {
    const at = Math.max(0, Math.min(seconds - 0.05, (seconds * (i + 0.5)) / count));
    const f = path.join(fdir, `f${i + 1}-${at.toFixed(1)}s.png`);
    execFileSync(motion.ffmpeg, [
      '-v',
      'error',
      '-y',
      '-ss',
      String(at),
      '-i',
      mp4,
      '-frames:v',
      '1',
      '-vf',
      'scale=640:-2',
      f,
    ]);
    frames.push(f);
  }
  execFileSync(motion.ffmpeg, [
    '-v',
    'error',
    '-y',
    ...frames.flatMap((f) => ['-i', f]),
    '-filter_complex',
    `hstack=inputs=${frames.length}`,
    path.join(dir, 'strip.png'),
  ]);
  return { seconds, frames };
}

async function lintAndRender(dir: string) {
  const lint = await runSealed(motion, ['lint', '.'], { cwd: dir, timeoutMs: 120_000 });
  const lintSaid = `${lint.stdout}\n${lint.stderr}`.trim();
  mkdirSync(path.join(dir, 'renders'), { recursive: true });
  const render = await runSealed(
    motion,
    ['render', '--quiet', '-c', 'index.html', '-o', 'renders/out.mp4'],
    {
      cwd: dir,
      timeoutMs: 600_000,
    },
  );
  const mp4 = path.join(dir, 'renders', 'out.mp4');
  const rendered = render.code === 0 && existsSync(mp4);
  return {
    lintOk: lint.code === 0,
    lint: lintSaid.split('\n').slice(0, 40).join('\n'),
    rendered,
    renderSaid: rendered
      ? ''
      : `${render.stdout}\n${render.stderr}`.trim().split('\n').slice(-20).join('\n'),
    ...(rendered ? cutFrames(mp4, dir) : {}),
  };
}

describe.skipIf(!live)('compose bench', () => {
  it(
    'writes, lints and renders every brief in every mode',
    async () => {
      const briefs = JSON.parse(readFileSync(String(process.env.BRIEFS), 'utf8')) as {
        id: string;
        brief: string;
      }[];
      mkdirSync(OUT, { recursive: true });
      const results: Record<string, unknown>[] = [];
      const save = () =>
        writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
      for (const b of briefs) {
        for (const mode of MODES) {
          for (let n = 1; n <= (mode === 'blocks' ? 1 : SAMPLES); n++) {
            const dir = path.join(OUT, `${b.id}-${mode}-${n}`);
            const row: Record<string, unknown> = { id: b.id, mode, n };
            if (mode === 'blocks') {
              const r = await makeFromPrompt({ install: motion }, { prompt: b.brief, cwd: dir });
              const d = (r as { details?: { file?: string; project?: string; block?: string } })
                .details;
              row.block = d?.block;
              row.said = (r as { content: { text: string }[] }).content
                .map((c) => c.text)
                .join('\n');
              if (d?.file !== undefined && d.project !== undefined) {
                const mp4 = path.isAbsolute(d.file) ? d.file : path.join(d.project, d.file);
                row.rendered = existsSync(mp4);
                if (existsSync(mp4)) Object.assign(row, cutFrames(mp4, dir));
              } else row.rendered = false;
              results.push(row);
              save();
              continue;
            }
            /* The composer as it was trained (compose.ts): its own staged prompts,
               one scene per call, lint and one repair per scene, scenes joined. */
            if (mode === 'orqo') {
              const t0 = Date.now();
              const r = await composeVideo(
                {
                  install: motion,
                  chat: (m, o) => chat(m, o),
                  language: (b as { language?: string }).language ?? 'inglês',
                  ...((b as { format?: string }).format !== undefined
                    ? { format: (b as { format?: string }).format }
                    : {}),
                  candidates: Number(process.env.CANDIDATES ?? 2),
                  repairs: Number(process.env.REPAIRS ?? 1),
                  onStep: (l) => console.log(`${b.id} #${n} ${l}`),
                },
                { brief: b.brief, dir, name: b.id },
              );
              Object.assign(row, {
                ok: r.ok,
                why: r.why,
                outTokens: r.outTokens,
                ms: Date.now() - t0,
                fonts: r.design?.typography,
                scenes: r.scenes.map((x) => ({
                  id: x.id,
                  duration: x.duration,
                  beat: x.beat,
                  clean: x.clean,
                  score: x.score,
                  repairs: x.repairs,
                  rendered: x.rendered,
                  issues: x.issues.slice(0, 4),
                  why: x.why,
                })),
                file: r.file,
              });
              if (r.file !== undefined) {
                Object.assign(row, cutFrames(r.file, dir, Math.max(5, r.scenes.length * 2)));
              }
              results.push(row);
              save();
              console.log(
                `${b.id} orqo #${n}: ${r.ok ? 'ok' : `FAIL (${r.why})`} · ${r.scenes.length} scenes · ` +
                  `clean ${r.scenes.filter((x) => x.clean).length}/${r.scenes.length} · ` +
                  `${Math.round((Date.now() - t0) / 1000)}s`,
              );
              continue;
            }
            const turns: Turn[] = [];
            let reply: Turn;
            if (mode === 'raw') {
              reply = await chat([{ role: 'user', content: b.brief }]);
              turns.push(reply);
            } else {
              const a = await chat([
                { role: 'system', content: STAGE_A + (mode === 'guided' ? GUIDE_A : '') },
                { role: 'user', content: b.brief },
              ]);
              const design = extractJson(a.text);
              const s = await chat([
                { role: 'system', content: STAGE_B },
                { role: 'user', content: `Brief: ${b.brief}\n\ndesign.json:\n${design}` },
              ]);
              const story = extractJson(s.text);
              reply = await chat([
                { role: 'system', content: STAGE_C + (mode === 'guided' ? GUIDE_C : '') },
                {
                  role: 'user',
                  content: `Brief: ${b.brief}\n\ndesign.json:\n${design}\n\nstoryboard.json:\n${story}`,
                },
              ]);
              turns.push(a, s, reply);
              mkdirSync(dir, { recursive: true });
              writeFileSync(path.join(dir, 'design.json'), design);
              writeFileSync(path.join(dir, 'storyboard.json'), story);
            }
            mkdirSync(dir, { recursive: true });
            writeFileSync(path.join(dir, 'reply.md'), reply.text);
            row.turns = turns.map(({ text: _t, ...t }) => t);
            row.outTokens = turns.reduce((s, t) => s + t.outTokens, 0);
            row.ms = turns.reduce((s, t) => s + t.ms, 0);
            row.finish = reply.finish;
            const got = extractHtml(reply.text);
            if (got === null) {
              row.html = false;
              results.push(row);
              save();
              continue;
            }
            row.html = true;
            row.cut = got.cut || reply.finish === 'length';
            row.bytes = got.html.length;
            row.cdn = [...got.html.matchAll(/<script[^>]+src="([^"]+)"/gi)].map((m) => m[1]);
            Object.assign(row, writeProject(dir, got.html), await lintAndRender(dir));
            results.push(row);
            save();
            console.log(
              `${b.id} ${mode} #${n}: ${row.outTokens} tok in ${Math.round(Number(row.ms) / 1000)}s · lint ${row.lintOk ? 'ok' : 'FAIL'} · render ${row.rendered ? 'ok' : 'FAIL'}`,
            );
          }
        }
      }
      expect(results.length).toBeGreaterThan(0);
    },
    4 * 60 * 60_000,
  );
});
