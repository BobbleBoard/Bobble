/**
 * `look <file>` — see a page or a drawing the only way a blind model can: as
 * words, measured.
 *
 * The user (2026-11-17), on what the tuned model should do at max effort: "work
 * for a long time, be persistent and steadily improve by iteration … would also
 * appreciate it to test / test drive … always doing something that has measurable
 * use". Each step of that loop needs a measurement, and Spark-X2.6 cannot see a
 * screenshot. `look` renders the file and reports what is on it and what is wrong
 * with it (./collect.ts, ./report.ts); `--click "Sign up"` presses a control and
 * says what changed, which is the test-drive.
 *
 * Two ways to render, same script, same report:
 *   - the app's own browser, through the bridge every `browser` command uses
 *     (inside Bobble);
 *   - Chromium through Playwright, where there is no app (the training box's gym):
 *     BOBBLE_LOOK_PLAYWRIGHT names playwright-core's directory.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { shareTool } from '@bobble/tool-bus';
import type { AgentToolResult, ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';
import type { BrowserBridge } from '../bridge-client.js';
import { AFTER_CLICK, COLLECT_LOOK, clickScript, fillScript, parseFill } from './collect.js';
import { changedLines, formatLook, type LookData, type LookExtras } from './report.js';

/*
 * `see`, not `look`: /usr/bin/look exists on macOS and Linux, and a group named
 * after a system command hands everything that is not one of its subcommands to
 * the real binary (tool-cli-bridge.ts shimFallthroughFor). MEASURED on the box:
 * `look page.html` ran the dictionary lookup — no output, exit 1 — and one run
 * spent twenty calls finding out why.
 */
export const LOOK_TOOL = 'see';

interface Measured {
  readonly data: LookData;
  readonly errors: string[];
  readonly click?: LookExtras['click'];
  readonly filled?: LookExtras['filled'];
  readonly changed?: string[];
}

export interface LookBackend {
  measure(
    url: string,
    opts: { width: number; height: number; click?: string; fill?: string; waitMs: number },
  ): Promise<Measured>;
}

const parse = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);
/** The page's visible text, before and after a fill or click: what it changed. */
const PAGE_TEXT = "document.body ? document.body.innerText : ''";

/**
 * The app's browser — in its own hidden view at the asked size (`view: 'look'`),
 * never the agent's visible tab: that one is as wide as the canvas pane, and it is
 * the user's to watch.
 */
export function bridgeBackend(bridge: BrowserBridge): LookBackend {
  return {
    async measure(url, opts) {
      const look = { view: 'look' as const };
      await bridge.request('navigate', { url, ...look, width: opts.width, height: opts.height });
      await new Promise((r) => setTimeout(r, opts.waitMs));
      const acts = opts.fill !== undefined || opts.click !== undefined;
      const textBefore = acts
        ? String(await bridge.request('evaluate', { ...look, script: PAGE_TEXT }))
        : '';
      let filled: LookExtras['filled'];
      if (opts.fill !== undefined) {
        filled = parse(
          await bridge.request('evaluate', { ...look, script: fillScript(parseFill(opts.fill)) }),
        ) as LookExtras['filled'];
        await new Promise((r) => setTimeout(r, 300));
      }
      let click: LookExtras['click'];
      if (opts.click !== undefined) {
        const res = parse(
          await bridge.request('evaluate', { ...look, script: clickScript(opts.click) }),
        ) as {
          found: boolean;
          text?: string;
          before?: { url: string; y: number; visible: number };
        };
        await new Promise((r) => setTimeout(r, 600));
        const after = parse(await bridge.request('evaluate', { ...look, script: AFTER_CLICK })) as {
          url: string;
          y: number;
          visible: number;
          dialogs: number;
        };
        click = {
          target: opts.click,
          found: res.found,
          label: res.text,
          before: res.before,
          after,
        };
      }
      const data = parse(
        await bridge.request('evaluate', { ...look, script: COLLECT_LOOK }),
      ) as LookData;
      const changed = acts
        ? changedLines(
            textBefore,
            String(await bridge.request('evaluate', { ...look, script: PAGE_TEXT })),
          )
        : undefined;
      return {
        data,
        errors: [],
        ...(changed !== undefined ? { changed } : {}),
        ...(click !== undefined ? { click } : {}),
        ...(filled !== undefined ? { filled } : {}),
      };
    },
  };
}

interface PwPage {
  goto(url: string, o: { waitUntil: string; timeout: number }): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  setViewportSize(s: { width: number; height: number }): Promise<void>;
  on(ev: string, fn: (x: unknown) => void): void;
  close(): Promise<void>;
}
interface PwBrowser {
  newPage(): Promise<PwPage>;
}

const PW_BROWSER = Symbol.for('bobble.look.playwright');

/** Chromium through Playwright, one browser per process. */
export function playwrightBackend(moduleDir: string): LookBackend {
  const g = globalThis as unknown as Record<symbol, Promise<PwBrowser> | undefined>;
  const browser = async (): Promise<PwBrowser> => {
    g[PW_BROWSER] ??= (async () => {
      const mod = (await import(pathToFileURL(path.join(moduleDir, 'index.mjs')).href)) as {
        chromium: { launch(o: { headless: boolean }): Promise<PwBrowser> };
      };
      return mod.chromium.launch({ headless: true });
    })();
    return g[PW_BROWSER] as Promise<PwBrowser>;
  };
  return {
    async measure(url, opts) {
      const page = await (await browser()).newPage();
      const errors: string[] = [];
      page.on('console', (m) => {
        const msg = m as { type(): string; text(): string };
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('pageerror', (e) => errors.push(String((e as Error).message ?? e)));
      page.on('requestfailed', (r) => {
        const req = r as { url(): string };
        errors.push(`failed to load ${req.url()}`);
      });
      try {
        await page.setViewportSize({ width: opts.width, height: opts.height });
        await page.goto(url, { waitUntil: 'load', timeout: 20_000 });
        await page.waitForTimeout(opts.waitMs);
        const acts = opts.fill !== undefined || opts.click !== undefined;
        const textBefore = acts ? String(await page.evaluate(PAGE_TEXT)) : '';
        let filled: LookExtras['filled'];
        if (opts.fill !== undefined) {
          filled = parse(
            await page.evaluate(fillScript(parseFill(opts.fill))),
          ) as LookExtras['filled'];
          await page.waitForTimeout(300);
        }
        let click: LookExtras['click'];
        if (opts.click !== undefined) {
          const res = parse(await page.evaluate(clickScript(opts.click))) as {
            found: boolean;
            text?: string;
            before?: { url: string; y: number; visible: number };
          };
          await page.waitForTimeout(600);
          const after = parse(await page.evaluate(AFTER_CLICK)) as {
            url: string;
            y: number;
            visible: number;
            dialogs: number;
          };
          click = {
            target: opts.click,
            found: res.found,
            label: res.text,
            before: res.before,
            after,
          };
        }
        const data = parse(await page.evaluate(COLLECT_LOOK)) as LookData;
        const changed = acts
          ? changedLines(textBefore, String(await page.evaluate(PAGE_TEXT)))
          : undefined;
        return {
          data,
          errors,
          ...(changed !== undefined ? { changed } : {}),
          ...(click !== undefined ? { click } : {}),
          ...(filled !== undefined ? { filled } : {}),
        };
      } finally {
        await page.close().catch(() => undefined);
      }
    },
  };
}

/** Which backend this process has, or null. */
export function lookBackendFromEnv(
  bridge: BrowserBridge | null,
  env: Record<string, string | undefined> = process.env,
): LookBackend | null {
  if (bridge !== null) return bridgeBackend(bridge);
  const dir = env.BOBBLE_LOOK_PLAYWRIGHT;
  if (dir !== undefined && dir !== '' && existsSync(path.join(dir, 'index.mjs')))
    return playwrightBackend(dir);
  return null;
}

/** A path or URL the model gave, as a URL the browser can open. */
export function lookUrl(target: string, cwd: string): string {
  if (/^(https?|file):\/\//i.test(target)) return target;
  const abs = path.isAbsolute(target) ? target : path.join(cwd, target);
  return pathToFileURL(abs).href;
}

export function registerLookTool(
  pi: ExtensionAPI,
  backend: LookBackend | null,
  cwd: () => string = () => process.env.BOBBLE_WORKSPACE_ROOT ?? process.cwd(),
): void {
  shareTool(pi, {
    name: LOOK_TOOL,
    label: 'See',
    description:
      'See a page (.html) or a drawing (.svg) as words: its size, what is on it top to bottom, ' +
      'and every problem a person would notice — text cut off, overlapping or too small, ' +
      'colours too close to read, empty stretches, broken pictures and links, controls too ' +
      'small, console errors; for a drawing its shapes, colours, fit to the canvas and ' +
      'animation. --fill "Bill amount=50; People=2" types into fields and --click "Split" ' +
      'presses a control, then it says what changed — that is how to test-drive what you made. ' +
      '--width 390 looks at it as a phone does.',
    promptSnippet: 'See a page or drawing as words and measured problems',
    parameters: Type.Object({
      path: Type.String({ description: 'The .html or .svg file (or a URL) to look at.' }),
      fill: Type.Optional(
        Type.String({
          description:
            'Type into fields first, by their label or placeholder: "Bill amount=50; People=2".',
        }),
      ),
      click: Type.Optional(
        Type.String({
          description: 'Press the control with these words (or this CSS selector) after filling.',
        }),
      ),
      width: Type.Optional(
        Type.Number({ description: 'Window width in px (default 1280; 390 for a phone).' }),
      ),
    }),
    async execute(_id, params): Promise<AgentToolResult<Record<string, unknown>>> {
      const text = (t: string, ok: boolean) => ({
        content: [{ type: 'text' as const, text: t }],
        details: { action: 'look', ok },
      });
      if (backend === null) {
        return text('see is not available here: there is no browser to render with.', false);
      }
      const target = String(params.path ?? '').trim();
      if (target === '') return text('see needs a file: `see page.html`.', false);
      const url = lookUrl(target, cwd());
      if (url.startsWith('file:')) {
        const file = decodeURIComponent(new URL(url).pathname);
        if (!existsSync(file)) return text(`see: there is no file at ${target}.`, false);
      }
      const width =
        typeof params.width === 'number' && params.width > 0 ? Math.round(params.width) : 1280;
      try {
        const m = await backend.measure(url, {
          width,
          height: width < 600 ? 844 : 800,
          ...(params.click !== undefined ? { click: String(params.click) } : {}),
          ...(params.fill !== undefined ? { fill: String(params.fill) } : {}),
          waitMs: 700,
        });
        return text(
          formatLook(target, m.data, {
            errors: m.errors,
            ...(m.click !== undefined ? { click: m.click } : {}),
            ...(m.filled !== undefined ? { filled: m.filled } : {}),
            ...(m.changed !== undefined ? { changed: m.changed } : {}),
          }),
          true,
        );
      } catch (e) {
        return text(`see could not render ${target}: ${(e as Error).message ?? e}`, false);
      }
    },
  });
}
