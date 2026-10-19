/**
 * THE WINDOW'S HALF OF SOUND EDITING — decode a take into PCM, measure it,
 * and keep an edit as a new WAV file.
 *
 * Decoding is Web Audio's own `decodeAudioData`, on the file the app already
 * serves (pd-file://), at EDIT_RATE so any two sounds can be joined. What is
 * done to the samples is pcm.ts, which is pure and tested; this file is only
 * the doors in and out. The kept file goes through main (`editor:save-sound`)
 * like the image editor's pictures, so it is a real version with a real path
 * the engines, Send To and Export can all read.
 *
 * Decodes are cached by path (a take is decoded once whoever asks — the card,
 * the takes strip, the clips list), a few at a time.
 */
import { pdFileUrl } from '../../../chat/canvas/file-preview';
import { EDIT_RATE, encodeWav, peaks, type Sound } from './pcm';

/** How finely a take is measured once; bars are pooled from this. */
export const PEAK_BUCKETS = 2400;

const MAX_CACHED = 12;
const decoded = new Map<string, Promise<Sound>>();
const measured = new Map<string, number[]>();

export function soundUrl(path: string): string {
  return pdFileUrl(path);
}

async function decodeBytes(bytes: ArrayBuffer): Promise<Sound> {
  /* An offline context decodes without touching the audio hardware, at the
     rate we ask for — so a 24 kHz reading and a 44.1 kHz bed come out alike. */
  const ctx = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: EDIT_RATE });
  const buf = await ctx.decodeAudioData(bytes);
  const channels: Float32Array[] = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(buf.getChannelData(c));
  return { rate: buf.sampleRate, channels };
}

/** A take's samples, decoded once. Rejects with a sentence a person can read. */
export function decodeSound(path: string): Promise<Sound> {
  const hit = decoded.get(path);
  if (hit !== undefined) {
    decoded.delete(path);
    decoded.set(path, hit);
    return hit;
  }
  const job = (async () => {
    let res: Response;
    try {
      res = await fetch(soundUrl(path));
    } catch {
      throw new Error("Couldn't read this sound. It may have been moved.");
    }
    if (!res.ok) throw new Error("Couldn't read this sound. It may have been moved.");
    try {
      return await decodeBytes(await res.arrayBuffer());
    } catch {
      throw new Error("This file isn't a sound the editor can open.");
    }
  })();
  job.catch(() => decoded.delete(path));
  decoded.set(path, job);
  while (decoded.size > MAX_CACHED) {
    const oldest = decoded.keys().next().value;
    if (oldest === undefined) break;
    decoded.delete(oldest);
    measured.delete(oldest);
  }
  return job;
}

/** A file from outside the served folders (dropped, or picked), decoded from its bytes. */
export async function decodeFile(file: File): Promise<Sound> {
  try {
    return await decodeBytes(await file.arrayBuffer());
  } catch {
    throw new Error("This file isn't a sound the editor can open.");
  }
}

/** A take's shape at PEAK_BUCKETS, measured once. */
export function peaksFor(path: string, sound: Sound): number[] {
  const hit = measured.get(path);
  if (hit !== undefined) return hit;
  const p = peaks(sound, PEAK_BUCKETS);
  measured.set(path, p);
  return p;
}

/** Put a sound the editor made where the next read of `path` finds it. */
export function remember(path: string, sound: Sound): void {
  decoded.set(path, Promise.resolve(sound));
}

function base64Of(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** Keep a sound as a new WAV file; resolves to its path. */
export async function keepSound(sound: Sound, name: string): Promise<string> {
  const res = await window.piDesktop.invoke('editor:save-sound', {
    base64: base64Of(encodeWav(sound)),
    name,
  });
  if (!res.ok) throw new Error(res.reason);
  remember(res.path, sound);
  return res.path;
}
