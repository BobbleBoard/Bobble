/**
 * THE USER'S UI DROP-INS, 2026-11-08, MEASURED. Seeded chats, hidden window, no model:
 * - an expanded tool result must stay inside its row's column and push the rows below
 *   down (the user's shots: a page's text and an office error drawn over the next rows,
 *   out to the window's edge);
 * - a long body fades at its edges instead of a hard cut;
 * - a chat too short to scroll has no fade over its first message;
 * - the low-power button does not change light/dark;
 * - the sidebar in light mode, shot for the eye.
 *
 *   TAG=before|after THEME=light|dark OUT=<dir> node tests/e2e/dropins-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchApp, probeHome } from './harness.mjs';

const THEME = process.env.THEME === 'light' ? 'light' : 'dark';
const OUT = path.join(process.env.OUT ?? '/tmp/dropins-look', process.env.TAG ?? 'after');
mkdirSync(OUT, { recursive: true });
const { page, check, finish } = await launchApp('dropins-look', {
  env: { HOME: probeHome('dropins-look'), PI_E2E_NO_SERVER: '1' },
  colorScheme: THEME,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => page.screenshot({ path: path.join(OUT, `${THEME}-${name}.png`) });
const report = {};
try {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForFunction(() => typeof window.__pi_store === 'function', { timeout: 30_000 });
  await page.evaluate((t) => window.__pi_theme?.().setMode(t), THEME);

  // 1. A chat too short to scroll: nothing over the first message.
  await page.evaluate(() => {
    window.__pi_store().setState({
      messages: [
        {
          kind: 'user',
          id: 'u0',
          timestamp: 1,
          text: 'What is the tallest building in the world?',
          images: [],
        },
        {
          kind: 'assistant',
          id: 'a0',
          timestamp: 2,
          blocks: [{ type: 'text', text: 'The Burj Khalifa in Dubai, at 828 m.' }],
        },
      ],
    });
  });
  await sleep(900);
  report.shortChat = await page.evaluate(() => {
    const s = document.querySelector('[data-testid="chat-scroll"]');
    const cs = getComputedStyle(s);
    return {
      scrollable: s.scrollHeight > s.clientHeight + 1,
      fadeStart: cs.getPropertyValue('--pd-fade-start').trim(),
      fadeEnd: cs.getPropertyValue('--pd-fade-end').trim(),
      mask: cs.maskImage.slice(0, 160),
    };
  });
  await shot('short-chat');
  check(!report.shortChat.scrollable, 'the short chat does not scroll');
  check(
    ['0px', '0'].includes(report.shortChat.fadeStart),
    `no fade over the first message while it cannot scroll: --pd-fade-start ${report.shortChat.fadeStart}`,
  );

  // 2. A chain with a long page read and a long failed office call, opened.
  await page.evaluate(() => {
    const page = Array.from(
      { length: 60 },
      (_, i) =>
        `Line ${i + 1}: The 828-metre-tall Burj Khalifa in Dubai has been the tallest building since 2009, classified as megatall; Merdeka 118 (679 m) and Shanghai Tower (632 m) follow.`,
    ).join('\n');
    const err =
      '`office make` could not make the docx: HTTP Error 400: Bad Request Command exited with code 1 [What this output says: the command exited with code 1. Whatever depended on that did not happen; start from this, not from what you expected.]';
    const blocks = [];
    const messages = [
      {
        kind: 'user',
        id: 'u1',
        timestamp: 1,
        text: 'Research the three tallest buildings and make a doc.',
        images: [],
      },
    ];
    const said = [
      ['thinking', 'I should read a list of the tallest buildings first.'],
      ['web_fetch', '{"url":"https://en.wikipedia.org/wiki/List_of_tallest_buildings"}', page],
      ['thinking', 'Burj Khalifa, Merdeka 118, Shanghai Tower. Now the document.'],
      ['bash', 'office make --kind docx --brief "Tallest buildings" --out notes.docx', err, true],
      ['thinking', 'It failed; I will try once more with a fuller brief.'],
      ['read', '{"path":"notes.md"}', 'notes'],
    ];
    let t = 2;
    said.forEach(([kind, a, out, isError], i) => {
      if (kind === 'thinking') {
        blocks.push({ type: 'thinking', thinking: a });
        return;
      }
      const id = `c${i}`;
      blocks.push({
        type: 'toolCall',
        id,
        name: kind,
        arguments: kind === 'bash' ? { command: a } : JSON.parse(a),
      });
      messages.push({
        kind: 'toolResult',
        id: `tr${i}`,
        toolCallId: id,
        assistantId: 'a1',
        toolName: kind,
        text: out,
        isError: isError === true,
        timestamp: t++ + 100,
      });
    });
    blocks.push({ type: 'text', text: 'I could not make the document yet.' });
    messages.splice(1, 0, { kind: 'assistant', id: 'a1', timestamp: 2, blocks });
    window.__pi_store().setState({ messages });
  });
  await sleep(900);
  await (await page.$('.pd-chain-summary'))?.click();
  await sleep(700);
  const rows = await page.$$('.pd-chain-step');
  // Open the page read and the failed office call.
  for (const want of ['web_fetch', 'bash']) {
    const i = await page.evaluate(
      (k) =>
        [...document.querySelectorAll('.pd-chain-step')].findIndex(
          (s) =>
            s.getAttribute('data-kind') === k ||
            s.innerText.toLowerCase().includes(k === 'bash' ? 'office' : 'wikipedia'),
        ),
      want,
    );
    if (i >= 0) await (await rows[i].$('[aria-expanded]'))?.click();
    await sleep(500);
  }
  await sleep(500);
  await shot('chain-open');
  report.overlap = await page.evaluate(() => {
    const steps = [...document.querySelectorAll('.pd-chain-step')];
    const chain = document.querySelector('.pd-chain-steps')?.getBoundingClientRect();
    const out = [];
    steps.forEach((s, i) => {
      const r = s.getBoundingClientRect();
      const next = steps[i + 1]?.getBoundingClientRect();
      // Everything drawn inside the step: does any of it pass the next step's top or the chain's right?
      let bottom = r.bottom;
      let right = r.right;
      for (const el of s.querySelectorAll('*')) {
        const b = el.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) continue;
        // What is drawn: clipped by every scrolling or hidden box between it and the step.
        let vb = b.bottom;
        let vr = b.right;
        for (let a = el.parentElement; a !== null && a !== s; a = a.parentElement) {
          if (getComputedStyle(a).overflow !== 'visible') {
            const ar = a.getBoundingClientRect();
            vb = Math.min(vb, ar.bottom);
            vr = Math.min(vr, ar.right);
          }
        }
        bottom = Math.max(bottom, vb);
        right = Math.max(right, vr);
      }
      out.push({
        i,
        text: s.innerText.slice(0, 30).replace(/\n/g, ' '),
        over: next ? Math.round(bottom - next.top) : 0,
        pastRight: chain ? Math.round(right - chain.right) : 0,
      });
    });
    return out;
  });
  report.escaper = await page.evaluate(() => {
    const steps = [...document.querySelectorAll('.pd-chain-step')];
    for (let i = 0; i < steps.length - 1; i++) {
      const nextTop = steps[i + 1].getBoundingClientRect().top;
      const bad = [...steps[i].querySelectorAll('*')].find(
        (el) =>
          el.getBoundingClientRect().bottom > nextTop + 2 && el.getBoundingClientRect().height > 0,
      );
      if (!bad) continue;
      const chain = [];
      for (let e = bad; e && e !== steps[i].parentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        chain.push(
          `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 50)} pos=${cs.position} disp=${cs.display} ov=${cs.overflow} maxH=${cs.maxHeight} h=${Math.round(r.height)} w=${Math.round(r.width)}`,
        );
      }
      return chain;
    }
    return null;
  });
  console.log('ESCAPER', JSON.stringify(report.escaper, null, 1));
  console.log(JSON.stringify(report.overlap));
  check(
    report.overlap.every((o) => o.over <= 0),
    `no step draws over the next: ${JSON.stringify(report.overlap.filter((o) => o.over > 0))}`,
  );
  check(
    report.overlap.every((o) => o.pastRight <= 1),
    `no step runs past the chain: ${JSON.stringify(report.overlap.filter((o) => o.pastRight > 1))}`,
  );
  report.bodies = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.pd-chain-step-content, .pd-chain-step-inline--scroll, .pd-chain-output-body',
      ),
    ].map((b) => {
      const cs = getComputedStyle(b);
      return {
        cls: b.className.slice(0, 40),
        scrolls: b.scrollHeight > b.clientHeight + 1,
        mask: cs.maskImage !== 'none',
      };
    }),
  );
  console.log(JSON.stringify(report.bodies));
  check(
    report.bodies.filter((b) => b.scrolls).every((b) => b.mask),
    'a body that scrolls fades at its edges',
  );

  // 2b. Two subagents: viewing the second shows only the second.
  report.children = await page.evaluate(async () => {
    const st = window.__child_store;
    if (st === undefined) return { skipped: 'no __child_store' };
    const mk = (who, word) => [
      { kind: 'user', id: `${who}:goal`, text: `Find facts about ${word}.`, timestamp: 1 },
      {
        kind: 'assistant',
        id: 'a1',
        timestamp: 2,
        blocks: [
          { type: 'thinking', thinking: `Looking into ${word}.` },
          { type: 'text', text: `${word.toUpperCase()} ANSWER: ${word} is notable.` },
        ],
      },
    ];
    st.getState().ensureChild('child-a', 'parent', 'Researcher A');
    st.getState().ensureChild('child-b', 'parent', 'Researcher B');
    st.getState().replaceMessages('child-a', mk('child-a', 'granite'));
    st.getState().replaceMessages('child-b', mk('child-b', 'basalt'));
    st.getState().setViewedChild('child-a');
    await new Promise((r) => setTimeout(r, 600));
    const a = document.querySelector('[data-testid="child-chat-view"]')?.innerText ?? '';
    st.getState().setViewedChild('child-b');
    await new Promise((r) => setTimeout(r, 600));
    const b = document.querySelector('[data-testid="child-chat-view"]')?.innerText ?? '';
    st.getState().setViewedChild(null);
    return {
      aHasA: a.includes('GRANITE ANSWER'),
      bHasB: b.includes('BASALT ANSWER'),
      bHasA: b.includes('GRANITE') || b.includes('granite'),
    };
  });
  console.log('CHILDREN', JSON.stringify(report.children));
  if (report.children.skipped === undefined) {
    check(
      report.children.bHasB && !report.children.bHasA,
      `the second subagent shows only its own chat: ${JSON.stringify(report.children)}`,
    );
  }

  // 3. The low-power button leaves light/dark alone.
  const before = await page.evaluate(() => ({
    attr: document.documentElement.getAttribute('data-theme'),
    mode: window.__pi_theme?.().mode,
  }));
  const lp = await page.$(
    '[data-testid="low-power-toggle"], [aria-label*="ow power" i], [title*="ow power" i]',
  );
  report.lowPower = { found: lp !== null, before };
  if (lp !== null) {
    await lp.click();
    await sleep(600);
    report.lowPower.after = await page.evaluate(() => ({
      attr: document.documentElement.getAttribute('data-theme'),
      mode: window.__pi_theme?.().mode,
    }));
    check(
      report.lowPower.after.attr === before.attr,
      `low power leaves the theme: ${before.attr} → ${report.lowPower.after.attr}`,
    );
    await lp.click();
    await sleep(300);
  }

  // 4. The sidebar, for the eye, and its ground's brightness.
  const side = await page.$('[data-testid="session-sidebar"], .pd-sidebar');
  await side?.screenshot({ path: path.join(OUT, `${THEME}-sidebar.png`) }).catch(() => undefined);
  report.sidebar = await page.evaluate(() => {
    const s = document.querySelector('[data-testid="session-sidebar"], .pd-sidebar');
    if (!s) return null;
    const cs = getComputedStyle(s);
    return {
      bg: cs.backgroundColor,
      color: getComputedStyle(s.querySelector('a, button, span') ?? s).color,
    };
  });
  console.log(JSON.stringify(report.lowPower), JSON.stringify(report.sidebar));
  writeFileSync(path.join(OUT, `${THEME}-report.json`), JSON.stringify(report, null, 1));
} finally {
  await finish();
}
