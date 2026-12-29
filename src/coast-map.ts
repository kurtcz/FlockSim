// The chalk coast's lie of the land: where its cliffs run and how high the
// downs stand behind them. Laid out as the landing page first looks: u to the
// right, v ahead, toward the sunset, the eye in the middle. Lengths are in eye
// heights (95 m). The drawing (coast.wgsl) reads it as a picture, and the
// cameras that must keep above the ground ask it directly.

export const COAST_HALF = 60; // eye heights the map reaches either way of the middle
export const COAST_SIDE = 1024; // points along its side
export const YAW = 0.6; // the landing page's first (see START in camera.ts)

// The cliffs' edge from behind the eye to far ahead, the land on its left: it
// swings out and in like a wave, round at the headlands as in the bays, as
// chalk coasts do from the air: long and shallow, for short deep swings look like
// the teeth of a saw. Here are the swings' ends, [v, u], by turns a headland and a
// bay, no two swings alike.
// The flock's world is about 4.5 wide either way: they stand clear of it.
const SWINGS: [number, number][] = [
  [-90, -24], [-66, -15], [-54, -18], [-41, -11.5], [-31, -15.5], [-21.5, -10], [-12, -12.5], [6, -6.4],
  [14.5, -9.2], [24, -4.4], [34, -7.6], [44, -2.6], [53, -5.6], [66, -1.8], [90, -5],
];
// The downs: each rise's middle, how wide it is and how much higher it stands there.
const DOWNS: [number, number, number, number][] = [
  [-6.5, 7.4, 3.2, 0.42], [-5.5, 23, 4.8, 0.85], [-4, 44, 6, 0.6], [-3, 65, 8, 0.5], [-9.5, -1, 4, 0.3],
  [-11, -19, 5, 0.4], [-22, 20, 9, 0.55], [-20, 4, 7, 0.45], [-26, 40, 12, 0.7], [-13, -40, 8, 0.4],
];
const DOWNS_LOW = 0.78; // and where there is no rise
// Dry valleys: from their mouth inland, how wide, and the ground's height at the mouth and the head.
const VALLEYS: { way: [number, number][]; wide: number; low: number; high: number }[] = [
  { way: [[-6.5, 14.4], [-10.5, 13.9], [-14, 11.6], [-19, 12.6], [-26, 10]], wide: 2.5, low: 0.05, high: 0.75 },
  { way: [[-5.5, 34], [-9, 34.2], [-14, 35.5], [-20, 36]], wide: 2.3, low: 0.4, high: 0.9 },
  { way: [[-9, 3], [-11.5, 3.4], [-16, 0]], wide: 1.7, low: 0.55, high: 0.9 },
  { way: [[-3.5, 53], [-8, 53], [-16, 55]], wide: 3, low: 0.3, high: 0.8 },
  { way: [[-12, -11.5], [-15, -10], [-20, -12]], wide: 2.6, low: 0.25, high: 0.8 },
];
// The pebble beaches: their middle, how far along the coast they reach, and
// how far the shingle comes out from the cliffs' foot.
const BEACHES: [number, number, number, number][] = [
  [-9, 14.3, 4, 0.75], [-7.4, 34, 4.5, 0.4], [-5.4, 53, 4.5, 0.5], [-12.8, -11.5, 5, 0.6], [-7.3, 2.5, 1.6, 0.25],
];
const NO_BEACH = -0.05; // the sea at the cliff's foot

export interface Shore {
  inland: number; // from the cliffs' edge, below 0 on the sea's side
  top: number; // the height of the downs there
  beach: number; // how far out the shingle comes
}

// The edge at v: half a wave from each swing's end to the next, and small coves on it.
function edge(v: number): number {
  const k = Math.max(SWINGS.findIndex(([to]) => to >= v), 1);
  const [[v0, u0], [v1, u1]] = [SWINGS[k - 1], SWINGS[k]];
  const swing = 0.5 - 0.5 * Math.cos((Math.PI * (v - v0)) / (v1 - v0));
  return u0 + (u1 - u0) * swing + 0.11 * Math.sin(v * 1.35 + 1) + 0.05 * Math.sin(v * 2.9);
}
const line: [number, number][] = [];
for (let v = -90; v < 90; v += v < -16 || v > 60 ? 0.8 : 0.2) line.push([edge(v), v]);
line.push([edge(90), 90]);
const every = line.slice(1).map((_, k) => k);

// How far (u, v) is from the stretch from a to b, how far along it that is (0 to 1), and which side (above 0, its left).
function from(a: [number, number], b: [number, number], u: number, v: number): [number, number, number] {
  const [x, y] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(Math.max(((u - a[0]) * x + (v - a[1]) * y) / (x * x + y * y), 0), 1);
  return [Math.hypot(u - a[0] - x * t, v - a[1] - y * t), t, x * (v - a[1]) - y * (u - a[0])];
}

// `near`: the stretches of the edge to look at, if it is known which can be the nearest.
function shore(u: number, v: number, near?: number[]): Shore {
  let least = Infinity;
  let left = 0;
  const look = (k: number) => {
    const [far, t, side] = from(line[k], line[k + 1], u, v);
    // (At a corner both stretches are as near: the one the point lies most squarely beside tells its side.)
    if (far < least - 1e-7) {
      least = far;
      left = side;
    } else if (far < least + 1e-7 && t === 0 && Math.abs(side) > Math.abs(left)) left = side;
  };
  if (near) near.forEach(look);
  else {
    // The edge runs on along v: from the stretch beside the point, out both ways till none can be nearer.
    let [low, high] = [0, line.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (line[middle][1] <= v) low = middle;
      else high = middle;
    }
    for (let k = low; k >= 0 && v - line[k + 1][1] <= least + 1e-7; k--) look(k);
    for (let k = low + 1; k + 1 < line.length && line[k][1] - v <= least + 1e-7; k++) look(k);
  }
  let top = DOWNS_LOW;
  for (const [a, b, wide, high] of DOWNS) top += high * Math.exp(-((u - a) ** 2 + (v - b) ** 2) / (wide * wide));
  for (const { way, wide, low, high } of VALLEYS) {
    let far = Infinity;
    let along = 0;
    for (let k = 0; k + 1 < way.length; k++) {
      const [d, t] = from(way[k], way[k + 1], u, v);
      if (d < far) [far, along] = [d, (k + t) / (way.length - 1)];
    }
    const floor = Math.min(low + (high - low) * Math.sqrt(along), top);
    top = floor + (top - floor) * (1 - Math.exp(-((far / wide) ** 2)));
  }
  let beach = NO_BEACH;
  for (const [a, b, wide, out] of BEACHES) beach += (out - NO_BEACH) * Math.exp(-((((u - a) ** 2 + (v - b) ** 2) / (wide * wide)) ** 2));
  return { inland: left > 0 ? least : -least, top, beach };
}

const [C, S] = [Math.cos(YAW), Math.sin(YAW)];
// The same at (x, z), eye heights from below the landing page's eye.
export const shoreAt = (x: number, z: number): Shore => shore(C * x - S * z, -S * x - C * z);

export const WALL = 0.07; // how far in the cliffs lean from foot to top
const SHELVES = 0.12; // the slope of the shingle
const BERM = 0.05; // and the height it is heaped to

// How high the ground lies at (x, z) over the sea's level; below 0 under water. As coast.wgsl has it, but for the cliffs' ribs:
// `out`, how far past the edge the rock is taken to reach, to allow for them.
export function coastHeight(x: number, z: number, out = 0): number {
  const { inland, top, beach } = shoreAt(x, z);
  const shingle = Math.min((inland + beach) * SHELVES, BERM);
  return Math.max(shingle, shingle + (top - shingle) * Math.min(Math.max((inland + out) / WALL, 0), 1));
}

// The hedges between the fields on the downs, as downs_field() in coast.wgsl lays them out:
// each field is the land nearest to one of the points strewn about, one to a square.
const DOWNS_WIDE = 2.9; // about how far across a field is
const HEDGED = 0.8; // of the borders
const NO_HEDGE = 4; // as far as it is told how far off one is
const HEDGE_REACH = 0.15; // the hedges reach so far from their middles

// A number from 0 to 1 for a square, as ihash() in birds.wgsl.
export function ihash(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801) ^ Math.imul(salt, 2654435769);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// How far (x, z), `inland` from the cliffs' edge, is from the middle of the nearest hedge there may be.
const middles = new Map<number, [number, number]>();
function middle(i: number, j: number): [number, number] {
  const key = i * 4096 + j;
  let at = middles.get(key);
  if (!at) middles.set(key, (at = [i + 0.5 + (ihash(i, j, 201) - 0.5) * 0.7, j + 0.5 + (ihash(i, j, 203) - 0.5) * 0.7]));
  return at;
}
const turfStrip = (x: number, z: number) => 0.75 + 0.18 * Math.sin(x * 1.1 + 0.4) + 0.12 * Math.sin(z * 1.7);
export function hedgeOff(x: number, z: number, inland: number): number {
  // The strip of turf along the cliffs has none on it, and may have one along its inner side.
  const strip = turfStrip(x, z);
  if (inland < strip) return Math.min(strip - inland, NO_HEDGE);
  const [p, q] = [x / DOWNS_WIDE + 3.7, z / DOWNS_WIDE + 8.1];
  const [ci, cj] = [Math.floor(p), Math.floor(q)];
  let least = Infinity;
  let [ni, nj, nx, nz] = [ci, cj, 0, 0];
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      const [a, b] = middle(i, j);
      const far = (a - p) ** 2 + (b - q) ** 2;
      if (far < least) [least, ni, nj, nx, nz] = [far, i, j, a, b];
    }
  }
  let off = (inland - strip) / DOWNS_WIDE;
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      if ((i === ni && j === nj) || ihash(i + ni, j + nj, 23) >= HEDGED) continue;
      const [a, b] = middle(i, j);
      off = Math.min(off, ((a - p) ** 2 + (b - q) ** 2 - least) / (2 * Math.hypot(a - nx, b - nz)));
    }
  }
  return Math.min(off * DOWNS_WIDE, NO_HEDGE);
}

// The gorse, as gorse_thick() in coast.wgsl has it: round clumps, at most one to a square, on the
// turf along the cliffs and by the hedges on the slopes. How far (x, z) is from the
// nearest one's edge.
const GORSE_GRID = 0.6;
const clumps = new Map<number, [number, number, number]>(); // each square's: its middle and radius, 0 for none
function clump(i: number, j: number): [number, number, number] {
  const key = i * 4096 + j;
  let made = clumps.get(key);
  if (made) return made;
  const [a, b] = [(i + 0.3 + 0.4 * ihash(i, j, 301)) * GORSE_GRID, (j + 0.3 + 0.4 * ihash(i, j, 303)) * GORSE_GRID];
  let wide = 0;
  if (ihash(i, j, 307) < 0.8) {
    const { inland } = shoreAt(a, b);
    const slope = () => 2 * Math.hypot(shoreAt(a + 0.25, b).top - shoreAt(a - 0.25, b).top, shoreAt(a, b + 0.25).top - shoreAt(a, b - 0.25).top);
    const open = inland > 0.25 && inland < turfStrip(a, b) && ihash(Math.floor(i / 3), Math.floor(j / 3), 309) < 0.6;
    // (On the slopes, by the hedges, out of the plough's way: some of them, not all.)
    const thicket = inland > 1 && ihash(Math.floor(i / 5), Math.floor(j / 5), 313) < 0.6 && hedgeOff(a, b, inland) < 0.09;
    if (open || (thicket && slope() > 0.06)) wide = 0.07 + 0.12 * ihash(i, j, 311);
  }
  clumps.set(key, (made = [a, b, wide]));
  return made;
}
function gorseOff(x: number, z: number): number {
  const [ci, cj] = [Math.floor(x / GORSE_GRID), Math.floor(z / GORSE_GRID)];
  let off = NO_HEDGE;
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      const [a, b, wide] = clump(i, j);
      if (wide > 0) off = Math.min(off, Math.hypot(x - a, z - b) - wide);
    }
  }
  // (Further off there may be one just past the squares looked at.)
  return Math.max(Math.min(off, GORSE_GRID * 0.9), 0);
}

// The trees on the downs, of the kinds in trees.ts, one to a square at most: thorns bent by the wind
// along the cliffs, ash and sycamore (its cousin the maple) in the hedges further in, and
// copses of beech, ash and sycamore. Four numbers to a square: where in it one stands, how tall it is
// (below 0 in a copse) and its kind with its own chance in the fraction; where none stands,
// how many squares round about are empty too, 0, 0 and -1.
export const PLANT_GRID = 0.2;
export const PLANTS_SIDE = 600; // squares along the map's side
const [MAPLE, ASH, BEECH, THORN] = [2, 3, 9, 10];
const COPSES = 4.5; // one to a square so wide, at most
export const PLANTS_ROWS = PLANTS_SIDE + 200; // the gorse's clumps are below the trees
export function coastPlants(map: Float32Array): Float32Array {
  const plants = new Float32Array(PLANTS_SIDE * PLANTS_ROWS * 4);
  for (let j = 0; j < 200; j++) {
    for (let i = 0; i < 200; i++) {
      const [a, b, wide] = clump(i - 100, j - 100);
      plants.set([a / GORSE_GRID - i + 100, b / GORSE_GRID - j + 100, wide, 0], ((PLANTS_SIDE + j) * PLANTS_SIDE + i) * 4);
    }
  }
  const step = (2 * COAST_HALF) / COAST_SIDE;
  for (let j = 0; j < PLANTS_SIDE; j++) {
    for (let i = 0; i < PLANTS_SIDE; i++) {
      const own = (salt: number) => ihash(i, j, salt);
      let [x, z] = [0.34 + 0.32 * own(401), 0.34 + 0.32 * own(403)];
      const at = () => [(i + x) * PLANT_GRID - COAST_HALF, (j + z) * PLANT_GRID - COAST_HALF];
      let [a, b] = at();
      const k = (Math.floor((b + COAST_HALF) / step) * COAST_SIDE + Math.floor((a + COAST_HALF) / step)) * 4;
      const inland = map[k];
      const chance = own(405);
      let [tall, kind] = [0, -1];
      if (inland > 0.22 && inland < turfStrip(a, b) - 0.04) {
        // (In twos and threes: here some, there none.)
        const some = ihash(Math.floor(a / 1.3), Math.floor(b / 1.3), 407) < 0.4;
        if (own(409) < (some ? 0.16 : 0.01)) {
          [tall, kind] = [0.036 + 0.024 * chance, THORN];
          // (Its foot stands upwind in the square, that the leaning crown stays within it.)
          x = 0.5 + 0.12 * (own(401) - 0.5) + (0.38 * C * tall) / PLANT_GRID;
          z = 0.5 + 0.12 * (own(403) - 0.5) - (0.38 * S * tall) / PLANT_GRID;
        }
      } else if (inland > 1.5) {
        const [ci, cj] = [Math.floor(a / COPSES), Math.floor(b / COPSES)];
        const [ma, mb] = [(ci + 0.3 + 0.4 * ihash(ci, cj, 411)) * COPSES, (cj + 0.3 + 0.4 * ihash(ci, cj, 413)) * COPSES];
        const round = 0.45 + 0.5 * ihash(ci, cj, 415);
        const [dx, dz] = [a - ma, b - mb];
        const turn = 6.28 * ihash(ci, cj, 417);
        const [along, aside] = [dx * Math.cos(turn) + dz * Math.sin(turn), dz * Math.cos(turn) - dx * Math.sin(turn)];
        const far = Math.hypot(along * 0.65, aside * 1.3) / round + 0.25 * (own(419) - 0.5);
        const pick = own(421);
        if (ihash(ci, cj, 423) < 0.45 && far < 1) {
          // Lower toward its edge, and not in rows.
          x = (j & 1 ? 0.3 : 0.52) + 0.18 * own(401);
          tall = -(0.085 + 0.045 * chance) * (far > 0.75 ? 0.75 : 1);
          kind = pick < 0.45 ? BEECH : pick < 0.75 ? ASH : MAPLE;
        } else if (own(425) < 0.35) {
          for (let n = 0; n < 5; n++) {
            [x, z] = [0.34 + 0.32 * own(431 + n), 0.34 + 0.32 * own(441 + n)];
            [a, b] = at();
            if (hedgeOff(a, b, inland) > 0.035) continue;
            // (The taller the further from the sea.)
            tall = (0.085 + 0.045 * chance) * Math.min(0.75 + 0.08 * inland, 1);
            kind = pick < 0.5 ? ASH : pick < 0.9 ? MAPLE : BEECH;
            break;
          }
        }
      }
      plants.set(kind < 0 ? [0, 0, 0, -1] : [x, z, tall, kind + 0.96 * chance], (j * PLANTS_SIDE + i) * 4);
    }
  }
  // How far the nearest is, in squares, from the corner before and then from the one after.
  const near = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= PLANTS_SIDE || j >= PLANTS_SIDE) return 30;
    const k = (j * PLANTS_SIDE + i) * 4;
    return plants[k + 3] < 0 ? plants[k] : 0;
  };
  for (const back of [1, -1]) {
    for (let n = 0; n < PLANTS_SIDE * PLANTS_SIDE; n++) {
      const m = back > 0 ? n : PLANTS_SIDE * PLANTS_SIDE - 1 - n;
      const [i, j] = [m % PLANTS_SIDE, Math.floor(m / PLANTS_SIDE)];
      if (plants[m * 4 + 3] >= 0) continue;
      const least = 1 + Math.min(near(i - back, j), near(i - 1, j - back), near(i, j - back), near(i + 1, j - back));
      plants[m * 4] = back > 0 ? Math.min(least, 30) : Math.min(least, plants[m * 4]);
    }
  }
  return plants;
}

// The hedges' shrubs and the gorse, one to a square at most, each drawn from the pictures in
// trees.ts: where hedge_wide() and the rest in birds.wgsl, worked out the same here, have
// them grow. Four bytes to a square: where in it one stands (4 bits each way), how tall it is
// (SHRUB_UNIT; 0, none), its kind (2 bits: hawthorn, hazel, gorse, ragged) with its own chance (6 bits), and how far it reaches.
export const SHRUB_GRID = 0.06;
export const SHRUBS_SIDE = (2 * COAST_HALF) / SHRUB_GRID;
const SHRUB_UNIT = 0.0005;
const HEDGE_TOP = 0.088; // none is taller, as in coast.wgsl
const [HAWTHORN, HAZEL, GORSE, RAGGED] = [0, 1, 2, 3];
export function coastShrubs(map: Float32Array): Uint8Array<ArrayBuffer> {
  const shrubs = new Uint8Array(SHRUBS_SIDE * SHRUBS_SIDE * 4);
  const step = (2 * COAST_HALF) / COAST_SIDE;
  for (let j = 0; j < SHRUBS_SIDE; j++) {
    const row = Math.floor((j * SHRUB_GRID) / step) * COAST_SIDE;
    for (let i = 0; i < SHRUBS_SIDE; i++) {
      const k = (row + Math.floor((i * SHRUB_GRID) / step)) * 4;
      if (map[k + 3] > HEDGE_REACH + 0.16 || map[k] < 0.1) continue;
      const own = (salt: number) => ihash(i, j, salt);
      const [px, pz] = [Math.floor(2 + 12 * own(501)), Math.floor(2 + 12 * own(503))];
      const [u, v] = [(px + 0.5) / 16, (pz + 0.5) / 16];
      const [x, z] = [(i + u) * SHRUB_GRID - COAST_HALF, (j + v) * SHRUB_GRID - COAST_HALF];
      const { inland } = shoreAt(x, z);
      const which = own(505);
      let [tall, kind] = [0, HAWTHORN];
      const thick = inland > 0.3 ? hedgeThick(x, z, hedgeOff(x, z, inland)) : 0;
      const gorse = gorseThick(x, z);
      if (thick > 0.25 && thick >= gorse) {
        // Lower toward the sea, whose wind cuts them.
        tall = (0.3 + 0.7 * thick) * (0.034 + 0.022 * own(507)) * hedgeGrown(x, z) * (0.8 + 0.6 * smoothstep(0.6, 3, inland));
        kind = which > 0.6 ? HAZEL : which < 0.3 ? RAGGED : HAWTHORN;
      } else if (gorse > 0.3 && inland > 0.12) {
        // Gorse, 1 to 3 m high.
        tall = (0.4 + 0.6 * gorse) * (0.015 + 0.017 * own(507));
        kind = GORSE;
      }
      if (tall <= 0) continue;
      const room = 0.5 + Math.min(u, v, 1 - u, 1 - v);
      const reach = SHRUB_GRID * Math.min(kind === GORSE ? 0.62 + 0.3 * own(509) : 0.78 + 0.3 * own(509), room);
      const at = (j * SHRUBS_SIDE + i) * 4;
      shrubs[at] = px * 16 + pz;
      shrubs[at + 1] = Math.round(Math.min(tall, HEDGE_TOP) / SHRUB_UNIT);
      shrubs[at + 2] = kind * 64 + Math.floor(which * 64);
      shrubs[at + 3] = Math.floor(reach / SHRUB_UNIT);
    }
  }
  return shrubs;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// noise() of birds.wgsl, from the same table (see laid() there).
const NOISE_SIDE = 512;
const table = new Float32Array(NOISE_SIDE * NOISE_SIDE).fill(-1);
function laid(i: number, j: number): number {
  const at = (j & (NOISE_SIDE - 1)) * NOISE_SIDE + (i & (NOISE_SIDE - 1));
  if (table[at] >= 0) return table[at];
  const half = NOISE_SIDE / 2;
  const [x, y] = [((i + half) & (NOISE_SIDE - 1)) - half, ((j + half) & (NOISE_SIDE - 1)) - half];
  let value: number;
  if (x >= 64 && y >= 64 && x < 192 && y < 192) {
    const n = (Math.imul(x + 256 * y, 747796405) + 2891336453) >>> 0;
    const w = Math.imul((n >>> ((n >>> 28) + 4)) ^ n, 277803737) >>> 0;
    value = (((w >>> 22) ^ w) >>> 8) / 16777216;
  } else {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    value = s - Math.floor(s);
  }
  return (table[at] = value);
}
export function noise(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [f, g] = [x - i, y - j];
  const [u, v] = [f * f * (3 - 2 * f), g * g * (3 - 2 * g)];
  const across = (row: number) => laid(i, row) * (1 - u) + laid(i + 1, row) * u;
  return across(j) * (1 - v) + across(j + 1) * v;
}

// As downs_hedge() in coast.wgsl.
function hedgeThick(x: number, z: number, edge: number): number {
  const wide = Math.min(1.25 * (0.034 + 0.05 * noise(x * 5, z * 5) + 0.04 * smoothstep(0.35, 0.8, noise(x * 1.7 + 8.3, z * 1.7 + 2.9))), HEDGE_REACH);
  if (edge >= wide) return 0;
  return Math.sqrt(1 - smoothstep(wide * 0.35, wide, edge)) * smoothstep(0.2, 0.33, noise(x * 0.9 + 3, z * 0.9));
}
// As hedge_grown() in birds.wgsl.
function hedgeGrown(x: number, z: number): number {
  return Math.min(Math.max(0.72 + 0.5 * (noise(x * 0.55 + 1.6, z * 0.55 + 7.3) - 0.3) + 0.5 * (noise(x * 3.3 + 5.9, z * 3.3 + 0.4) - 0.4), 0.62), 1.12);
}
// As gorse_thick() in coast.wgsl.
function gorseThick(x: number, z: number): number {
  const [ci, cj] = [Math.floor(x / GORSE_GRID - 0.5), Math.floor(z / GORSE_GRID - 0.5)];
  let thick = 0;
  for (let k = 0; k < 4; k++) {
    const [a, b, wide] = clump(ci + (k & 1), cj + (k >> 1));
    if (wide > 0) thick = Math.max(thick, 1 - Math.hypot(x - a, z - b) / wide);
  }
  return thick <= 0 ? 0 : smoothstep(0.12, 0.4, thick + 0.9 * (noise(x * 9, z * 9) - 0.5) + 0.3 * (noise(x * 31, z * 31) - 0.5));
}

// The whole map, four numbers to a point (inland, top, beach and how far off a hedge or gorse is), row by row along x.
export function coastMap(): Float32Array {
  const map = new Float32Array(COAST_SIDE * COAST_SIDE * 4);
  const step = (2 * COAST_HALF) / COAST_SIDE;
  const at = (i: number) => (i + 0.5) * step - COAST_HALF;
  const BLOCK = 16; // points across that share the stretches near them
  for (let bj = 0; bj < COAST_SIDE; bj += BLOCK) {
    for (let bi = 0; bi < COAST_SIDE; bi += BLOCK) {
      const [mx, mz] = [at(bi + BLOCK / 2), at(bj + BLOCK / 2)];
      const [mu, mv] = [C * mx - S * mz, -S * mx - C * mz];
      const fars = every.map((k) => from(line[k], line[k + 1], mu, mv)[0]);
      const most = Math.min(...fars) + BLOCK * step * 1.5;
      const near = every.filter((k) => fars[k] < most);
      for (let j = bj; j < bj + BLOCK; j++) {
        for (let i = bi; i < bi + BLOCK; i++) {
          const [x, z] = [at(i), at(j)];
          const { inland, top, beach } = shore(C * x - S * z, -S * x - C * z, near);
          map.set([inland, top, beach, inland > 0 ? Math.min(hedgeOff(x, z, inland), gorseOff(x, z) + HEDGE_REACH) : NO_HEDGE], (j * COAST_SIDE + i) * 4);
        }
      }
    }
  }
  return map;
}
