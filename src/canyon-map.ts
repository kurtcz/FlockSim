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
// Fins side by side across `turn`, the middle ones longest and highest; and slender spires strewn about one place.
const fins = (u: number, v: number, turn: number, count: number, long: number, top: number, foot: number): Block[] =>
  Array.from({ length: count }, (_, k) => {
    const [aside, own, other] = [(k - (count - 1) / 2) * 0.68, ihash(k, count, 721), ihash(k, count, 723)];
    const size = 1 - 0.45 * (Math.abs(k - (count - 1) / 2) / (count / 2)) ** 2;
    const along = (own - 0.5) * 0.9;
    return turned(u - aside * Math.sin(turn) + along * Math.cos(turn), v + aside * Math.cos(turn) + along * Math.sin(turn), long * size * (0.75 + 0.5 * other), 0.17 + 0.07 * own, turn + 0.12 * (other - 0.5), 0.12, foot + (top - foot) * size * (0.8 + 0.25 * own), foot);
  });
const needles = (u: number, v: number, count: number, top: number, foot: number): Block[] =>
  Array.from({ length: count }, (_, k) => {
    const [turn, far, own] = [k * 2.4 + ihash(k, count, 725), 0.34 * Math.sqrt(k), ihash(k, count, 727)];
    return spire(u + far * Math.cos(turn), v + 0.7 * far * Math.sin(turn), 0.11 + 0.09 * own, foot + (top - foot) * (0.55 + 0.45 * own), foot);
  });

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
  // Rows of fins, where joints side by side have weathered open: walls of rock with lanes between them.
  ...fins(17.5, 29, 0.95, 7, 1.7, 1.35, 0.5),
  ...fins(4.6, -30.5, 0.35, 5, 1.1, 1.15, 0.45),
  ...fins(-30, 43.5, 0.5, 6, 1.6, 1.5, 0.6),
  // Needles, close together on one rise.
  ...needles(-9.5, 34.5, 9, 1.55, 0.75),
  ...needles(24, 36.5, 8, 1.8, 0.85),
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

// What stands on the high ground: the outlines of a second storey, set well back from the rims, which rises
// in steps (benches), as Canyonlands' do. Seen from the river it is hidden; from the air it is what parts one
// stretch of the tops from the next.
const STOREYS: Block[] = (
  [
    [[-24, -7.5], [-22.5, -2], [-25, 4], [-31, 6], [-38, 3.5], [-41, -3], [-34, -8.5]],
    [[-17, -17], [-15, -22], [-18.5, -28], [-27, -27.5], [-35, -23], [-33, -15.5], [-24, -17]],
    [[-35, 11.5], [-33, 18], [-37, 23], [-46, 22.5], [-58, 27], [-60, 10], [-46, 7]],
    [[-42, -12], [-50, -8], [-62, -12], [-60, -34], [-46, -28]],
    [[-20, -38], [-32, -37], [-44, -42], [-42, -58], [-28, -56], [-20, -51]],
    [[17.5, -4], [18.5, -10], [24, -12.5], [33, -11], [38, -5.5], [30, -2.5], [23, -3.5]],
    [[16, -33], [25, -32], [34, -35], [37, -40], [27, -39], [18, -42]],
    [[31, 5.5], [40, 3], [50, 5], [60, 1], [62, -14], [46, -10], [40, -2]],
    [[30, 13], [33, 17.5], [27, 17], [26.5, 14]],
    [[33, -17], [45, -18], [58, -24], [60, -44], [46, -40], [36, -27]],
  ] as [number, number][][]
).map((line) => ({ line, round: 0.6, top: 0, foot: 0 }));
for (const one of STOREYS) {
  const [us, vs] = [one.line.map(([u]) => u), one.line.map(([, v]) => v)];
  one.box = [Math.min(...us) - 3, Math.min(...vs) - 3, Math.max(...us) + 3, Math.max(...vs) + 3];
}
const RELIEF_TOP = 2.5; // what is laid on a top reaches no higher
const FALL_LEAST = 0.06; // see canyonMap

// How much higher than the plain table the tops stand at (u, v), `line` in from the edge of the rock: benches,
// and swells of bare rock where the bed is massive, long and low where joints run through it. Nowhere
// steeper than about TOP_STEEP in canyon.wgsl, or a line of sight would leap through it. As it is part of
// `whole`, a falcon meets it as ground.
function reliefOn(u: number, v: number, line: number): number {
  const back = smoothstep(0.25, 1.1, line);
  if (back <= 0) return 0;
  const wu = u + 3 * (noise(u * 0.16 + 700, v * 0.16 + 20) - 0.5) + 1.2 * (noise(u * 0.5 + 330, v * 0.5 + 620) - 0.5) + 0.35 * (noise(u * 1.7 + 30, v * 1.7 + 912) - 0.5);
  const wv = v + 3 * (noise(u * 0.16 + 90, v * 0.16 + 560) - 0.5) + 1.2 * (noise(u * 0.5 + 890, v * 0.5 + 60) - 0.5) + 0.35 * (noise(u * 1.7 + 470, v * 1.7 + 52) - 0.5);
  let storey = -9;
  for (const one of STOREYS) if (wu > one.box![0] && wu < one.box![2] && wv > one.box![1] && wv < one.box![3]) storey = Math.max(storey, within(one, wu, wv));
  storey += 1.6 * (noise(u * 0.42 + 510, v * 0.42 + 77) - 0.5) + 0.7 * (noise(u * 1.1 + 48, v * 1.1 + 303) - 0.5);
  storey = Math.min(storey, 1.6 * (line - 0.7)); // (never over the rim)
  // An edge is a ledge for a short way and then lies buried under its own waste, a slope; the second stands
  // only here and there, now close to the first and now far back. (As in photographs from the air: two edges
  // side by side all the way looked like a road's embankments. Narrower than 0.6 the map's points show as ribs.)
  const [buried, buried2] = [smoothstep(0.38, 0.6, noise(u * 0.36 + 144, v * 0.36 + 618)), smoothstep(0.38, 0.6, noise(u * 0.4 + 914, v * 0.4 + 218))];
  const wide = 0.7 + 6 * smoothstep(0.25, 0.75, noise(u * 0.2 + 44, v * 0.2 + 18));
  let up = 0.26 * smoothstep(0, 0.6 + 1.8 * buried, storey)
    + 0.24 * smoothstep(0.45, 0.62, noise(u * 0.15 + 404, v * 0.15 + 33)) * smoothstep(wide, wide + 0.6 + 1.6 * buried2, storey);
  // Bare rock worn into swells: rounded backs of every size and shape that run into one another, sand in the
  // hollows between them; in some stretches drawn out along the joints. (Not a round dome to each square, nor
  // ridges at an even distance: from the air those looked made by hand.)
  const swell = (n: number) => Math.sqrt((2 * n - 1) ** 2 + 0.012) - 0.11;
  const bald = smoothstep(0.48, 0.72, noise(u * 0.13 + 215, v * 0.13 + 540)) * (1 - 0.7 * smoothstep(0, 0.4, storey));
  if (bald > 0) {
    const [p, q] = [0.6 * u + 0.4 * wu, 0.6 * v + 0.4 * wv];
    const broad = swell(noise(p * 0.42 + 12, q * 0.42 + 87));
    up += bald * (0.34 * broad + (0.05 + 0.16 * broad) * swell(noise(p * 1.15 + 61, q * 1.15 + 9)));
  }
  const jointed = smoothstep(0.52, 0.72, noise(u * 0.12 + 815, v * 0.12 + 140)) * (1 - bald);
  if (jointed > 0) {
    const [across, along] = [0.86 * wu - 0.51 * wv, 0.51 * wu + 0.86 * wv];
    up += jointed * 0.2 * swell(noise(across * 0.75 + 33, along * 0.24 + 60)) * (0.4 + 1.2 * noise(across * 0.3 + 5, along * 0.3 + 71));
  }
  return up * back;
}

// The river's middle, from behind the eye to far ahead: [u, v]. Not drawn by hand, for such bends come out alike
// and evenly spaced: a river was left to eat into its outer banks year upon year, held in by this canyon's own
// rock, until its bends were as unlike one another as those of the Colorado and the Green measured from maps
// (docs/new-landscape.md): long reaches, then an elbow hard against a wall.
const RIVER: [number, number][] = [
  [1.2, -112], [1.1, -100], [1, -88], [0.97, -87.61], [0.8, -85.41], [0.59, -82.56], [0.46, -79.78], [0.46, -78.05], [0.33, -76.04], [-0.18, -73.3], [-0.55, -70.46], [-0.88, -67.62], [-1.45, -65.16], [-1.93, -63.21],
  [-1.93, -61.05], [-1.95, -58.67], [-1.77, -56.42], [-1.68, -54.27], [-2.16, -53.08], [-1.98, -52.24], [-1.18, -51.97], [0.74, -51.8], [3.01, -50.11], [3.97, -48.27], [4.02, -47.49], [3.5, -46.29], [2.41, -45], [1.98, -44.22],
  [2, -43.48], [2.76, -41.61], [2.29, -38.8], [1.55, -36.34], [0.53, -34.44], [-1.49, -34.11], [-3.61, -34.39], [-5.66, -33.51], [-5.89, -30.96], [-5.03, -29.72], [-3.83, -29.26], [-2.46, -28.9], [-1.46, -27.95], [-1.03, -25.16],
  [0.69, -22.92], [2.5, -20.7], [3.54, -18.42], [3.85, -16.21], [3.56, -13.94], [3.5, -11.47], [3.93, -9.37], [3.88, -8.54], [3.01, -7.38], [1.48, -7.02], [0.59, -7.24], [-0.06, -7.81], [-0.74, -8.91], [-2.65, -10.18],
  [-5.08, -9.9], [-5.7, -7.94], [-5.42, -5.67], [-4.55, -3.12], [-5.88, -0.71], [-5.29, 0.61], [-4.09, 0.84], [-1.84, -0.85], [0.39, -2.49], [2.52, -3.09], [5.25, -2.41], [6.55, -0.95], [6.49, 1.24], [5.47, 3.13],
  [3.35, 4.82], [1.55, 6.26], [1.04, 6.5], [0.26, 7.44], [-0.75, 8.96], [-1.97, 10.63], [-3.46, 12.57], [-3, 13.61], [-1.57, 14.18], [-0.6, 14.54], [1, 15.4], [1.9, 16.62], [2.06, 17.9], [2.25, 20.41],
  [1.8, 22.45], [1.3, 23.29], [0.26, 23.82], [-2.31, 23.85], [-2.13, 24.77], [-0.9, 25.92], [1.16, 27.89], [2.96, 30.11], [3.95, 32.74], [2.85, 35.31], [2.06, 36.34], [1.21, 37.64], [-0.27, 40.09], [-1.93, 42.41],
  [-2.98, 45.06], [-3.16, 47.65], [-2.55, 49.97], [-1.25, 51.96], [-0.39, 53.5], [-0.2, 54.38], [-0.2, 55.42], [-0.06, 57.22], [1.05, 59.85], [2.14, 62.49], [2.52, 64.33], [2.42, 65.03], [2.04, 66.83], [1.97, 67.21],
  [2, 75], [2.2, 84], [2, 98], [2, 110],
];
// As a smooth line, in short stretches: shorter where it bends.
const river: [number, number][] = [];
for (let k = 1; k + 2 < RIVER.length; k++) {
  const [a, b, c, d] = [RIVER[k - 1], RIVER[k], RIVER[k + 1], RIVER[k + 2]];
  const bends = Math.abs(Math.sin(Math.atan2(d[1] - b[1], d[0] - b[0]) - Math.atan2(c[1] - a[1], c[0] - a[0])));
  const parts = Math.ceil(Math.max(Math.hypot(c[0] - b[0], c[1] - b[1]) / 0.6, bends / 0.13, 2));
  for (let n = 0; n < parts; n++) {
    const t = n / parts;
    const at = (i: 0 | 1) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t);
    river.push([at(0), at(1)]);
  }
}
// What is so along the river, evened out over `reach` to either side.
const evened = (of: number[], reach: number): number[] =>
  of.map((_, k) => {
    let [sum, weights] = [0, 0];
    for (const way of [-1, 1]) {
      let far = 0;
      for (let n = way < 0 ? k : k + 1; n >= 0 && n < of.length; n += way) {
        if (n !== k) far += Math.hypot(river[n][0] - river[n - way][0], river[n][1] - river[n - way][1]);
        if (far >= reach) break;
        const w = 1 - far / reach;
        sum += w * of[n];
        weights += w;
      }
    }
    return sum / weights;
  });
// How sharply it bends at each of its points: 1 / the bend's radius, above 0 to the left.
const bending = evened(river.map((b, k) => {
  const [a, c] = [river[Math.max(k - 1, 0)], river[Math.min(k + 1, river.length - 1)]];
  const [p, q] = [[b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]];
  const long = Math.hypot(...p) + Math.hypot(...q);
  return k && k + 1 < river.length ? (2 * Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1])) / long : 0;
}), 0.7);

export const RIVER_WIDE = 0.13; // from its middle to the bank, about
// How far off its middle is; and, left in `met`, where along it the nearest place lies and on which hand (u, v) is.
const met = { k: 0, t: 0, left: true };
const riverNear = (u: number, v: number, some?: number[]): number => {
  let least = Infinity;
  const count = some ? some.length : river.length - 1;
  for (let n = 0; n < count; n++) {
    const k = some ? some[n] : n;
    const [a, b] = [river[k], river[k + 1]];
    const [x, y] = [b[0] - a[0], b[1] - a[1]];
    const [p, q] = [u - a[0], v - a[1]];
    const t = Math.min(Math.max((p * x + q * y) / (x * x + y * y), 0), 1);
    const far = (p - x * t) ** 2 + (q - y * t) ** 2;
    if (far < least) [least, met.k, met.t, met.left] = [far, k, t, x * q - y * p > 0];
  }
  return Math.sqrt(least);
};
const alongRiver = (of: number[]): number => of[met.k] + (of[met.k + 1] - of[met.k]) * met.t;

// How far off the river's bank is, below 0 in it; and how far (u, v) is on the inside of a bend, 0 to 1, where the
// river lays down a bar of sand, or, below 0, on the outside, where it cuts its bank steep.
const banked = { off: 0, bar: 0 };
function bankAt(u: number, v: number, some?: number[]): typeof banked {
  const middle = riverNear(u, v, some);
  const bend = alongRiver(bending) * (met.left ? 1 : -1);
  banked.off = middle - RIVER_WIDE * (0.62 + 0.75 * smoothstep(0.25, 0.75, noise(u * 0.45 + 3, v * 0.45 + 9)) + 0.35 * noise(u * 1.4 + 23, v * 1.4 + 19) + 0.25 * smoothstep(0.15, 0.7, Math.abs(bend)));
  banked.bar = Math.sign(bend) * smoothstep(0.08, 0.6, Math.abs(bend));
  return banked;
}

// The same distance over wide country, smooth: the floor falls to the river by it, and by the exact one it
// would have a sharp ridge wherever two bends are equally far. A square's side is 1.
const FAR_HALF = 90;
const FAR_SIDE = 2 * FAR_HALF + 1;
let farOff: Float32Array | undefined;
function riverFar(u: number, v: number): number {
  if (!farOff) {
    farOff = new Float32Array(FAR_SIDE * FAR_SIDE);
    const some = river.filter((_, k) => k % 2 === 0);
    for (let k = 0; k < farOff.length; k++) {
      const [a, b] = [(k % FAR_SIDE) - FAR_HALF, Math.floor(k / FAR_SIDE) - FAR_HALF];
      let least = Infinity;
      for (const [p, q] of some) least = Math.min(least, (a - p) * (a - p) + (b - q) * (b - q));
      farOff[k] = Math.sqrt(least);
    }
    for (const by of [1, FAR_SIDE, 1, FAR_SIDE]) {
      const was = farOff.slice();
      for (let k = by; k < was.length - by; k++) farOff[k] = 0.25 * (was[k - by] + 2 * was[k] + was[k + by]);
    }
  }
  const [x, y] = [u, v].map((at) => Math.min(Math.max(at + FAR_HALF, 2), FAR_SIDE - 3));
  const [i, j] = [Math.round(x), Math.round(y)];
  const parts = (t: number) => [0.5 * (0.5 - t) ** 2, 0.75 - t * t, 0.5 * (0.5 + t) ** 2];
  const [a, b] = [parts(x - i), parts(y - j)];
  let sum = 0;
  for (let n = 0; n < 3; n++) for (let m = 0; m < 3; m++) sum += b[n] * a[m] * farOff[(j + n - 1) * FAR_SIDE + i + m - 1];
  return sum;
}

// How high the canyon's floor has risen `off` from the river, before its swells: level at the water, steepest some
// 200 m off, easing towards the walls. (As the floor of Professor Valley by the Colorado, by its survey heights:
// 6 m up at 100 m, 16 at 250, 31 at 500, 41 at 700; here about twice as steep, for true to scale it looked level.)
const floorRise = (off: number): number => 0.95 * (1 - Math.exp(-(off * off) / (off + 0.4) / 3.6));
// It climbs in river terraces, old floors the river has since cut down through: nearly level benches with a bank of
// 10 m or so between them, here plain to see, there worn to an even slope, never steep nor at one height for long.
const TERRACE = 0.13;
function terraced(u: number, v: number, rise: number): number {
  const shift = 1.5 * noise(u * 0.16 + 410, v * 0.16 + 240) + 0.45 * noise(u * 0.7 + 35, v * 0.7 + 140);
  const x = rise / TERRACE + shift;
  const step = Math.floor(x) + smoothstep(0.3, 1, x - Math.floor(x));
  const worn = smoothstep(0.25, 0.6, noise(u * 0.27 + 77, v * 0.27 + 310));
  return rise + (step - x + 0.3) * TERRACE * (0.15 + 0.5 * worn) * smoothstep(0.03, 0.16, rise);
}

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

// The plain: it falls to the river from both sides, in gentle swells; and the river has cut itself a shallow bed,
// steep-sided but for the bars on the insides of its bends. `rise`: see floorRise.
function plainAt(u: number, v: number, off: number, bar: number, rise: number): number {
  const swell = 0.55 * noise(u * 0.21 + 60, v * 0.21 + 60) + 0.3 * noise(u * 0.52 + 20, v * 0.52 + 71) + 0.15 * noise(u * 1.3 + 90, v * 1.3 + 13);
  const far = Math.max(off, 0);
  const sand = Math.max(bar, 0);
  const terrace = 0.012 * smoothstep(0, 0.03, far) + 0.033 * smoothstep(0.02 + 0.13 * sand, 0.09 + 0.5 * sand, far) + 0.025 * smoothstep(0.35, 0.75, far + 0.35 * (noise(u * 1.1 + 7, v * 1.1 + 33) - 0.5));
  return terrace + rise + 0.24 * (swell - 0.5) * (1 - Math.exp(-(far * far) / (far + 1) / 1.6)) + 0.028 * (noise(u * 3.1 + 5, v * 3.1 + 50) - 0.5) * smoothstep(0.1, 0.8, far) - 0.03 * smoothstep(0.015, -0.05, off);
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
  // The floor carries what is low up with it, or the fins and the slopes at the walls' feet would drown in it.
  const { off, bar } = bankAt(u, v, stretches);
  const near = smoothstep(0.6, 1.6, off);
  const rise = terraced(u, v, floorRise(Math.max(near > 0 ? off + (riverFar(u, v) - off) * near : off, 0)));
  top += 0.8 * rise * smoothstep(2.7, 1.5, top);
  foot += rise * smoothstep(1.7, 0.6, foot);
  if (inside > 0.25) top += Math.max(Math.min(reliefOn(u, v, inside), RELIEF_TOP - top), 0);
  const [whole, line] = [top, inside];
  if (Math.abs(inside) < JOINTS_REACH + 0.3) {
    const { own, off: split, ...middle } = pillar(u, v);
    const beside = 1 - smoothstep(JOINTS_REACH * 0.35, JOINTS_REACH, Math.abs(inside));
    // Some stretches are cut deep, some are one smooth sheet.
    const cut = 0.35 + 0.9 * smoothstep(0.3, 0.7, noise(u * 0.8 + 210, v * 0.8 + 35));
    const crack = 0.07 * (1 - smoothstep(0.02, 0.2, split));
    // (One that stands back from the edge must not sink into a pit.)
    const middles = Math.max(...insides(middle.u, middle.v, blocks, cuts));
    const back = 1 - smoothstep(0.08, 0.16, middles);
    const moved = beside * cut * ((own - 0.5) * 0.26 - crack);
    inside += moved < 0 ? moved * back : moved;
    // Of those that stand at the edge some have broken off lower down, each as a whole.
    const broken = ihash(Math.floor(own * 1e6), 3, 707);
    if (broken < 0.42) {
      const edge = 1 - smoothstep(0.05, 0.1, middles);
      top -= (top - foot) * (0.1 + 1.6 * broken) * edge * 0.85;
    }
  }
  const plain = plainAt(u, v, off, bar, rise);
  return { inside, top: Math.max(top, foot + 0.05, plain + 0.17), foot: Math.max(foot, plain + 0.12), floor: plain, river: off, whole, line };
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

// The dry washes: where rain would run, worked out from the lie of the land, so that they join as the veins of
// a leaf do, run into the side canyons and come down to the river. Of each of the map's squares: WASH_BANK at a
// bed's bank, more inside it, less outside, by 1 for WASH_REACH; 0 far from any.
export const WASH_REACH = 0.6; // as in canyon.wgsl
export const WASH_BANK = 0.5;
const WASH_FROM = 15; // coarse squares that must drain through one before a bed shows
function washesOf(high: Float32Array, banks: (k: number) => number): Float32Array {
  const [n, all] = [COARSE_SIDE, COARSE_SIDE * COARSE_SIDE];
  const wide = (2 * CANYON_HALF) / n;
  // (Uneven, or on the level they would all run straight and side by side.)
  const lie = new Float32Array(all);
  for (let k = 0; k < all; k++) {
    const [i, j] = [k % n, Math.floor(k / n)];
    lie[k] = high[k] + 0.12 * noise(i * 0.09 + 5, j * 0.09 + 8) + 0.07 * noise(i * 0.23 + 65, j * 0.23 + 28) + 0.05 * ihash(i, j, 751);
  }
  // From the river up, always on from the lowest place reached: each square drains to the one it was reached from.
  const to = new Int32Array(all).fill(-1);
  const level = new Float32Array(all).fill(Infinity);
  const order: number[] = [];
  const heap: number[] = [];
  const push = (k: number) => {
    let at = heap.push(k) - 1;
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (level[heap[up]] <= level[heap[at]]) break;
      [heap[up], heap[at], at] = [heap[at], heap[up], up];
    }
  };
  const pop = (): number => {
    const first = heap[0];
    const end = heap.pop()!;
    if (heap.length) {
      heap[0] = end;
      for (let at = 0; ; ) {
        let least = at;
        for (const down of [2 * at + 1, 2 * at + 2]) if (down < heap.length && level[heap[down]] < level[heap[least]]) least = down;
        if (least === at) break;
        [heap[least], heap[at], at] = [heap[at], heap[least], least];
      }
    }
    return first;
  };
  for (let k = 0; k < all; k++) {
    const [i, j] = [k % n, Math.floor(k / n)];
    if (banks(k) > 0.05 && i > 0 && j > 0 && i < n - 1 && j < n - 1) continue;
    level[k] = banks(k) > 0.05 ? lie[k] + 1 : -1; // (off the map's edge only what cannot reach the river)
    push(k);
  }
  while (heap.length) {
    const k = pop();
    order.push(k);
    const [i, j] = [k % n, Math.floor(k / n)];
    for (let b = -1; b <= 1; b++) {
      for (let a = -1; a <= 1; a++) {
        const next = k + b * n + a;
        if (i + a < 0 || j + b < 0 || i + a >= n || j + b >= n || level[next] < Infinity) continue;
        level[next] = Math.max(level[k], lie[next]) + 1e-4;
        to[next] = k;
        push(next);
      }
    }
  }
  const drains = new Float32Array(all).fill(1);
  for (let o = all - 1; o >= 0; o--) if (to[order[o]] >= 0) drains[to[order[o]]] += drains[order[o]];
  // Their beds, bent from the middle of one step to the middle of the next, off the squares' own lines.
  const place = (k: number): [number, number] => {
    const [i, j] = [k % n, Math.floor(k / n)];
    return [(i + 0.5 + 1.5 * (noise(i * 0.31 + 3, j * 0.31 + 71) - 0.5)) * wide - CANYON_HALF, (j + 0.5 + 1.5 * (noise(i * 0.31 + 43, j * 0.31 + 11) - 0.5)) * wide - CANYON_HALF];
  };
  const washes = new Float32Array(CANYON_SIDE * CANYON_SIDE);
  const step = (2 * CANYON_HALF) / CANYON_SIDE;
  const reach = WASH_BANK * WASH_REACH;
  const lay = (x: number, z: number, half: number) => {
    const most = half + reach;
    const [i0, i1, j0, j1] = [x - most, x + most, z - most, z + most].map((at) => Math.min(Math.max(Math.round((at + CANYON_HALF) / step - 0.5), 0), CANYON_SIDE - 1));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const off = Math.hypot((i + 0.5) * step - CANYON_HALF - x, (j + 0.5) * step - CANYON_HALF - z);
        const k = j * CANYON_SIDE + i;
        washes[k] = Math.max(washes[k], WASH_BANK + (half - off) / WASH_REACH);
      }
    }
  };
  const halfOf = (k: number) => Math.min(0.018 + 0.0029 * Math.sqrt(drains[k] - WASH_FROM), 0.17);
  for (let k = 0; k < all; k++) {
    if (drains[k] < WASH_FROM || to[k] < 0 || to[to[k]] < 0) continue;
    const [a, b, c] = [place(k), place(to[k]), place(to[to[k]])];
    for (let t = 0; t < 1; t += 0.125) {
      const [p, q, w] = [0.5 * (1 - t) ** 2, 0.5 * t ** 2, 0.5 + t * (1 - t)];
      lay(a[0] * p + b[0] * w + c[0] * q, a[1] * p + b[1] * w + c[1] * q, halfOf(k) + (halfOf(to[k]) - halfOf(k)) * t);
    }
  }
  return washes;
}

// How much grows at (x, z), 0 to 1, over stretches of a kilometre: as growth() in canyon.wgsl.
export const growth = (x: number, z: number): number => smoothstep(0.34, 0.64, noise(x * 0.085 + 230, z * 0.085 + 230));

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
      const some = all.filter((k) => fars[k] < least + 2 * across);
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

// How wide the green belt along the river is, by the coarse map's squares, in BELT_MOSTs: by photographs of desert rivers from
// the air, broad on the bars inside the bends, a mere fringe where the river cuts its bank and where it runs against
// rock; and uneven besides, each bank in its own way. Nowhere quite gone.
export const BELT_MOST = 1.25; // as in canyon.wgsl
const BELT_LEAST = 0.13;
function beltOf(map: Float32Array): Uint8Array<ArrayBuffer> {
  const rock = (u: number, v: number): number => {
    const [i, j] = [C * u - S * v, -S * u - C * v].map((at) => Math.min(Math.max(Math.floor(((at + CANYON_HALF) / (2 * CANYON_HALF)) * CANYON_SIDE), 0), CANYON_SIDE - 1));
    return -map[(j * CANYON_SIDE + i) * 4];
  };
  let gone = 0;
  const lengths = river.map((b, k) => (gone += k ? Math.hypot(b[0] - river[k - 1][0], b[1] - river[k - 1][1]) : 0));
  const [left, right] = [1, -1].map((hand) => evened(river.map(([u, v], k) => {
    const [a, b] = [river[Math.max(k - 1, 0)], river[Math.min(k + 1, river.length - 1)]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [x, y] = [(-hand * (b[1] - a[1])) / long, (hand * (b[0] - a[0])) / long];
    const room = Math.min(rock(u + 0.5 * x, v + 0.5 * y), rock(u + x, v + y));
    const bend = hand * bending[k];
    const own = 0.65 * noise(lengths[k] * 0.42 + 50, 30 + 40 * hand) + 0.35 * noise(lengths[k] * 1.3 + 9, 130 + 40 * hand);
    const wide = (0.1 + 0.62 * smoothstep(0.32, 0.72, own)) * (1 - 0.75 * smoothstep(0.05, 0.4, -bend)) + 0.6 * smoothstep(0.08, 0.6, bend) * (0.35 + 0.9 * own);
    return Math.max(wide * smoothstep(0.1, 1.5, room), BELT_LEAST);
  }), 0.6));
  const belt = new Uint8Array(COARSE_SIDE * COARSE_SIDE).fill((BELT_LEAST / BELT_MOST) * 255);
  const wide = (2 * CANYON_HALF) / COARSE_SIDE;
  const near = new Set<number>();
  const reach = Math.ceil((BELT_MOST + 0.9) / wide);
  for (const [u, v] of river) {
    const [i, j] = [C * u - S * v, -S * u - C * v].map((at) => Math.floor((at + CANYON_HALF) / wide));
    for (let b = Math.max(j - reach, 0); b <= Math.min(j + reach, COARSE_SIDE - 1); b++) for (let a = Math.max(i - reach, 0); a <= Math.min(i + reach, COARSE_SIDE - 1); a++) near.add(b * COARSE_SIDE + a);
  }
  for (const k of near) {
    const [x, z] = [((k % COARSE_SIDE) + 0.5) * wide - CANYON_HALF, (Math.floor(k / COARSE_SIDE) + 0.5) * wide - CANYON_HALF];
    riverNear(C * x - S * z, -S * x - C * z);
    belt[k] = Math.min(alongRiver(met.left ? left : right) / BELT_MOST, 1) * 255;
  }
  return belt;
}

// The map, four numbers to a point (inside, top, foot, floor), row by row along x; and one coarser,
// of 512 points a side: the river's bank, how much of the sky is seen, and how high the rock would stand, and
// how far inside its edge that is, had no pillar broken off or moved.
export const CLEAR_MOST = 3; // as far as `clear` tells
export const COARSE_SIDE = 512;
export const MIDDLE_TOP = 1.75; // what the map's heights are given from, for the numbers are finest near 0
export function canyonMap(parts = [canyonRows(0, CANYON_SIDE)]): { map: Float32Array; coarse: Float32Array; clear: Uint8Array<ArrayBuffer>; belt: Uint8Array<ArrayBuffer> } {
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
  const clear = new Uint8Array(CANYON_SIDE * CANYON_SIDE * 2); // (and, second, the washes)
  for (let k = 0; k < wall.length; k++) clear[k * 2] = Math.min((Math.max(wall[k] - 1.5, 0) * 0.92 * step * 255) / CLEAR_MOST, 255);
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
  const washes = washesOf(high, (k) => banks[Math.floor((Math.floor(k / COARSE_SIDE) + 0.5) * by) * CANYON_SIDE + Math.floor(((k % COARSE_SIDE) + 0.5) * by)]);
  for (let k = 0; k < washes.length; k++) clear[k * 2 + 1] = Math.min(washes[k], 1) * 255;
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
      let whole = 0;
      for (let b = 0; b < by; b++) for (let a = 0; a < by; a++) whole = Math.max(whole, wholes[(j * by + b) * CANYON_SIDE + i * by + a]);
      coarse.set([Math.min(banks[mid], 20), seen / 12, whole, Math.min(Math.max(lines[mid], -8), 8)], k * 4);
    }
  }
  // A line of sight that is over the tops goes far in one step (see canyon_ray), however they rise ahead: so
  // here stands not their height but that of a gentle tent over it, which falls by FALL_LEAST at most.
  const fall = FALL_LEAST * wide;
  for (const way of [1, -1]) {
    for (let n = 0; n < COARSE_SIDE * COARSE_SIDE; n++) {
      const k = way > 0 ? n : COARSE_SIDE * COARSE_SIDE - 1 - n;
      const [i, j] = [k % COARSE_SIDE, Math.floor(k / COARSE_SIDE)];
      let most = coarse[k * 4 + 2];
      for (const [di, dj, far] of [[-way, 0, 1], [0, -way, 1], [-1, -way, 1.42], [1, -way, 1.42]]) {
        const [a, b] = [i + di, j + dj];
        if (a >= 0 && b >= 0 && a < COARSE_SIDE && b < COARSE_SIDE) most = Math.max(most, coarse[(b * COARSE_SIDE + a) * 4 + 2] - far * fall);
      }
      coarse[k * 4 + 2] = most;
    }
  }
  return { map, coarse, clear, belt: beltOf(map) };
}

// The trees, one to a square at most, as the coast's (see coastPlants): junipers strewn over the benches,
// the washes and the high ground, and cottonwoods and younger trees all along the river, over the willows
// that canyon.wgsl grows there (bank_grows). Of each square: where in it the tree stands (0 to 1), how tall it
// is, and its kind and chance; or, with -1 for the kind, how many squares off the nearest one is. A tree by the river
// stands anywhere, and every square its crown reaches into has it, its place told from that square's corner (so below 0
// or above 1): kept within one square each, the great cottonwoods all stood in the squares' middles, in a lattice.
export const PLANT_GRID = 0.2;
export const PLANTS_SIDE = 600;
const [JUNIPER, OLD_JUNIPER, COTTONWOOD, BOX_ELDER] = [5, 6, 2, 3]; // their places in the atlas (see CANYON_KINDS)
export function canyonPlants(map: Float32Array, clear: Uint8Array, belt: Uint8Array): Float32Array {
  const plants = new Float32Array(PLANTS_SIDE * PLANTS_SIDE * 4);
  const mapped = (x: number, z: number) => (Math.min(Math.floor(((z + CANYON_HALF) / (2 * CANYON_HALF)) * CANYON_SIDE), CANYON_SIDE - 1) * CANYON_SIDE + Math.min(Math.floor(((x + CANYON_HALF) / (2 * CANYON_HALF)) * CANYON_SIDE), CANYON_SIDE - 1)) * 4;
  // By the river: old cottonwoods in groves first, then younger trees between them, wherever there is bank to stand on.
  const taken = new Uint8Array(PLANTS_SIDE * PLANTS_SIDE);
  for (let round = 0; round < 5; round++) {
    const old = round < 2;
    for (let j = 1; j < PLANTS_SIDE - 1; j++) {
      for (let i = 1; i < PLANTS_SIDE - 1; i++) {
        const seed = 823 + 10 * round;
        const [p, q, chance, size] = [ihash(i, j, seed), ihash(i, j, seed + 1), ihash(i, j, seed + 2), ihash(i, j, seed + 3)];
        const [x, z] = [(i + p) * PLANT_GRID - CANYON_HALF, (j + q) * PLANT_GRID - CANYON_HALF];
        const there = mapped(x, z);
        if (map[there] > -0.13 || map[there + 3] < 0.02 || map[there + 3] > 0.24) continue;
        const lush = noise(x * 0.45 + 31, z * 0.45 + 62);
        const { off } = bankAt(C * x - S * z, -S * x - C * z);
        const [bi, bj] = [x, z].map((at) => Math.min(Math.floor(((at + CANYON_HALF) / (2 * CANYON_HALF)) * COARSE_SIDE), COARSE_SIDE - 1));
        const wide = (belt[bj * COARSE_SIDE + bi] / 255) * BELT_MOST;
        if (off < 0.045 || off > (old ? wide : 0.8 * wide) + 0.04) continue;
        if (chance > (old ? 0.2 + 1.3 * Math.max(lush - 0.32, 0) : 0.8) * (1 - 0.5 * smoothstep(0.3, 1, off))) continue;
        const tall = old ? 0.085 + 0.08 * size : 0.045 + 0.035 * size;
        const crown = Math.min((0.62 * tall) / PLANT_GRID, 0.46);
        const [i0, i1, j0, j1] = [p - crown, p + crown, q - crown, q + crown].map(Math.floor);
        let free = true;
        for (let b = j0; b <= j1; b++) for (let a = i0; a <= i1; a++) if (taken[(j + b) * PLANTS_SIDE + i + a]) free = false;
        if (!free) continue;
        const kind = (old ? COTTONWOOD : BOX_ELDER) + 0.96 * ihash(i, j, seed + 4);
        for (let b = j0; b <= j1; b++) {
          for (let a = i0; a <= i1; a++) {
            const k = (j + b) * PLANTS_SIDE + i + a;
            taken[k] = 1;
            plants.set([p - a, q - b, tall, kind], k * 4);
          }
        }
      }
    }
  }
  for (let j = 0; j < PLANTS_SIDE; j++) {
    for (let i = 0; i < PLANTS_SIDE; i++) {
      const k = j * PLANTS_SIDE + i;
      if (taken[k]) continue;
      const [a, b, chance, size] = [0.1 + 0.8 * ihash(i, j, 811), 0.1 + 0.8 * ihash(i, j, 813), ihash(i, j, 815), ihash(i, j, 817)];
      // (Clear of the square's edges by as much as its crown reaches.)
      const placed = (tall: number, a: number, b: number): [number, number] => {
        const room = Math.min((0.62 * tall) / PLANT_GRID, 0.46);
        return [Math.min(Math.max(a, room), 1 - room), Math.min(Math.max(b, room), 1 - room)];
      };
      const world = (p: number, q: number): [number, number] => [(i + p) * PLANT_GRID - CANYON_HALF, (j + q) * PLANT_GRID - CANYON_HALF];
      const [x, z] = world(a, b);
      const at = mapped(x, z);
      const [inside, floor] = [map[at], map[at + 3]];
      const lush = noise(x * 0.45 + 31, z * 0.45 + 62);
      let kind = -1;
      let tall = 0;
      const bank = inside < 0 && floor < 0.24 ? bankAt(C * x - S * z, -S * x - C * z).off : 1;
      if (Math.abs(inside) > 0.13 && floor > 0.03) {
        // (Thicker toward the walls' feet and in the side canyons, where more water gathers.)
        // And along the washes, but not in their beds; more in some stretches of country than in others; and
        // none on the bare rock of the rims.
        const wash = clear[at / 2 + 1] / 255;
        const beside = smoothstep(0.1, 0.42, wash);
        const rich = (0.3 + 1.2 * growth(x, z)) * (1 - beside) + 1.9 * beside;
        const wet = wash > 0.49 ? 0 : (inside > 0 ? 0.24 * smoothstep(0.3, 0.9, inside) : 0.1 + 0.3 * Math.exp(inside / 0.9)) * rich;
        if (bank > 0.3 && chance < wet * (0.25 + 1.6 * lush)) [kind, tall] = [ihash(i, j, 819) < 0.24 ? OLD_JUNIPER : JUNIPER, 0.026 + 0.034 * size];
      }
      const [p, q] = placed(tall, a, b);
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
