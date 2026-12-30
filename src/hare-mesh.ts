// The brown hare the eagle hunts (Falcon 3D), in four poses of one shape:
// sitting, stretched out running, bunched up between two bounds, and hanging
// limp from the talons. The side outlines of the first two are traced from
// photos on Wikimedia Commons (European_hare_(_Lepus_europaeus).jpg and
// Feldhase,_Lepus_europaeus_3a.JPG), the third from slow-motion film of one
// running (youtube.com/watch?v=GTLBKCcSh2w); the last is let go slack. In lengths of its head and body
// (about 60 cm), x forward, y up, z to its right; y = 0 at the top of its
// back, where the talons close, and on the ground its feet are HARE_HIGH below.

export const HARE_HIGH = 0.35;

type V = [number, number, number];
// A torso or head station: x, the top and bottom of the outline there, and half its width.
type Station = [number, number, number, number];
// A head ring of its own: its middle, the way to its top, and half its width.
interface Ring2 {
  c: [number, number];
  up: [number, number];
  w: number;
}
interface Pose {
  torso: Station[]; // rump to neck
  head: (Station | Ring2)[]; // neck to nose
  eye: V;
  ear: [V, V]; // the right ear's root and tip
  fore: V[]; // its right legs, from the body out to the toes
  hind: V[];
  tail: V;
  stagger?: number; // its left legs and ear set apart, to be seen beside the right
}

// From a photo's pixels: nose to the left, `unit` pixels to a head and body.
const traced = (unit: number, ground: number) => ({
  x: (px: number) => (290 - px) / unit,
  y: (py: number) => (ground - py) / unit - HARE_HIGH,
});

const sit = (): Pose => {
  const { x, y } = traced(500, 598);
  const s = (px: number, top: number, bottom: number, w: number): Station => [x(px), y(top), y(bottom), w / 500];
  const at = (px: number, py: number, z: number): V => [x(px), y(py), z / 500];
  return {
    torso: [s(448, 525, 545, 0), s(436, 480, 578, 45), s(402, 448, 594, 68), s(352, 424, 592, 72), s(302, 423, 578, 62), s(262, 428, 560, 50), s(232, 420, 528, 38), s(208, 402, 480, 28)],
    head: [s(226, 396, 458, 24), s(212, 388, 466, 31), s(192, 389, 467, 31), s(170, 399, 462, 24), s(150, 418, 457, 15), s(137, 434, 447, 4)],
    eye: at(186, 408, 29),
    ear: [at(214, 394, 18), at(248, 296, 34)],
    fore: [at(262, 515, 30), at(260, 562, 26), at(258, 590, 24), at(238, 597, 24)],
    hind: [at(372, 540, 54), at(345, 578, 60), at(385, 590, 56), at(308, 596, 52)],
    tail: at(442, 578, 0),
  };
};

const run = (): Pose => {
  const { x, y } = traced(270, 525);
  const s = (px: number, top: number, bottom: number, w: number): Station => [x(px), y(top), y(bottom), w / 270];
  const at = (px: number, py: number, z: number): V => [x(px), y(py), z / 270];
  return {
    torso: [s(390, 450, 470, 0), s(378, 440, 495, 20), s(350, 434, 508, 33), s(312, 437, 505, 34), s(268, 443, 503, 31), s(228, 446, 500, 29), s(204, 445, 492, 23), s(190, 440, 480, 17)],
    head: [s(197, 437, 468, 12), s(188, 431, 473, 16), s(177, 430, 476, 17), s(165, 437, 476, 13), s(155, 449, 473, 8), s(149, 458, 467, 2)],
    eye: at(169, 447, 16),
    ear: [at(179, 433, 9), at(186, 376, 17)],
    fore: [at(212, 490, 20), at(188, 508, 17), at(140, 515, 15), at(102, 515, 15)],
    hind: [at(355, 478, 28), at(392, 487, 28), at(436, 496, 24), at(466, 516, 24)],
    tail: at(392, 452, 0),
  };
};

// Bunched up in the gallop: the back arched high, the hind feet coming forward
// under the belly past the fore feet's place.
const gather = (): Pose => {
  const { x, y } = traced(690, 475);
  const X = (px: number) => x(px - 101); // (so that its middle is where the others' are)
  const s = (px: number, top: number, bottom: number, w: number): Station => [X(px), y(top), y(bottom), w / 690];
  const at = (px: number, py: number, z: number): V => [X(px), y(py), z / 690];
  return {
    torso: [s(650, 240, 270, 0), s(625, 180, 340, 50), s(570, 120, 370, 76), s(490, 102, 370, 84), s(400, 115, 385, 76), s(330, 150, 385, 70), s(280, 180, 380, 56), s(230, 195, 350, 44)],
    head: [s(255, 200, 335, 32), s(182, 195, 315, 36), s(155, 195, 315, 38), s(128, 205, 310, 30), s(100, 240, 305, 18), s(80, 285, 300, 5)],
    eye: at(122, 240, 36),
    ear: [at(165, 208, 20), at(102, 75, 40)],
    fore: [at(330, 320, 45), at(385, 400, 39), at(400, 455, 35), at(372, 472, 35)],
    hind: [at(565, 290, 66), at(595, 350, 70), at(515, 425, 64), at(445, 455, 60)],
    tail: at(655, 320, 0),
  };
};

// Hanging from the claws by its back, as in a photo of one carried off: humped
// under them, its head hung down with the ears out to the side, its legs
// dangling straight.
const hang = (): Pose => {
  // The head is shaped level, from the neck to the nose, then let drop.
  const pivot = [0.25, -0.4];
  const [cos, sin] = [Math.cos(-2), Math.sin(-2)];
  const drop = (x: number, y: number): [number, number] => [pivot[0] + x * cos - y * sin, pivot[1] + x * sin + y * cos];
  const nodding = (along: number, half: number, w: number): Ring2 => ({ c: drop(along, 0), up: [-sin * half, cos * half], w });
  return {
    torso: [[-0.3, -0.2, -0.28, 0], [-0.27, -0.11, -0.37, 0.11], [-0.18, -0.035, -0.43, 0.17], [-0.06, 0, -0.45, 0.175], [0.06, -0.01, -0.46, 0.15], [0.15, -0.08, -0.47, 0.125], [0.22, -0.18, -0.48, 0.1], [0.27, -0.29, -0.49, 0.075]],
    head: [nodding(-0.05, 0.07, 0.062), nodding(0, 0.085, 0.082), nodding(0.06, 0.078, 0.08), nodding(0.12, 0.052, 0.062), nodding(0.165, 0.032, 0.042), nodding(0.19, 0.008, 0.01)],
    eye: [...drop(0.075, 0.03), 0.077],
    ear: [[0.3, -0.44, 0.05], [0.58, -0.37, 0.13]],
    fore: [[0.1, -0.36, 0.08], [0.09, -0.54, 0.085], [0.04, -0.68, 0.08], [-0.01, -0.73, 0.078]],
    hind: [[-0.17, -0.3, 0.11], [-0.25, -0.46, 0.13], [-0.24, -0.66, 0.12], [-0.3, -0.83, 0.11]],
    tail: [-0.3, -0.22, 0],
    stagger: 0.14,
  };
};

const BACK: V = [0.33, 0.235, 0.13];
const FLANK: V = [0.55, 0.37, 0.19];
const BELLY: V = [0.82, 0.78, 0.69];
const DARK: V = [0.045, 0.032, 0.022];
const INSIDE: V = [0.62, 0.5, 0.4];
const AMBER: V = [0.4, 0.22, 0.05];

const SIDES = 10;
// A ring round `c`, out to `a` and to `b` from it.
interface Ring {
  c: V;
  a: V;
  b: V;
  colour: (cos: number, sin: number) => V;
}

const add = (p: V, q: V, k = 1): V => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const sub = (p: V, q: V): V => add(p, q, -1);
const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p: V): V => {
  const l = Math.hypot(...p) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
};

// The hare in one pose, as tubes of rings, the same tubes in every pose.
function tubes(p: Pose): Ring[][] {
  const fur = (belly: number) => (_: number, sin: number): V => (sin > 0.45 ? BACK : sin > -belly ? FLANK : BELLY);
  const body = (stations: (Station | Ring2)[], belly: number): Ring[] =>
    stations.map((s) => {
      const { c, up, w } = Array.isArray(s) ? { c: [s[0], (s[1] + s[2]) / 2], up: [0, (s[1] - s[2]) / 2], w: s[3] } : s;
      return { c: [c[0], c[1], 0], a: [0, 0, w], b: [up[0], up[1], 0], colour: fur(belly) };
    });
  // A limb through `points`, round, `radii` thick.
  const limb = (points: V[], radii: number[], colour: V): Ring[] =>
    points.map((c, i) => {
      const along = unit(sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]));
      const a = unit(cross(along, [0, 0.1, 1]));
      const b = unit(cross(a, along));
      const r = radii[i];
      return { c, a: [a[0] * r, a[1] * r, a[2] * r], b: [b[0] * r, b[1] * r, b[2] * r], colour: () => colour };
    });
  // A blob at `c`, `r` along x, y and z.
  const blob = (c: V, r: V, colour: (cos: number, sin: number) => V): Ring[] =>
    [-1, -0.7, 0, 0.7, 1].map((u) => {
      const w = Math.sqrt(1 - u * u);
      return { c: add(c, [r[0], 0, 0], u), a: [0, 0, r[2] * w], b: [0, r[1] * w, 0], colour };
    });
  const out = [body(p.torso, 0.7), body(p.head, 0.8)];
  for (const side of [1, -1]) {
    const flip = (v: V): V => [v[0], v[1], v[2] * side];
    const apart = side < 0 ? (p.stagger ?? 0) : 0;
    const [root, tip] = p.ear.map(flip);
    tip[1] -= apart;
    // An ear: a leaf, wide in the middle and thin through, black at its tip.
    const along = sub(tip, root);
    const wide = unit(cross(along, [0, 0.25, side]));
    const thin = unit(cross(wide, along));
    out.push([0, 0.22, 0.5, 0.74, 0.8, 1].map((u) => {
      const w = [0.03, 0.046, 0.052, 0.04, 0.034, 0.004][[0, 0.22, 0.5, 0.74, 0.8, 1].indexOf(u)];
      return {
        c: add(root, along, u),
        a: [wide[0] * w, wide[1] * w, wide[2] * w],
        b: [thin[0] * 0.008, thin[1] * 0.008, thin[2] * 0.008],
        colour: (cos: number) => (u > 0.76 ? DARK : u > 0.15 && Math.abs(cos) < 0.5 ? INSIDE : BACK),
      };
    }));
    // (Only below where it leaves the body.)
    const set = (leg: V[], by: number) => leg.map(flip).map((v, i): V => [v[0] + (by * i) / 3, v[1] + (Math.abs(by) * i) / 4, v[2]]);
    out.push(limb(set(p.fore, apart), [0.06, 0.038, 0.027, 0.022], FLANK));
    out.push(limb(set(p.hind, -apart), [0.12, 0.08, 0.036, 0.024], FLANK));
    out.push(blob(flip(p.eye), [0.019, 0.019, 0.01], (cos, sin) => (Math.abs(sin) < 0.5 && cos * side > 0 ? DARK : AMBER)));
  }
  out.push(blob(p.tail, [0.05, 0.045, 0.035], (_, sin) => (sin > 0.5 ? DARK : [0.92, 0.9, 0.86])));
  return out;
}

// Its mesh: for each vertex, where it is in each pose (sitting, running,
// hanging, bunched), which way it faces in each, and its colour.
export const HARE_FLOATS = 27;
export function hareMesh(): { vertices: Float32Array<ArrayBuffer>; indices: Uint16Array<ArrayBuffer> } {
  const poses = [sit(), run(), hang(), gather()].map(tubes);
  const indices: number[] = [];
  const colours: V[] = [];
  const at: V[][] = poses.map(() => []);
  poses[0].forEach((rings, t) => {
    const base = colours.length;
    rings.forEach((ring, i) => {
      for (let j = 0; j < SIDES; j++) {
        const [cos, sin] = [Math.cos((j / SIDES) * 2 * Math.PI), Math.sin((j / SIDES) * 2 * Math.PI)];
        colours.push(ring.colour(cos, sin));
        poses.forEach((pose, k) => {
          const r = pose[t][i];
          at[k].push(add(add(r.c, r.a, cos), r.b, sin));
        });
        if (i + 1 < rings.length) {
          const [p, q] = [base + i * SIDES + j, base + i * SIDES + ((j + 1) % SIDES)];
          indices.push(p, q, p + SIDES, q, q + SIDES, p + SIDES);
        }
      }
    });
  });
  // Each vertex faces the way its faces do, out from its ring's middle.
  const normals = at.map((points) => {
    const n: V[] = points.map(() => [0, 0, 0]);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
      const face = cross(sub(points[b], points[a]), sub(points[c], points[a]));
      for (const v of [a, b, c]) n[v] = add(n[v], face);
    }
    let v = 0;
    poses[0].forEach((rings, t) => rings.forEach((_, i) => {
      const k = at.indexOf(points);
      let sense = 0;
      for (let j = 0; j < SIDES; j++) sense += n[v + j].reduce((s, x, d) => s + x * (points[v + j][d] - poses[k][t][i].c[d]), 0);
      for (let j = 0; j < SIDES; j++, v++) n[v] = unit(add([0, 0, 0], n[v], sense < 0 ? -1 : 1));
    }));
    return n;
  });
  const vertices = new Float32Array(colours.length * HARE_FLOATS);
  colours.forEach((colour, v) => vertices.set([...at.flatMap((p) => p[v]), ...normals.flatMap((n) => n[v]), ...colour], v * HARE_FLOATS));
  return { vertices, indices: new Uint16Array(indices) };
}
