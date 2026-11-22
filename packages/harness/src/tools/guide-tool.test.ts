import { describe, expect, it } from 'vitest';
import { minimalPrompt, promptMode } from '../prompt/compact-prompt.js';
import { GUIDE_TOPICS, guideIndex, guideText } from './guide-tool.js';

describe('guide', () => {
  it('lists the topics with no topic', () => {
    expect(guideText(undefined)).toBe(guideIndex());
    for (const k of Object.keys(GUIDE_TOPICS)) expect(guideIndex()).toContain(`  ${k} — `);
  });
  it('answers a topic, a prefix of one, and an unknown word with the index', () => {
    expect(guideText('make')).toContain('media generate image');
    expect(guideText('pres')).toContain('coordinate present');
    expect(guideText('nope')).toContain('No topic "nope"');
  });
  it('gives everything for all', () => {
    const all = guideText('all');
    for (const k of Object.keys(GUIDE_TOPICS)) expect(all).toContain(`## ${k}:`);
  });
});

describe('minimal prompt', () => {
  const full = [
    'These commands are your abilities. Run them with the `bash` tool.',
    '',
    '  media — Create images, video, speech, music and sound effects on-device.',
    '  apple — Apple apps (Mail, …) — OFF on this Mac; `apple status` says how the user turns it on.',
    '  newthing — Does a new thing.',
    '',
    'Current date: 2026-11-22',
  ].join('\n');
  it('keeps the date, glossed commands, the off list, the act-first line and present', () => {
    const p = minimalPrompt(full);
    expect(p).toContain('Today is 2026-11-22.');
    expect(p).toContain('media (pictures and textures, video, speech, music, sound)');
    expect(p).toContain('newthing');
    expect(p).toContain('Off on this Mac: apple (`apple status`');
    expect(p).toContain('Act first');
    expect(p).toContain('coordinate present <path>');
    expect(p).toContain('`guide`');
    expect(p).toContain('Never draw one in code');
    expect(p.length).toBeLessThan(2100);
  });
  it('is chosen by BOBBLE_PROMPT=minimal only', () => {
    expect(promptMode({ BOBBLE_PROMPT: 'minimal' })).toBe('minimal');
    expect(promptMode({})).toBe('full');
  });
});
