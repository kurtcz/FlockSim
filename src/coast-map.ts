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

// The whole map, four numbers to a point (inland, top, beach and 0), row by row along x.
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
          map.set([inland, top, beach, 0], (j * COAST_SIDE + i) * 4);
        }
      }
    }
  }
  return map;
}
