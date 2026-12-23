// The birds of prey as solids, so they look like birds from any side and not
// like crossed cards. Two kinds, built of the same parts with their own
// measurements:
// - a hawk: long broad wings, bent forward at the wrist, with a softly
//   scalloped trailing edge ending in five splayed primaries ("fingers"), a
//   short head with a hooked beak, a deep-keeled body, its feet tucked up
//   under its tail, and a broad fanned tail with a gently scalloped end;
// - a falcon: long pointed wings, broad at the arm and narrowing to a sharp
//   tip, a compact body with a round head, and a narrower, longer tail with a
//   rounded end.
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
// which is at `x` and `z`: X forward, Z up. As FALCON_FACE and HAWK_FACE in
// birds.wgsl, which paints it by the same measure.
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
  // x, at y 1.1), where it narrows to its tip (front and back), and its tip.
  fingers: [Point, Point, Point, Point, Point][];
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
  tuckedFeet: boolean; // whether its feet show in flight, tucked up under its tail
}

// The hawk: a deep chest over the keel of its breastbone, tapering to its tail.
export const HAWK: Shape = {
  body: [
    // (its head is `face`)
    [0.4, 0.148, 0.132, 0.155, -0.005], // its neck
    [0.32, 0.19, 0.145, 0.188, -0.01], // the shoulders
    [0.2, 0.222, 0.15, 0.202, -0.01], // a deep chest
    [0.02, 0.208, 0.135, 0.174, -0.003],
    [-0.15, 0.168, 0.104, 0.12, 0.004],
    [-0.3, 0.126, 0.068, 0.07, 0.01], // where the tail begins
    [-0.42, 0.092, 0.038, 0.046, 0.012], // its coverts, lying over the tail
    [-0.52, 0.055, 0.022, 0.024, 0.012],
    [-0.58, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0.62, 0.8],
  // Its front edge runs nearly straight, a little forward to the wrist, and its
  // hand sweeps back from there; its back edge is nearly straight too, so the
  // wing is about as deep all along its arm.
  wingLead: [
    [0.1, 0.35],
    [0.2, 0.355],
    [0.35, 0.373],
    [0.5, 0.393],
    [0.62, 0.405], // the wrist
    [0.74, 0.4],
    [0.88, 0.375],
    [1.02, 0.335],
    [1.1, 0.305],
    [1.18, 0.27],
  ],
  wingTrail: [
    [0.1, -0.3],
    [0.22, -0.313],
    [0.35, -0.323],
    [0.47, -0.329],
    [0.58, -0.331],
    [0.7, -0.327],
    [0.85, -0.311],
    [0.97, -0.287],
    [1.07, -0.255],
    [1.18, -0.205],
  ],
  serrate: { from: 0.22, every: 0.0855, depth: 0.014, round: true },
  layers: { coverts: 0.007, quills: 0.0035 },
  // Thickest where the muscles of its chest run out into it, and thinner again
  // inside its body, so that its end is not seen above its back.
  wingThick: [[0.1, 0.05], [0.2, 0.08], [0.3, 0.075], [0.42, 0.06], [0.62, 0.046], [0.95, 0.027], [1.14, 0.016], [1.18, 0.0]],
  wingEnd: 1.18,
  // All reach outward and back, the hind ones the most: the front one short, a
  // step in its front edge, the middle ones the longest.
  fingers: [
    [[0.278, 1.1], [0.19, 1.1], [0.247, 1.326], [0.166, 1.315], [0.188, 1.369]],
    [[0.186, 1.1], [0.098, 1.1], [0.133, 1.446], [0.052, 1.435], [0.073, 1.488]],
    [[0.094, 1.1], [0.006, 1.1], [0.01, 1.519], [-0.071, 1.503], [-0.052, 1.558]],
    [[0.002, 1.1], [-0.086, 1.1], [-0.117, 1.499], [-0.195, 1.475], [-0.182, 1.532]],
    [[-0.09, 1.1], [-0.178, 1.1], [-0.227, 1.402], [-0.301, 1.367], [-0.296, 1.425]],
  ],
  // Fanned wide as it soars, a wedge of feathers all about as long, its end
  // round and softly scalloped.
  tailFront: [
    [0, -0.25],
    [0.09, -0.25],
    [0.13, -0.31],
    [0.415, -0.565],
  ],
  tailEnd: [
    [0, -0.754],
    [0.055, -0.743],
    [0.11, -0.744],
    [0.165, -0.723],
    [0.22, -0.712],
    [0.275, -0.679],
    [0.33, -0.654],
    [0.38, -0.61],
    [0.415, -0.565],
  ],
  tailHalf: 0.415,
  tailRoot: -0.3,
  tailLength: 0.45,
  tailFan: -0.15,
  // Long and flat-crowned, a heavy brow over its eye, the beak deep, with a
  // long hook.
  face: {
    x: 0.635, z: 0.03, size: 0.25,
    rings: [
      [0.6, 0.0, -0.1, -0.1], // inside its beak
      [0.59, 0.1, 0.03, -0.3],
      [0.52, 0.15, 0.09, -0.38],
      [0.42, 0.19, 0.19, -0.44],
      [0.25, 0.265, 0.285, -0.5],
      [0.0, 0.345, 0.36, -0.56],
      [-0.3, 0.4, 0.42, -0.61],
      [-0.55, 0.46, 0.43, -0.66],
    ],
    brow: 0.05,
    shelf: [[0.4, 0.0], [0.2, 0.065], [0.0, 0.118], [-0.2, 0.15], [-0.38, 0.16]],
    shelfThick: 0.062,
    eye: 0.125,
    culmen: [[0.45, 0.03], [0.56, 0.035], [0.665, 0.01], [0.775, -0.06], [0.88, -0.19], [0.93, -0.31], [0.925, -0.43], [0.875, -0.54]],
    edge: [[0.35, -0.3], [0.45, -0.31], [0.55, -0.33], [0.66, -0.355], [0.76, -0.38], [0.82, -0.41], [0.85, -0.46], [0.868, -0.54]],
    wide: [0.155, 0.15, 0.135, 0.115, 0.09, 0.06, 0.035, 0.0],
    lowerTop: [[0.3, -0.3], [0.45, -0.31], [0.6, -0.34], [0.72, -0.37], [0.79, -0.395]],
    lowerBottom: [[0.3, -0.42], [0.45, -0.425], [0.6, -0.43], [0.72, -0.43], [0.79, -0.4]],
  },
  // A red-shouldered hawk is 48 cm long; reaching out to strike, its leg below
  // its belly feathers is about a third of that: long legs,
  // and short, stout toes.
  wingRoot: 0.22, // at the sides of its broad body
  wingArch: 0.06,
  tailClose: 0.75,
  leg: { hip: [-0.04, -0.11], hipY: 0.085, holds: 0.44, length: 0.4, toe: 0.15, claw: 0.065, thick: 0.022 },
  tuckedFeet: true,
};

// The falcon, as a lanner, its outline measured from a photo of one seen from
// below: about as wide as the hawk but shorter. Its wings are long and reach
// straight out, broad at the arm, the leading edge bowed forward, narrowing
// over the hand to a rounded point; the tips of its flight feathers saw the
// trailing edge.
export const FALCON: Shape = {
  body: [
    // (its head is `face`)
    [0.2, 0.112, 0.082, 0.112, -0.005], // its short neck
    [0.13, 0.14, 0.096, 0.126, -0.01],
    [0.05, 0.15, 0.1, 0.13, -0.01], // a deep, rounded chest
    [-0.1, 0.134, 0.086, 0.108, 0.0],
    [-0.22, 0.108, 0.062, 0.074, 0.007], // its rump, where the tail begins
    [-0.34, 0.086, 0.038, 0.044, 0.011], // its coverts, lying over the tail
    [-0.45, 0.058, 0.023, 0.025, 0.012],
    [-0.54, 0.0, 0.0, 0.0, 0.012],
  ],
  keel: [0, 0],
  wingLead: [
    [0.06, 0.2], // rounding back into its shoulder, its head clear of it
    [0.13, 0.25],
    [0.25, 0.33],
    [0.45, 0.405],
    [0.6, 0.435],
    [0.75, 0.42], // the wrist
    [0.9, 0.39],
    [1.0, 0.36],
    [1.1, 0.33],
    [1.2, 0.29],
    [1.3, 0.25],
    [1.4, 0.2],
    [1.48, 0.15],
    [1.55, 0.08], // the tip
  ],
  wingTrail: [
    [0.06, -0.12],
    [0.25, -0.115],
    [0.45, -0.117],
    [0.6, -0.115],
    [0.75, -0.1],
    [0.9, -0.085],
    [1.0, -0.075],
    [1.1, -0.06],
    [1.2, -0.04],
    [1.3, -0.02],
    [1.4, 0.0],
    [1.48, 0.03],
    [1.55, 0.075],
  ],
  serrate: { from: 0.16, every: 0.085, depth: 0.022, round: false },
  wingThick: [[0.06, 0.04], [0.5, 0.034], [1.0, 0.022], [1.4, 0.01], [1.55, 0.0]],
  wingEnd: 1.55,
  fingers: [],
  tailFront: [
    [0, -0.15],
    [0.07, -0.15],
    [0.09, -0.25],
    [0.145, -0.69],
  ],
  tailEnd: [
    [0, -0.75],
    [0.05, -0.745],
    [0.1, -0.728],
    [0.145, -0.69],
  ],
  tailHalf: 0.145,
  tailRoot: -0.22,
  tailLength: 0.53,
  // Round, its crown a smooth dome, its cheeks full, its eye large; the
  // beak short and slim, starting no higher than the middle of its eye, under
  // a steep forehead, with a tooth behind its hook.
  face: {
    x: 0.367, z: 0.018, size: 0.175,
    rings: [
      [0.56, 0.0, -0.1, -0.1], // inside its beak
      [0.54, 0.12, 0.03, -0.27],
      [0.48, 0.165, 0.09, -0.33],
      [0.42, 0.215, 0.18, -0.385],
      [0.34, 0.27, 0.26, -0.44],
      [0.2, 0.345, 0.32, -0.505],
      [0.0, 0.405, 0.35, -0.565],
      [-0.25, 0.44, 0.36, -0.62],
      [-0.5, 0.47, 0.33, -0.66],
    ],
    brow: 0.025,
    shelf: [[0.36, 0.09], [0.2, 0.122], [0.0, 0.14], [-0.16, 0.13], [-0.3, 0.095]],
    shelfThick: 0.032,
    eye: 0.118,
    culmen: [[0.42, 0.1], [0.52, 0.07], [0.61, 0.015], [0.69, -0.055], [0.75, -0.14], [0.78, -0.225], [0.782, -0.3], [0.76, -0.375]],
    edge: [[0.3, -0.244], [0.42, -0.21], [0.5, -0.205], [0.58, -0.215], [0.65, -0.235], [0.7, -0.265], [0.727, -0.295], [0.753, -0.375]],
    wide: [0.185, 0.165, 0.14, 0.115, 0.088, 0.06, 0.034, 0.0],
    lowerTop: [[0.3, -0.244], [0.42, -0.21], [0.52, -0.21], [0.61, -0.228], [0.67, -0.25]],
    lowerBottom: [[0.3, -0.36], [0.42, -0.335], [0.52, -0.315], [0.61, -0.295], [0.67, -0.255]],
  },
  // A falcon's legs are shorter for its size, its toes long and slender.
  wingRoot: 0.15, // at its slim one's
  wingArch: 0,
  tailClose: 0.8,
  leg: { hip: [-0.07, -0.06], hipY: 0.045, holds: 0.3, length: 0.26, toe: 0.13, claw: 0.05, thick: 0.015 },
  tuckedFeet: false,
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
    const lift = 0.085 - 0.014 * k;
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
function tuckedFeet(out: number[]): void {
  const part = PART.leg;
  for (const side of [1, -1]) {
    const line = (a: Vec3, b: Vec3) => (t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, side * (a[1] + (b[1] - a[1]) * t), a[2] + (b[2] - a[2]) * t];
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
  if (shape.tuckedFeet) tuckedFeet(out);
  beak(shape, out);
  wing(shape, 1, out);
  wing(shape, -1, out);
  tail(shape, out);
  for (let i = RAPTOR_FLOATS - 1; i < out.length; i += RAPTOR_FLOATS) out[i] += kind * RAPTOR_PARTS;
  return new Float32Array(out);
}
