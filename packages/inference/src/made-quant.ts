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

/**
 * Makes `dest` (quant `quant`) from `src` and says which engine build made it
 * (the pinned tag or a variant id); the downloader's hook for
 * {@link CatalogFile.madeFrom}.
 */
export type MakeQuant = (src: string, dest: string, quant: string) => Promise<string>;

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
 * when the catalog records what this same build made (`expect`), then rename
 * into place: a reader sees no file or the whole file. A mismatch is refused
 * and nothing is left behind, so the launch keeps running the source. Another
 * build's make is taken unchecked (its metadata may differ; the source was
 * verified and the build is pinned by its archive's digest); `checked` says
 * which happened.
 */
export async function makeQuantFile(opts: {
  readonly src: string;
  readonly dest: string;
  readonly quant: string;
  readonly make: MakeQuant;
  readonly expect?: { readonly by: string; readonly sha256: string };
}): Promise<{ readonly by: string; readonly checked: boolean }> {
  const tmp = `${opts.dest}.making`;
  await rm(tmp, { force: true });
  try {
    const by = await opts.make(opts.src, tmp, opts.quant);
    const checked = opts.expect !== undefined && opts.expect.by === by;
    if (checked) {
      const got = await sha256Of(tmp);
      if (got !== opts.expect?.sha256) {
        throw new Error(
          `the ${opts.quant} ${by} made here does not match the sha256 recorded for ${by}`,
        );
      }
    }
    await rename(tmp, opts.dest);
    return { by, checked };
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}
