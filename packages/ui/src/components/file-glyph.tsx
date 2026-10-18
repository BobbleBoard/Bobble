/**
 * THE FILE GLYPH. Until 2026-10-17 a page with its extension written on it in
 * strokes; now a page with a mark of its content (see below). The stroked
 * alphabet stays exported for anything that still sets a label.
 *
 * The user (2026-09-20): "all files with specific types [use this icon] … replace
 * XML text based on file type procedurally, e.g. WAV". So the letters are not
 * text: each is a stroked letterform on the same 24-grid as the page, five
 * units tall on the baseline at 19, set from a small alphabet and laid out
 * to the right edge the way the Hugeicons file icons are — the page's own
 * right edge steps back when the label is wide (WAV's page is a unit
 * narrower than XML's).
 *
 * The letterforms come from those icons where they exist (A C D F G H I J L
 * M N O P R S T V W X Z 3 4 7 — Hugeicons, MIT) and are drawn here in the
 * same idiom where they do not (B E K Q U Y and the other digits): round
 * corners of radius ~1, stems of 5, bowls that meet the stem at mid-height.
 */
import { clsx } from 'clsx';
import type { CSSProperties, SVGProps } from 'react';

/** A letter: its path with the left edge at x=0, and its advance width. */
interface Letter {
  readonly w: number;
  readonly d: string;
}

/**
 * Shift (and optionally squeeze) the x of every coordinate in an absolute
 * path (M L H V C Z only — everything in this file). y is untouched.
 */
export function shiftPath(d: string, dx: number, sx = 1): string {
  const out: string[] = [];
  const re = /([MLHVCZ])([^MLHVCZ]*)/g;
  for (const m of d.matchAll(re)) {
    const cmd = m[1] as string;
    const nums = (m[2] ?? '')
      .trim()
      .split(/[\s,]+/)
      .filter((t) => t.length > 0)
      .map(Number);
    if (cmd === 'Z') {
      out.push('Z');
      continue;
    }
    const fmt = (n: number) => String(Math.round(n * 1000) / 1000);
    if (cmd === 'H') {
      out.push(`H${nums.map((x) => fmt(x * sx + dx)).join(' ')}`);
    } else if (cmd === 'V') {
      out.push(`V${nums.map(fmt).join(' ')}`);
    } else {
      // M, L, C: x y pairs
      const parts: string[] = [];
      for (let i = 0; i < nums.length; i += 2) {
        parts.push(`${fmt((nums[i] as number) * sx + dx)} ${fmt(nums[i + 1] as number)}`);
      }
      out.push(`${cmd}${parts.join(' ')}`);
    }
  }
  return out.join('');
}

const L = (w: number, d: string): Letter => ({ w, d });

/** The alphabet, each letter's left edge at 0, baseline 19, cap height 14. */
export const LETTERS: Readonly<Record<string, Letter>> = {
  A: L(4, 'M0 19L1.75 14H2.25L4 19M1 17.5H3'),
  B: L(
    3,
    'M0 14V19M0 14H1.75C2.4404 14 3 14.5596 3 15.25C3 15.9404 2.4404 16.5 1.75 16.5H0M0 16.5H1.75C2.4404 16.5 3 17.0596 3 17.75C3 18.4404 2.4404 19 1.75 19H0',
  ),
  C: L(
    3.3,
    'M3.2941 15.0163C3.2485 14.0244 2.57068 14 1.65122 14C0.23483 14 0 14.3384 0 15.6667V17.3333C0 18.6616 0.23483 19 1.65122 19C2.57068 19 3.2485 18.9756 3.2941 17.9837',
  ),
  D: L(3, 'M0 14H1.2857C2.2325 14 3 14.7462 3 15.6667V17.3333C3 18.2538 2.2325 19 1.2857 19H0V14Z'),
  E: L(2.5, 'M2.5 14H1C0.4477 14 0 14.4477 0 15V18C0 18.5523 0.4477 19 1 19H2.5M0 16.5H2'),
  F: L(3, 'M3 14H1C0.4477 14 0 14.4477 0 15V16.5M0 16.5V19M0 16.5H2.5'),
  G: L(
    3,
    'M3 15C3 14.4477 2.5523 14 2 14H1C0.4477 14 0 14.4477 0 15V18C0 18.5523 0.4477 19 1 19H2C2.5523 19 3 18.5523 3 18V17H2',
  ),
  H: L(3, 'M0 14V16.5M0 19V16.5M0 16.5H3M3 16.5V19M3 16.5V14'),
  I: L(0, 'M0 14V19'),
  J: L(3.5, 'M3.5 14V17.25C3.5 18.2165 2.7165 19 1.75 19H1.66667C0.74619 19 0 18.2538 0 17.3333'),
  K: L(3, 'M0 14V19M0 16.5L2.75 14M0 16.5L2.75 19'),
  L: L(2, 'M0 14V17C0 17.9428 0 18.4142 0.2929 18.7071C0.5858 19 1.0572 19 2 19'),
  M: L(4, 'M0 19V14L2 16.5L4 14V19'),
  N: L(3.5, 'M0 19V14L3.5 19V14'),
  O: L(
    3.3,
    'M1.6471 19C0.8707 19 0.4825 19 0.2412 18.7559C0 18.5118 0 18.119 0 17.3333V15.6667C0 14.881 0 14.4882 0.2412 14.2441C0.4825 14 0.8707 14 1.6471 14C2.4235 14 2.8117 14 3.053 14.2441C3.2942 14.4882 3.2942 14.881 3.2942 15.6667V17.3333C3.2942 18.119 3.2942 18.5118 3.053 18.7559C2.8117 19 2.4235 19 1.6471 19Z',
  ),
  P: L(3, 'M0 19V17M0 17V14H1.5C2.32843 14 3 14.6716 3 15.5C3 16.3284 2.32843 17 1.5 17H0Z'),
  Q: L(
    3.3,
    'M1.6471 19C0.8707 19 0.4825 19 0.2412 18.7559C0 18.5118 0 18.119 0 17.3333V15.6667C0 14.881 0 14.4882 0.2412 14.2441C0.4825 14 0.8707 14 1.6471 14C2.4235 14 2.8117 14 3.053 14.2441C3.2942 14.4882 3.2942 14.881 3.2942 15.6667V17.3333C3.2942 18.119 3.2942 18.5118 3.053 18.7559C2.8117 19 2.4235 19 1.6471 19ZM2.3 17.6L3.4 19.2',
  ),
  R: L(
    3,
    'M0 17V14H1.5C2.3284 14 3 14.6716 3 15.5C3 16.3284 2.3284 17 1.5 17M0 17V19M0 17H1.5M1.5 17L3 19',
  ),
  S: L(
    2.5,
    'M2.5 14H1C0.44771 14 0 14.4477 0 15V15.5C0 16.0523 0.44771 16.5 1 16.5H1.5C2.05228 16.5 2.5 16.9477 2.5 17.5V18C2.5 18.5523 2.05228 19 1.5 19H0',
  ),
  T: L(3, 'M0 14H1.5M1.5 14H3M1.5 14V19'),
  U: L(3, 'M0 14V17.5C0 18.3284 0.6716 19 1.5 19C2.3284 19 3 18.3284 3 17.5V14'),
  V: L(3.5, 'M0 14L1.75 19L3.5 14'),
  W: L(4, 'M0 14V19L2 16.5L4 19V14'),
  X: L(3, 'M0 14L1.5 16.5M1.5 16.5L3 19M1.5 16.5L3 14M1.5 16.5L0 19'),
  Y: L(3, 'M0 14L1.5 16.75M3 14L1.5 16.75M1.5 16.75V19'),
  Z: L(3, 'M3 19H0L3 14H0'),
  '0': L(
    3,
    'M1.5 19C0.7236 19 0.3354 19 0.0941 18.7559C0 18.5118 0 18.119 0 17.3333V15.6667C0 14.881 0 14.4882 0.0941 14.2441C0.3354 14 0.7236 14 1.5 14C2.2764 14 2.6646 14 2.9059 14.2441C3 14.4882 3 14.881 3 15.6667V17.3333C3 18.119 3 18.5118 2.9059 18.7559C2.6646 19 2.2764 19 1.5 19Z',
  ),
  '1': L(1.5, 'M0 15L1.5 14V19'),
  '2': L(
    3,
    'M0 15C0 14.4477 0.4477 14 1 14H2C2.5523 14 3 14.4477 3 15V15.5C3 15.95 2.8 16.35 2.45 16.65L0 19H3',
  ),
  '3': L(
    3,
    'M1.5477 16.5H2M2 16.5C2.5523 16.5 3 16.0523 3 15.5V15C3 14.4477 2.5523 14 2 14H1C0.4477 14 0 14.4477 0 15M2 16.5C2.5523 16.5 3 16.9477 3 17.5V17.75C3 18.4404 2.4404 19 1.75 19H1C0.4477 19 0 18.5523 0 18',
  ),
  '4': L(3, 'M0 14V15.5C0 16.0523 0.4477 16.5 1 16.5H3M3 16.5V14M3 16.5V19'),
  '5': L(3, 'M3 14H0V16.5H2C2.5523 16.5 3 16.9477 3 17.5V18C3 18.5523 2.5523 19 2 19H0'),
  '6': L(
    3,
    'M2.75 14H1.25C0.5596 14 0 14.5596 0 15.25V18C0 18.5523 0.4477 19 1 19H2C2.5523 19 3 18.5523 3 18V17.5C3 16.9477 2.5523 16.5 2 16.5H0',
  ),
  '7': L(3, 'M0 14H3L1 19'),
  '8': L(
    3,
    'M1.5 16.5C0.6716 16.5 0 15.9404 0 15.25C0 14.5596 0.6716 14 1.5 14C2.3284 14 3 14.5596 3 15.25C3 15.9404 2.3284 16.5 1.5 16.5ZM1.5 16.5C0.6716 16.5 0 17.0596 0 17.75C0 18.4404 0.6716 19 1.5 19C2.3284 19 3 18.4404 3 17.75C3 17.0596 2.3284 16.5 1.5 16.5Z',
  ),
  '9': L(
    3,
    'M0.25 19H1.75C2.4404 19 3 18.4404 3 17.75V15C3 14.4477 2.5523 14 2 14H1C0.4477 14 0 14.4477 0 15V15.5C0 16.0523 0.4477 16.5 1 16.5H3',
  ),
};

/**
 * The page (Hugeicons file outline) with its right edge at x=19 and its fold
 * at the top right; shifted left by a unit when the label is wide.
 */
const PAGE =
  'M19 11C19 10.1825 19 9.4306 18.8478 9.06306C18.6955 8.69552 18.4065 8.40649 17.8284 7.82843L13.0919 3.09188C12.593 2.593 12.3436 2.34355 12.0345 2.19575C11.9702 2.165 11.9044 2.13772 11.8372 2.11401C11.5141 2 11.1614 2 10.4558 2C7.21082 2 5.58831 2 4.48933 2.88607C4.26731 3.06508 4.06508 3.26731 3.88607 3.48933C3 4.58831 3 6.21082 3 9.45584V14C3 17.7712 3 19.6569 4.17157 20.8284C5.34315 22 7.22876 22 11 22H19M12 2.5V3C12 5.82843 12 7.24264 12.8787 8.12132C13.7574 9 15.1716 9 18 9H18.5';

/** The label a file's extension becomes: up to four glyphs the alphabet has. */
export function fileLabel(ext: string | undefined): string {
  return (ext ?? '')
    .replace(/^\./, '')
    .toUpperCase()
    .split('')
    .filter((c) => c in LETTERS)
    .slice(0, 4)
    .join('');
}

/**
 * Lay a label out: letters right-aligned near the page's lower-right corner,
 * a wider label starting further left, squeezed only when four wide letters
 * would not fit. Returns the letter paths in place and the page's shift.
 */
export function layoutLabel(label: string): { readonly letters: string[]; readonly page: string } {
  const glyphs = label.split('').map((c) => LETTERS[c] as Letter);
  if (glyphs.length === 0) return { letters: [], page: PAGE };
  let gap = glyphs.length >= 4 ? 1.75 : 2.25;
  let width = glyphs.reduce((n, g) => n + g.w, 0) + gap * (glyphs.length - 1);
  const MAX = 17.5;
  if (width > MAX) {
    gap = 1.25;
    width = glyphs.reduce((n, g) => n + g.w, 0) + gap * (glyphs.length - 1);
  }
  const sx = width > MAX ? MAX / width : 1;
  const laid = width * sx;
  const right = laid >= 14.5 ? 22 : 21;
  const start = right - laid;
  const letters: string[] = [];
  let x = start;
  for (const g of glyphs) {
    letters.push(shiftPath(g.d, x, sx));
    x += (g.w + gap) * sx;
  }
  const edge = start <= 6 ? 18 : 19;
  return { letters, page: shiftPath(PAGE, edge - 19) };
}

/*
 * THE PAGE WITH A MARK OF WHAT IS ON IT — the file glyph since 2026-10-17.
 *
 * The user, choosing from the round-2 candidates: "I actually like these on
 * their own better than C itself, after all they don't need the file format in
 * the icon". So the page carries a small ink drawing of its content (lines of
 * text, a grid, a chart, code brackets, hills and a sun…) and no letters; the
 * extension is already written beside every icon that has room for words.
 *
 * The sheet is today's page exactly ({@link PAGE}), closed at the lower right
 * where the letters used to break out — its own bottom-left corner mirrored
 * about the page's centre line, which is the Hugeicons file outline it was cut
 * from. The marks are drawn in a 16 × 10 box and placed in the open page below
 * the fold; the round-2 sheets measured every one of them clear of the
 * outline and the fold at 40, 20 and 16 px (deliverables/file-icons-2026-10-17).
 */

/** Today's page outline, closed. */
export const PAGE_SHEET =
  'M19 11C19 10.1825 19 9.4306 18.8478 9.06306C18.6955 8.69552 18.4065 8.40649 17.8284 7.82843L13.0919 3.09188C12.593 2.593 12.3436 2.34355 12.0345 2.19575C11.9702 2.165 11.9044 2.13772 11.8372 2.11401C11.5141 2 11.1614 2 10.4558 2C7.21082 2 5.58831 2 4.48933 2.88607C4.26731 3.06508 4.06508 3.26731 3.88607 3.48933C3 4.58831 3 6.21082 3 9.45584V14C3 17.7712 3 19.6569 4.17157 20.8284C5.34315 22 7.22876 22 11 22C14.77124 22 16.65685 22 17.82843 20.8284C19 19.6569 19 17.7712 19 14V11Z';

/** The fold. */
export const PAGE_FOLD =
  'M12 2.5V3C12 5.82843 12 7.24264 12.8787 8.12132C13.7574 9 15.1716 9 18 9H18.5';

/** What is drawn on the page. */
export type PageMark =
  | 'text'
  | 'markdown'
  | 'document'
  | 'pdf'
  | 'sheet'
  | 'table'
  | 'slides'
  | 'code'
  | 'data'
  | 'page'
  | 'vector'
  | 'image'
  | 'audio'
  | 'video'
  | 'model3d'
  | 'archive'
  | 'none';

/** Each mark in its 16 × 10 box (1px strokes, round caps — the glyph set's idiom). */
export const PAGE_MARKS: Readonly<Record<PageMark, string>> = {
  text: 'M0.5 1H15.5M0.5 5H15.5M0.5 9H10',
  markdown: 'M0.5 1H7.5M3.6 5H15.5M3.6 9H12M0.8 5H0.81M0.8 9H0.81',
  document: 'M3 0.6H13M3 2.1H13M0.5 5.6H15.5M0.5 9.1H15.5',
  pdf: 'M1.7 0.5H14.3C15 0.5 15.5 1 15.5 1.7V4.8C15.5 5.5 15 6 14.3 6H1.7C1 6 0.5 5.5 0.5 4.8V1.7C0.5 1 1 0.5 1.7 0.5ZM0.5 9.2H11',
  sheet:
    'M1.7 0.5H14.3C15 0.5 15.5 1 15.5 1.7V8.3C15.5 9 15 9.5 14.3 9.5H1.7C1 9.5 0.5 9 0.5 8.3V1.7C0.5 1 1 0.5 1.7 0.5ZM5.5 0.5V9.5M10.5 0.5V9.5M0.5 5H15.5',
  table: 'M0.5 1H4M6.5 1H10M12.5 1H15.5M0.5 5H4M6.5 5H10M12.5 5H15.5M0.5 9H4M6.5 9H10M12.5 9H15.5',
  slides: 'M0.5 9.5H15.5M3.5 7.5V4.5M8 7.5V1M12.5 7.5V3',
  code: 'M4.5 1L0.5 5L4.5 9M11.5 1L15.5 5L11.5 9M9.5 0.5L6.5 9.5',
  data: 'M5 0.5C3.6 0.5 3.4 1.2 3.4 2.4V3.6C3.4 4.5 2.9 5 1.8 5C2.9 5 3.4 5.5 3.4 6.4V7.6C3.4 8.8 3.6 9.5 5 9.5M11 0.5C12.4 0.5 12.6 1.2 12.6 2.4V3.6C12.6 4.5 13.1 5 14.2 5C13.1 5 12.6 5.5 12.6 6.4V7.6C12.6 8.8 12.4 9.5 11 9.5M8 5H8.01',
  page: 'M1.7 0.5H14.3C15 0.5 15.5 1 15.5 1.7V8.3C15.5 9 15 9.5 14.3 9.5H1.7C1 9.5 0.5 9 0.5 8.3V1.7C0.5 1 1 0.5 1.7 0.5ZM0.5 3.5H15.5M3 6.5H9',
  vector: 'M2 8.5C5 1.5 11 8.5 14 1.5M0.8 7.3H3.2V9.7H0.8ZM12.8 0.3H15.2V2.7H12.8Z',
  image:
    'M0.5 9.5L5.5 4L9 7.5L11.5 5.5L15.5 9.5ZM12.5 0.6A1.4 1.4 0 1 1 12.5 3.4A1.4 1.4 0 1 1 12.5 0.6Z',
  audio: 'M1 4V6M4 2.5V7.5M7 0.5V9.5M10 3V7M13 1.5V8.5M15.5 4V6',
  video: 'M5.5 1.2L12 5L5.5 8.8Z',
  model3d: 'M8 0.5L12.3 2.75V7.25L8 9.5L3.7 7.25V2.75ZM3.7 2.75L8 5L12.3 2.75M8 5V9.5',
  archive:
    'M6.5 0.5H8M8 2H9.5M6.5 3.5H8M8 5H9.5M7.3 6.5H8.7C9.1 6.5 9.5 6.9 9.5 7.3V8.7C9.5 9.1 9.1 9.5 8.7 9.5H7.3C6.9 9.5 6.5 9.1 6.5 8.7V7.3C6.5 6.9 6.9 6.5 7.3 6.5Z',
  none: '',
};

const MARK_BY_EXT: Readonly<Record<string, PageMark>> = (() => {
  const out: Record<string, PageMark> = {};
  const put = (mark: PageMark, exts: string) => {
    for (const e of exts.split(' ')) out[e] = mark;
  };
  put('text', 'txt log text rtf');
  put('markdown', 'md markdown mdx');
  put('document', 'docx doc odt pages');
  put('pdf', 'pdf');
  put('sheet', 'xlsx xlsm xls numbers ods');
  put('table', 'csv tsv');
  put('slides', 'pptx ppt key odp');
  put(
    'code',
    'py ts tsx js jsx mjs cjs css scss sh zsh bash rb go rs c h cpp hpp java swift kt gd sql lua php',
  );
  put('data', 'json jsonl yaml yml toml xml ini env');
  put('page', 'html htm');
  put('vector', 'svg');
  put('image', 'png jpg jpeg gif webp bmp tif tiff heic avif');
  put('audio', 'mp3 wav flac ogg m4a aac aiff');
  put('video', 'mp4 mov webm mkv avi m4v');
  put('model3d', 'glb gltf obj stl fbx ply usdz');
  put('archive', 'zip tar gz tgz 7z rar dmg');
  return out;
})();

/** The mark for an extension (with or without its dot); a blank page when unknown. */
export function pageMarkFor(ext: string | undefined): PageMark {
  return MARK_BY_EXT[(ext ?? '').replace(/^\./, '').toLowerCase()] ?? 'none';
}

/**
 * Where the mark sits, in the page's grid: the open page below the fold, one
 * padding clear of the outline and the fold (the round-2 C geometry at 20px).
 */
const MARK_TRANSFORM = 'translate(5.2 11.215) scale(0.725)';

export interface FileGlyphProps extends SVGProps<SVGSVGElement> {
  /** The extension, with or without its dot. */
  readonly ext?: string;
  readonly size?: number;
  /**
   * Draw a second sheet behind the page, hidden at rest — the file card fans it
   * out on hover (present-card.css). Off everywhere a glyph is only a label.
   */
  readonly stack?: boolean;
}

/** A page with a small drawing of what is on it; a blank page when unknown. */
export function FileGlyph({
  ext,
  size = 16,
  stack = false,
  className,
  style,
  ...rest
}: FileGlyphProps) {
  const mark = pageMarkFor(ext);
  const d = PAGE_MARKS[mark];
  return (
    <svg
      width={size}
      height={size}
      style={{ ...style, '--pd-icon-base': size } as CSSProperties}
      // Centred on the page (x 3–19), 24 units tall like every glyph in the set.
      viewBox="-1 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={clsx('pd-icon pd-glyph pd-file-glyph', className)}
      data-ext={(ext ?? '').replace(/^\./, '').toLowerCase()}
      data-mark={mark}
      aria-hidden="true"
      {...rest}
    >
      {stack ? (
        <g className="pd-file-page-back">
          <path className="pd-file-page-sheet" d={PAGE_SHEET} vectorEffect="non-scaling-stroke" />
        </g>
      ) : null}
      <g className="pd-file-page-front">
        <path className="pd-file-page-sheet" d={PAGE_SHEET} vectorEffect="non-scaling-stroke" />
        <path d={PAGE_FOLD} vectorEffect="non-scaling-stroke" />
        {d === '' ? null : (
          <g className="pd-file-page-mark" transform={MARK_TRANSFORM}>
            <path d={d} vectorEffect="non-scaling-stroke" />
          </g>
        )}
      </g>
    </svg>
  );
}
