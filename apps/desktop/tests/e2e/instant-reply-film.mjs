/**
 * A TYPED MESSAGE ANSWERS AT ONCE — filmed (the user, 2026-11-29): "show me
 * rendered video of a headed run (60fps) that shows a response appearing
 * instantly without the working circle appearing at all. since prefill should
 * happen while message is being typed … any typed message should have a ttft of
 * exactly 0 or be incredibly negligible".
 *
 * The real app, a real model, HEADED (a model run), typed at a person's pace:
 *   1. a new chat's first message,
 *   2. a follow-up in the same chat,
 *   3. a new chat with a long paste, then a question typed under it.
 * For each: Enter (the page's own keydown), the first token in the renderer,
 * the request leaving pi and what the server read (PI_DIAG_PROMPTS), and every
 * frame the working circle was on screen. The page is filmed by its compositor
 * frames (CDP screencast) and laid out at a constant 60 fps with a timing bar
 * under the app (film-compose.py).
 *
 *   node scripts/with-lock.mjs heavy -- env MODEL=spark-x2.6-4b \
 *     node apps/desktop/tests/e2e/instant-reply-film.mjs
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { launchApp, REPO_ROOT } from './harness.mjs';

const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const OUT =
  process.env.OUT ??
  path.join(REPO_ROOT, 'deliverables', 'session-2026-11-25', 'd65-instant-reply');
const FRAMES = process.env.FRAMES ?? path.join(OUT, 'frames');
mkdirSync(OUT, { recursive: true });
mkdirSync(FRAMES, { recursive: true });
const DIAG = path.join(OUT, 'diag.log');
writeFileSync(DIAG, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPE_MS = Number(process.env.TYPE_MS ?? 70);

const { app, page, check, finish } = await launchApp('instant-reply', {
  realCache: true,
  env: {
    PI_BIN: undefined,
    PI_E2E_HEADED: '1',
    PI_DIAG_PROMPTS: DIAG,
    PI_ADV_DEBUG_TIMING: '1',
    // The idle unload, shortened so the fourth turn can come back from it.
    PI_IDLE_UNLOAD_MS: process.env.IDLE_UNLOAD_MS ?? '20000',
  },
  timeout: 120_000,
});

const events = { model: MODEL, turns: [], marks: [] };
let filmStop = null;
/* The app's own console beside the film: a relaunch that failed says why only
   there (SEEN: a picture held as "cannot look at pictures" with no reason). */
const APP_LOG = path.join(OUT, 'app.log');
writeFileSync(APP_LOG, '');
for (const stream of [app.process().stdout, app.process().stderr]) {
  stream?.on('data', (d) => appendFileSync(APP_LOG, d));
}

try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', undefined, {
    timeout: 60_000,
  });
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w?.setBounds({ x: 80, y: 60, width: 1240, height: 800 });
  });

  /*
   * The user's path: start the model, then point pi at it the way the app does
   * (local-model.ts repointPiAtRunningServer): the provider the running server
   * registered, and pi's own id for the model under it. A probe that named the
   * catalog id instead left pi on its default MLX entry, sending every turn to a
   * port where nothing ran (SEEN 2026-11-29: four turns, no answer).
   */
  const bound = await page.evaluate(async (modelId) => {
    await window.piDesktop.invoke('llm:start-server', { modelId });
    // A fresh pi reads the server the app just registered (as restartPi does).
    await window.piDesktop.invoke('pi:restart', {});
    const status = window.__llm_store().getState().status;
    const provider = status.provider ?? 'llamacpp';
    const models = await window.piDesktop.invoke('pi:get-models', undefined);
    const target = models.models.find((m) => m.provider === provider);
    if (target === undefined) return { provider, target: null };
    const ack = await window.piDesktop.invoke('pi:set-model', {
      provider: target.provider,
      modelId: target.id,
    });
    return { provider, target: `${target.provider}/${target.id}`, ack };
  }, MODEL);
  console.log('pi bound to', JSON.stringify(bound));
  if (bound.target === null) throw new Error(`pi lists no model under ${bound.provider}`);
  const t0 = Date.now();
  await page.waitForFunction(
    (modelId) =>
      window.__llm_store?.().getState().status.serverRunning === true &&
      window.__llm_store().getState().status.model?.id === modelId &&
      document.querySelector('[data-testid="composer-model-loading"]') === null &&
      window.__pi_store().getState().extensionStatus['harness-prefix-warm'] === 'ready',
    MODEL,
    { timeout: 300_000, polling: 250 },
  );
  console.log(`model up and warm after ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await sleep(2500);

  /* What the page sees, in its own clock: Enter, the first token, the circle. */
  await page.evaluate(() => {
    const p = { enters: [], firsts: [], ring: [], mark: [], pill: [] };
    window.__probe = p;
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter' && !e.shiftKey) p.enters.push(Date.now());
      },
      true,
    );
    const store = window.__pi_store();
    const seen = new Set();
    store.subscribe((s) => {
      const msgs = s.messages;
      let lastUser = -1;
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].kind === 'user') {
          lastUser = i;
          break;
        }
      }
      if (lastUser < 0) return;
      const id = msgs[lastUser].id;
      if (seen.has(id)) return;
      for (let i = lastUser + 1; i < msgs.length; i++) {
        const m = msgs[i];
        if (m.kind !== 'assistant') continue;
        const has = (m.blocks ?? []).some((b) =>
          b.type === 'text'
            ? b.text.length > 0
            : b.type === 'thinking'
              ? b.thinking.length > 0
              : b.type === 'toolCall',
        );
        if (has) {
          seen.add(id);
          p.firsts.push({ id, at: Date.now() });
          break;
        }
      }
    });
    const tick = () => {
      const now = Date.now();
      if (
        document.querySelector(
          '[data-testid="thread-processing"], [data-testid="thread-no-answer"]',
        ) !== null
      ) {
        p.ring.push(now);
      }
      if (document.querySelector('[data-testid="working-mark"]') !== null) p.mark.push(now);
      const pill = document.querySelector('[data-testid="composer-pill-text"]');
      if (pill !== null && (pill.textContent ?? '').trim() !== '') {
        p.pill.push({ at: now, text: (pill.textContent ?? '').trim().slice(0, 60) });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  /* The film: every compositor frame, with its own time, straight to disk. */
  const cdp = await page.context().newCDPSession(page);
  let n = 0;
  const index = path.join(FRAMES, 'frames.jsonl');
  writeFileSync(index, '');
  cdp.on('Page.screencastFrame', async (f) => {
    const name = `${String(n).padStart(6, '0')}.jpg`;
    n += 1;
    writeFileSync(path.join(FRAMES, name), Buffer.from(f.data, 'base64'));
    appendFileSync(index, `${JSON.stringify({ f: name, t: f.metadata.timestamp * 1000 })}\n`);
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 82,
    maxWidth: 1600,
    maxHeight: 1100,
    everyNthFrame: 1,
  });
  filmStop = () => cdp.send('Page.stopScreencast').catch(() => {});
  events.filmStart = Date.now();
  await sleep(1200);

  const settle = async () => {
    await page
      .waitForFunction(
        () => {
          const s = window.__pi_store().getState();
          return !s.agent.isStreaming && !s.promptInFlight;
        },
        undefined,
        { timeout: 120_000, polling: 100 },
      )
      .catch(() => console.log('  (reply still going at the cap)'));
    await sleep(1500);
  };

  /* Which server the app thinks it runs, at each send: the app also loads its
     own default at start, and a turn that went to another model is not this
     model's measurement (SEEN once: a picture held as "cannot look"). */
  const serverNow = () =>
    page.evaluate(() => {
      const st = window.__llm_store().getState().status;
      return {
        model: st.model?.id ?? null,
        provider: st.provider ?? null,
        launchMode: st.launchMode ?? null,
        visionReady: st.visionReady ?? null,
        // Parked for a generation or idleness: the send waits for it to come back.
        parked: st.parked !== undefined,
      };
    });
  const ask = async (label, text, before) => {
    const server = await serverNow();
    await page.click('[data-testid="composer-input"]');
    if (before !== undefined) await before();
    events.marks.push({ what: `typing: ${label}`, at: Date.now() });
    await page.keyboard.type(text, { delay: TYPE_MS });
    await sleep(Number(process.env.PAUSE_MS ?? 250));
    await page.keyboard.press('Enter');
    await settle();
    events.turns.push({ label, text, server, serverAfter: await serverNow() });
  };

  /* Which turns to film: SCENARIOS=new,follow,paste,picture,picfollow,idle (default: the typed
     sends and the idle turn; `picture` needs a model that can see). */
  const want = new Set((process.env.SCENARIOS ?? 'new,follow,paste,idle').split(','));
  if (want.has('new')) {
    await ask('a new chat', "What's the tallest mountain in Europe? Answer in one sentence.");
  }
  if (want.has('follow')) await ask('a follow-up', 'And how tall is it in feet?');

  if (want.has('paste')) {
    // A new chat with a long paste, then the question typed under it.
    await page.click('[data-testid="new-chat"]');
    await sleep(1800);
    const paste = Array.from(
      { length: 40 },
      (_, i) =>
        `Item ${i + 1}: the team reviewed the build for module ${(i * 7) % 13}, found ${i % 4} open issue(s), ` +
        `agreed that the ${['parser', 'renderer', 'cache', 'scheduler'][i % 4]} owns the next step, and set the ` +
        `follow-up for week ${1 + (i % 6)}.`,
    ).join('\n');
    await ask(
      'a long paste, then a question',
      'Summarize these notes in two sentences.',
      async () => {
        await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), paste);
        await page.keyboard.press('Meta+V');
        events.marks.push({ what: `pasted ${paste.length} characters`, at: Date.now() });
        await sleep(600);
      },
    );
  }

  if (want.has('picture')) {
    /* A PICTURE, THEN A QUESTION: the picture is primed the moment it is pasted
       (it leads the message), so Enter reads only the words. */
    if (want.has('new') || want.has('follow') || want.has('paste')) {
      await page.click('[data-testid="new-chat"]');
      await sleep(1800);
    }
    await ask(
      'a picture, then a question',
      'What colours are the boxes in this picture?',
      async () => {
        await app.evaluate(({ clipboard, nativeImage }) => {
          // A plain drawing: boxes of a few colours on a light ground.
          const w = 640;
          const h = 420;
          const buf = Buffer.alloc(w * h * 4);
          const colours = [
            [214, 64, 69],
            [54, 120, 210],
            [64, 170, 96],
            [240, 180, 40],
          ];
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const o = (y * w + x) * 4;
              const box = Math.floor(x / 160);
              const inBox = y > 110 && y < 310 && x % 160 > 20 && x % 160 < 140;
              const [r, g, b] = inBox ? colours[box] : [236, 239, 243];
              buf[o] = b;
              buf[o + 1] = g;
              buf[o + 2] = r;
              buf[o + 3] = 255;
            }
          }
          clipboard.writeImage(nativeImage.createFromBitmap(buf, { width: w, height: h }));
        });
        await page.keyboard.press('Meta+V');
        events.marks.push({ what: 'pasted a picture', at: Date.now() });
        await sleep(900);
      },
    );
    /* And a follow-up in that chat: the history now holds the picture, so the
       prime of the next message must carry it where the turn does. */
    if (want.has('picfollow')) {
      await ask('a follow-up on the picture', 'Which colour is the box on the far left?');
    }
  }

  /* AFTER THE MODEL WAS UNLOADED FOR IDLENESS: typing brings it back and primes
     what is typed, so Enter should still find everything read. */
  if (want.has('idle')) {
    const waitMs = Number(process.env.IDLE_UNLOAD_MS ?? 20000) + 6000;
    events.marks.push({ what: `idle ${Math.round(waitMs / 1000)} s`, at: Date.now() });
    await sleep(waitMs);
    const parked = await page.evaluate(
      () => window.__llm_store?.().getState().status.parked !== undefined,
    );
    console.log(
      `after ${Math.round(waitMs / 1000)}s idle the model is ${parked ? 'unloaded' : 'still loaded'}`,
    );
    events.marks.push({ what: parked ? 'model unloaded' : 'model still loaded', at: Date.now() });
    await page.evaluate(() => {
      window.__parkLog = [];
      const s = window.__llm_store();
      const note = (st) =>
        window.__parkLog.push({ at: Date.now(), parked: st.status.parked !== undefined });
      note(s.getState());
      s.subscribe(note);
    });
    await ask('after an idle unload', 'Give me one fun fact about octopuses.');
    const parkLog = await page.evaluate(() => window.__parkLog);
    const back = parkLog.find((x) => !x.parked && parkLog.some((y) => y.parked && y.at < x.at));
    events.idleBackAt = back?.at ?? null;
    console.log(
      `model back at ${back === undefined ? 'never (or never left)' : new Date(back.at).toISOString()}`,
    );
  }

  await sleep(1000);
  await filmStop();
  events.filmEnd = Date.now();

  const probe = await page.evaluate(() => window.__probe);
  const marks = await page.evaluate(() => window.__send_marks ?? []);
  const prefillLog = await page.evaluate(() => window.__prefill_log ?? []);
  /* The usage line is written when a reply ENDS, through the app's piped
     stdout: wait for the last turn's (SEEN: the idle turn's came 3.8 s after
     Enter and was read as "?"). */
  const lastEnter = probe.enters.at(-1) ?? 0;
  const usageAfter = (at) =>
    (existsSync(DIAG) ? readFileSync(DIAG, 'utf8') : '').split('\n').some((l) => {
      const m = /\[pi-diag-usage\] engine=llamacpp .* at=(\d+)/.exec(l);
      return m !== null && Number(m[1]) >= at;
    });
  for (let i = 0; i < 100 && !usageAfter(lastEnter); i++) await sleep(100);
  /* What the model said and did, block by block (a command typed as words reads like
     a call in the film — SEEN: "coordinate present /var/folders/…" under an answer),
     and what the chat's workspace holds of what the message brought. */
  const thread = await page.evaluate(() => window.__pi_store().getState().messages);
  writeFileSync(path.join(OUT, 'thread.json'), JSON.stringify(thread, null, 1));
  const ws = await page.evaluate(() => window.__pi_workspace?.() ?? null);
  const placedDir = ws === null ? null : path.join(ws, 'attachments');
  events.workspace = ws;
  events.attachments =
    placedDir !== null && existsSync(placedDir)
      ? readdirSync(placedDir).map((n) => {
          const p = path.join(placedDir, n);
          const link = lstatSync(p).isSymbolicLink();
          return { name: n, link, bytes: statSync(p).size };
        })
      : null;
  console.log('workspace attachments:', JSON.stringify(events.attachments));
  const diag = existsSync(DIAG) ? readFileSync(DIAG, 'utf8').split('\n') : [];
  const reqs = diag
    .map((l) => {
      const m = /\[pi-diag-prompt\] engine=(\S+) .* at=(\d+)/.exec(l);
      return m === null ? null : { engine: m[1], at: Number(m[2]) };
    })
    .filter((x) => x !== null);
  const usage = diag
    .map((l) => {
      const m =
        /\[pi-diag-usage\] engine=(\S+) prompt_tokens=(\S+) cached_tokens=(\S+)(?: prompt_ms=(\d+))? at=(\d+)/.exec(
          l,
        );
      return m === null
        ? null
        : {
            engine: m[1],
            prompt: Number(m[2]),
            cached: Number(m[3]),
            promptMs: m[4] === undefined ? null : Number(m[4]),
            at: Number(m[5]),
          };
    })
    .filter((x) => x !== null);

  console.log('');
  probe.enters.forEach((enter, i) => {
    const turn = events.turns[i] ?? { label: `turn ${i + 1}` };
    const first = probe.firsts.find((f) => f.at >= enter);
    const next = probe.enters[i + 1] ?? Number.POSITIVE_INFINITY;
    // The send's own wait (Enter → first token, and a second after) — a later run in
    // the same turn (a harness follow-on) is its own wait, counted apart.
    const ringFrames = probe.ring.filter(
      (t) => t >= enter && t <= (first === undefined ? next : first.at + 1000),
    ).length;
    const ringLater = probe.ring.filter((t) => t >= enter && t < next).length - ringFrames;
    const markFrames = probe.mark.filter((t) => t >= enter && t < (first?.at ?? next)).length;
    const pillAfterEnter = [
      ...new Set(
        probe.pill.filter((x) => x.at >= enter && x.at < (first?.at ?? next)).map((x) => x.text),
      ),
    ];
    const req = reqs.find((r) => r.engine === 'llamacpp' && r.at >= enter && r.at < next);
    const use = usage.find((u) => u.engine === 'llamacpp' && u.at >= enter && u.at < next);
    const sent = marks.filter((m) => m.at >= enter && m.at < next);
    const ttft = first === undefined ? null : first.at - enter;
    const row = {
      label: turn.label,
      enter,
      firstAt: first?.at ?? null,
      ttftMs: ttft,
      requestOutMs: req === undefined ? null : req.at - enter,
      readTokens: use === undefined ? null : use.prompt - use.cached,
      promptTokens: use?.prompt ?? null,
      serverPromptMs: use?.promptMs ?? null,
      ringFrames,
      ringLater,
      markFramesBeforeFirst: markFrames,
      pillAfterEnter,
      marks: sent.map((m) => `${m.what}+${m.at - enter}`),
    };
    events.turns[i] = { ...turn, ...row };
    console.log(
      `${turn.label.padEnd(32)} first token ${ttft === null ? 'NEVER' : `${ttft} ms`}` +
        `  · request out +${row.requestOutMs ?? '?'} ms · server read ${row.readTokens ?? '?'} of ${row.promptTokens ?? '?'} tokens in ${row.serverPromptMs ?? '?'} ms` +
        `  · circle frames ${ringFrames}${ringLater > 0 ? ` (and ${ringLater} later in the turn)` : ''}`,
    );
    console.log(`    send marks: ${row.marks.join('  ')}`);
    if (pillAfterEnter.length > 0)
      console.log(`    pill between Enter and the reply: ${pillAfterEnter.join(' | ')}`);
  });
  writeFileSync(
    path.join(OUT, 'events.json'),
    JSON.stringify({ ...events, probe, marks, prefillLog: prefillLog.slice(-40) }, null, 2),
  );

  for (const t of events.turns) {
    check(t.ttftMs !== null && t.ttftMs !== undefined, `${t.label}: a reply arrived`);
    check(
      (t.ringFrames ?? 1) === 0,
      `${t.label}: the working circle never appeared (${t.ringFrames} frames)`,
    );
  }

  /* The video: 60 fps, frames held to their own times, a timing bar under the app. */
  const mp4 = path.join(OUT, `instant-reply-${MODEL}.mp4`);
  execFileSync(
    'python3',
    [
      path.join(REPO_ROOT, 'apps/desktop/tests/e2e/film-compose.py'),
      FRAMES,
      path.join(OUT, 'events.json'),
      mp4,
    ],
    { stdio: 'inherit' },
  );
  console.log(`video → ${mp4}`);
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
  await filmStop?.();
} finally {
  await page
    .evaluate(() => window.piDesktop.invoke('llm:stop-server', undefined))
    .catch(() => undefined);
  await finish();
}
