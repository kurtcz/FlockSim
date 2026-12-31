// The reedbed: a wide marsh of reeds, laced with pools and channels round a mere, with willow thickets
// strewn in it, damp meadow along its rim and a dense wood all round. What lies where is worked out here,
// once, in a worker (marsh-worker.ts), and drawn by marsh.wgsl. Places are in eye heights of some 95 m,
// from the middle of the flock's circle; v runs the way the landing page looks, to the setting sun.
import { YAW, ihash, noise, smoothstep } from './coast-map';

export const MARSH_HALF = 40; // the map reaches so far either way
export const MARSH_SIDE = 2048;
export const REEDS_TOP = 0.046; // no reed stands higher over the water
export const WOOD_TOP = 0.27; // and no tree
const [C, S] = [Math.cos(YAW), Math.sin(YAW)];
const TEXEL = (2 * MARSH_HALF) / MARSH_SIDE;
const OFF_MOST = 3; // as far as anything is told how far off it is

const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

// How far (x, z) is within the wood, about: below 0 outside it.
function woodAt(x: number, z: number): number {
  const wide = 17.5 + 11 * (noise(x * 0.11 + 40, z * 0.11 + 70) - 0.5) + 5 * (noise(x * 0.33 + 11, z * 0.33 + 5) - 0.5);
  return Math.hypot(x, z) - wide + 0.9 * (noise(x * 1.3 + 3, z * 1.3 + 9) - 0.5) + 0.3 * (noise(x * 4.1, z * 4.1) - 0.5);
}

// How far it is within open water, about, so too: the mere with its islands, round pools that run into
// one another, and channels that wind between them.
function waterAt(x: number, z: number, wood: number): number {
  const bent = (k: number, far: number, seed: number) => far * (noise(x * k + seed, z * k + 1.7 * seed) - 0.5);
  const [a, b] = [x + bent(0.8, 1.1, 31) + bent(2.9, 0.34, 7) + bent(8.3, 0.1, 19), z + bent(0.8, 1.1, 57) + bent(2.9, 0.34, 83) + bent(8.3, 0.1, 61)];
  const [u, v] = [C * a - S * b, -S * a - C * b];
  let water = 2.6 * (1 - Math.hypot((u - 0.3) / 2.9, (v - 2.2) / 3.7));
  // (Islands, thicker toward its shores.)
  water -= 9 * Math.max(0.7 * noise(a * 0.85 + 90, b * 0.85 + 12) + 0.3 * noise(a * 2.1 + 17, b * 2.1 + 52) - 0.53, 0) * smoothstep(2.6, 1.2, water);
  const [ci, cj] = [Math.floor(a / 2.3), Math.floor(b / 2.3)];
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      if (ihash(i, j, 901) > 0.82) continue;
      const size = ihash(i, j, 907);
      const wide = 0.16 + 0.75 * size * size;
      const [dx, dz] = [a - (i + 0.15 + 0.7 * ihash(i, j, 903)) * 2.3, b - (j + 0.15 + 0.7 * ihash(i, j, 905)) * 2.3];
      const turn = 3.14 * ihash(i, j, 909);
      const [p, q] = [Math.cos(turn) * dx + Math.sin(turn) * dz, Math.cos(turn) * dz - Math.sin(turn) * dx];
      water = smax(water, wide - Math.hypot(p * 0.72, q * 1.2), 0.3);
    }
  }
  const winds = Math.abs(noise(a * 0.21 + 5, b * 0.21 + 33) - 0.5) / 0.3;
  const ways = Math.abs(noise(a * 0.37 + 71, b * 0.37 + 3) - 0.5) / 0.52;
  const cut = 0.035 + 0.09 * smoothstep(0.35, 0.75, noise(a * 0.5 + 8, b * 0.5 + 2));
  water = smax(water, Math.max(cut - winds, 0.7 * cut - ways), 0.12);
  return Math.min(water, -wood - 0.35);
}

// How far each point is from the edge of what `inside` holds, in eye heights: above 0 within it.
function offEdge(inside: Uint8Array): Float32Array {
  const n = MARSH_SIDE;
  const far = 1e9;
  const line = new Float64Array(n);
  const [at, from] = [new Int32Array(n), new Float64Array(n + 1)];
  // The squares of the distances to the nearest point that `of` holds, a line at a time.
  const squares = (of: number) => {
    const d = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) d[k] = inside[k] === of ? 0 : far;
    for (const [step, stride] of [[1, n], [n, 1]]) {
      for (let row = 0; row < n; row++) {
        for (let i = 0; i < n; i++) line[i] = d[row * stride + i * step];
        let k = 0;
        at[0] = 0;
        from[0] = -far;
        from[1] = far;
        for (let q = 1; q < n; q++) {
          let s = 0;
          for (; ;) {
            const p = at[k];
            s = (line[q] + q * q - line[p] - p * p) / (2 * q - 2 * p);
            if (s > from[k] || k === 0) break;
            k--;
          }
          if (s <= from[k]) at[k] = q;
          else {
            k++;
            at[k] = q;
            from[k] = s;
          }
          from[k + 1] = far;
        }
        k = 0;
        for (let q = 0; q < n; q++) {
          while (from[k + 1] < q) k++;
          d[row * stride + q * step] = Math.min((q - at[k]) ** 2 + line[at[k]], far);
        }
      }
    }
    return d;
  };
  const [out, within] = [squares(1), squares(0)];
  for (let k = 0; k < n * n; k++) out[k] = Math.min(Math.max((Math.sqrt(within[k]) - Math.sqrt(out[k])) * TEXEL, -OFF_MOST), OFF_MOST);
  // (Smoothed a little, or the edge would go in steps.)
  for (let round = 0; round < 2; round++) {
    for (const step of [1, n]) {
      const was = out.slice();
      for (let k = n; k < n * n - n; k++) out[k] = 0.25 * was[k - step] + 0.5 * was[k] + 0.25 * was[k + step];
    }
  }
  return out;
}

// Four numbers to a point: how far within the land from the water's edge (below 0: how far out on the
// water); how far within the reeds; how tall they are there; and how high the wood's
// canopy (below 0: how far off the wood is).
export function marshMap(): Float32Array {
  const n = MARSH_SIDE;
  const [water, reeds, wood] = [new Uint8Array(n * n), new Uint8Array(n * n), new Uint8Array(n * n)];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, z] = [(i + 0.5) * TEXEL - MARSH_HALF, (j + 0.5) * TEXEL - MARSH_HALF];
      const k = j * n + i;
      const w = woodAt(x, z);
      if (w > 0) {
        wood[k] = 1;
        water[k] = 1;
        continue;
      }
      water[k] = waterAt(x, z, w) > 0 ? 0 : 1; // (1 for the land)
      const meadow = w + 3.2 * (noise(x * 0.27 + 50, z * 0.27 + 21) - 0.4) + 0.4 * (noise(x * 2.1 + 6, z * 2.1 + 2) - 0.5);
      const hollow = noise(x * 0.55 + 61, z * 0.55 + 13) + 0.25 * (noise(x * 2.7, z * 2.7) - 0.5) + 0.1 * (noise(x * 9.1, z * 9.1) - 0.5);
      reeds[k] = meadow < 0 && hollow < 0.85 ? 1 : 0;
    }
  }
  const [shore, stand, trees] = [offEdge(water), offEdge(reeds), offEdge(wood)];
  const map = new Float32Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, z] = [(i + 0.5) * TEXEL - MARSH_HALF, (j + 0.5) * TEXEL - MARSH_HALF];
      const k = j * n + i;
      const tall = 0.019 + 0.013 * noise(x * 0.8 + 14, z * 0.8 + 44) + 0.01 * noise(x * 3.1 + 2, z * 3.1 + 7) + 0.004 * noise(x * 9.7, z * 9.7);
      const crowns = 0.13 + 0.06 * noise(x * 0.45 + 8, z * 0.45 + 3) + 0.04 * noise(x * 1.6 + 5, z * 1.6 + 1);
      map.set([shore[k], stand[k], tall, trees[k] > 0.04 ? crowns * smoothstep(0.04, 0.24, trees[k]) : trees[k] - 0.04], k * 4);
    }
  }
  return map;
}

// The trees that stand apart, one to a square at most, as the canyons' (see canyonPlants): willows, alders and
// birches in thickets among the reeds, and every tree of the wood, the tall ones first, then lesser ones in the gaps, then
// hazel and hawthorn under them. Of each square: where in it the tree stands,
// how tall it is, and its kind and chance; or, with -1 for the kind, how many squares off the nearest one is. Every
// square a crown reaches into has it.
export const MARSH_PLANT_GRID = 1 / 15;
export const MARSH_PLANTS_SIDE = 1200; // as wide as the map
const [OAK, ALDER, WILLOW, ASH, BIRCH, HAWTHORN, HAZEL] = [0, 1, 2, 3, 8, 12, 13]; // (an alder is the lime's picture, a willow the field maple's: as by the hills' lakes)
export function marshPlants(map: Float32Array): Float32Array {
  const [n, grid] = [MARSH_PLANTS_SIDE, MARSH_PLANT_GRID];
  const half = (n * grid) / 2;
  const plants = new Float32Array(n * n * 4);
  const taken = new Uint8Array(n * n);
  // (Thinly at first, or they would pack in rows.)
  const [thick, share] = [[0.03, 0.06, 0.15, 0.4, 0.5], [1, 0.95, 0.8, 0.62, 0.3]];
  for (let round = 0; round < 5; round++) {
    for (let j = 2; j < n - 2; j++) {
      for (let i = 2; i < n - 2; i++) {
        const seed = 931 + 10 * round;
        const [p, q, chance, size, pick] = [0, 1, 2, 3, 4].map((s) => ihash(i, j, seed + s));
        const [x, z] = [(i + p) * grid - half, (j + q) * grid - half];
        const [mi, mj] = [x, z].map((at) => Math.floor((at + MARSH_HALF) / TEXEL));
        const m = (mj * MARSH_SIDE + mi) * 4;
        const [shore, crowns] = [map[m], map[m + 3]];
        if (shore < 0.03 || taken[j * n + i] || (round > 2 && crowns < -0.1)) continue;
        const within = shore > 0.2 || crowns > 0 ? woodAt(x, z) : -1;
        const wood = within > -0.06;
        let kind = -1;
        let tall = 0;
        if (wood) {
          if (chance > thick[round]) continue;
          // (Alone together in stands, as trees grow; more willow and alder by the marsh.)
          const own = 0.45 * pick + 0.55 * smoothstep(0.2, 0.8, noise(x * 0.5 + 23, z * 0.5 + 91)) - 0.25 * smoothstep(1.2, 0, within);
          kind = round === 4 ? (pick < 0.6 ? HAZEL : HAWTHORN) : own < 0.08 ? WILLOW : own < 0.32 ? ALDER : own < 0.5 ? BIRCH : own < 0.76 ? OAK : ASH;
          tall = (0.12 + 0.09 * size * size + 0.025 * noise(x * 1.3 + 40, z * 1.3 + 12)) * share[round]; // (a few stand out over the rest)
        } else {
          const thicket = noise(x * 0.42 + 77, z * 0.42 + 29) + 0.45 * (noise(x * 1.9 + 4, z * 1.9 + 8) - 0.5);
          const dense = smoothstep(0.7, 0.88, thicket);
          if (chance < 0.4 * dense) {
            kind = pick < 0.6 ? WILLOW : pick < 0.85 ? ALDER : BIRCH;
            tall = (0.05 + 0.07 * size) * (0.6 + 0.6 * dense);
          } else if (chance > 0.9984) {
            kind = pick < 0.75 ? WILLOW : BIRCH;
            tall = 0.035 + 0.05 * size;
          }
        }
        if (kind < 0) continue;
        const crown = ((kind >= HAWTHORN ? 0.5 : kind === WILLOW ? 0.46 : 0.4) * tall) / grid; // (as wide as they are drawn, or the wood shows its floor all over)
        const [i0, i1, j0, j1] = [p - crown, p + crown, q - crown, q + crown].map(Math.floor);
        let free = true;
        for (let b = j0; b <= j1; b++) for (let a = i0; a <= i1; a++) if (i + a < 0 || i + a >= n || j + b < 0 || j + b >= n || taken[(j + b) * n + i + a]) free = false;
        if (!free) continue;
        const what = kind + 0.96 * ihash(i, j, seed + 5);
        for (let b = j0; b <= j1; b++) {
          for (let a = i0; a <= i1; a++) {
            const k = (j + b) * n + i + a;
            taken[k] = 1;
            plants.set([p - a, q - b, tall, what], k * 4);
          }
        }
      }
    }
  }
  for (let k = 0; k < n * n; k++) if (!taken[k]) plants.set([1e3, 0, 0, -1], k * 4);
  const off = (i: number, j: number) => (i < 0 || j < 0 || i >= n || j >= n ? 1e3 : plants[(j * n + i) * 4 + 3] >= 0 ? 0 : plants[(j * n + i) * 4]);
  for (const way of [1, -1]) {
    for (let m = 0; m < n * n; m++) {
      const k = way > 0 ? m : n * n - 1 - m;
      if (taken[k]) continue;
      const [i, j] = [k % n, Math.floor(k / n)];
      plants[k * 4] = Math.min(plants[k * 4], Math.min(off(i - way, j), off(i - 1, j - way), off(i, j - way), off(i + 1, j - way)) + 1);
    }
  }
  return plants;
}

// The map as the page keeps it, for whoever flies there: set once the worker is done.
let known: { map: Float32Array; plants: Float32Array } | null = null;
export function knowMarsh(map: Float32Array, plants: Float32Array): void {
  known = { map, plants };
}

// Of the map at (x, z), smoothed between its points; null until it is there, or past its edge.
export function marshAt(x: number, z: number): [number, number, number, number] | null {
  if (!known) return null;
  const [a, b] = [(x + MARSH_HALF) / TEXEL - 0.5, (z + MARSH_HALF) / TEXEL - 0.5];
  const [i, j] = [Math.floor(a), Math.floor(b)];
  if (i < 0 || j < 0 || i >= MARSH_SIDE - 1 || j >= MARSH_SIDE - 1) return null;
  const { map } = known;
  const one = (c: number) => {
    const at = (di: number, dj: number) => map[((j + dj) * MARSH_SIDE + i + di) * 4 + c];
    const [f, g] = [a - i, b - j];
    return (at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g;
  };
  return [one(0), one(1), one(2), one(3)];
}

// How high what stands at (x, z) reaches, over the water: 0 on it, the reeds' tops, the trees'. For cameras and birds.
export function marshHeight(x: number, z: number): number {
  const m = marshAt(x, z);
  if (!m) return known ? 0.2 : 0;
  let high = Math.max(m[2] * smoothstep(-0.012, 0.02, m[0]) * (0.25 + 0.75 * smoothstep(-0.02, 0.03, m[1])), m[3] * 1.12);
  const tree = marshTree(x, z);
  if (tree) high = Math.max(high, tree[2] * Math.sqrt(Math.max(1 - (Math.hypot(x - tree[0], z - tree[1]) / (0.5 * tree[2])) ** 2, 0)));
  return high;
}

// How far within the reeds (x, z) is as they are drawn, below 0 outside them: as grows() in marsh.wgsl. Their
// tufts stand out over the water, up to some 4 m past the map's own edge.
function grows(x: number, z: number, m: [number, number, number, number]): number {
  const by = Math.min(m[1], m[0] + 0.016);
  if (Math.abs(by) > 0.05) return by;
  return by + 0.034 * (noise(x * 13, z * 13) - 0.5) + 0.014 * (noise(x * 47, z * 47) - 0.5);
}

// Whether there is open water at (x, z), clear of the reeds and the shore as they are drawn (see shore_at() there too).
const CLEAR = 0.012; // a metre: they sway, and a bird is not a point
export function marshOpen(x: number, z: number): boolean {
  const m = marshAt(x, z);
  if (!m || grows(x, z, m) > -CLEAR) return false;
  const shore = Math.abs(m[0]) > 0.06 ? m[0] : m[0] + 0.034 * (noise(x * 9 + 5, z * 9 + 5) - 0.5) + 0.015 * (noise(x * 33, z * 33) - 0.5);
  return shore < -CLEAR;
}

// Whether the reeds or a tree, as they are drawn, stand between `at` and `eye` (x, height over the water, z).
export function marshHides(at: [number, number, number], eye: [number, number, number]): boolean {
  const way = [eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]];
  const far = Math.hypot(...way);
  // (Finely by the water, where a tuft may be all there is; and not right before the eye, where they give way.)
  let step = 0.008;
  for (let s = step; s < far - 0.012; s += step) {
    const [x, y, z] = at.map((a, k) => a + (way[k] * s) / far);
    if (y > WOOD_TOP && way[1] >= 0) return false;
    const m = marshAt(x, z);
    if (m) {
      if (grows(x, z, m) > 0 && m[2] * (0.84 + 0.32 * noise(x * 21, z * 21)) > y) return true;
      if (m[3] > y) return true;
      const tree = marshTree(x, z);
      if (tree && Math.hypot((x - tree[0]) / 0.42, (y - 0.55 * tree[2]) / 0.5, (z - tree[1]) / 0.42) < tree[2]) return true;
    }
    step = Math.min(step * 1.05, 0.03);
  }
  return false;
}

// The tree whose crown reaches into the square (x, z) is in: where it stands and how tall it is, or null.
export function marshTree(x: number, z: number): [number, number, number] | null {
  if (!known) return null;
  const half = (MARSH_PLANTS_SIDE * MARSH_PLANT_GRID) / 2;
  const [i, j] = [Math.floor((x + half) / MARSH_PLANT_GRID), Math.floor((z + half) / MARSH_PLANT_GRID)];
  if (i < 0 || j < 0 || i >= MARSH_PLANTS_SIDE || j >= MARSH_PLANTS_SIDE) return null;
  const [p, q, tall, kind] = known.plants.subarray((j * MARSH_PLANTS_SIDE + i) * 4);
  return kind < 0 ? null : [(i + p) * MARSH_PLANT_GRID - half, (j + q) * MARSH_PLANT_GRID - half, tall];
}
