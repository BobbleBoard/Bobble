/**
 * A PICTURE AND A VOICE, AND NOTHING IN `~/.cache/huggingface`.
 *
 * MEASURED 2026-11-27: the image (mflux) and voice (mlx-audio) workers ran with
 * no HF_HOME, so their repo-id downloads — FLUX.2 klein 4-bit, Qwen3-TTS,
 * Kokoro, ~9 GB over two days — went into the user's default Hugging Face
 * cache, where Manage Storage cannot see them. And every `uv run --with` env
 * the app ever resolved stayed in uv's cache: 157 of them, 76 GB by `du`.
 *
 * This drives the Image studio (FLUX.2 klein) and the Audio studio (Kokoro)
 * with the real engine and the real model library, a throwaway HOME, and
 * checks after each:
 *   - nothing was written under the user's `~/.cache/huggingface`, nor under
 *     the throwaway HOME's (huggingface_hub's default, had HF_HOME been lost);
 *   - the repo the worker loaded is on its library shelf, reached through a
 *     link in the workers' hub cache (`<support>/gen3d/hf/hub`);
 *   - uv's cache holds one env per role, recorded in `bobble-envs.json`.
 *
 * The library migration is lifted for this run (BOBBLE_MIGRATE_LIBRARY=1):
 * shelving a job's download IS that migration, and the library here is the
 * real one, not a temp folder — exactly what the app does on a real launch.
 *
 *   PI_E2E_VISIBLE=1 node apps/desktop/tests/e2e/gen-storage-probe.mjs
 */
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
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
const homeUv = path.join(home, '.cache', 'uv');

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

/** uv's envs in the throwaway HOME's cache: links, env folders, and the ledger. */
function uvEnvs() {
  const links = [];
  const root = path.join(homeUv, 'environments-v2');
  for (const b of existsSync(root) ? readdirSync(root) : []) {
    if (b.startsWith('.')) continue;
    for (const e of readdirSync(path.join(root, b))) links.push(`${b}/${e}`);
  }
  const arch = path.join(homeUv, 'archive-v0');
  const dirs = (existsSync(arch) ? readdirSync(arch) : []).filter((d) =>
    existsSync(path.join(arch, d, 'pyvenv.cfg')),
  );
  const ledgerFile = path.join(homeUv, 'bobble-envs.json');
  const ledger = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : null;
  return { links, dirs, ledger };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { page, shot, check, finish } = await launchApp('gen-storage', {
  env: { HOME: home, BOBBLE_GEN: '1', BOBBLE_MIGRATE_LIBRARY: '1' },
  realCache: true,
  args: ['--', '--piE2E=1'],
  timeout: 60_000,
});

/** Wait for the studio's job to end: a new card (or player), or an error. */
async function waitForResult(kind, t0) {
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
    if (kind === 'image' ? state.cards > 0 : state.players > 0) return { ok: true, why: '' };
    await sleep(2000);
  }
  return { ok: false, why: `nothing after ${CAP_MS / 60000} min` };
}

try {
  await page.waitForFunction(() => typeof window.__modality_store === 'function', {
    timeout: 30_000,
  });
  await page.waitForFunction(() => (window.__gen_store?.().getState().catalog ?? []).length > 0, {
    timeout: 30_000,
  });

  // ── a picture: FLUX.2 klein, the repo that leaked ──────────────────────────
  await page.evaluate(() => window.__modality_store().getState().setView('image'));
  await page.waitForSelector('[data-testid="studio-prompt"]', { timeout: 20_000 });
  const railOpen = async () =>
    (await page.getAttribute('[data-testid="studio-settings"]', 'data-open')) === 'true';
  if (!(await railOpen())) await page.click('[data-testid="studio-settings-toggle"]');
  await sleep(400);
  await page.click('[data-testid="image-model-rail"]');
  await sleep(300);
  const picked = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')];
    const want = rows.find((r) => (r.textContent ?? '').includes('FLUX.2 klein'));
    want?.click();
    return want?.textContent?.trim() ?? null;
  });
  check(picked !== null, 'the image picker has a FLUX.2 klein row');
  await sleep(300);
  await page.click('[data-testid="studio-settings-toggle"]');
  await page.fill(
    '[data-testid="studio-prompt"]',
    'A paper lantern on a wooden table, warm light, shallow depth of field',
  );
  await shot('1-image-before');
  const t1 = Date.now();
  await page.click('[data-testid="studio-run"]');
  const image = await waitForResult('image', t1);
  await sleep(2500); // the job's shelving runs as it ends
  await shot('2-image-after');
  check(image.ok, `a FLUX.2 klein picture (${image.why})`);
  console.log(
    `image: ${image.ok ? 'done' : image.why} in ${((Date.now() - t1) / 1000).toFixed(0)} s`,
  );

  // ── a voice: Kokoro, the other repo that leaked, on an env of its own ─────
  await page.evaluate(() => window.__modality_store().getState().setView('audio'));
  await page.waitForSelector('[data-testid="audio-mode-speech"]', { timeout: 20_000 });
  await page.click('[data-testid="audio-mode-speech"]');
  await page.selectOption('[data-testid="audio-model"]', 'kokoro-82m').catch(() => {});
  await page.click('[data-testid="studio-prompt"]');
  await page.keyboard.type('Every model stays on the shelves.');
  await sleep(300);
  await shot('3-voice-before');
  const t2 = Date.now();
  await page.click('[data-testid="studio-run"]');
  const voice = await waitForResult('voice', t2);
  await sleep(2500);
  await shot('4-voice-after');
  check(voice.ok, `a Kokoro clip (${voice.why})`);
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
    ['prince-canuma/Kokoro-82M', 'Audio/Speech'],
  ]) {
    const e = hubEntry(repo);
    console.log(`hub ${repo}: ${JSON.stringify(e)}`);
    const want = path.join(LIBRARY, ...shelf.split('/'), repo.toLowerCase().replace('/', '__'));
    check(
      e?.link === true && e.to === want,
      `${repo} is on ${shelf}, linked from the hub (${e?.to})`,
    );
    check(existsSync(path.join(want, 'snapshots')), `${want} holds the repo`);
  }

  const envs = uvEnvs();
  console.log(`uv envs: ${JSON.stringify(envs, null, 2)}`);
  const roles = Object.keys(envs.ledger?.roles ?? {});
  check(roles.includes('python 3.12: mflux'), `the image env is recorded (${roles})`);
  check(
    roles.includes('python 3.12: misaki[en] + mlx-audio'),
    `Kokoro's env is recorded as its own role (${roles})`,
  );
  check(envs.links.length === envs.dirs.length, 'every env folder has its one link');
  writeFileSync(
    path.join(process.env.SHOT_DIR ?? home, 'gen-storage.json'),
    JSON.stringify({ image, voice, realHf, ownHf, envs }, null, 2),
  );
} finally {
  await finish();
}
