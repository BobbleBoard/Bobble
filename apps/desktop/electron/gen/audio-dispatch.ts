/**
 * A CATALOG AUDIO MODEL + PARAMS → THE RIGHT {@link GenJob} ARM.
 *
 * The audio side of the catalogue was the most complete unreachable thing in the
 * app: eleven models, a fully-specified `run_audio` in the Python worker (voice,
 * speed, lang, `--ref_audio` zero-shot clone, seeds-as-candidate-count), the
 * ComfyUI audio graphs (now Stable Audio 3 small's music and sound-effect builds)
 * and a `GenJob.audio` arm in the protocol — with NO CALLER. `dispatch()` knew
 * `generate` and `generateVideo` and nothing else, so none of it could run.
 *
 * This is the missing middle, and it is deliberately the audio twin of
 * {@link buildVideoJob}: same shape, same injection seams, same "resolve the
 * catalogue entry, normalise the params, pick the arm" job.
 *
 * TWO BACKENDS, THREE KINDS OF SOUND. The split is not cosmetic — it decides
 * which arm of the job is filled in:
 *
 *   speech  → `mlx-audio`                      → the `audio` arm (uv worker, run_audio)
 *   music   → `comfyui` stable-audio-3-music   → the `comfy` arm (graph + loaders)
 *   sfx     → `comfyui` stable-audio-3-sfx     → the `comfy` arm
 *
 * WHY THE KIND IS AN INPUT RATHER THAN INFERRED. A caller asking for a sound
 * effect and a caller asking for narration want different defaults (a 5-second
 * mono bang vs a paragraph read at speed 1.0) and different failure messages.
 * Inferring it from the model id would work right up until someone points a
 * music model at a line of dialogue and gets thirty seconds of singing.
 */
import path from 'node:path';
import {
  type AudioJobSpec,
  type GenJob,
  getWorkflowTemplate,
  type ModalityModel,
} from '@bobble/gen-service';

/** What the caller is asking for — see the file docstring for why this is explicit. */
export type AudioKind = 'speech' | 'music' | 'sfx';

/** Normalised audio parameters, already clamped by the caller. */
export interface AudioJobParams {
  readonly prompt: string;
  readonly kind: AudioKind;
  /** Seconds of audio, for the generative (non-speech) paths. */
  readonly seconds?: number;
  /** Diffusion steps, where the model has them. */
  readonly steps?: number;
  /** `--voice` preset, speech only. */
  readonly voice?: string;
  /** `--speed`, speech only. */
  readonly speed?: number;
  /** `--lang_code`, speech only. */
  readonly lang?: string;
  /** Reference clip for zero-shot voice cloning, speech only. */
  readonly refAudio?: string;
  /** Transcript of {@link refAudio}, for clone models that want it. */
  readonly refText?: string;
  /** A recording to clean (the voice isolator), instead of text to read. */
  readonly isolateFrom?: string;
  /** One per candidate. */
  readonly seeds: readonly number[];
}

/**
 * The ComfyUI graph for a generative audio model.
 *
 * Read off the catalogue entry, which names one for every ComfyUI audio model.
 */
export function audioWorkflowTemplate(model: ModalityModel): string | undefined {
  const explicit = model.comfy?.workflowTemplate;
  if (typeof explicit === 'string' && explicit.length > 0) return explicit;
  return undefined;
}

/**
 * Default length in seconds for a kind.
 *
 * A sound effect is SHORT and a piece of music is not, and getting this wrong is
 * expensive in a way a wrong image size is not: audio generation cost scales
 * with duration, so a 30-second default on an SFX request wastes most of a
 * minute per attempt on sound nobody will keep.
 */
export function defaultSeconds(kind: AudioKind): number {
  if (kind === 'sfx') return 5;
  if (kind === 'music') return 20;
  return 0; // speech is as long as the text takes
}

/**
 * Resolve a catalogue audio model + params into a runnable job.
 *
 * Throws with the model named when the entry cannot support the request — a
 * music graph that is not installed, or a speech model with no resolved
 * mlx-audio repo. Refusing here with a sentence beats handing the worker a spec
 * with an empty `--model` and reading the traceback several seconds later.
 */
export function buildAudioJob(
  model: ModalityModel,
  params: AudioJobParams,
  jobId: string,
  outputDir: string,
): GenJob {
  if (model.modality !== 'audio') {
    throw new Error(`model "${model.id}" is not an audio model`);
  }

  if (model.backend === 'mlx-audio') {
    /*
     * SPEECH. `mlxAudioModel` is the RESOLVED repo, which is not always the
     * provenance repo — CustomVoice's card is `Qwen/Qwen3-TTS-12Hz-0.6B-
     * CustomVoice` while mlx-audio loads mlx-community's 8-bit conversion. Falling back to `repo` when the
     * catalogue has not resolved one keeps entries that happen to agree working,
     * without inventing a value for the ones that do not.
     */
    const resolved = model.mlxAudioModel ?? model.repo;
    if (typeof resolved !== 'string' || resolved.length === 0) {
      throw new Error(`audio model "${model.id}" has no resolved mlx-audio repo to load`);
    }
    const audio: AudioJobSpec = {
      prompt: params.prompt,
      modelId: model.id,
      mlxAudioModel: resolved,
      seeds: params.seeds,
      audioFormat: 'wav',
      ...(params.voice !== undefined
        ? { voice: params.voice }
        : params.refAudio === undefined && DEFAULT_SPEAKER[model.id] !== undefined
          ? { voice: DEFAULT_SPEAKER[model.id] }
          : {}),
      ...(params.speed !== undefined ? { speed: params.speed } : {}),
      ...(params.lang !== undefined ? { lang: params.lang } : {}),
      ...(params.steps !== undefined ? { steps: params.steps } : {}),
      // `refText` is only meaningful WITH `refAudio`; emitting it alone would
      // put a stray --ref_text on a command line that has nothing to clone.
      ...(params.refAudio !== undefined ? { refAudio: params.refAudio } : {}),
      ...(params.refAudio !== undefined && params.refText !== undefined
        ? { refText: params.refText }
        : {}),
      ...(params.isolateFrom !== undefined ? { isolateFrom: params.isolateFrom } : {}),
    };
    return {
      id: jobId,
      modality: 'audio',
      backend: model.backend,
      outputDir,
      audio,
    };
  }

  if (model.backend === 'comfyui') {
    const template = audioWorkflowTemplate(model);
    if (template === undefined) {
      throw new Error(`audio model "${model.id}" has no ComfyUI workflow graph`);
    }
    const seconds = params.seconds ?? defaultSeconds(params.kind);
    /* Only the inputs the graph has a place for. SEEN (the user, 2026-11-25): every
       ACE-Step music job failed with 'template "ace-step-music" has no paramMap
       binding for input "negativePrompt"': ACE-Step takes no negative prompt, and the
       empty one sent to every audio graph made the fill throw. */
    const bound = getWorkflowTemplate(template)?.paramMap ?? {};
    return {
      id: jobId,
      modality: 'audio',
      backend: 'comfyui',
      outputDir,
      comfy: {
        prompt: params.prompt,
        modelId: model.id,
        workflowTemplate: template,
        inputs: {
          prompt: params.prompt,
          ...('negativePrompt' in bound ? { negativePrompt: '' } : {}),
          seconds,
          steps: params.steps ?? model.defaultSteps ?? 8,
        },
        seeds: [...params.seeds],
      },
    };
  }

  throw new Error(`audio model "${model.id}" has no runnable backend (${model.backend})`);
}

/** Where a job's audio lands, named after what was asked for rather than its id. */
export function audioOutputName(kind: AudioKind, prompt: string): string {
  const base = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const fallback = kind === 'speech' ? 'speech' : kind === 'music' ? 'music' : 'sfx';
  return base.length > 0 ? base : fallback;
}

/** Speech models that copy a voice from a clip, best first. */
export const CLONE_SPEECH_MODELS = ['qwen3-tts-1.7b', 'qwen3-tts-0.6b', 'moss-ttsd-8b'] as const;
/** The model the named, built-in voices belong to (Qwen3-TTS CustomVoice). */
export const PRESET_SPEECH_MODEL = 'qwen3-tts-voices';
/** Cleans a recording (keeps the voice); not a reader, so never a speech default. */
export const VOICE_ISOLATOR_MODEL = 'voice-isolator';
/**
 * The speaker a preset model reads in when none was asked for. CustomVoice
 * refuses a request without one; Aiden is its native American English voice.
 */
const DEFAULT_SPEAKER: Readonly<Record<string, string>> = { [PRESET_SPEECH_MODEL]: 'aiden' };

/**
 * The default catalogue model for a kind, from the models actually present.
 * Speech follows the voice: a clip to copy needs a model that clones (the
 * Base checkpoints, which read nothing else well), anything else is read by
 * the built-in voices' model.
 */
export function defaultAudioModel(
  kind: AudioKind,
  models: readonly ModalityModel[],
  opts: { readonly cloning?: boolean } = {},
): ModalityModel | undefined {
  const audio = models.filter((m) => m.modality === 'audio');
  if (kind === 'speech') {
    const speech = audio.filter((m) => m.backend === 'mlx-audio' && m.id !== VOICE_ISOLATOR_MODEL);
    const order: readonly string[] =
      opts.cloning === true ? CLONE_SPEECH_MODELS : [PRESET_SPEECH_MODEL, ...CLONE_SPEECH_MODELS];
    for (const id of order) {
      const hit = speech.find((m) => m.id === id);
      if (hit !== undefined) return hit;
    }
    return speech.find((m) => m.recommended === true) ?? speech[0];
  }
  /*
   * BY KIND, IN ORDER. SEEN (the user, 2026-09-17): "sfx of a door creaking" ran
   * on stable-audio-3-MUSIC — the sfx pick named a model that is no longer in
   * the catalogue and the fallback was "the first ComfyUI audio model", which
   * is the music one. Each kind now names the builds tuned for it, newest
   * first, and only then takes whatever ComfyUI audio model there is.
   */
  const wanted = kind === 'sfx' ? ['stable-audio-3-sfx'] : ['stable-audio-3-music'];
  const comfy = audio.filter((m) => m.backend === 'comfyui');
  for (const id of wanted) {
    const hit = comfy.find((m) => m.id === id);
    if (hit !== undefined) return hit;
  }
  return comfy[0];
}

/** Absolute path helper mirroring the video dispatcher's output convention. */
export function audioOutputDir(root: string, name: string): string {
  return path.join(root, name);
}
