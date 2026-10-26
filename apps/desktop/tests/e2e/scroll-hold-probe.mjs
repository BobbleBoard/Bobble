/**
 * SCROLLING DOWN RIGHT AFTER A CLICK — the user, 2026-10-25: "scrolling down
 * gets pushed back up with some jitter as well at times, it's not smooth and
 * clean."
 *
 * A click on a chain's header holds that header still for a moment while the
 * block opens (ChatThread › holdAnchor), writing scrollTop every frame. A wheel
 * in that moment was fought: the hold pulled the header back. This opens a long
 * chat of tool chains, clicks one header, wheels down at once, and records
 * every frame — a frame where the view moves UP against a downward wheel is a
 * pushback. Hidden window, no model.
 *
 *   TAG=before|after node tests/e2e/scroll-hold-probe.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome, REPO_ROOT } from './harness.mjs';

const TAG = process.env.TAG ?? 'after';
const OUT = path.join(
  process.env.OUT ?? path.join(REPO_ROOT, 'deliverables', 'scroll-2026-10-25'),
  TAG,
);
mkdirSync(OUT, { recursive: true });
const home = probeHome('scroll-hold-probe');
const dir = path.join(home, '.pi', 'agent', 'sessions', 'proj');
mkdirSync(dir, { recursive: true });
const L = (o) => JSON.stringify(o);
const lines = [L({ type: 'session', version: 3, id: 's', timestamp: 't', cwd: '/tmp' })];
let parent = null;
let n = 0;
const id = () => `m${++n}`;
for (let turn = 1; turn <= 5; turn++) {
  const u = id();
  lines.push(
    L({
      type: 'message',
      id: u,
      parentId: parent,
      timestamp: 't',
      message: {
        role: 'user',
        content: `Turn ${turn}: check the files and explain.`,
        timestamp: turn * 100,
      },
    }),
  );
  let prev = u;
  for (let step = 1; step <= 3; step++) {
    const a = id();
    const callId = `call-${turn}-${step}`;
    lines.push(
      L({
        type: 'message',
        id: a,
        parentId: prev,
        timestamp: 't',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'thinking',
              thinking: `Step ${step}: I should look at the next file before saying anything about it.`,
            },
            {
              type: 'toolCall',
              id: callId,
              name: 'bash',
              arguments: { command: `cat notes-${turn}-${step}.txt` },
            },
          ],
          timestamp: turn * 100 + step,
          stopReason: 'toolUse',
        },
      }),
    );
    const r = id();
    lines.push(
      L({
        type: 'message',
        id: r,
        parentId: a,
        timestamp: 't',
        message: {
          role: 'toolResult',
          toolCallId: callId,
          toolName: 'bash',
          content: [
            {
              type: 'text',
              text: Array.from(
                { length: 12 },
                (_, k) => `line ${k + 1} of notes ${turn}.${step}`,
              ).join('\n'),
            },
          ],
          isError: false,
          timestamp: turn * 100 + step,
        },
      }),
    );
    prev = r;
  }
  const fin = id();
  lines.push(
    L({
      type: 'message',
      id: fin,
      parentId: prev,
      timestamp: 't',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: Array.from(
              { length: 6 },
              (_, k) =>
                `Turn ${turn}, paragraph ${k + 1}: the notes agree about the beds and the paths, and differ only on the shed.`,
            ).join('\n\n'),
          },
        ],
        timestamp: turn * 100 + 9,
        stopReason: 'stop',
      },
    }),
  );
  parent = fin;
}
writeFileSync(path.join(dir, 'chains.jsonl'), `${lines.join('\n')}\n`);

const { page, check, finish } = await launchApp('scroll-hold-probe', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await page.click('text=Turn 1: check the files');
  await page.waitForSelector('[data-testid="chat-scroll"] .pd-chain', { timeout: 15_000 });
  await sleep(1200);
  // Somewhere in the middle, a chain header on screen.
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    s.scrollTop = Math.round((s.scrollHeight - s.clientHeight) * 0.45);
  });
  await sleep(600);
  const target = await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    const sr = s.getBoundingClientRect();
    const heads = [...s.querySelectorAll('.pd-chain-summary')];
    const h = heads.find((e) => {
      const r = e.getBoundingClientRect();
      return r.top > sr.top + 120 && r.bottom < sr.bottom - 200;
    });
    if (h === undefined) return null;
    const r = h.getBoundingClientRect();
    return { x: r.left + 40, y: r.top + r.height / 2 };
  });
  check(target !== null, 'a chain header on screen to click');
  if (target !== null) {
    await page.evaluate(() => {
      const s = document.querySelector('[data-testid="chat-scroll"]');
      window.__frames = [];
      window.__lastWheel = null;
      s.addEventListener(
        'wheel',
        (e) => {
          window.__lastWheel = { t: performance.now(), dir: Math.sign(e.deltaY) };
        },
        { passive: true },
      );
      const tick = () => {
        window.__frames.push({ t: performance.now(), top: s.scrollTop, wheel: window.__lastWheel });
        if (window.__frames.length < 240) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.mouse.click(target.x, target.y);
    // At once, the way a hand on a trackpad goes on scrolling.
    for (let i = 0; i < 16; i++) {
      await page.mouse.wheel(0, 50);
      await sleep(30);
    }
    await sleep(2500);
    const frames = await page.evaluate(() => window.__frames);
    const push = [];
    for (let i = 1; i < frames.length; i++) {
      const d = frames[i].top - frames[i - 1].top;
      const w = frames[i].wheel;
      if (d < -1 && w !== null && w.dir > 0)
        push.push({ ms: Math.round(frames[i].t - frames[0].t), by: Math.round(-d) });
    }
    const travelled = Math.round(frames.at(-1).top - frames[0].top);
    console.log(`pushbacks ${JSON.stringify(push)} · travelled ${travelled}px down`);
    writeFileSync(
      path.join(OUT, 'frames.json'),
      JSON.stringify({ frames, push, travelled }, null, 1),
    );
    check(push.length === 0, `no frame moved up against the wheel: ${push.length}`);
    check(travelled > 400, `the wheel took the view down: ${travelled}px`);
  }

  /* And what the hold is FOR still holds: a click with the hand still opens a
     block without moving the header out from under the pointer (2026-10-17). */
  // A folded chain's header 150 px down the view.
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    const h = [...s.querySelectorAll('.pd-chain-summary')].find(
      (e) => e.getAttribute('aria-expanded') !== 'true',
    );
    if (h !== undefined) {
      s.scrollTop += h.getBoundingClientRect().top - s.getBoundingClientRect().top - 150;
    }
  });
  await sleep(600);
  const still = await page.evaluate(async () => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    const sr = s.getBoundingClientRect();
    const h = [...s.querySelectorAll('.pd-chain-summary')].find((e) => {
      const r = e.getBoundingClientRect();
      return (
        r.top > sr.top + 40 &&
        r.bottom < sr.bottom - 80 &&
        e.getAttribute('aria-expanded') !== 'true'
      );
    });
    if (h === undefined) {
      return {
        none: [...s.querySelectorAll('.pd-chain-summary')].map((e) => [
          Math.round(e.getBoundingClientRect().top - sr.top),
          e.getAttribute('aria-expanded'),
        ]),
        client: Math.round(sr.height),
      };
    }
    const before = h.getBoundingClientRect().top;
    h.click();
    let worst = 0;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = () => {
        worst = Math.max(worst, Math.abs(h.getBoundingClientRect().top - before));
        if (performance.now() - t0 < 900) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    return { worst: Math.round(worst * 10) / 10, opened: h.getAttribute('aria-expanded') };
  });
  console.log(`a still click: ${JSON.stringify(still)}`);
  check(
    still !== null && still.worst <= 1,
    `the clicked header stays under the pointer: ${JSON.stringify(still)}`,
  );
} finally {
  await finish();
}
