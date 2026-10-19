/**
 * LOOK at the Video workspace's Editor layout (direction A, "the clip on the
 * table": deliverables/ui-design/video-editor/proto-a), and at the Image
 * editor's start and waiting screens it shares its fixes with.
 *
 * Headless, in light and dark, at 1440 × 920 (sidebar open) and 1100 × 800
 * (sidebar closed, as the design's own 1100 shots), every Video editor state:
 *
 *   empty (with the rail's reason on hover) · generating · takes · settings ·
 *   edit (Trim on a three-shot video) · panel (History and Shots) · extend and
 *   first-frame (they say plainly why they cannot run) · grab a frame ·
 *   the rail's name and key on hover · and Simple, unchanged.
 *
 * Then the Image editor's start and generating screens, in the same four.
 *
 * Then THE WIRING, end to end, with only the model stubbed (main's
 * `gen:generate` answers with a fixture clip): a take is generated and lands
 * on the player; trim keeps playback inside the range; split and join; a
 * second shot plays after the first; Export encodes the cut through the Mac
 * helper (when it is built — `swift build -c release` in packages/pi-mac/swift)
 * and the file's length is the cut's; shots of two shapes are refused in
 * words; Grab a frame lands in the Image Workspace.
 *
 * The clips are made on the fly from the repo's own fixture pictures, with
 * ffmpeg when it is on this Mac (an H.264 MP4 with a sound track, which is what
 * the video graphs write); without it, in the window with MediaRecorder (a
 * WebM — the export check is skipped then: AVFoundation does not read WebM).
 * No model runs and nothing is downloaded (`PI_E2E_NO_SERVER=1`).
 *
 *   node apps/desktop/tests/e2e/video-editor-look.mjs
 *   SHOT_DIR=… / IMAGE_SHOT_DIR=… to write somewhere else.
 *   ONLY=look|image|wiring to run one part.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const SHOT_DIR =
  process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'workspace-editor-video');
const IMAGE_SHOT_DIR =
  process.env.IMAGE_SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'workspace-editor-image');
mkdirSync(SHOT_DIR, { recursive: true });
mkdirSync(IMAGE_SHOT_DIR, { recursive: true });
const ONLY = process.env.ONLY ?? '';
/* REVIEW_DIR=…: also photograph the waiting card through its loop, for a look. */
const REVIEW =
  process.env.REVIEW_DIR !== undefined ? { dir: process.env.REVIEW_DIR, last: 0 } : null;
if (REVIEW !== null) mkdirSync(REVIEW.dir, { recursive: true });
const runs = (part) => ONLY === '' || ONLY === part;

const { app, page, check, finish, home } = await launchApp('video-editor', {
  waitFor: '[data-testid="composer-input"]',
  env: { PI_E2E_NO_SERVER: '1' },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (label, dir = SHOT_DIR) =>
  page.screenshot({ path: path.join(dir, `${label}.png`), scale: 'css' });
const setTheme = async (mode) => {
  await page.evaluate(
    (m) =>
      window
        .__settings_store()
        .getState()
        .update({ theme: { flavor: 'bobble', mode: m } }),
    mode,
  );
  await page.waitForFunction((m) => document.documentElement.dataset.mode === m, mode, {
    timeout: 5000,
  });
  /* The app sweeps the old theme away block by block; let it finish. */
  await sleep(2000);
};
const size = (w, h) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(w, h);
    },
    [w, h],
  );
const sidebar = async (open) => {
  const want = open ? 'expand-sidebar' : 'collapse-sidebar';
  if (await page.locator(`[data-testid="${want}"]`).count()) {
    await page.click(`[data-testid="${want}"]`);
    await sleep(500);
  }
};
const visible = (sel) => page.locator(sel).first().isVisible();
const press = (key) => page.keyboard.press(key);
/* Off every control (the room's empty top), so no hover sits in a picture by accident. */
const rest = () => page.mouse.move(700, 58);
const tool = async (id) => {
  await page.click(`[data-testid="editor-tool-${id}"]`);
  await rest();
};
const quietModules = () =>
  page.evaluate(() => window.__gen_modules_store().setState({ modules: [], loaded: true }));
const noRawError = (text, what) =>
  check(
    !/\berror\b|exception|undefined|\bat\s\w+\s\(|ENOENT|errno/i.test(text ?? ''),
    `${what} never shows a raw error: ${text}`,
  );

/* ── the clips ─────────────────────────────────────────────────────────── */
const media = path.join(home, 'Bobble', 'generated', 'videos');
mkdirSync(media, { recursive: true });
const pics = path.join(REPO_ROOT, 'packages/pi-mac/fixtures/vision');
let ffmpeg = null;
for (const bin of ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
  try {
    execFileSync(bin, ['-version'], { stdio: 'ignore' });
    ffmpeg = bin;
    break;
  } catch {
    // not here
  }
}
const ext = ffmpeg !== null ? 'mp4' : 'webm';
/** A clip with motion: a slow push in (or a pan) over a fixture picture, with a tone. */
function makeClip(name, picture, secs, w, h, move, tone) {
  const out = path.join(media, `${name}.${ext}`);
  if (ffmpeg === null) return out;
  const frames = secs * 24;
  const z =
    move === 'in'
      ? `zoom='1+0.25*on/${frames}'`
      : move === 'out'
        ? `zoom='1.25-0.25*on/${frames}'`
        : `zoom='1.18'`;
  const x = move === 'pan' ? `x='(iw-iw/zoom)*on/${frames}'` : `x='iw/2-(iw/zoom/2)'`;
  execFileSync(ffmpeg, [
    '-loglevel',
    'error',
    '-y',
    '-loop',
    '1',
    '-i',
    path.join(pics, picture),
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${tone}:sample_rate=48000`,
    '-t',
    String(secs),
    '-vf',
    `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},zoompan=${z}:${x}:y='ih/2-(ih/zoom/2)':d=1:s=${w}x${h}:fps=24,format=yuv420p`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-c:a',
    'aac',
    '-shortest',
    out,
  ]);
  return out;
}
const CLIPS = {
  cat: makeClip('a-tabby-cat-on-a-chair', 'cat.jpg', 4, 768, 432, 'in', 220),
  apples: makeClip('green-apples-on-a-table', 'apples.jpg', 2, 768, 432, 'pan', 330),
  close: makeClip('the-cat-close-up', 'cat.jpg', 4, 768, 432, 'out', 262),
  tall: makeClip('a-tall-shot', 'apples.jpg', 2, 432, 768, 'in', 196),
};

/** Without ffmpeg: record the same kind of clip in the window (WebM, no sound). */
async function recordClipsInWindow() {
  for (const [key, file] of Object.entries(CLIPS)) {
    if (existsSync(file)) continue;
    const picture = key === 'apples' || key === 'tall' ? 'apples.jpg' : 'cat.jpg';
    const [w, h] = key === 'tall' ? [432, 768] : [768, 432];
    const secs = key === 'apples' || key === 'tall' ? 2 : 4;
    const b64 = await page.evaluate(
      async ({ url, w, h, secs }) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        const rec = new MediaRecorder(c.captureStream(24), { mimeType: 'video/webm' });
        const parts = [];
        rec.ondataavailable = (e) => parts.push(e.data);
        rec.start();
        const t0 = performance.now();
        await new Promise((done) => {
          const step = () => {
            const k = Math.min(1, (performance.now() - t0) / (secs * 1000));
            const z = 1 + 0.25 * k;
            const sw = img.width / z;
            const sh = (sw * h) / w;
            ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
            if (k < 1) requestAnimationFrame(step);
            else done();
          };
          step();
        });
        rec.stop();
        await new Promise((r) => (rec.onstop = r));
        const buf = await new Blob(parts, { type: 'video/webm' }).arrayBuffer();
        let s = '';
        for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
        return btoa(s);
      },
      {
        url: `pd-file://f${path.join(pics, picture).split('/').map(encodeURIComponent).join('/')}`,
        w,
        h,
        secs,
      },
    );
    writeFileSync(file, Buffer.from(b64, 'base64'));
  }
}

const MODEL = 'ltx-2.5-distilled';
const seedRun = (prompt, paths, at) =>
  page.evaluate(
    ({ prompt, paths, at, model }) =>
      window
        .__studio_runs()
        .getState()
        .add('video', {
          prompt,
          at,
          model,
          items: paths.map((p) => ({ path: p, kind: 'video', name: p.split('/').pop() })),
        }),
    { prompt, paths, at, model: MODEL },
  );
const clearRuns = () => page.evaluate(() => window.__studio_runs().getState().clear('video'));
const resetEditor = () =>
  page.evaluate(() =>
    window.__video_editor().setState({
      added: [],
      shots: null,
      chosen: null,
      selected: 0,
      edits: [],
      currentEdit: null,
      startedFresh: null,
      panelOpen: false,
      problem: null,
      rendered: null,
      sound: true,
    }),
  );
const idleJob = () =>
  page.evaluate(() =>
    window.__studio_jobs().setState((s) => ({
      slots: { ...s.slots, video: { job: null, busy: false, error: null } },
    })),
  );
const waitFrames = () =>
  page
    .waitForFunction(() => document.querySelectorAll('.ved-seg-frames img').length > 0, null, {
      timeout: 15000,
    })
    .catch(() => undefined);
const openVideoEditor = async () => {
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('video', 'editor'));
  await page.evaluate(() => window.__modality_store().getState().setView('video'));
  await page.waitForSelector('[data-testid="video-editor"]', { timeout: 10000 });
  await quietModules();
};
const T0 = Date.now() - 20 * 60_000;
const seedThree = async () => {
  await seedRun('a tabby cat on a white chair, slow push in', [CLIPS.cat], T0);
  await seedRun('green apples on a table, slow pan', [CLIPS.apples], T0 + 60_000);
  await seedRun('the cat close up, pulling back', [CLIPS.close], T0 + 120_000);
};

/* ── every state, in one theme at one size ─────────────────────────────── */
async function shootAll(mode, w) {
  const tag = `${mode}-${w}`;
  await clearRuns();
  await resetEditor();
  await idleJob();
  await page.fill('[data-testid="editor-prompt"]', '');
  await rest();
  await sleep(500);

  /* empty: the start, and the rail's reason on a tool that cannot run yet */
  check(
    await visible('[data-testid="editor-start"]'),
    `[${tag}] the editor opens on "Start a video"`,
  );
  const start = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ed-start-card')].map((c) => {
      const r = c.getBoundingClientRect();
      const inside = (sel) => {
        const e = c.querySelector(sel)?.getBoundingClientRect();
        return (
          e !== undefined &&
          e.left >= r.left - 0.5 &&
          e.right <= r.right + 0.5 &&
          e.top >= r.top - 0.5 &&
          e.bottom <= r.bottom + 0.5
        );
      };
      const icon = c.querySelector('.ed-start-card-icon svg')?.getBoundingClientRect();
      const title = getComputedStyle(c.querySelector('.ed-start-card-title'));
      const line = getComputedStyle(c.querySelector('.ed-start-card-line'));
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        wordsInside: inside('.ed-start-card-title') && inside('.ed-start-card-line'),
        icon: icon ? Math.round(icon.width) : 0,
        title: `${title.fontSize}/${title.fontWeight}`,
        line: line.fontSize,
      };
    });
    const t = document.querySelector('.ed-start-title');
    return { cards, font: t ? getComputedStyle(t).fontFamily : '' };
  });
  check(/Fraunces/i.test(start.font), `[${tag}] the title is Fraunces: ${start.font}`);
  check(
    start.cards.length === 4 &&
      start.cards.every(
        (c) =>
          c.wordsInside &&
          c.icon >= 24 &&
          c.icon <= 28 &&
          c.title === '14px/500' &&
          c.line === '13px' &&
          c.h < 90,
      ) &&
      new Set(start.cards.map((c) => c.w)).size === 1,
    `[${tag}] four compact cards, words inside, even widths: ${JSON.stringify(start.cards)}`,
  );
  const railStart = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="editor-tool-"]')].map((b) => ({
      id: b.dataset.testid.replace('editor-tool-', ''),
      off: b.dataset.off === 'true',
      ink: getComputedStyle(b.querySelector('svg')).opacity,
    })),
  );
  check(
    railStart.find((t) => t.id === 'select')?.off === false &&
      railStart.find((t) => t.id === 'presets')?.off === false &&
      ['trim', 'extend', 'frame'].every((id) => railStart.find((t) => t.id === id)?.off),
    `[${tag}] only the tools that need a clip are dimmed: ${JSON.stringify(railStart)}`,
  );
  await page.hover('[data-testid="editor-tool-trim"]');
  await sleep(700);
  const why = await page.textContent('[data-testid="editor-tool-trim"] .ed-tip');
  check(/Trim\s*Make a clip first/.test(why ?? ''), `[${tag}] Trim says why on hover: ${why}`);
  await shot(`empty-${tag}`);
  await rest();

  /* generating: the app's loader, its board capped, its line and Stop */
  await page.fill(
    '[data-testid="editor-prompt"]',
    'a tabby cat on a white chair, soft window light, slow push in',
  );
  await page.evaluate(() =>
    window.__studio_jobs().setState((s) => ({
      slots: {
        ...s.slots,
        video: {
          busy: true,
          error: null,
          job: {
            prompt: 'a tabby cat on a white chair, soft window light, slow push in',
            startedAt: Date.now() - 300_000,
            size: '768x432',
            step: 5,
            total: 8,
            cancellable: true,
          },
        },
      },
    })),
  );
  await page.waitForSelector('[data-testid="video-pending"]', { timeout: 5000 });
  await rest();
  /* The loader's loop is the mark (4.1 s), the split (1.5 s), the cascade (4.2 s)
     and the filmstrip: photograph it mid-cascade, as the design's still is. */
  if (REVIEW !== null && tag === 'light-1440') {
    for (const at of [1500, 4600, 6200, 7600, 9000, 11200, 13000]) {
      await sleep(at - (REVIEW.last ?? 0));
      REVIEW.last = at;
      await page.screenshot({
        path: path.join(REVIEW.dir, `video-loader-${at}.png`),
        scale: 'css',
      });
    }
    REVIEW.last = 0;
    await idleJob();
    await page.evaluate(() =>
      window.__studio_jobs().setState((s) => ({
        slots: {
          ...s.slots,
          video: {
            busy: true,
            error: null,
            job: {
              prompt: 'a tabby cat on a white chair, soft window light, slow push in',
              startedAt: Date.now() - 300_000,
              size: '768x432',
              step: 5,
              total: 8,
              cancellable: true,
            },
          },
        },
      })),
    );
    await page.waitForSelector('[data-testid="video-pending"]', { timeout: 5000 });
  }
  await sleep(6400);
  const loader = await page.evaluate(() => {
    const host = document.querySelector(
      '[data-testid="video-pending"] [data-testid="bobble-loader"]',
    );
    const frame = document
      .querySelector('[data-testid="video-pending"] .pd-media-frame')
      ?.getBoundingClientRect();
    return {
      board: Number(host?.dataset.board ?? 0),
      frame: frame ? [Math.round(frame.width), Math.round(frame.height)] : null,
      line: document.querySelector('[data-testid="editor-waiting"]')?.textContent ?? '',
    };
  });
  check(
    loader.board > 0 &&
      loader.board <= 340 &&
      /Step 5 of 8/.test(loader.line) &&
      /Stop/.test(loader.line),
    `[${tag}] the loader's board is capped in the big frame, the line counts and offers Stop: ${JSON.stringify(loader)}`,
  );
  await shot(`generating-${tag}`);
  await idleJob();
  await page.fill('[data-testid="editor-prompt"]', '');

  /* takes: the clip on the player, the shot bar of its frames, the takes strip */
  await seedThree();
  await page.waitForSelector('[data-testid="video-player"]', { timeout: 8000 });
  await page.waitForSelector('[data-testid="editor-takes-strip"]', { timeout: 8000 });
  await waitFrames();
  await page
    .waitForFunction(() => document.querySelectorAll('.ved-take-pick img').length >= 3, null, {
      timeout: 15000,
    })
    .catch(() => undefined);
  await page.evaluate(() => {
    const v = document.querySelector('[data-testid="video-player-el"]');
    if (v) v.currentTime = 1.6;
  });
  await rest();
  await sleep(800);
  const geom = await page.evaluate(() => {
    const r = (s) => document.querySelector(s)?.getBoundingClientRect();
    const p = r('[data-testid="video-player"]');
    const b = r('[data-testid="video-shotbar"]');
    const c = r('.ed-bar .pd-composer');
    const rail = r('[data-testid="editor-rail"]');
    return p && b && c && rail
      ? {
          barUnder: Math.round(b.top - p.bottom),
          clear: Math.round(c.top - b.bottom),
          railClear: Math.round(p.left - rail.right),
          sameWidth: Math.round(b.width - p.width),
        }
      : null;
  });
  check(
    geom !== null &&
      geom.barUnder >= 10 &&
      geom.clear > 8 &&
      geom.railClear > 0 &&
      geom.sameWidth === 0,
    `[${tag}] the shot bar sits under the player, clear of the composer: ${JSON.stringify(geom)}`,
  );
  await shot(`takes-${tag}`);

  /* the rail on a tool that can run: its name and key */
  await page.hover('[data-testid="editor-tool-trim"]');
  await sleep(700);
  const tip = await page.textContent('[data-testid="editor-tool-trim"] .ed-tip');
  check(/Trim\s*T/.test(tip ?? ''), `[${tag}] Trim's hover names it and its key: ${tip}`);
  await shot(`rail-hover-${tag}`);
  await rest();

  /* settings: one Video settings chip, seven rows, clear of what you typed */
  await page.fill('[data-testid="editor-prompt"]', 'the cat turns slowly toward the camera');
  await page.click('[data-testid="editor-settings-chip"]');
  await page.waitForSelector('[data-testid="editor-settings"]', { timeout: 5000 });
  await rest();
  await sleep(450);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="editor-settings"] .ed-set-label')].map((e) =>
      e.textContent?.trim(),
    ),
  );
  check(
    JSON.stringify(rows) ===
      JSON.stringify(['Shape', 'Size', 'Length', 'Frame rate', 'Sound', 'Model', 'Enhance']),
    `[${tag}] Video settings has its seven rows: ${JSON.stringify(rows)}`,
  );
  check(
    (await page.locator('[data-testid="editor-model-chip"]').count()) === 0,
    `[${tag}] no model chip in the composer (the model is in Video settings and the top bar)`,
  );
  await shot(`settings-${tag}`);
  await press('Escape');
  await sleep(200);
  await page.fill('[data-testid="editor-prompt"]', '');

  /* edit: a three-shot video, Trim on shot 3 */
  await page.click('[data-testid="video-take-1"]');
  await sleep(300);
  await page.click('[data-testid="video-take-join-2"]');
  await page.waitForFunction(
    () => (window.__video_editor().getState().shots ?? []).length === 2,
    null,
    {
      timeout: 8000,
    },
  );
  await page.click('[data-testid="video-take-join-3"]');
  await page.waitForFunction(
    () => (window.__video_editor().getState().shots ?? []).length === 3,
    null,
    {
      timeout: 8000,
    },
  );
  await waitFrames();
  await tool('trim');
  await page.waitForSelector('[data-testid="video-strip-trim"]', { timeout: 5000 });
  await page.focus('[data-testid="video-trim-in"]');
  for (let i = 0; i < 4; i++) await press('ArrowRight');
  await page.focus('[data-testid="video-trim-out"]');
  for (let i = 0; i < 8; i++) await press('ArrowLeft');
  await page.focus('[data-testid="video-trim-in"]');
  await press('ArrowRight');
  await press('ArrowLeft');
  await rest();
  await sleep(600);
  const trim = await page.evaluate(() => ({
    readIn: document.querySelector('[data-testid="video-trim-in-readout"]')?.textContent,
    readOut: document.querySelector('[data-testid="video-trim-out-readout"]')?.textContent,
    length: document.querySelector('[data-testid="video-trim-length"]')?.textContent,
    tag: document.querySelector('[data-testid="video-player-tag"]')?.textContent,
  }));
  check(
    trim.readIn === '0:00.4' &&
      trim.readOut === '0:03.2' &&
      /2\.8 of 4\.0 s/.test(trim.length ?? ''),
    `[${tag}] Trim reads its In and Out: ${JSON.stringify(trim)}`,
  );
  await shot(`edit-${tag}`);
  await page.click('[data-testid="video-trim-done"]');
  await rest();
  await sleep(300);

  /* panel: History and Shots, closed by default */
  await page.click('[data-testid="editor-panel-toggle"]');
  await page.waitForSelector('[data-testid="editor-panel"]', { timeout: 5000 });
  await rest();
  await sleep(500);
  const panel = await page.evaluate(() => ({
    history: [...document.querySelectorAll('[data-testid="editor-history"] .tp-history-label')].map(
      (e) => e.textContent,
    ),
    shots: document.querySelectorAll('[data-testid="video-shots"] .ed-layer').length,
    gap: (() => {
      const p = document.querySelector('[data-testid="editor-panel"]')?.getBoundingClientRect();
      const v = document.querySelector('[data-testid="video-player"]')?.getBoundingClientRect();
      return p && v ? Math.round(p.left - v.right) : null;
    })(),
  }));
  check(
    panel.shots === 3 &&
      panel.history.some((l) => /^Joined into 3 shots$/.test(l ?? '')) &&
      panel.history.some((l) => /^Trimmed shot 3 to 2\.8 s$/.test(l ?? '')) &&
      (panel.gap ?? -1) >= 8,
    `[${tag}] History lists the takes and edits, Shots the three shots, clear of the player: ${JSON.stringify(panel)}`,
  );
  await shot(`panel-${tag}`);
  await page.click('[data-testid="editor-panel-toggle"]');
  await sleep(300);

  /* extend: has no backend, and says so */
  await tool('extend');
  await page.waitForSelector('[data-testid="video-strip-extend"]', { timeout: 5000 });
  await sleep(300);
  const ext = await page.textContent('[data-testid="video-not-yet"]');
  noRawError(ext, `[${tag}] Extend`);
  await shot(`extend-${tag}`);
  await press('Escape');
  await sleep(200);

  /* a picture as the first frame: has no backend, and says so */
  await page.click('[data-testid="editor-plus"]');
  await page.click('[data-testid="video-plus-first-frame"]');
  await page.waitForSelector('[data-testid="video-strip-firstFrame"]', { timeout: 5000 });
  await rest();
  await sleep(300);
  await shot(`first-frame-${tag}`);
  await press('Escape');
  await sleep(200);

  /* grab a frame */
  await tool('frame');
  await page.waitForSelector('[data-testid="video-strip-frame"]', { timeout: 5000 });
  await sleep(300);
  await shot(`frame-${tag}`);
  await press('Escape');
  await sleep(200);

  /* back to Simple: exactly as it was, with the same runs */
  await page.click('[data-testid="workspace-layout-simple"]');
  await page.waitForSelector('[data-testid="video-studio"]', { timeout: 5000 });
  await rest();
  await sleep(600);
  check(
    (await page.locator('[data-testid="studio-run-prompt"]').count()) >= 3,
    `[${tag}] Simple shows what the editor has — one set of runs`,
  );
  await shot(`simple-${tag}`);
  await page.click('[data-testid="workspace-layout-editor"]');
  await page.waitForSelector('[data-testid="video-editor"]', { timeout: 5000 });
}

/* ── the Image editor's start and waiting screens ──────────────────────── */
async function shootImage(mode, w) {
  const tag = `${mode}-${w}`;
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('image', 'editor'));
  await page.evaluate(() => window.__modality_store().getState().setView('image'));
  await page.waitForSelector('[data-testid="image-editor"]', { timeout: 10000 });
  await quietModules();
  await page.evaluate(() => {
    window.__studio_runs().getState().clear('image');
    window
      .__image_editor()
      .setState({ own: [], chosen: null, startedFresh: null, panelOpen: false, running: null });
    window.__studio_jobs().setState((s) => ({
      slots: { ...s.slots, image: { job: null, busy: false, error: null } },
    }));
  });
  await page.fill('[data-testid="editor-prompt"]', '');
  await rest();
  await sleep(500);
  const start = await page.evaluate(() => ({
    cards: [...document.querySelectorAll('.ed-start-card')].map((c) =>
      Math.round(c.getBoundingClientRect().height),
    ),
    rail: [...document.querySelectorAll('[data-testid^="editor-tool-"]')].map(
      (b) =>
        `${b.dataset.testid.replace('editor-tool-', '')}:${b.dataset.off === 'true' ? 'off' : 'on'}`,
    ),
  }));
  check(
    start.cards.length === 4 &&
      start.cards.every((h) => h < 90) &&
      start.rail.includes('select:on') &&
      start.rail.includes('presets:on') &&
      start.rail.includes('pin:off'),
    `[image ${tag}] compact cards and a rail that reads as ready: ${JSON.stringify(start)}`,
  );
  await shot(`editor-start-${tag}`, IMAGE_SHOT_DIR);
  await page.fill(
    '[data-testid="editor-prompt"]',
    'a tabby cat on a white chair, soft window light',
  );
  await page.evaluate(() =>
    window.__studio_jobs().setState((s) => ({
      slots: {
        ...s.slots,
        image: {
          busy: true,
          error: null,
          job: {
            prompt: 'a tabby cat on a white chair, soft window light',
            startedAt: Date.now() - 42_000,
            size: '1024x1024',
            step: 14,
            total: 30,
            cancellable: true,
          },
        },
      },
    })),
  );
  await page.waitForSelector('[data-testid="editor-pending"]', { timeout: 5000 });
  await rest();
  await sleep(6400);
  const board = await page.evaluate(() =>
    Number(
      document.querySelector('[data-testid="editor-pending"] [data-testid="bobble-loader"]')
        ?.dataset.board ?? 0,
    ),
  );
  check(board > 0 && board <= 340, `[image ${tag}] the waiting card's board is capped: ${board}`);
  await shot(`editor-generating-${tag}`, IMAGE_SHOT_DIR);
  await page.evaluate(() =>
    window.__studio_jobs().setState((s) => ({
      slots: { ...s.slots, image: { job: null, busy: false, error: null } },
    })),
  );
  await page.fill('[data-testid="editor-prompt"]', '');
}

try {
  await page.waitForFunction(
    () =>
      typeof window.__studio_runs === 'function' &&
      typeof window.__workspace_layout === 'function' &&
      typeof window.__modality_store === 'function' &&
      typeof window.__studio_jobs === 'function',
    { timeout: 20000 },
  );
  await size(1440, 920);
  await sleep(800);
  await quietModules();
  if (ffmpeg === null) await recordClipsInWindow();
  console.log(
    `clips: ${ffmpeg !== null ? 'H.264 MP4 with sound (ffmpeg)' : 'WebM (MediaRecorder)'}`,
  );

  const SIZES = [
    [1440, 920, true],
    [1100, 800, false],
  ];
  if (runs('look')) {
    for (const [w, h, open] of SIZES) {
      await size(w, h);
      await sidebar(open);
      await sleep(400);
      for (const mode of ['light', 'dark']) {
        await setTheme(mode);
        await openVideoEditor();
        check(
          await visible('[data-testid="workspace-layout"]'),
          `[${mode}-${w}] the Video workspace has the Simple | Editor switch`,
        );
        await shootAll(mode, w);
      }
    }
  }
  if (runs('image')) {
    for (const [w, h, open] of SIZES) {
      await size(w, h);
      await sidebar(open);
      await sleep(400);
      for (const mode of ['light', 'dark']) {
        await setTheme(mode);
        await shootImage(mode, w);
      }
    }
  }

  if (runs('wiring')) {
    /* ── THE WIRING, with only the model stubbed ─────────────────────────── */
    await size(1440, 920);
    await sidebar(true);
    await setTheme('light');
    await openVideoEditor();
    await clearRuns();
    await resetEditor();
    await idleJob();
    const made = path.join(media, `a-new-take.${ext}`);
    copyFileSync(CLIPS.close, made);
    await app.evaluate(({ ipcMain }, out) => {
      globalThis.__genReqs = [];
      ipcMain.removeHandler('gen:generate');
      ipcMain.handle('gen:generate', async (_e, req) => {
        globalThis.__genReqs.push(req);
        await new Promise((r) => setTimeout(r, 700));
        return {
          jobId: `stub-${globalThis.__genReqs.length}`,
          outputs: [{ path: out, seed: 7, model: 'stub' }],
        };
      });
    }, made);
    const saved = path.join(tmpdir(), `video-editor-export-${Date.now()}.mp4`);
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, saved);

    // a) generate: the waiting card, then the take on the player
    await page.fill('[data-testid="editor-prompt"]', 'a cat close up, pulling back');
    await press('Enter');
    await page.waitForSelector('[data-testid="video-pending"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="video-player"]', { timeout: 20000 });
    const req = await app.evaluate(() => globalThis.__genReqs.at(-1) ?? null);
    check(
      req?.kind === 'video' &&
        req.prompt === 'a cat close up, pulling back' &&
        req.seconds === 4 &&
        /^\d+x\d+$/.test(req.size ?? '') &&
        (req.fps === 16 || req.fps === 24),
      `generate sends a video request at the model's own frame rate: ${JSON.stringify(req)}`,
    );
    await waitFrames();
    await sleep(500);
    await shot('wired-generate-light');

    // b) trim, then play: the playhead stays inside the range
    await seedRun('a tabby cat on a white chair, slow push in', [CLIPS.cat], Date.now());
    await page.waitForFunction(
      (p) =>
        (document.querySelector('[data-testid="video-player-el"]')?.dataset.src ?? '').includes(p),
      'a-tabby-cat',
      { timeout: 8000 },
    );
    await page.waitForFunction(
      () => Object.keys(window.__video_editor().getState().durations).length >= 2,
      null,
      { timeout: 8000 },
    );
    await tool('trim');
    await page.focus('[data-testid="video-trim-in"]');
    for (let i = 0; i < 10; i++) await press('ArrowRight');
    await page.focus('[data-testid="video-trim-out"]');
    for (let i = 0; i < 10; i++) await press('ArrowLeft');
    await page.click('[data-testid="video-trim-done"]');
    const trimmed = await page.evaluate(() => window.__video_editor().getState().shots?.[0]);
    check(
      Math.abs((trimmed?.in ?? 0) - 1) < 0.01 && Math.abs((trimmed?.out ?? 0) - 3) < 0.01,
      `trim keeps 1.0–3.0 s of the 4 s take: ${JSON.stringify(trimmed)}`,
    );
    await page.click('[data-testid="video-play"]');
    const seen = [];
    for (let i = 0; i < 12; i++) {
      await sleep(200);
      seen.push(
        await page.evaluate(() => {
          const v = document.querySelector('[data-testid="video-player-el"]');
          return v ? Math.round(v.currentTime * 100) / 100 : -1;
        }),
      );
    }
    await sleep(1200);
    const after = await page.evaluate(() => ({
      paused: document.querySelector('[data-testid="video-player-el"]')?.paused,
      time: document.querySelector('[data-testid="video-time"]')?.textContent,
    }));
    check(
      seen.every((t) => t >= 0.95 && t <= 3.1) &&
        after.paused === true &&
        /0:02\.0\s*\/\s*0:02\.0/.test(after.time ?? ''),
      `playback runs inside the trim and stops at its end: ${JSON.stringify({ seen, after })}`,
    );

    // c) split at the playhead, then join the halves back
    await page.evaluate(() => {
      const v = document.querySelector('[data-testid="video-player-el"]');
      if (v) v.currentTime = 2;
    });
    await sleep(300);
    await tool('trim');
    await page.click('[data-testid="video-split"]');
    let shots = await page.evaluate(() => window.__video_editor().getState().shots);
    check(
      shots?.length === 2 && Math.abs(shots[0].out - 2) < 0.05 && Math.abs(shots[1].in - 2) < 0.05,
      `split cuts the shot at the playhead: ${JSON.stringify(shots?.map((s) => [s.in, s.out]))}`,
    );
    await page.click('[data-testid="video-join"]');
    shots = await page.evaluate(() => window.__video_editor().getState().shots);
    check(
      shots?.length === 1 && Math.abs(shots[0].in - 1) < 0.01 && Math.abs(shots[0].out - 3) < 0.01,
      `join puts the halves back: ${JSON.stringify(shots?.map((s) => [s.in, s.out]))}`,
    );
    await page.click('[data-testid="video-trim-done"]');

    // d) join another take on; the second shot plays after the first
    await page.click('[data-testid="video-take-join-1"]');
    await page.waitForFunction(
      () => (window.__video_editor().getState().shots ?? []).length === 2,
      null,
      {
        timeout: 8000,
      },
    );
    const total = await page.textContent('[data-testid="video-time"]');
    check(/\/\s*0:06\.0/.test(total ?? ''), `two shots, 2.0 s + 4.0 s: ${total}`);
    await page.evaluate(() => {
      const v = document.querySelector('[data-testid="video-player-el"]');
      if (v) v.currentTime = 2.6;
    });
    await sleep(200);
    await page.click('[data-testid="video-play"]');
    const crossed = await page
      .waitForFunction(
        () =>
          (document.querySelector('[data-testid="video-player-el"]')?.dataset.src ?? '').includes(
            'a-new-take',
          ),
        null,
        { timeout: 6000 },
      )
      .then(() => true)
      .catch(() => false);
    check(crossed, 'playback crosses the seam into the second shot');
    await sleep(600);
    await page.click('[data-testid="video-play"]');
    await shot('wired-two-shots-light');

    // e) export: one file, encoded by AVFoundation through the Mac helper
    const helper = path.join(REPO_ROOT, 'packages/pi-mac/swift/.build/release/pi-mac');
    if (ext === 'mp4' && existsSync(helper)) {
      await page.click('[data-testid="editor-export"]');
      const done = await page
        .waitForFunction(() => window.__video_editor().getState().rendered !== null, null, {
          timeout: 60000,
        })
        .then(() => true)
        .catch(() => false);
      await sleep(800);
      const problem = await page.evaluate(() => window.__video_editor().getState().problem);
      check(done && problem === null, `Export encodes the cut: ${problem ?? 'ok'}`);
      check(existsSync(saved), `the Save sheet got the file: ${saved}`);
      if (ffmpeg !== null && existsSync(saved)) {
        const probe = execFileSync(ffmpeg.replace(/ffmpeg$/, 'ffprobe'), [
          '-v',
          'error',
          '-show_entries',
          'format=duration:stream=codec_type',
          '-of',
          'compact',
          saved,
        ]).toString();
        const dur = Number(/duration=([\d.]+)/.exec(probe)?.[1] ?? 0);
        check(
          Math.abs(dur - 6) < 0.15 && /codec_type=audio/.test(probe),
          `the exported file is the cut: 6.0 s with sound — ${probe.trim().replace(/\n/g, ' ')}`,
        );
      }
      // sound off: the same cut, with no track
      await page.evaluate(() => window.__video_editor().getState().setSound(false));
      await page.click('[data-testid="editor-export"]');
      await page.waitForFunction(
        () => (window.__video_editor().getState().rendered?.key ?? '').includes('"sound":false'),
        null,
        { timeout: 60000 },
      );
      await sleep(600);
      if (ffmpeg !== null) {
        const probe = execFileSync(ffmpeg.replace(/ffmpeg$/, 'ffprobe'), [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_type',
          '-of',
          'compact',
          saved,
        ]).toString();
        check(
          !/audio/.test(probe),
          `Sound off exports the cut silent: ${probe.trim().replace(/\n/g, ' ')}`,
        );
      }
      await page.evaluate(() => window.__video_editor().getState().setSound(true));
    } else {
      console.log('export: skipped (needs MP4 clips and the built Mac helper)');
    }

    // f) shots of two shapes: refused, in words
    await seedRun('a tall shot', [CLIPS.tall], Date.now() + 5);
    await page.waitForFunction(
      () => Object.keys(window.__video_editor().getState().sizes).length >= 3,
      null,
      { timeout: 8000 },
    );
    const n = await page.evaluate(() => window.__studio_runs().getState().runs.video.length);
    await page.click(`[data-testid="video-take-join-${n}"]`).catch(async () => {
      await page.click('[data-testid="editor-panel-toggle"]');
      await page.click('[data-testid="video-add-shot"]');
      await page.click(`[data-testid="video-add-shot-${n}"]`);
    });
    await page.waitForFunction(
      () => (window.__video_editor().getState().shots ?? []).length >= 3,
      null,
      {
        timeout: 8000,
      },
    );
    await page.click('[data-testid="editor-export"]');
    await page.waitForSelector('[data-testid="editor-problem"]', { timeout: 8000 });
    const refused = await page.textContent('[data-testid="editor-problem"]');
    check(
      /different sizes/.test(refused ?? ''),
      `shots of two shapes are refused in words: ${refused}`,
    );
    noRawError(refused, 'the export refusal');
    await rest();
    await sleep(300);
    await shot('wired-two-shapes-light');
    await page.click('.ed-problem-x');

    // g) grab a frame, into the Image Workspace
    await page.evaluate(() => window.__workspace_layout().getState().setLayout('image', 'editor'));
    await page.evaluate(() => window.__video_editor().getState().select(0));
    await tool('frame');
    await page.click('[data-testid="video-frame-image"]');
    await page.waitForFunction(() => window.__modality_store().getState().view === 'image', null, {
      timeout: 8000,
    });
    await sleep(800);
    const handed = await page.evaluate(() => {
      const img = document.querySelector('[data-testid="editor-doc"] img');
      return img ? decodeURIComponent(img.getAttribute('src') ?? '') : null;
    });
    check(
      /image-edits\/.*frame/.test(handed ?? ''),
      `Grab a frame lands in the Image Workspace: ${handed}`,
    );
    await shot('wired-grab-to-image-light');
  }
} finally {
  await finish();
}
