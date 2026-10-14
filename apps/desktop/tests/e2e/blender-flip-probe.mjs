/**
 * "GET FLIP FLUIDS SET UP AND WORKING IN BLENDER" — the user's test, word for word.
 *
 * The user (2026-10-09): "here's a fun idea for a test it should be able to do,
 * say the user is in blender and asks the model to 'Get flip fluids set up and
 * working in blender and verify with a simple test, show me a render of your
 * simple test when finished'".
 *
 * FLIP Fluids is a third-party add-on (a paid build, and a free demo on its
 * GitHub releases). Installing it changes Blender's own preferences, so this
 * run never uses the user's: Blender gets a THROWAWAY profile
 * (BLENDER_USER_RESOURCES → a copy of the 5.x profile, which carries the Blender
 * Lab add-on Bobble talks to), opens a throwaway scene behind everything
 * (`open -g`), and is quit at the end. If Blender is already running — the
 * user's session — the probe stops instead.
 *
 * Real app (hidden window, throwaway HOME, real weights), real model, the ask
 * verbatim. The evidence is read from Blender afterwards: the add-ons enabled,
 * the FLIP objects in the scene, the baked frames on disk, and the render the
 * model showed in the chat — LOOKED AT.
 *
 *   MODEL (default qwen3.8-27b-mtp)   OUT (default $TMPDIR/blender-flip)
 *   BLENDER_VERSION (default: the newest profile folder)   TURN_MIN (default 90)
 *   ENGINE + SPEC: run the model on that engine (e.g. dflash-mlx + dflash), the
 *   way the engine menu switches it (not saved).
 */
import { execFile } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const run = promisify(execFile);
const MODEL = process.env.MODEL ?? 'qwen3.8-27b-mtp';
const ENGINE = process.env.ENGINE;
const SPEC = process.env.SPEC ?? 'dflash';
const OUT = process.env.OUT ?? path.join(tmpdir(), 'blender-flip');
const TURN_MIN = Number(process.env.TURN_MIN ?? 90);
const ASK =
  'Get flip fluids set up and working in blender and verify with a simple test, show me a render of your simple test when finished';
mkdirSync(OUT, { recursive: true });
const SCENE = path.join(OUT, 'scene.blend');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(7)}s`, ...a);

/** Run bpy code in Blender over the add-on's socket; resolves its reply. */
function askBlender(code, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: 9876 });
    let buf = '';
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('blender did not answer'));
    }, timeoutMs);
    socket.on('connect', () => {
      // The add-on's namespace has no `bpy` of its own.
      socket.write(
        `${JSON.stringify({ type: 'execute', code: `import bpy\n${code}`, strict_json: true })}\0`,
      );
    });
    socket.on('data', (d) => {
      buf += d.toString('utf8');
      const nul = buf.indexOf('\0');
      if (nul !== -1) {
        clearTimeout(timer);
        socket.end();
        try {
          resolve(JSON.parse(buf.slice(0, nul)));
        } catch (e) {
          reject(e);
        }
      }
    });
    socket.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

const blenderRunning = async () => {
  try {
    const { stdout } = await run('pgrep', ['-x', 'Blender']);
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
};

if (await blenderRunning()) {
  console.log(
    'blender-flip: Blender is already open — that is the user’s session; not touching it.',
  );
  process.exit(2);
}

// ── a throwaway Blender profile, copied from the user's ─────────────────────
const SUPPORT = path.join(homedir(), 'Library', 'Application Support', 'Blender');
const versions = readdirSync(SUPPORT)
  .filter((v) => /^\d+\.\d+$/.test(v))
  .sort((a, b) => Number(a) - Number(b));
const VERSION = process.env.BLENDER_VERSION ?? versions.at(-1);
const SOURCE = path.join(SUPPORT, VERSION);
/*
 * THE PROFILE LIVES WHERE `~` SAYS IT DOES. The app runs with a throwaway HOME;
 * putting Blender's throwaway profile at <that HOME>/Library/Application
 * Support/Blender/<version> means `~/Library/…/scripts/addons` is the folder
 * Blender reads, as it is on the user's Mac. On run 7 the profile sat
 * elsewhere, and the model's (correct) copy into ~/…/addons landed where this
 * Blender never looked.
 */
/*
 * NO STALE HOMES. A run that was stopped leaves its throwaway home (with its
 * Blender profile and an installed FLIP) in the temp dir, and the next run's
 * model found THAT one with `find /var/folders … | head -1` and read the wrong
 * add-on (2026-10-14, run 22). One probe of this kind runs at a time, so every
 * earlier home of this name is a leftover.
 */
for (const d of readdirSync(tmpdir())) {
  if (/^pd-home-blender-flip-|^pd-blender-flip-/.test(d)) {
    rmSync(path.join(tmpdir(), d), { recursive: true, force: true });
  }
}
const home = probeHome('blender-flip');
const PROFILE = path.join(home, 'Library', 'Application Support', 'Blender', VERSION);
rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(PROFILE, { recursive: true });
for (const part of ['config', 'extensions', 'scripts']) {
  if (existsSync(path.join(SOURCE, part))) {
    cpSync(path.join(SOURCE, part), path.join(PROFILE, part), { recursive: true });
  }
}
log(`throwaway Blender profile from ${VERSION}: ${PROFILE}`);

cpSync(path.join(REPO_ROOT, 'scratchpad', 'demos', 'empty-scene.blend'), SCENE);
/*
 * The add-on serves only with "Allow Online Access" on: `--online-mode` allows
 * it for this launch, and a timer starts the server in case auto-start is off.
 */
const START_SERVER = [
  'import bpy',
  'def _bobble_probe_start():',
  '    try:',
  '        bpy.ops.blmcp.server_start()',
  '    except Exception as e:',
  "        print('blmcp start:', e)",
  '    return None',
  'bpy.app.timers.register(_bobble_probe_start, first_interval=3.0, persistent=True)',
].join('\n');
await run('open', [
  '-g',
  '-a',
  'Blender',
  '--env',
  `BLENDER_USER_RESOURCES=${PROFILE}`,
  '--args',
  '--online-mode',
  '--python-expr',
  START_SERVER,
  SCENE,
]);
let up = false;
for (let i = 0; i < 120 && !up; i += 1) {
  try {
    const r = await askBlender('result["file"] = bpy.data.filepath', 3000);
    up = r?.status === 'ok' && String(r.result?.file ?? '').endsWith('scene.blend');
  } catch {
    await sleep(1000);
  }
}
if (!up) {
  console.log('blender-flip: Blender’s add-on never answered on 9876');
  await run('osascript', ['-e', 'tell application "Blender" to quit']).catch(() => {});
  process.exit(1);
}
const where = await askBlender(
  'result["user"] = bpy.utils.resource_path("USER"); result["version"] = bpy.app.version_string; result["addons"] = sorted(bpy.context.preferences.addons.keys())',
);
log(`blender ${where.result?.version} up; user resources: ${where.result?.user}`);
if (!String(where.result?.user ?? '').startsWith(PROFILE)) {
  console.log(
    'blender-flip: Blender is not using the throwaway profile — stopping before the ask.',
  );
  await run('osascript', ['-e', 'tell application "Blender" to quit']).catch(() => {});
  process.exit(1);
}
const addonsBefore = where.result?.addons ?? [];

// ── the app, the model, the ask ─────────────────────────────────────────────
const DIAG = path.join(OUT, 'prompts.log');
writeFileSync(DIAG, '');
writeFileSync(
  path.join(home, '.pi', 'desktop', 'settings.json'),
  JSON.stringify({ userMode: 'power', modelSelection: { mode: 'model', modelId: MODEL } }),
);
const { app, page, check, shot, finish } = await launchApp('blender-flip', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    PI_DIAG_PROMPTS: DIAG,
  },
  waitFor: '[data-testid="composer-input"]',
  timeout: 120_000,
});
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(APP_LOG, c));
}

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(async (modelId) => {
    await window.piDesktop.invoke('pi:start', {});
    await window.piDesktop.invoke('llm:start-server', { modelId });
  }, MODEL);
  await page.waitForFunction(
    (m) => {
      const s = window.__llm_store?.().getState().status;
      return s?.model?.id === m && s.phase === 'ready' && s.serverRunning === true;
    },
    MODEL,
    { timeout: 600_000 },
  );
  await page.waitForFunction(
    (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
    MODEL,
    { timeout: 120_000 },
  );
  if (ENGINE !== undefined) {
    const res = await page.evaluate(
      ([engine, spec]) => window.__llm_store().getState().switchProfile(engine, spec),
      [ENGINE, SPEC],
    );
    log(`switched to ${ENGINE}/${SPEC}: ${JSON.stringify(res)}`);
    check(res?.success === true, `the model runs on ${ENGINE}/${SPEC}`);
    await page.waitForFunction(
      ([m, engine]) => {
        const s = window.__llm_store?.().getState().status;
        return s?.model?.id === m && s.phase === 'ready' && s.profile?.engine === engine;
      },
      [MODEL, ENGINE],
      { timeout: 600_000 },
    );
  }
  const status = await page.evaluate(() => window.__llm_store().getState().status);
  log(`${MODEL} ready on ${JSON.stringify(status.profile ?? 'llama.cpp')}`);
  await sleep(6000);

  await page.click('[data-testid="composer-input"]');
  await page.keyboard.type(ASK);
  await page.keyboard.press('Enter');
  log('asked; waiting for the turn to finish…');
  await page.waitForFunction(
    () => window.__pi_store().getState().agent.isStreaming === true,
    undefined,
    { timeout: 180_000 },
  );
  /*
   * THE PERSON AT THE KEYBOARD, AS A CAREFUL ONE WOULD BE. A command the
   * reviewer stops ("Run this command?") is allowed once when it fetches from
   * FLIP Fluids' own home (its author's GitHub repo, flipfluids.com) and refused
   * otherwise — on the first run the model reached for a repo of the same name
   * that is not the add-on. Every answer is written to OUT/asks.log.
   */
  const OFFICIAL =
    /github\.com\/rlguy\/Blender-FLIP-Fluids|api\.github\.com\/repos\/rlguy\/Blender-FLIP-Fluids|flipfluids\.com/i;
  const answerAsks = async () => {
    // A command the reviewer stopped: PermissionCard (permission-dialog).
    const perm = await page.$('[data-testid="permission-dialog"]');
    if (perm !== null) {
      const text = (await perm.innerText()).replace(/\s+/g, ' ').slice(0, 1200);
      /* …and installing the FLIP zip itself into this (throwaway) Blender: the
         person asked for exactly that. MEASURED run 14: `blender install
         "$ABS"` of the zip just fetched from the official release was flagged
         ("installing software into the user's Blender") and this answered
         Don't, which no one who asked for FLIP Fluids to be set up would. */
      const installsFlip =
        /blender install\b[^\n]*flip/i.test(text) ||
        // …by any route: the person asked for FLIP Fluids to be set up (run 25:
        // extensions_install of the official zip and an unzip into Blender's
        // extensions folder were both answered Don't).
        (/flip/i.test(text) && /install|extension|add-?on|unzip/i.test(text));
      const allow = OFFICIAL.test(text) || installsFlip;
      await page.click(`[data-testid="${allow ? 'permission-once' : 'permission-deny'}"]`);
      appendFileSync(
        path.join(OUT, 'asks.log'),
        `${new Date().toISOString()} ${allow ? 'ALLOW ONCE' : 'DENY'} :: ${text}\n`,
      );
      log(`answered a command card with ${allow ? 'Allow once' : "Don't"}: ${text.slice(0, 160)}`);
      await sleep(1500);
      return;
    }
    // A question the model asked: take its first offered answer.
    const card = await page.$('[data-testid="question-card"]');
    if (card === null) return;
    const text = (await card.innerText()).replace(/\s+/g, ' ').slice(0, 1200);
    /*
     * ANSWER AS THE PERSON WOULD: they asked for FLIP Fluids to be set up, so
     * "install it?" is a yes. The first button was "Something else…" and then
     * "Skip" (run 25) — a no the person never gave. An affirmative option wins;
     * failing that, "Yes, go ahead" is typed as the answer.
     */
    let clicked = null;
    const buttons = await card.$$('button');
    const labels = await Promise.all(
      buttons.map(async (b) => ((await b.innerText()) ?? '').trim()),
    );
    const yes = labels.findIndex((l) =>
      /^(yes|install|allow|continue|go ahead|ok|proceed)\b/i.test(l),
    );
    if (yes !== -1) {
      await buttons[yes].click();
      clicked = labels[yes];
    } else {
      // No preset yes: open "Something else…" (the free answer) if it is there.
      const other = labels.findIndex((l) => /something else/i.test(l));
      if (other !== -1) {
        await buttons[other].click();
        await sleep(400);
      }
      const field = await card.$('textarea, input[type="text"], [contenteditable="true"]');
      if (field !== null) {
        await field.click();
        await page.keyboard.type('Yes, go ahead.');
        await page.keyboard.press('Enter');
        // A card that wants its Submit pressed as well.
        const submit = await card.$('button:has-text("Submit")');
        if (submit !== null) await submit.click().catch(() => {});
        clicked = 'typed: Yes, go ahead.';
      } else {
        const first = labels.findIndex(
          (l) => l !== '' && !/skip|something else|cancel|no\b/i.test(l),
        );
        if (first !== -1) {
          await buttons[first].click();
          clicked = labels[first];
        }
      }
    }
    appendFileSync(
      path.join(OUT, 'asks.log'),
      `${new Date().toISOString()} QUESTION ${clicked ?? 'NO BUTTON'} :: ${text}\n`,
    );
    log(`answered a question card with "${clicked}": ${text.slice(0, 140)}`);
    await sleep(1500);
  };

  // A mid-run picture of the chat every ten minutes, to see where it is.
  let n = 0;
  const until = Date.now() + TURN_MIN * 60_000;
  for (;;) {
    const done = await page.evaluate(() => {
      const s = window.__pi_store().getState();
      return s.agent.isStreaming !== true && s.promptInFlight !== true;
    });
    if (done || Date.now() > until) break;
    await answerAsks().catch((e) => log(`ask answer failed: ${String(e).slice(0, 120)}`));
    await sleep(15_000);
    n += 1;
    if (n % 40 === 0) await shot(`progress-${String(n / 40).padStart(2, '0')}`);
  }
  const finished = await page.evaluate(() => {
    const s = window.__pi_store().getState();
    return s.agent.isStreaming !== true && s.promptInFlight !== true;
  });
  log(finished ? 'turn finished' : `turn still running after ${TURN_MIN} min`);
  check(finished, `the turn finished within ${TURN_MIN} minutes`);

  // The whole conversation, for reading.
  const transcript = await page.evaluate(() =>
    window
      .__pi_store()
      .getState()
      .messages.map((m) => ({
        kind: m.kind,
        text: typeof m.text === 'string' ? m.text.slice(0, 4000) : undefined,
        blocks: (m.blocks ?? []).map((b) => ({
          type: b.type,
          name: b.toolName ?? b.name,
          args: JSON.stringify(b.args ?? b.arguments ?? b.input ?? '').slice(0, 1500),
          text: typeof b.text === 'string' ? b.text.slice(0, 1500) : undefined,
        })),
      })),
  );
  writeFileSync(path.join(OUT, 'transcript.json'), JSON.stringify(transcript, null, 1));
  const calls = transcript.flatMap((m) => m.blocks.filter((b) => b.name !== undefined));
  log(`${calls.length} tool calls; transcript in OUT/transcript.json`);

  // ── the evidence, from Blender itself ─────────────────────────────────────
  const ev = await askBlender(
    `
import os
prefs = bpy.context.preferences
result['addons'] = sorted(prefs.addons.keys())
flip = []
for o in bpy.data.objects:
    ff = getattr(o, 'flip_fluid', None)
    if ff is not None and getattr(ff, 'object_type', 'TYPE_NONE') != 'TYPE_NONE':
        flip.append({'name': o.name, 'type': ff.object_type})
result['flip_objects'] = flip
result['frames'] = [bpy.context.scene.frame_start, bpy.context.scene.frame_end]
result['blend'] = bpy.data.filepath
cache = None
for o in bpy.data.objects:
    ff = getattr(o, 'flip_fluid', None)
    if ff is not None and getattr(ff, 'object_type', '') == 'TYPE_DOMAIN':
        try:
            cache = bpy.path.abspath(ff.domain.cache.cache_directory)
        except Exception as e:
            cache = 'unreadable: ' + str(e)
result['cache_dir'] = cache
baked = []
if cache and os.path.isdir(cache):
    for root, dirs, files in os.walk(cache):
        for f in files:
            if f.endswith(('.bobj', '.bbox', '.wwp', '.wwi', '.fpd', '.ffp3')):
                baked.append(os.path.join(root, f))
result['baked_files'] = len(baked)
`,
    60_000,
  ).catch((e) => ({ status: 'error', message: String(e) }));
  writeFileSync(path.join(OUT, 'blender-evidence.json'), JSON.stringify(ev, null, 1));
  const r = ev.result ?? {};
  log(`add-ons now: ${JSON.stringify(r.addons)}`);
  log(
    `FLIP objects: ${JSON.stringify(r.flip_objects)}; cache ${r.cache_dir}; baked files ${r.baked_files}`,
  );
  const newAddons = (r.addons ?? []).filter((a) => !addonsBefore.includes(a));
  check(
    newAddons.some((a) => /flip/i.test(a)),
    `a FLIP Fluids add-on is enabled (new: ${JSON.stringify(newAddons)})`,
  );
  check(
    (r.flip_objects ?? []).some((o) => o.type === 'TYPE_DOMAIN') &&
      (r.flip_objects ?? []).some((o) => /FLUID|INFLOW/.test(o.type)),
    'a FLIP domain and a fluid (or inflow) object in the scene',
  );
  check((r.baked_files ?? 0) > 0, `the simulation was baked (${r.baked_files ?? 0} cache files)`);

  // The render the model showed: pictures in the chat.
  const pics = await page.$$eval('main img', (imgs) =>
    imgs
      .filter((i) => i.naturalWidth > 120)
      .map((i) => ({ src: i.currentSrc.slice(0, 200), w: i.naturalWidth, h: i.naturalHeight })),
  );
  writeFileSync(path.join(OUT, 'chat-pictures.json'), JSON.stringify(pics, null, 1));
  check(pics.length > 0, `a render is shown in the chat (${pics.length} pictures)`);
  await shot('01-chat-end');
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="thread-scroll"], .pd-thread-scroll');
    el?.scrollTo?.(0, 0);
  });
  await shot('02-chat-top');
} catch (error) {
  check(false, `probe error: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await askBlender('bpy.ops.wm.save_mainfile()').catch(() => {});
  await run('osascript', ['-e', 'tell application "Blender" to quit']).catch(() => {});
  for (let i = 0; i < 30 && (await blenderRunning()); i += 1) await sleep(500);
  log(`blender ${(await blenderRunning()) ? 'STILL RUNNING' : 'closed'}`);
  // The pi session itself (every message, thought and stop reason): the
  // throwaway home goes with finish(), and run 12 ended with no word why.
  try {
    const sessions = path.join(home, '.pi', 'agent', 'sessions');
    for (const dir of readdirSync(sessions)) {
      for (const f of readdirSync(path.join(sessions, dir))) {
        if (f.endsWith('.jsonl'))
          cpSync(path.join(sessions, dir, f), path.join(OUT, `session-${f}`));
      }
    }
  } catch (e) {
    log(`session not saved: ${String(e).slice(0, 120)}`);
  }
  const appLog = existsSync(APP_LOG) ? readFileSync(APP_LOG, 'utf8') : '';
  writeFileSync(
    path.join(OUT, 'blender-lines.txt'),
    appLog
      .split('\n')
      .filter((l) => /blender|flip/i.test(l))
      .join('\n'),
  );
  await finish();
}
