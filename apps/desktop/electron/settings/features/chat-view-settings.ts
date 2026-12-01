/**
 * `chatView` — HOW A CHAT IS SHOWN AND SPOKEN TO, one group of DesktopSettings.
 *
 * Set from the menu by the chat's name (the user, 2026-11-30, with Claude's
 * session menu for reference):
 *   actionDisplay  "a 'compact' tool mode": Detailed draws each step as now;
 *                  Compact folds runs of the same kind into one row ("Ran 3
 *                  commands ›") that opens to its steps.
 *   showThoughts   "a 'show thoughts' extra setting that either strips or keeps
 *                  reasoning blocks completely, it can show 'thinking' as the
 *                  status while doing so, but just keep the tool list clean".
 *   outputStyle    "appending prompt to say 'user prefers you being <style>,
 *                  actively attempt to steer your responses in this direction'":
 *                  a built-in style's id, or a custom one's.
 *   customStyles   the ones made with New style… (a name and what it is like).
 *   keepAwake      the Mac does not sleep while a reply is being worked on.
 *
 * Pure (the renderer imports it): type, defaults, clamp.
 */
import { bool, type FeatureSettingsGroup, flatMerge, record } from './feature-group';

export type ActionDisplay = 'detailed' | 'compact';

export interface CustomOutputStyle {
  readonly id: string;
  readonly name: string;
  /** What the person wants replies to be like, in their words. */
  readonly description: string;
}

export interface ChatViewSettings {
  actionDisplay: ActionDisplay;
  showThoughts: boolean;
  outputStyle: string;
  customStyles: CustomOutputStyle[];
  keepAwake: boolean;
}

/** The built-in styles, each with the words the model is given. */
export const BUILT_IN_STYLES: ReadonlyArray<{ id: string; name: string; prompt: string }> = [
  { id: 'default', name: 'Default', prompt: '' },
  {
    id: 'proactive',
    name: 'Proactive',
    prompt: 'proactive: do the obvious next step without asking, and say what you did',
  },
  {
    id: 'concise',
    name: 'Concise',
    prompt: 'concise: the answer first, in as few words as carry it, no preamble or recap',
  },
  {
    id: 'explanatory',
    name: 'Explanatory',
    prompt: 'explanatory: say why as well as what, so they understand the choices made',
  },
  {
    id: 'learning',
    name: 'Learning',
    prompt:
      'teaching: explain as you go so they learn to do it themselves, and leave small parts for them to try',
  },
];

export const DEFAULT_CHAT_VIEW_SETTINGS: ChatViewSettings = {
  actionDisplay: 'detailed',
  showThoughts: true,
  outputStyle: 'default',
  customStyles: [],
  keepAwake: false,
};

const MAX_STYLES = 20;
const clip = (s: unknown, n: number): string => (typeof s === 'string' ? s.trim().slice(0, n) : '');

function clampStyles(raw: unknown): CustomOutputStyle[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomOutputStyle[] = [];
  for (const item of raw) {
    const o = record(item);
    const id = clip(o.id, 64);
    const name = clip(o.name, 60);
    const description = clip(o.description, 1000);
    if (!/^custom-[a-z0-9-]+$/.test(id) || name === '' || description === '') continue;
    if (out.some((s) => s.id === id)) continue;
    out.push({ id, name, description });
    if (out.length >= MAX_STYLES) break;
  }
  return out;
}

export function clampChatViewSettings(raw: unknown): ChatViewSettings {
  const o = record(raw);
  const customStyles = clampStyles(o.customStyles);
  const style = clip(o.outputStyle, 64);
  const known =
    BUILT_IN_STYLES.some((s) => s.id === style) || customStyles.some((s) => s.id === style);
  return {
    actionDisplay: o.actionDisplay === 'compact' ? 'compact' : 'detailed',
    showThoughts: bool(o.showThoughts, DEFAULT_CHAT_VIEW_SETTINGS.showThoughts),
    outputStyle: known ? style : 'default',
    customStyles,
    keepAwake: bool(o.keepAwake, DEFAULT_CHAT_VIEW_SETTINGS.keepAwake),
  };
}

/**
 * The line the model is given for the chosen style, or '' for none (the user's
 * words: "user prefers you being <style>, actively attempt to steer your
 * responses in this direction").
 */
export function outputStyleLine(s: ChatViewSettings): string {
  const built = BUILT_IN_STYLES.find((b) => b.id === s.outputStyle);
  const what =
    built !== undefined
      ? built.prompt
      : (s.customStyles.find((c) => c.id === s.outputStyle)?.description ?? '');
  if (what === '') return '';
  return `The person prefers your replies to be ${what}. Actively steer your responses in this direction.`;
}

export const chatViewSettings: FeatureSettingsGroup<'chatView', ChatViewSettings> = {
  key: 'chatView',
  defaults: DEFAULT_CHAT_VIEW_SETTINGS,
  clamp: clampChatViewSettings,
  merge: flatMerge(clampChatViewSettings),
};
