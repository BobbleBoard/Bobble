/**
 * WHEN A MESSAGE WAS SAID (the user, 2026-11-26: "a timestamp (time ago w/ hover
 * for stamp)" on the bar under each message). The bar reads "2 hours ago"; the
 * tooltip over it reads the whole stamp, "Nov 26, 2026, 6:57 PM".
 *
 * One clock for every label on the page (useMinuteClock): a thread of a hundred
 * messages ticks once, not a hundred times, and only while something shows a time.
 */
import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * "just now", "1 minute ago", "5 hours ago", "yesterday", "3 days ago"; past a
 * week, the date ("Nov 12", with the year when it is not this one).
 */
export function timeAgo(at: number, now: number = Date.now(), locale?: string): string {
  const d = Math.max(0, now - at);
  if (d < MINUTE) return 'just now';
  if (d < HOUR) {
    const m = Math.floor(d / MINUTE);
    return m === 1 ? '1 minute ago' : `${m} minutes ago`;
  }
  if (d < DAY) {
    const h = Math.floor(d / HOUR);
    return h === 1 ? '1 hour ago' : `${h} hours ago`;
  }
  // Calendar days, so a message from 11 pm two nights ago is not "yesterday".
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const sameYear = new Date(now).getFullYear() === new Date(at).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(at);
}

/** The whole stamp: "Nov 26, 2026, 6:57 PM". */
export function fullStamp(at: number, locale?: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone !== undefined ? { timeZone } : {}),
  }).format(at);
}

const TICK_MS = 30_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let clock = Date.now();

function subscribe(onTick: () => void): () => void {
  listeners.add(onTick);
  if (timer === undefined) {
    // Stopped while nothing showed a time: catch up before the first tick.
    clock = Date.now();
    timer = setInterval(() => {
      clock = Date.now();
      for (const l of listeners) l();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(onTick);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** Now, to the half minute: re-renders its caller as the clock moves on. */
export function useMinuteClock(): number {
  return useSyncExternalStore(
    subscribe,
    () => clock,
    () => clock,
  );
}
