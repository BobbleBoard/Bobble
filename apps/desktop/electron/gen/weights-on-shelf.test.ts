import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getModel, type ModalityModel } from '@bobble/gen-service';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  PREPARED_COMPONENTS,
  preparedDir,
  preparedPartial,
  preparedPresent,
  weightsMeta,
  weightsPresent,
} from './weights-on-shelf';

/**
 * A model MADE on this Mac (mflux.prepared — Qwen-Image 2.1): where its
 * folder is, when it counts as there, and what the button says it costs.
 * The library root is a temp dir through BOBBLE_MODELS_DIR, the same
 * override the app itself honours.
 */
describe('prepared weights on the shelf', () => {
  let library: string;
  let saved: string | undefined;
  const qwen = getModel('qwen-image-2.1') as ModalityModel;

  beforeEach(() => {
    library = mkdtempSync(path.join(tmpdir(), 'bobble-library-'));
    saved = process.env.BOBBLE_MODELS_DIR;
    process.env.BOBBLE_MODELS_DIR = library;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.BOBBLE_MODELS_DIR;
    else process.env.BOBBLE_MODELS_DIR = saved;
    rmSync(library, { recursive: true, force: true });
  });

  it('lives in its own folder on the Image/Generation shelf, named by the catalog', () => {
    expect(preparedDir(qwen)).toBe(
      path.join(library, 'Image', 'Generation', 'qwen-image-2.1-mflux-4bit-te8'),
    );
    // Not a repo entry: a conversion has no <org__repo> of its own.
    expect(preparedDir(qwen)).not.toContain('qwen__');
  });

  it('counts as present only when every component mflux writes is there, plus the tokenizer', () => {
    const dir = preparedDir(qwen);
    expect(preparedPresent(qwen)).toBe(false);
    expect(weightsPresent(qwen)).toBe(false);
    // An interrupted save: the transformer landed, the rest did not.
    mkdirSync(path.join(dir, 'transformer'), { recursive: true });
    writeFileSync(path.join(dir, 'transformer', '0.safetensors'), '');
    writeFileSync(path.join(dir, 'transformer', 'model.safetensors.index.json'), '{}');
    expect(preparedPresent(qwen)).toBe(false);
    for (const c of PREPARED_COMPONENTS) {
      mkdirSync(path.join(dir, c), { recursive: true });
      writeFileSync(path.join(dir, c, '0.safetensors'), '');
      writeFileSync(path.join(dir, c, 'model.safetensors.index.json'), '{}');
    }
    expect(preparedPresent(qwen)).toBe(false);
    mkdirSync(path.join(dir, 'processor'), { recursive: true });
    writeFileSync(path.join(dir, 'processor', 'tokenizer.json'), '{}');
    /* Everything mflux-save wrote, and still not this model: the text-only
       save of 2026-09-20 had no vision tower and no component configs, and the
       edit loader checks those first. Part of it is there, so it is a Repair. */
    expect(preparedPresent(qwen)).toBe(false);
    expect(preparedPartial(qwen)).toBe(true);
    expect(weightsMeta(qwen)).toMatchObject({ ask: 'Repair image generation?', action: 'Repair' });
    for (const c of PREPARED_COMPONENTS) writeFileSync(path.join(dir, c, 'config.json'), '{}');
    writeFileSync(path.join(dir, 'processor', 'preprocessor_config.json'), '{}');
    expect(preparedPresent(qwen)).toBe(true);
    expect(preparedPartial(qwen)).toBe(false);
    // The weights gate reads the conversion for such a model, not a file list.
    expect(weightsPresent(qwen)).toBe(true);
  });

  it('makes the Turbo the same way, complete with its release’s newer processor config', () => {
    const turbo = getModel('qwen-image-2.1-turbo') as ModalityModel;
    const dir = preparedDir(turbo);
    expect(dir).toBe(
      path.join(library, 'Image', 'Generation', 'qwen-image-2.1-turbo-mflux-4bit-te8'),
    );
    for (const c of PREPARED_COMPONENTS) {
      mkdirSync(path.join(dir, c), { recursive: true });
      writeFileSync(path.join(dir, c, '0.safetensors'), '');
      writeFileSync(path.join(dir, c, 'model.safetensors.index.json'), '{}');
      writeFileSync(path.join(dir, c, 'config.json'), '{}');
    }
    mkdirSync(path.join(dir, 'processor'), { recursive: true });
    writeFileSync(path.join(dir, 'processor', 'tokenizer.json'), '{}');
    expect(preparedPresent(turbo)).toBe(false);
    expect(preparedPartial(turbo)).toBe(true);
    // The Turbo release ships `processor_config.json`, not `preprocessor_config.json`.
    writeFileSync(path.join(dir, 'processor', 'processor_config.json'), '{}');
    expect(preparedPresent(turbo)).toBe(true);
    expect(preparedPartial(turbo)).toBe(false);
  });

  it('says what the button fetches and what stays', () => {
    const meta = weightsMeta(qwen);
    expect(meta.label).toBe('Qwen-Image 2.1 weights');
    expect(meta.approxGB).toBe(33);
    expect(meta.blurb).toContain('33 GB');
    expect(meta.blurb).toContain('15 GB');
    expect(meta.blurb).toContain('4-bit');
    expect(meta.noun).toBe('Qwen-Image 2.1');
    // An image model asks about image generation, not about a model's files.
    expect(meta).toMatchObject({ ask: 'Install image generation?', action: 'Install' });
  });

  it('music and sound effects ask about what the person gets, with the files listed (D2, 2026-11-25)', () => {
    const sfx = getModel('stable-audio-3-sfx') as ModalityModel;
    const music = getModel('stable-audio-3-music') as ModalityModel;
    expect(sfx.weights?.map((f) => f.path)).toEqual([
      'checkpoints/stable_audio_3_small_sfx.safetensors',
      'text_encoders/t5gemma_b_b_ul2.safetensors',
    ]);
    expect(weightsMeta(sfx)).toMatchObject({
      ask: 'Install sound effect generation?',
      action: 'Install',
    });
    expect(weightsMeta(music)).toMatchObject({
      ask: 'Install music generation?',
      action: 'Install',
    });
  });

  it('a model that prepares nothing throws rather than inventing a folder', () => {
    const klein = getModel('flux2-klein-4b') as ModalityModel;
    expect(() => preparedDir(klein)).toThrow(/prepares no weights/);
    expect(preparedPresent(klein)).toBe(false);
  });
});
