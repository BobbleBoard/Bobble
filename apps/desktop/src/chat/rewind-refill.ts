/**
 * WHAT A REWOUND MESSAGE PUTS BACK IN THE COMPOSER: the words as they were typed
 * and everything that went with them, as the composer itself holds them, so
 * sending it again sends the same message. Unlike an edit (which re-sends text,
 * so a picture comes back as its file), a rewind puts the picture back as a
 * picture: its pixels are on the message.
 */
import type { UserMsg } from '@bobble/engine';
import { baseName, PASTED_NAME, splitAttachedFiles } from './attached-files';
import type { Refill, RefillAttachment } from './composer/refill-store';

export function refillFrom(
  message: Pick<UserMsg, 'text' | 'agentText' | 'images'>,
  /** The chat's workspace, where the message's `attachments/…` are. */
  workspace?: string | null,
): Refill {
  const split = splitAttachedFiles(message.agentText ?? message.text, workspace);
  const pixels = message.images ?? [];
  // The n-th picture line is the n-th picture, trusted only when the counts agree.
  const paths = split.images.length === pixels.length ? split.images.map((r) => r.path) : [];
  const attachments: RefillAttachment[] = [
    ...pixels.map((dataUri, i): RefillAttachment => {
      const path = paths[i];
      return {
        id: crypto.randomUUID(),
        kind: 'image',
        name: path !== undefined ? baseName(path) : 'image',
        dataUri,
        ...(path !== undefined ? { path } : {}),
      };
    }),
    // A picture named by its file with no pixels on the message: its file, as an edit does.
    ...(paths.length === 0 ? split.images : []).map(
      (r): RefillAttachment => ({
        id: crypto.randomUUID(),
        kind: 'file',
        name: r.name,
        path: r.path,
      }),
    ),
    ...split.refs.map(
      (r): RefillAttachment => ({
        id: crypto.randomUUID(),
        kind: r.kind === 'folder' ? 'folder' : 'file',
        name: r.name,
        path: r.path,
      }),
    ),
    ...split.files.map(
      (f): RefillAttachment => ({
        id: crypto.randomUUID(),
        kind: 'text',
        name: f.name,
        text: f.text,
        ...(f.path !== undefined ? { path: f.path } : {}),
        ...(f.path === undefined && f.name === PASTED_NAME ? { pasted: true } : {}),
      }),
    ),
    ...split.quotes.map(
      (text): RefillAttachment => ({
        id: crypto.randomUUID(),
        kind: 'quote',
        name: 'Reference',
        text,
      }),
    ),
  ];
  return { text: split.text, attachments };
}
