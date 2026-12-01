/**
 * READ ALOUD (the user, 2026-11-26: a read-aloud control on the bar under a reply).
 *
 * The Mac's own voice, through the page's speech synthesis: Chromium speaks with
 * the system's voices on macOS, so nothing leaves the machine (no network voice
 * exists in Electron's Chromium). The voice is the one the user picked in System
 * Settings → Accessibility → Spoken Content.
 *
 * One reply reads at a time: starting another stops the first, and the control
 * on the reply that is reading turns into Stop. A reply is read as what it SAYS
 * (speakableText): code blocks, link targets and markdown marks are not read out.
 * Long replies go in sentence-sized pieces, because one very long utterance is
 * where synthesizers cut off or stall.
 */
import { create } from 'zustand';

interface ReadAloudState {
  /** The reply being read (its first message id), or null. */
  reading: string | null;
}

export const useReadAloud = create<ReadAloudState>(() => ({ reading: null }));

/** Bumped on every start and stop, so a cancelled reading's late `end` is ignored. */
let generation = 0;

/*
 * THE SPEECH ENGINE IS TOUCHED ONLY WHEN SOMEONE ASKS TO HEAR A REPLY.
 *
 * The first use of `window.speechSynthesis` makes Chromium start the Mac's speech
 * engine in the app's main process, on its main thread — MEASURED in a trace while
 * a long chat opened: one 298 ms main-process task answering a SpeechSynthesis
 * message, a stall in the stall log every time a chat was opened (the d57 freeze
 * report, item 6). It came from here: every chat switch stopped "whatever is being
 * read" (`cancel()`), and every finished reply's bar asked whether reading aloud is
 * possible. Neither needs the engine: `in` does not read the property, and there is
 * nothing to cancel before anything was spoken.
 */
let engineStarted = false;

function synth(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  engineStarted = true;
  return window.speechSynthesis;
}

export function canReadAloud(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/** Stop whatever is being read. */
export function stopReading(): void {
  generation += 1;
  if (engineStarted) synth()?.cancel();
  if (useReadAloud.getState().reading !== null) useReadAloud.setState({ reading: null });
}

/** Read `markdown` aloud as reply `key`; the same key again stops it. */
export function toggleReadAloud(key: string, markdown: string): void {
  if (useReadAloud.getState().reading === key) {
    stopReading();
    return;
  }
  const s = synth();
  if (s === null) return;
  stopReading();
  const pieces = speechChunks(speakableText(markdown));
  if (pieces.length === 0) return;
  const mine = ++generation;
  useReadAloud.setState({ reading: key });
  const done = (): void => {
    if (generation === mine) {
      generation += 1;
      useReadAloud.setState({ reading: null });
    }
  };
  pieces.forEach((piece, i) => {
    const u = new SpeechSynthesisUtterance(piece);
    if (i === pieces.length - 1) u.onend = done;
    // A failed piece ends the reading; a cancelled one is a stop already handled.
    u.onerror = done;
    s.speak(u);
  });
}

/**
 * What a reply says, as words to speak: no code (a block becomes a short
 * mention of it), no link targets, no markdown marks, no table rules.
 */
export function speakableText(markdown: string): string {
  let t = markdown.replace(/\r\n?/g, '\n');
  // Fenced code: not read, but not silently skipped either.
  // (No `m` flag: `$` is the end of the reply, for a fence left open.)
  t = t.replace(
    /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?(?:\n\2[^\n]*(?=\n|$)|$)/g,
    '$1There is a code block here.',
  );
  // Pictures say nothing; links say their words.
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  t = t.replace(/<(https?:\/\/[^>\s]+)>/g, 'a link');
  t = t.replace(/https?:\/\/\S+/g, 'a link');
  // Inline code keeps its words.
  t = t.replace(/`([^`]+)`/g, '$1');
  // HTML tags.
  t = t.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  // Table rules, then the pipes between cells.
  // Line patterns use [ \t]*, never \s*, which runs across line ends and eats them.
  t = t.replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*\n?/gm, '');
  t = t.replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_m, cells: string) =>
    cells
      .split('|')
      .map((c) => c.trim())
      .filter((c) => c !== '')
      .join(', '),
  );
  // Line marks: headings, quotes, bullets, numbers, rules.
  t = t.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '');
  t = t.replace(/^[ \t]*>[ \t]?/gm, '');
  t = t.replace(/^[ \t]*[-*+][ \t]+(\[[ xX]\][ \t]+)?/gm, '');
  t = t.replace(/^[ \t]*(\d+)[.)][ \t]+/gm, '$1. ');
  t = t.replace(/^[ \t]*([-*_][ \t]*){3,}$/gm, '');
  // Emphasis marks (not an underscore inside a word: snake_case stays).
  t = t.replace(/(\*\*|__)(.+?)\1/g, '$2');
  t = t.replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2');
  t = t.replace(/(^|[^\w])_(?!\s)([^_\n]+?)_(?!\w)/g, '$1$2');
  t = t.replace(/~~(.+?)~~/g, '$1');
  // Blank lines collapse; a lone line break is a pause, not a run-on.
  return t
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p !== '')
    .join('\n\n');
}

/** Sentence-sized pieces, none longer than `max` characters where a sentence allows. */
export function speechChunks(text: string, max = 220): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n{2,}/)) {
    const sentences = para.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) ?? [para];
    let cur = '';
    for (const raw of sentences) {
      const s = raw.trim();
      if (s === '') continue;
      if (cur !== '' && cur.length + 1 + s.length > max) {
        out.push(cur);
        cur = '';
      }
      if (s.length > max) {
        // One sentence too long to say in one breath: split at the last space.
        let rest = s;
        while (rest.length > max) {
          const cut = rest.lastIndexOf(' ', max);
          const at = cut > max / 2 ? cut : max;
          out.push(rest.slice(0, at).trim());
          rest = rest.slice(at).trim();
        }
        cur = rest;
        continue;
      }
      cur = cur === '' ? s : `${cur} ${s}`;
    }
    if (cur !== '') out.push(cur);
  }
  return out;
}
