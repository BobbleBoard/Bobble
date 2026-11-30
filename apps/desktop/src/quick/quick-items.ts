/**
 * THE QUICK ITEMS ON THE PANEL'S BOTTOM BAR — which actions sit there.
 *
 * The user (2026-11-29): "I like the commands bar, maybe put commonly used in the
 * bottom bar there as quick items, by default putting common ones there." Common
 * ones by default; as the panel is used, the actions run most often take their
 * places. Counts are kept on this Mac only (the panel window's storage) and only as
 * a number per action id — nothing of what was asked.
 *
 * Pure apart from the two storage helpers at the end.
 */

/** What sits on the bar before anything has been used: the actions people reach for. */
export const QUICK_ITEM_DEFAULTS: readonly string[] = ['area', 'clipboard', 'window'];

/** How many quick items the bar has room for beside the app and ⌘K. */
export const QUICK_ITEM_SLOTS = 3;

/**
 * The bar's items: of the actions available now, the most used first (ties and
 * unused ones in the default order, then the order given), at most `slots`.
 */
export function pickQuickItems(
  available: readonly string[],
  counts: Readonly<Record<string, number>>,
  slots = QUICK_ITEM_SLOTS,
): string[] {
  const rank = (id: string): number => {
    const d = QUICK_ITEM_DEFAULTS.indexOf(id);
    return d === -1 ? QUICK_ITEM_DEFAULTS.length + available.indexOf(id) : d;
  };
  return [...available]
    .sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || rank(a) - rank(b))
    .slice(0, slots);
}

const STORE_KEY = 'bobble.quick.usage';

/** How often each action has been run from the panel. */
export function readQuickUsage(
  storage: Pick<Storage, 'getItem'> = localStorage,
): Record<string, number> {
  try {
    const raw = storage.getItem(STORE_KEY);
    const parsed = raw === null ? {} : (JSON.parse(raw) as unknown);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === 'number') out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** One more use of `id`. */
export function noteQuickUse(
  id: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): void {
  try {
    const counts = readQuickUsage(storage);
    counts[id] = (counts[id] ?? 0) + 1;
    storage.setItem(STORE_KEY, JSON.stringify(counts));
  } catch {
    /* a count is never worth a failure */
  }
}

/**
 * The clipboard as a row's preview: the text's first line, cut with an ellipsis
 * when it runs on (the user: "'Clipboard <smaller text preview w/ ... if cutoff or
 * tiny thumbnail if image>'"). A picture is drawn as a thumbnail, not described.
 */
export function clipboardPreview(text: string | undefined, max = 44): string | null {
  if (text === undefined) return null;
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '');
  if (line === undefined) return null;
  const flat = line.replace(/\s+/g, ' ');
  const cut = flat.length > max || text.trim() !== line;
  return cut ? `${flat.slice(0, max).trimEnd()}…` : flat;
}
