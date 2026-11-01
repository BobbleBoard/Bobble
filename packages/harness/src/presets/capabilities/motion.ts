/**
 * The `motion` capability — HeyGen's HyperFrames, run sealed on this machine
 * (packages/gen-tools/src/motion). The user (2026-10-25): "why don't we use the
 * actual hyperframes framework/project", "everything is headless and it's
 * adapted to CLI".
 *
 * Registered only where the motion module is installed, so in Bash-CLI mode the
 * line exists only there (tool-cli.ts buildCli), like `godot`.
 */
import type { Capability } from './types.js';

export const motion: Capability = {
  name: 'motion',
  summary:
    'Motion graphics as a real video: animated titles, chart races, logo reveals, made from ' +
    'designed blocks and rendered to an MP4 on this machine.',
  guidance:
    process.env.PI_MOTION_COMPOSER_READY === '1'
      ? 'Call motion_make once with the whole brief, in the words the request gives; one call ' +
        'writes and renders the MP4. Look at it with motion_look before saying it is done; to ' +
        'change it, edit the scene page motion_make names and motion_render it again.'
      : 'Find a block with motion_blocks, then motion_make it with the words, colours and numbers ' +
        'the request gives — one call renders the MP4. Look at it with motion_look before saying ' +
        'it is done; to change more than its variables, edit the page motion_make names and ' +
        'motion_render it again.',
  tools: ['motion_blocks', 'motion_make', 'motion_look', 'motion_render', 'motion_check'],
};
