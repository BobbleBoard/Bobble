/**
 * THE MODELS PAGE IN PLAIN WORDS — pure, so every rule here is tested without a
 * window (model-words.test.ts).
 *
 * The user (2026-10-19): the model manager "needs to be more user friendly unless
 * they want it to be technical." A newcomer choosing a file should read
 * "Balanced · 6 GB · fits this Mac", never "UD-Q4_K_XL"; the exact quant, the
 * repo and the path belong to power mode (`userMode: 'power'`) or behind an
 * explicit "Show details". This module is the dictionary between the two: the
 * raw identifiers stay what the code decides with, and these are what a person
 * reads.
 *
 * It also owns the two questions the page kept answering wrong:
 *   - which Recommended families a search matches (`familyMatches`) — the
 *     search box used to do nothing at all on Recommended;
 *   - which repo a running GGUF download belongs to (`liveDownloadRepo`) — read
 *     from the store on every render, so a download keeps its bar when the page
 *     is left and opened again.
 */
import type { RamTone } from '../settings/model-manager-logic';
import {
  type ModelTask,
  OUTPUT_LABEL,
  type OutputModality,
  type RecommendedFamily,
  TASK_LABEL,
} from './recommended-catalog';

/** A quant's quality, said as a person would choose between them. */
export interface QuantWords {
  /** "Balanced", "High quality"… */
  readonly label: string;
  /** Smallest = 1 … Original = 6; ties break on size wherever this sorts. */
  readonly rank: number;
}

/**
 * "UD-Q4_K_XL" → Balanced. The bit width is the whole story for a newcomer:
 * fewer bits, smaller and a little less sharp. The K/XL/IQ suffixes are the
 * expert's business (power mode shows them verbatim).
 */
export function quantWords(quant: string): QuantWords {
  const q = quant.toUpperCase();
  if (/(^|[^A-Z])(BF16|F16|FP16|F32|FP32)([^0-9]|$)/.test(q) || /16BIT|BF16/.test(q)) {
    return { label: 'Original', rank: 6 };
  }
  const bits =
    Number(/(?:^|[^A-Z])I?Q(\d)/.exec(q)?.[1] ?? Number.NaN) ||
    Number(/(\d)\s*-?BIT/.exec(q)?.[1] ?? Number.NaN) ||
    Number(/(?:INT|FP)(\d)/.exec(q)?.[1] ?? Number.NaN);
  if (!Number.isFinite(bits) || bits <= 0) return { label: 'Standard', rank: 3 };
  if (bits >= 8) return { label: 'Near original', rank: 5 };
  if (bits >= 5) return { label: 'High quality', rank: 4 };
  if (bits === 4) return { label: 'Balanced', rank: 3 };
  if (bits === 3) return { label: 'Small', rank: 2 };
  return { label: 'Smallest', rank: 1 };
}

/** A fit verdict's tone, as the end of a sentence about this Mac. */
export function fitWords(tone: RamTone): string {
  switch (tone) {
    case 'success':
      return 'fits this Mac';
    case 'warning':
      return 'tight on this Mac';
    case 'danger':
      return 'too big for this Mac';
    default:
      return '';
  }
}

/** The curated catalog's verdicts, in the same words. */
export function verdictWords(verdict: 'fits' | 'tight' | 'too-big' | 'unknown'): string {
  return verdict === 'fits'
    ? 'fits this Mac'
    : verdict === 'tight'
      ? 'tight on this Mac'
      : verdict === 'too-big'
        ? 'too big for this Mac'
        : '';
}

/** What a model is FOR, from a Hugging Face task tag — "text-generation" → Chat. */
export function taskWords(tag: string): string {
  const plain: Record<string, string> = {
    'text-generation': 'Chat',
    'text-to-text': 'Chat',
    'image-text-to-text': 'Chat · reads images',
    'text-to-image': 'Images',
    'image-to-image': 'Image editing',
    'text-to-video': 'Video',
    'image-to-video': 'Video',
    'keyframes-to-video': 'Video',
    'video-to-video': 'Video editing',
    'text-to-speech': 'Speech',
    'text-to-audio': 'Sound',
    'image-to-3d': '3D',
    'text-to-3d': '3D',
    'text-to-motion': 'Motion',
  };
  return plain[tag] ?? tag.replace(/-/g, ' ');
}

/** The heading a model kind sits under on On this Mac and in Storage. */
export const KIND_WORDS: Record<OutputModality, string> = {
  text: 'Chat',
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
  '3d': '3D',
};

/** Words people type for a kind of output, mapped to the kind. */
const KIND_SYNONYMS: Record<string, OutputModality> = {
  chat: 'text',
  text: 'text',
  llm: 'text',
  llms: 'text',
  writing: 'text',
  code: 'text',
  coding: 'text',
  image: 'image',
  images: 'image',
  picture: 'image',
  pictures: 'image',
  photo: 'image',
  photos: 'image',
  art: 'image',
  video: 'video',
  videos: 'video',
  movie: 'video',
  film: 'video',
  audio: 'audio',
  sound: 'audio',
  speech: 'audio',
  voice: 'audio',
  music: 'audio',
  tts: 'audio',
  '3d': '3d',
  mesh: '3d',
  model3d: '3d',
};

const GIB = 1024 ** 3;

/**
 * Does a Recommended family match what was typed?
 *
 * Every word must land somewhere: the family's name, id or publisher, what it
 * makes (and the everyday words for that — "pictures", "voice"), a version's
 * label, note or job, or a SIZE. "9b" matches a 9B version (within 15%); "8gb"
 * matches a family with a version that downloads in 8 GB or less. Empty
 * matches everything.
 */
export function familyMatches(family: RecommendedFamily, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const shown = family.variants.filter((v) => v.draftFor === undefined);
  const hay = [
    family.name,
    family.id,
    family.org,
    family.output,
    OUTPUT_LABEL[family.output],
    KIND_WORDS[family.output],
    family.blurb,
    ...shown.flatMap((v) => [
      v.label,
      v.repo,
      v.note ?? '',
      ...(v.tasks ?? []).flatMap((t: ModelTask) => [t, TASK_LABEL[t]]),
    ]),
  ]
    .join(' \u0001 ')
    .toLowerCase();
  return words.every((w) => {
    const size = /^(\d+(?:\.\d+)?)\s*(b|gb)$/.exec(w);
    if (size !== null) {
      const n = Number(size[1]);
      if (size[2] === 'b') {
        return shown.some((v) => v.paramsB !== undefined && Math.abs(v.paramsB - n) <= n * 0.15);
      }
      return shown.some(
        (v) =>
          (v.approxBytes !== undefined && v.approxBytes <= n * GIB) ||
          (v.approxBytes === undefined && v.minMemoryGB !== undefined && v.minMemoryGB <= n),
      );
    }
    const kind = KIND_SYNONYMS[w];
    if (kind !== undefined && family.output === kind) return true;
    return hay.includes(w);
  });
}

/**
 * THE REPO A RUNNING GGUF DOWNLOAD BELONGS TO.
 *
 * The supervisor runs one model download at a time and reports it by CATALOG
 * id; the page's cards are keyed by REPO. The page used to remember the repo it
 * had started in component state, so the bar vanished the moment the page was
 * left (the state went with the component) while main was still downloading —
 * and a second click was refused with "a download is already running". Read
 * from the store's record on every render instead, a download started anywhere
 * (this page, the picker, onboarding) shows on whichever card names its repo.
 */
export function liveDownloadRepo(
  download: { readonly modelId: string } | null,
  catalog: readonly { readonly id: string; readonly hfRepo?: string }[],
): string | undefined {
  if (download === null) return undefined;
  const entry = catalog.find((e) => e.id === download.modelId);
  return entry?.hfRepo ?? download.modelId;
}

/** "added 12 days ago" / "added today" — for a plain second line. */
export function addedWords(ms: number | undefined, now: number): string {
  if (ms === undefined || ms <= 0) return '';
  const days = Math.floor((now - ms) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 2) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  const months = Math.round(days / 30);
  if (months < 24) return `${months} months ago`;
  return `${Math.round(days / 365)} years ago`;
}
