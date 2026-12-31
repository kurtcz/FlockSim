// The birds of prey as solids, so they look like birds from any side and not
// like crossed cards. Fourteen kinds, built of the same parts with their own
// measurements:
// - a hawk: long broad wings, thrown forward to the wrist, with a softly
//   scalloped trailing edge ending in five splayed primaries ("fingers"), a
//   high-crowned head with a small hooked beak, a broad, deep-keeled body, its
//   feet tucked up under its tail, and a half-open tail with a scalloped end;
// - a falcon: long pointed wings, broad at the arm and narrowing to a tip
//   whose outer feathers part a little, a deep-chested, wedge-shaped body with
//   a flat-crowned head, and a tail of middling length with a rounded end;
// - a goshawk: the hawk's build with shorter, blunter wings, bulging behind,
//   six fingers to each, and a longer tail, held nearly closed;
// - a hobby: the falcon's build made small and slim, its long wings narrow and
//   swept back like a swift's, its crown rounder and its beak shorter;
// - a merlin: the smallest falcon, compact and full-breasted, its wings short,
//   broad at the arm and pointed, its tail long beside them;
// - a sparrowhawk: the goshawk's build made small and slight, its tail longer
//   and square, its head small with a very large eye, its legs long and thin;
// - a golden eagle: more than twice the others' size, its wings long, with
//   seven deeply parted fingers, its head small beside them, its beak big;
// - two sea eagles, the white-tailed and the bald: bigger still, their wings
//   broad planks, their beaks huge, the white-tailed one's tail a short wedge;
// - three large falcons, the gyrfalcon, the saker and the lanner: the falcon's
//   build, the first heavy and broad, the last slender, their tails longer;
// - an osprey: long narrow wings crooked at the wrist, a slim body;
// - a marsh harrier: long wings with five fingers held up in a V, a small head,
//   a long tail.
// Each part is given thickness: a rounded body, wings with an airfoil's
// section, a thin tail. In the units of the bird shapes in birds.wgsl: x
// forward, y to its left, z up.
//
// Each vertex is 8 floats, as HawkVertex in birds.wgsl: position and where
// it lies on its part, for its feathers (across a wing from its leading edge,
// 0, to its trailing edge, 1; along a finger from its root to its tip; along
// the tail to its end), then the outward normal and which part it is (PART),
// plus RAPTOR_PARTS times its kind's number (see raptors.ts). Wings and fingers
// beat (past wingRoot from its middle); the body and tail do not. Its legs are built
// reaching straight down from the hip, which is at x = z = 0 (see legs); the
// vertex shader tucks them away, or swings them forward to strike. A hawk's
// feet as they lie tucked up are parts of the leg too, built in place, where
// on it they are below 0 (see tuckedFeet).

export const RAPTOR_FLOATS = 8;

const PART = { body: 0, wing: 1, finger: 2, tail: 3, leg: 4 }; // as in birds.wgsl
const RAPTOR_PARTS = 5; // parts to a kind of bird, as in birds.wgsl

type Vec3 = [number, number, number];
type Point = [number, number];

// A curve through keypoints [t, value], t rising: straight between them, or
// smooth (Catmull-Rom).
function curve(points: Point[], smooth = false): (t: number) => number {
  return (t) => {
    const n = points.length;
    if (t <= points[0][0]) return points[0][1];
    if (t >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (points[i + 1][0] < t) i++;
    const [t1, p1] = points[i];
    const [t2, p2] = points[i + 1];
    const u = (t - t1) / (t2 - t1);
    if (!smooth) return p1 + (p2 - p1) * u;
    const p0 = i > 0 ? points[i - 1][1] : p1 - (p2 - p1);
    const p3 = i + 2 < n ? points[i + 2][1] : p2 + (p2 - p1);
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      0.5 *
      (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
    );
  };
}

// `count` steps from a to b, and every keypoint between, so corners stay sharp.
function steps(a: number, b: number, count: number, keys: number[] = []): number[] {
  const all = new Set<number>();
  for (let i = 0; i <= count; i++) all.add(+(a + ((b - a) * i) / count).toFixed(5));
  for (const k of keys) if ((k - a) * (k - b) < 0) all.add(k);
  return [...all].sort((x, y) => (a < b ? x - y : y - x));
}

// From 0 at `a` to 1 at `b`, easing in and out.
const ramp = (a: number, b: number, t: number): number => {
  const u = Math.min(Math.max((t - a) / (b - a), 0), 1);
  return u * u * (3 - 2 * u);
};

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// A tube: a ring of `cols` points from point(t, v) for each t of `rows`, v in
// [0, 1) around it, each with where it lies on its part (see above), or 0.
// Its normals are smoothed over the faces that meet at each point, and turned
// outward, away from each ring's middle. `part` is which part it is.
function tube(
  rows: number[],
  cols: number,
  point: (t: number, v: number) => Vec3 | [number, number, number, number],
  part: number,
  out: number[],
): void {
  const at = rows.map((t) => Array.from({ length: cols }, (_, c) => point(t, c / cols)));
  const grid: Vec3[][] = at.map((ring) => ring.map((p): Vec3 => [p[0], p[1], p[2]]));
  const last = grid.length - 1;
  const normals: Vec3[][] = grid.map((ring) => ring.map((): Vec3 => [0, 0, 0]));
  const add = (r: number, c: number, n: Vec3) => {
    const m = normals[r][c % cols];
    m[0] += n[0];
    m[1] += n[1];
    m[2] += n[2];
  };
  for (let r = 0; r < last; r++) {
    for (let c = 0; c < cols; c++) {
      const a = grid[r][c];
      const b = grid[r][(c + 1) % cols];
      const d = grid[r + 1][c];
      const e = grid[r + 1][(c + 1) % cols];
      const n = cross(sub(e, a), sub(d, b)); // the quad's normal, its area
      add(r, c, n);
      add(r, c + 1, n);
      add(r + 1, c, n);
      add(r + 1, c + 1, n);
    }
  }
  // Rings that shrink to a point have no faces of their own size: they take
  // the normals of the ring beside them.
  let outward = 0;
  for (let r = 0; r <= last; r++) {
    const middle: Vec3 = [0, 0, 0];
    for (const p of grid[r]) for (let k = 0; k < 3; k++) middle[k] += p[k] / cols;
    for (let c = 0; c < cols; c++) {
      const n = normals[r][c];
      if (Math.hypot(...n) < 1e-9) {
        const near = normals[r === 0 ? 1 : r - 1][c];
        n[0] = near[0];
        n[1] = near[1];
        n[2] = near[2];
      }
      outward += dot(n, sub(grid[r][c], middle));
    }
  }
  const flip = outward < 0 ? -1 : 1;
  const vertex = (r: number, c: number) => {
    const p = at[r][c % cols];
    const n = normals[r][c % cols];
    const len = (Math.hypot(...n) || 1) * flip;
    out.push(p[0], p[1], p[2], p[3] ?? 0, n[0] / len, n[1] / len, n[2] / len, part);
  };
  for (let r = 0; r < last; r++) {
    for (let c = 0; c < cols; c++) {
      vertex(r, c);
      vertex(r, c + 1);
      vertex(r + 1, c);
      vertex(r + 1, c);
      vertex(r, c + 1);
      vertex(r + 1, c + 1);
    }
  }
}

// A section across a flat part from its front edge `lead` to its back edge
// `trail` (x), `thick` at its thickest: rounded in front, thinning behind,
// fuller on top. v goes round it. Gives x, z and how far back it is, 0 to 1.
function section(lead: number, trail: number, thick: number, v: number): [number, number, number] {
  const a = v * 2 * Math.PI;
  const c = 0.5 * (1 - Math.cos(a)); // 0 at the front edge, 1 at the back
  const t = (thick * Math.sqrt(c) * (1 - c)) / 0.385;
  const camber = 0.3 * thick * 4 * c * (1 - c);
  return [lead - c * (lead - trail), camber + (a < Math.PI ? t : -0.6 * t), c];
}

// A bird of prey's head, measured from photos of one from the side, in units
// of about its depth from crown to chin (`size`), from the middle of its eye,
// which is at `x` and `z`: X forward, Z up. As HAWK_FACE, FALCON_FACE,
// GOSHAWK_FACE and so on in birds.wgsl, which paints it by the same measure.
interface Face {
  x: number;
  z: number;
  size: number;
  // Rings round it, front to back: [X, half width, its top's Z, its bottom's].
  rings: [number, number, number, number][];
  brow: number; // how far the ridge over its eye stands out
  // The feathered shelf of its brow, which cuts across the top of its eye and
  // makes it look stern: [X, Z] along it, front to back, and its thickness.
  shelf: Point[];
  shelfThick: number;
  eye: number; // its eyeball's radius, as seen between its lids
  // Its beak from the side, base to tip: the ridge along its top and its
  // cutting edge, [X, Z] each, as many of both; and its half width there.
  culmen: Point[];
  edge: Point[];
  wide: number[];
  // The lower half, likewise: its top and bottom.
  lowerTop: Point[];
  lowerBottom: Point[];
}

// A kind of bird of prey's measurements.
export interface Shape {
  // The body, beak to tail, as rings round it: [x, half width, height above
  // its line, depth below it, its line's height].
  body: [number, number, number, number, number][];
  // How far its underside narrows to its breastbone, at its chest and toward
  // its tail: 0 is round.
  keel: [number, number];
  // A wing from inside the body out: [y, x] of its leading and trailing
  // edges; its thickness; where it ends.
  wingLead: Point[];
  wingTrail: Point[];
  // The tips of its flight feathers along its trailing edge: from y `from`,
  // `every` apart, each tip `depth` behind the notches between them, pointed
  // or `round`.
  serrate: { from: number; every: number; depth: number; round: boolean };
  // Its feathers in relief: how much each row of coverts stands above the
  // feathers behind it, and each flight feather above the next.
  layers?: { coverts: number; quills: number };
  wingThick: Point[];
  wingEnd: number;
  // Fingers, front to back: where each leaves the hand (its front and back
  // x, at one y), where it narrows to its tip (front and back), and its tip.
  fingers: [Point, Point, Point, Point, Point][];
  bend?: number; // how far the air bends the front one's tip up, if not as far as a hawk's
  // The tail: across it, [y, its front edge x (inside the body, then along
  // its flared side)] and [y, its end x]; its half width; where it leaves the
  // body (x) and how long it is from there, down its middle.
  tailFront: Point[];
  tailEnd: Point[];
  tailHalf: number;
  tailRoot: number;
  tailLength: number;
  // Where its feathers fan out from (x), if they do: how far along it a point is
  // goes round from there, so its bands curve across it.
  tailFan?: number;
  face: Face;
  // Where the vertex shader bends it: how far from its middle its wings turn;
  // how high they arch at the wrist as they bear it, rising from the shoulder
  // (0: level); and how much narrower its tail closes in a dive, at its end.
  wingRoot: number;
  wingArch: number;
  tailClose: number;
  // Its legs: its hips' x and z, inside its belly, and how far out from its
  // middle each is; how far below the hip it holds a bird; the bare leg's length, the middle
  // toe's, a claw's, and how thick the leg is.
  leg: { hip: [number, number]; hipY: number; holds: number; length: number; toe: number; claw: number; thick: number };
  // Whether its feet show in flight, tucked up under its tail, and if so how
  // much farther forward and up than a hawk's (x and z).
  tuckedFeet?: [number, number];
}

// The hawk, a red-shouldered hawk, measured from photographs of real ones, not
// drawn from memory: its outline from one seen from straight below, its head
// from close portraits from the side and one from the front, the lie and depth
// of its body from one flying past. A unit is about 33.5 cm, which puts its
// span at 104 cm and its length at 48, as measured birds have. Its wings are
// broad, thrown forward to the wrist, the back edge slanting in from the body
// to the hand, with five long, slender fingers; its body broad and deep to its
// belly.
export const HAWK: Shape = {
  body: [
    // (its head is `face`)
    [0.27, 0.135, 0.118, 0.128, -0.002], // its neck, thick, widening without a waist
    [0.2, 0.162, 0.123, 0.155, -0.004],
    [0.1, 0.19, 0.128, 0.176, -0.005], // a deep chest over its keel
    [-0.02, 0.204, 0.126, 0.18, -0.005],
    [-0.13, 0.201, 0.113, 0.165, -0.002],
    [-0.25, 0.189, 0.092, 0.138, 0.001],
    [-0.36, 0.173, 0.068, 0.105, 0.004], // its flanks, loose and full
    [-0.46, 0.145, 0.045, 0.072, 0.007],
    [-0.56, 0.104, 0.028, 0.044, 0.01], // its coverts, long under the tail
    [-0.66, 0.055, 0.017, 0.026, 0.012],
    [-0.74, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.55, 0.65],
  wingLead: [
    [0.1, 0.23],
    [0.163, 0.233],
    [0.229, 0.243],
    [0.329, 0.279],
    [0.429, 0.334],
    [0.528, 0.392],
    [0.6, 0.405], // the wrist
    [0.678, 0.404],
    [0.777, 0.387],
    [0.877, 0.367],
    [0.977, 0.346],
    [1.076, 0.326],
    [1.15, 0.305],
    [1.22, 0.282],
  ],
  wingTrail: [
    [0.1, -0.35],
    [0.17, -0.348],
    [0.25, -0.34],
    [0.35, -0.331],
    [0.45, -0.317],
    [0.55, -0.289],
    [0.65, -0.262],
    [0.75, -0.233],
    [0.85, -0.208],
    [0.95, -0.189],
    [1.05, -0.172],
    [1.15, -0.16],
    [1.22, -0.15],
  ],
  serrate: { from: 0.2, every: 0.0715, depth: 0.016, round: true },
  layers: { coverts: 0.007, quills: 0.0035 },
  // Thickest where the muscles of its chest run out into it, and thinner again
  // inside its body, so that its end is not seen above its back.
  wingThick: [[0.1, 0.045], [0.2, 0.076], [0.3, 0.072], [0.42, 0.06], [0.62, 0.046], [0.95, 0.027], [1.14, 0.016], [1.22, 0.0]],
  wingEnd: 1.22,
  // The front one short, the third and fourth the longest.
  fingers: [
    [[0.312, 1.1], [0.222, 1.1], [0.262, 1.255], [0.212, 1.262], [0.226, 1.312]],
    [[0.245, 1.1], [0.15, 1.1], [0.124, 1.455], [0.066, 1.45], [0.09, 1.497]],
    [[0.155, 1.1], [0.055, 1.1], [0.02, 1.51], [-0.035, 1.51], [-0.018, 1.558]],
    [[0.06, 1.1], [-0.04, 1.1], [-0.078, 1.505], [-0.13, 1.505], [-0.118, 1.551]],
    [[-0.035, 1.1], [-0.135, 1.1], [-0.148, 1.445], [-0.2, 1.445], [-0.208, 1.49]],
  ],
  // Half open, as it soars; the bird from below held it nearly closed.
  tailFront: [
    [0, -0.3],
    [0.1, -0.3],
    [0.148, -0.46],
    [0.26, -0.855],
  ],
  // Its feathers' ends, no two quite level.
  tailEnd: [
    [0, -0.93],
    [0.024, -0.921],
    [0.05, -0.931],
    [0.075, -0.916],
    [0.1, -0.924],
    [0.125, -0.904],
    [0.152, -0.911],
    [0.176, -0.89],
    [0.202, -0.895],
    [0.224, -0.873],
    [0.246, -0.875],
    [0.26, -0.855],
  ],
  tailHalf: 0.26,
  tailRoot: -0.3,
  tailLength: 0.63,
  tailFan: 0.085,
  // A high round crown, steep over its beak; the beak small and narrow, its
  // hook no lower than its chin; the eye large, its brow soft.
  face: {
    x: 0.415, z: 0.03, size: 0.165,
    rings: [
      [0.56, 0.0, -0.05, -0.05], // inside its beak
      [0.548, 0.05, 0.1, -0.29],
      [0.52, 0.075, 0.18, -0.38],
      [0.46, 0.108, 0.28, -0.445],
      [0.34, 0.18, 0.4, -0.485],
      [0.22, 0.26, 0.465, -0.5],
      [0.1, 0.32, 0.5, -0.51],
      [0.0, 0.365, 0.52, -0.525],
      [-0.2, 0.45, 0.535, -0.57],
      [-0.4, 0.51, 0.51, -0.64],
      [-0.55, 0.55, 0.48, -0.7],
    ],
    brow: 0.028,
    shelf: [[0.3, 0.05], [0.17, 0.1], [0.04, 0.135], [-0.1, 0.14], [-0.22, 0.12]],
    shelfThick: 0.036,
    eye: 0.128,
    culmen: [[0.44, 0.13], [0.54, 0.13], [0.625, 0.085], [0.7, 0.025], [0.76, -0.065], [0.79, -0.165], [0.788, -0.26], [0.765, -0.35]],
    edge: [[0.2, -0.225], [0.35, -0.18], [0.46, -0.16], [0.55, -0.168], [0.62, -0.186], [0.68, -0.21], [0.725, -0.262], [0.761, -0.349]],
    wide: [0.1, 0.098, 0.088, 0.074, 0.058, 0.04, 0.023, 0.0],
    lowerTop: [[0.2, -0.215], [0.35, -0.17], [0.46, -0.15], [0.56, -0.158], [0.64, -0.183]],
    lowerBottom: [[0.2, -0.29], [0.35, -0.27], [0.46, -0.255], [0.56, -0.238], [0.64, -0.2]],
  },
  wingRoot: 0.2, // at the sides of its broad body
  wingArch: 0.06,
  tailClose: 0.6,
  // Reaching out to strike, its leg below its belly feathers is about a third
  // of its length: long legs, and short, stout toes.
  leg: { hip: [-0.14, -0.1], hipY: 0.08, holds: 0.44, length: 0.4, toe: 0.15, claw: 0.065, thick: 0.022 },
  tuckedFeet: [-0.2, 0.015],
};

// The falcon, a peregrine, measured from photographs of real ones, not drawn
// from memory: its outline from one seen from straight below, the lie and
// depth of its body from one flying past, its head from a close portrait from
// the side and one from the front. A unit is about 33 cm, which puts its span
// at 102 cm and its length at 46, as measured birds have. Its body is a smooth
// wedge, deep and heavy at the chest; its wings are broad at the arm and
// narrow to a point, whose outer feathers part a little; its tail is of middling
// length, its corners rounded off.
export const FALCON: Shape = {
  body: [
    // (its head is `face`)
    [0.3, 0.118, 0.1, 0.134, 0.0], // its neck, short and thick
    [0.2, 0.152, 0.116, 0.158, 0.0],
    [0.1, 0.17, 0.122, 0.17, 0.0], // a deep chest over its keel
    [0.0, 0.17, 0.116, 0.165, 0.0],
    [-0.12, 0.152, 0.1, 0.143, 0.0],
    [-0.24, 0.125, 0.076, 0.107, 0.0],
    [-0.36, 0.1, 0.053, 0.08, 0.0], // its coverts, running smoothly into its tail
    [-0.48, 0.076, 0.034, 0.053, 0.004],
    [-0.58, 0.048, 0.018, 0.027, 0.008],
    [-0.66, 0.0, 0.0, 0.0, 0.011],
  ],
  keel: [0.5, 0.6],
  wingLead: [
    [0.06, 0.345],
    [0.17, 0.368],
    [0.245, 0.37],
    [0.39, 0.381],
    [0.54, 0.399],
    [0.65, 0.395], // the wrist
    [0.76, 0.381],
    [0.87, 0.336],
    [0.985, 0.288],
    [1.095, 0.251],
    [1.21, 0.21],
    [1.34, 0.167],
  ],
  wingTrail: [
    [0.06, -0.18],
    [0.17, -0.185],
    [0.264, -0.185],
    [0.357, -0.182],
    [0.467, -0.163],
    [0.58, -0.148],
    [0.69, -0.14],
    [0.8, -0.126],
    [0.91, -0.121],
    [1.08, -0.118],
    [1.17, -0.105],
    [1.28, -0.08],
    [1.34, -0.055],
  ],
  // As close as its feathers are: closer in the arm than in the hand, about this between.
  serrate: { from: 0.2, every: 0.08, depth: 0.018, round: true },
  layers: { coverts: 0.006, quills: 0.003 },
  wingThick: [[0.06, 0.045], [0.16, 0.076], [0.3, 0.07], [0.42, 0.058], [0.65, 0.044], [0.95, 0.026], [1.2, 0.014], [1.34, 0.0]],
  wingEnd: 1.34,
  // The point of its wing: the second feather the longest, the first hardly
  // shorter, each narrow at its end, and stiff.
  fingers: [
    [[0.205, 1.22], [0.135, 1.22], [0.122, 1.49], [0.086, 1.49], [0.106, 1.54]],
    [[0.15, 1.22], [0.078, 1.22], [0.083, 1.502], [0.043, 1.5], [0.055, 1.553]],
    [[0.093, 1.22], [0.018, 1.22], [0.034, 1.448], [-0.011, 1.445], [0.004, 1.495]],
    [[0.035, 1.22], [-0.045, 1.22], [0.002, 1.392], [-0.045, 1.388], [-0.03, 1.439]],
    [[-0.02, 1.22], [-0.1, 1.22], [-0.03, 1.318], [-0.077, 1.314], [-0.06, 1.362]],
  ],
  bend: 0.04,
  tailFront: [
    [0, -0.25],
    [0.09, -0.25],
    [0.12, -0.4],
    [0.2, -0.725],
  ],
  // Its feathers' ends, no two quite level.
  tailEnd: [
    [0, -0.82],
    [0.034, -0.811],
    [0.07, -0.813],
    [0.103, -0.795],
    [0.137, -0.79],
    [0.168, -0.764],
    [0.2, -0.725],
  ],
  tailHalf: 0.2,
  tailRoot: -0.28,
  tailLength: 0.54,
  tailFan: 0.15,
  // Its crown low and long, nearly flat over its eye, falling steeply to its
  // cere; its eye large, under a jutting brow; its beak short, set below the
  // middle of its eye, curving from its root, with a tooth behind its hook.
  face: {
    x: 0.45, z: 0.03, size: 0.165,
    rings: [
      [0.56, 0.0, -0.1, -0.1], // inside its beak
      [0.545, 0.08, -0.04, -0.28],
      [0.515, 0.125, 0.0, -0.36],
      [0.45, 0.172, 0.076, -0.42],
      [0.35, 0.235, 0.152, -0.475],
      [0.248, 0.3, 0.187, -0.51],
      [0.128, 0.358, 0.211, -0.54],
      [0.0, 0.395, 0.223, -0.58],
      [-0.23, 0.44, 0.232, -0.65],
      [-0.4, 0.47, 0.25, -0.72],
      [-0.55, 0.51, 0.29, -0.785],
    ],
    brow: 0.04,
    shelf: [[0.33, 0.065], [0.2, 0.09], [0.07, 0.108], [-0.06, 0.112], [-0.2, 0.095]],
    shelfThick: 0.038,
    eye: 0.119,
    culmen: [[0.46, 0.03], [0.55, -0.025], [0.635, -0.078], [0.703, -0.132], [0.746, -0.197], [0.768, -0.277], [0.763, -0.355], [0.72, -0.429]],
    edge: [[0.3, -0.222], [0.42, -0.219], [0.5, -0.219], [0.57, -0.232], [0.625, -0.275], [0.688, -0.332], [0.7, -0.364], [0.718, -0.428]],
    wide: [0.165, 0.155, 0.135, 0.11, 0.083, 0.057, 0.032, 0.0],
    lowerTop: [[0.3, -0.19], [0.42, -0.185], [0.53, -0.19], [0.61, -0.232], [0.688, -0.315]], // shut up inside the upper half
    lowerBottom: [[0.3, -0.33], [0.43, -0.338], [0.52, -0.362], [0.61, -0.368], [0.688, -0.336]],
  },
  // A falcon's legs are short for its size, its toes long and slender.
  wingRoot: 0.15,
  wingArch: 0.05,
  tailClose: 0.6,
  leg: { hip: [-0.07, -0.08], hipY: 0.055, holds: 0.32, length: 0.26, toe: 0.15, claw: 0.055, thick: 0.017 },
  tuckedFeet: [-0.05, -0.012],
};

// The goshawk, measured from photographs of real ones, not drawn from memory:
// its outline from one seen from straight below, its head from a close
// portrait from the side and another from the front, the depth of its body
// from one flying past. A unit is about 34.5 cm, which puts its span at a
// metre and its tail at 23 cm, as measured birds have. Its wings are short,
// bulging behind the arm and narrowing to the hand, with six slender fingers;
// its tail is long, held nearly closed, its end round.
export const GOSHAWK: Shape = {
  body: [
    // (its head is `face`)
    [0.2, 0.106, 0.088, 0.116, -0.01], // its neck, thick, no narrower than its head
    [0.12, 0.138, 0.098, 0.124, -0.012], // a deep chest over its keel
    [0.0, 0.15, 0.092, 0.116, -0.01],
    [-0.1, 0.142, 0.08, 0.105, -0.006],
    [-0.22, 0.126, 0.066, 0.087, -0.002],
    [-0.34, 0.108, 0.05, 0.067, 0.0], // its belly runs smoothly into its tail
    [-0.46, 0.084, 0.033, 0.045, 0.005], // its coverts, long and loose under the tail
    [-0.56, 0.054, 0.02, 0.027, 0.009],
    [-0.65, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.55, 0.7],
  wingLead: [
    [0.08, 0.232],
    [0.15, 0.238],
    [0.3, 0.243],
    [0.42, 0.252],
    [0.53, 0.266],
    [0.64, 0.28], // the wrist, a soft bend
    [0.75, 0.277],
    [0.87, 0.262],
    [1.0, 0.241],
    [1.1, 0.224],
    [1.2, 0.16],
  ],
  wingTrail: [
    [0.08, -0.24],
    [0.15, -0.25],
    [0.25, -0.264],
    [0.35, -0.27],
    [0.45, -0.268],
    [0.6, -0.257],
    [0.7, -0.246],
    [0.8, -0.224],
    [0.9, -0.194],
    [1.0, -0.17],
    [1.1, -0.15],
    [1.2, -0.13],
  ],
  // As close as its feathers are: thirteen in the arm, and the hand's inner four.
  serrate: { from: 0.2, every: 0.0575, depth: 0.014, round: true },
  layers: { coverts: 0.006, quills: 0.0025 },
  wingThick: [[0.08, 0.035], [0.16, 0.062], [0.3, 0.058], [0.42, 0.047], [0.64, 0.036], [0.95, 0.022], [1.14, 0.014], [1.2, 0.0]],
  wingEnd: 1.2,
  // The front one short, the third and fourth the longest.
  fingers: [
    [[0.228, 1.100], [0.152, 1.100], [0.231, 1.166], [0.178, 1.177], [0.220, 1.250]],
    [[0.167, 1.100], [0.091, 1.100], [0.172, 1.284], [0.118, 1.289], [0.155, 1.396]],
    [[0.106, 1.100], [0.030, 1.100], [0.088, 1.352], [0.034, 1.350], [0.058, 1.461]],
    [[0.045, 1.100], [-0.031, 1.100], [0.017, 1.347], [-0.037, 1.343], [-0.017, 1.455]],
    [[-0.016, 1.100], [-0.092, 1.100], [-0.051, 1.318], [-0.105, 1.312], [-0.090, 1.424]],
    [[-0.077, 1.100], [-0.153, 1.100], [-0.094, 1.226], [-0.148, 1.224], [-0.126, 1.335]],
  ],
  tailFront: [
    [0, -0.25],
    [0.1, -0.25],
    [0.12, -0.4],
    [0.15, -0.84],
  ],
  // Its feathers' ends, no two quite level.
  tailEnd: [
    [0, -0.93],
    [0.028, -0.921],
    [0.055, -0.925],
    [0.08, -0.906],
    [0.103, -0.905],
    [0.125, -0.879],
    [0.15, -0.84],
  ],
  tailHalf: 0.15,
  tailRoot: -0.26,
  tailLength: 0.67,
  // A long crown, flat behind and sloping straight down to its beak; a deep
  // throat; the beak short and deep, bent down from its root, its hook well
  // below its chin; the eye large, under a hard ridge.
  face: {
    x: 0.333, z: 0.005, size: 0.165,
    rings: [
      [0.56, 0.0, -0.13, -0.13], // inside its beak
      [0.545, 0.075, -0.045, -0.3],
      [0.515, 0.115, 0.045, -0.41],
      [0.468, 0.155, 0.123, -0.46],
      [0.368, 0.215, 0.213, -0.505],
      [0.248, 0.3, 0.287, -0.535],
      [0.128, 0.365, 0.33, -0.56],
      [0.0, 0.415, 0.355, -0.6],
      [-0.23, 0.465, 0.38, -0.665],
      [-0.4, 0.49, 0.385, -0.7],
      [-0.55, 0.51, 0.395, -0.73],
    ],
    brow: 0.04,
    shelf: [[0.34, 0.03], [0.2, 0.075], [0.07, 0.115], [-0.05, 0.13], [-0.2, 0.115]],
    shelfThick: 0.045,
    eye: 0.122,
    culmen: [[0.46, 0.0], [0.55, -0.055], [0.61, -0.15], [0.668, -0.24], [0.703, -0.345], [0.7, -0.46], [0.66, -0.545], [0.593, -0.618]],
    edge: [[0.3, -0.325], [0.42, -0.35], [0.5, -0.385], [0.555, -0.405], [0.588, -0.43], [0.598, -0.475], [0.596, -0.54], [0.59, -0.617]],
    wide: [0.17, 0.16, 0.14, 0.112, 0.083, 0.057, 0.032, 0.0],
    lowerTop: [[0.3, -0.322], [0.42, -0.345], [0.5, -0.379], [0.555, -0.4], [0.588, -0.428]],
    lowerBottom: [[0.3, -0.45], [0.42, -0.472], [0.5, -0.49], [0.555, -0.508], [0.592, -0.5]],
  },
  wingRoot: 0.15,
  wingArch: 0.06,
  tailClose: 0.6,
  // Its shin 8 cm, thick; its toes long, and the claw behind, 3 cm, the
  // largest any hawk of its size has.
  leg: { hip: [-0.1, -0.08], hipY: 0.065, holds: 0.4, length: 0.36, toe: 0.15, claw: 0.075, thick: 0.02 },
  tuckedFeet: [-0.14, 0.035],
};

// The hobby (Falco subbuteo), measured from photographs of real ones, not
// drawn from memory: its outline from one seen from straight below, the depth
// of its body from one flying past, its head from a close portrait of one in
// the hand and another from the front. A unit is about 25.5 cm, which puts its
// span at 79 cm and its length at 33, the middle of what is published. The one
// its outline is from had its wings half closed, so its hand was opened to that
// span, its wings as broad and as swept as they were. Its wings are long, narrow and
// swept, its two outer feathers about as long as each other; its tail is plain
// and held nearly closed.
export const HOBBY: Shape = {
  body: [
    // (its head is `face`)
    [0.3, 0.102, 0.086, 0.118, 0.0],
    [0.2, 0.122, 0.1, 0.137, 0.0],
    [0.1, 0.132, 0.105, 0.142, 0.0], // deepest just behind the front of its wings
    [0.0, 0.13, 0.1, 0.136, 0.0],
    [-0.12, 0.114, 0.085, 0.116, 0.0],
    [-0.24, 0.092, 0.063, 0.087, 0.0],
    [-0.36, 0.069, 0.041, 0.06, 0.0], // the coverts beneath its tail, half as long as it
    [-0.46, 0.047, 0.024, 0.037, 0.003],
    [-0.54, 0.026, 0.012, 0.019, 0.007],
    [-0.6, 0.0, 0.0, 0.0, 0.009],
  ],
  keel: [0.45, 0.55],
  wingLead: [
    [0.06, 0.31],
    [0.225, 0.327],
    [0.34, 0.345],
    [0.46, 0.374],
    [0.58, 0.392],
    [0.66, 0.394], // the wrist
    [0.75, 0.38],
    [0.85, 0.346],
    [1.03, 0.292],
    [1.14, 0.25],
    [1.22, 0.218],
    [1.34, 0.16],
  ],
  wingTrail: [
    [0.06, -0.185],
    [0.125, -0.177],
    [0.24, -0.157],
    [0.36, -0.135],
    [0.5, -0.117],
    [0.63, -0.1],
    [0.79, -0.082],
    [0.985, -0.087],
    [1.17, -0.088],
    [1.286, -0.062],
    [1.34, -0.045],
  ],
  serrate: { from: 0.2, every: 0.074, depth: 0.017, round: true },
  layers: { coverts: 0.005, quills: 0.0026 },
  wingThick: [[0.06, 0.04], [0.16, 0.064], [0.3, 0.058], [0.42, 0.05], [0.65, 0.038], [0.95, 0.023], [1.2, 0.013], [1.34, 0.0]],
  wingEnd: 1.34,
  // The point of its wing: its feathers lie closed on each other nearly to
  // their ends, each a step shorter than the one before it.
  fingers: [
    [[0.214, 1.22], [0.14, 1.22], [0.07, 1.5], [0.015, 1.5], [0.04, 1.545]],
    [[0.162, 1.22], [0.08, 1.22], [0.034, 1.5], [-0.03, 1.498], [-0.005, 1.551]],
    [[0.102, 1.22], [0.02, 1.22], [0.022, 1.44], [-0.056, 1.437], [-0.027, 1.495]],
    [[0.043, 1.22], [-0.036, 1.22], [0.012, 1.36], [-0.068, 1.356], [-0.038, 1.415]],
    [[-0.016, 1.22], [-0.082, 1.22], [-0.015, 1.27], [-0.082, 1.267], [-0.055, 1.33]],
  ],
  bend: 0.035,
  tailFront: [
    [0, -0.21],
    [0.07, -0.21],
    [0.092, -0.34],
    [0.15, -0.66],
  ],
  // Its feathers' ends, no two quite level.
  tailEnd: [
    [0, -0.735],
    [0.026, -0.728],
    [0.052, -0.73],
    [0.077, -0.717],
    [0.102, -0.712],
    [0.127, -0.692],
    [0.15, -0.66],
  ],
  tailHalf: 0.15,
  tailRoot: -0.25,
  tailLength: 0.485,
  tailFan: 0.15,
  // Its crown high and round, highest behind its eye, its forehead steep; its
  // eye large in a small face; its beak short and deep, hooked from its root.
  face: {
    x: 0.46, z: 0.02, size: 0.153,
    rings: [
      [0.53, 0.0, -0.09, -0.09], // inside its beak
      [0.52, 0.075, -0.015, -0.3],
      [0.485, 0.125, 0.045, -0.39],
      [0.41, 0.18, 0.13, -0.45],
      [0.33, 0.24, 0.195, -0.5],
      [0.235, 0.305, 0.25, -0.56],
      [0.12, 0.365, 0.3, -0.615],
      [0.0, 0.41, 0.332, -0.66],
      [-0.23, 0.465, 0.357, -0.715],
      [-0.4, 0.495, 0.363, -0.745],
      [-0.55, 0.525, 0.36, -0.77],
    ],
    brow: 0.025,
    shelf: [[0.33, 0.075], [0.2, 0.11], [0.07, 0.127], [-0.06, 0.125], [-0.2, 0.1]],
    shelfThick: 0.03,
    eye: 0.122,
    culmen: [[0.44, 0.02], [0.5, -0.06], [0.564, -0.127], [0.615, -0.2], [0.646, -0.305], [0.65, -0.38], [0.628, -0.455], [0.585, -0.514]],
    edge: [[0.28, -0.282], [0.4, -0.316], [0.48, -0.34], [0.525, -0.362], [0.55, -0.4], [0.57, -0.425], [0.582, -0.46], [0.584, -0.513]],
    wide: [0.16, 0.15, 0.132, 0.108, 0.08, 0.055, 0.03, 0.0],
    lowerTop: [[0.28, -0.25], [0.38, -0.28], [0.45, -0.3], [0.52, -0.335], [0.55, -0.385]], // shut up inside the upper half
    lowerBottom: [[0.28, -0.39], [0.38, -0.408], [0.45, -0.418], [0.52, -0.432], [0.55, -0.412]],
  },
  wingRoot: 0.13,
  wingArch: 0.05,
  tailClose: 0.6,
  // Its legs are short and thin, its toes long and slender.
  leg: { hip: [-0.07, -0.065], hipY: 0.045, holds: 0.3, length: 0.24, toe: 0.14, claw: 0.045, thick: 0.014 },
  tuckedFeet: [-0.06, 0.045],
};

// The merlin (Falco columbarius), measured from photographs of real ones, not
// drawn from memory: its outline from two in flight, one with its wings nearly
// straight out and one with them swept, its body and head from a portrait of
// one side-on and another from the front. A unit is about 21 cm, which puts its
// span at 60 cm and its length at 28, the middle of what is published. It is
// the smallest falcon here: compact, its breast full, its wings short and broad
// at the arm, its second and third outer feathers the longest, its tail long
// beside them; its head large for its size.
export const MERLIN: Shape = {
  body: [
    // (its head is `face`)
    [0.3, 0.115, 0.095, 0.135, 0.0],
    [0.2, 0.129, 0.104, 0.146, 0.0],
    [0.1, 0.135, 0.105, 0.145, 0.0],
    [0.0, 0.13, 0.1, 0.137, 0.0],
    [-0.09, 0.121, 0.09, 0.124, 0.0],
    [-0.18, 0.108, 0.076, 0.106, 0.0],
    [-0.27, 0.09, 0.058, 0.083, 0.0],
    [-0.365, 0.072, 0.04, 0.06, 0.0], // the coverts beneath its tail
    [-0.46, 0.05, 0.024, 0.038, 0.003],
    [-0.54, 0.027, 0.012, 0.019, 0.007],
    [-0.6, 0.0, 0.0, 0.0, 0.009],
  ],
  keel: [0.45, 0.55],
  wingLead: [
    [0.06, 0.285],
    [0.2, 0.3],
    [0.35, 0.32],
    [0.49, 0.335], // the wrist
    [0.6, 0.32],
    [0.64, 0.303],
    [0.74, 0.267],
    [0.836, 0.247],
    [0.933, 0.226],
    [1.03, 0.201],
    [1.127, 0.177],
    [1.2, 0.13],
  ],
  wingTrail: [
    [0.06, -0.2],
    [0.158, -0.19],
    [0.255, -0.185],
    [0.35, -0.17],
    [0.448, -0.157],
    [0.545, -0.153],
    [0.64, -0.145],
    [0.74, -0.152],
    [0.836, -0.155],
    [0.933, -0.145],
    [1.03, -0.14],
    [1.127, -0.116],
    [1.2, -0.05],
  ],
  serrate: { from: 0.2, every: 0.072, depth: 0.017, round: true },
  layers: { coverts: 0.005, quills: 0.0026 },
  wingThick: [[0.06, 0.04], [0.15, 0.066], [0.28, 0.06], [0.39, 0.051], [0.58, 0.039], [0.85, 0.024], [1.08, 0.013], [1.2, 0.0]],
  wingEnd: 1.2,
  // The point of its wing: the second and third feathers the longest, the
  // first a little shorter, the rest in steps.
  fingers: [
    [[0.186, 1.08], [0.112, 1.08], [0.158, 1.29], [0.108, 1.285], [0.14, 1.345]],
    [[0.128, 1.08], [0.05, 1.08], [0.104, 1.37], [0.046, 1.365], [0.079, 1.43]],
    [[0.066, 1.08], [-0.012, 1.08], [0.04, 1.36], [-0.024, 1.355], [0.001, 1.424]],
    [[0.004, 1.08], [-0.066, 1.08], [-0.006, 1.265], [-0.075, 1.262], [-0.038, 1.325]],
    [[-0.055, 1.08], [-0.125, 1.08], [-0.05, 1.185], [-0.122, 1.18], [-0.079, 1.236]],
  ],
  bend: 0.035,
  tailFront: [
    [0, -0.21],
    [0.072, -0.21],
    [0.092, -0.34],
    [0.15, -0.7],
  ],
  // Its feathers' ends, no two quite level.
  tailEnd: [
    [0, -0.77],
    [0.026, -0.766],
    [0.052, -0.769],
    [0.077, -0.757],
    [0.102, -0.751],
    [0.127, -0.731],
    [0.15, -0.7],
  ],
  tailHalf: 0.15,
  tailRoot: -0.25,
  tailLength: 0.52,
  tailFan: 0.15,
  // Its crown round, its forehead steep, its eye large, its beak short, deep
  // and hooked from its root.
  face: {
    x: 0.45, z: 0.015, size: 0.172,
    rings: [
      [0.53, 0.0, -0.07, -0.07], // inside its beak
      [0.52, 0.075, 0.0, -0.27],
      [0.485, 0.125, 0.07, -0.345],
      [0.41, 0.18, 0.165, -0.4],
      [0.33, 0.24, 0.235, -0.49],
      [0.235, 0.305, 0.295, -0.555],
      [0.12, 0.365, 0.34, -0.61],
      [0.0, 0.415, 0.367, -0.655],
      [-0.23, 0.47, 0.39, -0.715],
      [-0.4, 0.5, 0.388, -0.745],
      [-0.55, 0.53, 0.375, -0.77],
    ],
    brow: 0.025,
    shelf: [[0.33, 0.075], [0.2, 0.11], [0.07, 0.127], [-0.06, 0.125], [-0.2, 0.1]],
    shelfThick: 0.03,
    eye: 0.125,
    culmen: [[0.44, 0.02], [0.51, -0.06], [0.565, -0.125], [0.615, -0.185], [0.645, -0.25], [0.652, -0.31], [0.643, -0.39], [0.62, -0.453]],
    edge: [[0.28, -0.22], [0.38, -0.247], [0.46, -0.271], [0.53, -0.3], [0.568, -0.328], [0.595, -0.342], [0.607, -0.385], [0.619, -0.452]],
    wide: [0.16, 0.15, 0.132, 0.108, 0.08, 0.055, 0.03, 0.0],
    lowerTop: [[0.28, -0.19], [0.38, -0.215], [0.46, -0.24], [0.54, -0.28], [0.59, -0.33]], // shut up inside the upper half
    lowerBottom: [[0.28, -0.3], [0.38, -0.34], [0.46, -0.373], [0.54, -0.393], [0.59, -0.386]],
  },
  wingRoot: 0.13,
  wingArch: 0.05,
  tailClose: 0.6,
  // Its legs are thin, its toes long and slender.
  leg: { hip: [-0.07, -0.065], hipY: 0.045, holds: 0.3, length: 0.28, toe: 0.14, claw: 0.045, thick: 0.015 },
  tuckedFeet: [-0.06, 0.045],
};

// The sparrowhawk (Accipiter nisus), an adult male, measured from photographs
// of real ones, not drawn from memory: its outline from one seen from straight
// below, the depth of its body from one flying past, its head from a true
// profile and another from the front. A unit is about 21.6 cm, which puts its
// span at 61 cm and its length at 32, as measured males have. It is the
// goshawk's build made small and slight: its wings short, broad and blunt, with
// six fingers, its tail longer still beside them, with a square end; its head
// small and round, its eye very large, its beak short; its legs long and thin.
export const SPARROWHAWK: Shape = {
  body: [
    // (its head is `face`)
    [0.2, 0.106, 0.09, 0.115, -0.005],
    [0.12, 0.132, 0.104, 0.138, -0.005], // deepest at its chest
    [0.03, 0.148, 0.104, 0.142, -0.005],
    [-0.08, 0.146, 0.1, 0.136, -0.004],
    [-0.2, 0.128, 0.088, 0.122, 0.0],
    [-0.31, 0.102, 0.064, 0.09, 0.002],
    [-0.42, 0.076, 0.042, 0.06, 0.005], // its coverts, long and white under the tail
    [-0.54, 0.048, 0.022, 0.032, 0.009],
    [-0.64, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.45, 0.6],
  wingLead: [
    [0.08, 0.228],
    [0.144, 0.233],
    [0.317, 0.257],
    [0.46, 0.275],
    [0.576, 0.301],
    [0.72, 0.319],
    [0.88, 0.31],
    [1, 0.301],
    [1.1, 0.234],
  ],
  wingTrail: [
    [0.08, -0.262],
    [0.187, -0.282],
    [0.317, -0.307],
    [0.46, -0.33],
    [0.605, -0.334],
    [0.75, -0.29],
    [0.893, -0.241],
    [1, -0.189],
    [1.1, -0.146],
  ],
  serrate: { from: 0.2, every: 0.06, depth: 0.016, round: true },
  layers: { coverts: 0.006, quills: 0.0026 },
  wingThick: [[0.08, 0.035], [0.16, 0.062], [0.3, 0.057], [0.45, 0.047], [0.7, 0.034], [0.9, 0.021], [1.04, 0.014], [1.1, 0.0]],
  wingEnd: 1.1,
  // The front one much the shortest, the fourth the longest.
  fingers: [
    [[0.292, 1], [0.209, 1], [0.309, 1.075], [0.249, 1.079], [0.308, 1.15]],
    [[0.213, 1], [0.131, 1], [0.24, 1.21], [0.18, 1.214], [0.229, 1.31]],
    [[0.135, 1], [0.052, 1], [0.145, 1.31], [0.085, 1.314], [0.122, 1.41]],
    [[0.056, 1], [-0.027, 1], [0.042, 1.327], [-0.018, 1.331], [0.012, 1.427]],
    [[-0.023, 1], [-0.105, 1], [-0.054, 1.287], [-0.114, 1.291], [-0.09, 1.387]],
    [[-0.101, 1], [-0.184, 1], [-0.12, 1.195], [-0.18, 1.199], [-0.154, 1.295]],
  ],
  tailFront: [
    [0, -0.24],
    [0.1, -0.24],
    [0.118, -0.4],
    [0.15, -1.0],
  ],
  // Its feathers' ends, no two quite level: square, the corners hardly rounded.
  tailEnd: [
    [0, -1.022],
    [0.028, -1.029],
    [0.055, -1.024],
    [0.08, -1.031],
    [0.103, -1.025],
    [0.127, -1.022],
    [0.15, -1.0],
  ],
  tailHalf: 0.15,
  tailRoot: -0.26,
  tailLength: 0.77,
  // Its crown low and round, its forehead running down steeply to a short,
  // small, hooked beak; its eye very large, under a slight ridge.
  face: {
    x: 0.327, z: 0.025, size: 0.155,
    rings: [
      [0.53, 0.0, -0.1, -0.1], // inside its beak
      [0.51, 0.075, -0.03, -0.27],
      [0.47, 0.125, 0.055, -0.33],
      [0.42, 0.17, 0.12, -0.37],
      [0.35, 0.225, 0.18, -0.43],
      [0.25, 0.295, 0.235, -0.49],
      [0.13, 0.355, 0.278, -0.54],
      [0.0, 0.405, 0.302, -0.59],
      [-0.2, 0.465, 0.315, -0.665],
      [-0.4, 0.515, 0.316, -0.735],
      [-0.55, 0.56, 0.318, -0.785],
    ],
    brow: 0.022,
    shelf: [[0.31, 0.055], [0.19, 0.1], [0.07, 0.137], [-0.05, 0.145], [-0.18, 0.12]],
    shelfThick: 0.03,
    eye: 0.145,
    culmen: [[0.44, 0.03], [0.517, -0.01], [0.562, -0.084], [0.617, -0.151], [0.648, -0.223], [0.662, -0.3], [0.654, -0.36], [0.627, -0.413]],
    edge: [[0.28, -0.215], [0.38, -0.225], [0.45, -0.254], [0.519, -0.276], [0.565, -0.297], [0.592, -0.318], [0.612, -0.355], [0.626, -0.412]],
    wide: [0.155, 0.145, 0.127, 0.102, 0.076, 0.052, 0.029, 0.0],
    lowerTop: [[0.28, -0.19], [0.38, -0.2], [0.46, -0.235], [0.53, -0.265], [0.58, -0.3]], // shut up inside the upper half
    lowerBottom: [[0.28, -0.285], [0.38, -0.31], [0.46, -0.327], [0.53, -0.337], [0.585, -0.333]],
  },
  wingRoot: 0.15,
  wingArch: 0.06,
  tailClose: 0.6,
  // Its legs long and thin as knitting needles, its middle toe very long.
  leg: { hip: [-0.09, -0.08], hipY: 0.055, holds: 0.42, length: 0.42, toe: 0.165, claw: 0.05, thick: 0.013 },
  tuckedFeet: [-0.09, 0.025],
};

// The golden eagle (Aquila chrysaetos), an adult, measured from photographs of
// real ones, not drawn from memory: its outline from one seen from straight
// below, the depth of its body from others flying past, its head from a true
// profile and others from the front. A unit is about 72 cm, which puts its span
// at 2.1 m and its length at 89 cm, as measured birds have. Its wings are long
// and broad, narrower at the body than in the middle, with seven long, deeply
// parted fingers; its tail broad; its head small beside them, long and flat, its
// beak big, deep and hooked; its legs feathered down to its toes.
export const EAGLE: Shape = {
  body: [
    // (its head is `face`)
    [0.25, 0.092, 0.07, 0.092, -0.002],
    [0.18, 0.128, 0.09, 0.122, -0.004],
    [0.09, 0.16, 0.105, 0.15, -0.005], // deepest at its chest
    [-0.02, 0.172, 0.108, 0.158, -0.005],
    [-0.14, 0.162, 0.1, 0.145, -0.003],
    [-0.26, 0.148, 0.082, 0.118, 0.0],
    [-0.36, 0.126, 0.058, 0.086, 0.004],
    [-0.46, 0.092, 0.036, 0.054, 0.008], // its coverts, long under the tail
    [-0.56, 0.052, 0.02, 0.03, 0.011],
    [-0.64, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.5, 0.6],
  wingLead: [
    [0.09, 0.262],
    [0.17, 0.243],
    [0.3, 0.232],
    [0.42, 0.233],
    [0.54, 0.243],
    [0.66, 0.268],
    [0.78, 0.29],
    [0.9, 0.31],
    [1, 0.328],
    [1.06, 0.328],
    [1.1, 0.29],
  ],
  wingTrail: [
    [0.09, -0.24],
    [0.17, -0.262],
    [0.27, -0.285],
    [0.4, -0.302],
    [0.52, -0.313],
    [0.64, -0.316],
    [0.75, -0.3],
    [0.86, -0.268],
    [0.96, -0.225],
    [1.05, -0.185],
    [1.1, -0.14],
  ],
  serrate: { from: 0.2, every: 0.057, depth: 0.02, round: true },
  layers: { coverts: 0.006, quills: 0.003 },
  wingThick: [[0.09, 0.04], [0.18, 0.068], [0.3, 0.062], [0.45, 0.052], [0.7, 0.038], [0.95, 0.024], [1.05, 0.015], [1.1, 0.0]],
  wingEnd: 1.1,
  // The front one short, the fourth and fifth the longest.
  fingers: [
    [[0.318, 0.98], [0.244, 0.98], [0.333, 1.121], [0.279, 1.125], [0.322, 1.215]],
    [[0.248, 0.98], [0.173, 0.98], [0.263, 1.245], [0.209, 1.249], [0.245, 1.345]],
    [[0.177, 0.98], [0.103, 0.98], [0.181, 1.32], [0.127, 1.324], [0.158, 1.42]],
    [[0.107, 0.98], [0.032, 0.98], [0.094, 1.352], [0.04, 1.356], [0.066, 1.452]],
    [[0.036, 0.98], [-0.038, 0.98], [0.009, 1.35], [-0.045, 1.354], [-0.022, 1.45]],
    [[-0.034, 0.98], [-0.109, 0.98], [-0.06, 1.275], [-0.114, 1.279], [-0.092, 1.375]],
    [[-0.105, 0.98], [-0.179, 0.98], [-0.107, 1.145], [-0.161, 1.149], [-0.128, 1.255]],
  ],
  bend: 0.12,
  // Half open, as it soars.
  tailFront: [
    [0, -0.28],
    [0.1, -0.28],
    [0.125, -0.38],
    [0.25, -0.67],
  ],
  // Its feathers' ends, round, no two quite level.
  tailEnd: [
    [0, -0.778],
    [0.02, -0.766],
    [0.045, -0.776],
    [0.07, -0.757],
    [0.095, -0.765],
    [0.12, -0.741],
    [0.145, -0.748],
    [0.17, -0.719],
    [0.195, -0.724],
    [0.22, -0.692],
    [0.25, -0.67],
  ],
  tailHalf: 0.25,
  tailRoot: -0.28,
  tailLength: 0.495,
  tailFan: -0.1,
  // Its crown long and flat, its brow a hard ledge over its eye, its beak long
  // and deep from its root, curving over into a long hook.
  face: {
    x: 0.365, z: 0.012, size: 0.137,
    rings: [
      [0.5, 0.0, -0.01, -0.01], // inside its beak
      [0.47, 0.07, 0.085, -0.13],
      [0.42, 0.11, 0.14, -0.15],
      [0.35, 0.155, 0.196, -0.18],
      [0.25, 0.215, 0.275, -0.245],
      [0.13, 0.27, 0.328, -0.33],
      [0.0, 0.318, 0.352, -0.41],
      [-0.2, 0.38, 0.362, -0.49],
      [-0.4, 0.44, 0.362, -0.55],
      [-0.55, 0.5, 0.362, -0.6],
    ],
    brow: 0.035,
    shelf: [[0.25, 0.105], [0.16, 0.095], [0.05, 0.078], [-0.06, 0.058], [-0.18, 0.02]],
    shelfThick: 0.036,
    eye: 0.093,
    culmen: [[0.33, 0.185], [0.46, 0.142], [0.555, 0.088], [0.632, 0.02], [0.68, -0.065], [0.698, -0.14], [0.687, -0.205], [0.641, -0.27]],
    edge: [[0.2, -0.122], [0.33, -0.095], [0.45, -0.1], [0.53, -0.118], [0.583, -0.122], [0.61, -0.143], [0.627, -0.19], [0.637, -0.267]],
    wide: [0.15, 0.142, 0.122, 0.098, 0.073, 0.052, 0.029, 0.0],
    lowerTop: [[0.2, -0.1], [0.34, -0.08], [0.45, -0.085], [0.53, -0.1], [0.59, -0.125]], // shut up inside the upper half
    lowerBottom: [[0.2, -0.17], [0.34, -0.172], [0.45, -0.177], [0.53, -0.177], [0.595, -0.155]],
  },
  wingRoot: 0.14,
  wingArch: 0.05,
  tailClose: 0.6,
  // Its legs strong and feathered to the toes, its claws long.
  leg: { hip: [-0.1, -0.08], hipY: 0.06, holds: 0.34, length: 0.3, toe: 0.11, claw: 0.065, thick: 0.02 },
  tuckedFeet: [0.01, 0.02],
};

// The white-tailed eagle (Haliaeetus albicilla), an adult, measured from photographs
// of real ones: its outline from two seen from below, its head from two profiles.
// A unit is about 76 cm: 2.25 m of span and 93 cm of length, within what is
// published. Its wings are the broadest of all, as deep at the hand as at the arm,
// its head and huge deep beak reach far out before them, its tail is a short wedge.
export const SEA_EAGLE: Shape = {
  body: [
    // (its head is `face`)
    [0.33, 0.092, 0.07, 0.09, 0.0],
    [0.25, 0.115, 0.082, 0.108, -0.002],
    [0.16, 0.145, 0.098, 0.135, -0.004],
    [0.07, 0.168, 0.108, 0.156, -0.005], // deepest at its chest
    [-0.04, 0.174, 0.11, 0.16, -0.005],
    [-0.16, 0.162, 0.1, 0.145, -0.003],
    [-0.27, 0.142, 0.08, 0.116, 0.0],
    [-0.36, 0.114, 0.054, 0.082, 0.004],
    [-0.44, 0.076, 0.032, 0.048, 0.008],
    [-0.5, 0.042, 0.018, 0.026, 0.011],
    [-0.54, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.5, 0.6],
  wingLead: [[0.09, 0.285], [0.17, 0.262], [0.3, 0.255], [0.42, 0.262], [0.54, 0.28], [0.66, 0.305], [0.78, 0.325], [0.9, 0.337], [1, 0.34], [1.06, 0.332], [1.1, 0.295]],
  wingTrail: [[0.09, -0.28], [0.17, -0.3], [0.27, -0.32], [0.4, -0.335], [0.52, -0.343], [0.64, -0.342], [0.75, -0.328], [0.86, -0.3], [0.96, -0.258], [1.05, -0.21], [1.1, -0.165]],
  serrate: { from: 0.2, every: 0.057, depth: 0.02, round: true },
  layers: { coverts: 0.006, quills: 0.003 },
  wingThick: EAGLE.wingThick,
  wingEnd: 1.1,
  fingers: [
    [[0.332, 0.98], [0.254, 0.98], [0.348, 1.151], [0.291, 1.155], [0.336, 1.245]],
    [[0.258, 0.98], [0.178, 0.98], [0.274, 1.275], [0.217, 1.279], [0.255, 1.375]],
    [[0.183, 0.98], [0.104, 0.98], [0.187, 1.35], [0.13, 1.354], [0.162, 1.45]],
    [[0.108, 0.98], [0.029, 0.98], [0.095, 1.382], [0.037, 1.386], [0.065, 1.482]],
    [[0.033, 0.98], [-0.045, 0.98], [0.005, 1.38], [-0.053, 1.384], [-0.028, 1.48]],
    [[-0.041, 0.98], [-0.121, 0.98], [-0.069, 1.305], [-0.126, 1.309], [-0.103, 1.405]],
    [[-0.116, 0.98], [-0.195, 0.98], [-0.118, 1.175], [-0.176, 1.179], [-0.141, 1.285]],
  ],
  bend: 0.12,
  tailFront: [[0, -0.28], [0.1, -0.28], [0.125, -0.38], [0.23, -0.54]],
  // Its feathers' ends, round, no two quite level.
  tailEnd: [[0, -0.655], [0.018, -0.642], [0.041, -0.653], [0.064, -0.634], [0.087, -0.642], [0.11, -0.617], [0.133, -0.623], [0.156, -0.591], [0.179, -0.598], [0.202, -0.563], [0.23, -0.54]],
  tailHalf: 0.23,
  tailRoot: -0.28,
  tailLength: 0.375,
  tailFan: -0.1,
  face: {
    x: 0.444, z: 0.012, size: 0.127,
    rings: [[0.5, 0, 0, 0], [0.47, 0.07, 0.13, -0.13], [0.42, 0.11, 0.2, -0.17], [0.35, 0.155, 0.248, -0.215], [0.25, 0.215, 0.295, -0.27], [0.13, 0.265, 0.32, -0.34], [0, 0.31, 0.325, -0.41], [-0.2, 0.37, 0.325, -0.5], [-0.4, 0.44, 0.325, -0.57], [-0.55, 0.5, 0.34, -0.62]],
    brow: 0.028,
    shelf: EAGLE.face.shelf,
    shelfThick: 0.032,
    eye: 0.09,
    culmen: [[0.4, 0.225], [0.52, 0.232], [0.65, 0.213], [0.78, 0.145], [0.885, 0.02], [0.94, -0.09], [0.948, -0.19], [0.917, -0.29]],
    edge: [[0.2, -0.17], [0.33, -0.137], [0.48, -0.112], [0.7, -0.11], [0.82, -0.125], [0.882, -0.16], [0.908, -0.212], [0.914, -0.285]],
    wide: [0.158, 0.156, 0.143, 0.12, 0.092, 0.064, 0.034, 0.0],
    lowerTop: [[0.2, -0.145], [0.4, -0.115], [0.55, -0.1], [0.7, -0.098], [0.8, -0.115]],
    lowerBottom: [[0.2, -0.27], [0.4, -0.235], [0.55, -0.215], [0.7, -0.185], [0.8, -0.15]],
  },
  wingRoot: 0.14,
  wingArch: 0.03,
  tailClose: 0.6,
  // Its legs bare from halfway down.
  leg: { hip: [-0.1, -0.08], hipY: 0.06, holds: 0.34, length: 0.3, toe: 0.11, claw: 0.065, thick: 0.021 },
  tuckedFeet: [0.01, 0.02],
};

// The bald eagle (Haliaeetus leucocephalus), an adult, measured from photographs of
// real ones as the white-tailed eagle was. A unit is about 70 cm: 2.04 m of span and
// 85 cm of length. Its wings are straight planks, slimmer than the white-tailed
// eagle's, its tail longer and rounded, its beak as big, its mouth reaching back
// under its eye.
export const BALD_EAGLE: Shape = {
  body: [
    // (its head is `face`)
    [0.29, 0.094, 0.07, 0.092, 0.0],
    [0.22, 0.118, 0.084, 0.112, -0.002],
    [0.13, 0.15, 0.1, 0.14, -0.004],
    [0.05, 0.168, 0.107, 0.156, -0.005], // deepest at its chest
    [-0.05, 0.172, 0.108, 0.158, -0.005],
    [-0.16, 0.16, 0.098, 0.143, -0.003],
    [-0.27, 0.142, 0.08, 0.116, 0.0],
    [-0.37, 0.116, 0.056, 0.083, 0.004],
    [-0.46, 0.082, 0.034, 0.05, 0.008],
    [-0.54, 0.044, 0.018, 0.026, 0.011],
    [-0.6, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.5, 0.6],
  wingLead: [[0.09, 0.255], [0.17, 0.238], [0.3, 0.232], [0.42, 0.235], [0.54, 0.245], [0.66, 0.262], [0.78, 0.278], [0.9, 0.292], [1, 0.3], [1.06, 0.297], [1.1, 0.262]],
  wingTrail: [[0.09, -0.255], [0.17, -0.262], [0.27, -0.27], [0.4, -0.277], [0.52, -0.28], [0.64, -0.275], [0.75, -0.258], [0.86, -0.23], [0.96, -0.195], [1.05, -0.16], [1.1, -0.125]],
  serrate: { from: 0.2, every: 0.057, depth: 0.02, round: true },
  layers: { coverts: 0.006, quills: 0.003 },
  wingThick: EAGLE.wingThick,
  wingEnd: 1.1,
  fingers: [
    [[0.296, 0.98], [0.227, 0.98], [0.309, 1.121], [0.26, 1.125], [0.299, 1.215]],
    [[0.231, 0.98], [0.162, 0.98], [0.245, 1.245], [0.195, 1.249], [0.228, 1.345]],
    [[0.166, 0.98], [0.098, 0.98], [0.17, 1.32], [0.12, 1.324], [0.148, 1.42]],
    [[0.101, 0.98], [0.032, 0.98], [0.089, 1.352], [0.04, 1.356], [0.064, 1.452]],
    [[0.036, 0.98], [-0.032, 0.98], [0.011, 1.35], [-0.038, 1.354], [-0.017, 1.45]],
    [[-0.028, 0.98], [-0.097, 0.98], [-0.052, 1.275], [-0.102, 1.279], [-0.082, 1.375]],
    [[-0.094, 0.98], [-0.162, 0.98], [-0.095, 1.145], [-0.145, 1.149], [-0.115, 1.255]],
  ],
  bend: 0.12,
  tailFront: [[0, -0.28], [0.1, -0.28], [0.125, -0.38], [0.235, -0.645]],
  // Its feathers' ends, round, no two quite level.
  tailEnd: [[0, -0.705], [0.019, -0.698], [0.042, -0.704], [0.066, -0.694], [0.089, -0.698], [0.113, -0.685], [0.136, -0.688], [0.16, -0.672], [0.183, -0.675], [0.207, -0.657], [0.235, -0.645]],
  tailHalf: 0.235,
  tailRoot: -0.28,
  tailLength: 0.425,
  tailFan: -0.1,
  face: {
    x: 0.4, z: 0.012, size: 0.133,
    rings: [[0.5, 0, 0, 0], [0.47, 0.07, 0.12, -0.15], [0.42, 0.11, 0.18, -0.19], [0.35, 0.155, 0.225, -0.24], [0.25, 0.215, 0.29, -0.3], [0.13, 0.27, 0.335, -0.37], [0, 0.318, 0.355, -0.44], [-0.2, 0.38, 0.36, -0.52], [-0.4, 0.45, 0.35, -0.58], [-0.55, 0.5, 0.35, -0.62]],
    brow: 0.034,
    shelf: EAGLE.face.shelf,
    shelfThick: 0.032,
    eye: 0.09,
    culmen: [[0.38, 0.2], [0.5, 0.203], [0.63, 0.185], [0.77, 0.125], [0.875, 0.02], [0.927, -0.085], [0.933, -0.2], [0.9, -0.315]],
    edge: [[0.2, -0.2], [0.33, -0.17], [0.48, -0.147], [0.65, -0.153], [0.79, -0.163], [0.855, -0.198], [0.886, -0.25], [0.897, -0.31]],
    wide: [0.16, 0.156, 0.143, 0.12, 0.092, 0.064, 0.034, 0.0],
    lowerTop: [[0.2, -0.175], [0.4, -0.147], [0.55, -0.138], [0.68, -0.145], [0.77, -0.155]],
    lowerBottom: [[0.2, -0.3], [0.4, -0.275], [0.55, -0.272], [0.68, -0.255], [0.77, -0.2]],
  },
  wingRoot: 0.14,
  wingArch: 0.03,
  tailClose: 0.6,
  // Its legs bare from halfway down.
  leg: { hip: [-0.1, -0.08], hipY: 0.06, holds: 0.34, length: 0.3, toe: 0.11, claw: 0.065, thick: 0.021 },
  tuckedFeet: [0.01, 0.02],
};

// The gyrfalcon (Falco rusticolus), the largest falcon, from photographs of real
// ones: the falcon's build made heavier, its wings broader and blunter, its
// tail longer and broad. A unit is about 42 cm: 1.3 m of span and 60 cm of length.
// Its eye is smaller for its head than the others', its beak deeper.
export const GYRFALCON: Shape = {
  ...FALCON,
  body: [
    // (its head is `face`)
    [0.3, 0.13, 0.106, 0.145, 0],
    [0.2, 0.167, 0.123, 0.171, 0],
    [0.1, 0.187, 0.129, 0.184, 0],
    [0, 0.187, 0.123, 0.178, 0],
    [-0.12, 0.167, 0.106, 0.154, 0],
    [-0.24, 0.138, 0.081, 0.116, 0],
    [-0.36, 0.11, 0.056, 0.086, 0],
    [-0.48, 0.084, 0.036, 0.057, 0.004],
    [-0.58, 0.053, 0.019, 0.029, 0.008],
    [-0.66, 0, 0, 0, 0.011],
  ],
  wingTrail: [[0.06, -0.225], [0.17, -0.23], [0.264, -0.23], [0.357, -0.227], [0.467, -0.207], [0.58, -0.19], [0.69, -0.18], [0.8, -0.164], [0.91, -0.158], [1.08, -0.153], [1.17, -0.14], [1.28, -0.115], [1.34, -0.09]],
  fingers: [
    [[0.205, 1.22], [0.135, 1.22], [0.122, 1.49], [0.086, 1.49], [0.106, 1.54]],
    [[0.141, 1.22], [0.069, 1.22], [0.076, 1.514], [0.036, 1.512], [0.048, 1.565]],
    [[0.075, 1.22], [0, 1.22], [0.02, 1.473], [-0.025, 1.47], [-0.01, 1.52]],
    [[0.009, 1.22], [-0.071, 1.22], [-0.019, 1.429], [-0.066, 1.425], [-0.051, 1.477]],
    [[-0.055, 1.22], [-0.135, 1.22], [-0.058, 1.368], [-0.105, 1.364], [-0.088, 1.412]],
  ],
  tailFront: [[0, -0.25], [0.09, -0.25], [0.12, -0.4], [0.235, -0.763]],
  tailEnd: [[0, -0.875], [0.04, -0.866], [0.082, -0.868], [0.121, -0.85], [0.161, -0.845], [0.197, -0.819], [0.235, -0.763]],
  tailHalf: 0.235,
  tailLength: 0.595,
  face: { ...FALCON.face, eye: 0.108, wide: [0.172, 0.162, 0.142, 0.117, 0.088, 0.06, 0.033, 0.0] },
};

// The saker (Falco cherrug), from photographs of real ones: broad-winged and
// blunt-tipped like the gyrfalcon but slimmer, its tail long. A unit is about
// 38.6 cm: 1.2 m of span and 55 cm of length. Its hook is a little shorter.
export const SAKER: Shape = {
  ...FALCON,
  body: [
    // (its head is `face`)
    [0.3, 0.12, 0.101, 0.136, 0],
    [0.2, 0.155, 0.117, 0.161, 0],
    [0.1, 0.173, 0.123, 0.173, 0],
    [0, 0.173, 0.117, 0.168, 0],
    [-0.12, 0.155, 0.101, 0.145, 0],
    [-0.24, 0.128, 0.077, 0.109, 0],
    [-0.36, 0.102, 0.054, 0.081, 0],
    [-0.48, 0.078, 0.034, 0.054, 0.004],
    [-0.58, 0.049, 0.018, 0.027, 0.008],
    [-0.66, 0, 0, 0, 0.011],
  ],
  wingTrail: [[0.06, -0.21], [0.17, -0.215], [0.264, -0.215], [0.357, -0.212], [0.467, -0.193], [0.58, -0.177], [0.69, -0.169], [0.8, -0.155], [0.91, -0.149], [1.08, -0.146], [1.17, -0.133], [1.28, -0.108], [1.34, -0.083]],
  fingers: [
    [[0.205, 1.22], [0.135, 1.22], [0.122, 1.49], [0.086, 1.49], [0.106, 1.54]],
    [[0.143, 1.22], [0.071, 1.22], [0.077, 1.512], [0.037, 1.51], [0.049, 1.563]],
    [[0.079, 1.22], [0.004, 1.22], [0.023, 1.468], [-0.022, 1.465], [-0.007, 1.515]],
    [[0.014, 1.22], [-0.066, 1.22], [-0.015, 1.422], [-0.062, 1.418], [-0.047, 1.469]],
    [[-0.048, 1.22], [-0.128, 1.22], [-0.052, 1.358], [-0.099, 1.354], [-0.082, 1.402]],
  ],
  tailFront: [[0, -0.25], [0.09, -0.25], [0.12, -0.4], [0.215, -0.758]],
  tailEnd: [[0, -0.86], [0.037, -0.851], [0.075, -0.853], [0.111, -0.835], [0.147, -0.83], [0.181, -0.804], [0.215, -0.758]],
  tailHalf: 0.215,
  tailLength: 0.58,
  face: { ...FALCON.face, culmen: [[0.46, 0.03], [0.55, -0.02], [0.635, -0.07], [0.7, -0.122], [0.738, -0.185], [0.755, -0.255], [0.748, -0.325], [0.715, -0.39]], edge: [[0.3, -0.222], [0.42, -0.219], [0.5, -0.219], [0.57, -0.23], [0.625, -0.262], [0.685, -0.312], [0.698, -0.34], [0.713, -0.389]] },
};

// The lanner (Falco biarmicus), from photographs of real ones: slender, its wings
// the falcon's own (whose outline was measured from a lanner), its tail longer
// and narrow. A unit is about 33.5 cm: 1.04 m of span and 47 cm of length.
export const LANNER: Shape = {
  ...FALCON,
  body: [
    // (its head is `face`)
    [0.3, 0.109, 0.095, 0.125, 0],
    [0.2, 0.14, 0.11, 0.148, 0],
    [0.1, 0.156, 0.116, 0.159, 0],
    [0, 0.156, 0.11, 0.154, 0],
    [-0.12, 0.14, 0.095, 0.134, 0],
    [-0.24, 0.115, 0.072, 0.1, 0],
    [-0.36, 0.092, 0.05, 0.075, 0],
    [-0.48, 0.07, 0.032, 0.05, 0.004],
    [-0.58, 0.044, 0.017, 0.025, 0.008],
    [-0.66, 0, 0, 0, 0.011],
  ],
  wingTrail: [[0.06, -0.18], [0.17, -0.185], [0.264, -0.185], [0.357, -0.182], [0.467, -0.164], [0.58, -0.15], [0.69, -0.144], [0.8, -0.131], [0.91, -0.128], [1.08, -0.126], [1.17, -0.113], [1.28, -0.088], [1.34, -0.063]],
  fingers: [
    [[0.205, 1.22], [0.135, 1.22], [0.122, 1.49], [0.086, 1.49], [0.106, 1.54]],
    [[0.148, 1.22], [0.076, 1.22], [0.081, 1.507], [0.041, 1.505], [0.053, 1.558]],
    [[0.089, 1.22], [0.014, 1.22], [0.031, 1.458], [-0.014, 1.455], [0.001, 1.505]],
    [[0.029, 1.22], [-0.051, 1.22], [-0.003, 1.407], [-0.05, 1.403], [-0.035, 1.454]],
    [[-0.028, 1.22], [-0.108, 1.22], [-0.036, 1.338], [-0.083, 1.334], [-0.066, 1.382]],
  ],
  tailFront: [[0, -0.25], [0.09, -0.25], [0.12, -0.4], [0.185, -0.762]],
  tailEnd: [[0, -0.85], [0.031, -0.841], [0.065, -0.843], [0.095, -0.825], [0.127, -0.82], [0.155, -0.794], [0.185, -0.762]],
  tailHalf: 0.185,
  tailLength: 0.57,
  face: { ...FALCON.face, size: 0.158 },
};

// The osprey (Pandion haliaetus), an adult, measured from photographs of real
// ones: its outline from one seen from straight below, its head from a profile
// and one from the front. A unit is about 55 cm: 1.6 m of span and 58 cm of
// length, within what is published. Its wings are long and narrow, thrown a
// little forward to the wrist and swept back along the hand, with five fingers;
// its body slim, its head small, its tail of middling length, its legs long.
export const OSPREY: Shape = {
  body: [
    // (its head is `face`)
    [0.22, 0.085, 0.063, 0.08, 0],
    [0.14, 0.112, 0.078, 0.105, -0.003],
    [0.06, 0.133, 0.086, 0.124, -0.004],
    [-0.03, 0.138, 0.088, 0.128, -0.004],
    [-0.13, 0.128, 0.08, 0.115, -0.002],
    [-0.22, 0.11, 0.066, 0.092, 0.001],
    [-0.31, 0.09, 0.048, 0.068, 0.005],
    [-0.39, 0.068, 0.032, 0.046, 0.008],
    [-0.47, 0.04, 0.018, 0.026, 0.011],
    [-0.53, 0, 0, 0, 0.012],
  ],
  keel: [0.45, 0.55],
  wingLead: [[0.09, 0.205], [0.17, 0.2], [0.3, 0.21], [0.45, 0.228], [0.6, 0.242], [0.75, 0.232], [0.9, 0.205], [1.0, 0.18], [1.06, 0.165], [1.1, 0.14]],
  wingTrail: [[0.09, -0.17], [0.17, -0.19], [0.3, -0.205], [0.45, -0.19], [0.6, -0.155], [0.72, -0.125], [0.85, -0.108], [0.95, -0.1], [1.05, -0.09], [1.1, -0.07]],
  serrate: { from: 0.18, every: 0.055, depth: 0.017, round: true },
  layers: { coverts: 0.006, quills: 0.003 },
  wingThick: [[0.09, 0.033], [0.18, 0.056], [0.3, 0.052], [0.45, 0.044], [0.7, 0.032], [0.95, 0.021], [1.05, 0.013], [1.1, 0.0]],
  wingEnd: 1.1,
  // The front one reaches forward, the third the farthest out.
  fingers: [
    [[0.182, 1.0], [0.127, 1.0], [0.188, 1.145], [0.148, 1.148], [0.17, 1.215]],
    [[0.127, 1.0], [0.072, 1.0], [0.215, 1.34], [0.17, 1.343], [0.212, 1.432]],
    [[0.072, 1.0], [0.017, 1.0], [0.15, 1.39], [0.103, 1.393], [0.13, 1.482]],
    [[0.017, 1.0], [-0.038, 1.0], [0.063, 1.355], [0.015, 1.36], [0.043, 1.443]],
    [[-0.038, 1.0], [-0.095, 1.0], [0.0, 1.255], [-0.047, 1.26], [-0.022, 1.342]],
  ],
  bend: 0.1,
  tailFront: [[0, -0.27], [0.055, -0.27], [0.072, -0.36], [0.15, -0.6]],
  tailEnd: [[0, -0.636], [0.02, -0.629], [0.045, -0.634], [0.07, -0.621], [0.095, -0.624], [0.12, -0.609], [0.15, -0.6]],
  tailHalf: 0.15,
  tailRoot: -0.27,
  tailLength: 0.365,
  tailFan: -0.12,
  // A small head, its crown rounded, its brow slight (an osprey has little of a
  // ledge over its eye), its beak rising from a long cere into a deep hook.
  face: {
    x: 0.32, z: 0.015, size: 0.128,
    rings: [
      [0.58, 0.0, -0.03, -0.03], // inside its beak
      [0.54, 0.072, 0.08, -0.17],
      [0.47, 0.115, 0.17, -0.22],
      [0.37, 0.165, 0.27, -0.27],
      [0.25, 0.215, 0.322, -0.32],
      [0.1, 0.268, 0.35, -0.37],
      [-0.05, 0.31, 0.35, -0.42],
      [-0.22, 0.36, 0.33, -0.46],
      [-0.4, 0.42, 0.31, -0.52],
      [-0.55, 0.47, 0.3, -0.56],
    ],
    brow: 0.018,
    shelf: [[0.24, 0.1], [0.14, 0.112], [0.03, 0.108], [-0.09, 0.088], [-0.2, 0.045]],
    shelfThick: 0.02,
    eye: 0.1,
    culmen: [[0.4, 0.215], [0.51, 0.14], [0.62, 0.095], [0.71, 0.04], [0.775, -0.04], [0.808, -0.13], [0.806, -0.2], [0.775, -0.272]],
    edge: [[0.27, -0.195], [0.4, -0.15], [0.52, -0.14], [0.62, -0.145], [0.68, -0.14], [0.715, -0.16], [0.74, -0.2], [0.764, -0.268]],
    wide: [0.135, 0.125, 0.105, 0.085, 0.065, 0.045, 0.025, 0.0],
    lowerTop: [[0.27, -0.17], [0.4, -0.13], [0.52, -0.12], [0.61, -0.122], [0.675, -0.14]],
    lowerBottom: [[0.27, -0.24], [0.4, -0.235], [0.51, -0.23], [0.6, -0.21], [0.675, -0.158]],
  },
  wingRoot: 0.11,
  wingArch: 0.07,
  tailClose: 0.5,
  // Its legs long and bare, its claws long and curved, for gripping fish.
  leg: { hip: [-0.1, -0.07], hipY: 0.055, holds: 0.33, length: 0.29, toe: 0.11, claw: 0.075, thick: 0.022 },
  tuckedFeet: [0.03, 0.02],
};

// The marsh harrier (Circus aeruginosus), an adult male, measured from
// photographs of real ones: its outline from one banking, seen from above, set
// square; its body and head from one passing level and two close profiles. A
// unit is about 40.5 cm: 1.2 m of span and 50 cm of length, within what is
// published. A light bird on long wings: five long fingers, their
// outermost short; a slim body, a small head with the ruff of an owl's face
// behind its cheeks, a long tail, long thin legs.
export const HARRIER: Shape = {
  body: [
    // (its head is `face`)
    [0.29, 0.094, 0.086, 0.09, 0],
    [0.21, 0.11, 0.093, 0.1, 0],
    [0.12, 0.124, 0.096, 0.11, -0.003],
    [0.02, 0.129, 0.09, 0.115, -0.004],
    [-0.08, 0.124, 0.077, 0.109, -0.003],
    [-0.18, 0.108, 0.058, 0.093, 0],
    [-0.28, 0.086, 0.04, 0.071, 0.004],
    [-0.37, 0.062, 0.026, 0.047, 0.007],
    [-0.46, 0.034, 0.015, 0.026, 0.01],
    [-0.53, 0, 0, 0, 0.012],
  ],
  keel: [0.45, 0.55],
  wingLead: [[0.08, 0.272], [0.185, 0.281], [0.297, 0.297], [0.409, 0.322], [0.521, 0.362], [0.6, 0.388], [0.67, 0.394], [0.745, 0.384], [0.857, 0.361], [0.969, 0.345], [1.04, 0.332], [1.1, 0.31]],
  wingTrail: [[0.08, -0.2], [0.185, -0.198], [0.297, -0.188], [0.409, -0.177], [0.521, -0.16], [0.633, -0.138], [0.745, -0.1], [0.857, -0.088], [0.969, -0.092], [1.05, -0.096], [1.1, -0.09]],
  serrate: { from: 0.18, every: 0.07, depth: 0.018, round: true },
  layers: { coverts: 0.006, quills: 0.003 },
  wingThick: [[0.08, 0.034], [0.18, 0.058], [0.3, 0.054], [0.45, 0.046], [0.65, 0.036], [0.95, 0.022], [1.05, 0.013], [1.1, 0.0]],
  wingEnd: 1.1,
  // The front one well short of the second, which reaches the farthest out.
  fingers: [
    [[0.342, 1.0], [0.252, 1.0], [0.262, 1.262], [0.206, 1.268], [0.222, 1.322]],
    [[0.262, 1.0], [0.165, 1.0], [0.118, 1.432], [0.056, 1.44], [0.076, 1.495]],
    [[0.18, 1.0], [0.08, 1.0], [0.012, 1.417], [-0.042, 1.42], [-0.022, 1.477]],
    [[0.095, 1.0], [-0.005, 1.0], [-0.046, 1.33], [-0.098, 1.335], [-0.081, 1.387]],
    [[0.01, 1.0], [-0.09, 1.0], [-0.07, 1.238], [-0.124, 1.243], [-0.108, 1.292]],
  ],
  bend: 0.1,
  tailFront: [[0, -0.25], [0.066, -0.25], [0.084, -0.36], [0.158, -0.68]],
  tailEnd: [[0, -0.756], [0.024, -0.748], [0.05, -0.752], [0.076, -0.737], [0.102, -0.735], [0.13, -0.71], [0.158, -0.68]],
  tailHalf: 0.158,
  tailRoot: -0.25,
  tailLength: 0.505,
  tailFan: 0.01,
  // Its crown low and sloping, its eye under a slight ledge, its beak small,
  // well hooked, rising from a big yellow cere.
  face: {
    x: 0.402, z: 0.025, size: 0.12,
    rings: [
      [0.5, 0.0, -0.17, -0.17], // inside its beak
      [0.46, 0.075, 0.0, -0.31],
      [0.4, 0.12, 0.11, -0.38],
      [0.31, 0.17, 0.21, -0.44],
      [0.19, 0.225, 0.28, -0.5],
      [0.05, 0.28, 0.325, -0.56],
      [-0.1, 0.335, 0.355, -0.62],
      [-0.27, 0.4, 0.38, -0.69],
      [-0.43, 0.46, 0.4, -0.75],
      [-0.56, 0.5, 0.42, -0.8],
    ],
    brow: 0.034,
    shelf: [[0.25, 0.06], [0.15, 0.088], [0.04, 0.094], [-0.08, 0.08], [-0.2, 0.04]],
    shelfThick: 0.024,
    eye: 0.108,
    culmen: [[0.4, 0.05], [0.517, -0.057], [0.586, -0.138], [0.645, -0.222], [0.687, -0.319], [0.702, -0.395], [0.692, -0.462], [0.655, -0.54]],
    edge: [[0.213, -0.25], [0.32, -0.262], [0.427, -0.276], [0.513, -0.298], [0.585, -0.335], [0.632, -0.39], [0.648, -0.45], [0.652, -0.537]],
    wide: [0.13, 0.12, 0.1, 0.082, 0.062, 0.043, 0.024, 0.0],
    lowerTop: [[0.214, -0.25], [0.322, -0.262], [0.418, -0.274], [0.503, -0.294], [0.585, -0.345]],
    lowerBottom: [[0.2, -0.35], [0.308, -0.372], [0.405, -0.386], [0.491, -0.393], [0.585, -0.362]],
  },
  wingRoot: 0.1,
  wingArch: 0.03,
  tailClose: 0.5,
  // Its legs long and thin, to reach down through reeds.
  leg: { hip: [-0.12, -0.07], hipY: 0.05, holds: 0.32, length: 0.3, toe: 0.1, claw: 0.05, thick: 0.015 },
  tuckedFeet: [-0.04, 0.025],
};

// Where the finely drawn head gives way to the body, in the face's units.
const NAPE = -0.6;

function body(shape: Shape, out: number[]): void {
  const { face } = shape;
  const { size: s, rings } = face;
  const middle = -0.09; // Z of its widest
  const join = face.x + NAPE * s; // where its head gives way to its body
  const head = rings.map(([X, w, up, down]): Shape['body'][number] => [
    face.x + X * s, w * s, (up - middle) * s, (middle - down) * s, face.z + middle * s,
  ]);
  const rows = [...head, ...shape.body];
  const at = (k: number) => curve(rows.map((b): Point => [-b[0], b[k]]), true);
  const width = at(1);
  const top = at(2);
  const bottom = at(3);
  const line = at(4);
  // How far a point on its side stands out from that round shape: its brow
  // ridge, over its eye and forward of it, and the hollow its eye sits in.
  const relief = (X: number, Z: number): number => {
    const ridge = 0.175 - 0.16 * X;
    const over = Math.exp(-(((Z - ridge) / 0.055) ** 2)) * Math.exp(-(((X - 0.06) / 0.27) ** 4));
    const hollow = Math.exp(-((X - 0.12) ** 2 + (Z + 0.02) ** 2) / 0.035);
    return (face.brow * over - 0.035 * hollow) * s;
  };
  const point = (x: number, a: number): Vec3 => {
    const c = Math.cos(a);
    const up = Math.sin(a);
    // An ellipse round: seen head on, deep and rounded, not flat.
    const z = line(-x) + Math.max(up > 0 ? top(-x) : bottom(-x), 0) * up;
    // Beneath its chest and belly it narrows to its keel.
    const keel = shape.keel[0] + (shape.keel[1] - shape.keel[0]) * ramp(0.2, -0.2, x);
    const chest = keel * Math.min(Math.max((join - x) / 0.12, 0), 1);
    const w = Math.max(width(-x), 0) * (up < 0 ? 1 - chest * up * up : 1);
    const X = (x - face.x) / s;
    const out = X > NAPE && w > 0 ? relief(X, (z - face.z) / s) * Math.min(Math.abs(c) * 3, 1) : 0;
    return [x, w * c + Math.sign(c) * out, z];
  };
  // Its head's points are closest together along its sides, where its face is.
  tube(steps(rows[0][0], join, 56, head.map((r) => r[0])), 40, (x, v) => {
    const a = v * 2 * Math.PI;
    return point(x, a - 0.33 * Math.sin(2 * a));
  }, PART.body, out);
  tube(steps(join + 0.004, rows[rows.length - 1][0], 40, shape.body.map((r) => r[0])), 20, (x, v) =>
    point(x, v * 2 * Math.PI), PART.body, out);
  for (const side of [1, -1]) eye(shape, side, (X, Z) => {
    const x = face.x + X * s;
    const up = face.z + Z * s - line(-x);
    return point(x, Math.asin(up / (up > 0 ? top(-x) : bottom(-x))))[1];
  }, out);
}

// An eyeball, a shallow dome set in its head, and the bare rim of its lids
// round it. Where on it a point is: 3 at the middle of the eyeball to 4 at
// its lids; 5 on the lids; 6 on its brow. `skin` gives how far out its head's side is.
function eye(shape: Shape, side: number, skin: (X: number, Z: number) => number, out: number[]): void {
  const { x, z, size: s, eye: r } = shape.face;
  // Facing as the skin round it does.
  const slopeX = (skin(r, 0) - skin(-r, 0)) / (2 * r * s);
  const slopeZ = (skin(0, r) - skin(0, -r)) / (2 * r * s);
  const facing = norm([-slopeX, 1, -slopeZ * 0.5]);
  const e1 = norm(cross(facing, [0, 0, 1]));
  const e2 = cross(e1, facing);
  const y = Math.max(skin(0, 0), (skin(r, 0) + skin(-r, 0)) / 2);
  const place = (round: number, angle: number, lift: number): Vec3 => {
    const a = Math.cos(angle) * round;
    const b = Math.sin(angle) * round;
    const p = [0, 1, 2].map((k) => (facing[k] * lift + e1[k] * a + e2[k] * b) * s);
    return [x + p[0], side * (y + p[1]), z + p[2]];
  };
  const part = PART.body;
  tube(steps(0, 1.1, 7), 24, (t, v) => [...place(t * r, v * 2 * Math.PI, 0.45 * r * (1 - t * t) + 0.012), 3 + Math.min(t, 1)], part, out);
  const thick = 0.1 * r;
  tube(steps(0, 1, 28), 7, (t, v) => {
    const a = v * 2 * Math.PI;
    return [...place(r * 1.05 + thick * Math.cos(a), t * 2 * Math.PI, 0.004 + thick * Math.sin(a)), 5];
  }, part, out);
  // Its brow, tapering into its head at both ends.
  const { shelf, shelfThick } = shape.face;
  const along = (k: number) => curve(shelf.map((p, i): Point => [i / (shelf.length - 1), p[k]]), true);
  const [sx, sz] = [along(0), along(1)];
  limb((t) => {
    const [X, Z] = [sx(t), sz(t)];
    return [x + X * s, side * (skin(X, Z) + 0.03 * s * Math.sin(Math.PI * t)), z + Z * s];
  }, (t) => shelfThick * s * Math.pow(Math.sin(Math.PI * Math.min(Math.max(t, 0), 1)), 0.6), () => 6, 18, out, part, 12);
}

function wing(shape: Shape, side: number, out: number[]): void {
  const lead = curve(shape.wingLead, true);
  const edge = curve(shape.wingTrail, true);
  const thick = curve(shape.wingThick, true);
  const start = shape.wingLead[0][0];
  const { from, every, depth: deep, round } = shape.serrate;
  const TIP = 0.7; // of the way from one notch to the next, a pointed feather's tip
  // Each feather's end drawn from its notch to its tip and on to the next.
  const keys: number[] = [];
  for (let y = from; y < shape.wingEnd - every; y += every) {
    for (const t of round ? [0, 0.1, 0.28, 0.5, 0.72, 0.9] : [0, TIP]) keys.push(y + t * every);
  }
  // Its feathers' tips, fading out at the wing's, where it closes.
  const depth = (y: number): number => (y >= from ? deep * Math.min((shape.wingEnd - y) / 0.15, 1) : 0);
  const trail = (y: number): number => {
    if (y < from) return edge(y);
    const t = ((y - from) / every) % 1;
    const tooth = round ? Math.sqrt(Math.max(1 - (2 * t - 1) ** 2, 0)) : t < TIP ? t / TIP : (1 - t) / (1 - TIP);
    return edge(y) - depth(y) * tooth;
  };
  // Its feathers in relief: two rows of coverts, each ending in a step down
  // to the row behind it, then its flight feathers, each a little tilted over
  // the next, slanting as they are painted (quills in birds.wgsl).
  const { layers } = shape;
  const relief = (y: number, c: number, top: boolean): number => {
    if (!layers || y < from) return 0;
    const fade = Math.min((y - from) / 0.15, (shape.wingEnd - y) / 0.15, 1);
    const row = (end: number) => ramp(end + 0.03, end - 0.03, c) * ramp(0, 0.6, c / end);
    const slant = 0.07 * (1 - c) + 0.012 * Math.sin(c * 9 + y * 13);
    const quill = Math.sin(((y - from + slant) / every) * 2 * Math.PI) * ramp(0.45, 0.65, c);
    return fade * (layers.coverts * (row(0.27) + row(0.48)) * (top ? 1 : -0.6) + layers.quills * quill);
  };
  tube(steps(start, shape.wingEnd, round ? 30 : 60, keys), layers ? 28 : 16, (y, v) => {
    const [x, z, c0] = section(lead(y), trail(y), Math.max(thick(y), 0), v);
    // How far across: measured to the edge midway along its feathers' tips, so
    // the patterns across its feathers do not zigzag with them.
    const back = edge(y) - 0.5 * depth(y);
    const c = (lead(y) - x) / Math.max(lead(y) - back, 1e-4);
    return [x, side * y, z + relief(y, c0, v < 0.5), c];
  }, PART.wing, out);

  // Each finger, a long feather from inside the hand to its tip.
  for (const [k, [baseFront, baseBack, tipFront, tipBack, tip]] of shape.fingers.entries()) {
    // The air bends their tips up, the front ones the most, so they part in height too.
    // A short one less, or it would stand on end.
    const lift = (shape.bend ?? 0.085) * (1 - 0.165 * k) * Math.min((tip[1] - baseFront[1]) / 0.23, 1);
    const narrow = 0.88; // of the way along, it starts to narrow to its tip
    const lerp = (a: Point, b: Point, u: number): Point => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    // From a little inside the hand, so it grows out of it.
    const begin = lerp(baseFront, tipFront, -0.15);
    const beginBack = lerp(baseBack, tipBack, -0.15);
    tube(steps(0, 1, 16, [narrow]), 10, (t, v) => {
      let front: Point;
      let back: Point;
      if (t < narrow) {
        front = lerp(begin, tipFront, t / narrow);
        back = lerp(beginBack, tipBack, t / narrow);
      } else {
        const u = (t - narrow) / (1 - narrow);
        front = lerp(tipFront, tip, u);
        back = lerp(tipBack, tip, u);
      }
      const thickness = 0.016 * (1 - t) + 0.002 * Math.sqrt(Math.max(1 - t, 0));
      const [, z, c] = section(0, 1, thickness, v);
      const p = lerp(front, back, c);
      // Each bows forward on its way out, curving back to its tip.
      const bow = 0.05 * t * (1 - t);
      return [p[0] + bow, side * p[1], z + 0.01 + lift * t * t, t];
    }, PART.finger, out);
  }
}

function tail(shape: Shape, out: number[]): void {
  const front = curve(shape.tailFront);
  const end = curve(shape.tailEnd, true);
  const half = shape.tailHalf;
  const keys = [...shape.tailFront, ...shape.tailEnd].flatMap((p) => [p[0], -p[0]]);
  tube(steps(-half, half, 62, keys), 12, (y, v) => {
    const across = Math.abs(y);
    const edge = 1 - Math.pow(across / half, 6); // thinning to its sides
    const [x, z] = section(front(across), end(across), 0.03 * edge, v);
    // How far along the tail, from the body to its middle's end.
    const fan = shape.tailFan;
    const back = fan === undefined ? x : fan - Math.hypot(x - fan, y);
    return [x, y, z + 0.012, Math.min(Math.max((shape.tailRoot - back) / shape.tailLength, 0), 1)];
  }, PART.tail, out);
}

// The hooked beak, deep and narrow: its upper half between its ridge and its
// cutting edge, curling down to the sharp tip of its hook past the short lower
// half. Where on it a point is goes from 1 at its base to 2 at its tip.
function beak(shape: Shape, out: number[]): void {
  const { x, z, size: s, culmen, edge, wide, lowerTop, lowerBottom } = shape.face;
  const half = (above: Point[], below: Point[], width: number[], rows: number, cols: number) => {
    const along = (values: number[]) => curve(values.map((v, i): Point => [i / (values.length - 1), v]), true);
    const [ax, az, bx, bz] = [above, below].flatMap((l) => [along(l.map((p) => p[0])), along(l.map((p) => p[1]))]);
    const w = along(width);
    tube(steps(0, 1, rows), cols, (t, v) => {
      const a = v * 2 * Math.PI;
      const up = 0.5 + 0.5 * Math.sin(a); // 0 at its lower edge, 1 at its upper
      // Narrowest at its ridge.
      const y = Math.max(w(t), 0) * Math.cos(a) * (1 - 0.3 * Math.max(Math.sin(a), 0));
      return [x + (bx(t) + (ax(t) - bx(t)) * up) * s, y * s, z + (bz(t) + (az(t) - bz(t)) * up) * s, 1 + t];
    }, PART.body, out);
  };
  half(culmen, edge, wide, 28, 20);
  half(lowerTop, lowerBottom, [0.9, 0.88, 0.75, 0.5, 0.0].map((k) => k * wide[0]), 10, 12);
}

const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// A round limb along `path` (t from 0 to 1), `radius` thick, where on the leg
// each ring is given by `at`.
function limb(path: (t: number) => Vec3, radius: (t: number) => number, at: (t: number) => number, rows: number, out: number[], part: number, cols = 8): void {
  tube(steps(0, 1, rows), cols, (t, v) => {
    const p = path(t);
    const q = path(Math.min(t + 0.01, 1));
    const o = path(Math.max(t - 0.01, 0));
    const along = norm(sub(q, o));
    const ref: Vec3 = Math.abs(along[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const n1 = norm(cross(along, ref));
    const n2 = cross(along, n1);
    const a = v * 2 * Math.PI;
    const r = radius(t);
    return [
      p[0] + r * (Math.cos(a) * n1[0] + Math.sin(a) * n2[0]),
      p[1] + r * (Math.cos(a) * n1[1] + Math.sin(a) * n2[1]),
      p[2] + r * (Math.cos(a) * n1[2] + Math.sin(a) * n2[2]),
      at(t),
    ];
  }, part, out);
}

// Its legs, reaching straight down (-z) from the hip, feathered at the top (its
// "trousers"), its feet open to seize: three toes forward, splayed apart, and
// one behind, each ending in a hooked claw curling in toward the grip, the
// hind claw the biggest. Where on the leg a point is: 0 at the hip to 1 at the
// ankle, 1 to 2 along a toe, 2 to 3 along a claw.
function legs(shape: Shape, out: number[]): void {
  const { hipY, length, toe, claw, thick } = shape.leg;
  for (const side of [1, -1]) {
    const hip: Vec3 = [0, side * hipY, 0];
    const ankle: Vec3 = [0.01, side * (hipY + 0.012), -length];
    const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    // Its trousers end a third of the way down, and the bare leg narrows a little to the ankle.
    limb((t) => lerp3(hip, ankle, t), (t) => thick * (t < 0.35 ? 2.1 - 1.1 * (t / 0.35) : 1 - 0.15 * (t - 0.35)), (t) => t, 10, out, PART.leg);
    // Toes: [direction (x forward, outward, down), length, claw]. No two alike.
    const toes: [Vec3, number, number][] = [
      [[0.62, -0.42, -0.66], 0.78, 0.9], // inner
      [[0.78, 0.06, -0.62], 1.0, 0.85], // middle, the longest
      [[0.5, 0.55, -0.67], 0.7, 0.75], // outer
      [[-0.72, -0.1, -0.68], 0.62, 1.15], // the hind toe, its claw the biggest
    ];
    const grip: Vec3 = [ankle[0] + 0.15 * toe, ankle[1], ankle[2] - 1.1 * toe]; // what it closes round
    for (const [d, len, clawLen] of toes) {
      const dir = norm([d[0], side * d[1], d[2]]);
      const tip: Vec3 = [ankle[0] + dir[0] * toe * len, ankle[1] + dir[1] * toe * len, ankle[2] + dir[2] * toe * len];
      limb((t) => lerp3(ankle, tip, t), (t) => thick * (0.85 - 0.25 * t), (t) => 1 + t, 5, out, PART.leg);
      // The claw: on along the toe, then curling in toward the grip.
      const c = claw * clawLen;
      const p1: Vec3 = [tip[0] + dir[0] * c * 0.7, tip[1] + dir[1] * c * 0.7, tip[2] + dir[2] * c * 0.7];
      const curl = norm(sub(grip, p1));
      const p2: Vec3 = [p1[0] + curl[0] * c * 0.75, p1[1] + curl[1] * c * 0.75, p1[2] + curl[2] * c * 0.75];
      const bez = (t: number): Vec3 => lerp3(lerp3(tip, p1, t), lerp3(p1, p2, t), t);
      limb(bez, (t) => thick * 0.6 * Math.pow(1 - t, 0.8) + 0.0008, (t) => 2 + t, 6, out, PART.leg);
    }
  }
}

// Its feet as they lie in flight, tucked up under the base of its tail: the
// feathered shin, a low swelling of its belly, and the closed toes behind it,
// their claws at the end. Where on them a point is: -0.5 on the shin, -1 at
// the ankle to -2 at the claws. The vertex shader draws them in as the legs
// come out.
function tuckedFeet([forward, up]: [number, number], out: number[]): void {
  const part = PART.leg;
  for (const side of [1, -1]) {
    const line = (a: Vec3, b: Vec3) => (t: number): Vec3 =>
      [a[0] + (b[0] - a[0]) * t + forward, side * (a[1] + (b[1] - a[1]) * t), a[2] + (b[2] - a[2]) * t + up];
    const bulge = (t: number) => Math.pow(Math.max(Math.sin(Math.PI * Math.min(Math.max(t, 0), 1)), 0), 0.6);
    limb(line([-0.04, 0.07, -0.105], [-0.34, 0.052, -0.058]), (t) => 0.046 * bulge(t), () => -0.5, 14, out, part, 14);
    // Three toes side by side, closed.
    for (const [k, length] of [[-1, 0.13], [0, 0.155], [1, 0.12]]) {
      const y = 0.052 + 0.013 * k;
      limb(line([-0.29, y, -0.078], [-0.29 - length, y - 0.004, -0.056]), (t) => 0.0125 * bulge(0.12 + 0.88 * t), (t) => -1 - t, 10, out, part);
    }
  }
}

// The solid of a kind of bird of prey, `kind` its number.
export function raptorMesh(shape: Shape, kind: number): Float32Array {
  const out: number[] = [];
  body(shape, out);
  legs(shape, out);
  if (shape.tuckedFeet) tuckedFeet(shape.tuckedFeet, out);
  beak(shape, out);
  wing(shape, 1, out);
  wing(shape, -1, out);
  tail(shape, out);
  for (let i = RAPTOR_FLOATS - 1; i < out.length; i += RAPTOR_FLOATS) out[i] += kind * RAPTOR_PARTS;
  return new Float32Array(out);
}
