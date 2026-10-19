/**
 * THE EDITOR'S INPUT IS THE CHAT COMPOSER, AS IT IS.
 *
 * Same classes and anatomy as ChatComposer.tsx — the card, the attachment row,
 * the 16px editor, a footer of + and the mic on the left and the chips and the
 * round send on the right — so a person who has learnt the chat has learnt
 * this. Everything is typed here: a prompt for the whole picture, a pin's
 * words (the pin's chip sits in the attachment row), a new background.
 *
 * Two departures from the design, both for honesty:
 *   - the chip beside Picture settings names the PICTURE model and picks it.
 *     The design's "Balanced" chat-model chip would name a model that reads
 *     nothing here — the editor runs what its tools say, it does not ask a
 *     language model to choose the edit. (The RATIONALE lists exactly this
 *     as the alternative: "If the chip should name the picture model instead,
 *     the Model row leaves the popover.")
 *   - the + menu has "New picture" at the top once a picture is up, the only
 *     way back to the start without a document switcher.
 */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Glyph,
  IconArrowUp,
  IconButton,
  IconChevronDown,
  IconClose,
  IconImage,
  IconMic,
  IconPencil,
  IconPlus,
  IconSlider,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from '@pi-desktop/ui';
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
import type { PinOnPicture } from './editor-store';

export interface ModelChoice {
  readonly value: string;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

export function EditorComposer({
  text,
  onText,
  placeholder,
  canSend,
  onSend,
  pin,
  onRemovePin,
  hasPicture,
  modelLabel,
  model,
  models,
  onModel,
  settings,
  settingsOpen,
  onSettingsOpen,
  onAddPicture,
  onNewPicture,
  onAddText,
  onRemoveBackground,
  onUpscale,
  wantedModel,
  inputRef,
}: {
  text: string;
  onText: (v: string) => void;
  placeholder: string;
  canSend: boolean;
  onSend: () => void;
  pin: PinOnPicture | null;
  onRemovePin: () => void;
  hasPicture: boolean;
  modelLabel: string;
  model: string;
  models: readonly ModelChoice[];
  onModel: (v: string) => void;
  /** The Picture settings popover's body. */
  settings: ReactNode;
  settingsOpen: boolean;
  onSettingsOpen: (open: boolean) => void;
  onAddPicture: () => void;
  onNewPicture: () => void;
  onAddText: () => void;
  onRemoveBackground: () => void;
  onUpscale: () => void;
  /** The model a run will use, so its weights' card can show when they are missing. */
  wantedModel: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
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
   * design's rule for Picture settings, and its + menu sits the same way).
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
            <div className="ed-composer-modules">
              <ModuleCard id="image" place="studio" />
              {wantedModel !== '' ? (
                <ModuleCard id={`weights:${wantedModel}`} place="studio" />
              ) : null}
            </div>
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

            {pin !== null ? (
              <div className="pd-composer-attachments" data-testid="editor-pin-chips">
                <span className="ed-pinchip" data-testid="editor-pin-chip">
                  <span className="ed-hnum" style={{ ['--c' as string]: 'var(--ed-pin-1)' }}>
                    {pin.n}
                  </span>
                  <span className="ed-pinchip-text">
                    {pin.label}
                    <span className="ed-pinchip-op">Region edit</span>
                  </span>
                  <button
                    type="button"
                    className="ed-pinchip-x pd-focusable"
                    aria-label="Remove pin"
                    data-testid="editor-pin-remove"
                    onClick={onRemovePin}
                  >
                    <IconClose size={12} />
                  </button>
                </span>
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
                  {hasPicture ? (
                    <DropdownMenuItem
                      icon={<IconPencil size={16} />}
                      description="Start again from a description"
                      data-testid="editor-plus-new"
                      onSelect={onNewPicture}
                    >
                      New picture
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem
                    icon={<IconImage size={16} />}
                    description="Edit it, or start from it"
                    data-testid="editor-plus-add"
                    onSelect={onAddPicture}
                  >
                    Add a picture…
                  </DropdownMenuItem>
                  {hasPicture ? (
                    <>
                      <DropdownMenuItem
                        icon={<span className="ed-aa">Aa</span>}
                        description="Set type on the picture"
                        data-testid="editor-plus-text"
                        onSelect={onAddText}
                      >
                        Add text
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        icon={<Glyph name="removeBackground" size={16} />}
                        description="Cut out the subject"
                        data-testid="editor-plus-removebg"
                        onSelect={onRemoveBackground}
                      >
                        Remove background
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        icon={<Glyph name="upscale" size={16} />}
                        description="Not available yet"
                        data-testid="editor-plus-upscale"
                        onSelect={onUpscale}
                      >
                        Upscale
                      </DropdownMenuItem>
                    </>
                  ) : null}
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
                  <span>Picture settings</span>
                </button>
              </PopoverTrigger>
              <DropdownMenu
                onOpenChange={(open) => open && setModelGap(gapAbove(modelRef.current))}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    ref={modelRef}
                    type="button"
                    className="pd-btn pd-btn--ghost pd-btn--sm ed-chip ed-chip--model pd-focusable"
                    data-testid="editor-model-chip"
                    title="The picture model"
                  >
                    <span>{modelLabel}</span>
                    <IconChevronDown size={16} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  side="top"
                  align="end"
                  sideOffset={modelGap}
                  className="min-w-[230px]"
                >
                  <DropdownMenuRadioGroup value={model} onValueChange={onModel}>
                    {models.map((m) => (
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
            </div>
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="top"
          align="center"
          sideOffset={12}
          className="ed-settings"
          data-testid="editor-settings"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {settings}
        </PopoverContent>
      </Popover>
    </div>
  );
}
