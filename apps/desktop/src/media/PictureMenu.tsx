/**
 * RIGHT-CLICK A PICTURE (the user, 2026-11-23: "right-click a picture → Copy, Attach in
 * chat"). Anywhere one is drawn — a generated card, a picture in a message, the image
 * viewer's stage, a thumbnail in a working block — a right-click offers the two things
 * a person wants from a picture they are looking at: put it on the clipboard, or put it
 * in the message they are writing.
 *
 * One listener on the document rather than a menu on every picture: pictures are drawn
 * by a dozen components, and a picture that forgot to opt in would be the one someone
 * right-clicks. The app has no context menu of its own anywhere else, so nothing is
 * taken away from other elements. A picture is an <img> whose source is a file the app
 * serves (pd-file://) or pixels (data:image/…); the menu is the app's own dropdown.
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconChat,
  IconCopy,
} from '@bobble/ui';
import { type JSX, useEffect, useState } from 'react';
import { pdFilePath } from '../chat/thread-media';
import { copyFile } from './media-actions';
import { sendToChat } from './send-to-chat';

interface Target {
  x: number;
  y: number;
  /** The picture's file, when the app serves it from one. */
  path?: string;
  /** Its pixels, when it has no file (a pasted picture in a message). */
  dataUrl?: string;
  name: string;
}

/** The picture under a right-click, if it is one. */
function pictureAt(el: EventTarget | null): Omit<Target, 'x' | 'y'> | null {
  if (!(el instanceof HTMLImageElement)) return null;
  const src = el.currentSrc || el.src;
  const path = src.startsWith('pd-file://') ? pdFilePath(src) : undefined;
  if (path !== undefined) return { path, name: path.split('/').pop() ?? 'picture.png' };
  if (src.startsWith('data:image/')) return { dataUrl: src, name: 'picture.png' };
  return null;
}

/** A file for the picture: its own, or its pixels saved once. */
async function fileFor(t: Target): Promise<string | null> {
  if (t.path !== undefined) return t.path;
  if (t.dataUrl === undefined) return null;
  const saved = await window.piDesktop.invoke('attachments:save-image', { dataUrl: t.dataUrl });
  return saved.ok && saved.path !== undefined ? saved.path : null;
}

export function PictureMenu(): JSX.Element | null {
  const [target, setTarget] = useState<Target | null>(null);

  useEffect(() => {
    const onMenu = (e: MouseEvent): void => {
      const pic = pictureAt(e.target);
      if (pic === null) return;
      e.preventDefault();
      setTarget({ ...pic, x: e.clientX, y: e.clientY });
    };
    document.addEventListener('contextmenu', onMenu, true);
    return () => document.removeEventListener('contextmenu', onMenu, true);
  }, []);

  if (target === null) return null;
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) setTarget(null);
      }}
    >
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: target.x, top: target.y, width: 0, height: 0 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        data-testid="picture-menu"
        className="pd-picture-menu"
      >
        <DropdownMenuItem
          icon={<IconCopy size={15} />}
          onSelect={() => {
            void fileFor(target).then((path) => (path !== null ? copyFile(path) : false));
          }}
        >
          Copy
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={<IconChat size={15} />}
          onSelect={() => {
            void fileFor(target).then((path) => {
              if (path !== null) void sendToChat({ path, name: target.name, kind: 'image' });
            });
          }}
        >
          Attach in chat
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
