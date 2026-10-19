/**
 * The shared empty room's grid: an even number of columns, never a lone card
 * on a row of its own.
 */
import { describe, expect, it } from 'vitest';
import { startColumns } from './EditorStart';

describe('startColumns', () => {
  it('sets two or four cards in two columns, three or six in three', () => {
    expect(startColumns(1)).toBe(1);
    expect(startColumns(2)).toBe(2);
    expect(startColumns(3)).toBe(3);
    expect(startColumns(4)).toBe(2);
    expect(startColumns(6)).toBe(3);
  });
});
