/**
 * WHAT A 3D VIEWER WILL SHADE WRONG, READ FROM THE FILE ITSELF.
 *
 * The tank of 2026-11-29: its untextured preview showed white speckled grey.
 * Judging that from a screenshot failed. On the light card with its grid, the
 * pixel score was 0.30 before the fix and 0.30 after, and seams, panel lines
 * and grid lines all read as specks. The file says it exactly.
 *
 * Both viewers (the chat's ModelSurface and the studio's Viewer3D) draw
 * DoubleSide and light each fragment with its interpolated vertex normal
 * multiplied by gl_FrontFacing. Whichever side faces the camera, a triangle
 * comes out dark exactly when its winding and its vertex normals disagree:
 * dot(face normal, vertex normal) < 0. The vertex normals are the file's NORMAL,
 * or, when the file has none, what three's computeVertexNormals makes: the
 * area-weighted face normals summed per index (not per position). That rule is
 * repeated here, so `against` is the share of the surface the viewer will shade
 * dark for no reason.
 *
 *   against   share of surface area whose winding fights its shading normal
 *   open      share of edges (welded by position) with one face: holes, tears
 *   nonManifold  share of edges three or more faces meet on: fins, folds
 *   pieces    separate pieces (faces joined across edges exactly two share)
 *   crumbs    share of faces in pieces under CRUMB_FACES: the flakes of a torn mesh
 *   largest   share of faces in the largest piece (one primitive only)
 *
 * Pure node, no dependencies. Compressed meshes (Draco, meshopt) are not read:
 * `null`, never a guess.
 *
 *   node tests/e2e/glb-shading.mjs a.glb [b.glb …]
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const ARRAYS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};

/** Every triangle primitive in a .glb: positions, indices and the file's normals if any. */
export function readGlbMeshes(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) return null;
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  let bin = null;
  const binAt = 20 + jsonLen;
  if (binAt + 8 <= buf.length && buf.readUInt32LE(binAt + 4) === 0x004e4942) {
    bin = buf.subarray(binAt + 8, binAt + 8 + buf.readUInt32LE(binAt));
  }
  const used = json.extensionsUsed ?? [];
  if (used.some((e) => /draco|meshopt/i.test(e)) || bin === null) return null;
  const read = (index) => {
    const acc = json.accessors[index];
    if (acc.sparse !== undefined || acc.bufferView === undefined) return null;
    const view = json.bufferViews[acc.bufferView];
    const Arr = ARRAYS[acc.componentType];
    const width = COMPONENTS[acc.type];
    const size = Arr.BYTES_PER_ELEMENT;
    const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = view.byteStride ?? width * size;
    const out = new (Arr === Float32Array ? Float32Array : Uint32Array)(acc.count * width);
    if (stride === width * size && (bin.byteOffset + start) % size === 0) {
      out.set(new Arr(bin.buffer, bin.byteOffset + start, acc.count * width));
      return out;
    }
    const dv = new DataView(bin.buffer, bin.byteOffset);
    const get = {
      5120: (o) => dv.getInt8(o),
      5121: (o) => dv.getUint8(o),
      5122: (o) => dv.getInt16(o, true),
      5123: (o) => dv.getUint16(o, true),
      5125: (o) => dv.getUint32(o, true),
      5126: (o) => dv.getFloat32(o, true),
    }[acc.componentType];
    for (let i = 0; i < acc.count; i += 1) {
      for (let c = 0; c < width; c += 1) out[i * width + c] = get(start + i * stride + c * size);
    }
    return out;
  };
  const meshes = [];
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if ((prim.mode ?? 4) !== 4 || prim.attributes?.POSITION === undefined) continue;
      const positions = read(prim.attributes.POSITION);
      if (positions === null) return null;
      const count = positions.length / 3;
      let indices = prim.indices === undefined ? null : read(prim.indices);
      if (indices === null) indices = Uint32Array.from({ length: count }, (_, i) => i);
      const normals = prim.attributes.NORMAL === undefined ? null : read(prim.attributes.NORMAL);
      meshes.push({ positions, indices, normals });
    }
  }
  return meshes;
}

/**
 * The census over every triangle primitive. `maxFaces` bounds the work: a
 * bigger file gets `against` only, and `open` comes back as null.
 */
export function shadingCensus(buf, { maxFaces = 1_500_000 } = {}) {
  const meshes = readGlbMeshes(buf);
  if (meshes === null || meshes.length === 0) return null;
  let faces = 0;
  let area = 0;
  let againstArea = 0;
  let againstFaces = 0;
  let openEdges = 0;
  let edges = 0;
  let openKnown = true;
  let pieces = 0;
  let crumbFaces = 0;
  let liveFaces = 0;
  let nonManifold = 0;
  let largestFaces = 0;
  let fileNormals = true;
  for (const { positions: P, indices: F, normals } of meshes) {
    const nf = Math.floor(F.length / 3);
    faces += nf;
    const nv = P.length / 3;
    // Face normals, area-weighted (|n| = 2 × area), as three's computeVertexNormals.
    const FN = new Float64Array(nf * 3);
    for (let f = 0; f < nf; f += 1) {
      const a = F[f * 3] * 3;
      const b = F[f * 3 + 1] * 3;
      const c = F[f * 3 + 2] * 3;
      const cbx = P[c] - P[b];
      const cby = P[c + 1] - P[b + 1];
      const cbz = P[c + 2] - P[b + 2];
      const abx = P[a] - P[b];
      const aby = P[a + 1] - P[b + 1];
      const abz = P[a + 2] - P[b + 2];
      FN[f * 3] = cby * abz - cbz * aby;
      FN[f * 3 + 1] = cbz * abx - cbx * abz;
      FN[f * 3 + 2] = cbx * aby - cby * abx;
    }
    let VN = normals;
    if (VN === null) {
      fileNormals = false;
      VN = new Float64Array(nv * 3);
      for (let f = 0; f < nf; f += 1) {
        for (let k = 0; k < 3; k += 1) {
          const v = F[f * 3 + k] * 3;
          VN[v] += FN[f * 3];
          VN[v + 1] += FN[f * 3 + 1];
          VN[v + 2] += FN[f * 3 + 2];
        }
      }
    }
    for (let f = 0; f < nf; f += 1) {
      const x = FN[f * 3];
      const y = FN[f * 3 + 1];
      const z = FN[f * 3 + 2];
      const len = Math.hypot(x, y, z);
      if (len === 0) continue;
      // The interpolated normal at the centre: the corners' unit normals, summed.
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < 3; k += 1) {
        const v = F[f * 3 + k] * 3;
        const l = Math.hypot(VN[v], VN[v + 1], VN[v + 2]) || 1;
        sx += VN[v] / l;
        sy += VN[v + 1] / l;
        sz += VN[v + 2] / l;
      }
      area += len;
      if (x * sx + y * sy + z * sz < 0) {
        againstArea += len;
        againstFaces += 1;
      }
    }
    if (faces > maxFaces) {
      openKnown = false;
      continue;
    }
    // Open edges, welded by position (a textured file is split at every UV seam).
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < nv; i += 1) {
      for (let c = 0; c < 3; c += 1) {
        lo[c] = Math.min(lo[c], P[i * 3 + c]);
        hi[c] = Math.max(hi[c], P[i * 3 + c]);
      }
    }
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
    // One step in a million of the model's size: the weld NOTES.md's piece counts used
    // (scripts/decimate_ab.py). A coarser grid closes the old decimation's hairline
    // cracks and reads its 14,020 pieces as 130.
    const Q = 1e6;
    const weld = new Map();
    const id = new Uint32Array(nv);
    for (let i = 0; i < nv; i += 1) {
      const key = `${Math.round(((P[i * 3] - lo[0]) / span) * Q)},${Math.round(((P[i * 3 + 1] - lo[1]) / span) * Q)},${Math.round(((P[i * 3 + 2] - lo[2]) / span) * Q)}`;
      let w = weld.get(key);
      if (w === undefined) {
        w = weld.size;
        weld.set(key, w);
      }
      id[i] = w;
    }
    const W = weld.size;
    const keys = new Float64Array(nf * 3);
    const owner = new Uint32Array(nf * 3);
    let n = 0;
    const live = new Uint8Array(nf);
    for (let f = 0; f < nf; f += 1) {
      const x = id[F[f * 3]];
      const y = id[F[f * 3 + 1]];
      const z = id[F[f * 3 + 2]];
      if (x === y || y === z || x === z) continue; // collapsed by the weld
      live[f] = 1;
      for (let k = 0; k < 3; k += 1) {
        const a = id[F[f * 3 + k]];
        const b = id[F[f * 3 + ((k + 1) % 3)]];
        keys[n] = Math.min(a, b) * W + Math.max(a, b);
        owner[n] = f;
        n += 1;
      }
    }
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i += 1) order[i] = i;
    order.sort((x, y) => keys[x] - keys[y]);
    // Pieces: faces joined across a shared edge (union-find, path halving). A
    // tear is a crack along edges, so faces touching only at a corner are apart.
    const parent = new Int32Array(nf);
    for (let f = 0; f < nf; f += 1) parent[f] = f;
    const find = (x) => {
      let r = x;
      while (parent[r] !== r) {
        parent[r] = parent[parent[r]];
        r = parent[r];
      }
      return r;
    };
    for (let i = 0; i < n; ) {
      const key = keys[order[i]];
      let j = i + 1;
      while (j < n && keys[order[j]] === key) j += 1;
      edges += 1;
      if (j - i === 1) openEdges += 1;
      if (j - i > 2) nonManifold += 1;
      // Joined only across an edge exactly two faces share, as trimesh's
      // face_adjacency does: a fin or fold where three faces meet is a break.
      if (j - i === 2) {
        const a = find(owner[order[i]]);
        const b = find(owner[order[i + 1]]);
        if (a !== b) parent[b] = a;
      }
      i = j;
    }
    const size = new Map();
    for (let f = 0; f < nf; f += 1) {
      if (live[f] === 0) continue;
      const r = find(f);
      size.set(r, (size.get(r) ?? 0) + 1);
      liveFaces += 1;
    }
    for (const s of size.values()) largestFaces = Math.max(largestFaces, s);
    pieces += size.size;
    for (const s of size.values()) if (s < CRUMB_FACES) crumbFaces += s;
  }
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 10000) / 100 : 0);
  return {
    faces,
    fileNormals,
    against: pct(againstArea, area),
    againstFaces: pct(againstFaces, faces),
    open: openKnown ? pct(openEdges, edges) : null,
    nonManifold: openKnown ? pct(nonManifold, edges) : null,
    pieces: openKnown ? pieces : null,
    crumbs: openKnown ? pct(crumbFaces, liveFaces) : null,
    largest: openKnown && meshes.length === 1 ? pct(largestFaces, liveFaces) : null,
  };
}

/** A piece with fewer faces than this is a crumb: a flake off the surface. */
const CRUMB_FACES = 50;

/**
 * WHERE A FINISHED MODEL CAN BE SEEN THROUGH THAT TRELLIS'S OWN SURFACE CANNOT.
 *
 * The user (2026-12-01), zoomed in on a chat-made tank's fender: "this all
 * appears to me to be clear tearing". The fender was shards with holes through
 * them. The torn verdict (edges on three or more faces) read 0%: the bake's
 * clean-up had CUT those faces, and the cuts were the holes.
 *
 * Nothing counted from the topology tells a torn model from a sound one:
 * - The fixed bake keeps the decimator's folds, so it has more fins, open edges
 *   and pieces than the torn one (8.24% vs 0% of edges on 3+ faces, 25,642 vs
 *   1,254 pieces).
 * - Filling every boundary loop measures the folds' flaps, not holes (13–14%
 *   on the fixed bakes, 1.5% on the torn one).
 * - Distance from the raw surface's points to the model cannot see slits one
 *   decimated triangle wide (0.01% torn and fixed alike).
 *
 * So this measures what a viewer shows. The raw surface the model was baked
 * from (geometry.glb) and the model are both drawn into depth buffers from
 * eight directions around and above. A pixel is SEEN THROUGH when the raw
 * surface is there but the model shows something farther away by more than
 * `depthTol` of the model's size, or shows nothing where the raw surface has
 * surface all round:
 * - A torn fender lets the track behind show; a sound one does not.
 * - A fold adds surface, so it can only make the model nearer.
 * - The raw surface's own pinholes make the RAW side deeper, never the model.
 * - Pixels on the raw surface's outline or at its depth steps are left out:
 *   there any re-mesh moves by a pixel.
 *
 * Returns `{ seeThrough, pixels, size }`: seeThrough is the % of the raw
 * surface's measured pixels, over all views. Null when either file cannot be
 * read.
 */
export function seeThrough(rawBuf, modelBuf, { size = 512, depthTol = 0.01 } = {}) {
  const raw = readGlbMeshes(rawBuf);
  const model = readGlbMeshes(modelBuf);
  if (raw === null || model === null || raw.length === 0 || model.length === 0) return null;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions: P } of raw) {
    for (let i = 0; i < P.length; i += 3) {
      for (let k = 0; k < 3; k += 1) {
        if (P[i + k] < lo[k]) lo[k] = P[i + k];
        if (P[i + k] > hi[k]) hi[k] = P[i + k];
      }
    }
  }
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const half = 0.9 * span; // the box's half-diagonal fits any view
  const px = (2 * half) / size;
  const tol = depthTol * span;
  // glTF is Y-up: four sides, four three-quarter views from above.
  const dirs = [
    [0, 0, -1],
    [0, 0, 1],
    [1, 0, 0],
    [-1, 0, 0],
    [0.62, -0.48, -0.62],
    [-0.62, -0.48, -0.62],
    [0.62, -0.48, 0.62],
    [-0.62, -0.48, 0.62],
  ];
  const draw = (meshes, d, r, u) => {
    const zb = new Float32Array(size * size).fill(Infinity);
    for (const { positions: P, indices: F } of meshes) {
      const n = P.length / 3;
      const X = new Float32Array(n);
      const Y = new Float32Array(n);
      const Z = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const x = P[i * 3] - c[0];
        const y = P[i * 3 + 1] - c[1];
        const z = P[i * 3 + 2] - c[2];
        X[i] = (x * r[0] + y * r[1] + z * r[2] + half) / px - 0.5;
        Y[i] = (x * u[0] + y * u[1] + z * u[2] + half) / px - 0.5;
        Z[i] = x * d[0] + y * d[1] + z * d[2];
      }
      for (let f = 0; f + 2 < F.length; f += 3) {
        const a = F[f];
        const b = F[f + 1];
        const e = F[f + 2];
        const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[e])));
        const x1 = Math.min(size - 1, Math.floor(Math.max(X[a], X[b], X[e])));
        const y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[e])));
        const y1 = Math.min(size - 1, Math.floor(Math.max(Y[a], Y[b], Y[e])));
        if (x0 > x1 || y0 > y1) continue;
        const det = (Y[b] - Y[e]) * (X[a] - X[e]) + (X[e] - X[b]) * (Y[a] - Y[e]);
        if (Math.abs(det) < 1e-12) continue;
        for (let yy = y0; yy <= y1; yy += 1) {
          for (let xx = x0; xx <= x1; xx += 1) {
            const w0 = ((Y[b] - Y[e]) * (xx - X[e]) + (X[e] - X[b]) * (yy - Y[e])) / det;
            const w1 = ((Y[e] - Y[a]) * (xx - X[e]) + (X[a] - X[e]) * (yy - Y[e])) / det;
            const w2 = 1 - w0 - w1;
            if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
            const z = w0 * Z[a] + w1 * Z[b] + w2 * Z[e];
            const k = yy * size + xx;
            if (z < zb[k]) zb[k] = z;
          }
        }
      }
    }
    return zb;
  };
  let measured = 0;
  let through = 0;
  for (const dv of dirs) {
    const dl = Math.hypot(dv[0], dv[1], dv[2]);
    const d = [dv[0] / dl, dv[1] / dl, dv[2] / dl];
    const up = Math.abs(d[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
    let r = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]];
    const rl = Math.hypot(r[0], r[1], r[2]);
    r = [r[0] / rl, r[1] / rl, r[2] / rl];
    const u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
    const zr = draw(raw, d, r, u);
    const zm = draw(model, d, r, u);
    for (let y = 1; y < size - 1; y += 1) {
      for (let x = 1; x < size - 1; x += 1) {
        const k = y * size + x;
        const z = zr[k];
        if (z === Infinity) continue;
        // Away from the raw surface's outline and depth steps.
        let smooth = true;
        for (let dy = -1; dy <= 1 && smooth; dy += 1) {
          for (let dx = -1; dx <= 1 && smooth; dx += 1) {
            const n = zr[k + dy * size + dx];
            if (n === Infinity || Math.abs(n - z) > tol) smooth = false;
          }
        }
        if (!smooth) continue;
        measured += 1;
        if (zm[k] > z + tol) through += 1;
      }
    }
  }
  return {
    seeThrough: measured > 0 ? Math.round((through / measured) * 10000) / 100 : 0,
    pixels: measured,
    size,
  };
}

/**
 * A 3D stage's surface is speckled when more than this share of it is shaded
 * against its winding. MEASURED 2026-11-30 (deliverables/inkling-game-assets-
 * 2026-11-29/NOTES.md, "The speckled preview"): every file made before the
 * winding fix read 4.3–10.1% (the tank's preview 4.84, its geometry 4.32, five
 * assets 5.2–10.1), and the same files after it read 0–1.87%.
 */
export const AGAINST_LIMIT = Number(process.env.AGAINST_LIMIT ?? 3);

/**
 * A 3D stage is torn when more than this share of TRELLIS's own surface can be
 * seen through it (`seeThrough`). It replaces "more than 0.5% of edges on three
 * or more faces" (2026-11-30), which passed a tank whose fender the user could
 * see through.
 *
 * MEASURED 2026-12-01 on that tank, each file judged by eye in clay close-ups
 * of the fender:
 * - Holes visible: today's bake 1.46%, 600K and 1M bakes that cut fins 0.93%
 *   and 0.73%, and today's preview 7.81% (its fenders gone).
 * - Whole: the fixed bake 0.32% (0.23% at 600K), the fixed preview 0.52%.
 * - Five earlier assets: the old one-pass bakes read 0.01–0.07%, the
 *   fin-cutting clean-up 0.05–0.57%, the fixed clean-up 0.01–0.09%.
 * The margin either side of the limit is narrow (0.52 whole, 0.73 holed).
 */
export const TORN_SEE_THROUGH_LIMIT = Number(process.env.TORN_SEE_THROUGH_LIMIT ?? 0.6);

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--see-through') {
  // node tests/e2e/glb-shading.mjs --see-through geometry.glb model.glb [model.glb …]
  const [rawFile, ...models] = process.argv.slice(3);
  const rawBuf = readFileSync(rawFile);
  for (const file of models) {
    const t = Date.now();
    const m = seeThrough(rawBuf, readFileSync(file));
    console.log(file.split('/').slice(-2).join('/'), JSON.stringify(m), `${Date.now() - t} ms`);
  }
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const file of process.argv.slice(2)) {
    const t = Date.now();
    const c = shadingCensus(readFileSync(file), { maxFaces: 4_000_000 });
    console.log(file.split('/').slice(-2).join('/'), JSON.stringify(c), `${Date.now() - t} ms`);
  }
}
