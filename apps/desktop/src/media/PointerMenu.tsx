/**
 * A MENU WHERE THE POINTER IS: the shell every right-click menu in the app opens in
 * (a picture anywhere, a video card). The app's own dropdown, anchored to a zero-size
 * point at the click, so the rows, keyboard and dismissal are the menus' own. One
 * shell, so the right-click menus look alike (`.pd-context-menu`).
 */
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@bobble/ui';
import type { JSX, ReactNode } from 'react';

export interface PointerAt {
  readonly x: number;
  readonly y: number;
}

export function PointerMenu({
  at,
  onClose,
  testid,
  children,
}: {
  at: PointerAt;
  onClose: () => void;
  testid?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: at.x, top: at.y, width: 0, height: 0 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        data-testid={testid}
        className="pd-context-menu"
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
