/**
 * A CORP RUN IN THE REAL APP, ON A THROWAWAY HOME — the user (2026-10-25): "for
 * corp harness, I have much higher hopes for it working with our newfound
 * success in spark 2.6 … you can try runs and utilize the machine for this
 * purpouse for hte next 12 hours."
 *
 * corp-headed-run.mjs drives the user's REAL profile (its default) and writes
 * their settings; this one never touches them. It is deep-tasks-probe's setup:
 * a probe HOME with its own ~/.bobble settings (the model pinned, effort Max,
 * the window pinned), the real model library and engines (realCache), and the
 * window on screen without taking focus (the user's rule for model runs since
 * 2026-10-24). The task is typed into the composer like a person would, a
 * corporation is forced (BOBBLE_CORP_FORCE: this tests the corp, not the solo
 * decision), and the run is watched until the corp says it is over or the cap.
 *
 *   TASK="…"  the benchmark prompt, verbatim from corp-benchmarks.md (required)
 *   MODEL     catalog id (default spark-x2.6-4b) · ENGINE (default llamacpp/none)
 *   PROJECT   folder name under the probe home's Desktop (default from the task)
 *   MINUTES   cap (default 100: the harness's own 90-min wall clock + margin)
 *   CTX       the window (default 65536) · OUT the run's folder
 *   POKE=1    each poll while the run is live, bring the window "back" (focus +
 *             visibilitychange, what a person clicking into it does) and record
 *             whether the composer then says "Getting this ready" — the user,
 *             2026-10-25: "that appears way too much when things are already
 *             running or happening"
 *
 * Writes <OUT>/main.log, shots every SHOT_S (60) s, situation.json (the org
 * chart and every node's state at the end), timeline.jsonl (one line a poll),
 * the pi sessions, and a copy of the product (no node_modules / .git).
 */
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TASK = process.env.TASK ?? '';
if (TASK.trim() === '') {
  console.error('corp-spark-run: set TASK to a corp-benchmarks.md prompt');
  process.exit(2);
}
const MODEL = process.env.MODEL ?? 'spark-x2.6-4b';
const ENGINE = process.env.ENGINE ?? 'llamacpp/none';
const MINUTES = Number(process.env.MINUTES ?? 100);
const SHOT_S = Number(process.env.SHOT_S ?? 60);
const OUT = process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'corp-2026-10-25', 'run');
mkdirSync(OUT, { recursive: true });

const home = probeHome('corp-spark-run');
const slug =
  process.env.PROJECT ??
  (TASK.toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 3)
    .slice(0, 3)
    .join('-') ||
    'corp-project');
const PROJECT = path.join(home, 'Desktop', slug);
mkdirSync(PROJECT, { recursive: true });
/* SEED=<folder>:<place under the home> — files the task names, put where it
   says they are before the app starts (the data-tool benchmark's messy CSV). */
for (const pair of (process.env.SEED ?? '').split(',').filter(Boolean)) {
  const [from, to] = pair.split(':');
  if (from !== undefined && to !== undefined) {
    cpSync(from, path.join(home, to), { recursive: true });
  }
}
mkdirSync(path.join(home, '.bobble'), { recursive: true });
writeFileSync(
  path.join(home, '.bobble', 'settings.json'),
  `${JSON.stringify(
    {
      userMode: 'power',
      modelSelection: { mode: 'model', modelId: MODEL },
      effort: 'max',
      effortMode: 'level',
      experimentalGeneration: true,
      contextOverrides: { [MODEL]: Number(process.env.CTX ?? 65_536) },
    },
    null,
    2,
  )}\n`,
);

const t0 = Date.now();
const since = () => `${Math.round((Date.now() - t0) / 1000)}s`;
const log = (...a) => {
  const line = `${new Date().toISOString().slice(11, 19)} [${since()}] ${a.join(' ')}`;
  console.log(line);
  appendFileSync(path.join(OUT, 'run.log'), `${line}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { app, page, check, finish, userDataDir } = await launchApp('corp-spark-run', {
  realCache: true,
  env: {
    HOME: home,
    PI_BIN: undefined,
    BOBBLE_GEN: '1',
    BOBBLE_CORP: '1',
    BOBBLE_CORP_FORCE: '1',
    // On screen, never taking focus (the user's rule for model runs).
    PI_E2E_HEADED: '1',
    HF_HOME: path.join(homedir(), '.cache', 'huggingface'),
    GEN3D_CACHE_DIR: path.join(homedir(), '.cache', 'bobble', 'gen3d'),
  },
  timeout: 120_000,
});
for (const s of [app.process().stderr, app.process().stdout]) {
  s?.on('data', (c) => appendFileSync(path.join(OUT, 'main.log'), c));
}

const report = { task: TASK, model: MODEL, project: PROJECT, polls: 0 };
try {
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 90_000 });
  await page.evaluate(() => window.piDesktop.invoke('pi:start', {}));
  log(`waiting for ${MODEL}…`);
  await page.waitForFunction(
    (m) =>
      window.__llm_store?.().getState().status.model?.id === m &&
      window.__llm_store().getState().status.phase === 'ready',
    MODEL,
    { timeout: 300_000 },
  );
  const [engine, spec] = ENGINE.split('/');
  const profile = await page.evaluate(() => window.__llm_store().getState().status.profile);
  if (ENGINE !== 'llamacpp/none' && (profile?.engine !== engine || profile?.spec !== spec)) {
    await page.evaluate(({ e, s }) => window.__llm_store().getState().switchProfile(e, s), {
      e: engine,
      s: spec,
    });
    await page.waitForFunction(
      ({ e, s }) => {
        const st = window.__llm_store().getState().status;
        return st.phase === 'ready' && st.profile?.engine === e && st.profile?.spec === s;
      },
      { e: engine, s: spec },
      { timeout: 300_000 },
    );
  }
  await page.waitForFunction(
    (m) => (window.__pi_store().getState().agent.model?.id ?? '').startsWith(m),
    MODEL,
    { timeout: 120_000 },
  );
  log(
    `model up: ${JSON.stringify(await page.evaluate(() => window.__llm_store().getState().status.profile))}`,
  );

  // The project, through the store a person drives, then read back.
  await page.evaluate(async (dir) => window.__pi_project?.().getState().selectPath(dir), PROJECT);
  await sleep(2500);
  const effort = await page.evaluate(() => window.__settings_store?.().getState().settings.effort);
  log(`project ${PROJECT} · effort ${effort}`);
  check(effort === 'max', `effort is ${effort}, not max — below it there is no corporation`);

  await page.click('[data-testid="composer-input"]');
  await page.keyboard.insertText(TASK);
  await page.keyboard.press('Enter');
  log(`sent: ${TASK}`);

  const deadline = Date.now() + MINUTES * 60_000;
  let started = false;
  let n = 0;
  let lastShot = 0;
  while (Date.now() < deadline) {
    await sleep(10_000);
    const st = await page
      .evaluate(() => {
        const corp = window.__corpStore?.getState();
        const nodes = corp?.situation?.chart?.nodes ?? [];
        const pi = window.__pi_store().getState();
        return {
          taskId: corp?.taskId ?? null,
          running: corp?.corpRunning === true,
          nodes: nodes.map((x) => `${x.role ?? x.title ?? x.id}:${x.state}`),
          streaming: pi.messages.some((m) => m.isStreaming === true),
          // What the corp chat's working row decides on (ChatThread `turnLive`).
          agentStreaming: pi.agent.isStreaming,
          rowInputs: {
            pinned: corp?.pinnedNode?.id ?? null,
            status: corp?.situation?.status ?? null,
            viewed: window.__child_store?.getState().viewedChildId ?? null,
            thread: document.querySelector('[data-testid="chat-thread"], .pd-thread') !== null,
            bg: pi.bgRun?.streaming ?? null,
          },
          promptInFlight: pi.promptInFlight,
          workingRow:
            document.querySelector(
              '[data-testid="corp-chat-working"], [data-testid="corp-chat-starting"]',
            )?.textContent ?? null,
          messages: pi.messages.length,
          phase: window.__llm_store().getState().status.phase,
        };
      })
      .catch((e) => ({ error: String(e) }));
    report.polls += 1;
    if (process.env.POKE === '1' && st.running) {
      // Back in the main chat, where the composer is: the run walks the user
      // into the manager's chat, and the user's screenshot was the main one.
      await page.evaluate(() => window.__child_store?.getState().setViewedChild(null));
      await sleep(300);
      const real = await page.evaluate(() => ({
        vis: document.visibilityState,
        focus: document.hasFocus(),
        tail: (window.__prefill_log ?? [])
          .slice(-3)
          .map((e) => `${e.what}@${e.at}:${e.because ?? ''}`),
      }));
      st.real = real;
      const t0 = await page.evaluate(() => {
        // The run's window is on screen but not focused, and reads as hidden;
        // a person clicking into it makes it visible first.
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
        return Date.now();
      });
      // Watched every 100 ms for 4 s: a pill that comes and goes is still a pill.
      let pillMs = 0;
      for (let i = 0; i < 40; i++) {
        await sleep(100);
        const on = await page
          .evaluate(() => document.body.innerText.includes('Getting this ready'))
          .catch(() => false);
        if (!on) continue;
        if (pillMs === 0) {
          report.pillShown = (report.pillShown ?? 0) + 1;
          await page
            .screenshot({
              path: path.join(OUT, `pill-${String(report.pillShown).padStart(2, '0')}.png`),
            })
            .catch(() => {});
        }
        pillMs += 100;
      }
      const poke = await page
        .evaluate((since0) => {
          const log = (window.__prefill_log ?? []).filter((e) => e.at >= since0 - 500);
          const begun = log.find((e) => e.what === 'prime')?.at;
          const ended = log.find((e) => e.what !== 'prime' && e.what !== 'skipped')?.at;
          return {
            prefill: log.map((e) => e.what ?? '').join(','),
            because: log.find((e) => e.because !== undefined)?.because ?? null,
            primeMs: begun !== undefined && ended !== undefined ? ended - begun : null,
          };
        }, t0)
        .catch(() => ({ prefill: '', because: null, primeMs: null }));
      Object.assign(st, { pill: pillMs > 0, pillMs, ...poke });
      report.pokes = (report.pokes ?? 0) + 1;
    }
    appendFileSync(path.join(OUT, 'timeline.jsonl'), `${JSON.stringify({ t: since(), ...st })}\n`);
    if (st.running) started = true;
    if (Date.now() - lastShot >= SHOT_S * 1000) {
      lastShot = Date.now();
      n += 1;
      await page
        .screenshot({ path: path.join(OUT, `t${String(n).padStart(3, '0')}.png`) })
        .catch(() => {});
      log(
        `poll: running=${st.running} nodes=${(st.nodes ?? []).length} [${(st.nodes ?? []).slice(0, 8).join(' ')}] streaming=${st.streaming} llm=${st.phase}`,
      );
    }
    // Over: the corp ran and has stopped, and the CEO's reply is finished.
    if (started && !st.running && !st.streaming) {
      await sleep(15_000);
      const again = await page.evaluate(
        () =>
          window.__corpStore?.getState().corpRunning === true ||
          window
            .__pi_store()
            .getState()
            .messages.some((m) => m.isStreaming === true),
      );
      if (!again) {
        log('the corp is over');
        break;
      }
    }
  }
  report.over = Date.now() < deadline;
  report.minutes = Math.round((Date.now() - t0) / 60_000);
  await page.screenshot({ path: path.join(OUT, 'final.png') }).catch(() => {});
  const final = await page.evaluate(() => {
    const corp = window.__corpStore?.getState();
    const pi = window.__pi_store().getState();
    const last = [...pi.messages].reverse().find((m) => m.kind === 'assistant');
    return {
      situation: corp?.situation ?? null,
      reply: (last?.blocks ?? [])
        .map((b) => b.text ?? '')
        .join('\n')
        .slice(0, 6000),
    };
  });
  writeFileSync(path.join(OUT, 'situation.json'), JSON.stringify(final.situation, null, 1));
  report.reply = final.reply;
  log(`CEO's reply: ${final.reply.slice(0, 600).replace(/\n/g, ' ')}`);
} catch (e) {
  check(false, `threw: ${e instanceof Error ? e.message : e}`);
} finally {
  // The product and the sessions, before the home goes.
  try {
    const keep = (src) => !/\/(node_modules|\.git|\.godot)(\/|$)/.test(src);
    if (existsSync(PROJECT))
      cpSync(PROJECT, path.join(OUT, 'product'), { recursive: true, filter: keep });
    const sessions = path.join(home, '.pi', 'agent', 'sessions');
    if (existsSync(sessions)) cpSync(sessions, path.join(OUT, 'sessions'), { recursive: true });
    // The TEAM's sessions — manager, engineers — live under the app's user data,
    // one folder per hierarchy; run 1 lost them with the profile.
    const teams = path.join(userDataDir, 'hierarchies');
    if (existsSync(teams))
      for (const t of readdirSync(teams)) {
        const s = path.join(teams, t, '.pi', 'corp', 'sessions');
        if (existsSync(s)) cpSync(s, path.join(OUT, 'team', t), { recursive: true });
      }
    report.files = existsSync(PROJECT)
      ? readdirSync(PROJECT, { recursive: true }).filter((f) => keep(`/${f}`)).length
      : 0;
  } catch (e) {
    log(`could not keep the product: ${e instanceof Error ? e.message : e}`);
  }
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  await finish();
}
