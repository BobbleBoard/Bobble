import { describe, expect, it } from 'vitest';
import { unshownWork, unshownWorkNudge } from './unshown-work.js';

const call = (id: string, name: string, args: Record<string, unknown>) => ({
  role: 'assistant',
  content: [{ type: 'toolCall', id, name, arguments: args }],
});
const result = (id: string, isError = false) => ({ role: 'toolResult', toolCallId: id, isError });

describe('unshownWork', () => {
  it('finds the house that was written and never presented (the measured case)', () => {
    const turn = [
      { role: 'user', content: 'Draw a simple house as an SVG and show it to me.' },
      call('c1', 'write', { path: 'house.svg', content: '<svg/>' }),
      result('c1'),
      call('c2', 'read', { path: 'house.svg' }),
      result('c2'),
      { role: 'assistant', content: [{ type: 'text', text: 'The file is saved at house.svg.' }] },
    ];
    expect(unshownWork(turn)).toBe('house.svg');
    expect(unshownWorkNudge('house.svg')).toContain('coordinate present house.svg');
  });
  it('is quiet once it was presented, by the command or the tool', () => {
    expect(
      unshownWork([
        call('c1', 'write', { path: 'a.html', content: 'x' }),
        result('c1'),
        call('c2', 'bash', { command: 'coordinate present a.html' }),
        result('c2'),
      ]),
    ).toBeNull();
    expect(
      unshownWork([
        call('c1', 'edit', { path: 'a.html', edits: [] }),
        result('c1'),
        call('c2', 'present', { path: 'a.html' }),
      ]),
    ).toBeNull();
  });
  it('asks again for an edit made after the last present', () => {
    expect(
      unshownWork([
        call('c1', 'write', { path: 'a.html', content: 'x' }),
        call('c2', 'bash', { command: 'coordinate present a.html' }),
        call('c3', 'edit', { path: 'a.html', edits: [] }),
        result('c3'),
      ]),
    ).toBe('a.html');
  });
  it('ignores failed writes and files nobody looks at', () => {
    expect(
      unshownWork([call('c1', 'write', { path: 'p.svg', content: 'x' }), result('c1', true)]),
    ).toBeNull();
    expect(
      unshownWork([call('c1', 'write', { path: 'count.py', content: 'x' }), result('c1')]),
    ).toBeNull();
  });
});

describe('unshownWork — a render, and a present that found nothing (2026-11-22)', () => {
  const said = (id: string, text: string) => ({
    role: 'toolResult',
    toolCallId: id,
    isError: false,
    content: [{ type: 'text', text }],
  });
  it('counts the film `motion render` made, and a present of a wrong path does not show it', () => {
    const film = 'motion/survey-findings/renders/survey-findings.mp4';
    const turn = [
      call('c1', 'bash', { command: 'motion render motion/survey-findings 2>&1 | tail -30' }),
      said('c1', `Rendered:\n${film}\n`),
      call('c2', 'bash', {
        command: 'coordinate present motion/survey-findings/survey-findings.mp4 | tail -15',
      }),
      said(
        'c2',
        'There is nothing at motion/survey-findings/survey-findings.mp4. Presenting is the last step.',
      ),
    ];
    expect(unshownWork(turn)).toBe(film);
  });
  it('is quiet once the film itself was presented', () => {
    const film = 'motion/s/renders/s.mp4';
    const turn = [
      call('c1', 'bash', { command: 'motion render motion/s' }),
      said('c1', `Rendered:\n${film}`),
      call('c2', 'bash', { command: `coordinate present ${film}` }),
      said('c2', 'Shown in the chat.'),
    ];
    expect(unshownWork(turn)).toBeNull();
  });
});
