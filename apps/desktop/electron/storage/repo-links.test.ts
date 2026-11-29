import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyLibraryMigration,
  type MigrationMove,
  type MigrationPlan,
  splitSelfContained,
} from './library-migration';
import { materializeOutsideLinks, outsideLinks, repairShelvedHubLinks } from './repo-links';

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

const ENTRY = 'models--mlx-community--parakeet-tdt-0.6b-v3';
const HASH = `ab${'0'.repeat(62)}`;
// The real clone is APFS clonefile; a plain copy stands in so this runs anywhere.
const plainCopy = (src: string, dest: string) => cp(src, dest);

/**
 * The layout huggingface_hub 1.33 writes with its shared blob store (MEASURED
 * 2026-11-28 in the workers' hub): the bytes once in `hub/blobs/<xx>/<hash>`,
 * the repo's `blobs/<etag>` a relative link to it, and the snapshot a link to
 * that — plus a config file the repo holds itself.
 */
function sharedStoreWorld() {
  const root = mkdtempSync(path.join(tmpdir(), 'repo-links-'));
  made.push(root);
  const hub = path.join(root, 'support', 'gen3d', 'hf', 'hub');
  const repo = path.join(hub, ENTRY);
  mkdirSync(path.join(hub, 'blobs', 'ab'), { recursive: true });
  writeFileSync(path.join(hub, 'blobs', 'ab', HASH), 'model weights');
  mkdirSync(path.join(repo, 'blobs'), { recursive: true });
  mkdirSync(path.join(repo, 'snapshots', 'rev1'), { recursive: true });
  mkdirSync(path.join(repo, 'refs'));
  writeFileSync(path.join(repo, 'refs', 'main'), 'rev1');
  symlinkSync(`../../blobs/ab/${HASH}`, path.join(repo, 'blobs', 'etag1'));
  writeFileSync(path.join(repo, 'blobs', 'etag2'), '{"model_type":"parakeet"}');
  symlinkSync('../../blobs/etag1', path.join(repo, 'snapshots', 'rev1', 'model.safetensors'));
  symlinkSync('../../blobs/etag2', path.join(repo, 'snapshots', 'rev1', 'config.json'));
  const shelf = path.join(
    root,
    'library',
    'Audio',
    'Transcription',
    'mlx-community__parakeet-tdt-0.6b-v3',
  );
  const move: MigrationMove = {
    kind: 'hub',
    from: repo,
    to: shelf,
    linkBack: true,
    shelf: 'Audio/Transcription',
  };
  return { hub, repo, shelf, move };
}

const weights = (dir: string) =>
  readFileSync(path.join(dir, 'snapshots', 'rev1', 'model.safetensors'), 'utf8');

describe('outsideLinks', () => {
  it('finds the links into the shared store, not the snapshot’s links inside the repo', () => {
    const w = sharedStoreWorld();
    expect(outsideLinks(w.repo)).toEqual([
      { link: path.join(w.repo, 'blobs', 'etag1'), target: path.join(w.hub, 'blobs', 'ab', HASH) },
    ]);
  });
});

describe('moving a shared-store repo onto a shelf', () => {
  it('a plain rename breaks it: the relative link now points under the shelf (the bug)', () => {
    const w = sharedStoreWorld();
    applyLibraryMigration({ moves: [w.move], unsorted: [] });
    expect(() => weights(w.shelf)).toThrow(/ENOENT/);
  });

  it('is held back by the plan, made self-contained, then moved — and reads through the hub link', async () => {
    const w = sharedStoreWorld();
    const plan: MigrationPlan = { moves: [w.move], unsorted: [] };
    const { now, later } = splitSelfContained(plan, (dir) => outsideLinks(dir).length > 0);
    expect(now.moves).toEqual([]);
    expect(later).toEqual([w.move]);

    const made = await materializeOutsideLinks(w.repo, w.repo, { clone: plainCopy });
    expect(made.cloned).toEqual([path.join(w.repo, 'blobs', 'etag1')]);
    const result = applyLibraryMigration({ moves: [...later], unsorted: [] });
    expect(result.moved).toHaveLength(1);

    expect(weights(w.shelf)).toBe('model weights');
    expect(weights(w.repo)).toBe('model weights'); // the hub entry is the link back
    expect(lstatSync(path.join(w.shelf, 'blobs', 'etag1')).isFile()).toBe(true);
    // The snapshot's own links stay links, and nothing points out any more.
    expect(
      lstatSync(path.join(w.shelf, 'snapshots', 'rev1', 'model.safetensors')).isSymbolicLink(),
    ).toBe(true);
    expect(outsideLinks(w.shelf, w.repo)).toEqual([]);
    // The store keeps its copy (another repo may share it).
    expect(existsSync(path.join(w.hub, 'blobs', 'ab', HASH))).toBe(true);
  });

  it('a repo with no outside links moves now, as before', () => {
    const w = sharedStoreWorld();
    rmSync(path.join(w.repo, 'blobs', 'etag1'));
    writeFileSync(path.join(w.repo, 'blobs', 'etag1'), 'its own bytes');
    const { now, later } = splitSelfContained(
      { moves: [w.move], unsorted: [] },
      (dir) => outsideLinks(dir).length > 0,
    );
    expect(now.moves).toEqual([w.move]);
    expect(later).toEqual([]);
  });
});

describe('the boot pass, for a repo moved before the fix', () => {
  it('repairs the broken link from the store still in the hub, fetching nothing', async () => {
    const w = sharedStoreWorld();
    applyLibraryMigration({ moves: [w.move], unsorted: [] }); // the old migration
    expect(() => weights(w.shelf)).toThrow(/ENOENT/);

    const outcomes = await repairShelvedHubLinks(w.hub, { clone: plainCopy });
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ entry: ENTRY, dropped: [], failed: [] });
    expect(outcomes[0]?.cloned).toEqual([path.join(realpathSync(w.shelf), 'blobs', 'etag1')]);
    expect(weights(w.shelf)).toBe('model weights');
    expect(weights(w.repo)).toBe('model weights');

    // A second boot finds nothing to do.
    expect(await repairShelvedHubLinks(w.hub, { clone: plainCopy })).toEqual([]);
  });

  it('removes a link the store can no longer serve, so huggingface_hub fetches that file again', async () => {
    const w = sharedStoreWorld();
    applyLibraryMigration({ moves: [w.move], unsorted: [] });
    rmSync(path.join(w.hub, 'blobs', 'ab', HASH));
    const outcomes = await repairShelvedHubLinks(w.hub, { clone: plainCopy });
    expect(outcomes[0]?.dropped).toEqual([path.join(realpathSync(w.shelf), 'blobs', 'etag1')]);
    expect(existsSync(path.join(w.shelf, 'blobs', 'etag1'))).toBe(false);
    // The repo's own file is untouched.
    expect(readFileSync(path.join(w.shelf, 'snapshots', 'rev1', 'config.json'), 'utf8')).toContain(
      'parakeet',
    );
  });

  it('leaves a repo a job is writing alone', async () => {
    const w = sharedStoreWorld();
    applyLibraryMigration({ moves: [w.move], unsorted: [] });
    expect(
      await repairShelvedHubLinks(w.hub, { clone: plainCopy, skip: (e) => e === ENTRY }),
    ).toEqual([]);
    expect(() => weights(w.shelf)).toThrow(/ENOENT/);
  });

  it.runIf(process.platform === 'darwin')(
    'the default clone (cp -c) does it on this Mac’s disk',
    async () => {
      const w = sharedStoreWorld();
      applyLibraryMigration({ moves: [w.move], unsorted: [] });
      await repairShelvedHubLinks(w.hub);
      expect(weights(w.shelf)).toBe('model weights');
    },
  );
});
