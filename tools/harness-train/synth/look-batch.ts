/**
 * `look`, as a long-lived process for the trace synthesizer: one JSON request per
 * line on stdin ({ "path": "...", "name": "apple.svg", "width"?: 1280, "click"?: "..." }),
 * one JSON answer per line on stdout ({ "text": "..." } or { "error": "..." }).
 * The text is exactly what the `look` command prints in the harness — same script,
 * same report — so a synthesized trace reads the way a real run does.
 *
 *   BOBBLE_LOOK_PLAYWRIGHT=<playwright-core dir> jiti tools/harness-train/synth/look-batch.ts
 */
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { formatLook } from '../../../packages/browser-use/src/look/report.ts';
import { lookUrl, playwrightBackend } from '../../../packages/browser-use/src/look/tool.ts';

const dir = process.env.BOBBLE_LOOK_PLAYWRIGHT;
if (dir === undefined) {
  console.error('set BOBBLE_LOOK_PLAYWRIGHT');
  process.exit(2);
}
const backend = playwrightBackend(dir);

interface ShotPage {
  setViewportSize(s: { width: number; height: number }): Promise<void>;
  goto(u: string, o: { waitUntil: string; timeout: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  screenshot(o: { path: string }): Promise<unknown>;
  close(): Promise<void>;
}
let shooter: Promise<{ newPage(): Promise<ShotPage> }> | null = null;
/** The first screen as a PNG, a second into any animation. */
async function screenshot(url: string, out: string, width: number): Promise<void> {
  shooter ??= import(pathToFileURL(path.join(dir as string, 'index.mjs')).href).then(
    (m: {
      chromium: { launch(o: { headless: boolean }): Promise<{ newPage(): Promise<ShotPage> }> };
    }) => m.chromium.launch({ headless: true }),
  );
  const page = await (await shooter).newPage();
  try {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 800 });
    await page.goto(url, { waitUntil: 'load', timeout: 20_000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: out });
  } finally {
    await page.close();
  }
}
const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  if (line.trim() === '') continue;
  try {
    const req = JSON.parse(line) as {
      path: string;
      name?: string;
      width?: number;
      click?: string;
      fill?: string;
      /** Also save a screenshot of the first screen here (for a person to look at). */
      shot?: string;
    };
    const width = req.width ?? 1280;
    const m = await backend.measure(lookUrl(req.path, process.cwd()), {
      width,
      height: width < 600 ? 844 : 800,
      waitMs: 300,
      ...(req.click !== undefined ? { click: req.click } : {}),
      ...(req.fill !== undefined ? { fill: req.fill } : {}),
    });
    const text = formatLook(req.name ?? req.path, m.data, {
      errors: m.errors,
      ...(m.click !== undefined ? { click: m.click } : {}),
      ...(m.filled !== undefined ? { filled: m.filled } : {}),
      ...(m.changed !== undefined ? { changed: m.changed } : {}),
    });
    if (req.shot !== undefined) await screenshot(lookUrl(req.path, process.cwd()), req.shot, width);
    process.stdout.write(`${JSON.stringify({ text, data: m.data })}\n`);
  } catch (e) {
    process.stdout.write(`${JSON.stringify({ error: String((e as Error).message ?? e) })}\n`);
  }
}
process.exit(0);
