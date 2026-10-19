/**
 * THE EDITORS' INPUT IS THE CHAT COMPOSER, AS IT IS.
 *
 * Same classes and anatomy as ChatComposer.tsx — the card, the attachment row,
 * the 16px editor, a footer of + and the mic on the left and the chips and the
 * round send on the right — so a person who has learnt the chat has learnt
 * this. Everything is typed here: a prompt, a pin's words (the pin's chip sits
 * in the attachment row), a new background, a new take.
 *
 * Shared by every workspace editor. What differs is handed in: the attachment
 * row's chips, the + menu's items, the settings chip's name and body, and —
 * only where it is honest — a model chip:
 *   - the Image editor's chip names the PICTURE model and picks it. The design's
 *     "Balanced" chat-model chip would name a model that reads nothing here — the
 *     editor runs what its tools say, it does not ask a language model to choose
 *     the edit. (The image RATIONALE lists exactly this as the alternative.)
 *   - the Video editor has no model chip at all: its model is a row in Video
 *     settings and named in the top bar (the video RATIONALE, choice 1).
 *   - the Audio editor's chip is the KIND — Speech, Music, Effects — what the
 *     words become (the audio RATIONALE, choice 1); its model follows the voice
 *     and is a row in Voice/Music/Sound settings. While a take is being made,
 *     its round send is Stop (`onStop`), as in the chat.
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconArrowUp,
  IconButton,
  IconChevronDown,
  IconClose,
  IconMic,
  IconPlus,
  IconSlider,
  IconStopSolid,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from '@bobble/ui';
import { clsx } from 'clsx';
import {
  type JSX,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { DictationBar } from '../../chat/DictationBar';
import { useDictation } from '../../chat/useDictation';
import { ModuleCard } from '../../media/ModuleCard';

export interface ModelChoice {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

/** The model chip beside the settings chip, for an editor where it is honest. */
export interface ComposerModel {
  readonly label: string;
  readonly value: string;
  readonly choices: readonly ModelChoice[];
  readonly onChange: (v: string) => void;
  /** Its hover title ("The picture model"). */
  readonly title?: string;
}

export function EditorComposer({
  text,
  onText,
  placeholder,
  canSend,
  onSend,
  chips,
  settingsLabel,
  settings,
  settingsOpen,
  onSettingsOpen,
  settingsClassName,
  model,
  menu,
  modules,
  inputRef,
  onStop,
}: {
  text: string;
  onText: (v: string) => void;
  placeholder: string;
  canSend: boolean;
  onSend: () => void;
  /** The attachment row's chips (a pin, a first frame); nothing draws no row. */
  chips?: ReactNode;
  /** The settings chip's words: "Picture settings", "Video settings". */
  settingsLabel: string;
  /** The settings popover's body. */
  settings: ReactNode;
  settingsOpen: boolean;
  onSettingsOpen: (open: boolean) => void;
  /** Extra classes on the settings popover (a wider one for more rows). */
  settingsClassName?: string;
  model?: ComposerModel;
  /** The + menu's items (DropdownMenuItem, DropdownMenuSeparator). */
  menu: ReactNode;
  /** The engine's Download cards (ModuleCard), shown inside the composer when missing. */
  modules?: ReactNode;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Set while a job runs and can be stopped: the round send is Stop. */
  onStop?: () => void;
}): JSX.Element {
  /* Dictation APPENDS, as in the chat: half a sentence typed and then the mic
     means "and also this". */
  const baseRef = useRef('');
  const textRef = useRef(text);
  textRef.current = text;
  const join = (base: string, spoken: string): string =>
    base.trim() === '' ? spoken : `${base.replace(/\s+$/, '')} ${spoken}`;
  const dictation = useDictation((spoken) => onText(join(baseRef.current, spoken)));
  const dictating =
    dictation.phase !== 'idle' && dictation.phase !== 'error' && dictation.phase !== 'needs-module';
  // biome-ignore lint/correctness/useExhaustiveDependencies: writes the field on new partials only
  useEffect(() => {
    if (dictation.phase !== 'recording' || dictation.partial === '') return;
    onText(join(baseRef.current, dictation.partial));
  }, [dictation.partial, dictation.phase]);

  /* Grow with the words, as the chat's editor does; the CSS caps it. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: `text` is the trigger — the height is re-measured whenever the words change
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el === null) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, inputRef]);

  /*
   * MENUS OPEN CLEAR OF THE CARD, so what you typed stays visible (the
   * design's rule for the settings popover, and its + menu sits the same way).
   * The popover anchors to the card itself; a dropdown can only anchor to its
   * trigger, so it is offset by the trigger's distance from the card's top.
   */
  const cardRef = useRef<HTMLDivElement | null>(null);
  const plusRef = useRef<HTMLButtonElement | null>(null);
  const modelRef = useRef<HTMLButtonElement | null>(null);
  const [plusGap, setPlusGap] = useState(12);
  const [modelGap, setModelGap] = useState(12);
  const gapAbove = (trigger: HTMLElement | null): number => {
    const card = cardRef.current;
    if (trigger === null || card === null) return 12;
    return Math.max(
      12,
      Math.round(trigger.getBoundingClientRect().top - card.getBoundingClientRect().top) + 12,
    );
  };

  return (
    <div className="pd-composer-root" data-testid="editor-composer">
      <Popover open={settingsOpen} onOpenChange={onSettingsOpen}>
        <PopoverAnchor asChild>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: click-to-focus target; the field owns keyboard entry */}
          <div
            ref={cardRef}
            className="pd-composer ed-composer"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                e.preventDefault();
                inputRef.current?.focus();
              }
            }}
          >
            {/* A missing engine shows the app's own Download card here, inside the
            composer, the way dictation's does. */}
            {modules !== undefined ? <div className="ed-composer-modules">{modules}</div> : null}
            {dictation.phase === 'needs-module' ? (
              <div className="pd-dictation-module" data-testid="dictation-needs-module">
                <ModuleCard
                  id="dictation"
                  place="chat"
                  why="Speak instead of typing; nothing leaves this Mac."
                />
              </div>
            ) : null}
            {dictation.phase === 'error' && dictation.problem !== null ? (
              <div className="pd-dictation-problem" role="status" data-testid="dictation-error">
                <span className="pd-dictation-problem-text">{dictation.problem.text}</span>
                <span className="pd-dictation-problem-actions">
                  <button
                    type="button"
                    className="pd-dictation-problem-fix pd-focusable"
                    onClick={() => {
                      baseRef.current = textRef.current;
                      dictation.start();
                    }}
                  >
                    Try again
                  </button>
                  <IconButton aria-label="Dismiss" size="sm" onClick={dictation.cancel}>
                    <IconClose size={12} />
                  </IconButton>
                </span>
              </div>
            ) : null}

            {chips !== undefined && chips !== null ? (
              <div className="pd-composer-attachments" data-testid="editor-chips">
                {chips}
              </div>
            ) : null}

            <div className="pd-composer-editor">
              <textarea
                ref={inputRef}
                className="pd-composer-input ed-field"
                data-testid="editor-prompt"
                rows={1}
                value={text}
                placeholder={placeholder}
                aria-label={placeholder}
                onChange={(e) => onText(e.target.value)}
                onKeyDown={(e) => {
                  /* Return sends, Shift+Return is a new line — the chat's keys. */
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (canSend) onSend();
                  }
                }}
              />
            </div>

            {dictating ? (
              <div className="pd-composer-footer">
                <DictationBar
                  phase={dictation.phase}
                  levels={dictation.levels}
                  onStop={dictation.stop}
                  onCancel={() => {
                    onText(baseRef.current);
                    dictation.cancel();
                  }}
                />
              </div>
            ) : null}
            <div className="pd-composer-footer" hidden={dictating}>
              <DropdownMenu onOpenChange={(open) => open && setPlusGap(gapAbove(plusRef.current))}>
                <DropdownMenuTrigger asChild>
                  <IconButton ref={plusRef} aria-label="Add" data-testid="editor-plus">
                    <IconPlus size={16} />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  className="pd-menu--instant ed-plus-menu"
                  side="top"
                  align="start"
                  sideOffset={plusGap}
                  /* A tool opened from here takes the focus (Add text's field);
                 handing it back to + would steal the first keystrokes. */
                  onCloseAutoFocus={(e) => e.preventDefault()}
                >
                  {menu}
                </DropdownMenuContent>
              </DropdownMenu>
              <IconButton
                aria-label="Dictate"
                variant="secondary"
                circle
                data-testid="editor-mic"
                onClick={() => {
                  baseRef.current = textRef.current;
                  dictation.start();
                }}
              >
                <IconMic size={14} />
              </IconButton>
              <div className="pd-composer-footer-spacer" />
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="pd-btn pd-btn--ghost pd-btn--sm ed-chip pd-focusable"
                  data-testid="editor-settings-chip"
                  data-state={settingsOpen ? 'open' : 'closed'}
                >
                  <IconSlider size={14} />
                  <span>{settingsLabel}</span>
                </button>
              </PopoverTrigger>
              {model !== undefined ? (
                <DropdownMenu
                  onOpenChange={(open) => open && setModelGap(gapAbove(modelRef.current))}
                >
                  <DropdownMenuTrigger asChild>
                    <button
                      ref={modelRef}
                      type="button"
                      className="pd-btn pd-btn--ghost pd-btn--sm ed-chip ed-chip--model pd-focusable"
                      data-testid="editor-model-chip"
                      title={model.title}
                    >
                      <span>{model.label}</span>
                      <IconChevronDown size={16} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="top"
                    align="end"
                    sideOffset={modelGap}
                    className="min-w-[230px]"
                  >
                    <DropdownMenuRadioGroup value={model.value} onValueChange={model.onChange}>
                      {model.choices.map((m) => (
                        <DropdownMenuRadioItem
                          key={m.value === '' ? 'recommended' : m.value}
                          value={m.value}
                          disabled={m.disabled === true}
                          {...(m.hint !== undefined ? { description: m.hint } : {})}
                        >
                          {m.label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              {onStop !== undefined ? (
                <IconButton
                  aria-label="Stop"
                  variant="accent"
                  circle
                  className="ed-send"
                  data-testid="editor-stop-send"
                  onClick={onStop}
                >
                  <IconStopSolid size={12} />
                </IconButton>
              ) : (
                <IconButton
                  aria-label="Send"
                  variant="accent"
                  circle
                  className="ed-send"
                  data-testid="editor-send"
                  disabled={!canSend}
                  onClick={onSend}
                >
                  <IconArrowUp size={17} />
                </IconButton>
              )}
            </div>
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="top"
          align="center"
          sideOffset={12}
          className={clsx('ed-settings', settingsClassName)}
          data-testid="editor-settings"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {settings}
        </PopoverContent>
      </Popover>
    </div>
  );
}
