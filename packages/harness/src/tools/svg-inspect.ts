/**
 * AN SVG WRITTEN BY HAND IS CHECKED, NOT REFUSED.
 *
 * The user (2026-11-29): "writing svgs by hand is outright denied rather than
 * for example having them converted to diagram tool or inspected for text
 * overlap or such and warnings and notices returned." SEEN the day before: asked
 * to "visualize the threat model", the model wrote a 1200×850 SVG; it was
 * refused toward the diagram tool, and the next four minutes went into shell
 * quoting of Mermaid before anything existed.
 *
 * So the write goes through, and the result carries what is wrong with it as it
 * will RENDER, measured from the markup: labels on top of each other, a label
 * wider than the box it sits in, text off the canvas, tags left open, an `&` that
 * stops the file rendering at all. A diagram or a maths figure also gets a
 * one-line pointer to the tool that lays such things out — a notice, not a wall.
 *
 * The measuring is an estimate — glyph widths are not known here — so it reports
 * only clear cases (an overlap of a quarter of the smaller label, a label 4 px or
 * more past its box's edge), and says it is an estimate.
 */

export type SvgIssueKind =
  | 'unclosed'
  | 'ampersand'
  | 'no-size'
  | 'overlap'
  | 'out-of-box'
  | 'off-canvas'
  | 'black-fill';

export interface SvgIssue {
  kind: SvgIssueKind;
  text: string;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Label extends Box {
  text: string;
  /** Where the label is anchored (its x, y), to find the box it sits in. */
  ax: number;
  ay: number;
}

interface Frame {
  name: string;
  tx: number;
  ty: number;
  /** A transform this cannot follow (scale, rotate, matrix): skip geometry. */
  lost: boolean;
  fontSize: number;
  bold: boolean;
  anchor: 'start' | 'middle' | 'end';
  middle: boolean;
  /** A fill is set on this element or inherited (else a shape renders black). */
  fill: boolean;
}

const TAG =
  /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
/* Elements that never have children (or whose content is not geometry). */
const VOID = new Set([
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'use',
  'image',
  'stop',
]);

function attrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(ATTR)) {
    const k = m[1];
    if (k === undefined) continue;
    out[k.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return out;
}

function num(v: string | undefined): number | null {
  if (v === undefined) return null;
  const m = /^\s*(-?\d*\.?\d+(?:e-?\d+)?)\s*(px)?\s*(?:[\s,]|$)/i.exec(v);
  return m === null ? null : Number(m[1]);
}

/** `font-size: 14px` and the like out of a style attribute or a CSS rule body. */
function styleProps(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of css.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
}

/** Class rules from <style> blocks: `.title { font-size: 22px; … }`. */
function classRules(markup: string): Map<string, Record<string, string>> {
  const rules = new Map<string, Record<string, string>>();
  for (const block of markup.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = (block[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const r of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const props = styleProps(r[2] ?? '');
      for (const sel of (r[1] ?? '').split(',')) {
        const m = /^\s*(?:text|tspan|g)?\.([\w-]+)\s*$/.exec(sel);
        if (m?.[1] !== undefined) rules.set(m[1], { ...(rules.get(m[1]) ?? {}), ...props });
      }
    }
  }
  return rules;
}

function translateOf(t: string | undefined): { x: number; y: number } | null | 'lost' {
  if (t === undefined || t.trim() === '') return null;
  const m = /^\s*translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)\s*$/.exec(t);
  if (m === null) return 'lost';
  return { x: Number(m[1]), y: Number(m[2] ?? 0) };
}

/** Rough advance of a run of text: wide letters and capitals count for more. */
function textWidth(s: string, size: number, bold: boolean): number {
  let em = 0;
  for (const ch of s) {
    if (ch === ' ') em += 0.28;
    else if (/[iljt.,:;'!|]/.test(ch)) em += 0.3;
    else if (/[mwMW@]/.test(ch)) em += 0.85;
    else if (/[A-Z0-9]/.test(ch)) em += 0.64;
    else em += 0.52;
  }
  return em * size * (bold ? 1.06 : 1);
}

const decode = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#\d+;|&#x[\da-f]+;/gi, 'x')
    .replace(/&amp;/g, '&');

const area = (b: Box): number => (b.x1 - b.x0) * (b.y1 - b.y0);
const r0 = (n: number): number => Math.round(n);
const quote = (s: string): string => `"${s.length > 40 ? `${s.slice(0, 38)}…` : s}"`;

/** What is wrong with this SVG as it will render — clear cases only. */
export function inspectSvg(markup: string): SvgIssue[] {
  const issues: SvgIssue[] = [];
  if (!/<svg[\s>]/i.test(markup)) return issues;

  /* An `&` that is not an entity stops an SVG file rendering at all. */
  const plain = markup.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const stray = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.exec(plain);
  if (stray !== null) {
    const at = plain.slice(Math.max(0, stray.index - 20), stray.index + 20).replace(/\s+/g, ' ');
    issues.push({
      kind: 'ampersand',
      text: `An unescaped "&" (…${at.trim()}…) makes the file invalid XML: it will not render at all. Write it as &amp;.`,
    });
  }

  const rules = classRules(markup);
  const body = markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');

  const stack: Frame[] = [];
  const open: string[] = [];
  const mismatched: string[] = [];
  const skipped: string[] = [];
  let canvas: Box | null = null;
  let sized = false;
  const rects: Box[] = [];
  const black: Box[] = [];
  /* `rect { fill: … }` in a <style> fills every rect. */
  const rectRuled = /(?:^|[}\s,])rect\s*\{[^}]*\bfill\s*:/i.test(
    [...markup.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1] ?? '').join('\n'),
  );
  const labels: Label[] = [];
  /* The text element being read: its lines, each a run with a position. */
  let text: {
    frame: Frame;
    lines: Array<{
      x: number;
      y: number;
      s: string;
      size: number;
      bold: boolean;
      anchor: Frame['anchor'];
    }>;
    x: number;
    y: number;
  } | null = null;

  const presentation = (
    a: Record<string, string>,
    parent: Frame | undefined,
    name: string,
  ): Frame => {
    const fromClass: Record<string, string> = {};
    for (const c of (a.class ?? '').split(/\s+/)) Object.assign(fromClass, rules.get(c) ?? {});
    const style = { ...fromClass, ...styleProps(a.style ?? '') };
    const size = num(a['font-size']) ?? num(style['font-size']) ?? parent?.fontSize ?? 16;
    const weight = a['font-weight'] ?? style['font-weight'];
    const anchorRaw = a['text-anchor'] ?? style['text-anchor'];
    const baseline = a['dominant-baseline'] ?? style['dominant-baseline'] ?? '';
    const t = translateOf(a.transform);
    return {
      name,
      tx: (parent?.tx ?? 0) + (t !== null && t !== 'lost' ? t.x : 0),
      ty: (parent?.ty ?? 0) + (t !== null && t !== 'lost' ? t.y : 0),
      lost: (parent?.lost ?? false) || t === 'lost',
      fontSize: size,
      bold: weight === undefined ? (parent?.bold ?? false) : /bold|[6-9]00/.test(weight),
      anchor:
        anchorRaw === 'middle' || anchorRaw === 'end' || anchorRaw === 'start'
          ? anchorRaw
          : (parent?.anchor ?? 'start'),
      middle: baseline === '' ? (parent?.middle ?? false) : /middle|central/.test(baseline),
      fill: (parent?.fill ?? false) || a.fill !== undefined || style.fill !== undefined,
    };
  };

  let last = 0;
  const flushText = (chunk: string): void => {
    if (text === null) return;
    const s = decode(chunk.replace(/\s+/g, ' '));
    if (s.trim() === '') return;
    const line = text.lines.at(-1);
    if (line !== undefined) line.s += s;
  };

  for (const m of body.matchAll(TAG)) {
    flushText(body.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const closing = m[1] === '/';
    const name = (m[2] ?? '').toLowerCase();
    const selfClosing = m[4] === '/';
    const a = attrs(m[3] ?? '');

    if (closing) {
      const top = open.lastIndexOf(name);
      if (top < 0) mismatched.push(name);
      else {
        // whatever was opened inside it and not closed before it closed
        skipped.push(...open.slice(top + 1));
        open.length = top;
        stack.length = top;
      }
      if (name === 'text' && text !== null) {
        for (const l of text.lines) {
          const label = l.s.trim();
          if (label === '' || text.frame.lost) continue;
          const w = textWidth(label, l.size, l.bold);
          const x0 = l.anchor === 'middle' ? l.x - w / 2 : l.anchor === 'end' ? l.x - w : l.x;
          const y0 = text.frame.middle ? l.y - l.size * 0.5 : l.y - l.size * 0.78;
          labels.push({
            text: label,
            x0,
            x1: x0 + w,
            y0,
            y1: y0 + l.size,
            ax: l.x,
            ay: l.y - l.size * 0.3,
          });
        }
        text = null;
      }
      continue;
    }

    const parent = stack.at(-1);
    const frame = presentation(a, parent, name);

    if (name === 'svg' && canvas === null) {
      const vb = (a.viewbox ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const w = num(a.width);
      const h = num(a.height);
      if (vb.length === 4 && vb.every((n) => Number.isFinite(n)) && (vb[2] ?? 0) > 0) {
        const [x, y, vw, vh] = vb as [number, number, number, number];
        canvas = { x0: x, y0: y, x1: x + vw, y1: y + vh };
        sized = true;
      } else if (w !== null && h !== null) {
        canvas = { x0: 0, y0: 0, x1: w, y1: h };
        sized = true;
      }
    }
    if (name === 'rect' && !frame.lost) {
      const x = (num(a.x) ?? 0) + frame.tx;
      const y = (num(a.y) ?? 0) + frame.ty;
      const w = num(a.width);
      const h = num(a.height);
      if (w !== null && h !== null && w > 0 && h > 0) {
        rects.push({ x0: x, y0: y, x1: x + w, y1: y + h });
        if (!frame.fill && !rectRuled) black.push({ x0: x, y0: y, x1: x + w, y1: y + h });
      }
    }
    if (name === 'text') {
      const x = (num(a.x) ?? 0) + frame.tx;
      const y = (num(a.y) ?? 0) + frame.ty + (num(a.dy) ?? 0);
      text = {
        frame,
        x,
        y,
        lines: [{ x, y, s: '', size: frame.fontSize, bold: frame.bold, anchor: frame.anchor }],
      };
    }
    if (name === 'tspan' && text !== null) {
      const dyRaw = a.dy;
      const dy =
        dyRaw === undefined
          ? 0
          : /em\s*$/.test(dyRaw)
            ? Number.parseFloat(dyRaw) * frame.fontSize
            : (num(dyRaw) ?? 0);
      const hasX = num(a.x) !== null;
      const hasY = num(a.y) !== null;
      if (hasX || hasY || dy !== 0) {
        const prev = text.lines.at(-1);
        const x = hasX ? (num(a.x) ?? 0) + text.frame.tx : (prev?.x ?? text.x);
        const y = hasY ? (num(a.y) ?? 0) + text.frame.ty : (prev?.y ?? text.y) + dy;
        text.lines.push({
          x,
          y,
          s: '',
          size: frame.fontSize,
          bold: frame.bold,
          anchor: frame.anchor,
        });
      }
    }
    if (!selfClosing && !VOID.has(name)) {
      open.push(name);
      stack.push(frame);
    }
  }

  const unclosed = [...skipped, ...open].filter((n) => n !== 'tspan');
  if (unclosed.length > 0 || mismatched.length > 0) {
    const parts: string[] = [];
    if (unclosed.length > 0)
      parts.push(`never closed: ${[...new Set(unclosed)].map((n) => `<${n}>`).join(', ')}`);
    if (mismatched.length > 0)
      parts.push(
        `closed but never opened: ${[...new Set(mismatched)].map((n) => `</${n}>`).join(', ')}`,
      );
    issues.push({
      kind: 'unclosed',
      text: `Tags out of balance (${parts.join('; ')}): the file may not render, or render cut off.`,
    });
  }
  if (!sized) {
    issues.push({
      kind: 'no-size',
      text: 'The <svg> has no viewBox and no width and height: it renders at 300×150 and crops the rest. Give it a viewBox="0 0 W H".',
    });
  }

  /* Backgrounds (a rect covering most of the canvas) are not a label's box. */
  const boxes = canvas === null ? rects : rects.filter((r) => area(r) < 0.6 * area(canvas as Box));

  const overlaps: string[] = [];
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i] as Label;
      const b = labels[j] as Label;
      // Overlapping by 6 px or more across, on lines that share most of a line's height.
      const across = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const down = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (across >= 6 && down >= 0.4 * Math.min(a.y1 - a.y0, b.y1 - b.y0)) {
        overlaps.push(
          `${quote(a.text)} and ${quote(b.text)} near (${r0((a.x0 + a.x1) / 2)}, ${r0(a.y1)})`,
        );
      }
    }
  }
  if (overlaps.length > 0) {
    issues.push({
      kind: 'overlap',
      text: `${overlaps.length === 1 ? 'Two labels overlap' : `${overlaps.length} pairs of labels overlap`}: ${overlaps.slice(0, 4).join('; ')}${overlaps.length > 4 ? `; and ${overlaps.length - 4} more` : ''}.`,
    });
  }

  const outOfBox: string[] = [];
  for (const l of labels) {
    const home = boxes
      .filter((r) => l.ax >= r.x0 && l.ax <= r.x1 && l.ay >= r.y0 && l.ay <= r.y1)
      .sort((p, q) => area(p) - area(q))[0];
    if (home === undefined) continue;
    const past = Math.max(home.x0 - l.x0, l.x1 - home.x1);
    if (past >= Math.max(6, 0.03 * (l.x1 - l.x0))) {
      outOfBox.push(
        `${quote(l.text)} is ~${r0(l.x1 - l.x0)} wide in a ${r0(home.x1 - home.x0)}-wide box at (${r0(home.x0)}, ${r0(home.y0)})`,
      );
    }
  }
  if (outOfBox.length > 0) {
    issues.push({
      kind: 'out-of-box',
      text: `${outOfBox.length === 1 ? 'A label runs' : `${outOfBox.length} labels run`} past the edge of ${outOfBox.length === 1 ? 'its box' : 'their boxes'}: ${outOfBox.slice(0, 4).join('; ')}${outOfBox.length > 4 ? `; and ${outOfBox.length - 4} more` : ''}. Widen the box, shorten the label, or break it into lines.`,
    });
  }

  /* A shape with no fill anywhere renders solid black — the usual cause is a
     class that was never defined, or a fill left off (SEEN: a section panel). */
  const bigBlack = black.filter((b) => canvas === null || area(b) >= 0.03 * area(canvas as Box));
  if (bigBlack.length > 0) {
    issues.push({
      kind: 'black-fill',
      text: `${bigBlack.length === 1 ? 'A rect has' : `${bigBlack.length} rects have`} no fill set (no fill attribute, style or class rule), so ${bigBlack.length === 1 ? 'it renders' : 'they render'} solid black: ${bigBlack
        .slice(0, 3)
        .map((b) => `${r0(b.x1 - b.x0)}×${r0(b.y1 - b.y0)} at (${r0(b.x0)}, ${r0(b.y0)})`)
        .join(
          '; ',
        )}. Give ${bigBlack.length === 1 ? 'it' : 'each'} a fill (fill="none" for an outline).`,
    });
  }

  if (canvas !== null) {
    const c = canvas;
    const off = labels.filter(
      (l) => l.x0 < c.x0 - 2 || l.x1 > c.x1 + 2 || l.y0 < c.y0 - 2 || l.y1 > c.y1 + 2,
    );
    if (off.length > 0) {
      issues.push({
        kind: 'off-canvas',
        text: `${off.length === 1 ? 'A label is' : `${off.length} labels are`} cut off by the edge of the ${r0(c.x1 - c.x0)}×${r0(c.y1 - c.y0)} canvas: ${off
          .slice(0, 4)
          .map((l) => quote(l.text))
          .join(', ')}${off.length > 4 ? ` and ${off.length - 4} more` : ''}.`,
      });
    }
  }
  return issues;
}

/** The drawn <svg> blocks inside a page or component (for the inline case). */
export function inlineSvgBlocks(content: string): string[] {
  return [...content.matchAll(/<svg[\s>][\s\S]*?<\/svg>/gi)].map((m) => m[0]);
}

/**
 * The note a write's result carries: what the check found, and (for a diagram
 * or a maths figure) the tool that lays one out. Null when there is nothing to
 * say.
 */
export function svgCheckNote(opts: {
  path: string;
  issues: readonly SvgIssue[];
  route: 'diagram' | 'math' | 'chart' | null;
  /** How the model shows a file: `coordinate present <path>` or the present tool. */
  cli: boolean;
  inline?: boolean;
}): string | null {
  const present = opts.cli ? `\`coordinate present ${opts.path}\`` : `present ${opts.path}`;
  const pointer =
    opts.route === 'diagram'
      ? opts.cli
        ? `This is a diagram drawn by hand. If the labels keep fighting the boxes, the diagram tool lays boxes, arrows and labels out for you from Mermaid (\`diagram --help\`); otherwise keep this one and fix it.`
        : 'This is a diagram drawn by hand. If the labels keep fighting the boxes, the diagram tool lays boxes, arrows and labels out for you from Mermaid; otherwise keep this one and fix it.'
      : opts.route === 'math'
        ? `This is a maths or physics figure drawn by hand. The math command draws one with its labels placed so none overlap and the steps tied to it${opts.cli ? ' (`math --help`)' : ''}; otherwise keep this one and fix it.`
        : opts.route === 'chart'
          ? `This is a chart drawn by hand. The chart tool draws an interactive one (values on hover, a table view) from the labels and numbers${opts.cli ? ' (`chart --help`)' : ''}; otherwise keep this one and fix it.`
          : null;
  const where = opts.inline === true ? `the SVG drawn inline in ${opts.path}` : opts.path;
  if (opts.issues.length === 0) {
    return pointer === null
      ? null
      : `(Checked ${where}: nothing overlaps or runs off. ${pointer} Then ${present} to look at it.)`;
  }
  return [
    `Checked ${where} as it will render (an estimate from the markup — glyph widths are approximate):`,
    ...opts.issues.map((i) => `- ${i.text}`),
    `Fix ${opts.issues.length === 1 ? 'it' : 'these'} with an edit, then ${present} and look at it.${pointer === null ? '' : ` ${pointer}`}`,
  ].join('\n');
}
