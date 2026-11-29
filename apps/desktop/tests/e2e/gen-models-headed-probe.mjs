/**
 * THE 2026-11-27 GENERATION MODELS, THROUGH THE APP — a model run, so HEADED
 * (never focused): `PI_E2E_HEADED=1`.
 *
 *   image  Image studio, Qwen-Image 2.1 Turbo, one picture of a sign that
 *          quotes a word: the words-in-picture check reads it back and redraws
 *          when wrong (text-check.ts). Logs every job note, so a redraw shows.
 *   3d     Bobble 3D, one picture → TRELLIS.2 → Hi3D refine → texture, at the
 *          workspace's own default resolution. Logs each stage message.
 *   audio  Audio studio, Speech with the default built-in voice (Qwen3-TTS
 *          CustomVoice), one line.
 *
 * The app's chat model comes up as it always does (its boot preload), so the
 * 3D job meets it: it waits out the load, parks the model if the chain does
 * not fit beside it, and the probe checks the model comes back after.
 *
 *   SECTIONS  comma list (default image,3d,audio)
 *   IMAGE3D   the picture to make 3D from (required for 3d)
 *   RES3D     low|medium|high for this run (default: the workspace's)
 *   REFINE3D  1|0 — Hi3D refine for this run (default: the workspace's, off)
 *   MAX_MIN   per-section cap in minutes (default 20)
 *   CHAT_MODEL  pin the chat model the boot preload loads (a catalog id)
 *
 * Uses a throwaway home on the REAL model cache. Run `npm run build` first,
 * and run it inside the heavy lock: node scripts/with-lock.mjs heavy -- …
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const SECTIONS = new Set((process.env.SECTIONS ?? 'image,3d,audio').split(','));
const CAP_MS = Number(process.env.MAX_MIN ?? 20) * 60_000;
const IMAGE3D = process.env.IMAGE3D;
const RES3D = process.env.RES3D;
const REFINE3D = process.env.REFINE3D;

const home = probeHome('gen-models-headed', { stable: true });
/* CHAT_MODEL=<catalog id> pins the chat model the boot preload brings up (the
   default "balanced" tier picks by the machine's state, and a run meant to sit
   beside a 9B got a 2B). */
if (process.env.CHAT_MODEL) {
  const file = path.join(home, '.bobble', 'settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  settings.modelSelection = { mode: 'model', modelId: process.env.CHAT_MODEL };
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}
const outRoot = path.join(home, 'Bobble', 'generated');
mkdirSync(outRoot, { recursive: true });
const before = new Set(readdirSync(outRoot));
const newFiles = (re) =>
  readdirSync(outRoot)
    .filter((n) => !before.has(n))
    .flatMap((d) => {
      const full = path.join(outRoot, d);
      return statSync(full).isDirectory()
        ? readdirSync(full).map((f) => path.join(full, f))
        : [full];
    })
    .filter((f) => re.test(f));

const { app, page, shot, check, finish, shotDir } = await launchApp('gen-models-headed', {
  env: { HOME: home, BOBBLE_GEN: '1' },
  realCache: true,
  args: ['--', '--piE2E=1'],
  timeout: 60_000,
});

const t = (t0) => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
/** The chat model's state as the app sees it — loading, parked, or up. */
const chatState = () =>
  page
    .evaluate(() => window.piDesktop.invoke('llm:get-status', undefined))
    .then((st) => ({
      phase: st.phase,
      model: st.model?.id ?? st.loading?.modelId ?? null,
      ...(st.loading?.estimatedGB !== undefined ? { loadingGB: st.loading.estimatedGB } : {}),
      ...(st.parked !== undefined ? { parked: st.parkedReason ?? true } : {}),
    }))
    .catch((e) => ({ error: String(e).slice(0, 120) }));
/* The app's own output, kept beside the shots: a job that never starts says
   why only there. */
{
  const { createWriteStream } = await import('node:fs');
  const out = createWriteStream(path.join(shotDir, 'app.log'));
  app.process().stdout?.on('data', (d) => out.write(d));
  app.process().stderr?.on('data', (d) => out.write(d));
}
const openStudio = async (view) => {
  await page.evaluate((v) => window.__modality_store().getState().setView(v), view);
};
const leaveStudio = async () => {
  for (let i = 0; i < 6; i++) {
    if ((await page.$('.pd-composer-editor')) !== null) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
};
const openRail = async () => {
  if ((await page.getAttribute('[data-testid="studio-settings"]', 'data-open')) !== 'true') {
    await page.click('[data-testid="studio-settings-toggle"]');
  }
  await page.waitForTimeout(350);
};
/** Run the studio and log each distinct job note until a result card or an error. */
const runStudio = async (label) => {
  const t0 = Date.now();
  await page.click('[data-testid="studio-run"]');
  let last = '';
  while (Date.now() - t0 < CAP_MS) {
    const st = await page
      .evaluate(() => ({
        // the pending card carries the job's note (a redraw says so here)
        meta: document.querySelector('[data-testid="studio-job"]')?.textContent ?? '',
        pending: document.querySelector('[data-testid="studio-job"]') !== null,
        stoppable:
          document.querySelector('[data-testid="studio-run"]')?.getAttribute('data-stop') ===
          'true',
        cards: document.querySelectorAll('[data-testid="media-card"]').length,
        err: document.querySelector('.pd-studio-error')?.textContent ?? '',
      }))
      .catch(() => null);
    if (st === null) return { ok: false, seconds: (Date.now() - t0) / 1000 };
    if (st.meta !== last && st.meta.length > 0) {
      last = st.meta;
      console.log(`   [${label} ${t(t0)}] ${last}`);
    }
    if (st.err.length > 0) {
      check(false, `${label} failed: ${st.err.slice(0, 200)}`);
      return { ok: false, seconds: (Date.now() - t0) / 1000 };
    }
    if (Date.now() - t0 > 3000 && !st.pending && !st.stoppable && st.cards > 0) {
      return { ok: true, seconds: (Date.now() - t0) / 1000 };
    }
    await page.waitForTimeout(1000);
  }
  check(false, `${label}: nothing after ${t(t0)}`);
  return { ok: false, seconds: (Date.now() - t0) / 1000 };
};

try {
  await page.waitForFunction(() => typeof window.__modality_store === 'function', {
    timeout: 30_000,
  });

  /* ------------------------------------------- IMAGE: words in the picture */
  if (SECTIONS.has('image')) {
    await openStudio('image');
    await page.waitForSelector('.pd-studio', { timeout: 20_000 });
    await openRail();
    await page.click('[data-testid="image-model-rail"]');
    await page.waitForTimeout(250);
    const picked = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')];
      const want = rows.find(
        (r) => /turbo/i.test(r.textContent ?? '') && /qwen/i.test(r.textContent ?? ''),
      );
      if (want === undefined) return null;
      want.click();
      return want.textContent?.trim() ?? '';
    });
    check(picked !== null, 'the image model picker has no Qwen-Image Turbo row');
    console.log(`   image model: ${picked}`);
    // the menu closes on a pick; Escape here would leave the studio
    await page.waitForTimeout(300);
    await page.fill(
      '[data-testid="studio-prompt"]',
      'A neon shop sign that reads "BOBBLE", rainy night, reflections on wet pavement, cinematic',
    );
    const r = await runStudio('image');
    const pngs = newFiles(/\.(png|jpe?g|webp)$/i);
    console.log(
      `   image: ${r.ok ? 'done' : 'NOT done'} in ${r.seconds.toFixed(0)}s, files: ${pngs.length}`,
    );
    check(r.ok && pngs.length > 0, 'no picture came back');
    await shot('1-image');
    await leaveStudio();
  }

  /* ------------------------------------- 3D: picture → TRELLIS → Hi3D → texture */
  if (SECTIONS.has('3d')) {
    check(IMAGE3D !== undefined && existsSync(IMAGE3D), 'IMAGE3D is not set to a picture');
    await openStudio('3d');
    await page.waitForSelector('[data-testid="tp-root"]', { timeout: 30_000 });
    await page.waitForFunction(
      () =>
        typeof window.__gen3d_store === 'function' && window.__gen3d_store().getState().engineReady,
      { timeout: 180_000 },
    );
    const opts = await page.evaluate(() => {
      const s = window.__tripo_store().getState();
      return {
        resolution: s.genResolution,
        refine: s.genRefine,
        finish: s.genFinish,
        model: s.genModel,
      };
    });
    console.log(`   3D settings (the workspace defaults): ${JSON.stringify(opts)}`);
    // RES3D (low|medium|high) and REFINE3D (1|0) override the workspace's
    // defaults for this run; unset, the run is what a person gets by default.
    const want = {
      ...(RES3D !== undefined ? { genResolution: RES3D } : {}),
      ...(REFINE3D !== undefined ? { genRefine: REFINE3D === '1' } : {}),
    };
    await page.evaluate((w) => window.__tripo_store().setState(w), want);
    const ran = await page.evaluate(() => {
      const s = window.__tripo_store().getState();
      return { resolution: s.genResolution, refine: s.genRefine };
    });
    console.log(`   3D this run: ${JSON.stringify(ran)}`);
    await page.setInputFiles('[data-testid="tp-image-input"]', IMAGE3D);
    await page.waitForTimeout(800);
    await shot('2-3d-input');
    const t0 = Date.now();
    await page.click('[data-testid="tp-generate-btn"]');
    let last = '';
    let job = null;
    const stages = [];
    let lastBeat = 0;
    let shotTaken = false;
    let chatParkedDuring = false;
    console.log(`   chat model at the click: ${JSON.stringify(await chatState())}`);
    while (Date.now() - t0 < CAP_MS) {
      job = await page.evaluate(() => {
        const g = window.__gen3d_store().getState();
        const j = g.job;
        return j === null
          ? {
              startError: g.startError,
              waiting: g.waiting ?? null,
              downloadPrompt: g.downloadPromptOpen,
              engineReady: g.engineReady,
            }
          : { stage: j.stage, message: j.message, done: j.done, error: j.error ?? null };
      });
      if (Date.now() - lastBeat > 10_000) {
        lastBeat = Date.now();
        const chat = await chatState();
        if (chat?.parked) chatParkedDuring = true;
        console.log(`   [3d ${t(t0)}] state ${JSON.stringify(job)} chat ${JSON.stringify(chat)}`);
      }
      if (!shotTaken && Date.now() - t0 > 20_000) {
        shotTaken = true;
        await shot('2b-3d-after-click');
      }
      if (job.startError) {
        check(false, `3D refused to start: ${job.startError}`);
        break;
      }
      const line = `${job.stage ?? ''}: ${job.message ?? ''}`;
      if (line !== last && job.message) {
        last = line;
        console.log(`   [3d ${t(t0)}] ${line}`);
        if (stages.at(-1) !== job.stage) stages.push(job.stage);
      }
      if (job.done || job.error) break;
      await page.waitForTimeout(1000);
    }
    console.log(
      `   3D: ${job?.done ? 'done' : 'NOT done'} in ${t(t0)}; stages ${stages.join(' → ')}${job?.error ? `; error: ${job.error}` : ''}`,
    );
    check(job?.done === true && !job?.error, '3D did not finish');
    /* The chat model a 3D job parked to make room comes back when the job
       ends (gen3d-admission.ts) — on the same URL, ready to answer. */
    {
      const tBack = Date.now();
      let chat = await chatState();
      if (chat?.parked) chatParkedDuring = true;
      while (chatParkedDuring && chat?.parked && Date.now() - tBack < 180_000) {
        await page.waitForTimeout(2000);
        chat = await chatState();
      }
      console.log(
        `   chat model after the job: ${JSON.stringify(chat)}${chatParkedDuring ? ` (parked during the run; back in ${t(tBack)})` : ''}`,
      );
      if (chatParkedDuring)
        check(!chat?.parked && chat?.phase === 'ready', 'the chat model did not come back');
    }
    if (ran.refine) check(stages.includes('refine'), 'the job never ran the refine stage');
    await page.waitForTimeout(3000);
    await shot('3-3d-result');
    await leaveStudio();
  }

  /* ------------------------------------------------- AUDIO: a built-in voice */
  if (SECTIONS.has('audio')) {
    await openStudio('audio');
    await page.waitForSelector('.pd-studio', { timeout: 20_000 });
    await openRail();
    await page.click('[data-testid="audio-mode-rail"] >> text=Speech').catch(() => undefined);
    await page.waitForTimeout(300);
    const rail = await page.evaluate(
      () => document.querySelector('[data-testid="studio-settings"]')?.textContent ?? '',
    );
    console.log(`   audio rail: ${rail.replace(/\s+/g, ' ').slice(0, 200)}`);
    await page.fill(
      '[data-testid="studio-prompt"]',
      'Thanks for waiting. The package left the warehouse this morning and should arrive on Friday.',
    );
    const r = await runStudio('speech');
    const waves = newFiles(/\.(wav|mp3|m4a|flac)$/i);
    for (const w of waves)
      console.log(`   wrote ${w} (${(statSync(w).size / 1024).toFixed(0)} KB)`);
    check(r.ok && waves.length > 0, 'no speech came back');
    await shot('4-audio');
    await leaveStudio();
  }
  console.log(`shots: ${shotDir}`);
} finally {
  await finish();
}
