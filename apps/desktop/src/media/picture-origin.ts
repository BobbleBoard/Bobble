/**
 * WHAT MADE A PICTURE — which decides what the bar under it in the viewer does.
 *
 * The user (2026-10-24): "if it's a generated image vs made some other way that
 * input bar should trigger something different and appropriate accordingly."
 * The viewer's bar was "Edit image" for every picture, and that bar runs the
 * image model over the picture. For a picture an image model drew, or a photo
 * of yours, that is the edit you mean. For a chart, a drawing, a rendered page,
 * a screenshot or an animation's frame, the image model would repaint the
 * picture and garble what made it: the thing to change is what the chat made it
 * from, so the bar asks the chat.
 *
 *  - `generated`: an image model's output. The gen service names every one
 *    `cand<N>_seed<seed>.<ext>` (and so does an edit of one).
 *  - `photo`: a picture you brought — attached, pasted or dropped. Its opener
 *    says so; a path under ~/Bobble/attachments says so too.
 *  - `made`: anything else the chat made with a tool or code.
 *
 * Pure, so the rule is tested without a window.
 */

export type PictureOrigin = 'generated' | 'photo' | 'made';

const GENERATED = /\/cand\d+_seed\d+\.(?:png|jpe?g|webp)$/i;
const ATTACHED = /\/Bobble\/attachments\//;

export function pictureOrigin(path: string): PictureOrigin {
  if (GENERATED.test(path)) return 'generated';
  if (ATTACHED.test(path)) return 'photo';
  return 'made';
}

/** The bar runs the image model on these; on the rest it asks the chat. */
export function editsWithImageModel(origin: PictureOrigin): boolean {
  return origin !== 'made';
}
