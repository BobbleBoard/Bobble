import { clsx } from 'clsx';
import { DropdownMenu as RD } from 'radix-ui';
import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from 'react';
import { forwardRef } from 'react';
import { IconCheck, IconChevronRight } from './icons.tsx';
import { MenuRowContent, menuItemClass } from './menu-parts.tsx';

/**
 * DropdownMenu — spec-dropdown-menu.md, on Radix. Surface + rows are the
 * shared .pd-menu* family; motion is the tokenized flavor preset (claude
 * panel-in w/ 30ms stagger vs codex dropdown-enter).
 */

/**
 * HOW FAR EVERY MENU OPENS FROM ITS BUTTON, in px — one number for all of them
 * (the user, 2026-11-30: menus "need to have their menus to be uniformly close to
 * their buttons, currently they feel too far"). MEASURED before: 4.9 px under the
 * composer's +, 8.9 px for the chips under the composer (which then sat on the
 * composer's own edge, "snapped to the bottom of the composer"), 7 px for the ▾
 * by the chat's name.
 */
export const MENU_GAP = 4;

export const DropdownMenu = RD.Root;
export const DropdownMenuGroup = RD.Group;
export const DropdownMenuSub = RD.Sub;
export const DropdownMenuRadioGroup = RD.RadioGroup;

export const DropdownMenuTrigger = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<typeof RD.Trigger>
>(function DropdownMenuTrigger({ className, ...rest }, ref) {
  return <RD.Trigger ref={ref} className={clsx('pd-menu-trigger', className)} {...rest} />;
});

const availableHeight = {
  '--pd-menu-max-height': 'var(--radix-dropdown-menu-content-available-height)',
} as CSSProperties;

/**
 * A row's one-letter shortcut, pressed while its menu is open, acts on that row — the
 * way Claude's sidebar menu does (P pins, R renames, D deletes). Radix's own typeahead
 * only moves the highlight to a row starting with the letter; a row that names its
 * letter (`shortcut`) is chosen instead.
 */
export function pressShortcut(
  menu: HTMLElement,
  e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean },
): boolean {
  if (e.key.length !== 1 || e.altKey || e.ctrlKey || e.metaKey) return false;
  const key = e.key.toUpperCase();
  for (const el of menu.querySelectorAll<HTMLElement>('[data-shortcut]')) {
    if (el.dataset.shortcut !== key || el.closest('[role="menu"]') !== menu) continue;
    if (el.dataset.disabled !== undefined || el.getAttribute('aria-disabled') === 'true') continue;
    el.click();
    return true;
  }
  return false;
}

export const DropdownMenuContent = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<typeof RD.Content>
>(function DropdownMenuContent(
  { className, sideOffset = MENU_GAP, collisionPadding = 8, style, onKeyDown, ...rest },
  ref,
) {
  return (
    <RD.Portal>
      <RD.Content
        ref={ref}
        className={clsx('pd-menu', className)}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        style={{ ...availableHeight, ...style }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (!e.defaultPrevented && pressShortcut(e.currentTarget, e)) e.preventDefault();
        }}
        {...rest}
      />
    </RD.Portal>
  );
});

export interface DropdownMenuItemProps extends ComponentPropsWithoutRef<typeof RD.Item> {
  icon?: ReactNode;
  description?: ReactNode;
  hint?: ReactNode;
  danger?: boolean;
  /** One letter, shown at the row's end, that chooses the row while the menu is open. */
  shortcut?: string;
}

export const DropdownMenuItem = forwardRef<HTMLDivElement, DropdownMenuItemProps>(
  function DropdownMenuItem(
    { icon, description, hint, danger, shortcut, className, children, ...rest },
    ref,
  ) {
    const letter = shortcut?.slice(0, 1).toUpperCase();
    return (
      <RD.Item
        ref={ref}
        className={menuItemClass({ danger, descriptive: description !== undefined, className })}
        data-shortcut={letter}
        {...rest}
      >
        <MenuRowContent
          icon={icon}
          description={description}
          hint={
            hint ??
            (letter === undefined ? undefined : (
              <span className="pd-menu-shortcut" aria-hidden="true">
                {letter}
              </span>
            ))
          }
        >
          {children}
        </MenuRowContent>
      </RD.Item>
    );
  },
);

export interface DropdownMenuCheckboxItemProps
  extends ComponentPropsWithoutRef<typeof RD.CheckboxItem> {
  hint?: ReactNode;
}

export const DropdownMenuCheckboxItem = forwardRef<HTMLDivElement, DropdownMenuCheckboxItemProps>(
  function DropdownMenuCheckboxItem({ hint, className, children, ...rest }, ref) {
    return (
      <RD.CheckboxItem ref={ref} className={menuItemClass({ className })} {...rest}>
        {children}
        <span className="pd-menu-check">
          <RD.ItemIndicator>
            <IconCheck size={14} />
          </RD.ItemIndicator>
        </span>
        {hint !== undefined ? <span className="pd-menu-hint">{hint}</span> : null}
      </RD.CheckboxItem>
    );
  },
);

/**
 * A row that turns something on or off — the connector switches in the
 * composer's "+ › Connectors" (the user's reference: an icon, a name, a switch at
 * the right). Semantically a checkbox item (`menuitemcheckbox`, aria-checked),
 * drawn with the Switch's own track and thumb so it reads as the settings
 * switch it is. The switch is a picture, not a second control: one row, one
 * focus stop. Flipping it keeps the menu open — the next switch is usually the
 * next thing touched.
 */
export interface DropdownMenuSwitchItemProps
  extends Omit<ComponentPropsWithoutRef<typeof RD.CheckboxItem>, 'onSelect'> {
  icon?: ReactNode;
  checked: boolean;
  onSelect?: () => void;
}

export const DropdownMenuSwitchItem = forwardRef<HTMLDivElement, DropdownMenuSwitchItemProps>(
  function DropdownMenuSwitchItem({ icon, checked, onSelect, className, children, ...rest }, ref) {
    const state = checked ? 'checked' : 'unchecked';
    return (
      <RD.CheckboxItem
        ref={ref}
        className={menuItemClass({ className })}
        checked={checked}
        onSelect={(e) => {
          e.preventDefault();
          onSelect?.();
        }}
        {...rest}
      >
        <MenuRowContent icon={icon}>{children}</MenuRowContent>
        <span className="pd-menu-switch" aria-hidden="true">
          <span className="pd-switch pd-switch--sm" data-state={state}>
            <span className="pd-switch-thumb" data-state={state} />
          </span>
        </span>
      </RD.CheckboxItem>
    );
  },
);

export interface DropdownMenuRadioItemProps extends ComponentPropsWithoutRef<typeof RD.RadioItem> {
  description?: ReactNode;
}

export const DropdownMenuRadioItem = forwardRef<HTMLDivElement, DropdownMenuRadioItemProps>(
  function DropdownMenuRadioItem({ description, className, children, ...rest }, ref) {
    return (
      <RD.RadioItem
        ref={ref}
        className={menuItemClass({ descriptive: description !== undefined, className })}
        {...rest}
      >
        <MenuRowContent description={description}>{children}</MenuRowContent>
        <span className="pd-menu-check">
          <RD.ItemIndicator>
            <IconCheck size={14} />
          </RD.ItemIndicator>
        </span>
      </RD.RadioItem>
    );
  },
);

export const DropdownMenuLabel = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<typeof RD.Label>
>(function DropdownMenuLabel({ className, ...rest }, ref) {
  return <RD.Label ref={ref} className={clsx('pd-menu-label', className)} {...rest} />;
});

export const DropdownMenuSeparator = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<typeof RD.Separator>
>(function DropdownMenuSeparator({ className, ...rest }, ref) {
  return <RD.Separator ref={ref} className={clsx('pd-menu-separator', className)} {...rest} />;
});

export interface DropdownMenuSubTriggerProps
  extends ComponentPropsWithoutRef<typeof RD.SubTrigger> {
  icon?: ReactNode;
}

export const DropdownMenuSubTrigger = forwardRef<HTMLDivElement, DropdownMenuSubTriggerProps>(
  function DropdownMenuSubTrigger({ icon, className, children, ...rest }, ref) {
    return (
      <RD.SubTrigger ref={ref} className={menuItemClass({ className })} {...rest}>
        <MenuRowContent icon={icon}>{children}</MenuRowContent>
        <span className="pd-menu-check">
          <IconChevronRight size={14} />
        </span>
      </RD.SubTrigger>
    );
  },
);

export const DropdownMenuSubContent = forwardRef<
  HTMLDivElement,
  ComponentPropsWithoutRef<typeof RD.SubContent>
>(function DropdownMenuSubContent({ className, sideOffset = 6, ...rest }, ref) {
  return (
    <RD.Portal>
      <RD.SubContent
        ref={ref}
        className={clsx('pd-menu', className)}
        sideOffset={sideOffset}
        {...rest}
      />
    </RD.Portal>
  );
});
