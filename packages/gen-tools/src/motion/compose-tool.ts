/**
 * `generate_video`'s motion-graphics path, COMPOSED from the brief.
 *
 * Where the motion composer is on disk (PI_MOTION_COMPOSER_READY), a
 * motion-graphics video is written for this brief by a model trained to write
 * HyperFrames (motion-compose.ts in the app, motion/compose.ts here), instead of
 * a registry block with the brief's quoted words in its headline — which shows
 * the block's own demo copy when the brief quotes nothing (MEASURED 2026-10-25:
 * "PRESSURE MOVES THROUGH TYPE" for two of three briefs). If the composer
 * cannot make it, the block path still does, and the result says why.
 */
import path from 'node:path';
import type { AgentToolResult } from '@mariozechner/pi-coding-agent';
import type { GenBridge } from '../gen-bridge-client.js';
import type { ComposeMotionResult } from '../gen-contract.js';

type Result = AgentToolResult<Record<string, unknown>>;

const text = (t: string, isError = false, details: Record<string, unknown> = {}): Result =>
  ({ content: [{ type: 'text', text: t }], details, isError }) as unknown as Result;

/** What the composer made, said the way `motion_make`'s result says it. */
export function composedText(r: ComposeMotionResult): string {
  const lines = [
    `Composed from the brief: ${r.scenes.length} scene${r.scenes.length === 1 ? '' : 's'}` +
      (r.seconds !== undefined ? `, ${r.seconds.toFixed(1)} s` : '') +
      ':',
    r.file ?? '',
  ];
  const rough = r.scenes.filter((s) => !s.clean && s.rendered);
  if (rough.length > 0) {
    lines.push(
      `Still flagged by HyperFrames' check: ${rough
        .map((s) => `${s.id} (${s.issues.slice(0, 2).join('; ')})`)
        .join(' · ')}.`,
    );
  }
  lines.push(
    `Project: ${r.project} — each scene is scenes/<id>/index.html, rendered on its own and ` +
      'joined. motion_look shows frames of a scene; edit its page, then motion_render it.',
  );
  return lines.filter((l) => l !== '').join('\n');
}

export async function composeFromPrompt(
  bridge: GenBridge,
  input: { prompt: string; cwd: string; signal?: AbortSignal },
  fallback: (input: { prompt: string; cwd: string; signal?: AbortSignal }) => Promise<Result>,
): Promise<Result> {
  let why = '';
  try {
    const r = await bridge.request<ComposeMotionResult>(
      'composeMotion',
      { brief: input.prompt, cwd: input.cwd, language: 'inglês' },
      input.signal,
    );
    if (r.file !== undefined) {
      return text(composedText(r), false, {
        file: r.file,
        project: r.project,
        composed: true,
        name: path.basename(r.project),
      });
    }
    why = r.why ?? 'no scene rendered';
  } catch (err) {
    if (input.signal?.aborted === true) throw err;
    why = err instanceof Error ? err.message : String(err);
  }
  const made = await fallback(input);
  const said = (made.content as { type: string; text?: string }[])
    .map((c) => c.text ?? '')
    .join('\n');
  return {
    ...made,
    content: [
      {
        type: 'text',
        text: `The composer could not make it (${why}), so a block was used.\n${said}`,
      },
    ],
  } as Result;
}
