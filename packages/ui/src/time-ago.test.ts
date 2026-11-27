import { describe, expect, it } from 'vitest';
import { fullStamp, timeAgo } from './time-ago.ts';

const at = new Date(2026, 10, 26, 18, 57).getTime();
const MIN = 60_000;

describe('timeAgo', () => {
  it('reads like the bar under a message', () => {
    expect(timeAgo(at, at + 20_000)).toBe('just now');
    expect(timeAgo(at, at + MIN)).toBe('1 minute ago');
    expect(timeAgo(at, at + 42 * MIN)).toBe('42 minutes ago');
    expect(timeAgo(at, at + 60 * MIN)).toBe('1 hour ago');
    expect(timeAgo(at, at + 125 * MIN)).toBe('2 hours ago');
  });

  it('counts calendar days past a day', () => {
    expect(timeAgo(at, new Date(2026, 10, 27, 20, 0).getTime())).toBe('yesterday');
    // 11 pm two nights ago is two days, not "yesterday".
    const late = new Date(2026, 10, 24, 23, 0).getTime();
    expect(timeAgo(late, new Date(2026, 10, 26, 1, 0).getTime())).toBe('2 days ago');
    expect(timeAgo(at, new Date(2026, 11, 1, 9, 0).getTime())).toBe('5 days ago');
  });

  it('is a date past a week, with the year when it is another', () => {
    expect(timeAgo(at, new Date(2026, 11, 10).getTime(), 'en-US')).toBe('Nov 26');
    expect(timeAgo(at, new Date(2027, 0, 20).getTime(), 'en-US')).toBe('Nov 26, 2026');
  });

  it('never says a time ahead of now', () => {
    expect(timeAgo(at + 5 * MIN, at)).toBe('just now');
  });
});

describe('fullStamp', () => {
  it('is the whole date and time', () => {
    const utc = Date.UTC(2026, 10, 26, 18, 57);
    expect(fullStamp(utc, 'en-US', 'UTC')).toBe('Nov 26, 2026, 6:57 PM');
  });
});
