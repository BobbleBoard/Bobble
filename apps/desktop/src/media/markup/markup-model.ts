/**
 * QUICK MARKUP: what a mark is, and how marks land on the picture's own pixels.
 *
 * The user (2026-11-23): quick markup on every picture, and Markup and Comment merged
 * into one tool in the viewer's rail (the reference: a pen / text / shape toolbar and
 * numbered comment pins). A mark is kept in the picture's natural pixels, so the
 * overlay draws it at any size the stage shows the picture, and flattening it onto the
 * picture is the same geometry on a canvas.
 */

export type MarkTool = 'pen' | 'box' | 'arrow' | 'text' | 'note';
export type Point = readonly [number, number];

/** A line's own weight in the picture's pixels (the sketch pad's slider); absent: strokeFor. */
type Weighted = { readonly w?: number };

export type Mark =
  | ({ readonly kind: 'pen'; readonly color: string; readonly points: readonly Point[] } & Weighted)
  | ({
      readonly kind: 'box';
      readonly color: string;
      readonly a: Point;
      readonly b: Point;
    } & Weighted)
  | ({
      readonly kind: 'arrow';
      readonly color: string;
      readonly a: Point;
      readonly b: Point;
    } & Weighted)
  | { readonly kind: 'text'; readonly color: string; readonly at: Point; readonly text: string }
  /** A numbered comment pin: its words live in the notes list beside the picture. */
  | { readonly kind: 'note'; readonly at: Point; readonly n: number; readonly text: string };

/** The three inks: red, yellow, the app's blue. Loud on most pictures, each other apart. */
export const MARK_COLORS = ['#ff3b30', '#ffcc00', '#4152f5'] as const;

/** Line weight in the picture's pixels: visible on a 4K picture, not a smear on a small one. */
export function strokeFor(width: number, height: number): number {
  return Math.max(2, Math.round(Math.max(width, height) / 220));
}

/** Text size in the picture's pixels. */
export function fontFor(width: number, height: number): number {
  return Math.max(12, Math.round(Math.max(width, height) / 32));
}

/** A pin's radius in the picture's pixels. */
export function pinFor(width: number, height: number): number {
  return Math.max(9, Math.round(Math.max(width, height) / 55));
}

/** The arrowhead's two barbs for a shaft a→b. */
export function arrowHead(a: Point, b: Point, size: number): [Point, Point] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const spread = Math.PI / 7;
  return [
    [b[0] - size * Math.cos(ang - spread), b[1] - size * Math.sin(ang - spread)],
    [b[0] - size * Math.cos(ang + spread), b[1] - size * Math.sin(ang + spread)],
  ];
}

/** The SVG path of a freehand line. */
export function penPath(points: readonly Point[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  return `M${(first as Point)[0]} ${(first as Point)[1]}${rest.map((p) => ` L${p[0]} ${p[1]}`).join('')}`;
}

/** The next free pin number. */
export function nextNote(marks: readonly Mark[]): number {
  return marks.reduce((n, m) => (m.kind === 'note' ? Math.max(n, m.n) : n), 0) + 1;
}

/** The notes, numbered, as lines for the chat: "1. make the sky darker". Empty ones are left out. */
export function notesText(marks: readonly Mark[]): string {
  return marks
    .filter((m): m is Extract<Mark, { kind: 'note' }> => m.kind === 'note')
    .filter((m) => m.text.trim() !== '')
    .sort((a, b) => a.n - b.n)
    .map((m) => `${m.n}. ${m.text.trim()}`)
    .join('\n');
}

/** Draw every mark onto a 2D context sized to the picture's natural pixels. */
export function drawMarks(
  ctx: CanvasRenderingContext2D,
  marks: readonly Mark[],
  width: number,
  height: number,
): void {
  const stroke = strokeFor(width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const m of marks) {
    if (m.kind === 'pen') {
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.w ?? stroke;
      ctx.beginPath();
      for (const [i, p] of m.points.entries()) {
        if (i === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    } else if (m.kind === 'box') {
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.w ?? stroke;
      const x = Math.min(m.a[0], m.b[0]);
      const y = Math.min(m.a[1], m.b[1]);
      ctx.strokeRect(x, y, Math.abs(m.b[0] - m.a[0]), Math.abs(m.b[1] - m.a[1]));
    } else if (m.kind === 'arrow') {
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.w ?? stroke;
      const [l, r] = arrowHead(m.a, m.b, (m.w ?? stroke) * 5);
      ctx.beginPath();
      ctx.moveTo(m.a[0], m.a[1]);
      ctx.lineTo(m.b[0], m.b[1]);
      ctx.moveTo(l[0], l[1]);
      ctx.lineTo(m.b[0], m.b[1]);
      ctx.lineTo(r[0], r[1]);
      ctx.stroke();
    } else if (m.kind === 'text') {
      const size = fontFor(width, height);
      ctx.font = `600 ${size}px -apple-system, system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, size / 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.strokeText(m.text, m.at[0], m.at[1]);
      ctx.fillStyle = m.color;
      ctx.fillText(m.text, m.at[0], m.at[1]);
    } else {
      const r = pinFor(width, height);
      ctx.fillStyle = '#4152f5';
      ctx.beginPath();
      ctx.arc(m.at[0], m.at[1], r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(2, r / 5);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(r * 1.15)}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(m.n), m.at[0], m.at[1] + r * 0.05);
      ctx.textAlign = 'start';
    }
  }
}
