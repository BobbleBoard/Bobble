/**
 * The `motion` capability — HeyGen's HyperFrames, run sealed on this machine
 * (packages/gen-tools/src/motion). The user (2026-10-25): "why don't we use the
 * actual hyperframes framework/project", "everything is headless and it's
 * adapted to CLI".
 *
 * Registered only where the motion module is installed, so in Bash-CLI mode the
 * line exists only there (tool-cli.ts buildCli), like `godot`. The model writes the
 * page; blocks are pieces for common parts (the user, 2026-11-07: "steer away from
 * template sort of things").
 */
import type { Capability } from './types.js';

export const motion: Capability = {
  name: 'motion',
  summary:
    'Motion graphics as a real video you write: an HTML page animated with GSAP, or three.js ' +
    'and canvas drawn from the time (HyperFrames), rendered to an MP4 on this machine.',
  guidance:
    process.env.PI_MOTION_COMPOSER_READY === '1'
      ? 'Call motion_make once with the whole brief, in the words the request gives; one call ' +
        'writes and renders the MP4. Look at it with motion_look before saying it is done; to ' +
        'change it, edit the scene page motion_make names and motion_render it again.'
      : 'Write the video yourself: motion_new makes the project and says the render contract; ' +
        'write its index.html for this request, then motion_check, motion_render and ' +
        'motion_look, and fix what the frames show. motion_blocks has ready pieces for common ' +
        'parts (a lower third, a counter) when one saves work.',
  tools: ['motion_new', 'motion_blocks', 'motion_make', 'motion_look', 'motion_render', 'motion_check'],
};
