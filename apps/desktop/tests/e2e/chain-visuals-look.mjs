/**
 * THE PICTURES A CHAIN WORKED WITH — beside it, bigger on hover, in a lightbox.
 *
 * The user (2026-10-08): "if there's an image/visuals of some sort worked with in
 * the thought/tool chain put on the right side of the chat area but vertically
 * in line with the tool chain a little preview of the image hovering it shows
 * it a bit bigger and clicking on it shows it, if there's multiple, clicking on
 * it shows it with the others on the left and right" and "in expanded tools
 * nothing should render at full size right there".
 *
 * A turn seeded into the store (no model): a chain that generates a picture,
 * edits it into a second, and reads a third, then a reply. Checks: the chain's
 * previews sit at the right end of its summary row, level with it; hovering one
 * opens the picture large in a card under it (the user's second note: "hover should
 * show a larger version like shown in the image"); a click opens the lightbox on
 * that picture with its neighbours peeking in at the edges, greyed and cut off —
 * a sliver lifts under the pointer and, clicked, slides to the middle; ‹ › and
 * the arrow keys step, Esc closes; expanded, no picture in the chain is taller
 * than a row preview.
 *
 * Usage (build first): SHOT_DIR=… node apps/desktop/tests/e2e/chain-visuals-look.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { launchApp, probeHome } from './harness.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A W×H RGB PNG painted by `paint(x, y) → [r, g, b]`. */
function png(w, h, paint) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const home = probeHome('chain-visuals');
const dir = path.join(home, 'Bobble', 'generated', 'a-lighthouse');
mkdirSync(dir, { recursive: true });
const pics = {
  a: path.join(dir, 'lighthouse.png'),
  b: path.join(dir, 'lighthouse-dusk.png'),
  c: path.join(dir, 'reference.png'),
};
// Wide, at a generation's size: the lightbox's neighbours then only peek in.
const W = 1280;
const H = 800;
writeFileSync(
  pics.a,
  png(W, H, (x, y) =>
    y > H * 0.7
      ? [40, 110, 160]
      : x > W * 0.47 && x < W * 0.53 && y > H * 0.25
        ? [235, 235, 230]
        : [150, 200, 235],
  ),
);
writeFileSync(
  pics.b,
  png(W, H, (x, y) =>
    y > H * 0.7
      ? [30, 40, 90]
      : x > W * 0.47 && x < W * 0.53 && y > H * 0.25
        ? [250, 210, 120]
        : [230, 120, 90],
  ),
);
writeFileSync(
  pics.c,
  png(1024, 680, (x) => [200 - (x % 40), 190, 170]),
);

const bash = (id, command) => ({ type: 'toolCall', id, name: 'bash', arguments: { command } });
const result = (callId, assistantId, text, t) => ({
  kind: 'toolResult',
  id: `tr-${assistantId}-${callId}`,
  toolCallId: callId,
  assistantId,
  toolName: 'bash',
  text,
  isError: false,
  timestamp: t,
});
const messages = [
  {
    kind: 'user',
    id: 'u1',
    text: 'make me a lighthouse picture, then a dusk version',
    timestamp: 1,
  },
  {
    kind: 'assistant',
    id: 'a1',
    timestamp: 10,
    blocks: [
      { type: 'thinking', thinking: 'A lighthouse first, then the same at dusk.' },
      { type: 'toolCall', id: 'c0', name: 'read', arguments: { path: pics.c } },
      bash('c1', 'media generate image "a lighthouse on a cliff"'),
      bash('c2', `media edit image "${pics.a}" "the same at dusk"`),
    ],
  },
  {
    kind: 'toolResult',
    id: 'tr-a1-c0',
    toolCallId: 'c0',
    assistantId: 'a1',
    toolName: 'read',
    text: 'Read image file [image/png]',
    isError: false,
    timestamp: 11,
  },
  result(
    'c1',
    'a1',
    `Generated 1 image on the canvas:\n  1. ${pics.a} (seed 7)\nModel: Qwen-Image 2.1`,
    12,
  ),
  result('c2', 'a1', `Edited the image:\n  1. ${pics.b} (seed 8)\nModel: Qwen-Image Edit`, 14),
  {
    kind: 'assistant',
    id: 'a2',
    timestamp: 20,
    blocks: [{ type: 'text', text: 'Here is the lighthouse, and the same scene at dusk.' }],
  },
];

const { page, check, shot, finish } = await launchApp('chain-visuals', {
  env: { HOME: home, PI_E2E_NO_SERVER: '1' },
  args: ['--', '--piE2E=1'],
  waitFor: '[data-testid="composer-input"]',
});
try {
  await page.evaluate((m) => window.__pi_store().setState({ messages: m }), messages);
  await page.waitForSelector('[data-testid="chain-thumbs"]', { timeout: 10_000 });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="chain-thumb"] img')].every(
        (i) => i.complete && i.naturalWidth > 0,
      ),
    undefined,
    { timeout: 8000 },
  );
  await sleep(500);
  const row = await page.evaluate(() => {
    const thumbs = document.querySelector('[data-testid="chain-thumbs"]')?.getBoundingClientRect();
    const summary = document.querySelector('.pd-chain-summary')?.getBoundingClientRect();
    const chain = document.querySelector('.pd-chain')?.getBoundingClientRect();
    return {
      count: document.querySelectorAll('[data-testid="chain-thumb"]').length,
      thumbsRight: thumbs ? Math.round(thumbs.right) : null,
      chainRight: chain ? Math.round(chain.right) : null,
      thumbsMid: thumbs ? Math.round(thumbs.top + thumbs.height / 2) : null,
      summaryMid: summary ? Math.round(summary.top + summary.height / 2) : null,
    };
  });
  console.log('row', JSON.stringify(row));
  check(row.count === 3, `the chain shows its three pictures (${row.count})`);
  check(
    row.thumbsRight !== null && row.chainRight !== null && row.chainRight - row.thumbsRight <= 2,
    `they sit at the right end of the chain's row (${row.thumbsRight} vs ${row.chainRight})`,
  );
  check(
    row.thumbsMid !== null && Math.abs(row.thumbsMid - row.summaryMid) <= 3,
    `level with its summary (${row.thumbsMid} vs ${row.summaryMid})`,
  );
  // A magnifier over a thumbnail: it opens the picture large (the user, 2026-11-22).
  const cursor = await page.evaluate(
    () => getComputedStyle(document.querySelector('[data-testid="chain-thumb"]')).cursor,
  );
  check(cursor === 'zoom-in', `a thumbnail shows the magnifier cursor (${cursor})`);
  await shot('1-collapsed');

  // Hover: the picture large in a card under its thumbnail, right edges lined up.
  const first = page.locator('[data-testid="chain-thumb"]').first();
  await first.hover();
  await page.waitForSelector('[data-testid="chain-hover-preview"]', { timeout: 2000 });
  await sleep(300);
  const hover = await page.evaluate(() => {
    const thumb = document.querySelector('[data-testid="chain-thumb"]')?.getBoundingClientRect();
    const card = document.querySelector('[data-testid="chain-hover-preview"]');
    const r = card?.getBoundingClientRect();
    const img = card?.querySelector('img');
    return {
      thumb: thumb ? { w: thumb.width, right: thumb.right, bottom: thumb.bottom } : null,
      card: r ? { w: r.width, h: r.height, right: r.right, top: r.top } : null,
      side: card?.getAttribute('data-side') ?? null,
      loaded: img ? img.complete && img.naturalWidth > 0 : false,
    };
  });
  console.log('hover', JSON.stringify(hover));
  // 60% of the old 520×380 card (the user, 2026-11-22: "hover previews should be 60%
  // current size"): a 1280×800 picture fits 312 wide.
  check(
    hover.card !== null && hover.thumb !== null && Math.abs(hover.card.w - 312) <= 2,
    `hovering opens the picture larger, at 60% of the old card (${hover.card?.w}px wide against a ${hover.thumb?.w}px thumbnail)`,
  );
  check(
    hover.card !== null &&
      hover.thumb !== null &&
      Math.abs(hover.card.right - hover.thumb.right) <= 2 &&
      hover.side === 'below' &&
      hover.card.top >= hover.thumb.bottom,
    `under the thumbnail, right edges lined up (${hover.card?.right} vs ${hover.thumb?.right}, ${hover.side})`,
  );
  check(hover.loaded, 'the card shows the picture');
  // Moving to the next thumbnail swaps the card at once.
  await page.locator('[data-testid="chain-thumb"]').nth(1).hover();
  await sleep(60);
  const swapped = await page.evaluate(() => ({
    card: document.querySelector('[data-testid="chain-hover-preview"] img')?.getAttribute('src'),
    thumb: document.querySelectorAll('[data-testid="chain-thumb"] img')[1]?.getAttribute('src'),
  }));
  check(
    swapped.card !== undefined && swapped.card === swapped.thumb,
    `the next thumbnail swaps the card without a second wait (${swapped.card?.split('/').pop()})`,
  );
  await first.hover();
  await sleep(300);
  await shot('2-hover');

  /*
   * WHILE A REPLY STREAMS, SOMETHING IS ALWAYS SCROLLING. The user (2026-11-29, a screen
   * recording of a live run): the preview is "flickering or not doing it at times". SEEN
   * in its frames: the card opened under a still pointer and was gone 250 ms later with
   * nothing on screen moved — a command's output, the thinking text, the thread's own
   * follow all scroll, and any scroll anywhere closed the card. A scroll that does not
   * move the thumbnail must leave it open; one that moves it a little must move the
   * card with it; one that carries it out from under the pointer closes it.
   */
  const previewBox = () =>
    page.evaluate(() => {
      const r = document
        .querySelector('[data-testid="chain-hover-preview"]')
        ?.getBoundingClientRect();
      const t = document.querySelector('[data-testid="chain-thumb"]')?.getBoundingClientRect();
      return r === undefined ? null : { top: r.top, thumbBottom: t?.bottom ?? null };
    });
  await page.evaluate(async () => {
    const box = document.createElement('div');
    box.id = 'probe-other-scroller';
    box.style.cssText =
      'position:fixed;left:0;bottom:0;width:120px;height:40px;overflow:auto;opacity:0.01';
    box.innerHTML = '<div style="height:600px"></div>';
    document.body.appendChild(box);
    for (let i = 1; i <= 10; i++) {
      box.scrollTop = i * 30;
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await sleep(300);
  check(
    (await previewBox()) !== null,
    'a scroll somewhere else (a streaming output, the thinking text) leaves the card open',
  );
  await shot('2b-hover-other-scroll');
  const scroller = await page.evaluateHandle(() => {
    let el = document.querySelector('[data-testid="chain-thumb"]')?.parentElement ?? null;
    while (el !== null) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') break;
      el = el.parentElement;
    }
    if (el !== null) {
      // Room to scroll. The thread follows its bottom, so it jumps to the new end (and
      // the card rightly closes, the thumbnail carried away): put it back after.
      const was = el.scrollTop;
      const pad = document.createElement('div');
      pad.style.height = '2000px';
      el.firstElementChild?.appendChild(pad);
      el.dataset.probeWas = String(was);
    }
    return el;
  });
  await page.evaluate(async (el) => {
    await new Promise((r) => setTimeout(r, 250));
    if (el !== null) el.scrollTop = Number(el.dataset.probeWas ?? 0);
  }, scroller);
  const where = () =>
    page.evaluate(
      (el) => ({
        scrollTop: el?.scrollTop ?? null,
        thumbTop: document.querySelector('[data-testid="chain-thumb"]')?.getBoundingClientRect()
          .top,
        card: document.querySelector('[data-testid="chain-hover-preview"]') !== null,
      }),
      scroller,
    );
  await sleep(250);
  await first.hover();
  await sleep(300);
  console.log('room to scroll, thread put back', JSON.stringify(await where()));
  const scrollBy = (dy) =>
    page.evaluate(
      ({ el, dy }) => {
        if (el !== null) el.scrollTop += dy;
      },
      { el: scroller, dy },
    );
  await scrollBy(6);
  await sleep(250);
  const nudged = await previewBox();
  check(
    nudged !== null &&
      nudged.thumbBottom !== null &&
      Math.abs(nudged.top - (nudged.thumbBottom + 8)) <= 2,
    `the thread moving a little under the pointer moves the card with the thumbnail (card top ${nudged?.top?.toFixed(0)}, thumbnail bottom ${nudged?.thumbBottom?.toFixed(0)})`,
  );
  await shot('2c-hover-nudged');
  await scrollBy(220);
  await sleep(300);
  check(
    (await previewBox()) === null,
    'the thread carrying the thumbnail out from under the pointer closes the card',
  );
  await scrollBy(-226);
  await sleep(200);
  await page.evaluate(() => document.getElementById('probe-other-scroller')?.remove());
  await first.hover();
  await sleep(300);
  check((await previewBox()) !== null, 'hovering it again opens the card');

  await page.mouse.move(5, 5);
  await sleep(200);
  check(
    (await page.$('[data-testid="chain-hover-preview"]')) === null,
    'leaving the thumbnail closes the card',
  );

  // Click: the lightbox, its neighbours peeking in at the edges.
  await page.locator('[data-testid="chain-thumb"]').nth(1).click();
  await page.waitForSelector('[data-testid="lightbox"]', { timeout: 3000 });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('.pd-lightbox-slide img')].every(
        (i) => i.complete && i.naturalWidth > 0,
      ),
    undefined,
    { timeout: 5000 },
  );
  await sleep(700);
  const count1 = await page.textContent('[data-testid="lightbox-count"]');
  check(count1?.trim() === '2 of 3', `the lightbox opens on the picture clicked (${count1})`);
  const peeks = () =>
    page.evaluate(() => {
      const vw = window.innerWidth;
      const box = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const slide = el.closest('.pd-lightbox-slide') ?? el;
        return {
          left: Math.round(r.left),
          right: Math.round(r.right),
          onScreen: Math.round(Math.min(r.right, vw) - Math.max(r.left, 0)),
          opacity: Number(getComputedStyle(slide).opacity),
        };
      };
      return {
        prev: box('[data-testid="lightbox-peek-prev"]'),
        next: box('[data-testid="lightbox-peek-next"]'),
        current: box('[data-testid="lightbox-current"]'),
        nextDisabled: document.querySelector('[data-testid="lightbox-next"]')?.disabled ?? null,
      };
    });
  const p1 = await peeks();
  console.log('peeks', JSON.stringify(p1));
  check(
    p1.prev !== null && p1.next !== null && p1.prev.left < 0 && p1.next.right > 1440,
    'the neighbours are cut off by the window edges',
  );
  check(
    p1.prev !== null &&
      p1.next !== null &&
      Math.abs(p1.prev.onScreen - 64) <= 2 &&
      Math.abs(p1.next.onScreen - 64) <= 2,
    `only a sliver of each shows (${p1.prev?.onScreen}px, ${p1.next?.onScreen}px)`,
  );
  check(
    p1.prev !== null && p1.prev.opacity < 0.5 && p1.current?.opacity === 1,
    `the slivers are greyed, the picture is not (${p1.prev?.opacity} / ${p1.current?.opacity})`,
  );
  await shot('3-lightbox');
  // Hover a sliver: it lifts.
  await page.hover('[data-testid="lightbox-peek-next"]', { position: { x: 20, y: 100 } });
  await sleep(450);
  const lifted = (await peeks()).next?.opacity ?? 0;
  check(
    lifted > p1.next.opacity + 0.1,
    `a sliver lifts under the pointer (${p1.next.opacity} → ${lifted})`,
  );
  await shot('3b-lightbox-hover');
  // Click it: it slides to the middle, as › would.
  const nextLeft0 = p1.next.left;
  await page.click('[data-testid="lightbox-peek-next"]', { position: { x: 20, y: 100 } });
  await sleep(120);
  // A STEP IS A SLIDE: mid-way, the arriving picture is at full size and opacity.
  const midLook = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="lightbox-current"]');
    const cs = el ? getComputedStyle(el) : null;
    return cs ? { opacity: Number(cs.opacity), animation: cs.animationName } : null;
  });
  check(
    midLook !== null && midLook.animation === 'none' && midLook.opacity > 0.6,
    `mid-step the picture only slides, no fade or scale (${JSON.stringify(midLook)})`,
  );
  const mid = await page.evaluate(() => {
    const cur = document.querySelector('[data-testid="lightbox-current"]')?.getBoundingClientRect();
    return cur ? Math.round(cur.left) : null;
  });
  await shot('3c-lightbox-sliding');
  await sleep(600);
  const p2 = await peeks();
  const count2 = await page.textContent('[data-testid="lightbox-count"]');
  console.log('after the sliver', JSON.stringify({ mid, p2, count2 }));
  check(count2?.trim() === '3 of 3', `clicking the sliver steps to it (${count2})`);
  check(
    mid !== null && p2.current !== null && mid < nextLeft0 && mid > p2.current.left,
    `it slides in rather than jumping (left ${nextLeft0} → ${mid} mid-way → ${p2.current?.left})`,
  );
  check(
    p2.next === null && p2.nextDisabled === true && p2.prev !== null,
    'at the last picture there is nothing to the right and › is off',
  );
  await shot('3d-lightbox-last');
  await page.keyboard.press('ArrowLeft');
  await sleep(500);
  check(
    (await page.textContent('[data-testid="lightbox-count"]'))?.trim() === '2 of 3',
    'the arrow key steps back',
  );
  await page.click('[data-testid="lightbox-prev"]');
  await sleep(500);
  check(
    (await page.textContent('[data-testid="lightbox-count"]'))?.trim() === '1 of 3',
    '‹ steps back again',
  );
  // D72 (the user, 2026-11-29: "hscroll support on image viewer", then "not snap,
  // partial swipe movement with snap (swipe) to nearest, also bottom buttons are
  // uncentered"). A trackpad gesture is a run of small wheel events, then its momentum.
  {
    const count = async () => (await page.textContent('[data-testid="lightbox-count"]'))?.trim();
    // The page's own size: viewportSize() is null for an Electron window.
    const size = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    const centreX = () =>
      page.evaluate(() => {
        const r = document
          .querySelector('[data-testid="lightbox-current"]')
          ?.getBoundingClientRect();
        return r === undefined ? null : r.left + r.width / 2;
      });
    await page.mouse.move(size.width / 2, size.height / 2);
    const swipe = async (dx, n) => {
      for (let i = 0; i < n; i++) {
        await page.mouse.wheel(dx, 0);
        await sleep(12);
      }
    };
    const mid = size.width / 2;
    // The bottom buttons sit in the middle.
    const nav = await page.evaluate(() => {
      const r = document.querySelector('.pd-lightbox-nav')?.getBoundingClientRect();
      return r === undefined ? null : r.left + r.width / 2;
    });
    check(
      nav !== null && Math.abs(nav - mid) <= 2,
      `the bottom buttons are centred (${nav?.toFixed(1)} vs ${mid})`,
    );
    await shot('3e-lightbox-centred');
    // A short swipe: the picture follows partway, then springs back.
    await swipe(10, 8);
    const partway = await centreX();
    await shot('3f-lightbox-mid-swipe');
    check(
      partway !== null && mid - partway > 40 && mid - partway < size.width / 2,
      `a swipe carries the picture with the fingers (${(mid - (partway ?? mid)).toFixed(0)} px)`,
    );
    await sleep(600);
    const back = await centreX();
    check(
      (await count()) === '1 of 3' && back !== null && Math.abs(back - mid) <= 2,
      `a short swipe springs back to where it was (${await count()}, ${back?.toFixed(0)})`,
    );
    // How far the strip travels to bring the neighbour on `slot`'s side to the middle
    // (its centre less the current one's, at rest). A long swipe is sized from it,
    // not from a guess: a slow swipe goes on only past half way.
    const reachTo = (slot) =>
      page.evaluate((s) => {
        const c = (el) => {
          const r = el?.getBoundingClientRect();
          return r === undefined ? null : r.left + r.width / 2;
        };
        const a = c(document.querySelector('[data-testid="lightbox-current"]'));
        const b = c(document.querySelector(`.pd-lightbox-slide[data-slot="${s}"]`));
        return a === null || b === null ? null : Math.abs(b - a);
      }, slot);
    const reachNext = (await reachTo(1)) ?? size.width;
    // A long swipe: past half way, it settles on the next picture, in the middle.
    await swipe(24, Math.ceil((reachNext * 0.6) / 24));
    await sleep(700);
    const next = await centreX();
    check(
      (await count()) === '2 of 3' && next !== null && Math.abs(next - mid) <= 2,
      `a long swipe (0.6 of ${reachNext.toFixed(0)} px) settles on the next picture (${await count()}, ${next?.toFixed(0)})`,
    );
    const reachPrev = (await reachTo(-1)) ?? size.width;
    await swipe(-24, Math.ceil((reachPrev * 0.6) / 24));
    await sleep(700);
    check((await count()) === '1 of 3', `swiping the other way goes back (${await count()})`);
    // A flick: short of half way but quick, it goes on. Sent in the page on a fixed
    // beat (8 ms, a 120 Hz trackpad's), so the speed is the flick's and not how long
    // each round trip to the page took.
    const flickBy = Math.ceil((reachNext * 0.25) / 30);
    await page.evaluate(async (n) => {
      for (let i = 0; i < n; i++) {
        window.dispatchEvent(new WheelEvent('wheel', { deltaX: 30, deltaY: 0, cancelable: true }));
        await new Promise((r) => setTimeout(r, 8));
      }
    }, flickBy);
    await sleep(700);
    check(
      (await count()) === '2 of 3',
      `a quick flick a quarter of the way goes on (${flickBy * 30} px, ${await count()})`,
    );
    await page.keyboard.press('ArrowLeft');
    await sleep(500);
    // At the first picture: nothing before it, the strip gives a little and comes back.
    await swipe(-20, 10);
    const give = await centreX();
    await sleep(600);
    check(
      give !== null && give - mid > 5 && give - mid <= 60 && (await count()) === '1 of 3',
      `at the first picture it gives a little and comes back (${((give ?? mid) - mid).toFixed(0)} px)`,
    );
    await page.mouse.wheel(0, 240);
    await sleep(400);
    check((await count()) === '1 of 3', 'scrolling up and down does not move it');
  }
  await page.keyboard.press('Escape');
  await sleep(300);
  check((await page.$('[data-testid="lightbox"]')) === null, 'Esc closes the lightbox');

  // Expanded: nothing full size.
  await page.click('.pd-chain-summary');
  await sleep(600);
  const tallest = await page.evaluate(() =>
    Math.max(
      0,
      ...[...document.querySelectorAll('.pd-chain img')].map(
        (i) => i.getBoundingClientRect().height,
      ),
    ),
  );
  console.log('tallest picture in the expanded chain', tallest);
  check(
    tallest > 0 && tallest <= 80,
    `no picture in the expanded chain is taller than a preview (${tallest}px)`,
  );
  await shot('4-expanded');
} finally {
  await finish();
}
