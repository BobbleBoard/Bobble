import { describe, expect, it } from 'vitest';
import { missingClaim, missingClaimNudge, namedFiles } from './missing-claim';

const reply = (text: string) => ({ role: 'assistant', content: [{ type: 'text', text }] });
const result = (text: string, isError = true) => ({
  role: 'toolResult',
  content: [{ type: 'text', text }],
  isError,
});

describe('namedFiles', () => {
  it('finds files in code spans and bare names with an extension', () => {
    expect(
      namedFiles(
        'Final image: `fightgame_generic.png` (also copied as out/a.png). Version 2.1 ok.',
      ),
    ).toEqual(['fightgame_generic.png', 'out/a.png']);
    expect(namedFiles('See https://x.com/a.png and `npm run build`')).toEqual([]);
  });
});

describe('missingClaim (MEASURED 2026-11-25: "Done … Final image: fightgame_generic.png" after cp failed)', () => {
  it('sends back a reply that hands over a file the turn failed to make', () => {
    const turn = [
      result('cp: final_stage.png: No such file or directory\nCommand exited with code 1'),
      reply('Done. Final image: `fightgame_generic.png`'),
    ];
    // The cp failed on final_stage, the reply names fightgame_generic: a slash-less name
    // is only flagged when a result mentions it.
    expect(missingClaim(turn, '/ws', () => false)).toBeNull();
    const turn2 = [
      result('cp: final_stage.png: No such file or directory'),
      result("magick: unable to open image 'fightgame_generic.png': No such file or directory"),
      reply('Done. Final image: `fightgame_generic.png`'),
    ];
    const m = missingClaim(turn2, '/ws', () => false);
    expect(m?.file).toBe('fightgame_generic.png');
    expect(missingClaimNudge(m ?? { file: '', failure: null })).toMatch(
      /no such file in the workspace/,
    );
  });

  it('flags a named path that is not there even without a failed result', () => {
    expect(missingClaim([reply('Rendered to `renders/film.mp4`.')], '/ws', () => false)?.file).toBe(
      'renders/film.mp4',
    );
  });

  it('accepts a path given from inside the folder the turn worked in (MEASURED 2026-11-25)', () => {
    // Inkling rendered motion/openmind-launch/renders/openmind-launch.mp4 and said
    // `renders/openmind-launch.mp4`; flagged, it copied the 4 MB render to a second place.
    const turn = [
      {
        role: 'assistant',
        content: [
          { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'motion render motion/openmind-launch' } },
        ],
      },
      result('Rendered motion/openmind-launch/renders/openmind-launch.mp4 (20.0 s)', false),
      reply('Done: `renders/openmind-launch.mp4`, 1080p.'),
    ];
    const there = new Set(['/ws/motion/openmind-launch/renders/openmind-launch.mp4']);
    expect(missingClaim(turn, '/ws', (p) => there.has(p))).toBeNull();
    // …but not when that longer path is not on disk either.
    expect(missingClaim(turn, '/ws', () => false)?.file).toBe('renders/openmind-launch.mp4');
  });

  it('leaves a reply alone when its files are there', () => {
    expect(missingClaim([reply('Rendered to `renders/film.mp4`.')], '/ws', () => true)).toBeNull();
  });
});
