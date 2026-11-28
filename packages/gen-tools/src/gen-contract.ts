/**
 * Wire protocol for the GENERATION bridge — the seam between the pi child (this
 * extension) and the Electron main process that owns the JobQueue + the canvas.
 *
 * Same shape + rationale as the browser-agent bridge (packages/browser-use/
 * protocol.ts): pi extensions run inside the spawned pi child (a separate
 * `ELECTRON_RUN_AS_NODE` process) with no access to `ipcMain` or the heavy
 * Python worker, so the app stands up a token-authed, line-delimited JSON-RPC
 * server on a Unix-domain socket and publishes its path + token on the child's
 * env before spawn. The extension connects and issues `generate`; the app
 * enqueues the job on the JobQueue, streams progress to the canvas (renderer),
 * and answers this request with the produced output paths.
 *
 * Because `generate` blocks until the (multi-second → multi-minute) job finishes,
 * the request timeout here is far larger than the browser bridge's. Pure types +
 * string constants so both sides depend on it without coupling.
 */
import type { GenOutput } from '@bobble/gen-service';

/** Env var carrying the gen bridge socket path (Unix socket / Windows pipe). */
export const GEN_SOCK_ENV = 'PI_GEN_SOCK';
/** Env var carrying the shared secret every request must echo. */
export const GEN_TOKEN_ENV = 'PI_GEN_TOKEN';
/**
 * Env var naming WHICH pi process is asking — `main` for the chat's own pi (the
 * default when unset), a child id for a subagent. The app stamps it on every
 * pi it spawns so a job can be traced back to the chat that started it:
 * deleting a chat stops its generations (the user, 2026-09-23: "clicking delete on
 * a chat should instantly terminate any generation of any kind").
 */
export const GEN_AGENT_ENV = 'BOBBLE_AGENT_ID';

/**
 * RPC methods the app's gen bridge implements.
 *
 * The METHOD NAME is the modality discriminator on the wire: `generate` is
 * image-shaped (mflux/MLX via the uv worker), `generateVideo` is video-shaped
 * (app-side bridge dispatches to `JobQueue → ComfyClient` for LTX/Wan, or the
 * Node HyperFrames runner for motion graphics — NOT the uv worker, whose
 * `dispatch()` deliberately errors on video). `generate` stays image-only so the
 * existing `generate_image` tool is unaffected.
 */
export type GenBridgeMethod =
  | 'generate'
  | 'generateVideo'
  | 'generateAudio'
  /** OmniSVG: text/image → SVG through a short-lived llama-server (omnisvg.ts). */
  | 'generateSvg'
  /** Whether OmniSVG's files are on disk — the connector card's install state. */
  | 'omnisvgStatus'
  /**
   * A motion-graphics video composed from a brief by the motion composer (Orqo
   * Hype, one llama-server per job) on the sealed HyperFrames: motion-compose.ts.
   */
  | 'composeMotion'
  | 'prepareHealthAnswer'
  | 'askDecisionModel'
  | 'warmDecisionModel'
  | 'cancel'
  /**
   * The tool that sent request `params.requestId` stopped waiting for it (its
   * turn was stopped): the app cancels that request's job. No reply.
   */
  | 'abandon'
  | 'listModels';

/** One request on the wire. */
export interface GenBridgeRequest {
  readonly id: number;
  readonly token: string;
  readonly method: GenBridgeMethod;
  readonly params?: Record<string, unknown>;
  /** The asking pi ({@link GEN_AGENT_ENV}); absent = the chat's own pi. */
  readonly agent?: string;
}

/** One response on the wire. Never throws across the boundary. */
export interface GenBridgeResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: string;
}

/** Params for the `generate` method (image modality, phase 1). */
export interface GenerateImageParams {
  readonly prompt: string;
  /** Catalog model id (e.g. `qwen-image-2.1`, `flux2-klein-4b`). Default = catalog default. */
  readonly model?: string;
  /** `<w>x<h>` (e.g. `512x512`). Default 1024x1024. */
  readonly size?: string;
  /** Candidate count (distinct seeds). Default 1. */
  readonly n?: number;
  readonly steps?: number;
  readonly seed?: number;
  /**
   * Classifier-free guidance — how hard the model is pushed to obey the prompt.
   * The worker has always built `--guidance` from it and the ComfyUI param map
   * has always mapped it; nothing ever set it, so the knob that most changes an
   * image after step count was unreachable.
   */
  readonly guidance?: number;
  /**
   * Read the picture back and redraw it (a new seed, at most twice) when a
   * quoted word in the prompt is not painted right. On by default for a single
   * fresh picture; `false` keeps the first draw whatever it says.
   */
  readonly textCheck?: boolean;
  readonly negativePrompt?: string;
  /**
   * An existing picture to work FROM, and how far to travel from it (0..1).
   *
   * Present ⇒ an EDIT rather than a fresh generation: the model starts from
   * these pixels instead of from noise. Every mflux command the worker spawns
   * has always accepted `--image-path` / `--image-strength`; nothing in the app
   * ever set them, so "that again but at sunset" meant describing the whole
   * picture from scratch. Reachable by the MODEL too, not just the studio — a
   * tool that can only ever start from nothing cannot iterate either.
   *
   * `strength` is 0..1 the way you would guess: 0.2 touches it up, 0.8 redraws
   * it. (mflux's flag of that name means the reverse; the worker inverts.)
   */
  readonly inputImage?: string;
  readonly strength?: number;
}

/** Result of a completed `generate`: the job id + every produced output. */
export interface GenerateImageResult {
  readonly jobId: string;
  readonly outputs: readonly GenOutput[];
}

/** Params for the `generateVideo` method (video modality, phase 1). */
export interface GenerateVideoParams {
  readonly prompt: string;
  /**
   * Catalog video model id (`ltx-2.5-distilled`, or the `hyperframes`
   * motion-graphics entry). Default = catalog default video model. The bridge
   * routes by the model's catalog backend: ComfyUI (LTX-2.5) or the Node
   * HyperFrames runner.
   */
  readonly model?: string;
  /** Clip duration in seconds. Default per model/catalog. */
  readonly seconds?: number;
  /** `<w>x<h>` (e.g. `768x512`). Default per model. */
  readonly size?: string;
  /** Frames per second. Default per model. */
  readonly fps?: number;
  /**
   * Denoising steps. Default per model.
   *
   * The image params have always carried this; video did not, so the studio's
   * advanced panel had a Steps field the pipeline discarded. Cost here is per
   * FRAME — a change worth a second on one still is worth a minute on a clip —
   * which is a reason to warn about the knob, not to withhold it.
   */
  readonly steps?: number;
  /** Base RNG seed for reproducibility. */
  readonly seed?: number;
  /** What to avoid in the video. */
  readonly negativePrompt?: string;
}

/**
 * Params for `generateAudio` — speech, music and sound effects.
 *
 * ONE METHOD, THREE SHAPES. `kind` is what decides which arm of the job runs
 * (speech → the uv/mlx-audio worker, music and sfx → a ComfyUI graph) and which
 * of the fields below mean anything. It is an explicit input rather than
 * something inferred from the model id, because a caller asking for narration
 * and a caller asking for a door slam want different defaults and different
 * failure messages — and inferring it works right up until someone points a
 * music model at a line of dialogue and gets thirty seconds of singing.
 */
export interface GenerateAudioParams {
  /** For speech, the text to read. For music and sfx, the description. */
  readonly prompt: string;
  /** What is being asked for. Default `speech`. */
  readonly kind?: 'speech' | 'music' | 'sfx';
  /** Catalog audio model id. Default = the catalogue default for `kind`. */
  readonly model?: string;
  /** Length in seconds — music and sfx only; speech runs as long as its text. */
  readonly seconds?: number;
  /** Diffusion steps, where the model has them. */
  readonly steps?: number;
  /** Built-in voice, speech only (a CustomVoice speaker, e.g. `aiden`). */
  readonly voice?: string;
  /** Speaking rate, speech only. */
  readonly speed?: number;
  /** Language code, speech only (e.g. `a` = American English). */
  readonly lang?: string;
  /**
   * Absolute path to a reference clip for ZERO-SHOT VOICE CLONING, speech only.
   * This is the field that makes the catalogue's "3s zero-shot clone" claims
   * real in-product; without it synthesis uses a preset voice.
   */
  readonly refAudio?: string;
  /** Transcript of {@link refAudio}, for clone models that want it. */
  readonly refText?: string;
  /**
   * Absolute path of a RECORDING TO CLEAN: the voice isolator keeps its voice
   * and removes everything else, and `prompt` is unused (send ''). Implies the
   * `voice-isolator` model.
   */
  readonly isolateFrom?: string;
  /** Base RNG seed. */
  readonly seed?: number;
  /** How many candidates to produce (distinct seeds). Default 1. */
  readonly count?: number;
}

/** Result of a completed `generateAudio`: the job id and every produced clip. */
export interface GenerateAudioResult {
  readonly jobId: string;
  readonly outputs: readonly {
    readonly path: string;
    readonly seed?: number;
    readonly model: string;
    /** Clip length in seconds, when the runner reports one. */
    readonly seconds?: number;
  }[];
}

/**
 * Result of a completed `generateVideo`: the job id, every produced video
 * artifact, and a POSTER FRAME.
 *
 * A chat model can't watch an MP4, so — mirroring the pixels-as-image-blocks
 * self-critique that `generate_image` uses — the app extracts a first/mid frame
 * of the produced video as a still image and returns its path here. The
 * `generate_video` tool attaches that frame as an `image` block so a
 * vision-capable model can SEE (and, in phase 2, critique) its own output.
 * `posterFramePath` is absent when frame extraction failed (the video paths in
 * `outputs` are still valid).
 */
export interface GenerateVideoResult {
  readonly jobId: string;
  readonly outputs: readonly GenOutput[];
  /** Path to a still frame of the produced video, for model self-critique. */
  readonly posterFramePath?: string;
}

/** A catalog entry summary returned by `listModels` (model-viewer surfacing). */
export interface GenModelSummary {
  readonly id: string;
  readonly modality: string;
  readonly label: string;
  readonly license: string;
  readonly commercialUse: boolean;
  readonly runsLocally: boolean;
  readonly reserved: boolean;
}

/** Result of `prepareHealthAnswer`: where the health model is, and what it looked up. */
export interface HealthPrepared {
  readonly ready: boolean;
  readonly why?: string;
  readonly baseUrl?: string;
  readonly modelId?: string;
  readonly modelName?: string;
  readonly window?: number;
  readonly terms?: readonly string[];
  readonly sources?: readonly {
    readonly title: string;
    readonly url: string;
    readonly publisher: string;
    readonly text: string;
  }[];
}

/** Params for `composeMotion`. */
export interface ComposeMotionParams {
  /** What the video shows and says; quoted words appear as written. */
  readonly brief: string;
  /** The working folder: the project goes under `<cwd>/motion/<name>/`. */
  readonly cwd?: string;
  readonly name?: string;
  /** 16:9, 9:16, 1:1 or 4:5; else what the brief says in words. */
  readonly format?: string;
  /** The language of the words on screen, in Portuguese as the model's briefs are (`inglês`). */
  readonly language?: string;
}

/** Result of `composeMotion`. */
export interface ComposeMotionResult {
  readonly ok: boolean;
  /** The joined video, when any scene rendered. */
  readonly file?: string;
  readonly project: string;
  readonly seconds?: number;
  readonly scenes: ReadonlyArray<{
    readonly id: string;
    readonly duration: number;
    readonly clean: boolean;
    readonly issues: readonly string[];
    readonly rendered: boolean;
  }>;
  readonly why?: string;
}
