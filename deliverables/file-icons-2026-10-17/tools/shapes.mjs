// The design language's three shapes (design/language/project/README.md "Three tiles"):
// the mark's square (corner = 28% of the side), the dot it rounds into, the pill it
// stretches into. Every drawn family builds from these.
const n = (v) => Math.round(v * 100) / 100;
export const tile = (x, y, w, h, cls, r) =>
  `<rect class="${cls}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r ?? Math.min(w, h) * 0.28)}"/>`;
export const pill = (x, y, w, h, cls) => tile(x, y, w, h, cls, h / 2);
export const vpill = (cx, cy, w, h, cls) => tile(cx - w / 2, cy - h / 2, w, h, cls, w / 2);
export const dot = (cx, cy, r, cls) => `<circle class="${cls}" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"/>`;
export const poly = (pts, cls) => `<polygon class="${cls}" points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}"/>`;
export const p = (d, cls) => `<path class="${cls}" d="${d}"/>`;
/** A tile turned 45 degrees: the design language's hill. */
export const hill = (cx, cy, s, cls) =>
  `<rect class="${cls}" x="${n(cx - s / 2)}" y="${n(cy - s / 2)}" width="${n(s)}" height="${n(s)}" rx="${n(s * 0.28)}" transform="rotate(45 ${n(cx)} ${n(cy)})"/>`;

let uid = 0;
export const id = (prefix) => `${prefix}${++uid}`;
