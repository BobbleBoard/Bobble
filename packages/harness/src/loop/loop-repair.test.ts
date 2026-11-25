import { describe, expect, it } from 'vitest';
import { findLoop, type LoopMessage, repairLoop, STOP_AFTER_CALLS } from './loop-repair';

let n = 0;
const step = (command: string, result: string, said = ''): LoopMessage[] => {
  const id = `c${n++}`;
  return [
    {
      role: 'assistant',
      content: [
        ...(said !== '' ? [{ type: 'text', text: said }] : []),
        { type: 'thinking', thinking: 'thinking' },
        { type: 'toolCall', id, name: 'bash', arguments: { command } },
      ],
    },
    { role: 'toolResult', toolCallId: id, content: [{ type: 'text', text: result }] },
  ];
};
const SAY =
  'The loop guard says to stop repeating. Let me use a different step — present the result with the `coordinate present` tool:';
const NOTE = (k: number) =>
  `[you have now run this exact command ${k} times and received this exact output every time.]\n\n`;

/** Inkling's loop of 2026-11-25: three commands in rotation, one sentence, the same answers. */
function motionLoop(rounds: number): LoopMessage[] {
  const out: LoopMessage[] = [
    { role: 'user', content: 'make a professional grade motion graphic' },
    ...step('motion new opensource-ai', 'Created motion/opensource-ai'),
    ...step('motion check motion/opensource-ai', 'ok: 0 errors'),
  ];
  for (let r = 0; r < rounds; r++) {
    out.push(...step('ls motion/opensource-ai/renders/', `${NOTE(r + 2)}opensource-ai.mp4`, SAY));
    out.push(
      ...step(
        `motion look motion/opensource-ai --at "${20 + r}.5"`,
        `${NOTE(r + 2)}Frames:\nmotion/opensource-ai/snapshots/frame-00-at-${20 + r}.5s.png`,
        SAY,
      ),
    );
    out.push(
      ...step(
        'motion render motion/opensource-ai --help',
        `${NOTE(r + 2)}Usage:\n  motion render [--key value …]`,
        SAY,
      ),
    );
  }
  return out;
}

describe('loop repair', () => {
  it('finds a rotation of three commands with unchanging answers', () => {
    const f = findLoop(motionLoop(5));
    expect(f).not.toBeNull();
    expect(f?.calls.length).toBe(15);
    expect(f?.echo).toContain('coordinate present');
  });

  it('collapses the loop to one call of each command, real results, and one note', () => {
    const before = motionLoop(6);
    const r = repairLoop(before);
    expect(r).not.toBeNull();
    const out = r?.messages ?? [];
    // user + 2 normal steps (4 messages) + 3 kept call/result pairs + the note
    expect(out.length).toBe(1 + 4 + 6 + 1);
    // the normal steps before the loop are untouched
    expect(out.slice(0, 5)).toEqual(before.slice(0, 5));
    const note = JSON.stringify(out.at(-1));
    expect(note).toContain('(6×)');
    expect(note).toContain('opensource-ai.mp4');
    expect(note).toContain('the tools are working');
    // the step it kept announcing and never ran
    expect(note).toContain('You said you would run `coordinate present`');
    // the repeat notice is gone from the kept results
    expect(JSON.stringify(out)).not.toContain('you have now run this exact command');
  });

  it('leaves ordinary varied work alone', () => {
    const msgs: LoopMessage[] = [{ role: 'user', content: 'build it' }];
    for (let i = 0; i < 14; i++)
      msgs.push(
        ...step(`cmd-${String.fromCharCode(97 + i)} file`, `out ${String.fromCharCode(97 + i)}`),
      );
    expect(findLoop(msgs)).toBeNull();
    expect(repairLoop(msgs)).toBeNull();
  });

  it('a short burst of checks, without the same sentence each time, is not yet a loop', () => {
    const msgs: LoopMessage[] = [{ role: 'user', content: 'render it' }];
    for (let r = 0; r < 2; r++) {
      msgs.push(...step('ls renders/', 'a.mp4'));
      msgs.push(...step('motion look --at 1.5', 'frame.png'));
      msgs.push(...step('motion render --help', 'Usage'));
    }
    expect(findLoop(msgs)).toBeNull();
  });

  it('the same sentence over the same few commands is caught early', () => {
    expect(findLoop(motionLoop(2))?.echo).toContain('coordinate present');
  });

  it('only the current turn counts: a loop before the last user message is history', () => {
    const msgs = [...motionLoop(5), { role: 'user', content: 'thanks, now something else' }];
    expect(findLoop(msgs)).toBeNull();
  });

  it('a loop that outlives its repairs is told to stop and answer', () => {
    const rounds = Math.ceil(STOP_AFTER_CALLS / 3);
    const note = JSON.stringify(repairLoop(motionLoop(rounds))?.messages.at(-1));
    expect(note).toContain('Stop running commands now');
  });

  it('the note reads the same on every request while the loop stands (cache-stable)', () => {
    const a = repairLoop(motionLoop(5))?.messages;
    const b = repairLoop(motionLoop(5))?.messages;
    expect(JSON.stringify(a?.at(-1))).toBe(JSON.stringify(b?.at(-1)));
  });
});
