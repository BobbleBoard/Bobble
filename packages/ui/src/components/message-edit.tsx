import { clsx } from 'clsx';
import type { ClipboardEvent, HTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { Button } from './button.tsx';
import { IconChevronLeft, IconChevronRight } from './icons.tsx';
import { TextArea } from './input.tsx';

/*
 * Inline message editing + branch switching (round-3 #P3). Clicking Edit on a
 * user message flips THAT bubble into an editable textarea (Save/Cancel) rather
 * than reopening the composer; saving forks a new branch. A message with
 * alternates shows a `‹ n / m ›` switcher alongside copy/edit.
 */

export interface EditableMessageProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'onSubmit' | 'children' | 'onPaste'> {
  /** The message text (shown in the bubble, and prefilled into the editor). */
  value: string;
  /** When true the bubble is replaced by the textarea editor. */
  editing?: boolean;
  /** Fired with the edited text when Save is pressed (⌘/Ctrl+Enter also saves). */
  onSave?: (text: string) => void;
  /** Fired when Cancel is pressed (Esc also cancels). */
  onCancel?: () => void;
  saveLabel?: ReactNode;
  cancelLabel?: ReactNode;
  /**
   * The message's attachments, rendered ABOVE the text while editing.
   *
   * Editing a message used to re-send its visible text alone, which silently
   * dropped every file on it — the attachments live in pi's copy, folded in as
   * fenced blocks, and nothing in the editor knew about them. They are shown
   * here so you can see what is going with the edit, remove one, or add another.
   */
  attachments?: ReactNode;
  /** "Add files" in the editor's action row. Omitted ⇒ no button. */
  onAddFiles?: () => void;
  addFilesLabel?: ReactNode;
  /**
   * A paste into the field, before it lands: the app takes files and a large
   * paste as cards, as its composer does (call `preventDefault` to keep them out
   * of the text).
   */
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
}

/**
 * A user message bubble that flips to an in-place editor. Renders the same
 * right-aligned, user-bubble look; in edit mode the bubble becomes a textarea
 * (prefilled) with Save + Cancel.
 */
export const EditableMessage = forwardRef<HTMLDivElement, EditableMessageProps>(
  function EditableMessage(
    {
      value,
      editing = false,
      onSave,
      onCancel,
      saveLabel = 'Save',
      cancelLabel = 'Cancel',
      attachments,
      onAddFiles,
      addFilesLabel = 'Add files',
      onPaste,
      className,
      ...rest
    },
    ref,
  ) {
    const [draft, setDraft] = useState(value);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Re-seed the draft from the source text, and focus the field, each time we
    // (re-)enter edit mode.
    useEffect(() => {
      if (editing) {
        setDraft(value);
        textareaRef.current?.focus();
      }
    }, [editing, value]);

    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onSave?.(draft);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onCancel?.();
      }
    };

    return (
      <div
        ref={ref}
        className={clsx('pd-msg pd-msg--user pd-editable', className)}
        data-editing={editing || undefined}
        {...rest}
      >
        {editing ? (
          // Its own drop area: a file let go on it joins this message (the app's
          // drop handler reads the attribute).
          <div className="pd-editable-box" data-drop-zone="edit">
            {attachments !== undefined ? (
              <div className="pd-editable-attachments" data-testid="editing-attachments">
                {attachments}
              </div>
            ) : null}
            <TextArea
              ref={textareaRef}
              autoGrow
              bare
              className="pd-editable-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={onPaste}
              aria-label="Edit message"
            />
            <div className="pd-editable-actions">
              {onAddFiles !== undefined ? (
                <Button
                  size="md"
                  variant="ghost"
                  className="pd-editable-add"
                  data-testid="editing-add-files"
                  onClick={onAddFiles}
                >
                  {addFilesLabel}
                </Button>
              ) : null}
              <Button
                size="md"
                variant="ghost"
                data-testid="editing-cancel"
                onClick={() => onCancel?.()}
              >
                {cancelLabel}
              </Button>
              {/* The one action that sends: the accent, at the composer's key
                  height (the user, 2026-11-26, D33: "a blue save button, taller
                  and larger"). */}
              <Button
                size="md"
                variant="accent"
                className="pd-editable-save"
                data-testid="editing-save"
                onClick={() => onSave?.(draft)}
              >
                {saveLabel}
              </Button>
            </div>
          </div>
        ) : (
          <div className="pd-msg-bubble">{value}</div>
        )}
      </div>
    );
  },
);

export interface BranchSwitcherProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onSelect'> {
  /** Zero-based index of the active branch. */
  index: number;
  /** Total number of branches. */
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
}

/** `‹ n / m ›` branch switcher — sits with copy/edit under a message. */
export const BranchSwitcher = forwardRef<HTMLDivElement, BranchSwitcherProps>(
  function BranchSwitcher({ index, total, onPrev, onNext, className, ...rest }, ref) {
    const atStart = index <= 0;
    const atEnd = index >= total - 1;
    return (
      <div ref={ref} className={clsx('pd-branch-switcher', className)} {...rest}>
        <button
          type="button"
          className="pd-branch-arrow pd-focusable"
          aria-label="Previous version"
          disabled={atStart}
          onClick={onPrev}
        >
          <IconChevronLeft size={13} />
        </button>
        <span className="pd-branch-count">
          {index + 1} / {total}
        </span>
        <button
          type="button"
          className="pd-branch-arrow pd-focusable"
          aria-label="Next version"
          disabled={atEnd}
          onClick={onNext}
        >
          <IconChevronRight size={13} />
        </button>
      </div>
    );
  },
);
