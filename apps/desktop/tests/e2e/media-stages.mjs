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
 * and judges each one here:
 *
 *   blank     the frame is one flat colour (a grey box, a black video frame)
 *   speckled  a 3D stage's FILE has more than AGAINST_LIMIT of its surface
 *             wound against the normals the viewer shades it with — the
 *             flipped faces above (glb-shading.mjs)
 *   torn      more than TORN_SEE_THROUGH_LIMIT of TRELLIS's own surface (the
 *             job's geometry.glb) can be seen through the stage's file: drawn
 *             in depth from eight directions, the model shows something farther
 *             away than the raw surface does. Holes and tears, as a viewer
 *             sees them. Edges on three or more faces, open edges, pieces and
 *             flakes are kept as numbers; none of them tells a torn model from
 *             a sound one (glb-shading.mjs, 2026-12-01)
 *   stuck     a card still pending when the turn has ended
 *
 * Speckle is read from the file, not the picture. MEASURED 2026-11-30 on the
 * tank, before and after the winding fix, on the light card: the pixel score
 * below read 0.32 speckled and 0.30 fixed, because the grid, panel lines and
 * the fixed file's few seams all jump pixel to pixel too. It stays in each
 * record as `speckle`, a number to look at, with no verdict.
 *
 * Pure functions over pixels, files and DOM facts; the probe does the driving.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  AGAINST_LIMIT,
  seeThrough,
  shadingCensus,
  TORN_SEE_THROUGH_LIMIT,
} from './glb-shading.mjs';
import { decodePng } from './png.mjs';

/** `pd-file://f/Users/a%20b/x.glb` (or a plain path) → the path, if the file is there. */
export function stageFilePath(src) {
  const raw = String(src ?? '').trim();
  let p = null;
  const m = /^pd-file:\/\/f(\/.*)$/.exec(raw);
  if (m !== null) {
    try {
      p = m[1]
        .split('/')
        .map((seg) => decodeURIComponent(seg))
        .join('/');
    } catch {
      return null;
    }
  } else if (raw.startsWith('/')) {
    p = raw;
  }
  return p !== null && existsSync(p) ? p : null;
}

/**
 * TRELLIS's raw surface for a 3D job's file: the geometry.glb in the same job
 * folder. A file the chat copied into its workspace has none beside it, so
 * then the job folders under each of `roots` (the app's sandbox/gen3d) are
 * searched for the job whose model.glb or preview is that same file, byte for
 * byte. MEASURED 2026-12-01: in the re-run the card's first stage carried no
 * src and the finished model was the chat's workspace copy, so without the
 * search no stage was judged for tearing at all.
 */
export function rawSurfaceFor(src, roots = []) {
  const p = stageFilePath(src);
  if (p === null) return null;
  const beside = path.join(path.dirname(p), 'geometry.glb');
  if (beside !== p && existsSync(beside)) return beside;
  const size = statSync(p).size;
  let bytes = null;
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const job of readdirSync(root)) {
      const dir = path.join(root, job);
      const g = path.join(dir, 'geometry.glb');
      if (!existsSync(g)) continue;
      for (const name of ['model.glb', 'geometry-preview.glb']) {
        const f = path.join(dir, name);
        if (!existsSync(f) || statSync(f).size !== size) continue;
        bytes ??= readFileSync(p);
        if (readFileSync(f).equals(bytes)) return g;
      }
    }
  }
  return null;
}

/**
 * A 3D stage's file, judged: the shading census, how much of TRELLIS's own
 * surface can be seen through it (when `raw`, that surface's geometry.glb, is
 * known), and the two verdicts. `torn` is null when no raw surface was found: not judged,
 * never a guess. Null when the src names no local .glb, the file is compressed,
 * or it is bigger than `maxBytes`.
 */
export function judgeModelFile(src, { maxBytes = 120 * 1024 * 1024, raw = null } = {}) {
  const p = stageFilePath(src);
  if (p === null || !/\.glb$/i.test(p) || statSync(p).size > maxBytes) return null;
  const buf = readFileSync(p);
  const c = shadingCensus(buf);
  if (c === null) return null;
  const rawPath = raw ?? rawSurfaceFor(p);
  const m =
    rawPath !== null && rawPath !== p && existsSync(rawPath)
      ? seeThrough(readFileSync(rawPath), buf)
      : null;
  return {
    ...c,
    seeThrough: m === null ? null : m.seeThrough,
    speckled: c.against > AGAINST_LIMIT,
    torn: m === null ? null : m.seeThrough > TORN_SEE_THROUGH_LIMIT,
  };
}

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
 * spread. It is a number to look at only: the 3D verdicts come from the file
 * (judgeModelFile), see the header.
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
  };
}

/** One flat colour (MEASURED: a blank card frame reads 0–2). */
export const BLANK_STD = 4;
