// The bird of prey as a solid, so it looks like a hawk from any side and not
// like crossed cards. Seen from above it keeps the outline it was first drawn
// with: long broad wings with a ragged trailing edge ending in five splayed
// primaries ("fingers"), a short head with a hooked beak, a heavy body and a
// broad fanned tail with a notched end. Each part is given thickness: a
// rounded body, wings with an airfoil's section, a thin tail. In the units of
// the bird shapes in birds.wgsl: x forward, y to its left, z up.
//
// Each vertex is 8 floats, as HawkVertex in birds.wgsl: position and where
// it lies on its part, for its feathers (across a wing from its leading edge,
// 0, to its trailing edge, 1; along a finger from its root to its tip; along
// the tail to its end), then the outward normal and which part it is (PART).
// Wings and fingers beat (past HAWK_ROOT from its middle); the body and tail
// do not.

export const HAWK_FLOATS = 8;

const PART = { body: 0, wing: 1, finger: 2, tail: 3 }; // as in birds.wgsl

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

// The body, beak to tail, as rings round it: [x, half width, height above
// its line, depth below it, its line's height]. Its half width, seen from
// above, is as the outline was drawn: a broad chest and shoulders.
const BODY: [number, number, number, number, number][] = [
  [0.86, 0.0, 0.0, 0.0, -0.03], // the hooked tip of the beak
  [0.8, 0.04, 0.03, 0.03, -0.01],
  [0.76, 0.1, 0.055, 0.05, 0.005],
  [0.67, 0.15, 0.075, 0.065, 0.01], // the head
  [0.56, 0.17, 0.07, 0.08, 0.0],
  [0.42, 0.26, 0.08, 0.11, -0.01], // the shoulders
  [0.22, 0.31, 0.085, 0.13, -0.01],
  [-0.04, 0.29, 0.08, 0.11, 0.0],
  [-0.3, 0.19, 0.05, 0.06, 0.01], // where the tail begins
  [-0.4, 0.12, 0.028, 0.03, 0.012],
  [-0.45, 0.0, 0.0, 0.0, 0.012], // inside the tail
];

function body(out: number[]): void {
  const keys = BODY.map((b) => b[0]);
  const at = (k: number, smooth: boolean) => curve(BODY.map((b): Point => [-b[0], b[k]]), smooth);
  const width = at(1, false);
  const top = at(2, true);
  const bottom = at(3, true);
  const line = at(4, true);
  tube(steps(BODY[0][0], BODY[BODY.length - 1][0], 50, keys), 18, (x, v) => {
    const a = v * 2 * Math.PI;
    const s = Math.sin(a);
    // A little squarer than an ellipse, so its outline from above is full.
    const across = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.8);
    return [x, Math.max(width(-x), 0) * across, line(-x) + Math.max(s > 0 ? top(-x) : bottom(-x), 0) * s];
  }, PART.body, out);
}

// A wing's arm and hand, from inside the body out to where the fingers
// spread, as the outline was drawn: [y, leading edge x, trailing edge x].
const WING_LEAD: Point[] = [
  [0.12, 0.34],
  [0.17, 0.34],
  [0.55, 0.42],
  [0.95, 0.38],
  [1.18, 0.28],
];
const WING_TRAIL_LINE: Point[] = [
  [0.12, -0.18],
  [0.17, -0.18],
  [0.22, -0.196],
];
// The ragged trailing edge, the tips of the secondaries: from each notch
// back to a tip and on to the next notch.
const NOTCHES: Point[] = [
  [0.22, -0.196], [0.305, -0.241], [0.391, -0.286], [0.476, -0.331], [0.562, -0.368], [0.647, -0.355],
  [0.733, -0.343], [0.818, -0.33], [0.904, -0.317], [0.989, -0.286], [1.075, -0.234], [1.16, -0.182],
];
const TIPS: Point[] = [
  [0.283, -0.284], [0.368, -0.329], [0.454, -0.374], [0.539, -0.419], [0.625, -0.414], [0.71, -0.401],
  [0.795, -0.388], [0.881, -0.375], [0.966, -0.355], [1.052, -0.303], [1.137, -0.251],
];
const WING_TRAIL: Point[] = [
  ...WING_TRAIL_LINE.slice(0, -1),
  ...NOTCHES.flatMap((n, i): Point[] => (i < TIPS.length ? [n, TIPS[i]] : [n])),
  [1.18, -0.18],
];
const WING_END = 1.18;

// The five fingers, front to back: where each leaves the hand (y 1.1, its
// front and back x), where it narrows to its tip (front and back), and its tip.
const FINGERS: [Point, Point, Point, Point, Point][] = [
  [[0.278, 1.1], [0.19, 1.1], [0.35, 1.463], [0.268, 1.481], [0.317, 1.509]],
  [[0.186, 1.1], [0.098, 1.1], [0.191, 1.519], [0.107, 1.521], [0.15, 1.558]],
  [[0.094, 1.1], [0.006, 1.1], [0.017, 1.511], [-0.066, 1.495], [-0.032, 1.54]],
  [[0.002, 1.1], [-0.086, 1.1], [-0.142, 1.448], [-0.219, 1.414], [-0.196, 1.465]],
  [[-0.09, 1.1], [-0.178, 1.1], [-0.267, 1.359], [-0.333, 1.307], [-0.323, 1.363]],
];

function wing(side: number, out: number[]): void {
  const lead = curve(WING_LEAD);
  const trail = curve(WING_TRAIL);
  const thick = curve([[0.12, 0.05], [0.55, 0.04], [0.95, 0.024], [1.14, 0.014], [WING_END, 0.0]], true);
  const keys = [...WING_LEAD, ...WING_TRAIL].map((p) => p[0]);
  tube(steps(0.12, WING_END, 60, keys), 16, (y, v) => {
    const [x, z, c] = section(lead(y), trail(y), thick(y), v);
    return [x, side * y, z, c];
  }, PART.wing, out);

  // Each finger, a long feather from inside the hand to its tip.
  for (const [baseFront, baseBack, tipFront, tipBack, tip] of FINGERS) {
    const narrow = 0.88; // of the way along, it starts to narrow to its tip
    const lerp = (a: Point, b: Point, u: number): Point => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    // From a little inside the hand, so it grows out of it.
    const start = lerp(baseFront, tipFront, -0.15);
    const startBack = lerp(baseBack, tipBack, -0.15);
    tube(steps(0, 1, 16, [narrow]), 10, (t, v) => {
      let front: Point;
      let back: Point;
      if (t < narrow) {
        front = lerp(start, tipFront, t / narrow);
        back = lerp(startBack, tipBack, t / narrow);
      } else {
        const u = (t - narrow) / (1 - narrow);
        front = lerp(tipFront, tip, u);
        back = lerp(tipBack, tip, u);
      }
      const thickness = 0.012 * (1 - t) + 0.002 * Math.sqrt(Math.max(1 - t, 0));
      const [, z, c] = section(0, 1, thickness, v);
      const p = lerp(front, back, c);
      return [p[0], side * p[1], z + 0.01, t];
    }, PART.finger, out);
  }
}

// The tail, fanned, its end notched as the outline was drawn: across it,
// [y, its front edge x (inside the body, then along its flared side), its end].
const TAIL_FRONT: Point[] = [
  [0, -0.25],
  [0.19, -0.25],
  [0.192, -0.3],
  [0.31, -0.68],
];
const TAIL_END: Point[] = [
  [0, -0.76],
  [0.06, -0.72],
  [0.12, -0.75],
  [0.18, -0.7],
  [0.24, -0.73],
  [0.31, -0.68],
];

function tail(out: number[]): void {
  const front = curve(TAIL_FRONT);
  const end = curve(TAIL_END);
  const keys = [...TAIL_FRONT, ...TAIL_END].flatMap((p) => [p[0], -p[0]]);
  tube(steps(-0.31, 0.31, 62, keys), 12, (y, v) => {
    const half = Math.abs(y);
    const edge = 1 - Math.pow(half / 0.31, 6); // thinning to its sides
    const [x, z] = section(front(half), end(half), 0.03 * edge, v);
    // How far along the tail, from the body (x -0.3) to its middle's end.
    return [x, y, z + 0.012, Math.min(Math.max((-0.3 - x) / 0.46, 0), 1)];
  }, PART.tail, out);
}

export function hawkMesh(): Float32Array {
  const out: number[] = [];
  body(out);
  wing(1, out);
  wing(-1, out);
  tail(out);
  return new Float32Array(out);
}
