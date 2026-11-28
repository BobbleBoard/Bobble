/**
 * A PICTURE AND A VOICE, AND NOTHING IN `~/.cache/huggingface`.
 *
 * MEASURED 2026-11-27: the image (mflux) and voice (mlx-audio) workers ran with
 * no HF_HOME, so their repo-id downloads — FLUX.2 klein 4-bit, Qwen3-TTS,
 * Kokoro, ~9 GB over two days — went into the user's default Hugging Face
 * cache, where Manage Storage cannot see them. And every `uv run --with` env
 * the app ever resolved stayed in uv's cache: 157 of them, 96 GB by `du`.
 *
 * This drives the Image studio (FLUX.2 klein) and the Audio studio (its
 * built-in voices — Kokoro until 2026-11-28)
 * with the real engine and the real model library, a throwaway HOME, and
 * checks after each:
 *   - nothing was written under the user's `~/.cache/huggingface`, nor under
 *     the throwaway HOME's (huggingface_hub's default, had HF_HOME been lost);
 *   - the repo the worker loaded is on its library shelf, reached through a
 *     link in the workers' hub cache (`<support>/gen3d/hf/hub`);
 *   - each module runs in ONE env made from its hashed lock
 *     (`<support>/gen/envs/<env>`, stamped, no torch inside), and uv's own
 *     cache gained no `environments-v2` entry for them.
 *
 * HF_HOME is the user's real `~/.cache/huggingface`, as a real launch sees it:
 * klein (and Kokoro, before its removal) sat there from the leak, so jobs CLONE them
 * into Bobble's hub (worker-hf's adoptUserHubCopies) rather than download them
 * again — and a worker that lost its own HF_HOME would write there, which the
 * first check catches. The user's copies must still be there afterwards.
 *
 * uv's cache and its Pythons are the user's real ones (UV_CACHE_DIR,
 * UV_PYTHON_INSTALL_DIR): the envs land in the real support folder, so they
 * must point at an interpreter that outlives the throwaway HOME.
 *
 * The library migration is lifted for this run (BOBBLE_MIGRATE_LIBRARY=1):
 * shelving a job's download IS that migration, and the library here is the
 * real one, not a temp folder — exactly what the app does on a real launch.
 *
 *   PI_E2E_HEADED=1 node apps/desktop/tests/e2e/gen-storage-probe.mjs   (on screen, never focused)
 */
import {
  existsSync,
  lstatSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const CAP_MS = Number(process.env.MAX_MIN ?? 20) * 60_000;
const REAL_HF = path.join(homedir(), '.cache', 'huggingface');
const SUPPORT = path.join(homedir(), '.cache', 'bobble');
const LIBRARY = path.join(homedir(), 'Bobble', 'Models');
const HUB = path.join(SUPPORT, 'gen3d', 'hf', 'hub');

const home = probeHome('gen-storage');
const startMs = Date.now();
const homeHf = path.join(home, '.cache', 'huggingface');
const REAL_UV_CACHE = path.join(homedir(), '.cache', 'uv');
const ENVS = path.join(SUPPORT, 'gen', 'envs');

/** Every file under `dir` changed since the run began (none when it does not exist). */
function writtenSince(dir) {
  const out = [];
  const walk = (d) => {
    let names;
    try {
      names = readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n);
      let st;
      try {
        st = lstatSync(p);
      } catch {
        continue;
      }
      if (st.mtimeMs >= startMs - 1000) out.push(p);
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out;
}

/** The hub entry for `repo` and where it points (null when absent). */
function hubEntry(repo) {
  const at = path.join(HUB, `models--${repo.replace('/', '--')}`);
  try {
    const st = lstatSync(at);
    if (!st.isSymbolicLink()) return { at, link: false, to: null };
    return { at, link: true, to: path.resolve(path.dirname(at), readlinkSync(at)) };
  } catch {
    return null;
  }
}

/** uv's own cached environments (`environments-v2/<bucket>/<hash>`). */
function uvEnvLinks() {
  const root = path.join(REAL_UV_CACHE, 'environments-v2');
  const out = [];
  for (const b of existsSync(root) ? readdirSync(root) : []) {
    if (b.startsWith('.')) continue;
    for (const e of readdirSync(path.join(root, b))) out.push(`${b}/${e}`);
  }
  return out;
}

/**
 * Whether a uv environment is a GENERATION WORKER's: it holds mflux, mlx-audio
 * or misaki. Anything else that `uv run` made during the run is not the
 * workers' — the app's own chat model server still starts that way (one env
 * per role, uv-envs.ts), and other sessions on this Mac use uv too.
 */
function isWorkerUvEnv(entry) {
  const root = path.join(REAL_UV_CACHE, 'environments-v2', entry);
  try {
    const lib = path.join(realpathSync(root), 'lib');
    const py = readdirSync(lib).find((n) => n.startsWith('python'));
    if (py === undefined) return false;
    const names = readdirSync(path.join(lib, py, 'site-packages'));
    return names.some((n) => /^(mflux|mlx_audio|misaki)[-_.]/i.test(n));
  } catch {
    return false;
  }
}

/** A module env: stamped from its lock, its packages, and whether torch got in. */
function moduleEnv(id) {
  const dir = path.join(ENVS, id);
  const stamped = existsSync(path.join(dir, '.bobble-lock'));
  let site = null;
  try {
    const py = readdirSync(path.join(dir, 'lib')).find((n) => n.startsWith('python'));
    site = py === undefined ? null : path.join(dir, 'lib', py, 'site-packages');
  } catch {
    site = null;
  }
  const names = site === null ? [] : readdirSync(site);
  return {
    dir,
    stamped,
    packages: names.filter((n) => n.endsWith('.dist-info')).length,
    heavy: ['torch', 'cv2', 'matplotlib', 'twine', 'sounddevice'].filter((m) => names.includes(m)),
  };
}

const uvEnvsBefore = uvEnvLinks();
/** The repos the old leak left in the user's cache: these must be cloned in, not fetched. */
const leakedBefore = new Set(
  [
    'RunPod/FLUX.2-klein-4B-mflux-4bit',
    'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit',
  ].filter((r) =>
    existsSync(path.join(REAL_HF, 'hub', `models--${r.replace('/', '--')}`, 'snapshots')),
  ),
);
console.log(`in the user's cache before the run: ${[...leakedBefore].join(', ') || 'none'}`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, shot, check, finish } = await launchApp('gen-storage', {
  env: {
    HOME: home,
    HF_HOME: REAL_HF,
    BOBBLE_GEN: '1',
    BOBBLE_MIGRATE_LIBRARY: '1',
    UV_CACHE_DIR: REAL_UV_CACHE,
    UV_PYTHON_INSTALL_DIR: path.join(homedir(), '.local', 'share', 'uv', 'python'),
  },
  realCache: true,
  args: ['--', '--piE2E=1'],
  timeout: 60_000,
});

/** Wait for the studio's job to end: a new card (or player), or an error. */
async function waitForResult(kind, t0, cardsBefore = 0) {
  let lastNote = '';
  while (Date.now() - t0 < CAP_MS) {
    const state = await page
      .evaluate(() => {
        const job = document.querySelector('[data-testid="studio-job"]');
        return {
          note: (job?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 160),
          cards: document.querySelectorAll('[data-testid="media-card"]').length,
          players: document.querySelectorAll('[data-testid="thread-audio"]').length,
          err:
            document.querySelector('.pd-studio-error, [data-testid="studio-error"]')?.textContent ??
            '',
          module: document.querySelector('[data-testid="module-card"]')?.textContent ?? '',
        };
      })
      .catch(() => null);
    if (state === null) return { ok: false, why: 'window gone' };
    if (state.module.length > 0) return { ok: false, why: `gated: ${state.module.slice(0, 160)}` };
    if (state.note !== lastNote && state.note.length > 0) {
      lastNote = state.note;
      console.log(`   [${kind} ${((Date.now() - t0) / 1000).toFixed(0)}s] ${lastNote}`);
    }
    if (state.err.length > 0) return { ok: false, why: state.err };
    if (kind === 'image' ? state.cards > cardsBefore : state.players > 0)
      return { ok: true, why: '' };
    await sleep(2000);
  }
  return { ok: false, why: `nothing after ${CAP_MS / 60000} min` };
}

try {
  await page.waitForFunction(() => typeof window.__modality_store === 'function', {
    timeout: 30_000,
  });
  // The catalog is fetched when a studio opens; ask for it here so the wait means something.
  await page.waitForFunction(() => typeof window.__gen_store === 'function', { timeout: 30_000 });
  await page.evaluate(() => window.__gen_store().getState().refreshCatalog());
  await page.waitForFunction(() => (window.__gen_store?.().getState().catalog ?? []).length > 0, {
    timeout: 30_000,
  });

  // ── pictures: FLUX.2 klein (the repo that leaked), then Qwen-Image 2.1 ─────
  // klein runs in the `image` env (lean mflux 0.18.0); Qwen-Image 2.1, the
  // default, in `image-qwen21` (lean mflux 0.24.0) from the folder it was
  // converted to on this Mac.
  await page.evaluate(() => window.__modality_store().getState().setView('image'));
  await page.waitForSelector('[data-testid="studio-prompt"]', { timeout: 20_000 });
  const railOpen = async () =>
    (await page.getAttribute('[data-testid="studio-settings"]', 'data-open')) === 'true';
  const cards = () =>
    page.evaluate(() => document.querySelectorAll('[data-testid="media-card"]').length);
  const pictures = {};
  const draw = async (label, prompt, n) => {
    if (!(await railOpen())) await page.click('[data-testid="studio-settings-toggle"]');
    await sleep(400);
    await page.click('[data-testid="image-model-rail"]');
    await sleep(300);
    const picked = await page.evaluate((want) => {
      const rows = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')];
      // Exact model, not a longer name that starts the same (Qwen-Image 2.1 Turbo).
      const row = rows.find((r) => {
        const text = (r.textContent ?? '').trim();
        return text === want || (text.startsWith(want) && !/turbo/i.test(text.slice(want.length)));
      });
      row?.click();
      return row?.textContent?.trim() ?? null;
    }, label);
    check(picked !== null, `the image picker has a ${label} row`);
    await sleep(300);
    if (await railOpen()) await page.click('[data-testid="studio-settings-toggle"]');
    await page.fill('[data-testid="studio-prompt"]', prompt);
    await shot(`${n}-image-before`);
    const before = await cards();
    const t = Date.now();
    await page.click('[data-testid="studio-run"]');
    const result = await waitForResult('image', t, before);
    await sleep(2500); // the job's shelving runs as it ends
    await shot(`${n + 1}-image-after`);
    check(result.ok, `a ${label} picture (${result.why})`);
    pictures[label] = { ...result, seconds: Math.round((Date.now() - t) / 1000) };
    console.log(
      `image ${label}: ${result.ok ? 'done' : result.why} in ${((Date.now() - t) / 1000).toFixed(0)} s`,
    );
  };
  await draw(
    'FLUX.2 klein',
    'A paper lantern on a wooden table, warm light, shallow depth of field',
    1,
  );
  await draw('Qwen-Image 2.1', 'A neon shop sign that reads BOBBLE, rainy night', 3);

  // ── a voice: the built-in voices (Qwen3-TTS CustomVoice; Kokoro removed) ──
  await page.evaluate(() => window.__modality_store().getState().setView('audio'));
  // Speech is the studio's default mode; the model is a menu, as in the Image studio.
  await page.waitForSelector('[data-testid="audio-model"]', { timeout: 20_000 });
  const mode = (await page.textContent('[data-testid="audio-mode"]')) ?? '';
  check(mode.includes('Speech'), `the Audio studio is in Speech mode (${mode.trim()})`);
  await page.click('[data-testid="audio-model"]', { force: true });
  await sleep(400);
  const voices = await page.evaluate(() => {
    const want = [...document.querySelectorAll('[role="menuitemradio"]')].find((r) =>
      (r.textContent ?? '').includes('Qwen3-TTS voices'),
    );
    want?.click();
    return want?.textContent?.trim() ?? null;
  });
  check(voices !== null, 'the speech picker has the built-in voices row');
  await sleep(300);
  await page.click('[data-testid="studio-prompt"]');
  await page.keyboard.type('Every model stays on the shelves.');
  await sleep(300);
  await shot('5-voice-before');
  const t2 = Date.now();
  await page.click('[data-testid="studio-run"]');
  const voice = await waitForResult('voice', t2);
  await sleep(2500);
  await shot('6-voice-after');
  check(voice.ok, `a built-in voice clip (${voice.why})`);
  console.log(
    `voice: ${voice.ok ? 'done' : voice.why} in ${((Date.now() - t2) / 1000).toFixed(0)} s`,
  );

  // ── what the runs left where ─────────────────────────────────────────────
  const realHf = writtenSince(REAL_HF);
  const ownHf = writtenSince(homeHf);
  console.log(`written under ~/.cache/huggingface since the start: ${realHf.length}`);
  console.log(`written under the probe HOME's .cache/huggingface: ${ownHf.length}`);
  check(realHf.length === 0, `nothing in the user's ~/.cache/huggingface (${realHf.slice(0, 5)})`);
  check(
    ownHf.length === 0,
    `nothing in the default HF cache of the app's HOME (${ownHf.slice(0, 5)})`,
  );

  for (const [repo, shelf] of [
    ['RunPod/FLUX.2-klein-4B-mflux-4bit', 'Image/Generation'],
    ['mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit', 'Audio/Speech'],
  ]) {
    const e = hubEntry(repo);
    console.log(`hub ${repo}: ${JSON.stringify(e)}`);
    const want = path.join(LIBRARY, ...shelf.split('/'), repo.toLowerCase().replace('/', '__'));
    check(
      e?.link === true && e.to === want,
      `${repo} is on ${shelf}, linked from the hub (${e?.to})`,
    );
    check(existsSync(path.join(want, 'snapshots')), `${want} holds the repo`);
    const theirs = path.join(REAL_HF, 'hub', `models--${repo.replace('/', '--')}`);
    if (leakedBefore.has(repo)) {
      check(
        existsSync(path.join(theirs, 'snapshots')),
        `the user's own copy of ${repo} is untouched`,
      );
    }
  }

  const envs = {
    image: moduleEnv('image'),
    qwen21: moduleEnv('image-qwen21'),
    audio: moduleEnv('audio'),
  };
  console.log(`module envs: ${JSON.stringify(envs, null, 2)}`);
  for (const [name, e] of Object.entries(envs)) {
    check(e.stamped, `${name}: one env, made from its lock (${e.dir})`);
    check(
      e.heavy.length === 0,
      `${name}: none of torch/opencv/matplotlib/twine/sounddevice (${e.heavy})`,
    );
  }
  const uvEnvsAfter = uvEnvLinks();
  const grown = uvEnvsAfter.filter((e) => !uvEnvsBefore.includes(e));
  const workers = grown.filter(isWorkerUvEnv);
  console.log(
    `uv environments-v2: ${uvEnvsBefore.length} before, ${uvEnvsAfter.length} after; a worker's among the new: ${workers.length}`,
  );
  check(workers.length === 0, `uv kept no environment of its own for the workers (${workers})`);
  writeFileSync(
    path.join(process.env.SHOT_DIR ?? home, 'gen-storage.json'),
    JSON.stringify({ pictures, voice, realHf, ownHf, envs, grown, workers }, null, 2),
  );
} finally {
  await finish();
}
