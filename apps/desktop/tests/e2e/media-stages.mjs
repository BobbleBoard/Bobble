/**
 * EVERY STAGE A MEDIA TOOL SHOWS, PICTURED AND JUDGED.
 *
 * The user (2026-11-29), after opening a chat-made tank: "arm a quick check for
 * all media tools and what they return, and when they incrementally return (eg.
 * 3d shows incrementally like this first untextured step.) I thought 3d tearing
 * was fixed... that doesn't look like it." The tank's first stage — the
 * untextured preview — was a white tank speckled grey all over: 11.9% of its
 * neighbouring faces were wound the other way, and the viewer's per-vertex
 * normals cancelled at every one. Nothing looked at that stage; the checks read
 * only the finished file.
 *
 * So the deep-tasks probe, with STAGES=1, watches every media card in the
 * thread and every 3D viewer on screen while a turn runs, keeps a picture each
 * time what one shows changes (a pending loader, a preview, the final file),
 * and judges each picture here:
 *
 *   blank    the frame is one flat colour (a grey box, a black video frame)
 *   speckle  a 3D surface whose shading flickers pixel to pixel — the flipped
 *            faces above, or holes onto the background
 *   stuck    a card still pending when the turn has ended
 *
 * Pure functions over pixels and DOM facts; the probe does the driving.
 */
import { decodePng } from './png.mjs';

/** What every media card and 3D viewer on screen shows now, for the page. */
export function readStagesInPage() {
  const out = [];
  const cards = Array.from(document.querySelectorAll('.pd-media-card'));
  cards.forEach((card, i) => {
    const model = card.querySelector('.pd-media-model');
    const host = model?.querySelector('[data-pd-src]') ?? model?.firstElementChild ?? null;
    const img = card.querySelector('img');
    const video = card.querySelector('video');
    const audio = card.querySelector('audio, [data-testid="thread-audio"]');
    const r = card.getBoundingClientRect();
    out.push({
      where: 'card',
      index: i,
      kind: card.getAttribute('data-kind') ?? '',
      pending: card.classList.contains('pd-media-card--pending'),
      done: card.getAttribute('data-done') === 'true',
      src:
        host?.getAttribute?.('data-pd-src') ??
        img?.currentSrc ??
        video?.currentSrc ??
        audio?.getAttribute?.('src') ??
        '',
      label: (card.getAttribute('aria-label') ?? card.textContent ?? '').trim().slice(0, 80),
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
    });
  });
  // A 3D viewer outside the thread (the canvas, the expanded view).
  Array.from(document.querySelectorAll('.pd-media-model')).forEach((m, i) => {
    if (m.closest('.pd-media-card') !== null) return;
    const host = m.querySelector('[data-pd-src]');
    const r = m.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) return;
    out.push({
      where: 'viewer',
      index: i,
      kind: 'model',
      pending: false,
      done: true,
      src: host?.getAttribute('data-pd-src') ?? '',
      label: '',
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
    });
  });
  return out;
}

/** Same card, same picture? The key that changes when a stage does. */
export function stageKey(s) {
  return JSON.stringify([s.kind, s.pending, s.done, s.src]);
}

const lum = (d, i, ch) => (ch >= 3 ? 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] : d[i]);

/**
 * Judge one stage's picture.
 *
 * `std` is the luminance spread over the frame; under BLANK_STD it is one flat
 * colour. `speckle` is, over the pixels that are not background, the mean jump
 * between a pixel and its four neighbours, as a share of the object's own
 * spread: a lit surface changes slowly, a speckled one every pixel.
 */
export function judgeStage(pngBuffer, kind) {
  const { width: w, height: h, channels: ch, data } = decodePng(pngBuffer);
  const margin = Math.round(Math.min(w, h) * 0.08);
  let n = 0;
  let sum = 0;
  let sq = 0;
  for (let y = margin; y < h - margin; y += 1) {
    for (let x = margin; x < w - margin; x += 1) {
      const v = lum(data, (y * w + x) * ch, ch);
      n += 1;
      sum += v;
      sq += v * v;
    }
  }
  const mean = sum / Math.max(n, 1);
  const std = Math.sqrt(Math.max(0, sq / Math.max(n, 1) - mean * mean));
  const out = { std: Math.round(std * 10) / 10, blank: std < BLANK_STD };
  if (kind !== 'model') return out;
  // Background: the corners' median.
  const corners = [
    [margin, margin],
    [w - margin - 1, margin],
    [margin, h - margin - 1],
    [w - margin - 1, h - margin - 1],
  ]
    .map(([x, y]) => lum(data, (y * w + x) * ch, ch))
    .sort((a, b) => a - b);
  const bg = (corners[1] + corners[2]) / 2;
  let objN = 0;
  let jump = 0;
  let oSum = 0;
  let oSq = 0;
  for (let y = margin + 1; y < h - margin - 1; y += 1) {
    for (let x = margin + 1; x < w - margin - 1; x += 1) {
      const i = (y * w + x) * ch;
      const v = lum(data, i, ch);
      if (Math.abs(v - bg) < 12) continue;
      const nb =
        (lum(data, i - ch, ch) +
          lum(data, i + ch, ch) +
          lum(data, i - w * ch, ch) +
          lum(data, i + w * ch, ch)) /
        4;
      jump += Math.abs(v - nb);
      oSum += v;
      oSq += v * v;
      objN += 1;
    }
  }
  if (objN < 400) return { ...out, object: objN, speckle: 0, blank: true };
  const oMean = oSum / objN;
  const oStd = Math.sqrt(Math.max(1, oSq / objN - oMean * oMean));
  const speckle = jump / objN / oStd;
  return {
    ...out,
    object: objN,
    speckle: Math.round(speckle * 1000) / 1000,
    speckled: speckle > SPECKLE_LIMIT,
  };
}

/** One flat colour (MEASURED: a blank card frame reads 0–2). */
export const BLANK_STD = 4;
/** Calibrated on the tank of 2026-11-29 in the chat card — see the probe's notes. */
export const SPECKLE_LIMIT = Number(process.env.SPECKLE_LIMIT ?? 0.18);
