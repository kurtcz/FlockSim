// Where the flock's birds come down to rest, in 3D: places on the ground that
// suit their kind, near the middle of the flock's sky. Rooks, starlings, gulls
// and pigeons stand in the open, well off hedges and trees, where nothing
// can come at them unseen; sparrows keep near a hedge to dive into. On the
// coast and in the canyons they sit along the cliffs' edge and on ledges in the
// face (perches.ts), and at sea on a skerry (skerry.ts). Swifts never land: they sleep on the wing.
// flock.wgsl brings the birds down there and sends them off again (come_down
// and stand).

import { canyonDrawn } from './canyon';
import { Cliffs } from './cliffs';
import { LANDSCAPES, MAX_RESTS, kindSize, type Flock } from './flock';
import { PERCHES, Sills, type Perch } from './perches';
import { SKERRIES, skerryHeight } from './skerry';
import { BIRD_COLOURS } from './species-mesh';
import type { Updraught } from './updraught';

// A place to rest: its middle, on the ground; how far it reaches from there;
// and each bird's own spot. World units.
export interface Rest {
  at: [number, number, number];
  wide: number;
  perches: Perch[];
  // How high the ground lies at (x, z), and whether that is on it and not past a cliff's edge, 0 or 1.
  top(x: number, z: number): { y: number; on: number };
  // On open ground: how high what stands at (x, z) reaches, hedges and trees with it. It may hide the place.
  over?(x: number, z: number): number;
}

const SEA = -1.5; // the ground's level (see falcon3d.ts)
// At sea they sit on bare rock with nothing to hide them, and are drawn
// larger than in a field, or they could not be made out: about as big as they
// are beside the ones living there (colony.ts).
export const SKERRY_SIZE = 0.6;
const WIDE = 0.2; // how far a place in the open reaches
const APART = 1; // and places there are at least this far from one another, if there is room
const FAR = 4.5; // no place is further from the middle than this
const STEP = 0.22; // looking for places, this far apart
const STEEP = 0.3;
const HIGHEST = 0.7; // no place is higher than this, for the flock flies about 0
const EDGE_APART = 1.3; // along a cliff, places are at least this far from one another
export const GROUND_SIZE = 0.2; // a bird on the ground, beside one in the air (as in common.wgsl)
const BIRD_LONG = 0.03 * GROUND_SIZE; // a starling there, from bill to tail
const ROOM = 3.2; // bird's lengths apart, about, that they stand in the open
const HIDES = 0.012; // what stands taller than this is a hedge or a tree
const HEDGE = [0.12, 0.4]; // how far from one the others stand at least, and sparrows at most
const SHORE = 0.02; // over a lake's level, in eye heights
const LAKES = { Hills: -0.075, Mountains: -0.15 }; // (water_level in birds.wgsl)

// The ground as the birds find it: how high it lies at (x, z) over the sea's
// level; and what stands on it there, or null where no bird may stand.
interface Ground {
  height(x: number, z: number): number;
  open(x: number, z: number): boolean;
}

// Spots for a party about (x, z): evenly spread, but not quite in order.
function spread(ground: Ground, x: number, z: number, wide: number, long: number): Perch[] {
  const room = ROOM * long;
  const turn = (x * 31 + z * 17) % 6.28;
  const spots: Perch[] = [];
  for (let n = 0; n < PERCHES; n++) {
    const out = room * 0.6 * Math.sqrt(n + 0.5);
    if (out > wide) break;
    const a = n * 2.39996 + turn;
    const [px, pz] = [x + Math.cos(a) * out + (Math.random() - 0.5) * room * 0.8, z + Math.sin(a) * out + (Math.random() - 0.5) * room * 0.8];
    if (ground.open(px, pz)) spots.push([px, SEA + ground.height(px, pz), pz, 20]);
  }
  return spots;
}

// The best of the ground's places, for birds `long`: level and near the middle, none on another.
function best(ground: Ground, wide: number, long: number): Rest[] {
  const found: { x: number; z: number; score: number }[] = [];
  for (let x = -FAR; x <= FAR; x += STEP) {
    for (let z = -FAR; z <= FAR; z += STEP) {
      const from = Math.hypot(x, z);
      if (from > FAR || !ground.open(x, z)) continue;
      const round = Array.from({ length: 8 }, (_, k) => [x + Math.cos((k * Math.PI) / 4) * wide, z + Math.sin((k * Math.PI) / 4) * wide]);
      if (round.some(([a, b]) => !ground.open(a, b))) continue;
      const mid = ground.height(x, z);
      if (SEA + mid > HIGHEST) continue;
      const steep = Math.max(...round.map(([a, b]) => Math.abs(ground.height(a, b) - mid))) / wide;
      if (steep < STEEP) found.push({ x, z, score: from + 4 * steep });
    }
  }
  found.sort((a, b) => a.score - b.score);
  const taken: typeof found = [];
  for (const apart of [APART, 2.2 * wide]) {
    for (const place of found) {
      if (taken.length === MAX_RESTS) break;
      if (taken.every((t) => Math.hypot(t.x - place.x, t.z - place.z) > apart)) taken.push(place);
    }
  }
  const top = (x: number, z: number) => ({ y: SEA + ground.height(x, z), on: 1 });
  return taken.map(({ x, z }) => ({ at: [x, top(x, z).y, z], wide, perches: spread(ground, x, z, wide, long), top }));
}

// Stretches of the cliffs' edge with room for a party, those nearest the middle.
function along(cliffs: Cliffs, sills: Sills, long: number): Rest[] {
  const found: { x: number; z: number; from: number }[] = [];
  const top = (x: number, z: number) => sills.topAt(x, z);
  for (let x = -FAR; x <= FAR; x += STEP) {
    for (let z = -FAR; z <= FAR; z += STEP) {
      const from = Math.hypot(x, z);
      if (from <= FAR && Math.abs(cliffs.face(x, z).inside) < STEP) found.push({ x, z, from });
    }
  }
  found.sort((a, b) => a.from - b.from);
  const taken: Rest[] = [];
  for (const { x, z } of found) {
    if (taken.length === MAX_RESTS) break;
    if (taken.some((t) => Math.hypot(t.at[0] - x, t.at[2] - z) < EDGE_APART)) continue;
    const perches = sills.by(x, z, long);
    if (perches.length < PERCHES / 3) continue;
    const at = [0, 1, 2].map((k) => perches.reduce((s, p) => s + p[k], 0) / perches.length) as Rest['at'];
    const wide = Math.max(...perches.map((p) => Math.hypot(p[0] - at[0], p[2] - at[2])));
    taken.push({ at, wide, perches, top });
  }
  return taken;
}

// The ground about (x, z), whatever stands there: for a flock put down there by the game.
export function groundThere(updraught: Updraught, x: number, z: number, wide: number, eyeHeight: number): Rest {
  const height = (gx: number, gz: number) => SEA + updraught.groundAt(gx, gz, true, eyeHeight);
  return {
    at: [x, height(x, z), z],
    wide,
    perches: [],
    top: (gx, gz) => ({ y: height(gx, gz), on: 1 }),
    over: (gx, gz) => height(gx, gz) + updraught.coverAt(gx, gz, eyeHeight),
  };
}

// The cliffs' own rock as it is drawn, or null while that is still being worked out.
export function sillsOf(canyon: boolean, noise: Float32Array | null, eyeHeight: number): Sills | null {
  const drawn = canyon ? canyonDrawn() : null;
  return !noise || (canyon && !drawn) ? null : new Sills(drawn, eyeHeight, noise);
}

// The places in a landscape for a kind of bird (its name in the Kind menu), or
// null while its ground is still being worked out. `eyeHeight`: the landing
// page's, in world units, by which the land is measured.
function restsFor(landscape: string, kind: string, updraught: Updraught | null, noise: Float32Array | null, cliffs: Cliffs, eyeHeight: number): Rest[] | null {
  if (kind === 'Swift' || kind === 'White-throated swift') return [];
  const long = BIRD_LONG * kindSize(kind);
  if (landscape === 'Sea') {
    return best({ height: skerryHeight, open: (x, z) => skerryHeight(x, z) > 0.07 }, SKERRIES.room, long * (SKERRY_SIZE / GROUND_SIZE));
  }
  if (landscape === 'Coast' || landscape === 'Canyon') {
    cliffs.canyon = landscape === 'Canyon';
    const sills = sillsOf(cliffs.canyon, noise, eyeHeight);
    return sills && along(cliffs, sills, long);
  }
  if (landscape === 'Hills' || landscape === 'Mountains') {
    if (!updraught?.cover) return null;
    const farm = landscape === 'Hills';
    const dry = (LAKES[landscape] + SHORE) * eyeHeight;
    const height = (x: number, z: number) => updraught.groundAt(x, z, farm, eyeHeight);
    const cover = (x: number, z: number) => (farm ? updraught.coverAt(x, z, eyeHeight) : updraught.woodsAt(x, z, eyeHeight));
    const covered = (x: number, z: number) => cover(x, z) > HIDES;
    const over = (x: number, z: number) => SEA + height(x, z) + cover(x, z);
    const seen = (places: Rest[]) => places.map((place) => ({ ...place, over }));
    const planted = (x: number, z: number) => farm && updraught.plantedAt(x, z, eyeHeight);
    const ring = (x: number, z: number, wide: number, met = covered) => {
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        if (met(x + Math.cos(a) * wide, z + Math.sin(a) * wide)) return true;
      }
      return false;
    };
    const shy = kind === 'Sparrow';
    const open = (x: number, z: number) => height(x, z) > dry && !covered(x, z) && !ring(x, z, HEDGE[0]) && !planted(x, z) && !ring(x, z, WIDE, planted);
    if (shy) {
      const near = best({ height, open: (x, z) => open(x, z) && (ring(x, z, HEDGE[1]) || ring(x, z, HEDGE[1] / 2)) }, WIDE * 0.7, long);
      if (near.length) return seen(near);
    }
    for (const wide of [WIDE, WIDE * 0.7, WIDE * 0.5]) {
      const places = best({ height, open }, wide, long);
      if (places.length >= 5) return seen(places);
    }
    return seen(best({ height, open }, WIDE * 0.35, long));
  }
  return []; // nothing lies below
}

// A flock's places to rest, worked out anew when it goes to another landscape
// or is of another kind.
export class Rests {
  private key = '';
  private places: Rest[] = [];
  private readonly cliffs: Cliffs;

  constructor(private readonly eyeHeight: number) {
    this.cliffs = new Cliffs(eyeHeight);
  }

  of(flock: Flock): Rest[] {
    const land = LANDSCAPES[flock.settings.landscape];
    const kind = BIRD_COLOURS.find((b) => b.colour === flock.settings.birdColour)?.name ?? 'Bird';
    const key = `${land}/${kind}`;
    if (key !== this.key) {
      const places = restsFor(land, kind, flock.updraught, flock.noiseTable, this.cliffs, this.eyeHeight);
      if (!places) return []; // its ground is not worked out yet
      this.places = places;
      this.key = key;
    }
    return this.places;
  }
}
