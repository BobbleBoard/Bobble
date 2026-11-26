/**
 * A PASSAGE ON ITS WAY TO THE COMPOSER (D21, the user 2026-11-26: highlight text in a
 * message, Reference, and it goes in the composer as a chip). The selection button
 * lives over the thread and the attachments live inside the composer, so this hands
 * the passage across, the way the drop store hands dropped files: the composer takes
 * what is pending into its attachments and clears it.
 */
import { create } from 'zustand';

/** Long enough for any paragraph someone means to point at, short of a whole reply. */
const MAX_CHARS = 4000;

interface QuoteState {
  pending: string[];
  push: (text: string) => void;
  clear: () => void;
}

export const useQuoteStore = create<QuoteState>((set) => ({
  pending: [],
  push: (text) => {
    const tidy = tidyPassage(text);
    if (tidy !== '') set((s) => ({ pending: [...s.pending, tidy] }));
  },
  clear: () => set({ pending: [] }),
}));

/** The passage as it goes in: line ends normalised, runs of blank lines folded, capped. */
export function tidyPassage(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS).trimEnd()}…` : text;
}
