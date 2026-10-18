/**
 * A MODEL WITH ITS OWN ENGINE, end to end on this machine: the release binary
 * installs from its pinned digest, the file's metadata routes to it with no
 * catalog fields at all, and an ordinary GGUF still gets the pinned engine.
 *
 * Opt-in, because it downloads the pinned release and Prism ML's (12 MB) from
 * GitHub — into the scratch cache the test setup pins — and needs a Bonsai GGUF
 * on disk:
 *
 *   PI_INFERENCE_INTEGRATION=1 BONSAI_GGUF=/path/Ternary-Bonsai-2-27B-PQ2_0.gguf \
 *   PLAIN_GGUF=/path/any-ordinary.gguf vitest run src/engine-variant.integration.test.ts
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ensureEngineFor } from './engine-select.js';
import { ensureLlamaCpp } from './llamacpp-manager.js';

const execFileAsync = promisify(execFile);
const BONSAI = process.env.BONSAI_GGUF ?? '';
const PLAIN = process.env.PLAIN_GGUF ?? '';
const RUN = process.env.PI_INFERENCE_INTEGRATION === '1' && existsSync(BONSAI);

describe.skipIf(!RUN)('an engine variant, installed and chosen for real', () => {
  it('installs Prism ML’s release and routes a bare Bonsai file to it by its metadata', async () => {
    const notes: string[] = [];
    const named = await ensureEngineFor(
      { displayName: 'Ternary Bonsai 2 27B', engineVariant: 'prism-ternary' },
      { execFileImpl: execFileAsync, onProgress: (p) => notes.push(p.note) },
    );
    expect(named.variantId).toBe('prism-ternary');
    const { stdout, stderr } = await execFileAsync(named.serverPath, ['--version']);
    expect(`${stdout}${stderr}`).toContain('commit e3de71522');
    console.log('[engine]', named.serverPath, notes);

    // A hub entry: no catalog fields, only the file.
    const bare = await ensureEngineFor(
      { displayName: 'prism-ml/Ternary-Bonsai-2-27B-gguf · PQ2_0' },
      { execFileImpl: execFileAsync, modelPath: BONSAI },
    );
    expect(bare.serverPath).toBe(named.serverPath);
  }, 120_000);

  it.skipIf(!existsSync(PLAIN))(
    'keeps an ordinary GGUF on the pinned engine',
    async () => {
      const pinned = await ensureLlamaCpp();
      const plain = await ensureEngineFor(
        { displayName: 'ordinary' },
        { execFileImpl: execFileAsync, modelPath: PLAIN },
      );
      expect(plain.variantId).toBeUndefined();
      expect(plain.serverPath).toBe(pinned.serverPath);
    },
    120_000,
  );
});
