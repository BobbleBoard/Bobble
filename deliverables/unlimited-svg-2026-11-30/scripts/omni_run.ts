/**
 * OmniSVG 1.1 4B (Q8_0) tracing pictures through the APP'S OWN job:
 * apps/desktop/electron/gen/omnisvg.ts `generateSvg` (the app's pinned
 * llama-server, its request builder, sampler, streamed loop cut, 3 candidates
 * and pickScore pick). The one stand-in: Electron's nativeImage decodes and
 * encodes the picture in the app; here ImageMagick does, around the same
 * gen-service `omniSvgPicture` (448 x 448 on white) and `contentBox`.
 *
 *   esbuild omni_run.ts --bundle --platform=node --format=esm --external:electron \
 *     --alias:@app/omnisvg=<repo>/apps/desktop/electron/gen/omnisvg.ts \
 *     --alias:@app/omnisvg-picture=<repo>/packages/gen-service/src/omnisvg-picture.ts --outfile=omni_run.mjs
 *   BOBBLE_CACHE_DIR=<cache with models/omnisvg-1.1-4b> node omni_run.mjs OUT_DIR IMAGE...
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { generateSvg } from '@app/omnisvg';
import { contentBox, omniSvgPicture } from '@app/omnisvg-picture';

function picture(file: Buffer): { base64: string; box: ReturnType<typeof contentBox> } {
  const size = execFileSync('magick', ['-', '-format', '%w %h', 'info:'], { input: file })
    .toString()
    .trim()
    .split(' ')
    .map(Number);
  const [width, height] = [size[0] ?? 0, size[1] ?? 0];
  const rgba = execFileSync('magick', ['-', '-depth', '8', 'rgba:-'], {
    input: file,
    maxBuffer: 1 << 28,
  });
  const ready = omniSvgPicture({ width, height, data: new Uint8Array(rgba) });
  const png = execFileSync(
    'magick',
    ['-size', `${ready.width}x${ready.height}`, '-depth', '8', 'rgba:-', 'png:-'],
    { input: Buffer.from(ready.data), maxBuffer: 1 << 28 },
  );
  return { base64: png.toString('base64'), box: contentBox(ready) };
}

// Pictures as arguments; or `--prompts FILE.json` ([{id, text}]) for OmniSVG's text mode.
const args = process.argv.slice(2);
const out = args[0];
const jobs: Array<{ name: string; image?: string; prompt?: string }> = [];
if (args[1] === '--prompts' && args[2] !== undefined) {
  for (const p of JSON.parse(readFileSync(args[2], 'utf8')) as Array<{ id: string; text: string }>)
    jobs.push({ name: p.id, prompt: p.text });
} else {
  for (const img of args.slice(1)) jobs.push({ name: path.basename(img, path.extname(img)), image: img });
}
if (out === undefined || jobs.length === 0)
  throw new Error('usage: omni_run.mjs OUT_DIR IMAGE... | OUT_DIR --prompts FILE.json');
mkdirSync(out, { recursive: true });
for (const job of jobs) {
  const name = job.name;
  const img = job.image ?? job.prompt ?? '';
  const t0 = Date.now();
  const partials: number[] = [];
  try {
    const { outputs } = await generateSvg(
      {
        ...(job.image !== undefined ? { images: [job.image], picture } : { prompt: job.prompt }),
        candidates: 3,
        outputDir: path.join(out, `${name}.gen`),
        outPath: path.join(out, `${name}.svg`),
      },
      // The app always streams (the drawing shows as it forms); a partial callback keeps that path.
      () => partials.push(Date.now()),
    );
    const o = outputs[0];
    const row = {
      image: job.image !== undefined ? path.basename(job.image) : 'prompt',
      name,
      quant: 'Q8_0 (+ mmproj F16)',
      device: 'metal',
      candidates: 3,
      kept_paths: o?.paths,
      kept_tokens: o?.tokens,
      kept_stop: o?.stop,
      kept_tok_s: o?.tokPerSec,
      total_s: Math.round((Date.now() - t0) / 100) / 10,
      svg_bytes: o ? readFileSync(o.outputPath).length : 0,
    };
    appendFileSync(path.join(out, 'results.jsonl'), `${JSON.stringify(row)}\n`);
    console.log(JSON.stringify(row));
  } catch (err) {
    const row = { image: job.image ?? 'prompt', name, error: String(err), total_s: (Date.now() - t0) / 1000 };
    appendFileSync(path.join(out, 'results.jsonl'), `${JSON.stringify(row)}\n`);
    console.log(JSON.stringify(row));
  }
}
