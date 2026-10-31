/**
 * A VIDEO COMPOSED FROM THE BRIEF — by a composer model, the way it was trained.
 *
 * The user (2026-10-26): "attempt to get good results with hyperframes with
 * orqo". Orqo Hype v1 (a Qwen2.5-Coder-7B LoRA) was trained on staged records
 * (cristianoaredes/hyperframes-composer-data, read 2026-10-26): an art director
 * writes design.json, a scene director storyboard.json, and a motion designer
 * ONE scene per call, each a whole HyperFrames document. MEASURED the day
 * before, with prompts of our own: the brief alone gave no composition (0/6),
 * and our staged prompts got Portuguese, overlaps and unread text. So the
 * stages here use ITS prompts, word for word, in its language, and its
 * message shapes. What is ours is around them:
 *
 *  - the language of the words on screen, said in the brief the way its
 *    training briefs say tone and audience ("Idioma: …");
 *  - fonts the renderer has (it bundles 18 families; any other fails lint and
 *    falls back to a generic face) and type no smaller than its reading floor
 *    — the card's "font inject", done once on the design, and again on each
 *    scene's own CSS;
 *  - a lint after each scene, its errors handed back for one repair;
 *  - each scene rendered on its own and the MP4s joined. Its scenes are whole
 *    documents built with `gsap.from`, which a HyperFrames host re-seeks and
 *    drifts on, so they are not mounted as sub-compositions.
 *
 * The model is reached through `chat` (any local OpenAI-compatible server), so
 * nothing here knows which model it is. Pure but for {@link composeVideo}.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { rewriteCdn } from './cdn.js';
import type { MotionInstall } from './manifest.js';
import { type NodeRuntime, runSealed } from './seal.js';

// ── The model's own prompts (hyperframes-composer-data, records_v8) ─────────

export const ORQO_DESIGN_SYSTEM =
  'Você é um diretor de arte especialista em vídeos HyperFrames (HTML+GSAP). Dado um brief, ' +
  'produza APENAS um design.json válido: format, width, height, palette (bg/fg/accent/muted em ' +
  'hex), typography (display, mono, scale), motion (language, easing GSAP, stagger) e ' +
  'rationale — justifique paleta, tipografia, hierarquia, safe-areas do formato e linguagem de ' +
  'motion para ESTE brief.';

export const ORQO_STORYBOARD_SYSTEM =
  'Você é um diretor de cena especialista em vídeos HyperFrames. Dado um brief e um ' +
  'design.json, produza APENAS um storyboard.json válido: title, total_duration (soma exata ' +
  'das cenas) e scenes[] com id, duration, source e beat — o beat descreve o que o espectador ' +
  "vê/sente. PREFIRA cenas autorais: source={type:scene, file:'scenes/<id>.html'}. Use " +
  "source={type:block, name:'<slug>'} SOMENTE com um slug EXATO de um bloco oficial existente " +
  '— NUNCA invente nomes de bloco a partir do tema do brief.';

export const ORQO_SCENE_SYSTEM = [
  'Você é um motion designer especialista em HyperFrames. Gere APENAS o HTML completo de UMA ' +
    'cena: composição auto-suficiente com <!doctype html>, viewport com as dimensões do design, ' +
    'GSAP via CDN, root com data-composition-id/data-start=0/data-duration/data-width/' +
    'data-height, elementos class="clip" com data-start/data-duration/data-track-index, e ' +
    'timeline GSAP PAUSADA registrada em window.__timelines["<id>"]. Siga a paleta, tipografia e ' +
    'linguagem de motion do design. O HTML deve passar em `hyperframes lint` sem erros.',
  '',
  'PRINCÍPIOS DE MOTION — obrigatórios em cada cena:',
  '- EASES: não use o mesmo ease em tudo. Varie como varia font weights. Máx 2 tweens com o ' +
    'mesmo ease por cena.',
  '- DIREÇÃO: .out para ENTRAR (rápido -> lento, responsivo). .in para SAIR (lento -> rápido, ' +
    'joga fora). .inOut para mover entre posições. NUNCA inverta.',
  '- VELOCIDADE = PESO: rápido 0.15-0.3s (energia), médio 0.3-0.5s (profissional), lento ' +
    '0.5-0.8s (gravidade), muito lento 0.8-2.0s (cinematic).',
  '- ESTRUTURA: build (0-30% elementos entram staggered) / breathe (30-70% conteúdo visível com ' +
    '1 ambient motion) / resolve (70-100% exit ou fim decisivo). Exits são mais rápidos que ' +
    'entrances.',
  '- DIREÇÃO DE ENTRADA: não entre tudo de y:30. Varie: esquerda, direita, scale, ' +
    'opacity-only, letter-spacing.',
  '- CHOREOGRAPHY = HIERARQUIA: o elemento que move primeiro é percebido como o mais ' +
    'importante. Stagger por importância, não por DOM order. Overlap entries. Sequência total ' +
    '< 500ms.',
  '- ASSIMETRIA: entrances > exits. Card aparece em 0.4s mas some em 0.25s.',
  '- BACKGROUND: 3 layers mín por cena: background treatment (glow, ghost text), foreground ' +
    'content, accent elements. 2 focal points mín. Hero text 60-80% width.',
  '- AMBIENT: decorativos têm GSAP animation lenta (breathing, drift, pulse). Decorativos ' +
    'estáticos parecem mortos.',
  '- NÃO comece em t=0. Offset 0.1-0.3s. Zero-delay = jump cut.',
].join('\n');

// ── What the renderer has ────────────────────────────────────────────────────

/** HyperFrames' bundled families (its references/format.md): any other fails lint. */
export const BUNDLED_FONTS = [
  'Inter',
  'Montserrat',
  'Outfit',
  'Nunito',
  'Oswald',
  'League Gothic',
  'Archivo Black',
  'Space Mono',
  'IBM Plex Mono',
  'JetBrains Mono',
  'EB Garamond',
  'Playfair Display',
  'Source Code Pro',
  'Noto Sans JP',
  'Roboto',
  'Open Sans',
  'Lato',
  'Poppins',
] as const;

/** Generic CSS families, never a font to replace. */
const GENERIC = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'inherit',
  'initial',
  '-apple-system',
  'blinkmacsystemfont',
]);

/**
 * The nearest bundled family for one the renderer does not have, by kind: a
 * monospace stays monospace, a serif a serif, a condensed or poster face a
 * condensed one, a heavy display face Archivo Black, the rest a geometric sans.
 */
export function bundledFontFor(family: string): string {
  const name = family.trim().replace(/^["']|["']$/g, '');
  const hit = BUNDLED_FONTS.find((f) => f.toLowerCase() === name.toLowerCase());
  if (hit !== undefined) return hit;
  const n = name.toLowerCase();
  if (/mono|code|courier|consol|menlo|plex mono/.test(n)) return 'JetBrains Mono';
  if (
    /serif|garamond|playfair|fraunces|georgia|times|didone|bodoni|lora|merriweather|dm serif/.test(
      n,
    )
  ) {
    return /garamond|times|lora|merriweather/.test(n) ? 'EB Garamond' : 'Playfair Display';
  }
  if (/condensed|bebas|anton|league|oswald|impact|barlow condensed|compressed|narrow/.test(n)) {
    return 'League Gothic';
  }
  if (/black|heavy|ultra|archivo|unbounded|clash|druk/.test(n)) return 'Archivo Black';
  if (/inter|helvetica|arial|sf pro|neue|ibm plex sans/.test(n)) return 'Inter';
  if (/rounded|nunito|quicksand|comfortaa/.test(n)) return 'Nunito';
  return 'Outfit';
}

/**
 * Every font-family in a page made one the renderer has. Each family list keeps
 * its generic fallback; a family it does not bundle becomes the nearest one it
 * does, and `@font-face` rules pointing at a font that is not here (the model's
 * habit, `src: local('Syne')`) are dropped, since they only quiet the lint.
 */
export function bundleFonts(html: string): string {
  const withoutFaces = html.replace(/@font-face\s*\{[^}]*\}/gi, (rule) =>
    /url\(\s*['"]?assets\//i.test(rule) ? rule : '',
  );
  // In a stylesheet a value may hold double quotes; in a style="" attribute it cannot.
  const inSheets = withoutFaces.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (sheet) =>
    sheet.replace(/font-family\s*:\s*([^;}<]+)/gi, (_w, list: string) => familyDecl(list)),
  );
  return inSheets.replace(
    /\bstyle="([^"]*)"/gi,
    (_w, css: string) =>
      `style="${css.replace(/font-family\s*:\s*([^;]+)/gi, (_x, list: string) => familyDecl(list))}"`,
  );
}

/** One `font-family:` declaration with its families made bundled, generic fallbacks kept. */
function familyDecl(list: string): string {
  if (/var\(/i.test(list)) return `font-family: ${list.trim()}`;
  const out: string[] = [];
  for (const f of list
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')) {
    const bare = f.replace(/^["']|["']$/g, '');
    const mapped = GENERIC.has(bare.toLowerCase()) ? f : `'${bundledFontFor(bare)}'`;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return `font-family: ${out.join(', ')}`;
}

/** The renderer's reading floor: 2.6% of the short side (its `check` craft pass). */
export function typeFloor(width: number, height: number): number {
  return Math.ceil(Math.min(width, height) * 0.026);
}

/** Raise any px font size below the floor to it. */
export function raiseSmallType(html: string, floor: number): string {
  return html.replace(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi, (whole, n: string) =>
    Number(n) < floor ? `font-size: ${floor}px` : whole,
  );
}

// ── The stages' shapes ───────────────────────────────────────────────────────

export interface Design {
  format: string;
  width: number;
  height: number;
  palette: Record<string, string>;
  typography: { display?: string; mono?: string; scale?: Record<string, number> };
  motion?: Record<string, unknown>;
  [k: string]: unknown;
}

export interface StoryScene {
  id: string;
  duration: number;
  source?: { type?: string; file?: string; name?: string };
  beat: string;
}

export interface Storyboard {
  title?: string;
  total_duration: number;
  scenes: StoryScene[];
}

// ── Colours a viewer can read ───────────────────────────────────────────────

function rgbOf(hex: string): [number, number, number] | null {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/** WCAG contrast of two hex colours; null when either is not one. */
export function contrastOf(a: string, b: string): number | null {
  const lum = (c: [number, number, number]) => {
    const [r, g, bl] = c.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const ca = rgbOf(a);
  const cb = rgbOf(b);
  if (ca === null || cb === null) return null;
  const [hi, lo] = [lum(ca), lum(cb)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * A palette whose text can be read on its own background. MEASURED: Tidewell's
 * design had accent #007F68 on bg #007F68, and the brand was drawn in the colour
 * of the page; `62%` came out black on near-black. The repair turn did not fix
 * either: the model follows its design. So the design is corrected first.
 */
export function readablePalette(palette: Record<string, string>): Record<string, string> {
  const bg = palette.bg;
  if (bg === undefined || rgbOf(bg) === null) return palette;
  const ink =
    (contrastOf('#ffffff', bg) ?? 0) >= (contrastOf('#0b0e14', bg) ?? 0) ? '#F7F8FA' : '#0B0E14';
  const out = { ...palette };
  if ((contrastOf(out.fg ?? '', bg) ?? 0) < 4.5) out.fg = ink;
  if ((contrastOf(out.accent ?? '', bg) ?? 0) < 3) out.accent = out.fg as string;
  if ((contrastOf(out.muted ?? '', bg) ?? 0) < 3) out.muted = out.fg as string;
  return out;
}

/**
 * Stylesheet text the page's own background swallows, repainted in its ink. Only
 * rules with no background of their own: text on a pill is judged against the
 * pill, by HyperFrames' check.
 */
export function repaintUnreadable(page: string, ink: string): string {
  const body = page.match(
    /(?:^|[\s,}])(?:body|html)[^{]*\{[^}]*?background(?:-color)?:\s*(#[0-9a-f]{3,8})/i,
  );
  const bg = body?.[1];
  if (bg === undefined) return page;
  return page.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (sheet) =>
    sheet.replace(/\{[^{}]*\}/g, (rule) => {
      if (/background/i.test(rule)) return rule;
      return rule.replace(
        /(^|[;{\s])color:\s*(#[0-9a-f]{3,8})/i,
        (whole, lead: string, hex: string) =>
          (contrastOf(hex, bg) ?? 21) < 3 ? `${lead}color: ${ink}` : whole,
      );
    }),
  );
}

/** The largest text a page's stylesheet sets, in px; 0 when it sets none. */
export function largestType(page: string): number {
  let most = 0;
  for (const m of page.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi)) {
    most = Math.max(most, Number(m[1]));
  }
  return most;
}

/** The first JSON object in a reply (fenced or bare), parsed; null when there is none. */
export function parseJsonReply(reply: string): Record<string, unknown> | null {
  const fenced = reply.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1];
  const body = fenced ?? reply;
  const a = body.indexOf('{');
  const b = body.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const v = JSON.parse(body.slice(a, b + 1)) as unknown;
    return v !== null && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const FORMATS: Record<string, [number, number]> = {
  '16:9': [1920, 1080],
  '9:16': [1080, 1920],
  '1:1': [1080, 1080],
  '4:5': [1080, 1350],
};

/**
 * The art director's design, made renderable: a known format and its size,
 * fonts the renderer bundles, and a type scale no step of which is under the
 * reading floor.
 */
/**
 * The format a brief asks for, when it says so in words: a reel, story or
 * vertical clip is 9:16, a square or feed card 1:1. MEASURED: "Reel da ONG
 * 'Raízes'" got a 16:9 design from the art director.
 */
export function formatFrom(brief: string): string | undefined {
  const b = brief.toLowerCase();
  const explicit = b.match(/\b(16:9|9:16|1:1|4:5)\b/)?.[1];
  if (explicit !== undefined) return explicit;
  if (/\b(reels?|stor(y|ies)|tiktok|shorts|vertical)\b/.test(b)) return '9:16';
  if (/\b(square|quadrado|card linkedin|linkedin card|feed post|instagram post)\b/.test(b))
    return '1:1';
  return undefined;
}

export function normalizeDesign(
  raw: Record<string, unknown>,
  language?: string,
  forceFormat?: string,
): Design {
  const asked = forceFormat !== undefined && forceFormat in FORMATS ? forceFormat : undefined;
  const format =
    asked ?? (typeof raw.format === 'string' && raw.format in FORMATS ? raw.format : '16:9');
  const [width, height] = FORMATS[format] as [number, number];
  const typo = (raw.typography ?? {}) as Design['typography'];
  const floor = typeFloor(width, height);
  const scale: Record<string, number> = {};
  for (const [k, v] of Object.entries(typo.scale ?? {})) {
    if (typeof v === 'number') scale[k] = Math.max(v, floor);
  }
  return {
    ...raw,
    format,
    width,
    height,
    palette: readablePalette((raw.palette ?? {}) as Record<string, string>),
    typography: {
      ...typo,
      display: bundledFontFor(typeof typo.display === 'string' ? typo.display : 'Inter'),
      mono: bundledFontFor(typeof typo.mono === 'string' ? typo.mono : 'JetBrains Mono'),
      ...(Object.keys(scale).length > 0 ? { scale } : {}),
    },
    /* The scene stage never sees the brief, only this and the storyboard: the
       language rides here (MEASURED: an English brief's teaser was titled
       "EDITORA VFX" when only the brief said it). */
    ...(language !== undefined
      ? { idioma: `${language} — todo texto na tela em ${language}` }
      : {}),
    /* MEASURED, pass 3: an "88%" nobody gave it, and a real person's name as a
       podcast's host. On screen, that is a video saying something false. */
    fatos:
      'Use apenas nomes, números e fatos que estão no brief. Não invente pessoas, estatísticas, preços, datas nem URLs; se faltar um dado, deixe-o de fora.',
  };
}

/** Scene ids a file name and an element id can both carry. */
function sceneId(raw: unknown, i: number): string {
  const s = typeof raw === 'string' ? raw : '';
  const slug = s
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? `scene-${i + 1}` : slug;
}

/**
 * The scene director's storyboard, made playable: every scene authored (a
 * block slug is a scene its beat describes, since the registry's blocks carry
 * their own demo words), ids unique, durations positive, the total their sum.
 */
export function normalizeStoryboard(raw: Record<string, unknown>, maxScenes = 4): Storyboard {
  const list = Array.isArray(raw.scenes) ? raw.scenes : [];
  const seen = new Set<string>();
  const scenes: StoryScene[] = [];
  list.slice(0, maxScenes).forEach((s, i) => {
    const o = (s ?? {}) as Record<string, unknown>;
    let id = sceneId(o.id, i);
    while (seen.has(id)) id = `${id}-${i + 1}`;
    seen.add(id);
    const d = Number(o.duration);
    scenes.push({
      id,
      duration: Number.isFinite(d) && d > 0 ? Math.min(d, 20) : 3,
      source: { type: 'scene', file: `scenes/${id}.html` },
      beat: typeof o.beat === 'string' ? o.beat : '',
    });
  });
  return {
    ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
    total_duration: scenes.reduce((t, s) => t + s.duration, 0),
    scenes,
  };
}

/** The brief as its training briefs read: a markdown brief, the language (and format) said. */
export function briefMessage(brief: string, language = 'inglês', format?: string): string {
  return (
    `# Brief\n\n${brief.trim()}\n` +
    (format !== undefined ? `Formato: ${format}.\n` : '') +
    `Idioma: ${language} — todo texto na tela em ${language}.`
  );
}

export function storyboardMessage(
  brief: string,
  design: Design,
  language?: string,
  format?: string,
): string {
  return `BRIEF:\n${briefMessage(brief, language, format)}\n\nDESIGN:\n${JSON.stringify(design, null, 2)}`;
}

export function sceneMessage(design: Design, story: Storyboard, scene: StoryScene): string {
  return (
    `DESIGN:\n${JSON.stringify(design, null, 2)}\n\nSTORYBOARD:\n${JSON.stringify(story, null, 2)}` +
    `\n\nGere a cena "${scene.id}" (duração ${scene.duration}s).\nBeat: ${scene.beat}`
  );
}

/** The repair turn: what the review found, and the whole page back. */
export function repairMessage(issues: readonly string[]): string {
  return (
    'Revisão desta cena (`hyperframes check` e o brief):\n' +
    issues.map((e) => `- ${e}`).join('\n') +
    '\nCorrija tudo isso e devolva APENAS o HTML completo da cena.'
  );
}

// ── The brief's own words ────────────────────────────────────────────────────

/**
 * The words a brief quotes — a name, a tagline — which the video must show as
 * written. Double quotes always; single quotes only around a phrase (the
 * Portuguese briefs quote names that way: 'Vetor'), never an apostrophe.
 */
export function quotedWords(brief: string): string[] {
  const out: string[] = [];
  const add = (w: string | undefined): void => {
    const t = (w ?? '').trim();
    if (t.length >= 2 && !out.some((o) => norm(o) === norm(t))) out.push(t);
  };
  for (const m of brief.matchAll(/["“]([^"”\n]{2,120})["”]/g)) add(m[1]);
  for (const m of brief.matchAll(/(?:^|[\s(])['‘]([^'’\n]{2,80})['’](?=[\s.,;:!?)]|$)/g)) add(m[1]);
  return out;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[“”"‘’']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A storyboard that names every quoted word somewhere. The scene stage sees the
 * storyboard and not the brief, so a word no beat names is a word no scene
 * shows — MEASURED: Tidewell's beat said "tagline em seguida", and the scene
 * wrote "Your home, in your pocket." Missing words go to the first scene, the
 * way its training beats carry them ("headline 'Refactor no piloto automático'").
 */
export function carryWords(story: Storyboard, words: readonly string[]): Storyboard {
  const missing = words.filter((w) => !story.scenes.some((s) => norm(s.beat).includes(norm(w))));
  const [first, ...rest] = story.scenes;
  if (missing.length === 0 || first === undefined) return story;
  const said = missing.map((w) => `'${w}'`).join(' + ');
  return {
    ...story,
    scenes: [{ ...first, beat: `${first.beat.trim()} Texto exato na tela: ${said}.` }, ...rest],
  };
}

/** The words of a page a viewer could read: no tags, styles or scripts. */
export function visibleText(page: string): string {
  return page
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

/** The brief's words this scene's beat promises and its page does not show. */
export function missingWords(page: string, scene: StoryScene, words: readonly string[]): string[] {
  const text = norm(visibleText(page));
  return words.filter((w) => norm(scene.beat).includes(norm(w)) && !text.includes(norm(w)));
}

// ── The review: HyperFrames' own check ───────────────────────────────────────

/**
 * Warnings worth a repair: the ones a viewer sees — text over text, text cut or
 * off the frame, too small to read, gone before it can be read. The rest (no
 * Studio id, a tween's tail) are left alone.
 */
const SEEN_WARNINGS = new Set([
  'content_overlap',
  'text_occluded',
  'text_box_overflow',
  'clipped_text',
  'canvas_overflow',
  'container_overflow',
  'frame_out_of_frame',
  'canvas_content_at_edge',
  'text_not_painted',
  'text_below_floor',
  'line_unread',
  'motion_off_frame',
  'motion_frozen',
  'dead_stretch',
]);

export interface Review {
  issues: string[];
  errors: number;
  warnings: number;
  /** Lower is better: an error 3, a seen warning 1, a missing word 4. */
  score: number;
}

/** `hyperframes check --json`'s report, reduced to the issues worth a repair. */
export function reviewOf(report: unknown, missing: readonly string[] = []): Review {
  const issues: string[] = [];
  let errors = 0;
  let warnings = 0;
  const r = (report ?? {}) as Record<string, unknown>;
  for (const part of ['lint', 'runtime', 'layout', 'contrast', 'craft', 'motion']) {
    const sec = r[part] as { findings?: unknown[]; issues?: unknown[] } | undefined;
    for (const f of [...(sec?.findings ?? []), ...(sec?.issues ?? [])] as Record<
      string,
      unknown
    >[]) {
      const code = String(f.code ?? '');
      const sev = String(f.severity ?? '');
      const isError = sev === 'error';
      if (!isError && !SEEN_WARNINGS.has(code)) continue;
      if (isError) errors += 1;
      else warnings += 1;
      const msg = String(f.message ?? '').replace(/\s+/g, ' ');
      const fix = typeof f.fixHint === 'string' ? ` Fix: ${f.fixHint}` : '';
      const line = `${code}: ${msg}${fix}`.slice(0, 320);
      if (!issues.includes(line)) issues.push(line);
    }
  }
  for (const w of missing) {
    issues.push(`o texto do brief '${w}' não aparece na cena: use-o exatamente como escrito`);
  }
  return {
    issues: issues.slice(0, 12),
    errors,
    warnings,
    score: errors * 3 + warnings + missing.length * 4,
  };
}

/** The page in a reply: the longest fenced HTML, else the document itself. */
export function extractPage(reply: string): string | null {
  const fenced = [...reply.matchAll(/```(?:html)?[^\n]*\n([\s\S]*?)```/gi)]
    .map((m) => m[1] as string)
    .filter((h) => /<(?:!doctype|html|body|div)\b/i.test(h));
  if (fenced.length > 0) return fenced.reduce((a, b) => (b.length > a.length ? b : a));
  const doc = reply.match(/<!doctype html[\s\S]*<\/html>/i) ?? reply.match(/<html[\s\S]*<\/html>/i);
  return doc === null ? null : doc[0];
}

/**
 * A scene's page made to fit its slot: the root's id, duration and size are the
 * storyboard's (the model sometimes keeps a previous scene's), fonts bundled,
 * type at or over the floor.
 */
export function fitScene(html: string, design: Design, scene: StoryScene): string {
  let page = bundleFonts(html);
  page = raiseSmallType(page, typeFloor(design.width, design.height));
  const ink = design.palette.fg;
  if (ink !== undefined) page = repaintUnreadable(page, ink);
  const root = page.match(/<([a-z]+)([^>]*\bdata-composition-id=["']([^"']+)["'][^>]*)>/i);
  if (root !== null) {
    const id = root[3] as string;
    let attrs = root[2] as string;
    const set = (name: string, value: string | number): void => {
      const re = new RegExp(`\\b${name}=["'][^"']*["']`, 'i');
      attrs = re.test(attrs)
        ? attrs.replace(re, `${name}="${value}"`)
        : `${attrs} ${name}="${value}"`;
    };
    set('data-duration', scene.duration);
    set('data-width', design.width);
    set('data-height', design.height);
    page = page.replace(root[0], `<${root[1]}${attrs}>`);
    // The timeline key is the root's id; keep the model's own, but only one.
    if (!page.includes(`__timelines["${id}"]`) && !page.includes(`__timelines['${id}']`)) {
      page = page.replace(/__timelines\[(["'])[^"']+\1\]\s*=/, `__timelines["${id}"] =`);
    }
  }
  return page;
}

// ── Running it ───────────────────────────────────────────────────────────────

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type ChatFn = (
  messages: ChatMessage[],
  opts: { maxTokens: number; temperature: number },
) => Promise<{ text: string; finish: string; outTokens?: number }>;

export interface ComposeOptions {
  readonly install: MotionInstall;
  readonly runtime?: NodeRuntime;
  readonly chat: ChatFn;
  /** The words on screen (said to the model in Portuguese, as its briefs were). */
  readonly language?: string;
  /** 16:9, 9:16, 1:1 or 4:5; else what the brief says in words (formatFrom), else the model's pick. */
  readonly format?: string;
  readonly maxScenes?: number;
  /** Pages written per scene, the one the review likes best kept (default 2). */
  readonly candidates?: number;
  /** Repairs of the kept page while the review finds anything (default 1). */
  readonly repairs?: number;
  readonly onStep?: (line: string) => void;
}

export interface SceneOutcome {
  id: string;
  duration: number;
  beat: string;
  /** Nothing in the review: no error, no seen warning, every word there. */
  clean: boolean;
  issues: string[];
  score: number;
  candidates: number;
  repairs: number;
  rendered: boolean;
  file?: string;
  why?: string;
}

export interface ComposeOutcome {
  ok: boolean;
  dir: string;
  design?: Design;
  storyboard?: Storyboard;
  scenes: SceneOutcome[];
  file?: string;
  seconds?: number;
  why?: string;
  outTokens: number;
}

/** Lint's errors, one line each (`✗ code: message`), without the colour codes. */
export function lintErrors(said: string): string[] {
  return said
    .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('✗'))
    .map((l) =>
      l
        .replace(/^✗\s*/, '')
        .replace(/^\[[^\]]*\]\s*/, '')
        .slice(0, 400),
    );
}

function writeScene(dir: string, html: string, install: MotionInstall): void {
  mkdirSync(dir, { recursive: true });
  const r = rewriteCdn(html);
  writeFileSync(path.join(dir, 'index.html'), r.html);
  for (const c of r.copies) {
    const from = path.join(install.vendor, c.pkgDir, c.file);
    const to = path.join(dir, c.dest);
    if (!existsSync(from) || existsSync(to)) continue;
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
}

/**
 * Brief → design → storyboard → each scene written, linted, repaired, rendered
 * → the scenes joined into `<dir>/renders/<name>.mp4`.
 */
export async function composeVideo(
  options: ComposeOptions,
  input: { brief: string; dir: string; name: string; signal?: AbortSignal },
): Promise<ComposeOutcome> {
  const { chat, install } = options;
  const format = options.format ?? formatFrom(input.brief);
  const say = (l: string) => options.onStep?.(l);
  const dir = input.dir;
  mkdirSync(dir, { recursive: true });
  let outTokens = 0;
  const ask = async (messages: ChatMessage[], maxTokens: number, temperature: number) => {
    const r = await chat(messages, { maxTokens, temperature });
    outTokens += r.outTokens ?? 0;
    return r;
  };

  const a = await ask(
    [
      { role: 'system', content: ORQO_DESIGN_SYSTEM },
      { role: 'user', content: briefMessage(input.brief, options.language, format) },
    ],
    1200,
    0.6,
  );
  const rawDesign = parseJsonReply(a.text);
  if (rawDesign === null) {
    return {
      ok: false,
      dir,
      scenes: [],
      why: 'The design came back without a design.json.',
      outTokens,
    };
  }
  const design = normalizeDesign(rawDesign, options.language, format);
  writeFileSync(path.join(dir, 'design.json'), JSON.stringify(design, null, 2));
  say(`design: ${design.format}, ${design.typography.display}`);

  const b = await ask(
    [
      { role: 'system', content: ORQO_STORYBOARD_SYSTEM },
      {
        role: 'user',
        content: storyboardMessage(input.brief, design, options.language, format),
      },
    ],
    1500,
    0.6,
  );
  const rawStory = parseJsonReply(b.text);
  if (rawStory === null) {
    return {
      ok: false,
      dir,
      design,
      scenes: [],
      why: 'The storyboard came back without a storyboard.json.',
      outTokens,
    };
  }
  const words = quotedWords(input.brief);
  const story = carryWords(normalizeStoryboard(rawStory, options.maxScenes ?? 4), words);
  writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(story, null, 2));
  say(`storyboard: ${story.scenes.map((s) => `${s.id} ${s.duration}s`).join(', ')}`);

  const sealedOpts = (cwd: string, timeoutMs: number) => ({
    cwd,
    timeoutMs,
    ...(input.signal !== undefined ? { signal: input.signal } : {}),
    ...(options.runtime !== undefined ? { runtime: options.runtime } : {}),
  });
  /** One page written to its own folder and reviewed by HyperFrames' check. */
  const review = async (cdir: string, page: string, scene: StoryScene): Promise<Review> => {
    writeScene(cdir, page, install);
    const run = await runSealed(install, ['check', '--json', '.'], sealedOpts(cdir, 240_000));
    const at = run.stdout.indexOf('{');
    let report: unknown = null;
    try {
      report = at >= 0 ? JSON.parse(run.stdout.slice(at)) : null;
    } catch {
      report = null;
    }
    const missing = missingWords(page, scene, words);
    /* A scene whose biggest words are small has no hero (MEASURED: "Tidewell" at
       32 px under a 40 px tagline). Said with the check's findings, scored alike. */
    const shortSide = Math.min(design.width, design.height);
    const biggest = largestType(page);
    const smallHero = biggest > 0 && biggest < shortSide * 0.08;
    if (report === null) {
      return {
        issues: ['the check could not load the page', ...missing],
        errors: 1,
        warnings: 0,
        score: 3 + missing.length * 4,
      };
    }
    const rv = reviewOf(report, missing);
    return smallHero
      ? {
          ...rv,
          warnings: rv.warnings + 1,
          score: rv.score + 1,
          issues: [
            ...rv.issues,
            `o maior texto da cena tem ${biggest}px: o texto principal deve ter pelo menos ${Math.ceil(shortSide * 0.08)}px`,
          ],
        }
      : rv;
  };

  const scenes: SceneOutcome[] = [];
  for (const scene of story.scenes) {
    const sdir = path.join(dir, 'scenes', scene.id);
    const base: ChatMessage[] = [
      { role: 'system', content: ORQO_SCENE_SYSTEM },
      { role: 'user', content: sceneMessage(design, story, scene) },
    ];
    type Cand = { reply: string; page: string; review: Review };
    let best: Cand | null = null;
    const many = Math.max(1, options.candidates ?? 2);
    for (let k = 0; k < many; k++) {
      const r = await ask(base, 6144, 0.75);
      const got = extractPage(r.text);
      if (got === null) continue;
      const page = fitScene(got, design, scene);
      const rv = await review(path.join(sdir, `c${k + 1}`), page, scene);
      say(
        `scene ${scene.id}: candidate ${k + 1} score ${rv.score} (${rv.errors} errors, ${rv.warnings} seen)`,
      );
      if (best === null || rv.score < best.review.score) best = { reply: got, page, review: rv };
      if (rv.score === 0) break;
    }
    let repairs = 0;
    for (let i = 0; best !== null && best.review.score > 0 && i < (options.repairs ?? 1); i++) {
      repairs += 1;
      const r = await ask(
        [
          ...base,
          { role: 'assistant', content: best.reply },
          { role: 'user', content: repairMessage(best.review.issues) },
        ],
        6144,
        0.5,
      );
      const got = extractPage(r.text);
      if (got === null) continue;
      const page = fitScene(got, design, scene);
      const rv = await review(path.join(sdir, `r${i + 1}`), page, scene);
      say(`scene ${scene.id}: repair ${i + 1} score ${rv.score}`);
      if (rv.score < best.review.score) best = { reply: got, page, review: rv };
    }
    const outcome: SceneOutcome = {
      id: scene.id,
      duration: scene.duration,
      beat: scene.beat,
      clean: best?.review.score === 0,
      issues: best?.review.issues ?? [],
      score: best?.review.score ?? -1,
      candidates: many,
      repairs,
      rendered: false,
    };
    if (best === null) outcome.why = 'no page in any reply';
    else {
      writeScene(sdir, best.page, install);
      mkdirSync(path.join(sdir, 'renders'), { recursive: true });
      const render = await runSealed(
        install,
        ['render', '--quiet', '-c', 'index.html', '-o', 'renders/scene.mp4'],
        sealedOpts(sdir, 600_000),
      );
      const file = path.join(sdir, 'renders', 'scene.mp4');
      outcome.rendered = render.code === 0 && existsSync(file);
      if (outcome.rendered) outcome.file = file;
      else
        outcome.why = `${render.stdout}\n${render.stderr}`.trim().split('\n').slice(-6).join('\n');
      say(
        `scene ${scene.id}: kept score ${outcome.score}, render ${outcome.rendered ? 'ok' : 'FAILED'}`,
      );
    }
    scenes.push(outcome);
  }

  const made = scenes.filter((s) => s.file !== undefined);
  if (made.length === 0) {
    return {
      ok: false,
      dir,
      design,
      storyboard: story,
      scenes,
      why: 'No scene rendered.',
      outTokens,
    };
  }
  mkdirSync(path.join(dir, 'renders'), { recursive: true });
  const list = path.join(dir, 'renders', 'scenes.txt');
  writeFileSync(list, made.map((s) => `file '${s.file}'`).join('\n'));
  const out = path.join(dir, 'renders', `${input.name}.mp4`);
  try {
    execFileSync(install.ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-c',
      'copy',
      out,
    ]);
  } catch {
    // Scenes that differ in a stream parameter cannot be copied; re-encode them.
    execFileSync(install.ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      out,
    ]);
  }
  const seconds = Number(
    execFileSync(install.ffprobe, [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=nw=1:nk=1',
      out,
    ])
      .toString()
      .trim(),
  );
  return {
    ok: made.length === scenes.length,
    dir,
    design,
    storyboard: story,
    scenes,
    file: out,
    seconds,
    outTokens,
    ...(made.length < scenes.length
      ? { why: `${scenes.length - made.length} scene(s) did not render.` }
      : {}),
  };
}
