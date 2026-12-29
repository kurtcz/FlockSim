// The lone trees among the fields, as they stand in relief near the eye:
// grown by an L-system, then baked into an atlas of pictures (impostors)
// that the ground's ray-march looks up instead of drawing the trees.
//
// Each of TREE_KINDS trees is seen from TREE_VIEWS × TREE_VIEWS directions
// over the upper half of the sky, laid out hemi-octahedrally (see view_way),
// each view a picture of TREE_COARSE or TREE_FINE pixels a side. Two pictures to a view:
//   look: rgb the surface's normal (in the tree's own frame, × 0.5 + 0.5), a how much of the pixel it covers;
//   more: r how far toward the eye it stands from the tree's middle plane, g how much sky reaches it,
//         b 1 for bark, 0 for leaves, a the leaves' tint (for bark, how far up the tree it is).
// The tree stands in a sphere of radius 1 about its middle, its foot at
// y = -TREE_HALF and its top at most TREE_HALF; a view's picture spans the
// sphere's disc, TREE_MARGIN of the way to the tile's edges. Kept in step
// with the constants of the same names in birds.wgsl.
//
// No DOM here: bakeTree runs in workers (trees-worker.ts, tree-baking.ts).

// A tile's pixels. The fine atlas shows the leaves close up, and takes some 225 MB of the GPU's memory;
// the coarse one, 77 MB, is for phones, for Low, and until the fine one is baked.
export const TREE_COARSE = 112;
export const TREE_FINE = 192;
export const TREE_VIEWS = 6;
export const TREE_KINDS = 16; // four across in the atlas, which has room for sixteen
export const TREE_ACROSS = 4;
export const TREE_DOWN = 4;
export const treeLevels = (tile: number): number => (tile > TREE_COARSE ? 6 : 5); // mip levels, down to tiles of 6 or 7 pixels
export const TREE_HALF = 0.8;
const SHRUB_HALF = 0.55; // for a shrub, which is wider than tall and so fills its picture
export const TREE_MARGIN = 0.94;

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.sqrt(dot(a, a));
const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
// `v` turned by `angle` about the unit `axis`.
function turn(v: V3, axis: V3, angle: number): V3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)));
}

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Growing: the L-system ---
//
// Symbols, read by a turtle (as in The Algorithmic Beauty of Plants):
//   I  the bare trunk;  S  a length of trunk between two limbs;  F  a branch's length;  H  half of one
//   A  a bud, its tip in leaf;  ~  a slight bend
//   +  -  turn left, right;  &  ^  pitch down, up;  ,  pitch down a little;  /  \  roll
//   [  ]  start and end a branch;  !  thinner;  "  shorter;  L  a clump of leaves

interface Kind {
  seed: number;
  steps: number; // rewritings
  pitch: number; // degrees a branch leans out from its parent
  roll: number; // degrees for each /
  shorter: number; // each " shortens by this
  thinner: number; // each ! thins by this
  droop: number; // how much branches bend toward the ground as they grow
  trunk: number; // the trunk below the crown, in first branches' lengths
  leaf: number; // a leaf clump's radius, in branch lengths
  pairs: number; // how often a bud puts out two branches, not three
  leader: number; // how often it puts out two and goes on itself
  limbs?: number; // how many limbs leave the trunk, one above another, before it ends in a fork
  girth?: number; // the trunk's width, as a multiple of the usual
  leafFrom?: number; // the least depth at which a bud's tip is in leaf (2 if not given)
  evergreen?: boolean; // in leaf in winter too
  keepsDead?: boolean; // many of its leaves stay on it, dead and dry, all winter
  whorled?: 'cone' | 'column' | 'pine'; // grown whorl by whorl from a leader instead (see whorled and pined)
  stems?: number; // a shrub: so many stems from the ground, leaning out all round, and no trunk
  needles?: boolean; // its leaves are tufts of needles, thin and with gaps between them
  airy?: boolean; // a cone open enough to see through, its boughs uneven
  wind?: number; // grown in a wind that always blows toward +x: how hard it bends each length of branch, and cuts back what stands into it
  trees?: boolean; // though of many stems, as tall as a tree's picture (it stands on the tree's foot, not a shrub's)
  spiny?: boolean; // its shoots clothed in spines, standing up in tufts, their tips in flower (tint 1)
}

// Tree kinds, in the order the atlas and birds.wgsl (lone_tree_kind) have them. The atlas holds the first
// TREE_KINDS; those after them stand, on the coast, in the places of kinds that it hasn't (see COAST_KINDS).
const KINDS: Kind[] = [
  // A broad oak, its trunk massive, its crown great and rounded.
  { seed: 11, steps: 9, pitch: 40, roll: 27, shorter: 0.8, thinner: 0.68, droop: 0.04, trunk: 1.2, leaf: 0.85, pairs: 0.3, leader: 0.1, limbs: 4, girth: 1.9, leafFrom: 3, keepsDead: true },
  // A taller lime, its leader going on up through the crown.
  { seed: 23, steps: 8, pitch: 30, roll: 25, shorter: 0.8, thinner: 0.62, droop: 0.02, trunk: 1.1, leaf: 0.72, pairs: 0.2, leader: 0.45, limbs: 7 },
  // A spreading field maple, its crown low and wide.
  { seed: 37, steps: 8, pitch: 44, roll: 29, shorter: 0.78, thinner: 0.6, droop: 0.07, trunk: 1.25, leaf: 0.8, pairs: 0.25, leader: 0.05, limbs: 4 },
  // A young ash, sparser.
  { seed: 51, steps: 7, pitch: 32, roll: 23, shorter: 0.8, thinner: 0.62, droop: 0.03, trunk: 1.0, leaf: 0.65, pairs: 0.4, leader: 0.3, limbs: 5 },
  // An old oak: a short, massive trunk, great limbs leaning far out, low and level,
  // and a crown wider than it is tall.
  { seed: 61, steps: 9, pitch: 47, roll: 31, shorter: 0.8, thinner: 0.7, droop: 0.03, trunk: 1.65, leaf: 0.8, pairs: 0.35, leader: 0, limbs: 3, girth: 2.4, leafFrom: 3 },
  // A Norway spruce, a dark spire.
  { seed: 71, steps: 0, pitch: 0, roll: 0, shorter: 0, thinner: 0, droop: 0.12, trunk: 0, leaf: 0.3, pairs: 0, leader: 0, evergreen: true, whorled: 'cone' },
  // A Scots pine: a tall trunk, bare below and going on to the top, with uneven
  // boughs, bare inside, holding separate pads of needles at their ends.
  { seed: 83, steps: 0, pitch: 0, roll: 0, shorter: 0, thinner: 0, droop: 0, trunk: 0, leaf: 0.62, pairs: 0, leader: 0, evergreen: true, whorled: 'pine' },
  // A Lombardy poplar: every branch turning up, a narrow column.
  { seed: 97, steps: 0, pitch: 0, roll: 0, shorter: 0, thinner: 0, droop: 0, trunk: 0, leaf: 0.62, pairs: 0, leader: 0, whorled: 'column' },
  // A birch: slender, its crown light and open, its twigs hanging.
  { seed: 109, steps: 8, pitch: 30, roll: 27, shorter: 0.78, thinner: 0.56, droop: 0.14, trunk: 1.1, leaf: 0.5, pairs: 0.35, leader: 0.5, limbs: 7, girth: 0.55 },
  // A beech: a massive, smooth grey trunk, limbs rising steeply and fanning
  // out into a great, dense dome.
  { seed: 127, steps: 9, pitch: 27, roll: 26, shorter: 0.8, thinner: 0.68, droop: 0.06, trunk: 1.05, leaf: 0.95, pairs: 0.15, leader: 0.45, limbs: 5, girth: 1.9, leafFrom: 3 },
  // An orchard's fruit tree: a short trunk, and a few limbs leaning well out
  // round an open middle, the crown low and ragged.
  { seed: 139, steps: 7, pitch: 42, roll: 28, shorter: 0.8, thinner: 0.64, droop: 0.03, trunk: 1.25, leaf: 0.42, pairs: 0.35, leader: 0.05, limbs: 3, girth: 1.1, leafFrom: 3 },
  // A European larch: a narrow, pointed cone, loose and uneven, its thin boughs
  // hanging a little and turned up at their tips; bare in winter, its trunk
  // straight to the top.
  { seed: 151, steps: 0, pitch: 0, roll: 0, shorter: 0, thinner: 0, droop: 0.1, trunk: 0, leaf: 0.25, pairs: 0, leader: 0, whorled: 'cone', airy: true },
  // Shrubs, for the hedges and the scrub. A hawthorn: round, dense, in leaf to the ground.
  { seed: 163, steps: 6, pitch: 44, roll: 27, shorter: 0.8, thinner: 0.62, droop: 0.03, trunk: 0.35, leaf: 0.8, pairs: 0.3, leader: 0.15, girth: 0.6, stems: 8 },
  // A hazel: many stems from one stool, rising steeply and arching over.
  { seed: 173, steps: 6, pitch: 30, roll: 27, shorter: 0.82, thinner: 0.62, droop: 0.09, trunk: 0.3, leaf: 0.75, pairs: 0.3, leader: 0.35, girth: 0.5, stems: 10 },
  // A dwarf pine: boughs lying along the ground, all turned up at their ends.
  { seed: 181, steps: 5, pitch: 56, roll: 27, shorter: 0.84, thinner: 0.66, droop: 0.02, trunk: 0.7, leaf: 0.7, pairs: 0.4, leader: 0.3, girth: 0.7, stems: 11, evergreen: true, needles: true },
  // Blackthorn, willow, alpenrose: ragged, twigs and shoots sticking out.
  { seed: 191, steps: 6, pitch: 50, roll: 27, shorter: 0.8, thinner: 0.58, droop: 0.02, trunk: 0.3, leaf: 0.5, pairs: 0.35, leader: 0.35, girth: 0.45, stems: 8 },
  // A hawthorn on a sea cliff: its trunk leaning from the wind, every shoot
  // on its windward side burnt back, the crown a flat, dense thatch streaming inland.
  { seed: 211, steps: 9, pitch: 42, roll: 28, shorter: 0.8, thinner: 0.66, droop: 0.02, trunk: 1.15, leaf: 0.4, pairs: 0.3, leader: 0.15, limbs: 4, girth: 1.0, leafFrom: 3, wind: 0.34 },
  // Gorse: a mound of many stiff stems, forking close, all spines, its shoots standing up.
  { seed: 223, steps: 6, pitch: 36, roll: 27, shorter: 0.8, thinner: 0.6, droop: 0, trunk: 0.25, leaf: 0.5, pairs: 0.3, leader: 0.35, girth: 0.4, stems: 13, evergreen: true, spiny: true },
  // A Utah juniper: a dense, rounded crown nearly to the ground, on a few short, twisted stems.
  { seed: 241, steps: 7, pitch: 43, roll: 31, shorter: 0.8, thinner: 0.7, droop: 0.01, trunk: 0.42, leaf: 0.5, pairs: 0.3, leader: 0.12, girth: 1.5, stems: 6, evergreen: true, needles: true, trees: true },
  // An old one, open and ragged, much of its grey wood bare.
  { seed: 263, steps: 7, pitch: 47, roll: 33, shorter: 0.79, thinner: 0.72, droop: -0.01, trunk: 0.7, leaf: 0.42, pairs: 0.5, leader: 0.2, girth: 2.1, stems: 4, leafFrom: 4, evergreen: true, needles: true, trees: true },
  // Sagebrush: twisted, half-bare stems under a ragged top of upright, silvery shoots.
  { seed: 277, steps: 6, pitch: 36, roll: 27, shorter: 0.82, thinner: 0.62, droop: -0.04, trunk: 0.5, leaf: 0.4, pairs: 0.45, leader: 0.35, girth: 0.6, stems: 9, leafFrom: 3, evergreen: true, needles: true },
  // Rabbitbrush: a dome of many fine stems, all rising from the foot.
  { seed: 293, steps: 6, pitch: 24, roll: 27, shorter: 0.86, thinner: 0.62, droop: -0.03, trunk: 0.3, leaf: 0.34, pairs: 0.45, leader: 0.45, girth: 0.32, stems: 16, evergreen: true, needles: true },
  // Bunchgrass: a tuft of blades, arching over.
  { seed: 307, steps: 3, pitch: 14, roll: 27, shorter: 0.95, thinner: 0.6, droop: 0.12, trunk: 0.1, leaf: 0.3, pairs: 0.5, leader: 0.5, girth: 0.16, stems: 34, evergreen: true, needles: true },
];

// On the coast, which has no orchards and no dwarf pines: [the place in the atlas, the kind that stands in it].
export const COAST_KINDS: readonly (readonly [number, number])[] = [
  [10, 16],
  [14, 17],
];

// In the red canyons, which have no conifers of the north and no hedges: so too.
export const CANYON_KINDS: readonly (readonly [number, number])[] = [
  [5, 18],
  [6, 19],
  [14, 20],
  [12, 21],
  [13, 22],
];

function grow(kind: Kind, rnd: () => number): string {
  // A bud grows a length of branch, with leaves along it, putting out side
  // branches one after another, each on another side, and going on itself: no
  // real branch splits into all of its own at one point.
  const rules: [number, string][] = [
    [1 - kind.pairs - kind.leader, 'FL[&"!A]/////~HL[&"!A]///////~H[,"A]'],
    [kind.pairs, 'FL[&"!A]////////~H[,"A]'],
    [kind.leader, 'FL[&"!A]////////~HL[&"!A]/////~H["A]'],
  ];
  const bud = (steps: number): string => {
    if (steps <= 0) return 'A';
    let pick = rnd();
    let to = rules[rules.length - 1][1];
    for (const [p, rule] of rules) {
      if (pick < p) {
        to = rule;
        break;
      }
      pick -= p;
    }
    return to.replace(/A/g, () => bud(steps - 1));
  };
  if (kind.stems) {
    let s = 'I';
    for (let n = 0; n < kind.stems; n++) s += `[${n % 4 ? '&' : ','}!${bud(kind.steps - 1 - (n % 3 === 2 ? 1 : 0))}]/////`;
    return s;
  }
  // The trunk goes on up through the crown, its limbs leaving it one above
  // another, the higher the younger and so the shorter.
  const limbs = kind.limbs ?? 0;
  let s = kind.wind ? 'IIIII' : 'I'; // (bent by the wind, in short lengths)
  for (let n = 0; n < limbs; n++) {
    const young = Math.floor((n * 2) / limbs);
    s += `[&${'"'.repeat(young)}!${bud(kind.steps - 1 - young)}]/////~S`;
  }
  return `${s}["${bud(kind.steps - 2)}]`;
}

interface Branch {
  a: V3;
  b: V3;
  width: number;
  tip: number; // its width at `b`
}
interface Leaf {
  at: V3;
  size: number;
  tint: number;
  way?: V3; // on a whorled conifer: how its twigs lie, along the bough or out to its side
  edge?: number; // and how far out along the bough: 0 at the trunk, 1 at its end
}

// The turtle walks the string: the branches it draws and the leaves it puts out.
function walk(s: string, kind: Kind, rnd: () => number): { branches: Branch[]; leaves: Leaf[] } {
  const rad = Math.PI / 180;
  const jitter = (deg: number) => deg * rad * (0.75 + 0.5 * rnd());
  type Turtle = { p: V3; h: V3; l: V3; u: V3; length: number; width: number; depth: number };
  let t: Turtle = { p: [0, 0, 0], h: [0, 1, 0], l: [-1, 0, 0], u: [0, 0, 1], length: 1, width: 0.32 * (kind.girth ?? 1), depth: 0 };
  const stack: Turtle[] = [];
  const branches: Branch[] = [];
  const leaves: Leaf[] = [];
  const down: V3 = [0, -1, 0];
  const wind = kind.wind ?? 0;
  // What the wind lets stand: under a roof rising from low on the windward side to nearly level.
  const cut = (p: V3) => p[1] > kind.trunk + 0.6 + 0.85 * Math.sqrt(Math.max(p[0] + 0.6, 0)) || p[0] < -0.5;
  // Where it left no leaves: whole sprays of them, so that light falls through the crown.
  const thin = (p: V3) => {
    if (wind === 0) return false;
    const chance = Math.sin(Math.floor(p[0] / 0.42) * 127.1 + Math.floor(p[1] / 0.3) * 311.7 + Math.floor(p[2] / 0.42) * 74.7) * 43758.5453;
    return chance - Math.floor(chance) < 0.42;
  };
  let skip = 0; // how deep in a branch cut off
  for (const ch of s) {
    if (skip > 0) {
      if (ch === '[') skip++;
      else if (ch === ']' && --skip === 0) t = stack.pop() ?? t;
      continue;
    }
    switch (ch) {
      case 'I':
      case 'S':
      case 'H':
      case 'F': {
        const step = ch === 'I' ? kind.trunk / (wind > 0 ? 5 : 1) : t.length * (0.8 + 0.4 * rnd()) * (ch === 'F' ? 0.5 : ch === 'H' ? 0.3 : 0.42);
        const q = add(t.p, mul(t.h, step));
        // Each thins a little along its length: a branch, to `thinner` in all.
        const tip = t.width * (ch === 'S' ? 0.78 : ch === 'I' && wind > 0 ? 0.95 : Math.pow(kind.thinner, 1 / 3));
        branches.push({ a: t.p, b: q, width: t.width, tip });
        t.width = tip;
        t.p = q;
        if ((ch === 'F' || ch === 'H') && kind.droop > 0) {
          // Bending toward the ground, the more the more level it grows; but the
          // lowest limbs, once down to where the crown begins, turn up again.
          const low = smooth(1.35, 0.85, t.p[1] / kind.trunk);
          t.h = unit(add(t.h, mul(down, kind.droop * 0.6 * len(cross(t.h, down)) * (1 - low) - 0.5 * low)));
          t.u = unit(sub(t.u, mul(t.h, dot(t.u, t.h))));
          t.l = cross(t.u, t.h);
        }
        if (wind > 0) {
          // (The trunk less than its shoots.)
          t.h = unit(add(t.h, [wind * (ch === 'I' ? 0.5 : 1), 0, 0]));
          t.u = unit(sub(t.u, mul(t.h, dot(t.u, t.h))));
          t.l = cross(t.u, t.h);
          if (cut(t.p) && stack.length > 0) {
            if (!thin(t.p)) leaves.push({ at: t.p, size: t.length * kind.leaf, tint: rnd() });
            skip = 1;
          }
        }
        break;
      }
      case '+':
      case '-': {
        const a = jitter(kind.pitch) * (ch === '+' ? 1 : -1);
        t.h = turn(t.h, t.u, a);
        t.l = turn(t.l, t.u, a);
        break;
      }
      case '~': {
        t.h = unit(add(t.h, mul(t.l, 0.24 * (rnd() - 0.5))));
        t.u = unit(sub(t.u, mul(t.h, dot(t.u, t.h))));
        t.l = cross(t.u, t.h);
        break;
      }
      case ',':
      case '&':
      case '^': {
        const a = jitter(kind.pitch) * (ch === '&' ? 1 : ch === ',' ? -0.45 : -1);
        t.h = turn(t.h, t.l, a);
        t.u = turn(t.u, t.l, a);
        break;
      }
      case '/':
      case '\\': {
        const a = jitter(kind.roll) * (ch === '/' ? 1 : -1);
        t.l = turn(t.l, t.h, a);
        t.u = turn(t.u, t.h, a);
        break;
      }
      case '!':
        t.width *= Math.pow(kind.thinner, 2 / 3);
        break;
      case '"':
        t.length *= kind.shorter;
        break;
      case '[':
        stack.push(t);
        t = { ...t, depth: t.depth + 1 };
        break;
      case ']':
        t = stack.pop() ?? t;
        break;
      case 'A': // the buds left at the end are the twigs' tips, in leaf
      case 'L': {
        const tip = ch === 'A';
        if (tip ? t.depth < (kind.leafFrom ?? 2) : t.depth < 4) break;
        rnd(); // (one drawn and left, so that the trees keep the shapes they were judged by)
        if (!thin(t.p)) leaves.push({ at: add(t.p, mul([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], t.length * 0.6)), size: t.length * kind.leaf * (0.7 + 0.6 * rnd()), tint: rnd(), ...(kind.spiny ? { way: t.h, edge: tip ? 1 : 0 } : {}) });
        break;
      }
    }
  }
  return { branches, leaves };
}

// A tree grown as a spruce grows: a leader going straight up, putting out a
// whorl of branches each year, each branch clothed in leaves (or needles) all
// along. A cone (the spruce): the lower, older branches the longer, reaching
// out and drooping, their tips turned up again. A column (the Lombardy
// poplar): short branches all the way up, rising steeply, the column
// widest a third of the way up. In the same units as walk's, the trunk 10 long.
function whorled(kind: Kind, rnd: () => number): { branches: Branch[]; leaves: Leaf[] } {
  const column = kind.whorled === 'column';
  const branches: Branch[] = [];
  const leaves: Leaf[] = [];
  const tall = 10;
  // The trunk, tapering to the tip.
  const pieces = 12;
  for (let n = 0; n < pieces; n++) {
    const y0 = (n / pieces) * tall;
    const y1 = ((n + 1) / pieces) * tall;
    branches.push({ a: [0, y0, 0], b: [0, y1, 0], width: 0.42 * (1 - y0 / tall) + 0.03, tip: 0.42 * (1 - y1 / tall) + 0.03 });
  }
  let turned = rnd() * 2 * Math.PI;
  for (let y = column ? 1.0 : 1.2; y < tall - 0.25; y += column ? 0.4 + 0.12 * rnd() : (0.34 + 0.2 * (1 - y / tall)) * (0.8 + 0.5 * rnd())) {
    const young = y / tall; // 0 at the foot, 1 at the top
    const reach = column ? 0.4 + 1.5 * Math.sin(Math.PI * Math.pow(young, 0.75)) : 0.08 + (kind.airy ? 2.1 : 2.55) * Math.pow(1 - young, kind.airy ? 0.8 : 0.9);
    const count = 5 + Math.floor(rnd() * 2);
    turned += 0.6 + rnd();
    for (let b = 0; b < count; b++) {
      const way = turned + (b / count) * 2 * Math.PI + (rnd() - 0.5) * 0.5;
      const out: V3 = [Math.cos(way), 0, Math.sin(way)];
      // The young branches at the top reach up; the old ones below hang.
      let rise = column ? 1.15 + (rnd() - 0.5) * 0.2 : 0.45 * young - 0.1 + (rnd() - 0.5) * 0.3;
      let p: V3 = [0, column ? y : y + 0.3 * (rnd() - 0.5), 0]; // (no two of a whorl quite level)
      const segs = 4;
      const piece = (reach * (column ? 1 : kind.airy ? 0.55 + 0.6 * rnd() : 0.68 + 0.42 * rnd())) / segs;
      for (let s = 0; s < segs; s++) {
        const lift = column ? 0 : s === segs - 1 ? 0.35 : -kind.droop * (1 - young) * 2;
        rise += lift;
        const h = unit([out[0], Math.tan(Math.max(-1.2, Math.min(1.2, rise))), out[2]]);
        const q = add(p, mul(h, piece));
        const thick = (0.09 * (1 - young) + 0.02) * (column ? 0.6 : 1);
        branches.push({ a: p, b: q, width: thick * (1 - s / segs), tip: thick * (1 - (s + 0.7) / segs) });
        // Needles in clumps along it, and either side, along the side shoots.
        const side = unit(cross(h, [0, 1, 0]));
        for (let k = 0; k < 3; k++) {
          const along = add(p, mul(sub(q, p), (k + rnd()) / 3));
          const left = 1 - (s + k / 3) / segs; // how much branch is still to come
          const spread = piece * (0.3 + 0.5 * left);
          const size = kind.leaf * (0.45 + 0.55 * left) * (0.8 + 0.4 * rnd()) * (column ? 1 : 0.45 + 0.55 * smooth(1, 0.6, young));
          const edge = 1 - left;
          leaves.push({ at: add(along, [0, -0.08, 0]), size, tint: rnd(), way: h, edge });
          for (const to of [spread, -spread]) leaves.push({ at: add(along, mul(side, to)), size: size * 0.8, tint: rnd(), way: unit(add(mul(h, 0.8), mul(side, Math.sign(to) * 0.7))), edge });
          if (kind.airy) {
            // Its side shoots, thin and hanging, which show when it is bare.
            for (const way of [1, -1]) if (rnd() < 0.3) branches.push({ a: along, b: add(along, add(mul(side, way * spread), [0, -0.1 - 0.15 * rnd(), 0])), width: 0.02, tip: 0.012 });
          }
        }
        p = q;
      }
    }
  }
  // The leader's tip, in needles.
  for (let y = tall - 0.8; y <= tall; y += 0.2) leaves.push({ at: [0, y, 0], size: kind.leaf * (column ? 0.45 : 0.7 - 0.5 * smooth(tall - 0.8, tall, y)), tint: rnd(), way: [0, 1, 0], edge: 1 });
  return { branches, leaves };
}

// A Scots pine, from photographs: a trunk slightly bent, bare for the lower half,
// boughs leaving it singly, of very uneven length, level below and rising above,
// each forking near its end into shoots that carry a pad of needles. Units as whorled's.
function pined(kind: Kind, rnd: () => number): { branches: Branch[]; leaves: Leaf[] } {
  const branches: Branch[] = [];
  const leaves: Leaf[] = [];
  const tall = 10;
  const bend = [rnd() * 6, rnd() * 6];
  const trunk = (y: number): V3 => [0.16 * Math.sin(0.55 * y + bend[0]) * (y / tall), y, 0.16 * Math.sin(0.5 * y + bend[1]) * (y / tall)];
  const thick = (y: number) => 0.44 * Math.pow(1 - y / tall, 0.8) + 0.05;
  const pieces = 14;
  for (let n = 0; n < pieces; n++) {
    const y0 = (n / pieces) * tall;
    const y1 = ((n + 1) / pieces) * tall;
    branches.push({ a: trunk(y0), b: trunk(y1), width: thick(y0), tip: thick(y1) });
  }
  const pad = (at: V3, size: number) => {
    for (let n = 0; n < 4; n++) {
      const way = rnd() * 2 * Math.PI;
      const far = n ? size * (0.5 + 0.5 * rnd()) : 0;
      leaves.push({ at: add(at, [Math.cos(way) * far, 0.12 * rnd(), Math.sin(way) * far]), size: size * (0.75 + 0.35 * rnd()), tint: rnd() });
    }
  };
  let way = rnd() * 2 * Math.PI;
  for (let y = 4.4; y < tall - 0.3; y += 0.2 + 0.12 * rnd()) {
    const high = (y - 4.4) / (tall - 4.4);
    way += 2.4 + (rnd() - 0.5) * 0.9;
    const reach = (0.5 + 2.1 * Math.pow(1 - high, 0.6) * smooth(-0.25, 0.25, high)) * (0.6 + 0.5 * rnd());
    let rise = 0.1 + 0.6 * high + (rnd() - 0.5) * 0.4;
    let turn = way;
    let p = trunk(y);
    const width = (0.07 + 0.05 * reach) * (1 - 0.4 * high);
    const segs = 4;
    for (let s = 0; s < segs; s++) {
      turn += (rnd() - 0.5) * 0.6;
      rise += (rnd() - 0.4) * 0.35;
      const q = add(p, mul([Math.cos(turn) * Math.cos(rise), Math.sin(rise), Math.sin(turn) * Math.cos(rise)], reach / segs));
      branches.push({ a: p, b: q, width: width * (1 - 0.8 * (s / segs)), tip: width * (1 - 0.8 * ((s + 1) / segs)) });
      if (s >= 2) {
        for (const to of [1, -1]) {
          if (rnd() < 0.2) continue;
          const off = turn + to * (0.7 + 0.5 * rnd());
          const e = add(q, mul([Math.cos(off), 0.25 + 0.3 * rnd(), Math.sin(off)], reach * (0.16 + 0.12 * rnd())));
          branches.push({ a: q, b: e, width: width * 0.4, tip: width * 0.2 });
          pad(e, kind.leaf * (0.5 + 0.25 * rnd()));
        }
      }
      p = q;
    }
    pad(p, kind.leaf * (0.6 + 0.3 * rnd()));
  }
  pad(trunk(tall), kind.leaf * 0.6);
  return { branches, leaves };
}

interface Tree {
  branches: Branch[];
  leaves: Leaf[];
  crown: V3; // the crown's middle
  reach: V3; // its half-widths
  height: number; // its trunk and branches' top, above its foot
}

// The leaves an oak keeps in winter: ragged small bunches, most of them low
// and inside the crown, the twigs at its top and its edge standing bare.
function deadLeaves(leaves: Leaf[], crown: V3, reach: V3, rnd: () => number): Leaf[] {
  const kept: Leaf[] = [];
  for (const l of leaves) {
    const out = len([0, 1, 2].map((i) => (l.at[i] - crown[i]) / reach[i]) as V3);
    const high = (l.at[1] - crown[1]) / reach[1];
    if (rnd() > 0.58 - 0.5 * smooth(0.5, 0.95, out) - 0.5 * smooth(0, 0.7, high)) continue;
    for (let n = 0; n < 2; n++) {
      const off: V3 = [rnd() - 0.5, rnd() - 0.6, rnd() - 0.5];
      kept.push({ at: add(l.at, mul(off, l.size * 1.4)), size: l.size * (0.14 + 0.13 * rnd()), tint: rnd() });
    }
  }
  return kept;
}

const TWIGS = 0.012; // a bare tree's thinnest twigs, as a share of its trunk's width
// Limbs hidden in leaf are drawn stout; bare, they thin toward the twigs as
// real ones do (each branch about as thick as its own together), or all the
// crown is solid wood. This power of a branch's share of the trunk's width.
const BARE_THINS = 1.45;

// A tree grown in the wind leans far out from its foot: it stands so much to windward of its picture's middle.
export const WIND_FOOT = 0.42;
const footOf = (kind: Kind): number => (kind.stems && !kind.trees ? SHRUB_HALF : TREE_HALF);

// A tree of `kind`, scaled to stand in the unit sphere, its foot at -TREE_HALF (a shrub's at -SHRUB_HALF).
// `bare`, with its twigs, and without its leaves (but for an oak's dead ones): it stands as large as in
// leaf, and its crown is where the leaves were.
function tree(kind: Kind, bare: boolean): Tree {
  const rnd = random(kind.seed);
  const half = footOf(kind);
  const aside = kind.wind ? -WIND_FOOT : 0;
  let { branches, leaves } = kind.whorled === 'pine' ? pined(kind, rnd) : kind.whorled ? whorled(kind, rnd) : walk(grow(kind, rnd), kind, rnd);
  // Too many clumps to draw each: keep enough, a little larger.
  const most = 3500;
  if (leaves.length > most) {
    const keep = most / leaves.length;
    leaves = leaves.filter(() => rnd() < keep).map((l) => ({ ...l, size: l.size * Math.pow(1 / keep, 0.33) }));
  }
  // Twigs are hidden by the leaves, and too fine to draw.
  const thickest = Math.max(...branches.map((b) => b.width));
  const twigs = bare ? branches.filter((b) => b.width <= thickest * 0.06 && b.width > thickest * TWIGS) : [];
  branches = branches.filter((b) => b.width > thickest * 0.06);

  let top = 0;
  for (const b of branches) top = Math.max(top, b.b[1]);
  for (const l of leaves) top = Math.max(top, l.at[1] + l.size);
  // As tall as it can be, standing on -half and all in the sphere.
  const fits = (k: number) =>
    leaves.every((l) => len([l.at[0] * k + aside, l.at[1] * k - half, l.at[2] * k]) + l.size * k <= 0.98) &&
    branches.every((b) => len([b.b[0] * k + aside, b.b[1] * k - half, b.b[2] * k]) <= 0.98);
  let lo = 0;
  let k = (2 * half) / top;
  if (!fits(k)) {
    for (let n = 0; n < 20; n++) {
      const mid = (lo + k) / 2;
      if (fits(mid)) lo = mid;
      else k = mid;
    }
    k = lo;
  }
  const place = (p: V3): V3 => [p[0] * k + aside, p[1] * k - half, p[2] * k];
  const thinned = (w: number) => (bare ? thickest * Math.pow(w / thickest, BARE_THINS) : w) * k;
  branches = [...branches, ...twigs].map((b) => ({ a: place(b.a), b: place(b.b), width: thinned(b.width), tip: thinned(b.tip) }));
  leaves = leaves.map((l) => ({ ...l, at: place(l.at), size: l.size * k }));

  let crown: V3 = [0, 0, 0];
  for (const l of leaves) crown = add(crown, l.at);
  crown = mul(crown, 1 / Math.max(leaves.length, 1));
  const reach: V3 = [0, 0, 0];
  for (const l of leaves) {
    for (let i = 0; i < 3; i++) reach[i] = Math.max(reach[i], Math.abs(l.at[i] - crown[i]) + l.size);
  }
  let height = 0;
  for (const b of branches) height = Math.max(height, b.b[1] + half);
  if (bare) leaves = kind.keepsDead ? deadLeaves(leaves, crown, reach, rnd) : [];
  return { branches, leaves, crown, reach, height };
}

// --- Seeing it: views over the upper half of the sky ---

// The direction (toward the eye) of view (i, j), hemi-octahedrally: the
// middle of the grid looks straight down, its edges along the horizon.
export function viewWay(i: number, j: number): V3 {
  const ax = (i / (TREE_VIEWS - 1)) * 2 - 1;
  const ay = (j / (TREE_VIEWS - 1)) * 2 - 1;
  const px = (ax + ay) * 0.5;
  const pz = (ax - ay) * 0.5;
  return unit([px, 1 - Math.abs(px) - Math.abs(pz), pz]);
}

// The picture's right and up for a view toward `f`.
export function viewBasis(f: V3): [V3, V3] {
  const right = unit(cross([0, 1, 0], f));
  return [right, cross(f, right)];
}

// One kind's square of the atlas.
export interface TreePictures {
  look: Uint8Array<ArrayBuffer>[]; // by mip level, rgba
  more: Uint8Array<ArrayBuffer>[];
}

// Drawn this many times finer, then averaged: bare twigs are finer than leaves.
const FINER = 2;
const FINER_BARE = 4;
const SPRAYS = 11; // of leaves, to a clump
const SPRAYS_COARSE = 7; // and in the coarse atlas
const TWIGS_FINE = 7; // of needles, to a clump on a conifer's bough
const TWIGS_COARSE = 5;
const SPRAY_LEAST = 0.02; // half a spray's length, in the tree's sphere's radii
const SPRAY_MOST = 0.045;

// The pictures of kind `kind`. `bare`, a broad-leaved kind stands without its leaves, as in winter,
// but for the one oak that keeps many of them, dead. `tile`, how many pixels a side each view is.
export function bakeTree(kind: number, bare: boolean, tile: number): TreePictures {
  const TREE_TILE = tile;
  const atlasSide = tile * TREE_VIEWS; // the kind's square in the atlas
  const look = new Uint8Array(atlasSide * atlasSide * 4);
  const more = new Uint8Array(atlasSide * atlasSide * 4);
  const SS = bare && tile === TREE_COARSE ? FINER_BARE : FINER;
  const fine = TREE_TILE * SS;
  const depth = new Float32Array(fine * fine);
  const nrm = new Float32Array(fine * fine * 3);
  const extra = new Float32Array(fine * fine * 3); // sky, bark, tint
  const t = tree(KINDS[kind], bare && !KINDS[kind].evergreen);
  // What a view draws: spheres, for the leaf clumps and along the branches.
  interface Ball {
    c: V3;
    r: number;
    out: V3 | null; // for leaves, the way out of the crown, which their light follows
    sky: number;
    bark: number;
    tint: number;
    along?: V3; // for wood, the way its branch goes
    leaf?: [V3, V3, V3]; // for a flat spray of leaves: along it, across it, and its normal
  }
  const cone = KINDS[kind].whorled === 'cone';
  const pine = KINDS[kind].whorled === 'pine';
  const slim = cone ? 0.24 : KINDS[kind].spiny ? 0.2 : KINDS[kind].needles || pine ? 0.3 : 0.52; // half a spray's width, over half its length
  const balls: Ball[] = [];
  const rnd = random(KINDS[kind].seed + 1);
  const inCrown = (p: V3) => len([(p[0] - t.crown[0]) / t.reach[0], (p[1] - t.crown[1]) / t.reach[1], (p[2] - t.crown[2]) / t.reach[2]]);
  for (const l of t.leaves) {
    const e = inCrown(l.at);
    const rel = sub(l.at, t.crown);
    const out = unit([rel[0] / (t.reach[0] * t.reach[0]), rel[1] / (t.reach[1] * t.reach[1]), rel[2] / (t.reach[2] * t.reach[2])]);
    const sky = (0.3 + 0.7 * smooth(0.25, 1.0, e)) * (0.85 + 0.15 * out[1]);
    if (bare && !KINDS[kind].evergreen) {
      balls.push({ c: l.at, r: l.size, out, sky, bark: 0, tint: l.tint });
      continue;
    }
    const jumble = (): V3 => unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]);
    if (l.way && KINDS[kind].spiny) {
      // Shoots all spines, each standing up and out from its twig, the longest at its tip.
      for (let n = 0; n < (tile === TREE_COARSE ? 8 : 14); n++) {
        const along = unit(add(add(mul(l.way, 0.7), [0, 0.35, 0]), mul(jumble(), 0.75)));
        const across = unit(cross(add(out, jumble()), along));
        const r = Math.min(Math.max(l.size * (0.45 + 0.35 * rnd()), SPRAY_LEAST), SPRAY_MOST);
        const far = rnd();
        const c = add(l.at, add(mul(l.way, l.size * (1.3 * far - 0.7)), mul(jumble(), l.size * 0.5 * rnd())));
        balls.push({ c, r, out, sky: sky * (0.35 + 0.65 * far), bark: 0, tint: l.edge ? 0.35 + 0.45 * far + 0.2 * l.tint : 0.35 * l.tint, leaf: [along, across, cross(along, across)] });
      }
      continue;
    }
    if (l.way) {
      // A spruce's or a larch's bough: twigs clothed in needles, some lying along
      // it, some hanging from it as a curtain, with gaps between one bough and the next.
      // Dark by the trunk, light at the ends.
      const edge = l.edge ?? 1;
      for (let n = 0; n < (tile === TREE_COARSE ? TWIGS_COARSE : TWIGS_FINE); n++) {
        const hangs = n % 2 === 1 && l.way[1] < 0.9;
        const along = unit(add(hangs ? add(mul(l.way, 0.45), [0, -1, 0]) : l.way, mul(jumble(), 0.45)));
        const face0 = add(hangs ? out : add([0, 1, 0], mul(out, 0.4)), mul(jumble(), 0.6));
        const across = unit(cross(face0, along));
        const r = Math.min(Math.max(l.size * (0.55 + 0.35 * rnd()), SPRAY_LEAST), SPRAY_MOST);
        const c = add(add(l.at, mul(l.way, l.size * (1.2 * rnd() - 0.4))), add(mul(jumble(), l.size * 0.55 * rnd()), mul(along, hangs ? r * 0.7 : 0)));
        balls.push({ c, r, out, sky: (0.22 + 0.78 * smooth(0, 0.85, edge)) * (hangs ? 0.75 : 1), bark: 0, tint: 0.45 * l.tint + 0.25 * rnd() + 0.3 * edge, leaf: [along, across, cross(along, across)] });
      }
      continue;
    }
    if (pine) {
      // Tufts of needles at the shoots' ends, standing up and out, in pads light above and dark below.
      for (let n = 0; n < (tile === TREE_COARSE ? TWIGS_COARSE : SPRAYS); n++) {
        const off = mul(jumble(), l.size * (0.15 + 0.65 * rnd()));
        off[1] *= 0.55;
        const c = add(l.at, off);
        const along = unit(add(add(mul(off, 0.8 / l.size), [0, 0.45, 0]), mul(jumble(), 0.6)));
        const across = unit(cross(add(out, jumble()), along));
        const r = Math.min(Math.max(l.size * (0.5 + 0.3 * rnd()), SPRAY_LEAST), SPRAY_MOST);
        const above = smooth(-0.3, 0.3, off[1] / l.size);
        balls.push({ c, r, out, sky: Math.min(1, sky * 1.15) * (0.4 + 0.6 * above), bark: 0, tint: 0.4 * l.tint + 0.3 * rnd() + 0.3 * above, leaf: [along, across, cross(along, across)] });
      }
      continue;
    }
    // A clump is sprays of leaves about its middle, lying every way but mostly
    // open to the sky, with gaps between them that show what is behind.
    for (let n = 0; n < (tile === TREE_COARSE ? SPRAYS_COARSE : SPRAYS); n++) {
      const way = unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]);
      const far = 0.35 + 0.8 * rnd();
      const c = add(l.at, mul(way, l.size * far));
      const face = unit(add(add(mul(out, 0.5), [0, 0.35, 0]), mul(unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), 0.9)));
      const along = unit(cross(face, unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5])));
      const r = Math.min(Math.max(l.size * (0.26 + 0.16 * rnd()), SPRAY_LEAST), SPRAY_MOST);
      balls.push({ c, r, out, sky: sky * (0.3 + 0.7 * smooth(0.35, 1.05, far)), bark: 0, tint: 0.55 * l.tint + 0.45 * rnd(), leaf: [along, cross(face, along), face] });
    }
  }
  const thickest = t.branches.reduce((most, b) => Math.max(most, b.width), 0);
  for (const b of t.branches) {
    const span = len(sub(b.b, b.a));
    const thin = Math.max(b.tip * 0.5, 1.2 / fine);
    // Low twigs have the colour of the high ones: bark, a birch's white, is on what is thick.
    const twiggy = bare && !KINDS[kind].evergreen ? smooth(0.4, 0.15, b.width / thickest) : 0;
    const n = Math.max(1, Math.ceil(span / (thin * (bare ? 1.1 : 0.6))));
    const along = unit(sub(b.b, b.a));
    for (let s = 0; s <= n; s++) {
      const r = Math.max((b.width + (b.tip - b.width) * (s / n)) * 0.5, 1.2 / fine);
      const c = add(b.a, mul(sub(b.b, b.a), s / n));
      balls.push({ c, r, out: null, sky: 0.35 + 0.4 * smooth(0.3, 1.1, inCrown(c)), bark: 1, tint: Math.max((c[1] + footOf(KINDS[kind])) / t.height, twiggy), along });
    }
  }

  for (let j = 0; j < TREE_VIEWS; j++) {
    for (let i = 0; i < TREE_VIEWS; i++) {
      const f = viewWay(i, j);
      const [right, up] = viewBasis(f);
      depth.fill(-Infinity);
      const half = 0.5 * TREE_MARGIN * fine;
      for (const ball of balls) {
        const [cx, cy, cz] = ball.c;
        const x = cx * right[0] + cy * right[1] + cz * right[2];
        const y = cx * up[0] + cy * up[1] + cz * up[2];
        const z = cx * f[0] + cy * f[1] + cz * f[2];
        const px = fine * 0.5 + x * half;
        const py = fine * 0.5 - y * half;
        const pr = ball.r * half;
        const x0 = Math.max(0, Math.floor(px - pr));
        const x1 = Math.min(fine - 1, Math.ceil(px + pr));
        const y0 = Math.max(0, Math.floor(py - pr));
        const y1 = Math.min(fine - 1, Math.ceil(py + pr));
        // A flat spray's two sides, seen from here.
        const flat = ball.leaf;
        let aa = 0, ab = 0, az = 0, ba = 0, bb = 0, bz = 0, fz = 0, per = 0;
        if (flat) {
          const [a, b, n] = flat;
          aa = dot(a, right);
          ab = -dot(a, up);
          az = dot(a, f);
          ba = dot(b, right);
          bb = -dot(b, up);
          bz = dot(b, f);
          fz = dot(n, f);
          const det = aa * bb - ab * ba;
          if (Math.abs(det) < 0.08) continue; // edge on
          per = 1 / det;
        }
        for (let yy = y0; yy <= y1; yy++) {
          const dy = (yy + 0.5 - py) / pr;
          for (let xx = x0; xx <= x1; xx++) {
            const dx = (xx + 0.5 - px) / pr;
            const d2 = dx * dx + dy * dy;
            if (d2 > 1) continue;
            let nz = Math.sqrt(1 - d2);
            let zz = z + ball.r * nz;
            if (flat) {
              // Where the line of sight meets the spray's plane, and whether within its outline, pointed at both ends.
              const u = (dx * bb - dy * ba) * per;
              const v = (dy * aa - dx * ab) * per;
              if (Math.abs(v) > slim * (1 - u * u) || Math.abs(u) > 1) continue;
              zz = z + ball.r * (u * az + v * bz);
              nz = Math.abs(fz);
            }
            const at = yy * fine + xx;
            if (zz <= depth[at]) continue;
            depth[at] = zz;
            // The sphere's own normal, in the tree's frame.
            let nx = right[0] * dx - up[0] * dy + f[0] * nz;
            let ny = right[1] * dx - up[1] * dy + f[1] * nz;
            let nzz = right[2] * dx - up[2] * dy + f[2] * nz;
            let sky = ball.sky;
            const out = ball.out;
            if (ball.along) {
              // A branch is a row of balls but round only across: along it, it would be ribbed.
              const s = nx * ball.along[0] + ny * ball.along[1] + nzz * ball.along[2];
              nx -= s * ball.along[0];
              ny -= s * ball.along[1];
              nzz -= s * ball.along[2];
              const k = 1 / Math.max(Math.sqrt(nx * nx + ny * ny + nzz * nzz), 0.05);
              nx *= k;
              ny *= k;
              nzz *= k;
            }
            if (out && flat) {
              // Lit by the way it faces, and by the crown's side it is on.
              const s = fz < 0 ? -0.8 : 0.8;
              nx = flat[2][0] * s + out[0] * 0.5;
              ny = flat[2][1] * s + out[1] * 0.5;
              nzz = flat[2][2] * s + out[2] * 0.5;
              const k = 1 / Math.sqrt(nx * nx + ny * ny + nzz * nzz || 1);
              nx *= k;
              ny *= k;
              nzz *= k;
            } else if (out) {
              nx = nx * 0.45 + out[0] * 0.75;
              ny = ny * 0.45 + out[1] * 0.75;
              nzz = nzz * 0.45 + out[2] * 0.75;
              const k = 1 / Math.sqrt(nx * nx + ny * ny + nzz * nzz);
              nx *= k;
              ny *= k;
              nzz *= k;
              sky *= 0.7 + 0.3 * nz; // darker between the clumps
            }
            nrm[at * 3] = nx;
            nrm[at * 3 + 1] = ny;
            nrm[at * 3 + 2] = nzz;
            extra[at * 3] = sky;
            extra[at * 3 + 1] = ball.bark;
            extra[at * 3 + 2] = ball.tint;
          }
        }
      }
      // Averaged down into the tile.
      const ox = i * TREE_TILE;
      const oy = j * TREE_TILE;
      for (let ty = 0; ty < TREE_TILE; ty++) {
        for (let tx = 0; tx < TREE_TILE; tx++) {
          let cover = 0;
          const sum = [0, 0, 0, 0, 0, 0, 0];
          for (let sy = 0; sy < SS; sy++) {
            for (let sx = 0; sx < SS; sx++) {
              const at = (ty * SS + sy) * fine + tx * SS + sx;
              if (depth[at] === -Infinity) continue;
              cover++;
              sum[0] += nrm[at * 3];
              sum[1] += nrm[at * 3 + 1];
              sum[2] += nrm[at * 3 + 2];
              sum[3] += depth[at];
              sum[4] += extra[at * 3];
              sum[5] += extra[at * 3 + 1];
              sum[6] += extra[at * 3 + 2];
            }
          }
          const o = ((oy + ty) * atlasSide + ox + tx) * 4;
          if (!cover) continue;
          const n = unit([sum[0], sum[1], sum[2]]);
          look[o] = byte(n[0] * 0.5 + 0.5);
          look[o + 1] = byte(n[1] * 0.5 + 0.5);
          look[o + 2] = byte(n[2] * 0.5 + 0.5);
          look[o + 3] = byte(cover / (SS * SS));
          more[o] = byte((sum[3] / cover) * 0.5 + 0.5);
          more[o + 1] = byte(sum[4] / cover);
          more[o + 2] = byte(sum[5] / cover);
          more[o + 3] = byte(sum[6] / cover);
        }
      }
    }
  }
  spread(look, more, atlasSide);
  const levels = { look: [look], more: [more] };
  for (let l = 1, side = atlasSide; l < treeLevels(tile); l++, side >>= 1) {
    const [a, b] = halve(levels.look[l - 1], levels.more[l - 1], side);
    levels.look.push(a);
    levels.more.push(b);
  }
  return levels;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

function byte(x: number): number {
  return Math.round(Math.min(Math.max(x, 0), 1) * 255);
}

// Pixels the tree doesn't cover take the look of those it does round about,
// so that filtering at its edge doesn't mix in nothing.
function spread(look: Uint8Array, more: Uint8Array, size: number): void {
  const filled = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) filled[i] = look[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < 3; pass++) {
    const next = filled.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (filled[i]) continue;
        let n = 0;
        const s = [0, 0, 0, 0, 0, 0, 0];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          const k = yy * size + xx;
          if (!filled[k]) continue;
          n++;
          for (let c = 0; c < 3; c++) s[c] += look[k * 4 + c];
          for (let c = 0; c < 4; c++) s[3 + c] += more[k * 4 + c];
        }
        if (!n) continue;
        for (let c = 0; c < 3; c++) look[i * 4 + c] = Math.round(s[c] / n);
        for (let c = 0; c < 4; c++) more[i * 4 + c] = Math.round(s[3 + c] / n);
        next[i] = 1;
      }
    }
    filled.set(next);
  }
}

// The next mip level: cover averaged, the rest weighted by cover.
function halve(look: Uint8Array, more: Uint8Array, size: number): [Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>] {
  const w = size >> 1;
  const a = new Uint8Array(w * w * 4);
  const b = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      let weight = 0;
      let cover = 0;
      const s = [0, 0, 0, 0, 0, 0, 0];
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const k = ((y * 2 + sy) * size + x * 2 + sx) * 4;
          const c = look[k + 3];
          cover += c;
          const wk = c + 1;
          weight += wk;
          for (let i = 0; i < 3; i++) s[i] += look[k + i] * wk;
          for (let i = 0; i < 4; i++) s[3 + i] += more[k + i] * wk;
        }
      }
      const o = (y * w + x) * 4;
      for (let i = 0; i < 3; i++) a[o + i] = Math.round(s[i] / weight);
      a[o + 3] = Math.round(cover / 4);
      for (let i = 0; i < 4; i++) b[o + i] = Math.round(s[3 + i] / weight);
    }
  }
  return [a, b];
}
