/**
 * YOUR VOICES — voices cloned from a clip, kept across launches — and the
 * sample each voice has read, so ▶ beside a voice plays at once the second
 * time.
 *
 * A cloned voice is not a model: it is a name and a few seconds of someone
 * speaking, handed to a speech model that can copy a voice (`refAudio`) each
 * time it reads. So keeping one is keeping a name and a path. localStorage,
 * like the app's other small habits; a blocked storage costs only the memory.
 */
import { create } from 'zustand';
import type { Voice } from './audio-model';

const VOICES_KEY = 'pd-audio-voices-v1';
const SAMPLES_KEY = 'pd-audio-voice-samples-v1';

export interface ClonedVoice {
  readonly id: string;
  readonly name: string;
  readonly clip: string;
  /** How long the clip is, for "From a 6 s clip". */
  readonly seconds?: number;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const data = JSON.parse(raw) as unknown;
    return (data ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked storage costs the memory, nothing more.
  }
}

function readVoices(): ClonedVoice[] {
  const data = read<unknown>(VOICES_KEY, []);
  if (!Array.isArray(data)) return [];
  return data.filter(
    (v): v is ClonedVoice =>
      v !== null &&
      typeof v === 'object' &&
      typeof (v as ClonedVoice).id === 'string' &&
      typeof (v as ClonedVoice).name === 'string' &&
      typeof (v as ClonedVoice).clip === 'string',
  );
}

interface VoicesState {
  readonly voices: readonly ClonedVoice[];
  /** Voice id → the file of its sample reading. */
  readonly samples: Readonly<Record<string, string>>;
  readonly add: (v: ClonedVoice) => void;
  readonly remove: (id: string) => void;
  readonly setSample: (voice: string, path: string) => void;
}

export const useVoices = create<VoicesState>((set, get) => ({
  voices: readVoices(),
  samples: read<Record<string, string>>(SAMPLES_KEY, {}),
  add: (v) => {
    const voices = [...get().voices.filter((x) => x.id !== v.id), v];
    write(VOICES_KEY, voices);
    set({ voices });
  },
  remove: (id) => {
    const voices = get().voices.filter((x) => x.id !== id);
    write(VOICES_KEY, voices);
    set({ voices });
  },
  setSample: (voice, path) => {
    const samples = { ...get().samples, [voice]: path };
    write(SAMPLES_KEY, samples);
    set({ samples });
  },
}));

/** A cloned voice as the Voice list shows it. */
export function asVoice(v: ClonedVoice): Voice {
  return {
    id: v.id,
    name: v.name,
    note:
      v.seconds !== undefined
        ? `From a ${Math.max(1, Math.round(v.seconds))} s clip`
        : 'From a clip',
    clip: v.clip,
  };
}

// E2E hook, on the same `?piE2E` opt-in as the other stores.
if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('piE2E')) {
  (window as unknown as { __audio_voices?: () => typeof useVoices }).__audio_voices = () =>
    useVoices;
}
