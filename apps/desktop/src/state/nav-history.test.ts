import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type NavHistory, step, useNavHistory, visit } from './nav-history';

const chat = (id: string) => ({ view: 'chat', studio: 'chat', chat: id });
const page = (view: string, id = 'a') => ({ view, studio: 'chat', chat: id });
const empty: NavHistory = { places: [], at: -1 };

describe('the history', () => {
  it('a new place goes on the end; the same place does not', () => {
    let h = visit(empty, chat('a'));
    h = visit(h, chat('a'));
    h = visit(h, page('models'));
    expect(h.places.length).toBe(2);
    expect(h.at).toBe(1);
  });
  it('going somewhere new from the past drops what was ahead', () => {
    let h = visit(visit(visit(empty, chat('a')), chat('b')), chat('c'));
    h = step(step(h, -1), -1);
    h = visit(h, chat('d'));
    expect(h.places.map((p) => p.chat)).toEqual(['a', 'd']);
  });
  it('stops at both ends', () => {
    const h = visit(empty, chat('a'));
    expect(step(h, -1)).toBe(h);
    expect(step(h, 1)).toBe(h);
  });
  it('a new chat getting its file is not a step', () => {
    const h = visit(visit(empty, { view: 'chat', studio: 'chat', chat: null }), chat('a'));
    expect(h.places).toEqual([chat('a')]);
  });
});

describe('going back and forth', () => {
  beforeEach(() => useNavHistory.setState({ places: [], at: -1, go: null }));
  it('applies the place, and its own arrival adds nothing', () => {
    const go = vi.fn();
    const s = useNavHistory.getState();
    s.setGo(go);
    s.report(chat('a'));
    s.report(page('models'));
    s.back();
    expect(go).toHaveBeenCalledWith(chat('a'));
    // App passes through the page before the chat lands.
    useNavHistory.getState().report({ view: 'chat', studio: 'chat', chat: 'b' });
    useNavHistory.getState().report(chat('a'));
    expect(useNavHistory.getState().places.length).toBe(2);
    useNavHistory.getState().forward();
    expect(go).toHaveBeenLastCalledWith(page('models'));
  });
});
