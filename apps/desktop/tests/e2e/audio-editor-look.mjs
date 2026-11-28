/**
 * LOOK at the Audio workspace's Editor layout (direction A,
 * deliverables/ui-design/audio-editor/proto-a), in every state, in light and
 * dark, at 1440 and 1100 wide — and drive its wiring end to end with only the
 * model stubbed.
 *
 *   States: the empty room · a tool's hover reason · a reading being made ·
 *   music being made · speech takes · a sentence pinned to be read again ·
 *   music takes · Trim with fades · Voice settings · Music settings · History
 *   and Clips after a join · an effect's takes · the + menu.
 *
 *   Wiring (main's `gen:generate` answers with fixture sounds): a reading is
 *   generated and decoded from the real file; a pinned sentence is read again
 *   in one run and spliced in (the take's new length is exact); words are
 *   added at the end; Trim, a pause, Split and removing a clip each write a
 *   real WAV of the right length; music asks with its tags and tempo; speech
 *   is never sent to the enhancer.
 *
 * No model runs and nothing is downloaded (`PI_E2E_NO_SERVER=1`). The sounds
 * are synthesised here: a reading-shaped signal (syllables, words, sentences),
 * a music bed on a beat, a door slam.
 *
 *   node apps/desktop/tests/e2e/audio-editor-look.mjs
 *   SHOT_DIR=… to write somewhere else (default deliverables/workspace-editor-audio).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const SHOT_DIR =
  process.env.SHOT_DIR ?? path.join(REPO_ROOT, 'deliverables', 'workspace-editor-audio');
mkdirSync(SHOT_DIR, { recursive: true });

// ── fixture sounds ──────────────────────────────────────────────────────────

/** A seeded random, so every run draws the same takes. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function wav(channels, rate) {
  const frames = channels[0].length;
  const n = channels.length;
  const buf = Buffer.alloc(44 + frames * n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + frames * n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(n, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * n * 2, 28);
  buf.writeUInt16LE(n * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(frames * n * 2, 40);
  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < n; c++) {
      const x = Math.max(-1, Math.min(1, channels[c][i]));
      buf.writeInt16LE(Math.round(x * 32767), at);
      at += 2;
    }
  }
  return buf;
}

/**
 * Speech-shaped: sentences of words of syllables — voiced bursts with a pitch,
 * a raised-cosine envelope and uneven loudness — with short gaps between words
 * and longer ones between sentences.
 */
function speech(sentences, seed, rate = 24000) {
  const r = rng(seed);
  const parts = [];
  const pushSilence = (s) => parts.push(new Float32Array(Math.round(s * rate)));
  pushSilence(0.22);
  sentences.forEach((words, si) => {
    for (let w = 0; w < words; w++) {
      const syll = 1 + Math.floor(r() * 3);
      for (let k = 0; k < syll; k++) {
        const dur = 0.11 + r() * 0.14;
        const n = Math.round(dur * rate);
        const f0 = 110 + r() * 90;
        const amp = 0.25 + r() * 0.65;
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          const env = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
          const v =
            Math.sin(2 * Math.PI * f0 * t) * 0.6 +
            Math.sin(2 * Math.PI * f0 * 2 * t) * 0.25 +
            Math.sin(2 * Math.PI * f0 * 3.1 * t) * 0.1 +
            (r() - 0.5) * 0.12;
          out[i] = v * env * amp;
        }
        parts.push(out);
      }
      pushSilence(0.05 + r() * 0.07);
    }
    if (si < sentences.length - 1) pushSilence(0.48 + r() * 0.12);
  });
  pushSilence(0.3);
  const len = parts.reduce((a, p) => a + p.length, 0);
  const mono = new Float32Array(len);
  let at = 0;
  for (const p of parts) {
    mono.set(p, at);
    at += p.length;
  }
  return { buf: wav([mono], rate), seconds: len / rate };
}

/** A music bed: a chord pad and a beat at `bpm`, swelling in and out. */
function music(seconds, bpm, seed, rate = 44100) {
  const r = rng(seed);
  const n = Math.round(seconds * rate);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const beat = 60 / bpm;
  const accents = Array.from({ length: Math.ceil(seconds / beat) + 1 }, () => 0.5 + r() * 0.5);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const swell = Math.min(1, t / 2.2) * Math.min(1, (seconds - t) / 2.6);
    const b = Math.floor(t / beat);
    const tb = t - b * beat;
    const kick = Math.exp(-tb * 9) * Math.sin(2 * Math.PI * (55 + 50 * Math.exp(-tb * 30)) * tb);
    const pad =
      0.18 * Math.sin(2 * Math.PI * 220 * t) +
      0.14 * Math.sin(2 * Math.PI * 277.2 * t) +
      0.12 * Math.sin(2 * Math.PI * 329.6 * t);
    const hat = (r() - 0.5) * 0.12 * Math.exp(-((t + beat / 2) % beat) * 40);
    const v =
      (kick * 0.75 * (accents[b] ?? 0.7) + pad * (0.6 + 0.4 * Math.sin(t * 0.9)) + hat) * swell;
    L[i] = v * 0.9;
    R[i] = v * 0.85 + hat * 0.2;
  }
  return { buf: wav([L, R], rate), seconds };
}

/** A door slam: a creak, an impact, a long stone-hall tail. */
function slam(seconds, seed, at = 0.8, rate = 44100) {
  const r = rng(seed);
  const n = Math.round(seconds * rate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    if (t > 0.08 && t < at)
      v += (r() - 0.5) * 0.25 * Math.sin((Math.PI * (t - 0.08)) / (at - 0.08));
    if (t >= at) {
      const d = t - at;
      v += (Math.sin(2 * Math.PI * 70 * d) * 0.8 + (r() - 0.5) * 0.9) * Math.exp(-d * 3.2);
    }
    out[i] = v;
  }
  return { buf: wav([out], rate), seconds };
}

const TEXT = [
  'Welcome back to Small Rooms.',
  'Today, why the simplest tools are the hardest to make.',
  'Let’s start with a sound.',
];
const WORDS = TEXT.join(' ');
const TAGS = 'Lo-fi, Piano, Vinyl crackle, Slow, Hazy, 84 BPM';
const DOOR = 'A heavy wooden door slamming shut in a stone hallway';

const { app, page, check, finish, home } = await launchApp('audio-editor', {
  waitFor: '[data-testid="composer-input"]',
  env: { PI_E2E_NO_SERVER: '1' },
});

const media = path.join(home, 'Bobble', 'generated', 'audio');
mkdirSync(media, { recursive: true });
const put = (name, sound) => {
  const file = path.join(media, name);
  writeFileSync(file, sound.buf);
  return { file, seconds: sound.seconds };
};
const takesSpeech = [11, 23, 37].map((seed, i) =>
  put(`podcast-intro-${i + 1}.wav`, speech([5, 9, 5], seed)),
);
const takesMusic = [5, 9].map((seed, i) => put(`lofi-bed-${i + 1}.wav`, music(20, 84, seed)));
const takesSfx = [3, 4].map((seed, i) =>
  put(`door-slam-${i + 1}.wav`, slam(5, seed, 0.75 + i * 0.1)),
);
const sting = put('lofi-sting.wav', music(4, 84, 41));
const myVoiceClip = put('my-voice-clip.wav', speech([4, 3], 99));
// For the wiring: what the stubbed engine hands back.
const stubFull = Array.from({ length: 4 }, (_, i) =>
  put(`stub-reading-${i}.wav`, speech([5, 9, 5], 50 + i)),
);
const stubLine = Array.from({ length: 4 }, (_, i) =>
  put(`stub-sentence-${i}.wav`, speech([7], 70 + i)),
);
const stubMusic = Array.from({ length: 4 }, (_, i) =>
  put(`stub-music-${i}.wav`, music(10, 96, 80 + i)),
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let W = 1440;
const shot = (label) =>
  page.screenshot({ path: path.join(SHOT_DIR, `${label}.png`), scale: 'css' });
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
  // Past the theme's own block-by-block change.
  await sleep(1600);
};
const size = async (w, h) => {
  W = w;
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(w, h);
    },
    [w, h],
  );
  await sleep(500);
};
const visible = (sel) => page.locator(sel).first().isVisible();
const press = (key) => page.keyboard.press(key);
/* Off every control, so no hover sits in a picture by accident. */
const rest = () => page.mouse.move(W * 0.6, 62);
const quietModules = () =>
  page.evaluate(() => window.__gen_modules_store().setState({ modules: [], loaded: true }));
const clearAll = () =>
  page.evaluate(() => {
    window.__studio_runs().getState().clear('audio');
    window.__audio_editor().setState({
      own: [],
      meta: {},
      chosen: null,
      startedFresh: null,
      panelOpen: false,
      running: null,
    });
    window.__studio_jobs().setState((s) => ({
      slots: { ...s.slots, audio: { job: null, busy: false, error: null } },
    }));
  });
const seedRun = (run, meta) =>
  page.evaluate(
    ({ run, meta }) => {
      for (const it of run.items) window.__audio_editor().getState().setMeta(it.path, meta);
      window.__studio_runs().getState().add('audio', run);
    },
    { run, meta },
  );
const runOf = (prompt, files, model, seed, at = Date.now()) => ({
  prompt,
  at,
  model,
  ...(seed !== undefined ? { seed } : {}),
  items: files.map((f) => ({ path: f.file, kind: 'audio', name: path.basename(f.file) })),
});
const waitTake = () =>
  page.waitForFunction(
    () => {
      const c = document.querySelector('[data-testid="audio-wave-canvas"]');
      return c !== null && c.width > 10;
    },
    null,
    { timeout: 10000 },
  );
/* Seek by clicking the wave, in Select. */
const seekTo = async (fraction) => {
  const box = await page.locator('[data-testid="audio-wave"]').boundingBox();
  if (box) await page.mouse.click(box.x + box.width * fraction, box.y + box.height * 0.5);
};
const tool = async (id) => {
  await page.click(`[data-testid="editor-tool-${id}"]`);
  await rest();
};
const pickKind = async (label) => {
  await page.click('[data-testid="editor-model-chip"]');
  await page.getByRole('menuitemradio', { name: new RegExp(`^${label}`) }).click();
  await sleep(200);
};
const job = (fields) =>
  page.evaluate((fields) => {
    window.__studio_jobs().setState((s) => ({
      slots: {
        ...s.slots,
        audio: {
          busy: true,
          error: null,
          job: { cancellable: true, ...fields, startedAt: Date.now() - (fields.ago ?? 6000) },
        },
      },
    }));
  }, fields);

try {
  await page.waitForFunction(
    () =>
      typeof window.__studio_runs === 'function' &&
      typeof window.__workspace_layout === 'function' &&
      typeof window.__modality_store === 'function',
    { timeout: 20000 },
  );
  /* The editor's stores load with the editor: open it once first. */
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('audio', 'editor'));
  await page.evaluate(() => window.__modality_store().getState().setView('audio'));
  await page.waitForSelector('[data-testid="audio-editor"]', { timeout: 15000 });
  await page.waitForFunction(
    () =>
      typeof window.__audio_editor === 'function' && typeof window.__audio_voices === 'function',
    null,
    { timeout: 10000 },
  );
  await page.evaluate(
    (clip) =>
      window
        .__audio_voices()
        .getState()
        .add({ id: 'clone:demo', name: 'My voice', clip, seconds: 6 }),
    myVoiceClip.file,
  );

  for (const [w, h] of [
    [1440, 920],
    [1100, 800],
  ]) {
    await size(w, h);
    for (const mode of ['light', 'dark']) {
      const tag = `${mode}-${w}`;
      await setTheme(mode);
      await page.evaluate(() =>
        window.__workspace_layout().getState().setLayout('audio', 'editor'),
      );
      await page.evaluate(() => window.__modality_store().getState().setView('audio'));
      await page.waitForSelector('[data-testid="audio-editor"]', { timeout: 10000 });
      await clearAll();
      await quietModules();
      await rest();
      await sleep(500);
      if (w === 1440 && mode === 'light') {
        check(
          await visible('[data-testid="workspace-layout"]'),
          'the Audio workspace has the Simple | Editor switch',
        );
      }

      /* ── empty ── */
      await pickKind('Speech');
      await page.fill('[data-testid="editor-prompt"]', '');
      await rest();
      await sleep(400);
      check(
        await visible('[data-testid="editor-start"]'),
        `[${tag}] the editor opens on "Start a sound"`,
      );
      await shot(`empty-${tag}`);

      /* ── a tool that cannot act yet says why ── */
      await page.hover('[data-testid="editor-tool-trim"]');
      await sleep(700);
      await shot(`rail-why-${tag}`);
      const why = await page.evaluate(
        () => document.querySelector('[data-testid="editor-tool-trim"] .ed-tip')?.textContent ?? '',
      );
      check(/Make a sound first/.test(why), `[${tag}] Trim says why it is off: ${why}`);
      await rest();

      /* ── generating: a reading, three takes ── */
      await page.fill('[data-testid="editor-prompt"]', WORDS);
      await job({ prompt: WORDS });
      await page.evaluate(() =>
        window.__audio_editor().setState({ running: { kind: 'card', sentences: 3, takes: 3 } }),
      );
      await page.waitForSelector('[data-testid="audio-pending"]', { timeout: 5000 });
      await rest();
      /* The loader's cascade: the mark has split into the grid by now. */
      await sleep(7600);
      await shot(`generating-${tag}`);
      /* The editors' rule: the loader fills the card, its board capped at 340 px
         (BobbleLoader `maxBoard`, which it reports on its host as data-board). */
      const loader = await page.evaluate(() => {
        const host = document.querySelector(
          '[data-testid="audio-pending"] [data-testid="bobble-loader"]',
        );
        const c = host?.getBoundingClientRect();
        const card = document
          .querySelector('[data-testid="audio-pending"]')
          ?.getBoundingClientRect();
        return host && c && card
          ? {
              board: Number(host.getAttribute('data-board')),
              fills: Math.abs(c.width - card.width) < 2 && Math.abs(c.height - card.height) < 2,
            }
          : null;
      });
      check(
        loader !== null && loader.board > 0 && loader.board <= 340 && loader.fills,
        `[${tag}] the loader fills its card with its board capped at 340 px: ${JSON.stringify(loader)}`,
      );
      const stop = await visible('[data-testid="editor-stop-send"]');
      check(stop, `[${tag}] while a take is made, the round send is Stop`);
      await clearAll();

      /* ── generating: music, with steps ── */
      await pickKind('Music');
      await page.fill(
        '[data-testid="editor-prompt"]',
        'warm lo-fi piano over vinyl crackle, slow and hazy',
      );
      await job({ prompt: TAGS, step: 14, total: 30, ago: 28000 });
      await page.evaluate(() =>
        window.__audio_editor().setState({ running: { kind: 'card', sentences: 0, takes: 2 } }),
      );
      await page.waitForSelector('[data-testid="audio-pending"]', { timeout: 5000 });
      await rest();
      /* The audio loader's own closing act, the spectrum. */
      await sleep(11200);
      await shot(`generating-music-${tag}`);
      const line = await page.evaluate(
        () => document.querySelector('[data-testid="audio-waiting"]')?.textContent ?? '',
      );
      check(
        /Step 14 of 30/.test(line) && /47%/.test(line),
        `[${tag}] the music card counts steps: ${line}`,
      );
      await clearAll();
      await page.fill('[data-testid="editor-prompt"]', '');

      /* ── speech takes ── */
      await pickKind('Speech');
      await seedRun(runOf(WORDS, takesSpeech, 'qwen3-tts-1.7b'), {
        kind: 'speech',
        text: WORDS,
        voice: 'My voice',
        pace: 1,
      });
      await waitTake();
      await sleep(400);
      await seekTo(3.4 / takesSpeech[0].seconds);
      await rest();
      await sleep(500);
      await shot(`takes-speech-${tag}`);
      const facts = await page.evaluate(() => ({
        lines: [...document.querySelectorAll('[data-testid="audio-line"]')].map(
          (l) => l.textContent,
        ),
        takes: document.querySelectorAll('[data-testid="audio-takes-strip"] .ae-take').length,
        footer: document.querySelector('[data-testid="audio-footer"]')?.textContent,
        placeholder: document
          .querySelector('[data-testid="editor-prompt"]')
          ?.getAttribute('placeholder'),
      }));
      check(
        facts.lines.length === 3 && facts.takes === 3 && /take 1 of 3/.test(facts.footer ?? ''),
        `[${tag}] three sentences under the wave, three takes in the strip: ${JSON.stringify(facts)}`,
      );
      check(
        facts.placeholder === 'Type words to add at the end…',
        `[${tag}] after a take, words are added at the end`,
      );

      /* ── pin a sentence and re-read it ── */
      await tool('pin');
      {
        const lineBox = await page.locator('[data-testid="audio-line"]').nth(1).boundingBox();
        const wave = await page.locator('[data-testid="audio-wave"]').boundingBox();
        if (lineBox && wave)
          await page.mouse.click(lineBox.x + lineBox.width * 0.5, wave.y + wave.height * 0.5);
      }
      await page.waitForSelector('[data-testid="editor-pin-chip"]', { timeout: 5000 });
      await page.fill(
        '[data-testid="editor-prompt"]',
        'Today, why the simplest editors are the hardest to make',
      );
      await rest();
      await sleep(400);
      await shot(`respeak-${tag}`);
      const chip = await page.evaluate(
        () => document.querySelector('[data-testid="editor-pin-chip"]')?.textContent ?? '',
      );
      check(
        /Sentence 2/.test(chip) && /Re-read/.test(chip),
        `[${tag}] the pinned sentence is a chip: ${chip}`,
      );
      await press('Escape');
      await tool('select');

      /* ── Voice settings ── */
      await page.fill('[data-testid="editor-prompt"]', 'Thanks for listening. See you next week.');
      await page.click('[data-testid="editor-settings-chip"]');
      await page.waitForSelector('[data-testid="editor-settings"]', { timeout: 5000 });
      await page.click('[data-testid="audio-voice-clone-demo"]');
      await rest();
      await sleep(450);
      await shot(`settings-speech-${tag}`);
      const vs = await page.evaluate(() => ({
        title: document.querySelector('[data-testid="editor-settings"] .ed-pop-title')?.textContent,
        enhance: document.querySelector('[data-testid="audio-enhance-off"]')?.textContent,
        model: document.querySelector('[data-testid="audio-model"]')?.textContent,
        engine: document.querySelector('[data-testid="editor-engine-chip"]')?.textContent,
      }));
      check(
        vs.title === 'Voice settings' &&
          /Off/.test(vs.enhance ?? '') &&
          /Qwen3-TTS/.test(vs.model ?? ''),
        `[${tag}] Voice settings: the model follows a cloned voice, enhance is Off in words: ${JSON.stringify(vs)}`,
      );
      await press('Escape');
      await page.fill('[data-testid="editor-prompt"]', '');
      await sleep(200);

      /* ── the + menu ── */
      await page.click('[data-testid="editor-plus"]');
      await page.waitForSelector('[data-testid="audio-plus-pause"]', { timeout: 5000 });
      await rest();
      await sleep(300);
      await shot(`add-menu-${tag}`);
      await press('Escape');
      await sleep(200);

      /* ── History and Clips, after a clip is joined on ── */
      await page.setInputFiles('[data-testid="audio-file-input"]', sting.file);
      await page.waitForSelector('[data-testid="audio-clips"]', { timeout: 10000 });
      await waitTake();
      await rest();
      await sleep(700);
      await shot(`panel-${tag}`);
      const panel = await page.evaluate(() => ({
        clips: document.querySelectorAll('[data-testid="audio-clip"]').length,
        footer: document.querySelector('[data-testid="audio-footer"]')?.textContent,
      }));
      check(
        panel.clips === 2 && /Two clips/.test(panel.footer ?? ''),
        `[${tag}] the joined clip is in Clips: ${JSON.stringify(panel)}`,
      );
      await page.click('[data-testid="editor-panel-toggle"]');
      await sleep(250);

      /* ── music takes ── */
      await clearAll();
      await seedRun(runOf(TAGS, takesMusic, 'stable-audio-3-music', 41207), {
        kind: 'music',
        text: TAGS,
      });
      await waitTake();
      await sleep(400);
      await seekTo(6.1 / 20);
      await rest();
      await sleep(500);
      await shot(`takes-music-${tag}`);
      const mus = await page.evaluate(() => ({
        tags: [...document.querySelectorAll('.ae-tag')].map((t) => t.textContent),
        chip: document.querySelector('[data-testid="editor-settings-chip"]')?.textContent,
        kind: document.querySelector('[data-testid="editor-model-chip"]')?.textContent,
        footer: document.querySelector('[data-testid="audio-footer"]')?.textContent,
      }));
      check(
        mus.tags.length === 6 &&
          mus.chip === 'Music settings' &&
          /Music/.test(mus.kind ?? '') &&
          /seed 41207/.test(mus.footer ?? ''),
        `[${tag}] a music take: tags, Music settings, the kind chip, model and seed: ${JSON.stringify(mus)}`,
      );

      /* ── Music settings ── */
      await page.fill('[data-testid="editor-prompt"]', 'a little brighter, add soft brushed drums');
      await page.click('[data-testid="editor-settings-chip"]');
      await page.waitForSelector('[data-testid="editor-settings"]', { timeout: 5000 });
      await rest();
      await sleep(450);
      await shot(`settings-music-${tag}`);
      await press('Escape');
      await page.fill('[data-testid="editor-prompt"]', '');

      /* ── Trim, with fades ── */
      await tool('trim');
      await page.waitForSelector('[data-testid="audio-strip-trim"]', { timeout: 5000 });
      {
        const wave = await page.locator('[data-testid="audio-wave"]').boundingBox();
        const drag = async (edge, fraction) => {
          const h = await page.locator(`[data-testid="audio-trim-${edge}"]`).boundingBox();
          if (!h || !wave) return;
          await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
          await page.mouse.down();
          await page.mouse.move(wave.x + wave.width * fraction, h.y + h.height / 2, { steps: 6 });
          await page.mouse.up();
        };
        await drag('start', 1.2 / 20);
        await drag('end', 18.6 / 20);
      }
      await page.click('[data-testid="audio-fade-in-short"]');
      await page.click('[data-testid="audio-fade-out-long"]');
      await rest();
      await sleep(400);
      await shot(`edit-${tag}`);
      const trimTime = await page.evaluate(
        () => document.querySelector('[data-testid="audio-time"]')?.textContent ?? '',
      );
      check(
        /0:01\.[12] to 0:18\.[56]/.test(trimTime),
        `[${tag}] the handles say where the trim is: ${trimTime}`,
      );
      await press('Escape');
      await tool('select');

      /* ── an effect's takes ── */
      await clearAll();
      await seedRun(runOf(DOOR, takesSfx, 'stable-audio-3-sfx', 7), { kind: 'sfx', text: DOOR });
      await waitTake();
      await seekTo(0.9 / 5);
      await rest();
      await sleep(500);
      await shot(`takes-sfx-${tag}`);
      const sfxChip = await page.evaluate(
        () => document.querySelector('[data-testid="editor-settings-chip"]')?.textContent,
      );
      check(
        sfxChip === 'Sound settings',
        `[${tag}] an effect's settings are Sound settings: ${sfxChip}`,
      );
      await clearAll();
    }
  }

  /* ── the Simple layout is as it was ── */
  await size(1440, 920);
  await setTheme('light');
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('audio', 'simple'));
  await page.waitForSelector('[data-testid="audio-studio"]', { timeout: 10000 });
  await rest();
  // Past the theme's own block-by-block change, so the room is what is shot.
  await sleep(3000);
  await shot('simple-light-1440');
  check(await visible('[data-testid="audio-studio"]'), 'Simple is the Audio workspace as it was');
  await page.evaluate(() => window.__workspace_layout().getState().setLayout('audio', 'editor'));
  await page.waitForSelector('[data-testid="audio-editor"]', { timeout: 10000 });

  /* ── THE WIRING, with only the model stubbed ─────────────────────────── */
  await app.evaluate(
    ({ ipcMain }, files) => {
      globalThis.__genReqs = [];
      globalThis.__enhReqs = [];
      const next = { full: 0, line: 0, music: 0 };
      ipcMain.removeHandler('gen:generate');
      ipcMain.handle('gen:generate', async (_e, req) => {
        globalThis.__genReqs.push(req);
        await new Promise((r) => setTimeout(r, 500));
        const sentences = (req.prompt.match(/[.!?](\s|$)/g) ?? []).length;
        const pick =
          req.audioKind === 'music' || req.audioKind === 'sfx'
            ? files.music
            : sentences > 1
              ? files.full
              : files.line;
        const key = pick === files.music ? 'music' : pick === files.full ? 'full' : 'line';
        const outs = Array.from({ length: Math.max(1, req.n ?? 1) }, () => {
          const p = pick[next[key] % pick.length];
          next[key] += 1;
          return { path: p, seed: 1234, model: req.model ?? 'stub' };
        });
        return { jobId: `stub-${globalThis.__genReqs.length}`, outputs: outs };
      });
      ipcMain.removeHandler('gen:enhance');
      ipcMain.handle('gen:enhance', async (_e, req) => {
        globalThis.__enhReqs.push(req);
        return { prompt: req.prompt, changed: false };
      });
    },
    {
      full: stubFull.map((f) => f.file),
      line: stubLine.map((f) => f.file),
      music: stubMusic.map((f) => f.file),
    },
  );
  const lastReq = () => app.evaluate(() => globalThis.__genReqs.at(-1) ?? null);
  const duration = () =>
    page.evaluate(() => {
      const t = document.querySelector('[data-testid="audio-time"]')?.textContent ?? '';
      const m = /\/\s*(\d+):(\d+(?:\.\d+)?)/.exec(t);
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    });
  const currentPath = () =>
    page.evaluate(() => {
      const a = document.querySelector('[data-testid="audio-editor"] audio');
      return a ? decodeURIComponent(a.getAttribute('src') ?? '') : null;
    });
  const waitPath = (re) =>
    page.waitForFunction(
      (src) =>
        new RegExp(src).test(
          decodeURIComponent(
            document.querySelector('[data-testid="audio-editor"] audio')?.getAttribute('src') ?? '',
          ),
        ),
      re.source,
      { timeout: 20000 },
    );
  await clearAll();
  await pickKind('Speech');
  // A built-in voice: the model is Qwen3-TTS CustomVoice (Kokoro removed 2026-11-28).
  await page.click('[data-testid="editor-settings-chip"]');
  await page.click('[data-testid="audio-voice-aiden"]');
  await press('Escape');

  // a) generate a reading
  await page.fill('[data-testid="editor-prompt"]', WORDS);
  await press('Enter');
  await page.waitForSelector('[data-testid="audio-pending"]', { timeout: 5000 });
  await shot('wired-generating-light');
  await waitPath(/stub-reading-/);
  await waitTake();
  await sleep(800);
  let req = await lastReq();
  check(
    req?.kind === 'audio' &&
      req.audioKind === 'speech' &&
      req.prompt === WORDS &&
      req.voice === 'aiden' &&
      req.refAudio === undefined &&
      req.model === 'qwen3-tts-voices' &&
      req.n === 1,
    `a reading asks for the words exactly, a built-in voice on Qwen3-TTS CustomVoice, one take: ${JSON.stringify(req)}`,
  );
  const enh = await app.evaluate(() => globalThis.__enhReqs.length);
  check(enh === 0, `speech never goes to the enhancer (${enh} calls)`);
  await shot('wired-take-light');
  const lines = await page.evaluate(
    () => document.querySelectorAll('[data-testid="audio-line"]').length,
  );
  check(lines === 3, `the generated reading shows its three sentences (${lines})`);
  const before = await duration();

  // b) pin sentence 2 and read it again: one run for that sentence, spliced in
  await tool('pin');
  {
    const lineBox = await page.locator('[data-testid="audio-line"]').nth(1).boundingBox();
    const wave = await page.locator('[data-testid="audio-wave"]').boundingBox();
    if (lineBox && wave)
      await page.mouse.click(lineBox.x + lineBox.width * 0.5, wave.y + wave.height * 0.5);
  }
  await page.waitForSelector('[data-testid="editor-pin-chip"]', { timeout: 5000 });
  const spans = await page.evaluate(() => {
    const st = window.__audio_editor().getState();
    const src = decodeURIComponent(
      document.querySelector('[data-testid="audio-editor"] audio')?.getAttribute('src') ?? '',
    );
    const p = src.replace(/^pd-file:\/\/f/, '');
    return st.meta[p]?.lines ?? null;
  });
  await page.fill(
    '[data-testid="editor-prompt"]',
    'Today, why the simplest editors are the hardest to make.',
  );
  await press('Enter');
  await sleep(150);
  await shot('wired-reread-running-light');
  await waitPath(/audio-edits\/re-read-sentence-2/);
  await waitTake();
  await sleep(800);
  req = await lastReq();
  check(
    req?.prompt === 'Today, why the simplest editors are the hardest to make.' && req.n === 1,
    `a re-read sends only that sentence's words: ${JSON.stringify(req)}`,
  );
  const after = await duration();
  const newLines = await page.evaluate(() => {
    const st = window.__audio_editor().getState();
    const src = decodeURIComponent(
      document.querySelector('[data-testid="audio-editor"] audio')?.getAttribute('src') ?? '',
    );
    return st.meta[src.replace(/^pd-file:\/\/f/, '')]?.lines ?? null;
  });
  const line = stubLine[0].seconds;
  console.log(
    `re-read: before ${before} s, after ${after} s, old span ${JSON.stringify(spans?.[1])}, new ${JSON.stringify(newLines?.[1])}`,
  );
  check(
    spans !== null &&
      newLines !== null &&
      newLines[1]?.text === 'Today, why the simplest editors are the hardest to make.' &&
      Math.abs(newLines[0].start - spans[0].start) < 0.01 &&
      newLines[1].end - newLines[1].start < line &&
      after !== null &&
      before !== null &&
      Math.abs(
        after - (before - (spans[1].end - spans[1].start) + (newLines[1].end - newLines[1].start)),
      ) < 0.15,
    'the new reading is spliced in place: sentence 1 untouched, the take longer or shorter by exactly the difference',
  );
  await shot('wired-reread-done-light');

  // c) words added at the end
  const beforeAppend = await duration();
  await page.fill('[data-testid="editor-prompt"]', 'Thanks for listening.');
  await press('Enter');
  await waitPath(/audio-edits\/added-thanks/);
  await waitTake();
  await sleep(600);
  const afterAppend = await duration();
  const appendedLines = await page.evaluate(
    () => document.querySelectorAll('[data-testid="audio-line"]').length,
  );
  check(
    afterAppend !== null &&
      beforeAppend !== null &&
      afterAppend > beforeAppend + 1 &&
      appendedLines === 4,
    `words added at the end are read and joined on: ${beforeAppend} → ${afterAppend} s, ${appendedLines} sentences`,
  );

  // d) Trim, with a fade — a real file of the trimmed length
  const beforeTrim = await duration();
  await tool('trim');
  await page.focus('[data-testid="audio-trim-start"]');
  for (let i = 0; i < 5; i++) await press('ArrowRight');
  await page.focus('[data-testid="audio-trim-end"]');
  for (let i = 0; i < 5; i++) await press('Shift+ArrowLeft');
  await page.click('[data-testid="audio-fade-out-short"]');
  await page.click('[data-testid="audio-trim-done"]');
  await waitPath(/audio-edits\/trimmed/);
  await waitTake();
  await sleep(500);
  const afterTrim = await duration();
  check(
    beforeTrim !== null &&
      afterTrim !== null &&
      Math.abs(afterTrim - (beforeTrim - 0.5 - 5)) < 0.15,
    `Trim writes the trimmed length: ${beforeTrim} → ${afterTrim} s`,
  );

  // e) a pause at the playhead: half a second longer
  await seekTo(0.4);
  await page.click('[data-testid="editor-plus"]');
  await page.click('[data-testid="audio-plus-pause"]');
  await waitPath(/audio-edits\/added-a-pause/);
  await waitTake();
  await sleep(400);
  const afterPause = await duration();
  check(
    afterPause !== null && afterTrim !== null && Math.abs(afterPause - (afterTrim + 0.5)) < 0.06,
    `a pause adds half a second: ${afterTrim} → ${afterPause} s`,
  );

  // f) Split, then remove a clip
  await tool('split');
  {
    const wave = await page.locator('[data-testid="audio-wave"]').boundingBox();
    if (wave) await page.mouse.click(wave.x + wave.width * 0.3, wave.y + wave.height * 0.5);
  }
  await page.waitForSelector('[data-testid="audio-clips"]', { timeout: 10000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="audio-clip"]').length === 2,
    null,
    { timeout: 10000 },
  );
  await rest();
  await sleep(600);
  await shot('wired-split-light');
  const beforeRemove = await duration();
  await page.hover('[data-testid="audio-clip"] >> nth=0');
  await page.click('[aria-label^="Remove"] >> nth=0');
  await waitPath(/audio-edits\/removed/);
  await waitTake();
  await sleep(500);
  const afterRemove = await duration();
  check(
    afterRemove !== null &&
      beforeRemove !== null &&
      Math.abs(afterRemove - beforeRemove * 0.7) < 0.2,
    `removing the first clip leaves the rest: ${beforeRemove} → ${afterRemove} s`,
  );
  await page.evaluate(() => window.__audio_editor().getState().setPanelOpen(true));
  await rest();
  await sleep(500);
  await shot('wired-history-light');
  const history = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="editor-history"] .tp-history-label')].map(
      (l) => l.textContent,
    ),
  );
  console.log(`history: ${JSON.stringify(history)}`);
  check(history.length >= 6, `History lists every step: ${JSON.stringify(history)}`);
  await page.evaluate(() => window.__audio_editor().getState().setPanelOpen(false));

  // g) music asks with its tags, tempo, length and takes
  await pickKind('Music');
  await page.click('[data-testid="editor-settings-chip"]');
  await page.click('[data-testid="audio-takes-2"]');
  await press('Escape');
  await page.fill('[data-testid="editor-prompt"]', 'warm piano, vinyl crackle');
  await press('Enter');
  await waitPath(/stub-music-/);
  await waitTake();
  req = await lastReq();
  check(
    req?.audioKind === 'music' &&
      /Lo-fi/.test(req.prompt) &&
      /84 BPM/.test(req.prompt) &&
      req.seconds === 20 &&
      req.n === 2,
    `music asks with genre, words and tempo as tags, its length and two takes: ${JSON.stringify(req)}`,
  );
  await sleep(500);
  await shot('wired-music-light');
  const files = await currentPath();
  console.log(`last take: ${files}`);
  const wroteWav = await page.evaluate(() =>
    window
      .__audio_editor()
      .getState()
      .own.every((v) => v.path.endsWith('.wav') && v.path.includes('audio-edits')),
  );
  check(wroteWav, 'every edit is a real WAV under audio-edits');

  const stored = await page.evaluate(() => localStorage.getItem('pd-workspace-layout-v1'));
  check(/"audio":"editor"/.test(stored ?? ''), `the Audio layout is remembered: ${stored}`);
} finally {
  await finish();
}
