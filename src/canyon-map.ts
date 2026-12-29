// The red canyons' lie of the land: a wide canyon in red sandstone with a muddy
// river winding down it, opening ahead into a plain where buttes and spires stand.
// By photographs of Monument Valley, Canyonlands and Canyon de Chelly: a sheer wall of
// one thick bed, split by upright joints; thin ledges for a cap; and at its foot a
// slope of fallen rock over softer red beds, whose harder layers stand out as low steps.
//
// Laid out as the landing page first looks: u to the right, v ahead, the eye in the
// middle. Lengths are in eye heights (95 m); height 0 is the river. The drawing
// (canyon.wgsl) reads it as pictures; cameras and flights ask it directly.

import { YAW, ihash, noise, smoothstep } from './coast-map';

export const CANYON_HALF = 60; // eye heights the map reaches either way of the middle
export const CANYON_SIDE = 2048; // points along its side
export const LEAN = 0.05; // how far a wall leans in from foot to top
export const TOP_MOST = 2.75; // no rock is higher

// A block of the thick bed, seen from above: its outline (a wall's edge bends round its
// corners by `round`), how high it stands and how high the slope reaches up its walls.
interface Block {
  line: [number, number][];
  round: number;
  top: number;
  foot: number;
  // (worked out)
  box?: [number, number, number, number];
}
const turned = (u: number, v: number, long: number, wide: number, turn: number, round: number, top: number, foot: number): Block => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  // (Not a plain box: its sides are a little out of true, each its own way.)
  const corners: [number, number][] = [[-1, -0.8], [-0.1, -1], [1, -0.9], [0.9, 0.2], [0.75, 1], [-0.2, 0.85], [-0.95, 0.95]];
  return { line: corners.map(([a, b]) => [u + a * (long - round) * c - b * (wide - round) * s, v + a * (long - round) * s + b * (wide - round) * c]), round, top, foot };
};
const spire = (u: number, v: number, wide: number, top: number, foot: number): Block => ({ line: [[u - wide * 0.3, v], [u + wide * 0.3, v + wide * 0.2], [u, v + wide * 0.3]], round: wide * 0.75, top, foot });

const BLOCKS: Block[] = [
  // The canyon's walls, to the left and to the right, with their bays, points and side canyons.
  { line: [[-90, -90], [-9, -90], [-8.2, -58], [-7.8, -44], [-11.5, -37], [-15, -33], [-11, -28], [-8, -21], [-8.6, -15], [-11.8, -11], [-9.2, -7], [-7.6, -2.5], [-7.7, 3], [-8.6, 6], [-12.5, 8.2], [-19, 9], [-19.5, 11], [-13, 12], [-9.6, 13.6], [-9, 17.5], [-11.5, 23], [-15.5, 26], [-17, 31.5], [-26, 34], [-40, 31], [-90, 38]], round: 0.35, top: 1.52, foot: 0.62 },
  { line: [[90, -90], [90, 28], [48, 25], [34, 19.5], [22, 21], [15, 17.5], [11.8, 13], [11.2, 8.5], [13.5, 5.8], [20, 4.4], [20.4, 2.2], [14, 1], [10.4, -1.5], [9.2, -6.5], [10.4, -12], [14.5, -17], [12, -24], [9.4, -32], [11, -46], [9.8, -60], [11, -90]], round: 0.35, top: 1.66, foot: 0.7 },
  // The butte with its thumb, ahead to the right; and those behind it.
  turned(4.2, 17.6, 1.15, 0.62, 0.25, 0.22, 1.95, 0.98),
  turned(5.55, 17.75, 0.3, 0.3, 0.4, 0.14, 1.5, 0.98),
  spire(5.98, 18, 0.13, 1.86, 0.97),
  turned(-4.8, 28.5, 1.25, 0.95, -0.4, 0.28, 2.1, 1.08),
  turned(10.2, 33, 1.7, 1.25, 0.6, 0.3, 2.2, 1.1),
  turned(1.4, 51, 1.0, 0.7, 0.1, 0.2, 2.3, 1.2),
  turned(-23, 45, 1.5, 0.9, 0.5, 0.25, 2.15, 1.15),
  // Three spires on one ridge.
  spire(-10.6, 41, 0.16, 2.1, 1.25),
  spire(-9.7, 41.3, 0.11, 1.95, 1.22),
  turned(-8.5, 41.7, 0.42, 0.28, 0.3, 0.14, 2.3, 1.28),
  // A pillar left standing before the left wall, and a fin before the right one.
  spire(-6.4, 12.4, 0.2, 1.22, 0.5),
  turned(-7.35, 12.5, 0.45, 0.22, 0.15, 0.12, 1.4, 0.55),
  turned(8.4, 11.8, 0.6, 0.17, 1.2, 0.1, 1.45, 0.58),
  // The long mesas across the far plain.
  { line: [[-46, 47], [-33, 45], [-29, 48], [-19, 51.5], [-15, 55], [-22, 60], [-46, 61]], round: 0.5, top: 2.5, foot: 1.3 },
  { line: [[15, 50], [19, 45.5], [30, 44], [38, 40], [52, 41], [70, 48], [60, 66], [22, 62]], round: 0.5, top: 2.4, foot: 1.2 },
];
const TOPS = BLOCKS.map((one) => one.top);
if (Math.max(...TOPS) > TOP_MOST) throw new Error('TOP_MOST is too low');
for (const one of BLOCKS) {
  const [us, vs] = [one.line.map(([u]) => u), one.line.map(([, v]) => v)];
  one.box = [Math.min(...us) - one.round, Math.min(...vs) - one.round, Math.max(...us) + one.round, Math.max(...vs) + one.round];
}

// How far (u, v) lies inside a block's outline, below 0 outside it.
function within({ line, round }: Block, u: number, v: number): number {
  let least = Infinity;
  let inside = false;
  for (let k = 0, j = line.length - 1; k < line.length; j = k++) {
    const [a, b] = [line[j], line[k]];
    const [x, y] = [b[0] - a[0], b[1] - a[1]];
    const [p, q] = [u - a[0], v - a[1]];
    const t = Math.min(Math.max((p * x + q * y) / (x * x + y * y), 0), 1);
    const far = (p - x * t) ** 2 + (q - y * t) ** 2;
    if (far < least) least = far;
    if (b[1] > v !== a[1] > v && u < ((a[0] - b[0]) * (v - b[1])) / (a[1] - b[1]) + b[0]) inside = !inside;
  }
  return (inside ? 1 : -1) * Math.sqrt(least) + round;
}

// Side canyons cut back into the high ground: their way from the mouth to the head, and
// half their width at the mouth; they narrow to a cleft.
const CUTS: { way: [number, number][]; wide: number }[] = [
  { way: [[-10, 11], [-15, 10.2], [-20, 11.5], [-24, 9], [-30, 10]], wide: 1.5 },
  { way: [[-19, 11], [-21.5, 15], [-20.5, 19]], wide: 0.7 },
  { way: [[-10, -11.5], [-15, -9.5], [-19, -12.5], [-25, -11]], wide: 1.3 },
  { way: [[-14, -9.8], [-16.5, -5.5], [-15.6, -1.5]], wide: 0.7 },
  { way: [[-12, -34], [-20, -35], [-26, -31], [-36, -33]], wide: 2 },
  { way: [[-13, 27], [-19, 25], [-24, 27.5], [-31, 24]], wide: 1.4 },
  { way: [[-30, 35], [-35, 29], [-43, 27]], wide: 1.8 },
  { way: [[12, 3.3], [18, 3.6], [23, 1], [29, 2.4], [35, 0]], wide: 1.6 },
  { way: [[20, 3], [22.5, 7.5], [27, 9.5]], wide: 0.8 },
  { way: [[12, -17.5], [18, -18.5], [22, -15.5], [28, -17]], wide: 1.4 },
  { way: [[11, -27], [17, -29.5], [21, -27.5]], wide: 0.9 },
  { way: [[17, 20], [19, 14.5], [24, 12.5]], wide: 1.1 },
  { way: [[34, 22], [37, 15], [44, 11], [50, 12]], wide: 1.9 },
  { way: [[11, -44], [20, -46], [27, -42], [36, -44]], wide: 2 },
  { way: [[-7, -48], [-14, -50], [-19, -46]], wide: 1.2 },
];
function cutBy(u: number, v: number, cuts: typeof CUTS): number {
  let least = Infinity;
  for (const { way, wide } of cuts) {
    let along = 0;
    for (let k = 0; k + 1 < way.length; k++) {
      const [a, b] = [way[k], way[k + 1]];
      const [x, y] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.min(Math.max(((u - a[0]) * x + (v - a[1]) * y) / (x * x + y * y), 0), 1);
      along = (k + t) / (way.length - 1);
      least = Math.min(least, Math.hypot(u - a[0] - x * t, v - a[1] - y * t) - wide * (1.08 - along));
    }
  }
  return least;
}

// The river's middle, from behind the eye to far ahead: [u, v].
const RIVER: [number, number][] = [
  [1, -110], [0, -80], [-2.5, -58], [2.5, -50], [4, -42], [-1, -36], [-4, -28], [1.5, -22], [5.2, -16.5], [2.5, -11.5], [-3, -9.5], [-4.7, -5.5], [-1.2, -2.6], [2.8, -0.2], [4.6, 3.2],
  [2, 6], [-2.2, 7.6], [-3.4, 11], [-0.6, 14], [0.4, 18.5], [-1.6, 22.5], [0.8, 27], [4.2, 31], [3.2, 37], [-2, 41], [-4, 47], [-1.5, 54], [3, 62], [2, 84], [2, 110],
];
// As a smooth line, in short stretches.
const river: [number, number][] = [];
for (let k = 1; k + 2 < RIVER.length; k++) {
  const [a, b, c, d] = [RIVER[k - 1], RIVER[k], RIVER[k + 1], RIVER[k + 2]];
  for (let n = 0; n < 12; n++) {
    const t = n / 12;
    const at = (i: 0 | 1) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t);
    river.push([at(0), at(1)]);
  }
}
export const RIVER_WIDE = 0.13; // from its middle to the bank, about
const riverNear = (u: number, v: number, some?: number[]): number => {
  let least = Infinity;
  const look = (k: number) => {
    const [a, b] = [river[k], river[k + 1]];
    const [x, y] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.min(Math.max(((u - a[0]) * x + (v - a[1]) * y) / (x * x + y * y), 0), 1);
    const far = (u - a[0] - x * t) ** 2 + (v - a[1] - y * t) ** 2;
    if (far < least) least = far;
  };
  if (some) some.forEach(look);
  else for (let k = 0; k + 1 < river.length; k++) look(k);
  return Math.sqrt(least);
};

// How far off the river's bank is, below 0 in it.
const bankOff = (u: number, v: number, some?: number[]): number => riverNear(u, v, some) - RIVER_WIDE * (0.75 + 0.9 * noise(u * 0.8 + 3, v * 0.8 + 9));

export interface Ground {
  inside: number; // how far in from the wall's edge, below 0 outside it
  top: number; // how high the rock stands there, and how high the slope reaches at its foot
  foot: number;
  floor: number; // the plain's own height
  river: number; // how far off the river's bank is, below 0 in it
  whole: number; // the top, had no pillar there broken off
  line: number; // and how far in from the edge, had none moved
}

// The joints: upright cracks that part the walls into pillars and slabs. Each belongs to the
// nearest of the points strewn about, one to a square, and stands or has fallen as a whole.
const JOINTED = 0.27; // about how far across a pillar is
const JOINTS_REACH = 0.42; // from the wall's edge
const [JC, JS] = [Math.cos(0.47), Math.sin(0.47)];
interface Pillar {
  own: number;
  off: number;
  // (its middle)
  u: number;
  v: number;
}
function pillar(u: number, v: number): Pillar {
  // (Bent a little, and turned from the outline's own ways; longer than wide.)
  const [bu, bv] = [u + 0.1 * noise(u * 1.7 + 40, v * 1.7), v + 0.1 * noise(u * 1.7, v * 1.7 + 40)];
  const [p, q] = [((JC * bu + JS * bv) / JOINTED) * 0.8, ((JC * bv - JS * bu) / JOINTED) * 1.15];
  const [ci, cj] = [Math.floor(p), Math.floor(q)];
  let [least, second, own, mp, mq] = [Infinity, Infinity, 0, 0, 0];
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      const [a, b] = [i + 0.12 + 0.76 * ihash(i, j, 701), j + 0.12 + 0.76 * ihash(i, j, 703)];
      const far = Math.hypot(a - p, b - q);
      if (far < least) [second, least, own, mp, mq] = [least, far, ihash(i, j, 705), a, b];
      else if (far < second) second = far;
    }
  }
  const [mu, mv] = [(mp / 0.8) * JOINTED, (mq / 1.15) * JOINTED];
  return { own, off: second - least, u: JC * mu - JS * mv + u - bu, v: JS * mu + JC * mv + v - bv };
}

// The plain: gentle swells, and lower toward the river, which has cut itself a shallow bed.
export function plainAt(u: number, v: number, off: number): number {
  const swell = 0.55 * noise(u * 0.21 + 60, v * 0.21 + 60) + 0.3 * noise(u * 0.52 + 20, v * 0.52 + 71) + 0.15 * noise(u * 1.3 + 90, v * 1.3 + 13);
  const far = Math.max(off, 0);
  const terrace = 0.045 * smoothstep(0.02, 0.09, far) + 0.035 * smoothstep(0.35, 0.75, far + 0.35 * (noise(u * 1.1 + 7, v * 1.1 + 33) - 0.5));
  return terrace + 0.42 * swell * (1 - Math.exp(-far / 3.2)) + 0.028 * (noise(u * 3.1 + 5, v * 3.1 + 50) - 0.5) * smoothstep(0.1, 0.8, far) - 0.03 * smoothstep(0.015, -0.05, off);
}

function insides(u: number, v: number, blocks: Block[], cuts: typeof CUTS): number[] {
  // The outlines swing a little on their way: bays and points of 50 to 200 m.
  const wu = u + 2.6 * (noise(u * 0.13 + 500, v * 0.13 + 320) - 0.5) + 1.1 * (noise(u * 0.37 + 300, v * 0.37 + 120) - 0.5) + 0.3 * (noise(u * 1.15 + 30, v * 1.15 + 12) - 0.5);
  const wv = v + 2.6 * (noise(u * 0.13 + 390, v * 0.13 + 460) - 0.5) + 1.1 * (noise(u * 0.37 + 90, v * 0.37 + 260) - 0.5) + 0.3 * (noise(u * 1.15 + 70, v * 1.15 + 52) - 0.5);
  const cut = cutBy(wu, wv, cuts);
  return blocks.map((one) => {
    // (A small one keeps its place and shape.)
    const own = one.round < 0.3 ? 0.12 : 1;
    let d = within(one, u + (wu - u) * own, v + (wv - v) * own);
    if (one.round === 0.35 && d > -2) d = Math.min(d, cut);
    return d;
  });
}

export function ground(u: number, v: number, blocks = BLOCKS, stretches?: number[], cuts = CUTS): Ground {
  const each = insides(u, v, blocks, cuts);
  let inside = Math.max(...each);
  let [weights, top, foot] = [0, 0, 0];
  for (let k = 0; k < blocks.length; k++) {
    const w = Math.exp(Math.max(5 * (Math.max(each[k], -12) - Math.max(inside, -12)), -40));
    weights += w;
    top += w * blocks[k].top;
    foot += w * blocks[k].foot;
  }
  [top, foot] = weights > 0 ? [top / weights, foot / weights] : [1.5, 0.6];
  if (weights === 0) inside = -12;
  // The tops are not level: broad swells, lower towards their edges in places.
  top += 0.09 * (noise(u * 0.33 + 11, v * 0.33 + 77) - 0.5) + 0.05 * (noise(u * 1.4 + 17, v * 1.4 + 7) - 0.5);
  foot += 0.22 * (noise(u * 0.6 + 45, v * 0.6 + 81) - 0.5) + 0.1 * (noise(u * 1.9 + 145, v * 1.9 + 8) - 0.5);
  const [whole, line] = [top, inside];
  if (Math.abs(inside) < JOINTS_REACH + 0.3) {
    const { own, off, ...middle } = pillar(u, v);
    const near = 1 - smoothstep(JOINTS_REACH * 0.35, JOINTS_REACH, Math.abs(inside));
    // Some stretches are cut deep, some are one smooth sheet.
    const cut = 0.35 + 0.9 * smoothstep(0.3, 0.7, noise(u * 0.8 + 210, v * 0.8 + 35));
    const crack = 0.07 * (1 - smoothstep(0.02, 0.2, off));
    // (One that stands back from the edge must not sink into a pit.)
    const middles = Math.max(...insides(middle.u, middle.v, blocks, cuts));
    const back = 1 - smoothstep(0.08, 0.16, middles);
    const moved = near * cut * ((own - 0.5) * 0.26 - crack);
    inside += moved < 0 ? moved * back : moved;
    // Of those that stand at the edge some have broken off lower down, each as a whole.
    const broken = ihash(Math.floor(own * 1e6), 3, 707);
    if (broken < 0.42) {
      const edge = 1 - smoothstep(0.05, 0.1, middles);
      top -= (top - foot) * (0.1 + 1.6 * broken) * edge * 0.85;
    }
  }
  const off = bankOff(u, v, stretches);
  const plain = plainAt(u, v, off);
  return { inside, top: Math.max(top, foot + 0.05), foot: Math.max(foot, plain + 0.08), floor: plain, river: off, whole, line };
}

const [C, S] = [Math.cos(YAW), Math.sin(YAW)];
export const groundOf = (x: number, z: number): Ground => ground(C * x - S * z, -S * x - C * z);

// The slope of fallen rock: from the wall's foot down to the plain, steep above and easing off,
// `out` from the wall. As slope_down() in canyon.wgsl.
export const SLOPE_LONG = 2.05; // for each unit it is high
export function slopeDown(out: number, foot: number, floor: number): number {
  const high = foot - floor;
  const x = Math.min(Math.max(out / (high * SLOPE_LONG), 0), 1);
  return floor + high * (1 - x) ** 1.45;
}
// How high the ground lies at (x, z) over the river, the walls taken to reach `out` past their edge.
export function canyonHeight(x: number, z: number, out = 0): number {
  const { inside, top, foot, floor } = groundOf(x, z);
  const d = inside + out;
  if (d >= 0) return top;
  const low = slopeDown(-d - LEAN, foot, floor);
  return d > -LEAN ? foot + (top - foot) * (1 + d / LEAN) : low;
}

/** How many of the map's squares each is from the nearest that `is` so (near enough: straight and slantwise steps); `carried` takes each its nearest's value. */
function awayFrom(map: Float32Array, is: (d: number) => boolean, carried?: Float32Array): Float32Array {
  const [n, last] = [CANYON_SIDE, map.length - 1];
  const out = new Float32Array(map.length);
  for (let k = 0; k <= last; k++) out[k] = is(map[k]) ? 0 : 999;
  const nearer = (k: number, a: number, b: number, c: number, d: number) => {
    const [across, slantwise] = [out[a] < out[b] ? a : b, out[c] < out[d] ? c : d];
    const [one, two] = [out[across] + 1, out[slantwise] + 1.4];
    const by = one < two ? across : slantwise;
    if (Math.min(one, two) >= out[k]) return;
    out[k] = Math.min(one, two);
    if (carried) carried[k] = carried[by];
  };
  for (let k = n + 1; k <= last - n; k++) {
    if (out[k] > 0) nearer(k, k - 1, k - n, k - n - 1, k - n + 1);
  }
  for (let k = last - n - 1; k >= n; k--) {
    if (out[k] > 0) nearer(k, k + 1, k + n, k + n + 1, k + n - 1);
  }
  return out;
}

export const TILE = 32; // squares worked out together
const ROW_PARTS = 7;

/** The rows of the map from `first` up to `end` as `ground` has them: seven numbers to a square. (They depend on no others, so several workers may share them out; both whole TILEs.) */
export function canyonRows(first: number, end: number): Float32Array<ArrayBuffer> {
  const rows = new Float32Array(CANYON_SIDE * (end - first) * ROW_PARTS);
  const step = (2 * CANYON_HALF) / CANYON_SIDE;
  const at = (i: number) => (i + 0.5) * step - CANYON_HALF;
  const all = river.slice(1).map((_, k) => k);
  for (let bj = first; bj < end; bj += TILE) {
    for (let bi = 0; bi < CANYON_SIDE; bi += TILE) {
      const [mx, mz] = [at(bi + TILE / 2), at(bj + TILE / 2)];
      const [mu, mv] = [C * mx - S * mz, -S * mx - C * mz];
      const across = TILE * step * 0.75 + 0.6;
      const far = BLOCKS.map((one) => -within(one, mu, mv));
      const nearest = Math.min(...far);
      const blocks = BLOCKS.filter((_, k) => far[k] < nearest + 2 * across + 5);
      const fars = all.map((k) => Math.hypot(river[k][0] - mu, river[k][1] - mv));
      const least = Math.min(...fars);
      const some = all.filter((k) => fars[k] < least + 2 * across + 1);
      const cuts = CUTS.filter((one) => cutBy(mu, mv, [one]) < 14);
      for (let j = bj; j < bj + TILE; j++) {
        for (let i = bi; i < bi + TILE; i++) {
          const [x, z] = [at(i), at(j)];
          const g = ground(C * x - S * z, -S * x - C * z, blocks, some, cuts);
          const n = ((j - first) * CANYON_SIDE + i) * ROW_PARTS;
          rows[n] = Math.min(Math.max(g.inside, -8), 8);
          rows[n + 1] = g.top - MIDDLE_TOP;
          rows[n + 2] = g.foot - 0.7;
          rows[n + 3] = g.floor;
          rows[n + 4] = g.river;
          rows[n + 5] = g.whole;
          rows[n + 6] = g.line;
        }
      }
    }
  }
  return rows;
}

// The map, four numbers to a point (inside, top, foot, floor), row by row along x; and one coarser,
// of 512 points a side: the river's bank, how much of the sky is seen, and how high the rock would stand, and
// how far inside its edge that is, had no pillar broken off or moved.
export const CLEAR_MOST = 3; // as far as `clear` tells
export const COARSE_SIDE = 512;
export const MIDDLE_TOP = 1.75; // what the map's heights are given from, for the numbers are finest near 0
export function canyonMap(parts = [canyonRows(0, CANYON_SIDE)]): { map: Float32Array; coarse: Float32Array; clear: Uint8Array<ArrayBuffer> } {
  const step = (2 * CANYON_HALF) / CANYON_SIDE;
  const map = new Float32Array(CANYON_SIDE * CANYON_SIDE * 4);
  const [banks, wholes, lines] = [0, 1, 2].map(() => new Float32Array(CANYON_SIDE * CANYON_SIDE));
  let k = 0;
  for (const part of parts) {
    for (let n = 0; n < part.length; n += ROW_PARTS, k++) {
      for (let c = 0; c < 4; c++) map[k * 4 + c] = part[n + c];
      banks[k] = part[n + 4];
      wholes[k] = part[n + 5];
      lines[k] = part[n + 6];
    }
  }
  // The wall's beds stand out or back by up to a tenth. Where the distance to the edge hardly changes (a
  // thin fin, a cleft closing) they would show as blades with air between: so it falls steadily away from
  // rock too deep for them to cut through, and rises steadily from air too far off for them to reach.
  const [DEEP, OPEN, FALL] = [0.1, -0.17, 0.7];
  const inner = new Float32Array(CANYON_SIDE * CANYON_SIDE);
  for (let k = 0; k < inner.length; k++) inner[k] = map[k * 4];
  // (And beside a stump none stands higher than it, or a skin of beds would, as high as what broke off.)
  const tops = new Float32Array(CANYON_SIDE * CANYON_SIDE);
  for (let k = 0; k < tops.length; k++) tops[k] = map[k * 4 + 1];
  const rock = awayFrom(inner, (d) => d >= DEEP, tops);
  for (let k = 0; k < tops.length; k++) if (rock[k] < 12) map[k * 4 + 1] = tops[k];
  const air = awayFrom(inner, (d) => d <= OPEN);
  for (let k = 0; k < inner.length; k++) {
    if (inner[k] >= DEEP || inner[k] <= OPEN) continue;
    const most = DEEP + FALL * (1 - rock[k]) * step;
    const least = OPEN + FALL * (air[k] - 1) * step;
    map[k * 4] = Math.min(Math.max(inner[k], least), Math.max(most, OPEN));
  }
  // How far off any rock is, at least: so far a line of sight may go in one step.
  for (let k = 0; k < inner.length; k++) inner[k] = map[k * 4];
  const wall = awayFrom(inner, (d) => d > OPEN);
  const clear = new Uint8Array(CANYON_SIDE * CANYON_SIDE);
  for (let k = 0; k < clear.length; k++) clear[k] = Math.min((Math.max(wall[k] - 1.5, 0) * 0.92 * step * 255) / CLEAR_MOST, 255);
  // How much of the sky each place sees: by the height of the land round it, twelve ways out.
  const coarse = new Float32Array(COARSE_SIDE * COARSE_SIDE * 4);
  const by = CANYON_SIDE / COARSE_SIDE;
  const high = new Float32Array(COARSE_SIDE * COARSE_SIDE);
  const low = new Float32Array(COARSE_SIDE * COARSE_SIDE);
  for (let j = 0; j < COARSE_SIDE; j++) {
    for (let i = 0; i < COARSE_SIDE; i++) {
      const k = (Math.floor((j + 0.5) * by) * CANYON_SIDE + Math.floor((i + 0.5) * by)) * 4;
      const [d, top, foot, floor] = [map[k], map[k + 1] + MIDDLE_TOP, map[k + 2] + 0.7, map[k + 3]];
      low[j * COARSE_SIDE + i] = slopeDown(Math.max(-d - LEAN, 0), foot, floor);
      high[j * COARSE_SIDE + i] = d > 0 ? top : low[j * COARSE_SIDE + i];
    }
  }
  const wide = (2 * CANYON_HALF) / COARSE_SIDE;
  for (let j = 0; j < COARSE_SIDE; j++) {
    for (let i = 0; i < COARSE_SIDE; i++) {
      const k = j * COARSE_SIDE + i;
      const here = map[(Math.floor((j + 0.5) * by) * CANYON_SIDE + Math.floor((i + 0.5) * by)) * 4] > 0.1 ? high[k] : low[k];
      let seen = 0;
      for (let way = 0; way < 12; way++) {
        const [dx, dz] = [Math.cos((way * Math.PI) / 6), Math.sin((way * Math.PI) / 6)];
        let most = 0;
        for (let far = 1.2; far < 26; far *= 1.45) {
          const [a, b] = [Math.round(i + dx * far), Math.round(j + dz * far)];
          if (a < 0 || b < 0 || a >= COARSE_SIDE || b >= COARSE_SIDE) break;
          most = Math.max(most, (high[b * COARSE_SIDE + a] - here) / (far * wide));
        }
        seen += 1 / (1 + most * most);
      }
      const mid = Math.floor((j + 0.5) * by) * CANYON_SIDE + Math.floor((i + 0.5) * by);
      coarse.set([Math.min(banks[mid], 20), seen / 12, wholes[mid], Math.min(Math.max(lines[mid], -8), 8)], k * 4);
    }
  }
  return { map, coarse, clear };
}

// The trees, one to a square at most, as the coast's (see coastPlants): junipers strewn over the benches,
// the washes and the high ground, and cottonwoods and younger trees all along the river, over the willows
// that canyon.wgsl grows there (bank_grows). Of each square: where in it the tree stands (0 to 1), how tall it
// is, and its kind and chance; or, with -1 for the kind, how many squares off the nearest one is.
export const PLANT_GRID = 0.2;
export const PLANTS_SIDE = 600;
const [JUNIPER, OLD_JUNIPER, COTTONWOOD, BOX_ELDER] = [5, 6, 2, 3]; // their places in the atlas (see CANYON_KINDS)
export function canyonPlants(map: Float32Array): Float32Array {
  const plants = new Float32Array(PLANTS_SIDE * PLANTS_SIDE * 4);
  for (let j = 0; j < PLANTS_SIDE; j++) {
    for (let i = 0; i < PLANTS_SIDE; i++) {
      const k = j * PLANTS_SIDE + i;
      const [a, b, chance, size] = [0.1 + 0.8 * ihash(i, j, 811), 0.1 + 0.8 * ihash(i, j, 813), ihash(i, j, 815), ihash(i, j, 817)];
      // (Clear of the square's edges by as much as its crown reaches.)
      const placed = (tall: number, a: number, b: number): [number, number] => {
        const room = Math.min((0.62 * tall) / PLANT_GRID, 0.46);
        return [Math.min(Math.max(a, room), 1 - room), Math.min(Math.max(b, room), 1 - room)];
      };
      const world = (p: number, q: number): [number, number] => [(i + p) * PLANT_GRID - CANYON_HALF, (j + q) * PLANT_GRID - CANYON_HALF];
      const mapped = (x: number, z: number) => (Math.min(Math.floor(((z + CANYON_HALF) / (2 * CANYON_HALF)) * CANYON_SIDE), CANYON_SIDE - 1) * CANYON_SIDE + Math.min(Math.floor(((x + CANYON_HALF) / (2 * CANYON_HALF)) * CANYON_SIDE), CANYON_SIDE - 1)) * 4;
      const [x, z] = world(a, b);
      const at = mapped(x, z);
      const [inside, floor] = [map[at], map[at + 3]];
      const lush = noise(x * 0.45 + 31, z * 0.45 + 62);
      let kind = -1;
      let tall = 0;
      let bank = 1;
      let stands: [number, number] | undefined;
      if (inside < 0 && floor < 0.2) {
        // By the river: old cottonwoods in groves, and younger trees between them, wherever in the square there is
        // bank to stand on. (Asked where they will stand, or some would be in the water.)
        const old = chance < 0.2 + 1.3 * Math.max(lush - 0.32, 0);
        const high = old ? 0.085 + 0.08 * size : 0.045 + 0.035 * size;
        for (let n = 0; n < 6 && kind < 0 && chance < 0.93; n++) {
          const [p, q] = n ? placed(high, ihash(i, j, 823 + 2 * n), ihash(i, j, 824 + 2 * n)) : placed(high, a, b);
          const [fx, fz] = world(p, q);
          const there = mapped(fx, fz);
          const off = bankOff(C * fx - S * fz, -S * fx - C * fz);
          if (!n) bank = off;
          if (map[there] < -0.13 && map[there + 3] > 0.012 && off > 0.045 && off < (old ? 0.36 : 0.26)) [kind, tall, stands] = [old ? COTTONWOOD : BOX_ELDER, high, [p, q]];
        }
      }
      if (kind < 0 && Math.abs(inside) > 0.13 && floor > 0.03) {
        // (Thicker toward the walls' feet and in the side canyons, where more water gathers.)
        const wet = inside > 0 ? 0.24 : 0.1 + 0.3 * Math.exp(inside / 0.9);
        if (bank > 0.3 && chance < wet * (0.25 + 1.6 * lush)) [kind, tall] = [ihash(i, j, 819) < 0.24 ? OLD_JUNIPER : JUNIPER, 0.026 + 0.034 * size];
      }
      const [p, q] = stands ?? placed(tall, a, b);
      plants.set(kind < 0 ? [0, 0, 0, -1] : [p, q, tall, kind + 0.96 * ihash(i, j, 821)], k * 4);
    }
  }
  // How far the nearest tree is, in squares, by sweeps both ways.
  const off = (i: number, j: number) => (i < 0 || j < 0 || i >= PLANTS_SIDE || j >= PLANTS_SIDE ? 1e3 : plants[(j * PLANTS_SIDE + i) * 4 + 3] >= 0 ? 0 : plants[(j * PLANTS_SIDE + i) * 4] || 1e3);
  for (const way of [1, -1]) {
    for (let n = 0; n < PLANTS_SIDE * PLANTS_SIDE; n++) {
      const k = way > 0 ? n : PLANTS_SIDE * PLANTS_SIDE - 1 - n;
      if (plants[k * 4 + 3] >= 0) continue;
      const [i, j] = [k % PLANTS_SIDE, Math.floor(k / PLANTS_SIDE)];
      const least = Math.min(off(i - way, j), off(i - 1, j - way), off(i, j - way), off(i + 1, j - way)) + 1;
      plants[k * 4] = Math.min(plants[k * 4] || 1e3, least);
    }
  }
  return plants;
}
