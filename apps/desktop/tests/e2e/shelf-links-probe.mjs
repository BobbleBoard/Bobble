/**
 * A VOICE AND A DICTATION AFTER THE LIBRARY MOVED THEIR REPOS.
 *
 * MEASURED 2026-11-28: huggingface_hub 1.33 keeps one copy of each file in
 * `hub/blobs/<xx>/<hash>` and links each repo to it with a relative link; the
 * library migration moved those repos onto the shelves, and every such link
 * then pointed at nothing — both Qwen3-TTS CustomVoice models, FluidVoice,
 * Parakeet, Whisper turbo, the voice isolator. Speech failed with "Mlx-audio
 * produced no wav output", dictation and isolation with it.
 *
 * This builds that situation in a SCRATCH support folder and library — APFS
 * clones of the real repos and envs, so it costs no disk and touches nothing of
 * the user's — in the shared-store layout huggingface_hub writes:
 *   - Qwen3-TTS voices (0.6B CustomVoice) ALREADY MOVED, its links dangling:
 *     the boot pass (storage/repo-links.ts) must make them real from the store;
 *   - Parakeet STILL IN THE HUB with its links into the store: the migration
 *     must hold it back, make its links real, then move it.
 * Then, headed, it makes a clip with the CustomVoice model in the Audio studio
 * and dictates THAT clip into the chat composer with Parakeet.
 *
 *   PI_E2E_HEADED=1 node scripts/with-lock.mjs heavy -- node apps/desktop/tests/e2e/shelf-links-probe.mjs
 *
 * Needs the two repos on the real shelves, the real `audio` env, uv (the
 * dictation venv is made in the scratch folder the way the app installs it).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const REAL_LIB = path.join(homedir(), 'Bobble', 'Models');
const REAL_SUPPORT = path.join(homedir(), '.cache', 'bobble');
const VOICE = {
  repo: 'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit',
  shelf: path.join('Audio', 'Speech'),
};
const DICTATION = {
  repo: 'mlx-community/parakeet-tdt-0.6b-v3',
  shelf: path.join('Audio', 'Transcription'),
};
const SPOKEN = 'Bobble keeps every model on its shelf.';
const CAP_MS = Number(process.env.MAX_MIN ?? 15) * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const entryOf = (repo) => `models--${repo.replace('/', '--')}`;
const folderOf = (repo) => repo.toLowerCase().replace('/', '__');

// ── the scratch support folder and library ─────────────────────────────────
const root = mkdtempSync(path.join(tmpdir(), 'shelf-links-'));
const support = path.join(root, 'support');
const library = path.join(root, 'library');
const hub = path.join(support, 'gen3d', 'hf', 'hub');
mkdirSync(hub, { recursive: true });
mkdirSync(library, { recursive: true });
const clone = (from, to) => {
  mkdirSync(path.dirname(to), { recursive: true });
  execFileSync('/bin/cp', ['-cR', from, to]);
};

/** A clone of the real repo, rearranged the way huggingface_hub 1.33 writes it. */
function sharedStoreRepo({ repo }) {
  const real = path.join(
    REAL_LIB,
    ...(repo === VOICE.repo ? [VOICE.shelf] : [DICTATION.shelf]),
    folderOf(repo),
  );
  if (!existsSync(real)) throw new Error(`${repo} is not on the real shelf (${real})`);
  const at = path.join(hub, entryOf(repo));
  clone(real, at);
  let moved = 0;
  for (const etag of readdirSync(path.join(at, 'blobs'))) {
    const blob = path.join(at, 'blobs', etag);
    if (!lstatSync(blob).isFile()) continue;
    const hash = createHash('sha256').update(`${repo}/${etag}`).digest('hex');
    const store = path.join(hub, 'blobs', hash.slice(0, 2), hash);
    mkdirSync(path.dirname(store), { recursive: true });
    renameSync(blob, store);
    symlinkSync(`../../blobs/${hash.slice(0, 2)}/${hash}`, blob);
    moved += 1;
  }
  return { at, moved };
}

/** Links in a repo that resolve to nothing, read where the repo is now. */
function danglingLinks(dir) {
  let n = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isSymbolicLink() && !existsSync(p)) n += 1;
    }
  };
  walk(dir);
  return n;
}

/** Links in `dir` whose text points outside it (read from the hub entry it was written at). */
function outsidePointing(dir, writtenAt) {
  let n = 0;
  const walk = (rel) => {
    for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) walk(r);
      else if (e.isSymbolicLink()) {
        const t = path.resolve(
          path.dirname(path.join(writtenAt, r)),
          readlinkSync(path.join(dir, r)),
        );
        if (t !== writtenAt && !t.startsWith(`${writtenAt}${path.sep}`)) n += 1;
      }
    }
  };
  walk('');
  return n;
}

const voice = sharedStoreRepo(VOICE);
const dict = sharedStoreRepo(DICTATION);
// The voice was moved by the migration BEFORE the fix: shelf + link back, links dangling.
const voiceShelf = path.join(library, VOICE.shelf, folderOf(VOICE.repo));
mkdirSync(path.dirname(voiceShelf), { recursive: true });
renameSync(voice.at, voiceShelf);
symlinkSync(path.relative(hub, voiceShelf), voice.at);
const dictShelf = path.join(library, DICTATION.shelf, folderOf(DICTATION.repo));
console.log(`scratch: ${root}`);
console.log(
  `voice: ${voice.moved} blobs in the store, ${danglingLinks(voiceShelf)} dangling links on its shelf`,
);
console.log(`dictation: ${dict.moved} blobs in the store, still in the hub`);

// The audio env the voice runs in, and the dictation venv the app would install.
clone(path.join(REAL_SUPPORT, 'gen', 'envs', 'audio'), path.join(support, 'gen', 'envs', 'audio'));
// The audio module's "installed" marker, so the studio offers the models rather than an Install card.
clone(path.join(REAL_SUPPORT, 'gen', 'modules'), path.join(support, 'gen', 'modules'));
const venv = path.join(support, 'gen3d', 'src', 'audio', '.venv');
const uvEnv = {
  ...process.env,
  UV_CACHE_DIR: path.join(homedir(), '.cache', 'uv'),
  UV_PYTHON_INSTALL_DIR: path.join(homedir(), '.local', 'share', 'uv', 'python'),
};
execFileSync('uv', ['venv', '--quiet', venv, '--python', '3.12'], { env: uvEnv });
execFileSync(
  'uv',
  [
    'pip',
    'install',
    '--quiet',
    '--python',
    path.join(venv, 'bin', 'python'),
    'parakeet-mlx',
    'numpy',
  ],
  {
    env: uvEnv,
    stdio: ['ignore', 'ignore', 'inherit'],
  },
);
console.log('dictation venv made in the scratch folder');

// ── the app, on the scratch folders ────────────────────────────────────────
const home = probeHome('shelf-links');
const startMs = Date.now();
const { page, shot, check, finish } = await launchApp('shelf-links', {
  env: {
    HOME: home,
    BOBBLE_GEN: '1',
    BOBBLE_MIGRATE_LIBRARY: '1',
    BOBBLE_CACHE_DIR: support,
    BOBBLE_MODELS_DIR: library,
    UV_CACHE_DIR: uvEnv.UV_CACHE_DIR,
    UV_PYTHON_INSTALL_DIR: uvEnv.UV_PYTHON_INSTALL_DIR,
  },
  // A Chromium switch must come before `--`; the microphone prompt is granted by it.
  args: ['--use-fake-ui-for-media-stream', '--', '--piE2E=1'],
  timeout: 60_000,
});

try {
  // ── the boot pass and the held-back move ────────────────────────────────
  const t0 = Date.now();
  let state = {};
  while (Date.now() - t0 < 90_000) {
    const dictLinked = existsSync(dict.at) && lstatSync(dict.at).isSymbolicLink();
    state = {
      voiceDangling: danglingLinks(voiceShelf),
      voiceOutside: outsidePointing(voiceShelf, voice.at),
      dictOnShelf: existsSync(dictShelf) && dictLinked,
      dictDangling: existsSync(dictShelf) ? danglingLinks(dictShelf) : -1,
    };
    if (
      state.voiceDangling === 0 &&
      state.voiceOutside === 0 &&
      state.dictOnShelf &&
      state.dictDangling === 0
    )
      break;
    await sleep(1000);
  }
  console.log(`after boot (${((Date.now() - t0) / 1000).toFixed(0)} s): ${JSON.stringify(state)}`);
  check(state.voiceDangling === 0, 'the voice repo moved before the fix reads again (boot pass)');
  check(state.voiceOutside === 0, 'no link in it points outside it any more');
  check(state.dictOnShelf, 'Parakeet moved onto its shelf, linked from the hub');
  check(state.dictDangling === 0, 'and every file in it reads');
  check(
    existsSync(path.join(hub, 'blobs')) && readdirSync(path.join(hub, 'blobs')).length > 0,
    'the store keeps its files (nothing removed, nothing fetched)',
  );

  // ── a clip in the Audio studio with the CustomVoice model ───────────────
  await page.waitForFunction(() => typeof window.__modality_store === 'function', {
    timeout: 30_000,
  });
  await page.evaluate(() => window.__modality_store().getState().setView('audio'));
  await page.waitForSelector('[data-testid="audio-model"]', { timeout: 20_000 });
  await page.click('[data-testid="audio-model"]', { force: true });
  await sleep(400);
  const picked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('[role="menuitemradio"]')].find((r) =>
      /Qwen3-TTS voices/.test(r.textContent ?? ''),
    );
    row?.click();
    return row?.textContent?.trim() ?? null;
  });
  check(picked !== null, `the speech picker has the CustomVoice model (${picked})`);
  await sleep(300);
  await page.click('[data-testid="studio-prompt"]');
  await page.keyboard.type(SPOKEN);
  await shot('1-voice-before');
  const tv = Date.now();
  await page.click('[data-testid="studio-run"]');
  let voiceOk = false;
  let why = '';
  while (Date.now() - tv < CAP_MS) {
    const s = await page.evaluate(() => ({
      players: document.querySelectorAll('[data-testid="thread-audio"]').length,
      err:
        document.querySelector('.pd-studio-error, [data-testid="studio-error"]')?.textContent ?? '',
    }));
    if (s.err.length > 0) {
      why = s.err;
      break;
    }
    if (s.players > 0) {
      voiceOk = true;
      break;
    }
    await sleep(2000);
  }
  await sleep(1500);
  await shot('2-voice-after');
  check(voiceOk, `a CustomVoice clip (${why})`);
  console.log(`voice: ${voiceOk ? 'done' : why} in ${((Date.now() - tv) / 1000).toFixed(0)} s`);

  // The clip it made: the newest wav written since the start.
  const wavs = [];
  const findWavs = (d, depth = 0) => {
    if (depth > 8 || !existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && !e.name.startsWith('.venv') && e.name !== 'hub')
        findWavs(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.wav') && statSync(p).mtimeMs >= startMs)
        wavs.push(p);
    }
  };
  findWavs(home);
  findWavs(support);
  wavs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  const clip = wavs[0];
  check(clip !== undefined, `the clip is on disk (${clip})`);

  // ── dictation: the clip, spoken into the chat composer ──────────────────
  if (clip !== undefined) {
    await page.evaluate(() => window.__modality_store().getState().setView('chat'));
    await page.waitForSelector('[data-testid="composer-input"]', { timeout: 20_000 });
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const buffer = await new AudioContext().decodeAudioData(bytes.buffer);
      window.__probe = { seconds: buffer.duration };
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(dest);
        window.__probe.play = () => src.start();
        return dest.stream;
      };
    }, readFileSync(clip).toString('base64'));
    await page.click('[data-testid="composer-mic"]');
    await page.waitForSelector('[data-testid="dictation-bar"]', { timeout: 30_000 });
    await page.waitForSelector('[data-testid="dictation-bar"][data-phase="recording"]', {
      timeout: 180_000,
    });
    console.log('dictation: the recogniser is warm, playing the clip');
    const seconds = await page.evaluate(() => {
      window.__probe.play();
      return window.__probe.seconds;
    });
    await sleep(Math.ceil(seconds * 1000) + 2500);
    await shot('3-dictating');
    await page.click('[data-testid="dictation-stop"]');
    await page.waitForSelector('[data-testid="dictation-bar"]', {
      state: 'detached',
      timeout: 120_000,
    });
    const text = ((await page.textContent('[data-testid="composer-input"]')) ?? '').trim();
    await shot('4-dictated');
    console.log(`dictation: ${JSON.stringify(text)}`);
    check(text.length > 0, 'dictation put words in the composer');
    check(/model|shelf|bobble/i.test(text), 'and they are the words the voice spoke');
  }
} finally {
  await finish();
  if (process.env.KEEP !== '1') rmSync(root, { recursive: true, force: true });
}
