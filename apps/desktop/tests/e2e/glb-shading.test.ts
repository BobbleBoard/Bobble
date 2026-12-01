import { describe, expect, it } from 'vitest';
// @ts-expect-error — a plain .mjs helper of the e2e probes, no types
import { seeThrough, shadingCensus } from './glb-shading.mjs';

/** A unit cube's 12 triangles, every one wound to face out. */
const CUBE_POS = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];
const CUBE_FACES = [
  [0, 2, 1],
  [0, 3, 2],
  [4, 5, 6],
  [4, 6, 7],
  [0, 1, 5],
  [0, 5, 4],
  [2, 3, 7],
  [2, 7, 6],
  [1, 2, 6],
  [1, 6, 5],
  [3, 0, 4],
  [3, 4, 7],
];

/** The smallest .glb a reader must take: one primitive, positions + uint32 indices. */
function glb(faces: number[][], pos = CUBE_POS): Buffer {
  const p = Buffer.from(new Float32Array(pos.flat()).buffer);
  const i = Buffer.from(new Uint32Array(faces.flat()).buffer);
  const bin = Buffer.concat([p, i]);
  const lo = [0, 1, 2].map((c) => Math.min(...pos.map((v) => v[c] as number)));
  const hi = [0, 1, 2].map((c) => Math.max(...pos.map((v) => v[c] as number)));
  const json = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: p.length },
      { buffer: 0, byteOffset: p.length, byteLength: i.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length, type: 'VEC3', min: lo, max: hi },
      { bufferView: 1, componentType: 5125, count: faces.length * 3, type: 'SCALAR' },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  };
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const chunk = (body: Buffer, type: number): Buffer => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(body.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, body]);
  };
  return Buffer.concat([header, chunk(js, 0x4e4f534a), chunk(bin, 0x004e4942)]);
}

describe('shadingCensus — what the viewer will shade wrong, from the file', () => {
  it('reads a closed cube wound alike as clean and closed', () => {
    const c = shadingCensus(glb(CUBE_FACES));
    expect(c).toMatchObject({
      faces: 12,
      fileNormals: false,
      against: 0,
      open: 0,
      nonManifold: 0,
      pieces: 1,
      largest: 100,
    });
  });

  it('sees a face wound against its neighbours on a smooth surface', () => {
    // A 4×4 grid in z=0, 32 triangles facing +z; one interior triangle turned.
    const pos: number[][] = [];
    for (let y = 0; y <= 4; y += 1) for (let x = 0; x <= 4; x += 1) pos.push([x, y, 0]);
    const faces: number[][] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const a = y * 5 + x;
        faces.push([a, a + 1, a + 6], [a, a + 6, a + 5]);
      }
    }
    expect(shadingCensus(glb(faces, pos)).against).toBe(0);
    const turned = faces.map((f, k) => (k === 10 ? [f[0], f[2], f[1]] : f)) as number[][];
    const c = shadingCensus(glb(turned, pos));
    expect(c.againstFaces).toBeCloseTo(100 / 32, 1);
    expect(c.against).toBeCloseTo(100 / 32, 1);
  });

  it('counts a missing face as open edges', () => {
    const c = shadingCensus(glb(CUBE_FACES.slice(1)));
    // 18 edges; the missing triangle opens its 3
    expect(c.open).toBeCloseTo((3 / 18) * 100, 1);
  });

  it('counts separate pieces', () => {
    const two = [
      ...CUBE_POS,
      ...CUBE_POS.map(([x, y, z]) => [(x as number) + 3, y as number, z as number]),
    ];
    const faces = [...CUBE_FACES, ...CUBE_FACES.map((f) => f.map((v) => v + 8))];
    expect(shadingCensus(glb(faces, two))).toMatchObject({ faces: 24, pieces: 2, crumbs: 100 });
  });

  it('keeps faces that touch only at a corner apart (a tear is a crack along edges)', () => {
    const pos = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [-1, 0, 0],
      [0, -1, 0],
    ];
    expect(
      shadingCensus(
        glb(
          [
            [0, 1, 2],
            [0, 3, 4],
          ],
          pos,
        ),
      ),
    ).toMatchObject({ pieces: 2 });
  });

  it('sees a fin: three faces on one edge break the pieces apart', () => {
    const pos = [
      [0, 0, 0],
      [1, 0, 0],
      [0.5, 1, 0],
      [0.5, -1, 0],
      [0.5, 0, 1],
    ];
    const c = shadingCensus(
      glb(
        [
          [0, 1, 2],
          [1, 0, 3],
          [0, 1, 4],
        ],
        pos,
      ),
    );
    expect(c.nonManifold).toBeGreaterThan(0);
    expect(c.pieces).toBe(3);
  });

  it('returns null for something that is not a glb', () => {
    expect(shadingCensus(Buffer.from('not a glb at all'))).toBeNull();
  });
});

/**
 * A unit square, level (glTF is Y-up) at height `y`, as an n×n grid; `skip(i, j)`
 * leaves a cell out.
 */
function level(n: number, y: number, skip: (i: number, j: number) => boolean = () => false) {
  const pos: number[][] = [];
  for (let j = 0; j <= n; j += 1) for (let i = 0; i <= n; i += 1) pos.push([i / n, y, j / n]);
  const faces: number[][] = [];
  const at = (i: number, j: number) => j * (n + 1) + i;
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      if (skip(i, j)) continue;
      faces.push([at(i, j), at(i, j + 1), at(i + 1, j + 1)]);
      faces.push([at(i, j), at(i + 1, j + 1), at(i + 1, j)]);
    }
  }
  return { pos, faces };
}

/** Several surfaces as one mesh. */
function join(...parts: { pos: number[][]; faces: number[][] }[]) {
  const pos: number[][] = [];
  const faces: number[][] = [];
  for (const p of parts) {
    const base = pos.length;
    pos.push(...p.pos);
    faces.push(...p.faces.map((f) => f.map((v) => v + base)));
  }
  return glb(faces, pos);
}

describe('seeThrough: where a model shows what TRELLIS’s surface hides', () => {
  // A fender over a track: two level plates, 0.3 apart.
  const track = level(60, 0);
  const fender = level(60, 0.3);
  const raw = join(track, fender);

  it('reads the same surface, or a coarser copy of it, as whole', () => {
    expect(seeThrough(raw, raw).seeThrough).toBe(0);
    expect(seeThrough(raw, join(level(3, 0), level(3, 0.3))).seeThrough).toBe(0);
  });

  it('sees the track through a hole torn in the fender', () => {
    const torn = level(60, 0.3, (i, j) => i >= 20 && i < 40 && j >= 20 && j < 40);
    expect(seeThrough(raw, join(track, torn)).seeThrough).toBeGreaterThan(2);
  });

  it('does not count folds: a second sheet just above the fender hides nothing', () => {
    expect(seeThrough(raw, join(track, fender, level(10, 0.302))).seeThrough).toBe(0);
  });

  it('does not count the raw surface’s own pinholes', () => {
    const pinholed = join(
      track,
      level(60, 0.3, (i, j) => i % 11 === 3 && j % 7 === 5),
    );
    expect(seeThrough(pinholed, raw).seeThrough).toBe(0);
  });

  it('returns null for something that is not a glb', () => {
    expect(seeThrough(Buffer.from('nope'), raw)).toBeNull();
  });
});
