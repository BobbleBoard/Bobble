/**
 * A QUANT MADE ON THIS MACHINE (catalog `madeFrom`): `llama-quantize` from the
 * build that runs the model turns one quant of it into another. Every llama.cpp
 * release and fork prebuild ships the quantizer beside `llama-server`, and the
 * quantizer must know the architecture, so it is the model's own engine that
 * makes it.
 *
 * Requantizing (Q8_0 → Q6_K) needs `--allow-requantize`. It is what
 * tools/speed-bench did on 2026-10-23 to measure the 6-bit Spark and Nanbeige
 * that became the defaults, so the default is the file that was measured.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Makes `dest` (quant `quant`) from `src`; the downloader's hook for {@link CatalogFile.madeFrom}. */
export type MakeQuant = (src: string, dest: string, quant: string) => Promise<void>;

/** The quantizer beside a `llama-server`. */
export function quantizerBeside(serverPath: string): string {
  return join(dirname(serverPath), 'llama-quantize');
}

/** `llama-quantize` arguments for one requantization. */
export function quantizeArgs(src: string, dest: string, quant: string): string[] {
  return ['--allow-requantize', src, dest, quant];
}

/** Lowercase hex sha256 of a file, streamed. */
export async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * Make `dest` through `make` into a temporary name beside it, check its digest
 * when the catalog records one, then rename into place: a reader sees no file
 * or the whole file. A mismatch is refused and nothing is left behind, so the
 * launch keeps running the source.
 */
export async function makeQuantFile(opts: {
  readonly src: string;
  readonly dest: string;
  readonly quant: string;
  readonly make: MakeQuant;
  readonly expectSha256?: string;
}): Promise<void> {
  const tmp = `${opts.dest}.making`;
  await rm(tmp, { force: true });
  try {
    await opts.make(opts.src, tmp, opts.quant);
    if (opts.expectSha256 !== undefined) {
      const got = await sha256Of(tmp);
      if (got !== opts.expectSha256) {
        throw new Error(`the ${opts.quant} made here does not match its recorded sha256`);
      }
    }
    await rename(tmp, opts.dest);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}
