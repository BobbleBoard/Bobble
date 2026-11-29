/**
 * IS THIS BACKGROUND COMMAND ONE OF OUR GENERATIONS?
 *
 * The user (2026-11-29): "background tasks can't show first party tools we have
 * like 3d gen for example as generic terminal tools, you have to handle them
 * specially". A model that runs `3d generate --prompt=…` (or `media generate
 * image …`) through bash gets a job when the call outlives its clock, and the
 * panel drew that job as a shell command with its terminal output. This reads
 * the line and says what it makes, so the panel can draw a generation instead.
 *
 * The line is read the way the chat reads one (readCliLine: past `cd x &&`,
 * pipes and prefixes), with a plain-text fallback for a loop or a subshell the
 * shell reader does not take apart (`for p in …; do 3d generate --prompt="$p";
 * done`). Pure.
 */
import { cliFlags } from '../cli-command-label';
import { programOf } from '../shell-line';
import { readCliLine } from './activity-cli';

export type GenWhat = '3d' | 'image' | 'video' | 'audio';

export interface GenCommand {
  /** What it makes. Speech, music and sound effects are all audio. */
  readonly what: GenWhat;
  /** `generate`, `edit` (a picture) or `refine` (a model). */
  readonly verb: 'generate' | 'edit' | 'refine';
  /** `media generate speech` → 'speech'; the 3D refine op ('texture', 'rig' …). */
  readonly sub?: string;
  /** What it was asked to make, when the line says (`--prompt`). */
  readonly prompt?: string;
  /** More than one generation in the line (a loop, `a && b`). */
  readonly several: boolean;
}

const MEDIA_WHAT: Record<string, GenWhat> = {
  image: 'image',
  video: 'video',
  speech: 'audio',
  music: 'audio',
  sfx: 'audio',
  '3d': '3d',
};

/** One command's words → the generation it is, or null. */
function readOne(text: string): Omit<GenCommand, 'several'> | null {
  const { flags, bare } = cliFlags(text);
  const program = (bare[0] ?? '').split('/').pop() ?? '';
  const prompt = flags.prompt?.trim();
  const withPrompt = prompt === undefined || prompt === '' ? {} : { prompt };
  if (program === '3d') {
    const verb = bare[1];
    if (verb === 'generate') return { what: '3d', verb: 'generate', ...withPrompt };
    if (verb === 'refine') {
      const op = flags.op ?? bare[2];
      return {
        what: '3d',
        verb: 'refine',
        ...(op === undefined ? {} : { sub: op }),
        ...withPrompt,
      };
    }
    return null;
  }
  if (program === 'media') {
    const verb = bare[1];
    const kind = bare[2];
    const what = kind === undefined ? undefined : MEDIA_WHAT[kind];
    if (what === undefined || (verb !== 'generate' && verb !== 'edit')) return null;
    return { what, verb, sub: kind, ...withPrompt };
  }
  return null;
}

/** The plain-text fallback: every `3d generate|refine` / `media generate|edit <kind>`. */
const LOOSE =
  /(?:^|[\s;&|(`$])(3d\s+(?:generate|refine)\b[^;&|\n]*|media\s+(?:generate|edit)\s+(?:image|video|speech|music|sfx|3d)\b[^;&|\n]*)/g;

/** What a background command line generates, or null when it is not one of ours. Pure. */
export function genCommandOf(command: string | undefined): GenCommand | null {
  if (command === undefined || command.trim() === '') return null;
  const line = readCliLine(command);
  const found = line.tools
    .filter((c) => {
      const p = programOf(c);
      return p === '3d' || p === 'media';
    })
    .map((c) => readOne(c.text))
    .filter((g): g is Omit<GenCommand, 'several'> => g !== null);
  if (found.length === 0) {
    for (const m of command.matchAll(LOOSE)) {
      const g = readOne((m[1] ?? '').trim());
      if (g !== null) found.push(g);
    }
  }
  const first = found[0];
  if (first === undefined) return null;
  /* A loop over one command is several generations of one kind; `$p` is not a prompt. */
  const loops = /\b(for|while)\b[^;]*;\s*do\b/.test(command);
  const prompt =
    first.prompt !== undefined && !/\$\{?\w/.test(first.prompt) ? first.prompt : undefined;
  const { prompt: _drop, ...rest } = first;
  return {
    ...rest,
    ...(prompt === undefined ? {} : { prompt }),
    several: found.length > 1 || loops,
  };
}

/** What the row says: "Making a 3D model", "Made 3 3D models". Pure. */
export function genTitle(g: GenCommand, running: boolean, made: number): string {
  const many = g.several || made > 1;
  if (g.what === '3d') {
    if (g.verb === 'refine') {
      const op = g.sub ?? 'refine';
      const verbs: Record<string, [string, string]> = {
        texture: ['Texturing', 'Textured'],
        rig: ['Rigging', 'Rigged'],
        segment: ['Splitting', 'Split'],
        retopo: ['Retopologising', 'Retopologised'],
      };
      const [now, past] = verbs[op] ?? ['Refining', 'Refined'];
      return `${running ? now : past} ${many ? '3D models' : 'a 3D model'}`;
    }
    if (running) return many ? 'Making 3D models' : 'Making a 3D model';
    return made > 1 ? `Made ${made} 3D models` : 'Made a 3D model';
  }
  if (g.what === 'image') {
    const edit = g.verb === 'edit';
    if (running) return edit ? 'Editing a picture' : many ? 'Making pictures' : 'Making a picture';
    if (edit) return 'Edited a picture';
    return made > 1 ? `Made ${made} pictures` : 'Made a picture';
  }
  if (g.what === 'video') {
    if (running) return many ? 'Making videos' : 'Making a video';
    return made > 1 ? `Made ${made} videos` : 'Made a video';
  }
  const audio: Record<string, [string, string]> = {
    speech: ['Reading it aloud', 'Read it aloud'],
    music: ['Composing music', 'Composed music'],
    sfx: ['Making a sound effect', 'Made a sound effect'],
  };
  const [now, past] = audio[g.sub ?? ''] ?? ['Making a sound', 'Made a sound'];
  return running ? now : past;
}

/** The files a generation's own output named ("…saved at /x/y.glb"), in order. Pure. */
export function savedPaths(output: string | undefined): string[] {
  if (output === undefined || output === '') return [];
  const out: string[] = [];
  const re =
    /saved at (\/[^\n]*?\.(?:glb|gltf|obj|png|jpe?g|webp|mp4|webm|mov|wav|mp3|m4a|flac|ogg))\b/gi;
  for (const m of output.matchAll(re)) {
    const p = m[1];
    if (p !== undefined && !out.includes(p)) out.push(p);
  }
  return out;
}
