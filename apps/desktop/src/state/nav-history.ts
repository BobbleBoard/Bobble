/**
 * BACK AND FORWARD, ACROSS THE WHOLE APP.
 *
 * The user (2026-11-01): "universal < > buttons right next to the left sidebar collapse
 * button this seems to have become a standard, just what they seem to do, back and forth
 * between pages or actions taken." A place is the page on screen and the chat open
 * behind it; moving anywhere new pushes one, and going back and forth does not. Pure
 * apart from the store: App reports where it is and applies where to go.
 */
import { create } from 'zustand';

export interface NavPlace {
  readonly view: string;
  readonly studio: string;
  /** The open chat, or null before one exists. */
  readonly chat: string | null;
}

export interface NavHistory {
  readonly places: readonly NavPlace[];
  readonly at: number;
}

const MAX_PLACES = 100;

export const samePlace = (a: NavPlace, b: NavPlace): boolean =>
  a.view === b.view && a.studio === b.studio && a.chat === b.chat;

/** Where it is now. A new place drops anything ahead of it, as a browser does. */
export function visit(h: NavHistory, place: NavPlace): NavHistory {
  const here = h.places[h.at];
  if (here !== undefined && samePlace(here, place)) return h;
  // A chat that only now got its file is the same place, not a step to go back to.
  if (
    here !== undefined &&
    here.chat === null &&
    here.view === place.view &&
    here.studio === place.studio
  ) {
    const places = [...h.places];
    places[h.at] = place;
    return { places, at: h.at };
  }
  const places = [...h.places.slice(0, h.at + 1), place].slice(-MAX_PLACES);
  return { places, at: places.length - 1 };
}

export function step(h: NavHistory, by: -1 | 1): NavHistory {
  const at = h.at + by;
  return at < 0 || at >= h.places.length ? h : { places: h.places, at };
}

interface NavHistoryState extends NavHistory {
  /** What App does to get to a place; set once it has mounted. */
  go: ((place: NavPlace) => void) | null;
  setGo(go: (place: NavPlace) => void): void;
  /** App reports where it is. Ignored while a step of ours is landing. */
  report(place: NavPlace): void;
  back(): void;
  forward(): void;
}

/** The place a step is on its way to: reports of it are the step arriving. */
let landing: NavPlace | null = null;

export const useNavHistory = create<NavHistoryState>()((set, get) => {
  const move = (by: -1 | 1): void => {
    const s = get();
    const next = step(s, by);
    if (next === s || s.go === null) return;
    const target = next.places[next.at] as NavPlace;
    landing = target;
    set({ at: next.at });
    s.go(target);
  };
  return {
    places: [],
    at: -1,
    go: null,
    setGo: (go) => set({ go }),
    report: (place) => {
      if (landing !== null) {
        // Passing through on the way there (the page first, then the chat).
        if (samePlace(landing, place)) landing = null;
        return;
      }
      const s = get();
      const next = visit(s, place);
      if (next !== s) set({ places: next.places, at: next.at });
    },
    back: () => move(-1),
    forward: () => move(1),
  };
});
