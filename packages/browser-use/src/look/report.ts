/**
 * `look`'s answer, in words: problems first (numbered, so "fewer problems" is a
 * measurement a model can make step over step), then what is on the page or
 * drawing, top to bottom. Pure: collect.ts's JSON in, text out.
 */

export interface PageLook {
  kind: 'page';
  title: string;
  viewport: { w: number; h: number };
  page: { w: number; h: number };
  sideways: boolean;
  headings: { tag: string; text: string }[];
  blocks: { el: string; y: number; h: number; bg: string | null; heading: string; text: string }[];
  blockCount: number;
  controls: { tag: string; text: string; href: string; w: number; h: number; dead: boolean }[];
  images: { count: number; broken: string[]; noAlt: number; stretched: string[] };
  text: {
    count: number;
    sizes: Record<string, number>;
    small: { text: string; px: number }[];
    smallCount: number;
    clipped: { el: string; text: string; offRight?: number }[];
    clippedCount: number;
    overlaps: { a: string; b: string; share: number }[];
    lowContrast: { text: string; ratio: number; fg: string; bg: string; need: number }[];
    lowContrastCount: number;
  };
  fonts: string[];
  colours: { text: string[]; backgrounds: string[] };
  gaps: { from: number; to: number }[];
  animations: number;
  design: {
    bodyPx: number;
    maxPx: number;
    scale: number;
    sizeCount: number;
    paragraphs: number;
    longLines: number;
    avgLine: number;
    sameBgNeighbours: number;
    distinctBgs: number;
    visuals: number;
    firstScreen: number;
    firstBlock: string;
  };
  tells?: { kind: string; part: string; what: string }[];
  forms: number;
  canvas: number;
  video: number;
}

export interface SvgLook {
  kind: 'svg';
  viewBox: { x: number; y: number; w: number; h: number } | null;
  drawn: { x: number; y: number; w: number; h: number } | null;
  rendered: { w: number; h: number };
  counts: Record<string, number>;
  shapes: { tag: string; id: string; area: number; fill: string | null; stroke: string | null }[];
  shapeCount: number;
  colours: { c: string; share: number }[];
  colourCount: number;
  outside: string[];
  thin: string[];
  gradients: number;
  filters: number;
  clips: number;
  texts: string[];
  smil: { kind: string; attr: string; target: string; dur: string; repeat: string }[];
  smilCount: number;
  css: { name: string; target: string; dur: number | string; iterations: number | string }[];
  motion: { target: string; at: { x: number; y: number; w: number; h: number; o: number }[] }[];
}

/** The file did not parse (an SVG with broken XML): the browser's own message. */
export interface ParseErrorLook {
  readonly kind: 'parse-error';
  readonly message: string;
}

export type LookData = PageLook | SvgLook | ParseErrorLook;

export interface LookExtras {
  /** Console errors and failed loads the backend saw. */
  readonly errors?: readonly string[];
  /** Lines of the page's text that a fill or click changed (new or different). */
  readonly changed?: readonly string[];
  /** What `--fill` typed, and where. */
  readonly filled?: readonly { field: string; found: boolean; as?: string; value?: string }[];
  /** The result of `--click`, when one was asked for. */
  readonly click?: {
    readonly target: string;
    readonly found: boolean;
    readonly label?: string;
    readonly before?: { url: string; y: number; visible: number };
    readonly after?: { url: string; y: number; visible: number; dialogs: number };
  };
}

const n = (v: number): string => Math.round(v).toLocaleString('en-US');
const q = (s: string): string => `"${s}"`;

export function pageProblems(d: PageLook, errors: readonly string[] = []): string[] {
  const p: string[] = [];
  if (errors.length > 0) {
    p.push(
      `${errors.length} console error${errors.length === 1 ? '' : 's'}: ${errors
        .slice(0, 3)
        .map((e) => e.slice(0, 140))
        .join(' | ')}`,
    );
  }
  if (d.sideways)
    p.push(`wider than the window (${n(d.page.w)} px in ${n(d.viewport.w)}): it scrolls sideways`);
  if (d.images.broken.length > 0)
    p.push(
      `broken picture${d.images.broken.length === 1 ? '' : 's'}: ${d.images.broken.join(', ')}`,
    );
  if (d.images.stretched.length > 0)
    p.push(`stretched out of shape: ${d.images.stretched.join(', ')}`);
  const dead = d.controls.filter((c) => c.dead);
  if (dead.length > 0)
    p.push(
      `link${dead.length === 1 ? '' : 's'} to nothing: ${dead
        .slice(0, 5)
        .map((c) => q(c.text || c.tag))
        .join(', ')}`,
    );
  const tiny = d.controls.filter((c) => c.tag !== 'a' && (c.w < 24 || c.h < 24));
  if (tiny.length > 0)
    p.push(
      `control${tiny.length === 1 ? '' : 's'} too small to hit (under 24 px): ${tiny
        .slice(0, 4)
        .map((c) => `${q(c.text || c.tag)} ${c.w}×${c.h}`)
        .join(', ')}`,
    );
  for (const c of d.text.clipped.slice(0, 4)) {
    p.push(
      c.offRight !== undefined
        ? `text runs ${c.offRight} px off the right edge: ${q(c.text)}`
        : `text cut off in ${c.el}: ${q(c.text)}`,
    );
  }
  if (d.text.clippedCount > 4) p.push(`…and ${d.text.clippedCount - 4} more cut off`);
  for (const o of d.text.overlaps.slice(0, 4))
    p.push(`text on top of text (${o.share}% covered): ${q(o.a)} and ${q(o.b)}`);
  for (const c of d.text.lowContrast.slice(0, 4))
    p.push(`hard to read: ${q(c.text)} ${c.fg} on ${c.bg} is ${c.ratio}:1 (needs ${c.need}:1)`);
  if (d.text.lowContrastCount > 4) p.push(`…and ${d.text.lowContrastCount - 4} more hard to read`);
  if (d.text.smallCount > 0)
    p.push(
      `${d.text.smallCount} bit${d.text.smallCount === 1 ? '' : 's'} of text under 12 px: ${d.text.small
        .slice(0, 3)
        .map((s) => `${q(s.text)} ${s.px}px`)
        .join(', ')}`,
    );
  for (const g of d.gaps.slice(0, 3))
    p.push(`an empty stretch from ${n(g.from)} to ${n(g.to)} px down`);
  if (d.images.noAlt > 0)
    p.push(`${d.images.noAlt} picture${d.images.noAlt === 1 ? '' : 's'} without alt text`);
  if (d.text.count === 0 && d.canvas === 0 && d.video === 0) p.push('nothing readable on the page');
  return p;
}

export function svgProblems(d: SvgLook, errors: readonly string[] = []): string[] {
  const p: string[] = [];
  if (errors.length > 0) p.push(`it did not load cleanly: ${errors.slice(0, 2).join(' | ')}`);
  if (d.shapeCount === 0) p.push('nothing is drawn');
  if (d.viewBox === null) p.push('no viewBox: it will not scale');
  if (d.outside.length > 0) p.push(`reaches outside the canvas: ${d.outside.join(', ')}`);
  if (d.thin.length > 0)
    p.push(
      `stroke${d.thin.length === 1 ? '' : 's'} thinner than 0.6 px at this size (they vanish): ${d.thin.slice(0, 5).join(', ')}`,
    );
  if (d.viewBox !== null && d.drawn !== null) {
    const cw = d.drawn.w / d.viewBox.w;
    const ch = d.drawn.h / d.viewBox.h;
    if (cw < 0.6 && ch < 0.6)
      p.push(
        `the drawing fills only ${Math.round(cw * 100)}% × ${Math.round(ch * 100)}% of the canvas`,
      );
    const m = svgMargins(d);
    if (m !== null) {
      const dx = m.left - m.right;
      const dy = m.top - m.bottom;
      if (Math.abs(dx) > d.viewBox.w * 0.12)
        p.push(
          `off-centre: ${n(Math.abs(dx))} more room on the ${dx > 0 ? 'left' : 'right'} than the ${dx > 0 ? 'right' : 'left'}`,
        );
      if (Math.abs(dy) > d.viewBox.h * 0.15)
        p.push(
          `off-centre: ${n(Math.abs(dy))} more room at the ${dy > 0 ? 'top' : 'bottom'} than the ${dy > 0 ? 'bottom' : 'top'}`,
        );
    }
  }
  return p;
}

/**
 * Ways out of each generated-look tell. Starting points for the model's own
 * reasoning ("this is wrong with that part; I could … or …; I will … because …"),
 * not answers: which one fits is the page's question.
 */
export const TELL_FIXES: Record<string, string> = {
  'emoji-icon':
    'draw a small SVG icon in one line style; or drop the icons and let the words carry it; or one illustration instead of many icons',
  'gradient-text': 'a solid colour from the palette; or let size and weight carry the emphasis',
  glow: 'no glow — contrast, size or a solid accent colour instead',
  'purple-gradient':
    'a flat colour chosen for this subject; or a picture or illustration area; or a quiet tint of the brand colour',
  'caps-kicker':
    'at most one small label on the page; or sentence case; or position and colour instead of capitals',
  'card-kit':
    'one item large and the rest as a list; or drop the card chrome for space and dividers; or give each item its own picture',
  palette:
    'colours taken from the subject itself (water: blues and steel; wine: plum and stone); one strong accent on a neutral that is not cream or black',
  'stock-copy': 'say what it actually does, with a specific detail from the request',
  placeholder: 'replace it with the real content',
  'stat-row': 'real figures from the request, or no stat row at all',
  'all-centred': 'left-align body text and lists; keep centring for one hero line at most',
  'default-type':
    'pair a heading face with character (a serif or a distinctive sans) with a plain body face',
};

/** The lines of `after` that were not in `before` — what a fill or click changed. */
export function changedLines(before: string, after: string): string[] {
  const had = new Set(
    before
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
  );
  return [
    ...new Set(
      after
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== '' && !had.has(l)),
    ),
  ].map((l) => (l.length > 80 ? `${l.slice(0, 79)}…` : l));
}

/** Room around the drawing inside its canvas, or null when either box is unknown. */
export function svgMargins(
  d: SvgLook,
): { left: number; right: number; top: number; bottom: number } | null {
  if (d.viewBox === null || d.drawn === null) return null;
  return {
    left: d.drawn.x - d.viewBox.x,
    right: d.viewBox.x + d.viewBox.w - (d.drawn.x + d.drawn.w),
    top: d.drawn.y - d.viewBox.y,
    bottom: d.viewBox.y + d.viewBox.h - (d.drawn.y + d.drawn.h),
  };
}

export function formatLook(file: string, d: LookData, extras: LookExtras = {}): string {
  const lines: string[] = [];
  const errors = extras.errors ?? [];
  if (d.kind === 'parse-error') {
    // Chrome's words: "This page contains the following errors: error on line 41 at
    // column 7: … Below is a rendering of the page up to the first error."
    const message = d.message
      .replace(/^This page contains the following errors:\s*/i, '')
      .replace(/\s*Below is a rendering[\s\S]*$/i, '');
    return `${file} does not parse, so nothing in it can be drawn or measured: ${message}\nFix that line first, then look again.`;
  }
  if (d.kind === 'svg') {
    const v = d.viewBox;
    const b = d.drawn;
    lines.push(
      `${file} — a drawing${v ? `, viewBox ${n(v.x)} ${n(v.y)} ${n(v.w)} ${n(v.h)}` : ''}, shown at ${d.rendered.w}×${d.rendered.h}.` +
        (v && b
          ? ` The drawing covers x ${n(b.x)}–${n(b.x + b.w)}, y ${n(b.y)}–${n(b.y + b.h)} (${Math.round((b.w / v.w) * 100)}% × ${Math.round((b.h / v.h) * 100)}% of the canvas).`
          : ''),
    );
    const probs = svgProblems(d, errors);
    lines.push(probs.length === 0 ? 'Problems: none found.' : `Problems (${probs.length}):`);
    lines.push(...probs.map((x, i) => `  ${i + 1}. ${x}`));
    const kinds = Object.entries(d.counts)
      .filter(([t]) =>
        [
          'path',
          'rect',
          'circle',
          'ellipse',
          'polygon',
          'polyline',
          'line',
          'text',
          'use',
          'image',
          'g',
        ].includes(t),
      )
      .sort((a, b) => b[1] - a[1])
      .map(([t, c]) => `${c} ${t}`)
      .join(', ');
    const mg = svgMargins(d);
    if (mg !== null)
      lines.push(
        `Margins: left ${n(mg.left)}, right ${n(mg.right)}, top ${n(mg.top)}, bottom ${n(mg.bottom)}.`,
      );
    lines.push(
      `On it: ${d.shapeCount} shapes (${kinds || 'none'}); ${d.colourCount} fill colour${d.colourCount === 1 ? '' : 's'}${
        d.colours.length
          ? ` — ${d.colours
              .slice(0, 6)
              .map((c) => `${c.c} ${Math.round(c.share * 100)}%`)
              .join(', ')}`
          : ''
      }; ${d.gradients} gradient${d.gradients === 1 ? '' : 's'}, ${d.filters} filter${d.filters === 1 ? '' : 's'}, ${d.clips} clip/mask.`,
    );
    if (d.shapes.length > 0)
      lines.push(
        `Biggest shapes: ${d.shapes
          .slice(0, 6)
          .map(
            (s) =>
              `${s.tag}${s.id ? `#${s.id}` : ''} (${s.fill ?? 'no fill'}${s.stroke ? `, stroke ${s.stroke}` : ''})`,
          )
          .join('; ')}.`,
      );
    if (d.texts.length > 0) lines.push(`Text: ${d.texts.map(q).join(', ')}.`);
    if (d.smilCount > 0 || d.css.length > 0) {
      const parts = [
        ...d.smil
          .slice(0, 6)
          .map(
            (a) =>
              `${a.kind} ${a.attr} on ${a.target} over ${a.dur || '?'}${a.repeat ? `, repeat ${a.repeat}` : ''}`,
          ),
        ...d.css
          .slice(0, 6)
          .map((a) => `CSS ${a.name} on ${a.target} over ${a.dur} ms, ${a.iterations} time(s)`),
      ];
      lines.push(`Animation (${d.smilCount + d.css.length}): ${parts.join('; ')}.`);
      for (const m of d.motion.slice(0, 5)) {
        const moved = m.at.some(
          (p, i) =>
            i > 0 &&
            (Math.abs(p.x - (m.at[0]?.x ?? 0)) > 1 || Math.abs(p.y - (m.at[0]?.y ?? 0)) > 1),
        );
        const sized = m.at.some((p, i) => i > 0 && Math.abs(p.w - (m.at[0]?.w ?? 0)) > 1);
        const faded = m.at.some((p, i) => i > 0 && Math.abs(p.o - (m.at[0]?.o ?? 0)) > 0.05);
        lines.push(
          `  ${m.target}: ${[moved ? 'moves' : '', sized ? 'changes size' : '', faded ? 'fades' : ''].filter(Boolean).join(', ') || 'no visible change'} — at 0/25/50/75%: ${m.at.map((p) => `(${p.x},${p.y}${faded ? ` o${p.o}` : ''})`).join(' ')}`,
        );
      }
    } else {
      lines.push('Animation: none.');
    }
    return lines.join('\n');
  }

  const screens = d.page.h / Math.max(1, d.viewport.h);
  lines.push(
    `${file} — a page${d.title ? ` titled ${q(d.title)}` : ''}, ${n(d.viewport.w)} wide and ${n(d.page.h)} tall (${screens.toFixed(1)} screens).`,
  );
  if (extras.filled !== undefined && extras.filled.length > 0) {
    const f = extras.filled;
    const missing = f.filter((x) => !x.found);
    lines.push(
      `Filled: ${
        f
          .filter((x) => x.found)
          .map((x) => `${q(x.field)} = ${x.value ?? ''}`)
          .join(', ') || 'nothing'
      }` +
        (missing.length > 0
          ? `; no field matches ${missing.map((x) => q(x.field)).join(', ')}`
          : '') +
        '.',
    );
  }
  if (extras.click !== undefined) {
    const c = extras.click;
    if (!c.found) lines.push(`Clicked ${q(c.target)}: nothing on the page matches it.`);
    else {
      const ch: string[] = [];
      if (c.before && c.after) {
        if (c.after.url !== c.before.url) ch.push(`the address changed to ${c.after.url}`);
        if (Math.abs(c.after.y - c.before.y) > 4)
          ch.push(`the page scrolled from ${n(c.before.y)} to ${n(c.after.y)} px`);
        if (c.after.dialogs > 0)
          ch.push(`${c.after.dialogs} dialog${c.after.dialogs === 1 ? '' : 's'} open`);
        if (Math.abs(c.after.visible - c.before.visible) > 20)
          ch.push(
            `the visible text went from ${n(c.before.visible)} to ${n(c.after.visible)} characters`,
          );
      }
      lines.push(
        `Clicked ${c.label ? q(c.label) : q(c.target)}: ${ch.length > 0 ? ch.join('; ') : 'nothing visible changed'}.`,
      );
    }
  }
  if (extras.changed !== undefined && (extras.filled !== undefined || extras.click !== undefined)) {
    lines.push(
      extras.changed.length === 0
        ? 'Now reads: no text on the page changed.'
        : `Now reads (text that changed): ${extras.changed.slice(0, 8).map(q).join(', ')}${extras.changed.length > 8 ? `, …and ${extras.changed.length - 8} more` : ''}.`,
    );
  }
  const probs = pageProblems(d, errors);
  lines.push(probs.length === 0 ? 'Problems: none found.' : `Problems (${probs.length}):`);
  lines.push(...probs.map((x, i) => `  ${i + 1}. ${x}`));
  if (d.blocks.length > 0) {
    lines.push('Top to bottom:');
    for (const b of d.blocks.slice(0, 12)) {
      lines.push(
        `  ${n(b.y)}–${n(b.y + b.h)} ${b.el}${b.bg ? ` (${b.bg})` : ''}${b.heading ? ` ${q(b.heading)}` : ''}${b.text && b.text !== b.heading ? ` — ${b.text}` : ''}`,
      );
    }
    if (d.blockCount > 12) lines.push(`  …and ${d.blockCount - 12} more blocks`);
  }
  if (d.headings.length > 0)
    lines.push(
      `Headings: ${d.headings
        .slice(0, 10)
        .map((h) => `${h.tag} ${q(h.text)}`)
        .join(', ')}.`,
    );
  if (d.controls.length > 0)
    lines.push(
      `Controls (${d.controls.length}): ${d.controls
        .slice(0, 10)
        .map((c) => `${c.tag} ${q(c.text)}${c.href && c.tag === 'a' ? ` → ${c.href}` : ''}`)
        .join(', ')}.`,
    );
  const sizes = Object.entries(d.text.sizes)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([s, c]) => `${s}px×${c}`)
    .join(' ');
  lines.push(`Type: ${d.fonts.join(', ') || 'default'}; sizes ${sizes || 'none'}.`);
  lines.push(
    `Colours: text ${d.colours.text.join(' ') || '—'}; backgrounds ${d.colours.backgrounds.join(' ') || '—'}.`,
  );
  const tells = d.tells ?? [];
  if (tells.length > 0) {
    lines.push(`Looks generated (${tells.length}) — what a designer would call machine-made:`);
    tells.forEach((x, i) => {
      lines.push(
        `  ${i + 1}. ${x.part}: ${x.what}. Ways out: ${TELL_FIXES[x.kind] ?? 'change it'}.`,
      );
    });
  }
  const g = d.design;
  if (g !== undefined) {
    const facts: string[] = [];
    if (g.bodyPx > 0)
      facts.push(
        `body text ${g.bodyPx}px, largest ${g.maxPx}px (${g.scale}× — ${g.scale < 2 ? 'little contrast between headings and text' : g.scale > 5 ? 'a very large jump' : 'clear hierarchy'}), ${g.sizeCount} sizes in use`,
      );
    if (g.firstBlock)
      facts.push(`the first block (${g.firstBlock}) fills ${g.firstScreen}% of the first screen`);
    if (d.blocks.length > 1)
      facts.push(
        `${g.distinctBgs} section background${g.distinctBgs === 1 ? '' : 's'}${g.sameBgNeighbours > 0 ? `, ${g.sameBgNeighbours} pair${g.sameBgNeighbours === 1 ? '' : 's'} of neighbouring sections share one` : ''}`,
      );
    if (g.paragraphs > 0)
      facts.push(
        `paragraph lines about ${g.avgLine} characters${g.longLines > 0 ? ` (${g.longLines} run past 95)` : ''}`,
      );
    facts.push(
      `${g.visuals} picture${g.visuals === 1 ? '' : 's'}, drawing${g.visuals === 1 ? '' : 's'} or background image${g.visuals === 1 ? '' : 's'}`,
    );
    lines.push(`Design: ${facts.join('; ')}.`);
  }
  const extra = [
    d.images.count ? `${d.images.count} picture${d.images.count === 1 ? '' : 's'}` : '',
    d.forms ? `${d.forms} form${d.forms === 1 ? '' : 's'}` : '',
    d.canvas ? `${d.canvas} canvas` : '',
    d.video ? `${d.video} video` : '',
    d.animations ? `${d.animations} running animation${d.animations === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  if (extra.length > 0) lines.push(`Also: ${extra.join(', ')}.`);
  return lines.join('\n');
}
