/**
 * A MESSAGE ON ITS WAY BACK INTO THE COMPOSER (Rewind, the user 2026-11-26: "moves
 * the latest user message back into the composer"). The thread rewinds and the
 * composer lives elsewhere, so this hands the message across the way the quote
 * store hands a passage: the composer takes what is pending and clears it.
 */
import { create } from 'zustand';

/** One attachment as the composer holds it (ChatComposer's Attachment). */
export interface RefillAttachment {
  readonly id: string;
  readonly name: string;
  readonly kind: 'image' | 'text' | 'file' | 'folder' | 'quote';
  readonly dataUri?: string;
  readonly text?: string;
  readonly path?: string;
  readonly pasted?: boolean;
}

export interface Refill {
  readonly text: string;
  readonly attachments: readonly RefillAttachment[];
}

interface RefillState {
  pending: Refill | null;
  put: (refill: Refill) => void;
  clear: () => void;
}

export const useRefillStore = create<RefillState>((set) => ({
  pending: null,
  put: (refill) => set({ pending: refill }),
  clear: () => set({ pending: null }),
}));
