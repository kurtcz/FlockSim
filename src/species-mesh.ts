// The flock's birds as solids, each kind in its own shape, for the Colour
// menu's real birds: a starling, a rook, a jackdaw, a swift, a house sparrow,
// a feral pigeon and a herring gull; and a rock ptarmigan in winter white, which
// only Falcon 3D's gyrfalcon chapter flies. Their plumage is drawn in fs_species
// (species.wgsl); their measurements, and where they come from, are listed in
// docs/birds.md.
//
// Each is measured here in centimetres, as a real bird of its kind, x forward
// from the base of its bill (behind it is negative), y to its left, z up; and
// then scaled so that every kind covers about as much of the sky as the plain
// bird does (sqrt(length * span) the same). How big each really is, beside
// the starling, is its `size` (see speciesMeshes), by which the flock scales
// the Size slider for it, so that a gull is drawn three times a starling's
// size and a sparrow two thirds of it. Each is built three times, finer and finer, for birds far off,
// nearer and close by (see cull in species.wgsl).
//
// Each vertex is 8 floats, as SpeciesVertex in species.wgsl: position, where
// it lies on its part (across a wing from its leading edge, 0, to its trailing
// edge, 1; along a finger, the tail or the bill from its root, 0, to its tip,
// 1; 0 on the body), the outward normal, and which part it is (PART). Each
// kind's block of vertices starts with HEADER records of its measurements,
// for the shaders (see header()).

export const SPECIES_FLOATS = 8;
export const SPECIES_HEADER = 3; // records at the start of each kind's block
export const SPECIES_LODS = 3; // far, near, close

const PART = { body: 0, wing: 1, tail: 2, bill: 3, finger: 4, leg: 5 }; // as in species.wgsl

// The Kind menu's real birds: what each is called, its colour as the plain
// bird is drawn in it, and the index of its shape (SPECIES, and the switch in
// species.wgsl).
export const BIRD_COLOURS: { name: string; colour: number; hidden?: boolean }[] = [
  { name: 'Starling', colour: 0x1f2428 },
  { name: 'Rook', colour: 0x141417 },
  { name: 'Jackdaw', colour: 0x34363d },
  { name: 'Swift', colour: 0x2e2621 },
  { name: 'Sparrow', colour: 0x6b5340 },
  { name: 'Pigeon', colour: 0x737885 },
  { name: 'Gull', colour: 0xe4e4de },
  { name: 'Ptarmigan', colour: 0xf1f2f4, hidden: true }, // (not in the Kind menu)
  { name: 'Woodpigeon', colour: 0x6a6a74 },
  { name: 'White-throated swift', colour: 0x25211f },
  { name: 'Coot', colour: 0x23252b, hidden: true },
  { name: 'Young coot', colour: 0x57565a, hidden: true },
  { name: 'Eider', colour: 0x5b4632, hidden: true },
];

type Vec3 = [number, number, number];
type Point = [number, number];

// A kind of bird's measurements, in centimetres (see the top of the file).
interface Species {
  name: string;
  // Its body, from the base of its bill back to under its tail, as rings
  // round it: [x, half width, height above its line, depth below it, the
  // line's height].
  body: [number, number, number, number, number][];
  // Its bill: how long, deep and wide at its base; the height of its middle
  // there; how far its tip curves down (cm); for a gull, how far the angle
  // under its lower half (the gonys) stands out, its hooked tip, and for a
  // duck's, how broad its nail still is at the tip (a share of its base).
  bill: { length: number; depth: number; width: number; z: number; droop: number; gonys?: number; hook?: number; blunt?: number };
  // Where on its head its eye is: x, how far round from its side toward its
  // crown (radians), and how big (radius).
  eye: { x: number; angle: number; r: number };
  // Where its head ends behind (its nape), its breast begins, and its vent
  // (under its tail) is: x.
  nape: number;
  breast: number;
  vent: number;
  // A wing, seen from above: [y, x of its leading edge, x of its trailing
  // edge], out from its root to its tip, smooth between; where its wrist is
  // (y); how high on the body it joins (z).
  wing: [number, number, number][];
  wrist: number;
  wingZ: number;
  // The splayed primaries at a corvid's wingtip, front to back: where each
  // leaves the hand (front and back x, at the hand's end, `hand` y), and its tip.
  fingers?: { hand: number; roots: [number, number][]; tips: Point[] };
  // Its tail, as it is held in flight: where it leaves the body (x), how
  // long it is down its middle, its half width there and at its end, and the
  // shape of its end: how much longer, as a share of its length, each feather
  // is out from the middle (u, 0 to 1), less than 0 for a rounded tail,
  // more for a forked one.
  tail: { root: number; length: number; rootHalf: number; endHalf: number; end: (u: number) => number };
  // Its wing beat: about where its wings turn (y), how high it holds them
  // gliding (radians), and its beat on the level: how far above and below
  // level the tips go (degrees at the root), how many a second, and how many
  // times as far they go when it works its hardest. From docs/flock-wingbeats.md,
  // which says which of these are measured.
  root: number;
  glide: number;
  beat: { up: number; down: number; rate: number; hard: number };
  // How long its legs are beside a starling's, by the tarsus (docs/birds.md); 0
  // for one that never stands.
  legs: number;
  feathered?: number; // how many times as thick, its legs and toes feathered all the way down
}

// Winter adult, as the murmurations are seen: short and stocky, a pointed
// head and a long slender bill; short, triangular, sharply pointed wings; a
// short square tail. 21 cm long, 37 across.
const STARLING: Species = {
  name: 'Starling',
  body: [
    [0.3, 0, 0, 0, 0.05],
    [0, 0.45, 0.45, 0.4, 0.1],
    [-0.8, 0.85, 0.85, 0.75, 0.15],
    [-1.8, 0.95, 0.9, 0.95, 0.1], // its head, flowing into its neck
    [-3.2, 1.45, 1.2, 1.5, 0],
    [-5, 1.85, 1.4, 1.85, -0.05], // its chest
    [-7.5, 1.7, 1.2, 1.6, 0],
    [-9.8, 1.1, 0.8, 0.8, 0.1],
    [-11.5, 0.65, 0.4, 0.35, 0.15],
    [-12.6, 0, 0, 0, 0.15],
  ],
  bill: { length: 2.6, depth: 0.7, width: 0.65, z: 0.05, droop: -0.08 },
  eye: { x: -0.9, angle: 0.45, r: 0.28 },
  nape: -2.0,
  breast: -3.6,
  vent: -9.5,
  wing: [
    [1.0, -2.9, -9.9],
    [5, -2.6, -10.8],
    [8, -2.5, -10.5], // its wrist
    [11, -3.6, -9.4],
    [14, -5.2, -9.0],
    [17, -7.6, -9.4],
    [18.5, -9.6, -9.9], // a sharp tip
  ],
  wrist: 8,
  wingZ: 0.45,
  tail: { root: -11.6, length: 6.8, rootHalf: 0.9, endHalf: 2.5, end: (u) => 0.04 * u },
  root: 1.7,
  glide: 0.08,
  beat: { up: 38, down: 58, rate: 9.9, hard: 1.2 },
  legs: 1,
};

// A big black crow, 46 cm long, 90 across: a domed, peaked crown and a long,
// straight, pointed bill, bare and pale at its base; its wings longer and
// narrower than a carrion crow's, pinched in at the body, with five splayed
// fingers; a longish tail, rounded to a wedge.
const ROOK: Species = {
  name: 'Rook',
  body: [
    [0.4, 0, 0, 0, 0.3],
    [0, 1.1, 1.3, 1.0, 0.3],
    [-1.8, 2.0, 2.4, 1.8, 0.4],
    [-3.6, 2.25, 2.8, 2.0, 0.4], // its peaked crown
    [-6, 2.4, 2.4, 2.6, 0.2],
    [-9, 3.6, 3.0, 3.7, 0],
    [-12.5, 4.2, 3.2, 4.3, -0.1], // its chest
    [-17, 3.7, 2.7, 3.7, -0.2],
    [-20.5, 2.9, 2.0, 3.1, -0.2], // its shaggy thighs
    [-23.5, 1.8, 1.1, 1.4, 0],
    [-26, 0.9, 0.5, 0.5, 0.2],
    [-27.4, 0, 0, 0, 0.2],
  ],
  bill: { length: 6.0, depth: 1.8, width: 1.35, z: 0.15, droop: -0.25 },
  eye: { x: -1.7, angle: 0.5, r: 0.48 },
  nape: -4.8,
  breast: -8.5,
  vent: -21,
  wing: [
    [2.2, -8.2, -19.8],
    [4.5, -8.0, -20.1], // pinched in at the body
    [9, -7.0, -23.5],
    [15, -6.4, -25.6],
    [20, -6.2, -24.8], // its wrist
    [26, -7.4, -23.7],
    [31, -9.0, -22.0], // where its fingers spread
  ],
  wrist: 20,
  wingZ: 0.9,
  fingers: {
    hand: 31,
    roots: [[-9.0, -11.8], [-11.8, -14.3], [-14.3, -17.1], [-17.1, -19.4], [-19.4, -22.0]],
    tips: [[-8.2, 42], [-13.6, 44.6], [-18.1, 45.3], [-23.9, 43.6], [-27.8, 41.4]],
  },
  tail: { root: -24.5, length: 15.5, rootHalf: 1.6, endHalf: 5.2, end: (u) => -0.15 * u * u },
  root: 3.6,
  glide: 0.1,
  beat: { up: 27, down: 41, rate: 3.7, hard: 1.6 },
  legs: 1.86,
};

// A small crow, 35 cm long, 68 across: a round head on a short thick neck
// and a short stout bill; its wings narrower at the tip than a rook's, with
// four short fingers; its tail squarish.
const JACKDAW: Species = {
  name: 'Jackdaw',
  body: [
    [0.3, 0, 0, 0, 0.2],
    [0, 0.85, 0.95, 0.8, 0.2],
    [-1.4, 1.6, 1.8, 1.5, 0.3],
    [-3, 1.95, 2.1, 1.8, 0.3], // a round head
    [-4.6, 2.15, 2.1, 2.2, 0.15], // its thick neck
    [-7, 3.0, 2.4, 3.0, 0],
    [-10, 3.3, 2.6, 3.4, -0.1],
    [-14, 2.8, 2.0, 2.7, -0.1],
    [-17.5, 1.8, 1.2, 1.3, 0],
    [-19.6, 1.0, 0.6, 0.55, 0.15],
    [-20.8, 0, 0, 0, 0.15],
  ],
  bill: { length: 3.0, depth: 1.3, width: 1.1, z: 0.1, droop: -0.18 },
  eye: { x: -1.2, angle: 0.45, r: 0.45 },
  nape: -3.6,
  breast: -6.2,
  vent: -16.5,
  wing: [
    [1.8, -6.6, -17.8],
    [8, -6.0, -20.8],
    [14, -5.8, -20.9], // its wrist
    [20, -7.0, -19.5],
    [26, -8.4, -17.7], // where its fingers spread
  ],
  wrist: 14,
  wingZ: 0.7,
  fingers: {
    hand: 26,
    roots: [[-8.4, -11.0], [-11.0, -13.0], [-13.0, -15.6], [-15.6, -17.7]],
    tips: [[-8.1, 32.4], [-12.9, 34.1], [-16.6, 33.5], [-20.9, 32.2]],
  },
  tail: { root: -18.8, length: 13.2, rootHalf: 1.2, endHalf: 3.8, end: (u) => -0.05 * u * u },
  root: 3.0,
  glide: 0.1,
  beat: { up: 29, down: 44, rate: 4.6, hard: 1.6 },
  legs: 1.51,
};

// 16.5 cm long, 40 across: a cigar of a body, a bullet head and a tiny bill
// with a wide gape; very long, narrow wings swept back in a sickle, longer
// than the bird; a short forked tail.
const SWIFT: Species = {
  name: 'Swift',
  body: [
    [0.2, 0, 0, 0, 0],
    [0, 0.45, 0.4, 0.35, 0],
    [-0.7, 0.8, 0.72, 0.6, 0.05],
    [-1.6, 1.05, 0.95, 0.9, 0.05], // a bullet head
    [-3, 1.25, 1.05, 1.15, 0],
    [-4.6, 1.35, 1.05, 1.2, 0],
    [-6.6, 1.2, 0.9, 1.0, 0],
    [-8.6, 0.8, 0.6, 0.6, 0.05],
    [-9.9, 0.45, 0.32, 0.28, 0.05],
    [-10.8, 0, 0, 0, 0.05],
  ],
  bill: { length: 0.6, depth: 0.38, width: 0.85, z: -0.05, droop: -0.08 },
  eye: { x: -0.65, angle: 0.4, r: 0.3 },
  nape: -1.9,
  breast: -3.0,
  vent: -8.4,
  wing: [
    [0.9, -2.4, -8.6],
    [3, -2.3, -8.3],
    [4.5, -2.2, -7.7], // its wrist, close to the body: a short arm
    [8, -2.9, -7.5],
    [11, -4.0, -7.8],
    [14, -5.6, -8.4],
    [17, -7.8, -9.7],
    [19, -10.0, -11.0],
    [20, -11.6, -11.8], // its tip, far back: the sickle
  ],
  wrist: 4.5,
  wingZ: 0.3,
  tail: { root: -9.4, length: 4.5, rootHalf: 0.5, endHalf: 1.5, end: (u) => 0.45 * Math.pow(u, 1.3) },
  root: 1.2,
  glide: 0.06,
  beat: { up: 46, down: 65, rate: 7.2, hard: 1.1 },
  legs: 0,
};

// A male house sparrow, 15 cm long, 23 across: compact, a full chest and a
// big round head, a stout conical bill; short rounded wings; a short square
// tail, a little notched.
const SPARROW: Species = {
  name: 'Sparrow',
  body: [
    [0.2, 0, 0, 0, 0.1],
    [0, 0.45, 0.5, 0.4, 0.15],
    [-0.6, 0.85, 0.95, 0.75, 0.2],
    [-1.6, 1.08, 1.2, 1.0, 0.2], // a big round head
    [-2.8, 1.1, 1.1, 1.25, 0.1],
    [-4, 1.5, 1.35, 1.65, 0],
    [-5.5, 1.7, 1.4, 1.85, -0.05], // a full chest
    [-7.5, 1.5, 1.2, 1.5, 0],
    [-9, 1.0, 0.8, 0.8, 0.1],
    [-10, 0.6, 0.4, 0.35, 0.15],
    [-10.8, 0, 0, 0, 0.15],
  ],
  bill: { length: 1.3, depth: 0.9, width: 0.8, z: 0.05, droop: -0.12 },
  eye: { x: -0.7, angle: 0.42, r: 0.26 },
  nape: -2.1,
  breast: -3.5,
  vent: -8.6,
  wing: [
    [1.0, -2.4, -7.9],
    [3, -2.2, -8.5],
    [4.6, -2.1, -8.4], // its wrist
    [7, -2.6, -8.1],
    [9, -3.5, -7.8],
    [10.6, -4.6, -7.5],
    [11.5, -5.8, -7.1], // a blunt, rounded tip
  ],
  wrist: 4.6,
  wingZ: 0.4,
  tail: { root: -8.4, length: 5.3, rootHalf: 0.8, endHalf: 2.1, end: (u) => 0.05 * u * u },
  root: 1.5,
  glide: 0.1,
  beat: { up: 38, down: 57, rate: 13, hard: 1.2 },
  legs: 0.66,
};

// A blue-barred feral pigeon, 33 cm long, 66 across: a small head on a plump
// body, a short slim bill with a pale cere; broad-based, pointed wings; a
// longish, broad, square tail. It glides with its wings raised in a V.
const PIGEON: Species = {
  name: 'Pigeon',
  body: [
    [0.3, 0, 0, 0, 0.2],
    [0, 0.6, 0.65, 0.5, 0.25],
    [-1, 1.05, 1.15, 0.9, 0.3],
    [-2.2, 1.35, 1.5, 1.2, 0.3], // a small head
    [-3.8, 1.5, 1.6, 1.7, 0.15],
    [-6, 2.6, 2.3, 2.9, 0],
    [-8.5, 3.3, 2.6, 3.7, -0.1], // a plump breast
    [-12, 3.3, 2.5, 3.3, -0.1],
    [-16, 2.4, 1.8, 2.0, 0],
    [-19, 1.5, 1.0, 1.0, 0.2],
    [-20.6, 0, 0, 0, 0.3],
  ],
  bill: { length: 1.8, depth: 0.55, width: 0.5, z: 0.1, droop: -0.1 },
  eye: { x: -1.05, angle: 0.45, r: 0.36 },
  nape: -2.9,
  breast: -5.4,
  vent: -17,
  wing: [
    [2.0, -6.0, -18.5],
    [7, -5.6, -20.1],
    [11, -5.4, -19.4], // its wrist
    [16, -6.8, -17.9],
    [22, -9.3, -16.5],
    [27, -12.0, -16.2],
    [31, -14.5, -16.6],
    [33, -16.4, -17.0], // a pointed tip
  ],
  wrist: 11,
  wingZ: 0.8,
  tail: { root: -19.6, length: 11.6, rootHalf: 1.5, endHalf: 4.0, end: (u) => -0.04 * u * u },
  root: 3.0,
  glide: 0.4,
  beat: { up: 30, down: 44, rate: 6.8, hard: 1.6 },
  legs: 1.05,
};

// An adult herring gull, 60 cm long, 140 across: a big white head and a
// heavy bill, hooked at its tip, with an angle under it; long wings, a long
// arm and a pointed hand; a square white tail.
const GULL: Species = {
  name: 'Gull',
  body: [
    [0.5, 0, 0, 0, 0.3],
    [0, 1.2, 1.4, 1.1, 0.35],
    [-2, 2.3, 2.6, 2.2, 0.4],
    [-4.5, 2.8, 3.2, 2.6, 0.4], // its head
    [-7.5, 3.0, 3.0, 3.2, 0.2],
    [-11, 4.8, 4.0, 5.0, 0],
    [-15, 6.0, 4.6, 6.0, -0.1], // its chest
    [-22, 5.6, 4.2, 5.4, -0.1],
    [-29, 4.0, 3.0, 3.4, 0],
    [-34, 2.4, 1.6, 1.6, 0.2],
    [-37.2, 0, 0, 0, 0.3],
  ],
  bill: { length: 5.5, depth: 2.0, width: 1.4, z: 0.1, droop: -0.2, gonys: 0.45, hook: 0.55 },
  eye: { x: -2.0, angle: 0.5, r: 0.45 },
  nape: -5.8,
  breast: -10,
  vent: -31,
  wing: [
    [3.5, -12.2, -33.0],
    [15, -11.0, -33.8],
    [25, -10.5, -32.7],
    [33, -10.5, -30.9], // its wrist
    [42, -13.5, -28.5],
    [52, -18.5, -28.1],
    [60, -24.0, -29.4],
    [66, -29.0, -31.4],
    [70, -33.0, -33.6], // a pointed tip
  ],
  wrist: 33,
  wingZ: 1.4,
  tail: { root: -35.5, length: 18.8, rootHalf: 2.2, endHalf: 7.2, end: (u) => -0.02 * u * u },
  root: 5.5,
  glide: 0.14,
  beat: { up: 25, down: 37, rate: 2.8, hard: 1.6 },
  legs: 2.17,
};

// A rock ptarmigan: 35 cm long and 57 across, its tail 8 cm (the published
// 34-36, 54-60 and 8), the outline after photographs of winter birds.
const PTARMIGAN: Species = {
  name: 'Ptarmigan',
  body: [
    [0.3, 0, 0, 0, 0.2],
    [0, 0.75, 0.9, 0.7, 0.2],
    [-1, 1.5, 1.7, 1.3, 0.3],
    [-2.5, 2.1, 2.3, 1.9, 0.4], // a small head
    [-4.2, 2.0, 2.1, 2.1, 0.4],
    [-6, 2.2, 2.0, 2.6, 0.3], // a neck it can draw up
    [-8.5, 3.6, 2.9, 4.2, 0.1],
    [-12, 5.3, 4.2, 6.0, -0.2], // and a very round body
    [-16, 5.7, 4.5, 6.2, -0.3],
    [-20, 4.6, 3.6, 4.6, -0.1],
    [-23.5, 2.8, 2.0, 2.5, 0.2],
    [-26, 1.4, 0.9, 1.0, 0.4],
    [-27, 0, 0, 0, 0.4],
  ],
  bill: { length: 1.5, depth: 1.0, width: 0.8, z: 0.15, droop: -0.3 }, // short, stout, curved
  eye: { x: -1.5, angle: 0.4, r: 0.38 },
  nape: -4.5,
  breast: -9.5,
  vent: -23,
  wing: [
    [3, -9.5, -21.5],
    [8, -8.8, -21.8],
    [13, -8.6, -21.0], // its wrist
    [17, -9.6, -20.2],
    [20, -10.8, -19.4], // where its fingers spread
  ],
  wrist: 13,
  wingZ: 1.4,
  fingers: {
    hand: 20,
    roots: [[-10.8, -12.8], [-12.8, -14.8], [-14.8, -17.0], [-17.0, -19.4]],
    tips: [[-12.6, 26.5], [-15.2, 28.5], [-17.8, 27.8], [-20.6, 25.8]],
  },
  tail: { root: -25.5, length: 6.5, rootHalf: 2.2, endHalf: 4.4, end: (u) => -0.12 * u * u },
  root: 4.8,
  glide: -0.12, // its wings bowed down, gliding
  beat: { up: 36, down: 52, rate: 8.5, hard: 1.4 },
  legs: 1.15,
  feathered: 3.4,
};

// A woodpigeon, about 41 cm long, 75 across: a small head on a very deep
// breast, long broad wings and a long, broad tail. Measurements from
// Wikipedia, the shape from photographs (see docs/birds.md).
const WOODPIGEON: Species = {
  name: 'Woodpigeon',
  body: [
    [0.3, 0, 0, 0, 0.2],
    [0, 0.65, 0.7, 0.55, 0.25],
    [-1.1, 1.15, 1.3, 1.0, 0.3],
    [-2.5, 1.5, 1.7, 1.35, 0.35], // a small head
    [-4.5, 1.7, 1.8, 1.9, 0.2],
    [-7.5, 3.0, 2.6, 3.5, 0],
    [-10.8, 4.0, 3.1, 4.6, -0.1], // a deep breast
    [-15, 4.0, 3.0, 4.1, -0.1],
    [-20, 2.9, 2.1, 2.4, 0],
    [-23.5, 1.8, 1.2, 1.2, 0.2],
    [-25.4, 0, 0, 0, 0.3],
  ],
  bill: { length: 2.1, depth: 0.65, width: 0.6, z: 0.1, droop: -0.12 },
  eye: { x: -1.25, angle: 0.45, r: 0.42 },
  nape: -3.4,
  breast: -6.6,
  vent: -21,
  wing: [
    [2.3, -7.4, -22.5],
    [8, -6.9, -24.6],
    [12.5, -6.7, -23.8], // its wrist
    [18, -8.2, -22.0],
    [25, -11.0, -20.4],
    [31, -14.2, -19.8],
    [35.5, -17.2, -20.2],
    [37.5, -19.4, -20.4],
  ],
  wrist: 12.5,
  wingZ: 0.9,
  tail: { root: -24.3, length: 15.2, rootHalf: 1.8, endHalf: 5.0, end: (u) => -0.06 * u * u },
  root: 3.6,
  glide: 0.35,
  beat: { up: 30, down: 44, rate: 5.6, hard: 1.6 },
  legs: 0.92,
};

// A white-throated swift, 16.5 cm long, 35.5 across: the common swift's build
// with rather shorter wings, and a longer tail only shallowly notched.
const WHITE_SWIFT: Species = {
  ...SWIFT,
  name: 'White-throated swift',
  wing: SWIFT.wing.map(([y, lead, trail]): [number, number, number] => [y * 0.8875, lead, trail]),
  wrist: 4.0,
  root: 1.15,
  tail: { root: -9.4, length: 5.4, rootHalf: 0.5, endHalf: 1.3, end: (u) => 0.2 * Math.pow(u, 1.3) },
};


// The plain bird (bird-shape.ts): its length and span, in its units.
// A Eurasian coot, 37 cm long, 75 across: a small head held up over its
// breast, a short ivory bill and a round body that floats low, with next to no
// tail. Measurements from Wikipedia, the outline after photographs of coots
// swimming (see docs/birds.md). Its neck is raised in its body's rings, since
// it is only ever drawn on the water, its wings folded.
const COOT: Species = {
  name: 'Coot',
  body: [
    [0.3, 0, 0, 0, 5.2],
    [0, 0.7, 1.0, 0.7, 5.2],
    [-1.2, 1.6, 2.0, 1.6, 5.3],
    [-3, 2.2, 2.4, 2.2, 5.2], // its head
    [-4.8, 2.0, 2.2, 2.6, 4.5],
    [-6.5, 2.3, 2.2, 4.2, 2.4], // its neck, down into its breast
    [-8.5, 4.5, 3.0, 5.0, 0.3],
    [-12, 6.0, 3.6, 4.9, 0],
    [-18, 6.5, 4.0, 4.9, 0],
    [-23, 5.5, 3.4, 4.2, 0.2],
    [-27, 3.0, 1.8, 1.8, 1.2],
    [-29, 1.5, 0.8, 0.8, 1.6],
    [-30, 0, 0, 0, 1.6],
  ],
  bill: { length: 3.1, depth: 1.5, width: 0.9, z: 5.2, droop: -0.5 },
  eye: { x: -2.2, angle: 0.45, r: 0.4 },
  nape: -5.7,
  breast: -9,
  vent: -25,
  wing: [
    [3, -9, -21],
    [8, -8.5, -21.5],
    [13, -8.5, -20.5], // its wrist
    [22, -10, -19.5],
    [30, -12, -19],
    [35, -14, -19.5],
    [37.5, -16.5, -19],
  ],
  wrist: 13,
  wingZ: 1.2,
  tail: { root: -28.5, length: 5.5, rootHalf: 1.2, endHalf: 2.2, end: (u) => -0.1 * u * u },
  root: 5,
  glide: 0.1,
  beat: { up: 35, down: 45, rate: 8, hard: 1.4 },
  legs: 1.2,
};

// A half-grown young coot, 26 cm long, downy and big-headed still, its bill
// short and its wings stubs. Measured on a photograph of one swimming (Fulica
// atra juvenile.jpg on Wikimedia Commons, see docs/birds.md); like the grown
// one's, its neck is raised in its rings.
const YOUNG_COOT: Species = {
  ...COOT,
  name: 'Young coot',
  body: [
    [0.2, 0, 0, 0, 3.95],
    [0, 0.75, 0.9, 0.9, 3.95],
    [-0.6, 1.3, 1.7, 1.6, 4.2],
    [-1.3, 1.7, 2.3, 2.2, 4.4],
    [-2.0, 1.95, 2.5, 4.6, 4.4], // its head, and its breast under its chin
    [-3.0, 2.1, 2.65, 7.4, 4.4],
    [-4.2, 2.2, 2.6, 8.0, 4.1],
    [-5.1, 2.5, 2.6, 7.2, 3.1],
    [-5.9, 3.1, 2.1, 5.4, 1.3],
    [-7, 3.7, 2.1, 4.5, 0.4],
    [-9.4, 4.4, 3.0, 4.3, 0.35],
    [-13.2, 5.0, 3.85, 4.1, 0.35],
    [-16, 4.8, 3.6, 3.8, 0.3],
    [-19, 4.0, 2.7, 3.2, 0.3],
    [-22.3, 2.3, 1.4, 1.6, 0.4],
    [-23.6, 1.3, 0.7, 0.8, 0.4],
    [-24.6, 0, 0, 0, 0.4],
  ],
  bill: { length: 2.2, depth: 1.5, width: 0.95, z: 3.9, droop: -1.0 },
  eye: { x: -1.25, angle: 0.3, r: 0.36 },
  nape: -5.3,
  breast: -7,
  vent: -21,
  wing: [
    [2, -9, -14.5],
    [4, -8.8, -15],
    [6, -8.8, -14.5],
    [8, -9.6, -14],
    [9.5, -10.6, -13.6],
    [10.5, -11.8, -13.2],
  ],
  wrist: 6,
  wingZ: 1.0,
  tail: { root: -23.6, length: 1.8, rootHalf: 0.8, endHalf: 1.0, end: (u) => -0.2 * u * u },
  root: 3.5,
};

// A common eider, 60 cm long, drake and duck alike in shape (the drake a
// little the larger, which is not drawn): a heavy sea duck, its long wedge of
// a bill running on from its sloping forehead, its neck raised, floating low.
// Length, span and bill from published measurements, the outline from
// photographs of eiders swimming (see docs/birds.md). Only ever drawn on the
// water, its wings folded.
const EIDER: Species = {
  name: 'Eider',
  body: [
    [0, 0, 0, 0, 13.4],
    [-0.4, 1.5, 1.6, 1.3, 13.5],
    [-1.5, 2.4, 2.3, 2.3, 13.8],
    [-3, 3.1, 3.4, 3.2, 14.0], // its head, its forehead sloping into its bill
    [-4.6, 3.6, 4.6, 7.6, 13.7],
    [-6, 3.8, 6.4, 13.4, 12], // its neck, down into its breast
    [-7.6, 4.1, 8.6, 15, 9],
    [-9.2, 4.6, 6.8, 14.6, 7.8],
    [-10.6, 5.6, 3.8, 11.8, 4.4],
    [-13, 8.0, 5.8, 8.2, 0.5],
    [-17, 9.4, 6.8, 7.8, 0],
    [-23, 9.4, 6.8, 7.6, 0],
    [-29, 7.6, 5.4, 5.8, 0],
    [-34, 4.6, 3.0, 3.0, 0],
    [-38, 2.2, 1.2, 1.2, 0.2],
    [-39.5, 0, 0, 0, 0.3],
  ],
  bill: { length: 6.4, depth: 3.5, width: 2.8, z: 13.3, droop: -1.5, hook: 0.25, blunt: 0.48 },
  eye: { x: -3.2, angle: 0.55, r: 0.5 },
  nape: -9,
  breast: -11,
  vent: -38,
  wing: [
    [4, -11, -25],
    [10, -10.5, -25],
    [17, -10, -23.5], // its wrist
    [27, -12, -23],
    [37, -15, -22.5],
    [43, -18, -23],
    [47.5, -21, -23],
  ],
  wrist: 17,
  wingZ: 1.5,
  tail: { root: -37.5, length: 5.5, rootHalf: 2.2, endHalf: 1.4, end: (u) => -1.4 * u * u },
  root: 9.5, // no less than half its width, or the shader trims its body
  glide: 0.1,
  beat: { up: 35, down: 45, rate: 5.5, hard: 1.4 },
  legs: 1.2,
};

export const SPECIES: Species[] = [STARLING, ROOK, JACKDAW, SWIFT, SPARROW, PIGEON, GULL, PTARMIGAN, WOODPIGEON, WHITE_SWIFT, COOT, YOUNG_COOT, EIDER];

const PLAIN_LENGTH = 1.32;
const PLAIN_SPAN = 2.24;

// How finely each part is built at each level of detail: rows along it, and
// points round each row.
interface Detail {
  body: [number, number];
  wing: [number, number];
  tail: [number, number];
  bill: [number, number];
  finger: [number, number];
}
const DETAILS: Detail[] = [
  { body: [5, 4], wing: [3, 3], tail: [1, 3], bill: [1, 3], finger: [2, 3] }, // far: a few pixels
  { body: [12, 6], wing: [9, 5], tail: [4, 4], bill: [3, 4], finger: [4, 3] },
  { body: [30, 14], wing: [26, 10], tail: [12, 8], bill: [8, 8], finger: [10, 5] }, // close
];

// A curve through keypoints [t, value], t rising: smooth between them
// (Catmull-Rom), held level past the ends.
function curve(points: Point[]): (t: number) => number {
  return (t) => {
    const n = points.length;
    if (t <= points[0][0]) return points[0][1];
    if (t >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (points[i + 1][0] < t) i++;
    const [t1, p1] = points[i];
    const [t2, p2] = points[i + 1];
    const u = (t - t1) / (t2 - t1);
    const p0 = i > 0 ? points[i - 1][1] : p1 - (p2 - p1);
    const p3 = i + 2 < n ? points[i + 2][1] : p2 + (p2 - p1);
    const u2 = u * u;
    const u3 = u2 * u;
    return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  };
}

const steps = (a: number, b: number, count: number): number[] =>
  Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count);

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The points round a row: evenly, or for a flat part with only three, its
// front edge, its top in the middle and its back edge, so it keeps both edges
// (and is flat underneath).
const around = (cols: number, flat: boolean): number[] =>
  flat && cols === 3 ? [0, 0.25, 0.5] : Array.from({ length: cols }, (_, c) => c / cols);

// A mesh being built: vertices (SPECIES_FLOATS floats each) and triangles,
// as indices into them.
interface Mesh {
  vertices: number[];
  indices: number[];
}

// A tube: a ring of points from point(t, v) for each t of `rows`, v in [0, 1)
// round it, each with where it lies on its part, joined ring to ring. Its
// normals are smoothed over the faces that meet at each point, and turned
// outward, away from each ring's middle.
function tube(mesh: Mesh, rows: number[], vs: number[], point: (t: number, v: number) => [number, number, number, number], part: number): void {
  const cols = vs.length;
  const at = rows.map((t) => vs.map((v) => point(t, v)));
  const grid: Vec3[][] = at.map((ring) => ring.map((p): Vec3 => [p[0], p[1], p[2]]));
  const last = grid.length - 1;
  const normals: Vec3[][] = grid.map((ring) => ring.map((): Vec3 => [0, 0, 0]));
  const add = (r: number, c: number, n: Vec3) => {
    const m = normals[r][c % cols];
    for (let k = 0; k < 3; k++) m[k] += n[k];
  };
  for (let r = 0; r < last; r++) {
    for (let c = 0; c < cols; c++) {
      const n = cross(sub(grid[r + 1][(c + 1) % cols], grid[r][c]), sub(grid[r + 1][c], grid[r][(c + 1) % cols]));
      add(r, c, n);
      add(r, c + 1, n);
      add(r + 1, c, n);
      add(r + 1, c + 1, n);
    }
  }
  let outward = 0;
  for (let r = 0; r <= last; r++) {
    const middle: Vec3 = [0, 0, 0];
    for (const p of grid[r]) for (let k = 0; k < 3; k++) middle[k] += p[k] / cols;
    for (let c = 0; c < cols; c++) {
      const n = normals[r][c];
      // A ring shrunk to a point takes the normals of the ring beside it.
      if (Math.hypot(...n) < 1e-12) n.splice(0, 3, ...normals[r === 0 ? 1 : r - 1][c]);
      outward += dot(n, sub(grid[r][c], middle));
    }
  }
  const flip = outward < 0 ? -1 : 1;
  const first = mesh.vertices.length / SPECIES_FLOATS;
  for (let r = 0; r <= last; r++) {
    for (let c = 0; c < cols; c++) {
      const p = at[r][c];
      const n = normals[r][c];
      const len = (Math.hypot(...n) || 1) * flip;
      mesh.vertices.push(p[0], p[1], p[2], p[3], n[0] / len, n[1] / len, n[2] / len, part);
    }
  }
  for (let r = 0; r < last; r++) {
    for (let c = 0; c < cols; c++) {
      const a = first + r * cols + c;
      const b = first + r * cols + ((c + 1) % cols);
      const d = a + cols;
      const e = b + cols;
      mesh.indices.push(a, b, d, d, b, e);
    }
  }
}

// A section across a flat part from its front edge `lead` to its back edge
// `trail`, `thick` at its thickest: rounded in front, thinning behind, fuller
// on top. v goes round it. Gives where along it, its height, and how far back
// it is, 0 to 1.
function section(lead: number, trail: number, thick: number, v: number): [number, number, number] {
  const a = v * 2 * Math.PI;
  const c = 0.5 * (1 - Math.cos(a));
  const t = (thick * Math.sqrt(c) * (1 - c)) / 0.385;
  const camber = 0.3 * thick * 4 * c * (1 - c);
  return [lead - c * (lead - trail), camber + (a < Math.PI + 1e-9 && a > 1e-9 ? t : -0.6 * t), c];
}

// Its body's curves: half width, height above and depth below its line, and
// the line's height, each along x.
function bodyCurves(s: Species) {
  const at = (k: number) => curve(s.body.map((b): Point => [-b[0], b[k]]));
  const [width, top, bottom, line] = [at(1), at(2), at(3), at(4)];
  return {
    width: (x: number) => Math.max(width(-x), 0),
    top: (x: number) => Math.max(top(-x), 0),
    bottom: (x: number) => Math.max(bottom(-x), 0),
    line: (x: number) => line(-x),
  };
}

function body(s: Species, d: Detail, mesh: Mesh): void {
  const { width, top, bottom, line } = bodyCurves(s);
  const front = s.body[0][0];
  const back = s.body[s.body.length - 1][0];
  tube(mesh, steps(front, back, d.body[0]), around(d.body[1], false), (x, v) => {
    const a = v * 2 * Math.PI;
    const sin = Math.sin(a);
    return [x, width(x) * Math.cos(a), line(x) + (sin > 0 ? top(x) : bottom(x)) * sin, 0];
  }, PART.body);
}

// Its bill: deep at its base, tapering to its tip, the tip curving down; a
// gull's with the angle under its lower half and a hooked tip.
function bill(s: Species, d: Detail, mesh: Mesh): void {
  const b = s.bill;
  tube(mesh, steps(-0.15, 1, d.bill[0]), around(d.bill[1], false), (t, v) => {
    const u = Math.max(t, 0);
    const a = v * 2 * Math.PI;
    const sin = Math.sin(a);
    const gonys = (b.gonys ?? 0) * Math.exp(-Math.pow((u - 0.68) / 0.16, 2));
    const hook = (b.hook ?? 0) * Math.pow(Math.max((u - 0.7) / 0.3, 0), 2);
    // A duck's ends in a broad nail, rounded off, not in a point.
    const nail = (b.blunt ?? 0) * Math.sqrt(Math.max(1 - Math.pow(u, 8), 0));
    const up = 0.5 * b.depth * Math.max(Math.pow(1 - u, 0.85), nail);
    const down = 0.5 * b.depth * Math.max(Math.pow(1 - u, 1.1), nail) + gonys * (1 - u);
    const z = b.z + b.droop * u * u - hook;
    return [t * b.length, 0.5 * b.width * Math.max(Math.pow(1 - u, 0.75), nail) * Math.cos(a), z + (sin > 0 ? up : down) * sin, u];
  }, PART.bill);
}

function wing(s: Species, d: Detail, side: number, mesh: Mesh): void {
  const keys = s.wing;
  const lead = curve(keys.map((k): Point => [k[0], k[1]]));
  const trail = curve(keys.map((k): Point => [k[0], k[2]]));
  const start = 0.5 * keys[0][0];
  const end = keys[keys.length - 1][0];
  const fingered = s.fingers !== undefined;
  tube(mesh, steps(start, end, d.wing[0]), around(d.wing[1], true), (y, v) => {
    const out = (y - start) / (end - start);
    const chord = lead(y) - trail(y);
    // Thinning out along it; closing at a tip, or open where fingers grow from it.
    const thick = 0.1 * chord * (1 - 0.6 * out) * (fingered ? 1 : Math.sqrt(Math.max(1 - Math.pow(out, 6), 0)));
    const [x, z, c] = section(lead(y), trail(y), thick, v);
    return [x, side * y, z + s.wingZ, c];
  }, PART.wing);

  // Each finger, a long primary from inside the hand to its tip, narrowing
  // past where its outer web is cut away (its emargination).
  const f = s.fingers;
  if (!f) return;
  f.roots.forEach(([front, back], k) => {
    const tip = f.tips[k];
    const root: Point = [(front + back) / 2, f.hand];
    const half = (front - back) / 2;
    const along: Point = [tip[0] - root[0], tip[1] - root[1]];
    const length = Math.hypot(...along);
    const across: Point = [along[1] / length, -along[0] / length]; // toward its front edge
    if (across[0] < 0) {
      across[0] *= -1;
      across[1] *= -1;
    }
    tube(mesh, steps(-0.15, 1, d.finger[0]), around(d.finger[1], true), (t, v) => {
      const u = Math.max(t, 0);
      const w = half * (u < 0.55 ? 1 - 0.2 * (u / 0.55) : 0.8 * Math.pow(Math.max(1 - (u - 0.55) / 0.45, 0), 0.6));
      const [offset, z, c] = section(w, -w, 0.08 * half * (1 - 0.7 * u), v);
      // Each bowed back a little, and each its own amount, as a long
      // feather bends under the air.
      const bow = length * BOWS[k % BOWS.length] * Math.sin(Math.PI * u);
      const x = root[0] + along[0] * t + across[0] * (offset - bow);
      const y = root[1] + along[1] * t + across[1] * (offset - bow);
      return [x, side * y, z + s.wingZ + 0.02 * length * u, u + 0 * c];
    }, PART.finger);
  });
}

// How far each finger bows, as a share of its length: no two alike.
const BOWS = [0.035, 0.052, 0.021, 0.061, 0.043];

// Far off, a corvid's fingers are too fine to see apart: its wing is drawn
// out to their tips in one, its hand ending in their spread.
function fingersClosed(s: Species): Species {
  const f = s.fingers;
  if (!f) return s;
  const tip = Math.max(...f.tips.map((p) => p[1]));
  const front = f.tips[0];
  const back = f.tips[f.tips.length - 1];
  return {
    ...s,
    wing: [...s.wing, [(f.hand + tip) / 2, (s.wing[s.wing.length - 1][1] + front[0]) / 2, (s.wing[s.wing.length - 1][2] + back[0]) / 2], [tip, (front[0] + back[0]) / 2 + 1, (front[0] + back[0]) / 2 - 1]],
    fingers: undefined,
  };
}

// Its tail, fanned from where it leaves the body to its end, along its rows.
function tail(s: Species, d: Detail, mesh: Mesh): void {
  const t = s.tail;
  const { line } = bodyCurves(s);
  tube(mesh, steps(0, 1, d.tail[0]), around(d.tail[1], true), (u, v) => {
    const half = t.rootHalf + (t.endHalf - t.rootHalf) * Math.pow(u, 0.8);
    const [y, z, c] = section(half, -half, 0.05 * t.length * (1 - 0.6 * u), v);
    const out = Math.abs(1 - 2 * c);
    const x = t.root - t.length * u * (1 + t.end(out));
    return [x, y, z + line(t.root) + 0.1 * t.rootHalf, u];
  }, PART.tail);
}

// A thin round limb from a to b, its radius from r0 to r1, `at` from at0 to
// at1 along it (how far a step moves it: see the legs in species_vertex).
function limb(mesh: Mesh, a: Vec3, b: Vec3, r0: number, r1: number, at0: number, at1: number, sides: number): void {
  const d = sub(b, a);
  const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const one = unit(cross(d, Math.abs(d[1]) < 0.9 * Math.hypot(...d) ? [0, 1, 0] : [1, 0, 0]));
  const two = unit(cross(d, one));
  tube(mesh, steps(0, 1, 2), around(sides, false), (t, v) => {
    const r = r0 + (r1 - r0) * t;
    const c = Math.cos(v * 2 * Math.PI) * r;
    const s = Math.sin(v * 2 * Math.PI) * r;
    const p = [0, 1, 2].map((k) => a[k] + d[k] * t + one[k] * c + two[k] * s);
    return [p[0], p[1], p[2], at0 + (at1 - at0) * t];
  }, PART.leg);
}

// Its legs, standing: feathered above, then the bare tarsus down to three toes
// forward and one back. A starling's, after photographs, its tarsus about 3 cm;
// the others' as many times as big as `s.legs` has it, set under a body as many
// times as long. Drawn only on the ground (see species_vertex, whose hip and
// ground these agree with).
function legs(s: Species, mesh: Mesh, sides: number): void {
  const [b, l] = [s.vent / STARLING.vent, s.legs];
  for (const side of [1, -1]) {
    const hip: Vec3 = [-7 * b, side * 0.75 * b, -0.8 * b];
    const ankle: Vec3 = [-7 * b - 0.7 * l, side * 0.8 * b, -0.8 * b - 2.8 * l];
    const foot: Vec3 = [-7 * b + 0.2 * l, side * 0.9 * b, -0.8 * b - 5.65 * l];
    const thick = s.feathered ?? 1;
    limb(mesh, hip, ankle, 0.55 * b, 0.22 * l * thick, 0, 0.45, sides);
    limb(mesh, ankle, foot, 0.2 * l * thick, 0.17 * l * thick, 0.45, 1, sides);
    const toes: [number, number][] = [[1.7, side * 0.9], [2.0, 0], [1.7, side * -0.8], [-1.5, 0]];
    for (const [x, y] of toes) limb(mesh, foot, [foot[0] + x * l, foot[1] + y * l, foot[2] - 0.15 * l], 0.15 * l * thick, 0.05 * l * thick, 1, 1, sides);
  }
}

// Its size: from the tip of its bill to the tip of its tail, and across its wings.
function measure(s: Species): { length: number; span: number } {
  const tailEnd = Math.max(...steps(0, 1, 20).map((u) => s.tail.length * (1 + s.tail.end(u))));
  const tips = [s.wing[s.wing.length - 1][0], ...(s.fingers?.tips.map((p) => p[1]) ?? [])];
  return { length: s.bill.length - (s.tail.root - tailEnd), span: 2 * Math.max(...tips) };
}

// A kind's measurements for the shaders, in its own scaled units (see
// SpeciesHeader in species.wgsl): where its wings turn, glide and beat, its
// half span; its eye; the base of its bill, its nape, breast and vent; its
// tail root and wrist; where its levels of detail begin, in records; its
// tail length and its bill; how far up and down its wings go; and its legs.
function header(s: Species, scale: (x: number) => number, k: number, starts: number[]): number[] {
  const { width, top, line } = bodyCurves(s);
  const e = s.eye;
  const eye: Vec3 = [e.x, width(e.x) * Math.cos(e.angle) * 0.98, line(e.x) + top(e.x) * Math.sin(e.angle) * 0.98];
  const { span } = measure(s);
  return [
    s.root * k, s.glide, s.beat.hard, (span / 2) * k,
    scale(eye[0]), eye[1] * k, eye[2] * k, e.r * k,
    scale(0), scale(s.nape), scale(s.breast), scale(s.vent),
    scale(s.tail.root), s.wrist * k, starts[1], starts[2],
    s.tail.length * k, s.bill.z * k, s.bill.length * k, s.bill.depth * k,
    (s.beat.up * Math.PI) / 180, (s.beat.down * Math.PI) / 180, k, s.legs, // k: its units to a cm
  ];
}

export interface SpeciesMeshes {
  vertices: Float32Array; // every kind's block, one after another
  indices: Uint32Array; // their triangles, as indices into `vertices`
  // For each kind: its block's first record;
  // its size beside a starling's (sqrt(length * span), measured as the plain
  // bird is drawn); and for each level of detail its first index and how many.
  // `leg`, a cm of a starling's leg on it (see `legs`), as a share of that size.
  kinds: { base: number; size: number; leg: number; lods: { first: number; count: number }[] }[];
}

// Every kind, at every level of detail.
export function speciesMeshes(): SpeciesMeshes {
  const vertices: number[] = [];
  const indices: number[] = [];
  const kinds: SpeciesMeshes['kinds'] = [];
  const starling = measure(STARLING);
  for (const s of SPECIES) {
    const { length, span } = measure(s);
    const k = Math.sqrt((PLAIN_LENGTH * PLAIN_SPAN) / (length * span));
    // Its middle, halfway from bill tip to tail tip, a little ahead of the
    // bird's place, as the plain bird's is.
    const middle = s.bill.length - length / 2;
    const scale = (x: number) => (x - middle) * k + 0.05 * length * k;
    const base = vertices.length / SPECIES_FLOATS;
    const meshes: Mesh[] = DETAILS.map((d, level) => {
      const mesh: Mesh = { vertices: [], indices: [] };
      body(s, d, mesh);
      bill(s, d, mesh);
      const wingOf = level === 0 ? fingersClosed(s) : s;
      wing(wingOf, d, 1, mesh);
      wing(wingOf, d, -1, mesh);
      tail(s, d, mesh);
      if (s.legs && level > 0) legs(s, mesh, level === 1 ? 3 : 6);
      for (let i = 0; i < mesh.vertices.length; i += SPECIES_FLOATS) {
        mesh.vertices[i] = scale(mesh.vertices[i]);
        mesh.vertices[i + 1] *= k;
        mesh.vertices[i + 2] *= k;
      }
      return mesh;
    });
    const starts: number[] = [];
    let at = SPECIES_HEADER;
    for (const m of meshes) {
      starts.push(at);
      at += m.vertices.length / SPECIES_FLOATS;
    }
    vertices.push(...header(s, scale, k, starts));
    const lods = meshes.map((m, level) => {
      const first = indices.length;
      for (const i of m.indices) indices.push(base + starts[level] + i);
      vertices.push(...m.vertices);
      return { first, count: m.indices.length };
    });
    const size = Math.sqrt((length * span) / (starling.length * starling.span));
    kinds.push({ base, size, leg: k * s.legs, lods });
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), kinds };
}

// Which of SPECIES a bird colour from the Kind menu is, or -1 for none (the
// sky's colour, or one of the user's own).
export function speciesOf(colour: number): number {
  const name = BIRD_COLOURS.find((b) => b.colour === colour)?.name;
  return SPECIES.findIndex((s) => s.name === name);
}
