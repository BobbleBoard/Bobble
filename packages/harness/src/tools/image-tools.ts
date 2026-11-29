/**
 * `generate_image` + `edit_image` — image generation and editing as ORDINARY
 * CHAT TOOLS, so the text agent can make and revise pictures inline instead of
 * the user having to open the 3D studio's Image panel.
 *
 * Both run on-device through the app's image model (Qwen-Image 2.1 Turbo draws,
 * Qwen-Image 2.1 edits, MLX on Metal) via the app bridge — see
 * image-bridge-client.ts for why a socket and not a direct call.
 *
 * ## How the picture reaches the chat
 * The result's first text line is a `pd-file://` URL for the PNG. That is the
 * app's own media scheme (canvas-main.ts): the renderer streams the bytes off
 * disk, and the chat's activity mapping turns that URL into the inline
 * `ThreadImage` under the tool row. Deliberately NOT a base64 data URI: a 1024px
 * PNG is ~1.4 MB, which base64s to ~1.9 MB of tool-result text that would land
 * in BOTH the session JSONL and the model's context on every subsequent turn —
 * hundreds of thousands of tokens to say "here is a picture". A URL is ~90 bytes
 * and renders identically.
 *
 * The second line is the plain absolute path, so the model can feed it straight
 * back to `edit_image` (or to the 3D studio) without parsing a URL.
 */
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import type {
  AgentToolResult,
  AgentToolUpdateCallback,
  ExtensionAPI,
} from '@mariozechner/pi-coding-agent';
import { Type } from '@sinclair/typebox';
import type { BridgeNoteFn, ImageBridge, ImageBridgeResult } from './image-bridge-client.js';
import { imageBridgeFromEnv } from './image-bridge-client.js';
import { memoryWaitLine } from './memory-wait.js';

export const GENERATE_IMAGE_TOOL = 'generate_image';
export const EDIT_IMAGE_TOOL = 'edit_image';

interface ImageToolDetails {
  ok: boolean;
  path?: string;
  error?: string;
  [k: string]: unknown;
}

/**
 * An absolute path → the app's `pd-file://` media URL. Mirrors
 * apps/desktop/src/chat/canvas/file-preview.ts (`fileUrl`) and the studio's
 * `pdUrl`; the scheme's host is `f` and each path segment is URL-encoded.
 */
export function pdFileUrl(absPath: string): string {
  return `pd-file://f${absPath.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * A failure the MODEL reads and can relay ("the edit model isn't downloaded
 * yet"), rather than a thrown exception. Matches the repo's other generation
 * tools: the reasons here are all actionable by the user, so they belong in the
 * conversation instead of in a stack trace.
 */
/** A held picture, told to the model as it waits (memory-wait.ts; model-tools' twin). */
function waitUpdates(
  onUpdate: AgentToolUpdateCallback<ImageToolDetails> | undefined,
): BridgeNoteFn | undefined {
  if (onUpdate === undefined) return undefined;
  return (note) => {
    if (note.wait !== true) return;
    onUpdate({
      content: [{ type: 'text', text: memoryWaitLine(note.text, 'picture') }],
      details: { ok: true, waiting: true },
    });
  };
}

function errorResult(tool: string, message: string): AgentToolResult<ImageToolDetails> {
  return {
    content: [{ type: 'text', text: `${tool} failed: ${message}` }],
    details: { ok: false, error: message },
  };
}

/** Shape the bridge's answer into the tool result the chat renders. */
export function imageToolResult(
  tool: string,
  verb: string,
  result: ImageBridgeResult,
): AgentToolResult<ImageToolDetails> {
  if (!result.ok) return errorResult(tool, result.error);
  /*
   * A SMALL LOOK, NEVER THE PICTURE. The image itself stays a URL (the whole
   * point: a 1024² PNG as base64 in a small model's context and its saved
   * chat), but the model gets a ~384 px preview to judge what it made against
   * what was asked — the user: images are "mainly observe + improve loop".
   */
  const look = result.preview;
  return {
    content: [
      {
        type: 'text',
        // Line 1 is the renderable URL (the chat picks the first media URL out
        // of the result text); line 2 is the path for a follow-up edit.
        text:
          `${pdFileUrl(result.path)}\n${verb} ${result.path}` +
          (look !== undefined
            ? '\nA small preview is attached: check it against what was asked, and edit again if it misses.'
            : ''),
      },
      ...(look !== undefined
        ? [{ type: 'image' as const, data: look.data, mimeType: look.mimeType }]
        : []),
    ],
    details: { ok: true, path: result.path },
  };
}

const GenerateParams = Type.Object({
  prompt: Type.String({
    description:
      'What to draw. Be specific about subject, composition, style and lighting — this is a ' +
      'text-to-image model, not a chat model.',
  }),
});

const EditParams = Type.Object({
  image_path: Type.String({
    description:
      'Absolute path of the image to edit — e.g. the path a previous generate_image returned.',
  }),
  instruction: Type.String({
    description:
      'The change to make, in plain language: "make the jacket red", "put it on a beach at ' +
      'sunset", "remove the hat". This is an instruction-following edit — it keeps the rest of ' +
      'the picture, so do NOT re-describe the whole image and do NOT describe a mask or region.',
  }),
});

/**
 * Register the image tools onto `pi`.
 *
 * GRACEFUL DEGRADATION: with no bridge (a plain CLI pi outside Pi Desktop) the
 * tools are NOT registered — the model never sees a capability the machine
 * can't honour, so there is nothing to fail and nothing to hang. Pass an
 * explicit bridge in tests.
 */
/**
 * Is the dedicated gen-tools extension going to provide these instead?
 *
 * It publishes its own bridge env (`PI_GEN_SOCK`) and is loaded only when the
 * experimental-generation flag is on. When it IS loaded, both packages tried to
 * register `generate_image`, pi rejected the duplicate, and the whole gen-tools
 * extension failed to load — which made pi EXIT AT STARTUP, which made the app
 * silently respawn it with NO EXTENSIONS AT ALL.
 *
 * So turning generation on did not add generation: it removed every tool in the
 * app — browser, files, everything — and said nothing. Measured live; the cause
 * was one line of pi's stderr that nothing was keeping.
 *
 * One owner per tool name. gen-tools owns generation when it is present (it also
 * has `generate_video`, the HyperFrames path, which this module never had), and
 * these register only when it is absent.
 */
function genToolsWillRegister(env: Record<string, string | undefined>): boolean {
  const sock = env.PI_GEN_SOCK;
  return typeof sock === 'string' && sock.length > 0;
}

export function registerImageTools(
  pi: ExtensionAPI,
  bridge: ImageBridge | null = imageBridgeFromEnv(),
  env: Record<string, string | undefined> = process.env,
): void {
  if (bridge === null) return;

  /*
   * GEN-TOOLS OWNS BOTH NAMES NOW (2026-11-25). It used to own only
   * `generate_image`, so this kept `edit_image` alive on the 3D studio's
   * Mage-Flow-Edit-Turbo. That is what the chat's every edit ran on, a model
   * most Macs do not have: "is not downloaded yet. Open Bobble 3D → Image",
   * with no card, while generation itself ran Qwen-Image 2.1. gen-tools now
   * edits with the same model it draws with, through the app's install gate.
   * One owner per NAME is still the rule (a duplicate made pi exit at startup),
   * so with gen-tools present this registers nothing.
   */
  if (genToolsWillRegister(env)) return;
  pi.registerTool({
    name: GENERATE_IMAGE_TOOL,
    label: 'Generate Image',
    description:
      'Generate an image from a text prompt, on-device (Qwen-Image 2.1 Turbo on Apple-Silicon MLX). ' +
      'The image is shown INLINE in the chat and the result gives you its path on disk, which ' +
      'you can pass to edit_image to revise it. Takes roughly 40 seconds; the first call ever ' +
      'also downloads the model, which takes longer. Only one generation runs at a time on ' +
      'this machine.',
    promptSnippet:
      'generate_image: make an image from a text prompt (on-device); it renders inline in the chat.',
    parameters: GenerateParams,
    async execute(
      _toolCallId,
      params,
      signal,
      onUpdate,
    ): Promise<AgentToolResult<ImageToolDetails>> {
      const prompt = params.prompt.trim();
      if (prompt === '') return errorResult(GENERATE_IMAGE_TOOL, 'prompt is empty');
      return imageToolResult(
        GENERATE_IMAGE_TOOL,
        'Generated image saved at',
        await bridge.generateImage(prompt, signal, waitUpdates(onUpdate)),
      );
    },
  });

  pi.registerTool({
    name: EDIT_IMAGE_TOOL,
    label: 'Edit Image',
    description:
      'Edit an existing image with a plain-language instruction ("make the jacket red"), ' +
      'on-device (Qwen-Image 2.1 on Apple-Silicon MLX). It follows the instruction and ' +
      'leaves the rest of the picture alone — no mask, no region, no full re-description. The ' +
      'edited image is shown INLINE in the chat and saved as a NEW file; the original is left ' +
      'untouched, so you can keep iterating. Use the path a previous generate_image or ' +
      'edit_image returned.',
    promptSnippet:
      'edit_image: change an existing image from a plain-language instruction; renders inline in the chat.',
    parameters: EditParams,
    async execute(
      _toolCallId,
      params,
      signal,
      onUpdate,
    ): Promise<AgentToolResult<ImageToolDetails>> {
      const raw = params.image_path.trim();
      const instruction = params.instruction.trim();
      if (raw === '') return errorResult(EDIT_IMAGE_TOOL, 'image_path is empty');
      /* A relative path means the working folder — the folder the picture was
         saved in — not the app's own cwd, which is where the bridge would have
         looked (WORKSPACE_ROOT_ENV is the harness's live folder; see
         saveOutputs in gen-tools for the measured miss). */
      const expanded = raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw;
      const imagePath = isAbsolute(expanded)
        ? expanded
        : resolve(env.BOBBLE_WORKSPACE_ROOT ?? process.cwd(), expanded);
      if (instruction === '') return errorResult(EDIT_IMAGE_TOOL, 'instruction is empty');
      return imageToolResult(
        EDIT_IMAGE_TOOL,
        'Edited image saved at',
        await bridge.editImage(imagePath, instruction, signal, waitUpdates(onUpdate)),
      );
    },
  });
}
