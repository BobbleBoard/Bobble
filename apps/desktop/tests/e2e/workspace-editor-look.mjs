/**
 * LOOK at the Image workspace's two layouts and the switch between them.
 *
 * The user asked for "a little sliding highlight button" at the top left of a
 * workspace that changes from the simple chat-shaped layout to the editor
 * (direction A, deliverables/ui-design/image-editor/proto-native). This shoots,
 * headless, in light and dark:
 *
 *   - the Simple layout, unchanged, with the Simple | Editor switch in the top bar;
 *   - the switch sliding — a trace of the pill's position every frame, and
 *     frames photographed in slow motion — and the switch under reduced motion;
 *   - the Editor: the start, a picture, the rail's hover label, Picture settings,
 *     the + menu, History and Layers, a pin and its chip, Crop and resize,
 *     Presets, the first-use hint, takes, a generation waiting, a tool that is
 *     not available yet, Remove background and Add text;
 *   - that the chosen layout survives a reload (the per-workspace memory).
 *
 * Then THE WIRING, end to end, with only the model stubbed (main's
 * `gen:generate` handler answers with a fixture picture): a generation reveals
 * on the canvas, a whole-picture edit sends the picture with its change amount,
 * a pin's edit is cropped, "redrawn" and composited back with every pixel
 * outside its region untouched, and crop, scale, text and (when the Vision
 * helper is built) Remove background make real new files.
 *
 * No model runs and nothing is downloaded (`PI_E2E_NO_SERVER=1`). The picture
 * is the Vision fixture photo.
 *
 *   node apps/desktop/tests/e2e/workspace-editor-look.mjs
 *   SHOT_DIR=… to write somewhere else (default deliverables/workspace-editor-image).
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const SHOT_DIR =
  process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'workspace-editor-image');
mkdirSync(SHOT_DIR, { recursive: true });

const { app, page, check, finish, home } = await launchApp('workspace-editor', {
  waitFor: '[data-testid="composer-input"]',
  env: { PI_E2E_NO_SERVER: '1' },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* Whole-window frames at CSS scale (1×) keep the set small; the toggle's clips
   stay at the display's own scale, where its detail lives. */
const shot = (label) =>
  page.screenshot({ path: path.join(SHOT_DIR, `${label}.png`), scale: 'css' });
const clip = async (label, selector, pad = 16) => {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) {
    check(false, `nothing to clip for ${label} (${selector})`);
    return;
  }
  await page.screenshot({
    path: path.join(SHOT_DIR, `${label}.png`),
    clip: {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: box.width + pad * 2,
      height: box.height + pad * 2,
    },
  });
};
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
  await sleep(250);
};
const size = (w, h) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.setContentSize(w, h);
    },
    [w, h],
  );
const visible = (sel) => page.locator(sel).first().isVisible();
const press = (key) => page.keyboard.press(key);
/* Off every control, so no hover label sits in a picture by accident. */
const rest = () => page.mouse.move(1100, 70);
const tool = async (id) => {
  await page.click(`[data-testid="editor-tool-${id}"]`);
  await rest();
};

/* The pictures: the Vision fixture photos, where generated media lives so the
   pd-file:// fence serves them, as generated pictures would be. */
const media = path.join(home, 'Bobble', 'generated', 'images');
mkdirSync(media, { recursive: true });
const pic = (src, name) => {
  const file = path.join(media, name);
  copyFileSync(path.join(REPO_ROOT, 'packages/pi-mac/fixtures/vision', src), file);
  return file;
};
const cat = pic('cat.jpg', 'cat-on-a-chair.jpg');
const takes = [
  cat,
  pic('apples.jpg', 'apples-1.jpg'),
  pic('cat.jpg', 'cat-2.jpg'),
  pic('apples.jpg', 'apples-2.jpg'),
];
const apples = takes[1];

const seedRun = (prompt, paths, at) =>
  page.evaluate(
    ({ prompt, paths, at }) =>
      window
        .__studio_runs()
        .getState()
        .add('image', {
          prompt,
          at,
          items: paths.map((p) => ({ path: p, kind: 'image', name: p.split('/').pop() })),
        }),
    { prompt, paths, at },
  );
const clearRuns = () => page.evaluate(() => window.__studio_runs().getState().clear('image'));
/* No module cards: on a probe home the image engine is "not installed", and the
   card is its own screen, not what this is looking at. */
const quietModules = () =>
  page.evaluate(() => window.__gen_modules_store().setState({ modules: [], loaded: true }));
const resetEditor = () =>
  page.evaluate(() =>
    window
      .__image_editor()
      .setState({ own: [], chosen: null, startedFresh: null, panelOpen: false, running: null }),
  );
const idleJob = () =>
  page.evaluate(() =>
    window.__studio_jobs().setState((s) => ({
      slots: { ...s.slots, image: { job: null, busy: false, error: null } },
    })),
  );
try {
  await page.waitForFunction(
    () =>
      typeof window.__pi_store === 'function' &&
      typeof window.__studio_runs === 'function' &&
      typeof window.__workspace_layout === 'function' &&
      typeof window.__modality_store === 'function',
    { timeout: 20000 },
  );
  await size(1440, 920);
  await sleep(800);
  await quietModules();

  for (const mode of ['light', 'dark']) {
    await setTheme(mode);
    await page.evaluate(() => window.__workspace_layout().getState().setLayout('image', 'simple'));
    await page.evaluate(() => window.__modality_store().getState().setView('image'));
    await page.waitForSelector('[data-testid="image-studio"]', { timeout: 10000 });
    await quietModules();
    await rest();
    await sleep(500);

    /* ── 1. the Simple layout, as it was, with the switch after the name ── */
    check(
      await visible('[data-testid="workspace-layout"]'),
      `[${mode}] no layout switch in the top bar`,
    );
    const order = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="studio-title"]')?.getBoundingClientRect();
      const s = document.querySelector('[data-testid="workspace-layout"]')?.getBoundingClientRect();
      return t && s
        ? {
            titleRight: t.right,
            switchLeft: s.left,
            dy: Math.abs(t.top + t.height / 2 - (s.top + s.height / 2)),
          }
        : null;
    });
    check(
      order !== null &&
        order.switchLeft >= order.titleRight &&
        order.switchLeft - order.titleRight < 24 &&
        order.dy < 3,
      `[${mode}] the switch sits right after the workspace's name, on its line: ${JSON.stringify(order)}`,
    );
    await shot(`simple-${mode}`);
    await clip(`toggle-simple-${mode}`, '[data-testid="workspace-layout"]', 12);

    /* ── 2. the switch slides ──
       First at real speed, tracing the pill's left edge every frame: a glide
       passes through positions between the two segments; a jump does not. */
    const trace = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const sel = '[data-testid="workspace-layout"] .pd-seg-thumb:not(.pd-seg-thumb--hover)';
          const lefts = [];
          const t0 = performance.now();
          document.querySelector('[data-testid="workspace-layout-editor"]')?.click();
          const step = () => {
            const t = document.querySelector(sel);
            if (t) lefts.push(Math.round(t.getBoundingClientRect().left * 10) / 10);
            if (performance.now() - t0 < 450) requestAnimationFrame(step);
            else resolve(lefts);
          };
          requestAnimationFrame(step);
        }),
    );
    /* A hidden window paints at a low rate, so the trace is sparse; one
       position strictly between the two ends is what a jump cannot produce. */
    const distinct = [...new Set(trace)];
    const lo = Math.min(...distinct);
    const hi = Math.max(...distinct);
    check(
      distinct.some((x) => x > lo + 1 && x < hi - 1),
      `[${mode}] the pill glides through in-between positions: ${JSON.stringify(distinct)}`,
    );
    await page.waitForSelector('[data-testid="image-editor"]', { timeout: 10000 });
    const landed = await page.evaluate(() => {
      const thumb = document.querySelector(
        '[data-testid="workspace-layout"] .pd-seg-thumb:not(.pd-seg-thumb--hover)',
      );
      const on = document.querySelector('[data-testid="workspace-layout-editor"]');
      if (!thumb || !on) return null;
      const a = thumb.getBoundingClientRect();
      const b = on.getBoundingClientRect();
      return { dx: Math.abs(a.left - b.left), dw: Math.abs(a.width - b.width) };
    });
    check(
      landed !== null && landed.dx < 1.5 && landed.dw < 1.5,
      `[${mode}] the pill lands exactly on Editor: ${JSON.stringify(landed)}`,
    );
    /* Then photographed in slow motion (the same transition, stretched for the
       camera only), Editor → Simple → Editor. */
    await page.addStyleTag({
      content:
        '.pd-seg--topbar[data-ready="true"] .pd-seg-thumb{transition-duration:1600ms!important}',
    });
    await page.click('[data-testid="workspace-layout-simple"]');
    await rest();
    await sleep(1800);
    await page.click('[data-testid="workspace-layout-editor"]');
    await rest();
    for (const i of [1, 2, 3, 4]) {
      await sleep(i === 1 ? 150 : 330);
      await clip(`toggle-slide-${mode}-${i}`, '[data-testid="workspace-layout"]', 12);
    }
    await page.evaluate(() => {
      for (const s of document.querySelectorAll('style'))
        if (s.textContent?.includes('transition-duration:1600ms')) s.remove();
    });
    await sleep(900);
    await clip(`toggle-editor-${mode}`, '[data-testid="workspace-layout"]', 12);

    /* ── 3. the editor's start ── */
    await clearRuns();
    await resetEditor();
    await idleJob();
    await quietModules();
    await rest();
    await sleep(500);
    check(
      await visible('[data-testid="editor-start"]'),
      `[${mode}] the editor opens on "Start a picture"`,
    );
    const title = await page.evaluate(() => {
      const h = document.querySelector('.ed-start-title');
      return h ? getComputedStyle(h).fontFamily : null;
    });
    check(/Fraunces/i.test(title ?? ''), `[${mode}] the start title is set in Fraunces: ${title}`);
    await shot(`editor-start-${mode}`);

    /* ── 4. a picture on the canvas ── */
    await seedRun('A tabby cat on a white chair', [cat], Date.now() - 60_000);
    await page.waitForSelector('[data-testid="editor-doc"] img', { timeout: 8000 });
    await sleep(700);
    await shot(`editor-picture-${mode}`);
    const geom = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const room = r('.ed-room');
      const doc = r('[data-testid="editor-doc"]');
      const bar = r('.ed-bar .pd-composer');
      const rail = r('[data-testid="editor-rail"]');
      return room && doc && bar && rail
        ? {
            docCentre: Math.round(doc.left + doc.width / 2 - room.left),
            roomCentre: Math.round(room.width / 2),
            barCentre: Math.round(bar.left + bar.width / 2 - room.left),
            docBottom: Math.round(doc.bottom),
            barTop: Math.round(bar.top),
            railRight: Math.round(rail.right),
            docLeft: Math.round(doc.left),
            barWidth: Math.round(bar.width),
          }
        : null;
    });
    check(
      geom !== null &&
        Math.abs(geom.docCentre - geom.roomCentre) <= 2 &&
        Math.abs(geom.barCentre - geom.roomCentre) <= 2 &&
        geom.docBottom < geom.barTop &&
        geom.railRight < geom.docLeft &&
        geom.barWidth <= 700,
      `[${mode}] the picture is centred, the composer under it, the rail clear of it: ${JSON.stringify(geom)}`,
    );
    const sendIdle = await page.evaluate(
      () => document.querySelector('[data-testid="editor-send"]')?.disabled,
    );
    check(sendIdle === true, `[${mode}] an empty composer has nothing to send`);

    /* ── 5. the rail's hover label ── */
    await page.hover('[data-testid="editor-tool-erase"]');
    await sleep(700);
    await shot(`editor-rail-hover-${mode}`);
    await rest();

    /* ── 6. Picture settings: opens just above its own chip. The user
       (2026-10-19): drop-ups are never pushed up past the input bar. ── */
    await page.fill(
      '[data-testid="editor-prompt"]',
      'Make the light a little warmer, like late afternoon',
    );
    await page.click('[data-testid="editor-settings-chip"]');
    await page.waitForSelector('[data-testid="editor-settings"]', { timeout: 5000 });
    await rest();
    await sleep(450);
    await shot(`editor-settings-${mode}`);
    const near = await page.evaluate(() => {
      const pop = document
        .querySelector('[data-testid="editor-settings"]')
        ?.getBoundingClientRect();
      const chip = document
        .querySelector('[data-testid="editor-settings-chip"]')
        ?.getBoundingClientRect();
      return pop && chip
        ? { popBottom: Math.round(pop.bottom), chipTop: Math.round(chip.top) }
        : null;
    });
    check(
      near !== null && near.popBottom <= near.chipTop && near.chipTop - near.popBottom <= 14,
      `[${mode}] Picture settings opens just above its chip: ${JSON.stringify(near)}`,
    );
    const ready = await page.evaluate(
      () => document.querySelector('[data-testid="editor-send"]')?.disabled,
    );
    check(ready === false, `[${mode}] with words typed, the round send can run`);
    await press('Escape');
    await sleep(200);

    /* ── 7. the + menu ── */
    await page.fill('[data-testid="editor-prompt"]', '');
    await page.click('[data-testid="editor-plus"]');
    await page.waitForSelector('[data-testid="editor-plus-removebg"]', { timeout: 5000 });
    await rest();
    await sleep(250);
    await shot(`editor-add-menu-${mode}`);
    await press('Escape');
    await sleep(200);

    /* ── 8. History and Layers ── */
    await seedRun('Warmer light, late afternoon', [cat], Date.now() - 30_000);
    await page.click('[data-testid="editor-panel-toggle"]');
    await page.waitForSelector('[data-testid="editor-panel"]', { timeout: 5000 });
    await rest();
    await sleep(500);
    await shot(`editor-panel-${mode}`);
    const shifted = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="editor-panel"]')?.getBoundingClientRect();
      const doc = document.querySelector('[data-testid="editor-doc"]')?.getBoundingClientRect();
      return panel && doc ? { gap: Math.round(panel.left - doc.right) } : null;
    });
    check(
      shifted !== null && shifted.gap >= 8,
      `[${mode}] the open panel never covers the picture: ${JSON.stringify(shifted)}`,
    );
    await page.click('[data-testid="editor-panel-toggle"]');
    await sleep(300);

    /* ── 9. a pin, and its chip in the composer ── */
    await tool('pin');
    const doc = await page.locator('[data-testid="editor-doc"]').boundingBox();
    if (doc !== null) {
      // On the cat: about (560, 330) of the 960×640 photo.
      await page.mouse.click(doc.x + doc.width * (560 / 960), doc.y + doc.height * (330 / 640));
    }
    await page.waitForSelector('[data-testid="editor-pin-chip"]', { timeout: 5000 });
    await rest();
    // Apple Vision answers in well under a second when its helper is built.
    await page
      .waitForFunction(
        () =>
          document
            .querySelector('[data-testid="editor-pin-chip"]')
            ?.textContent?.includes('object'),
        null,
        { timeout: 4000 },
      )
      .catch(() => undefined);
    await sleep(600);
    await shot(`editor-pin-${mode}`);
    const pinFacts = await page.evaluate(() => ({
      placeholder: document
        .querySelector('[data-testid="editor-prompt"]')
        ?.getAttribute('placeholder'),
      focused: document.activeElement?.getAttribute('data-testid'),
      chip: document.querySelector('[data-testid="editor-pin-chip"]')?.textContent,
      region: document.querySelector('[data-testid="editor-region"]')?.className,
    }));
    console.log(`[${mode}] pin: ${JSON.stringify(pinFacts)}`);
    check(
      pinFacts.placeholder === 'Describe the change at pin 1…' &&
        pinFacts.focused === 'editor-prompt',
      `[${mode}] a pin puts its chip in the composer and the caret in the field: ${JSON.stringify(pinFacts)}`,
    );
    await page.click('[data-testid="editor-pin-remove"]');
    await tool('select');

    /* ── 10. Crop and resize ── */
    await tool('crop');
    await page.waitForSelector('[data-testid="editor-strip-crop"]', { timeout: 5000 });
    await sleep(350);
    await shot(`editor-crop-${mode}`);
    await page.click('[data-testid="editor-crop-mode-extend"]');
    await rest();
    await sleep(250);
    await shot(`editor-crop-extend-${mode}`);
    check(
      await visible('[data-testid="editor-not-yet"]'),
      `[${mode}] Extend says plainly why it cannot run yet`,
    );
    await page.click('[data-testid="editor-crop-mode-crop"]');
    await tool('select');

    /* ── 11. Presets ── */
    await tool('presets');
    await page.waitForSelector('[data-testid="editor-presets"]', { timeout: 5000 });
    await sleep(400);
    await shot(`editor-presets-${mode}`);
    await press('Escape');
    await sleep(250);

    /* ── 12. the first-use hint beside the Pin tool ── */
    await page.evaluate(() => window.__pi_tip('pin', '[data-testid="editor-tool-pin"]'));
    await page.waitForSelector('[data-testid="tip-pin"]', { timeout: 5000 });
    await sleep(600);
    await shot(`editor-first-use-${mode}`);
    await page.click('[data-testid="tip-ok"]');
    await sleep(200);

    /* ── 13. a tool with no engine yet: it says so ── */
    await tool('erase');
    await page.waitForSelector('[data-testid="editor-strip-erase"]', { timeout: 5000 });
    await sleep(300);
    await shot(`editor-erase-not-yet-${mode}`);
    await tool('select');

    /* ── 14. Remove background (Apple Vision, when its helper is in this build) ── */
    await page.click('[data-testid="editor-plus"]');
    await page.click('[data-testid="editor-plus-removebg"]');
    await page.waitForSelector('[data-testid="editor-strip-removebg"]', { timeout: 5000 });
    await rest();
    await page
      .waitForFunction(
        () =>
          !/Cutting out/.test(
            document.querySelector('[data-testid="editor-strip-removebg"]')?.textContent ?? '',
          ),
        null,
        { timeout: 30000 },
      )
      .catch(() => undefined);
    await sleep(800);
    await shot(`editor-removebg-${mode}`);
    const removebg = await page.evaluate(
      () => document.querySelector('[data-testid="editor-strip-removebg"]')?.textContent ?? '',
    );
    console.log(`[${mode}] remove background: ${removebg}`);
    check(
      !/error|exception|undefined|\bat\s\w+\s\(/i.test(removebg),
      `[${mode}] Remove background never shows a raw error: ${removebg}`,
    );
    if (await visible('[data-testid="editor-backdrop"]')) {
      await page.click('[data-testid="editor-backdrop-blur"]');
      await rest();
      await sleep(500);
      await shot(`editor-removebg-blur-${mode}`);
    }
    await press('Escape');
    await sleep(200);

    /* ── 15. Add text ── */
    await page.click('[data-testid="editor-plus"]');
    await page.click('[data-testid="editor-plus-text"]');
    await page.waitForSelector('[data-testid="editor-text-input"]', { timeout: 5000 });
    await sleep(150);
    await page.keyboard.type('Sunday');
    await rest();
    await sleep(300);
    await shot(`editor-text-${mode}`);
    const typed = await page.evaluate(
      () => document.querySelector('[data-testid="editor-text-input"]')?.value,
    );
    check(typed === 'Sunday', `[${mode}] Add text takes the keys at once: ${typed}`);
    await press('Escape');
    await sleep(200);

    /* ── 16. takes ── */
    await seedRun('A cat and some apples', takes, Date.now());
    await page.waitForSelector('[data-testid="editor-takes-strip"]', { timeout: 5000 });
    await sleep(500);
    await shot(`editor-takes-${mode}`);

    /* ── 17. a generation waiting ── */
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
    /* Mid-cascade (the mark 4.1 s, the split 1.5 s, then the cascade): the
       loader's board capped, the dot field filling the frame around it. */
    await sleep(6400);
    await shot(`editor-generating-${mode}`);
    const waiting = await page.evaluate(() => {
      const card = document
        .querySelector('[data-testid="editor-pending"] .pd-media-frame')
        ?.getBoundingClientRect();
      const box = document.querySelector('[data-testid="editor-pending"]')?.getBoundingClientRect();
      return {
        line: document.querySelector('[data-testid="editor-waiting"]')?.textContent ?? '',
        fill: card && box ? Math.round((card.width / box.width) * 100) : null,
      };
    });
    check(
      /Step 14 of 30/.test(waiting.line) && /Stop/.test(waiting.line) && (waiting.fill ?? 0) >= 97,
      `[${mode}] the waiting card fills the picture's box and its line counts and offers Stop: ${JSON.stringify(waiting)}`,
    );
    await idleJob();
    await page.fill('[data-testid="editor-prompt"]', '');

    /* ── 18. back to Simple: exactly as it was, with the same runs ── */
    await page.click('[data-testid="workspace-layout-simple"]');
    await page.waitForSelector('[data-testid="image-studio"]', { timeout: 5000 });
    await rest();
    await sleep(600);
    await shot(`simple-with-runs-${mode}`);
    check(
      (await page.locator('[data-testid="studio-run-prompt"]').count()) >= 3,
      `[${mode}] Simple shows what the editor made — one set of runs`,
    );
    await clearRuns();
    await resetEditor();
  }

  /* ── 19. the 1100-wide window ── */
  await setTheme('light');
  await size(1100, 800);
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('image', 'editor'));
  await seedRun('A tabby cat on a white chair', [cat], Date.now());
  await rest();
  await sleep(700);
  await shot('editor-picture-light-1100');
  await clearRuns();
  await resetEditor();
  await sleep(300);
  await shot('editor-start-light-1100');
  await size(1440, 920);
  await sleep(400);

  /* ── 20. reduced motion: the pill jumps ── */
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sleep(100);
  const reduced = await page.evaluate(() => {
    const thumb = document.querySelector(
      '[data-testid="workspace-layout"] .pd-seg-thumb:not(.pd-seg-thumb--hover)',
    );
    return thumb ? getComputedStyle(thumb).transitionDuration : null;
  });
  check(
    reduced !== null && /^0s(, 0s)*$/.test(reduced),
    `under reduced motion the pill does not glide: ${reduced}`,
  );
  await page.emulateMedia({ reducedMotion: null });

  /* ── 21. THE WIRING, with only the model stubbed ─────────────────────── */
  await app.evaluate(({ ipcMain }, out) => {
    globalThis.__genReqs = [];
    ipcMain.removeHandler('gen:generate');
    ipcMain.handle('gen:generate', async (_e, req) => {
      globalThis.__genReqs.push(req);
      await new Promise((r) => setTimeout(r, 400));
      return {
        jobId: `stub-${globalThis.__genReqs.length}`,
        outputs: [{ path: out, seed: 7, model: 'stub' }],
      };
    });
  }, apples);
  const lastReq = () => app.evaluate(() => globalThis.__genReqs.at(-1) ?? null);
  const historyCount = () =>
    page.evaluate(() => {
      const ed = window.__image_editor().getState();
      return window.__studio_runs().getState().runs.image.length + ed.own.length;
    });
  const docSize = () =>
    page.evaluate(() => {
      const img = document.querySelector('[data-testid="editor-doc"] img.ed-doc-img');
      return img
        ? { w: img.naturalWidth, h: img.naturalHeight, src: img.getAttribute('src') }
        : null;
    });
  const waitHistory = (n) =>
    page.waitForFunction(
      (n) =>
        window.__studio_runs().getState().runs.image.length +
          window.__image_editor().getState().own.length >=
        n,
      n,
      { timeout: 20000 },
    );

  // a) generate: the waiting card, then the picture revealed on the canvas
  await page.fill('[data-testid="editor-prompt"]', 'Green apples on a table');
  await press('Enter');
  await page.waitForSelector('[data-testid="editor-pending"]', { timeout: 5000 });
  await waitHistory(1);
  await page.waitForSelector('[data-testid="editor-doc"] img.ed-doc-img', { timeout: 15000 });
  let req = await lastReq();
  check(
    req?.kind === 'image' &&
      req.prompt === 'Green apples on a table' &&
      req.inputImage === undefined &&
      /^\d+x\d+$/.test(req.size ?? ''),
    `generate sends a fresh request: ${JSON.stringify(req)}`,
  );
  await sleep(600);
  await shot('wired-generate-light');

  // b) whole-picture edit: the picture goes as the input, with its change amount
  await seedRun('A tabby cat on a white chair', [cat], Date.now());
  await page.waitForFunction(
    (p) =>
      decodeURIComponent(
        document.querySelector('[data-testid="editor-doc"] img')?.getAttribute('src') ?? '',
      ).includes(p),
    'cat-on-a-chair',
    { timeout: 8000 },
  );
  await sleep(400);
  await page.fill('[data-testid="editor-prompt"]', 'Make the light warmer');
  await press('Enter');
  await waitHistory(3);
  req = await lastReq();
  check(
    req?.inputImage === cat && req.strength === 0.6 && req.size === '960x640',
    `a whole-picture edit sends the picture, its own size and the change amount: ${JSON.stringify(req)}`,
  );
  await page.waitForSelector('[data-testid="editor-doc"] img.ed-doc-img', { timeout: 15000 });
  await sleep(600);

  // c) a pin's edit: cropped, redrawn, put back — nothing outside the region changes
  await seedRun('A tabby cat on a white chair', [cat], Date.now());
  await page.waitForFunction(
    (p) =>
      decodeURIComponent(
        document.querySelector('[data-testid="editor-doc"] img')?.getAttribute('src') ?? '',
      ).includes(p),
    'cat-on-a-chair',
    { timeout: 8000 },
  );
  await sleep(400);
  await tool('pin');
  const box = await page.locator('[data-testid="editor-doc"]').boundingBox();
  if (box !== null) await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.5);
  await page.waitForSelector('[data-testid="editor-pin-chip"]', { timeout: 5000 });
  await sleep(1200);
  const before = await historyCount();
  await page.keyboard.type('a red bow tie');
  await press('Enter');
  await sleep(200);
  await shot('wired-pin-running-light');
  await waitHistory(before + 1);
  req = await lastReq();
  check(
    /image-edits\/pin-region-/.test(req?.inputImage ?? '') && req?.n === 1,
    `a pin's edit hands the engine a crop of its region: ${JSON.stringify(req)}`,
  );
  await page.waitForFunction(
    () =>
      /pin-edit-/.test(
        decodeURIComponent(
          document.querySelector('[data-testid="editor-doc"] img')?.getAttribute('src') ?? '',
        ),
      ),
    null,
    { timeout: 15000 },
  );
  await sleep(800);
  await shot('wired-pin-done-light');
  const untouched = await page.evaluate(async (orig) => {
    const load = async (u) => createImageBitmap(await (await fetch(u)).blob());
    const after = document.querySelector('[data-testid="editor-doc"] img')?.getAttribute('src');
    const a = await load(after);
    const b = await load(`pd-file://f${orig.split('/').map(encodeURIComponent).join('/')}`).catch(
      () => null,
    );
    const read = (bmp) => {
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const x = c.getContext('2d');
      x.drawImage(bmp, 0, 0);
      return x;
    };
    if (b === null) return { error: 'original unreadable' };
    const A = read(a);
    const B = read(b);
    const px = (ctx, x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    const diff = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
    return {
      size: [a.width, a.height, b.width, b.height],
      corner: diff(px(A, 10, 10), px(B, 10, 10)),
      farRight: diff(px(A, 930, 600), px(B, 930, 600)),
      atPin: diff(px(A, 403, 320), px(B, 403, 320)),
    };
  }, cat);
  console.log(`pin composite: ${JSON.stringify(untouched)}`);
  check(
    untouched.size?.[0] === 960 &&
      untouched.size?.[1] === 640 &&
      untouched.corner <= 2 &&
      untouched.farRight <= 2 &&
      untouched.atPin > 20,
    `the pin's region changed and every pixel outside it did not: ${JSON.stringify(untouched)}`,
  );

  // d) crop and scale: real files at the right size
  await tool('crop');
  await page.click('[data-testid="editor-send"]');
  await page.waitForFunction(
    () =>
      window
        .__image_editor()
        .getState()
        .own.some((v) => v.label.startsWith('Crop')),
    null,
    { timeout: 10000 },
  );
  await sleep(600);
  let sz = await docSize();
  check(
    sz?.w === 960 && sz?.h === 540,
    `Crop to 16:9 makes a 960 × 540 picture: ${JSON.stringify(sz)}`,
  );
  await shot('wired-crop-done-light');
  await tool('crop');
  await page.click('[data-testid="editor-crop-mode-scale"]');
  await page.click('[data-testid="editor-send"]');
  await page.waitForFunction(
    () =>
      window
        .__image_editor()
        .getState()
        .own.some((v) => v.label.startsWith('Scale')),
    null,
    { timeout: 10000 },
  );
  await sleep(600);
  sz = await docSize();
  check(
    sz?.w === 480 && sz?.h === 270,
    `Scale to 50% makes a 480 × 270 picture: ${JSON.stringify(sz)}`,
  );

  // e) text set on the picture
  await seedRun('A tabby cat on a white chair', [cat], Date.now());
  await sleep(500);
  await page.click('[data-testid="editor-plus"]');
  await page.click('[data-testid="editor-plus-text"]');
  await page.waitForSelector('[data-testid="editor-text-input"]', { timeout: 5000 });
  await sleep(150);
  await page.keyboard.type('Sunday');
  await page.click('[data-testid="editor-text-done"]');
  await page.waitForFunction(
    () =>
      window
        .__image_editor()
        .getState()
        .own.some((v) => v.label === 'Text: Sunday'),
    null,
    { timeout: 10000 },
  );
  await rest();
  await sleep(700);
  await shot('wired-text-done-light');

  // f) remove background, for real, when the Vision helper is built
  await page.click('[data-testid="editor-plus"]');
  await page.click('[data-testid="editor-plus-removebg"]');
  await rest();
  const cut = await page
    .waitForSelector('[data-testid="editor-backdrop"]', { timeout: 30000 })
    .then(() => true)
    .catch(() => false);
  if (cut) {
    await page.click('[data-testid="editor-backdrop-white"]');
    await page.click('[data-testid="editor-removebg-done"]');
    await page.waitForFunction(
      () =>
        window
          .__image_editor()
          .getState()
          .own.some((v) => v.label === 'White background'),
      null,
      { timeout: 15000 },
    );
    await rest();
    await sleep(700);
    await shot('wired-removebg-white-light');
  } else {
    console.log(
      'remove background: the Vision helper is not built here; its plain reason was shown',
    );
    await press('Escape');
  }

  // g) History lists it all, in order
  await page.click('[data-testid="editor-panel-toggle"]');
  await rest();
  await sleep(500);
  await shot('wired-history-light');
  await page.click('[data-testid="editor-panel-toggle"]');

  /* ── 22. remembered across a reload of the window ── */
  const stored = await page.evaluate(() => localStorage.getItem('pd-workspace-layout-v1'));
  check(stored === '{"image":"editor"}', `the layout is stored per workspace: ${stored}`);
  await page.reload();
  await page.waitForFunction(() => typeof window.__modality_store === 'function', null, {
    timeout: 20000,
  });
  await page.evaluate(() => window.__modality_store().getState().setView('image'));
  const reopened = await page
    .waitForSelector('[data-testid="image-editor"]', { timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  check(reopened, 'after a reload the Image workspace opens in the Editor it was left in');
  /* Video has an editor too, and keeps its own choice: still Simple here. */
  await page.evaluate(() => window.__modality_store().getState().setView('video'));
  await page.waitForSelector('[data-testid="video-studio"]', { timeout: 10000 });
  await sleep(500);
  check(
    await visible('[data-testid="workspace-layout"]'),
    'the Video workspace shows its own switch, and its own (Simple) layout',
  );
} finally {
  await finish();
}
