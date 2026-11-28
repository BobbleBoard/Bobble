import { describe, expect, it } from 'vitest';
import {
  addedWords,
  familyMatches,
  fitWords,
  liveDownloadRepo,
  quantWords,
  taskWords,
  verdictWords,
} from './model-words';
import { RECOMMENDED_FAMILIES, recommendedFamilies } from './recommended-catalog';

const family = (id: string) => {
  const f = RECOMMENDED_FAMILIES.find((x) => x.id === id);
  if (f === undefined) throw new Error(`no family ${id}`);
  return f;
};

describe('quantWords', () => {
  it('says the bit width as a quality, not a code', () => {
    expect(quantWords('UD-Q4_K_XL').label).toBe('Balanced');
    expect(quantWords('Q4_K_M').label).toBe('Balanced');
    expect(quantWords('IQ3_XXS').label).toBe('Small');
    expect(quantWords('UD-Q2_K_XL').label).toBe('Smallest');
    expect(quantWords('Q5_K_M').label).toBe('High quality');
    expect(quantWords('Q6_K').label).toBe('High quality');
    expect(quantWords('Q8_0').label).toBe('Near original');
    expect(quantWords('BF16').label).toBe('Original');
    expect(quantWords('F16').label).toBe('Original');
  });
  it('reads MLX and recipe spellings too', () => {
    expect(quantWords('4bit').label).toBe('Balanced');
    expect(quantWords('int8').label).toBe('Near original');
    expect(quantWords('mystery').label).toBe('Standard');
  });
  it('ranks smaller below larger', () => {
    expect(quantWords('Q2_K').rank).toBeLessThan(quantWords('Q4_K_M').rank);
    expect(quantWords('Q4_K_M').rank).toBeLessThan(quantWords('BF16').rank);
  });
});

describe('fit and task words', () => {
  it('ends a sentence about this Mac', () => {
    expect(fitWords('success')).toBe('fits this Mac');
    expect(fitWords('warning')).toBe('tight on this Mac');
    expect(fitWords('danger')).toBe('too big for this Mac');
    expect(fitWords('default')).toBe('');
    expect(verdictWords('too-big')).toBe('too big for this Mac');
  });
  it('turns Hugging Face task tags into plain words', () => {
    expect(taskWords('text-generation')).toBe('Chat');
    expect(taskWords('text-to-image')).toBe('Images');
    expect(taskWords('image-to-3d')).toBe('3D');
    expect(taskWords('some-new-task')).toBe('some new task');
  });
});

describe('familyMatches — search on Recommended', () => {
  it('matches everything on an empty query', () => {
    expect(familyMatches(family('qwen3-tts'), '')).toBe(true);
    expect(familyMatches(family('qwen3-tts'), '   ')).toBe(true);
  });
  it('matches by name, case-insensitively', () => {
    expect(familyMatches(family('qwen3-tts'), 'QWEN3-tts')).toBe(true);
    expect(familyMatches(family('qwen3.5'), 'tts')).toBe(false);
  });
  it('matches what a model makes, in everyday words', () => {
    const video = recommendedFamilies().filter((f) => familyMatches(f, 'video'));
    expect(video.length).toBeGreaterThan(0);
    expect(video.every((f) => f.output === 'video')).toBe(true);
    expect(familyMatches(family('qwen3-tts'), 'voice')).toBe(true);
    expect(familyMatches(family('flux2'), 'pictures')).toBe(true);
  });
  it('matches a version label and a parameter size', () => {
    expect(familyMatches(family('qwen3.5'), '9b')).toBe(true);
    expect(familyMatches(family('qwen3-tts'), '9b')).toBe(false);
  });
  it('needs every word to land', () => {
    expect(familyMatches(family('qwen3.5'), 'qwen 9b')).toBe(true);
    expect(familyMatches(family('qwen3.5'), 'qwen video')).toBe(false);
  });
  it('finds nothing for nonsense', () => {
    expect(recommendedFamilies().filter((f) => familyMatches(f, 'zzzz'))).toHaveLength(0);
  });
});

describe('liveDownloadRepo', () => {
  const catalog = [
    { id: 'hf-qwen3.5-9b', hfRepo: 'unsloth/Qwen3.5-9B-MTP-GGUF' },
    { id: 'local-only' },
  ];
  it('maps the store record to the repo the cards are keyed on', () => {
    expect(liveDownloadRepo({ modelId: 'hf-qwen3.5-9b' }, catalog)).toBe(
      'unsloth/Qwen3.5-9B-MTP-GGUF',
    );
  });
  it('falls back to the id, and to nothing when idle', () => {
    expect(liveDownloadRepo({ modelId: 'local-only' }, catalog)).toBe('local-only');
    expect(liveDownloadRepo(null, catalog)).toBeUndefined();
  });
});

describe('addedWords', () => {
  const now = Date.parse('2026-10-19T12:00:00Z');
  it('says how long ago, roughly', () => {
    expect(addedWords(now - 3_600_000, now)).toBe('today');
    expect(addedWords(now - 12 * 86_400_000, now)).toBe('12 days ago');
    expect(addedWords(now - 90 * 86_400_000, now)).toBe('3 months ago');
    expect(addedWords(undefined, now)).toBe('');
  });
});
