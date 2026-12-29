// Where birds sit on the coast's cliffs and the canyons' walls: in a row right
// at the edge, looking out, and on the ledges in the face below it. The rock as
// it is drawn stands out and falls back by a bird's length and more from the
// line on the map, so its relief is worked out here once more, as
// coast.wgsl and canyon.wgsl have it, and each bird gets a spot of its own on it.

import { canyonDrawn } from './canyon';
import { CANYON_HALF, CANYON_SIDE, LEAN, groundOf } from './canyon-map';
import { COAST_HALF, COAST_SIDE, shoreAt, smoothstep } from './coast-map';

/** x, y, z (world units) and the way out from the rock (radians, from x to z), 10 more on a ledge; 20 on open ground. */
export type Perch = [number, number, number, number];
export const PERCHES = 128; // to a place, at most (as in flock.wgsl)

const SEA = -1.5;
const ALONG = 0.4; // world units either way of a place's middle that the row goes on
const LEDGE_ALONG = 0.65; // and that they sit on ledges: past the next place's, so no stretch of wall is left bare
const LEDGES = 84; // of a place's perches, at most
const ROW = 9; // birds side by side on a ledge, at most, and how far that reaches (their lengths; the second, up or down)
const ROW_REACH = [6, 0.7];
const BEYOND = 0.36; // eye heights out from the map's line, where the rock surely has not begun
const DEEP = 0.4; // and in from it, where it surely has
const COARSE = 0.008; // looking for the face, this far apart, and then closer by halves
const FINE = 0.001;
const RISE = 0.01; // and for ledges, up it
const STEP_BACK = 0.012; // a ledge is at least this deep, or it does not show as one
const TALL = 0.5; // no cliff lower than this is sat on

// noise() of birds.wgsl, from the very table the shaders have (noiseTable in flock.ts).
let table = new Float32Array(0);
let side = 0;
function noise(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [f, g] = [x - i, y - j];
  const [u, v] = [f * f * (3 - 2 * f), g * g * (3 - 2 * g)];
  const [a, b, c, d] = [i & (side - 1), (i + 1) & (side - 1), (j & (side - 1)) * side, ((j + 1) & (side - 1)) * side];
  return (table[c + a] * (1 - u) + table[c + b] * u) * (1 - v) + (table[d + a] * (1 - u) + table[d + b] * u) * v;
}

const part = (v: number) => Math.min(Math.max(v, 0), 1);

// The map as the shaders read it: between its points, straight from one to the next.
function sampled(half: number, side: number, at: (x: number, z: number, i: number, j: number) => number[]) {
  const known = new Map<number, number[]>();
  const step = (2 * half) / side;
  const point = (i: number, j: number) => {
    const key = j * side + i;
    let v = known.get(key);
    if (!v) known.set(key, (v = at((i + 0.5) * step - half, (j + 0.5) * step - half, i, j)));
    return v;
  };
  return (x: number, z: number): number[] => {
    const [a, b] = [(x + half) / step - 0.5, (z + half) / step - 0.5];
    const [i, j] = [Math.floor(a), Math.floor(b)];
    const [f, g] = [a - i, b - j];
    const [p, q, r, s] = [point(i, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1)];
    return p.map((v, k) => (v * (1 - f) + q[k] * f) * (1 - g) + (r[k] * (1 - f) + s[k] * f) * g);
  };
}

interface Rock {
  line(x: number, z: number): number; // how far in from the edge, before any pillar moved: the way the row goes
  top(x: number, z: number): number;
  foot(x: number, z: number): number;
  solid(x: number, y: number, z: number): boolean; // whether the face, not the top, leaves (x, y, z) in the rock
}

// As shelf() in coast.wgsl.
function shelf(y: number, along: number, rough: number): number {
  const b = (y + 0.045 * Math.sin(along * 1.9) + 0.02 * Math.sin(along * 5.3 + 1) + 0.035 * Math.sin(y * 9 + along * 0.6) + 0.05 * rough) / 0.23;
  const n = Math.floor(b);
  const f = b - n;
  const here = smoothstep(0.2, 0.75, Math.sin(along * 2.1 + n * 2.4) + 0.6 * Math.sin(along * 5.7 + n * 4.1) + 0.9 * rough);
  return 0.065 * here * f * f * (1 - smoothstep(0.9, 1, f));
}

// As ribs() and coast_gaps() in coast.wgsl, seen from near by.
function ribs(x: number, y: number, z: number): number {
  const px = x + 0.05 * (noise(y * 7, 0.5 + z) - 0.5);
  const pz = z + 0.05 * (noise(y * 7, 9.5 + x) - 0.5);
  let out = 0.15 * (noise(px * 2.1 + 7.3, pz * 2.1 + 7.3) - 0.5);
  const along = 0.68 * x + z;
  const strong = smoothstep(0.4, 0.75, noise(along * 3.1, y * 1.2 + 4));
  if (strong > 0) {
    const wander = 0.03 * Math.sin(y * 2.3 + along * 1.7);
    out -= 0.075 * strong * (1 - smoothstep(0, 0.12 + 0.4 * strong, Math.abs(2 * noise((px + wander) * 4.3 + 1.9, (pz + wander) * 4.3 + 1.9) - 1)));
  }
  const rough = noise(px * 16, pz * 16) - 0.5;
  out += shelf(y, along, rough) + 0.026 * rough;
  out += 0.025 * (0.5 * (noise(x * 9 + 3.1, y * 11) + noise(z * 9, y * 11 + 5.7)) - 0.5);
  out += 0.008 * (noise(px * 47, pz * 47) - 0.5);
  return out + 0.014 * (0.5 * (noise(x * 31, y * 44) + noise(z * 31 + 2.3, y * 44)) - 0.5);
}
function chalk(): Rock {
  const map = sampled(COAST_HALF, COAST_SIDE, (x, z) => {
    const { inland, top, beach } = shoreAt(x, z);
    return [inland, top, beach];
  });
  const levels = (x: number, z: number) => {
    const [inland, high, beach] = map(x, z);
    return { inland, top: high - 0.035 * Math.exp(-Math.max(inland, 0) * 7), foot: Math.min((inland + beach) * 0.12, 0.05) };
  };
  return {
    line: (x, z) => map(x, z)[0],
    top: (x, z) => levels(x, z).top,
    foot: (x, z) => Math.max(levels(x, z).foot, 0),
    solid(x, y, z) {
      const { inland, top, foot } = levels(x, z);
      const up = part((y - foot) / (top - foot));
      return 0.07 * up - 0.05 * Math.exp(-up * 14) < inland + ribs(x, y, z);
    },
  };
}

// As noise_slope() and line_off() in birds.wgsl and canyon.wgsl.
function lineOff(x: number, z: number): number {
  const e = 0.01;
  const v = noise(x, z);
  const slope = Math.hypot(noise(x + e, z) - noise(x - e, z), noise(x, z + e) - noise(x, z - e)) / (2 * e);
  return Math.abs(v - 0.5) / Math.max(slope, 0.25);
}
// As wall_relief() in canyon.wgsl.
function relief(x: number, y0: number, z: number, top: number, foot: number): number {
  const up = part((y0 - foot) / Math.max(top - foot, 0.05));
  const y = y0 + 0.03 * (noise(x * 0.9, z * 0.9) - 0.5);
  const sx = x + 0.009 * (noise(y * 6, 1.5) - 0.5);
  const sz = z + 0.009 * (noise(y * 6, 7.5) - 0.5);
  const at = (by: number, a: number, b = a) => noise(sx * by + a, sz * by + b);
  const broad = at(3.7, 5);
  const low = smoothstep(0.16, 0.06, up + 0.08 * (broad - 0.5));
  const rough = at(9.1, 31) - 0.5;
  let r = 0.06 * (broad - 0.5) + 0.034 * rough;
  const slant = y * 1.1 + 0.16 * broad;
  r += 0.02 * smoothstep(0.488, 0.512, at(3, slant * 0.8 + 60, slant * -0.63 + 60));
  r += shelf(y0, 0.68 * x + z, rough) * smoothstep(0.97, 0.9, up);
  r += 0.014 * (at(23, 0) - 0.5) + 0.006 * (at(57, 11) - 0.5);
  const opened = smoothstep(0.35, 0.62, at(1.7, 9));
  r -= 0.045 * smoothstep(0, 0.12, opened) * (1 - smoothstep(0.0015, 0.0015 + 0.0095 * opened, lineOff(sx * 4.6 + 17, sz * 4.6 + 17) / 4.6));
  r -= 0.012 * (1 - smoothstep(0.0006, 0.0035, lineOff(sx * 13 + 47, sz * 13 + 47) / 13)) * smoothstep(0.4, 0.65, at(5.5, 3));
  const small = at(8.3, y * -1.9 + 21, y * 1.6 + 21);
  r += 0.007 * smoothstep(0.4, 0.6, at(2.3, y * 1.3 + 90)) * smoothstep(0.496, 0.544, small);
  const cap = smoothstep(0.8, 0.86, up + 0.06 * (broad - 0.5));
  const whole = 1 - 0.85 * smoothstep(0.9, 0.95, up);
  r += (0.004 + 0.022 * cap * whole + 0.018 * low) * (smoothstep(0.4, 0.56, noise(y * 27, 3.5) + 0.35 * (small - 0.5)) - 0.5);
  r += (0.002 + 0.007 * cap * whole + 0.008 * low) * (smoothstep(0.38, 0.6, noise(y * 71, 13.5) + 0.3 * (small - 0.5)) - 0.5);
  r += 0.03 * low + 0.008 * cap * (1 - whole);
  const parting = Math.min(Math.abs(up - 0.47 - 0.05 * (noise(x * 0.6 + 3, z * 0.6 + 3) - 0.5)), Math.abs(up - 0.7));
  r -= 0.02 * (1 - smoothstep(0.006, 0.022, parting)) * smoothstep(0.35, 0.6, at(1.2, 77));
  return Math.max(r, -0.095);
}
function redRock(drawn: NonNullable<ReturnType<typeof canyonDrawn>>): Rock {
  const map = sampled(CANYON_HALF, CANYON_SIDE, (_x, _z, i, j) => drawn(i, j));
  const lines = sampled(CANYON_HALF, CANYON_SIDE, (x, z) => [groundOf(x, z).line]);
  return {
    line: (x, z) => lines(x, z)[0],
    // (As top_height() and what canyon_gaps() lays on it.)
    top: (x, z) => map(x, z)[1] + 0.1 * (noise(x * 2.1 + 3, z * 2.1 + 3) - 0.5) + 0.07 * (noise(x * 3.7 + 50, z * 3.7 + 50) - 0.5)
      + 0.03 * (noise(x * 7.3, z * 7.3) - 0.5) + 0.006 * (noise(x * 29, z * 29) - 0.5),
    foot: (x, z) => map(x, z)[2],
    solid(x, y, z) {
      const [inside, top, foot] = map(x, z);
      const up = part((y - foot) / Math.max(top - foot, 0.05));
      return -inside - LEAN * (1 - up) < relief(x, y, z, top, foot);
    },
  };
}

// Where, within COARSE short of `t`, what `holds` at `t` begins to.
function halved(t: number, holds: (t: number) => boolean): number {
  let short = COARSE;
  while (short > FINE) {
    short /= 2;
    if (holds(t - short)) t -= short;
  }
  return t;
}

// The same numbers each time for the same place.
function rolls(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** The spots along the edge by (`x`, `z`), for birds `long` from bill to tail; none where the cliff is too low. World units. */
export class Sills {
  private readonly rock: Rock;

  /** `drawn`: the canyons' map (canyonDrawn), or null for the coast's cliffs. */
  constructor(drawn: ReturnType<typeof canyonDrawn>, private readonly eyeHeight: number, noiseTable: Float32Array) {
    table = noiseTable as typeof table;
    side = Math.sqrt(table.length);
    this.rock = drawn ? redRock(drawn) : chalk();
  }

  // The way inland at (x, z), eye heights.
  private inland(x: number, z: number): [number, number] {
    const d = 0.15;
    const { rock } = this;
    const [a, b] = [rock.line(x + d, z) - rock.line(x - d, z), rock.line(x, z + d) - rock.line(x, z - d)];
    const w = Math.max(Math.hypot(a, b), 1e-6);
    return [a / w, b / w];
  }

  // Onto the map's line, straight in or out.
  private onto(x: number, z: number): { at: [number, number]; way: [number, number]; off: number } {
    let way = this.inland(x, z);
    for (let k = 0; k < 4; k++) {
      const off = this.rock.line(x, z);
      [x, z] = [x - way[0] * off, z - way[1] * off];
      way = this.inland(x, z);
    }
    return { at: [x, z], way, off: Math.abs(this.rock.line(x, z)) };
  }

  by(worldX: number, worldZ: number, long: number): Perch[] {
    const { eyeHeight: e } = this;
    const roll = rolls(Math.round(worldX * 977) * 7919 + Math.round(worldZ * 977));
    const body = long / e;
    const start = this.onto(worldX / e, worldZ / e);
    if (start.off > 0.03) return [];
    const [edge, ledges]: [Perch[], Perch[]] = [[], []];
    const taken: [number, number, number][] = [];
    const put = (to: Perch[], x: number, y: number, z: number, way: [number, number], ledge: boolean) => {
      if (taken.some(([a, b, c]) => Math.hypot(a - x, (b - y) * 1.5, c - z) < body * 0.95)) return;
      taken.push([x, y, z]);
      to.push([x * e, SEA + y * e, z * e, Math.atan2(-way[1], -way[0]) + (ledge ? 10 : 0)]);
    };
    for (const side of [1, -1]) {
      let { at: [x, z], way } = start;
      for (let gone = side > 0 ? 0 : body; gone < LEDGE_ALONG / e;) {
        // They crowd here and leave gaps there.
        const next = body * (roll() < 0.2 ? 2 + 3 * roll() : 1.05 + 0.7 * roll());
        gone += next;
        const on = this.onto(x - way[1] * next * side, z + way[0] * next * side);
        // (Round a sharp corner or onto another rock: the row ends.)
        if (on.off > 0.03 || Math.hypot(on.at[0] - x, on.at[1] - z) > 2.5 * next) break;
        ({ at: [x, z], way } = on);
        if (gone < ALONG / e) this.edge(x, z, way, body, roll, (a, b, c) => put(edge, a, b, c, way, false));
        this.ledges(x, z, way, body, (a, b, c) => put(ledges, a, b, c, way, true));
      }
    }
    // In no order, for a party too small for all of them takes the first.
    const mixed = (list: Perch[]) => list.map((v) => ({ v, k: roll() })).sort((a, b) => a.k - b.k).map(({ v }) => v);
    const low = this.rows(mixed(ledges), long, roll).slice(0, LEDGES);
    const high = mixed(edge).slice(0, PERCHES - low.length);
    // Both fill together, the ledges row by row.
    const all: Perch[] = [];
    for (let [a, b] = [0, 0]; a < low.length || b < high.length;) {
      all.push(b >= high.length || (a < low.length && a * high.length <= b * low.length) ? low[a++] : high[b++]);
    }
    return all;
  }

  // The ledges in the order birds fill them: not one here and one there, but
  // side by side, a row on this ledge and then a row on another.
  private rows(ledges: Perch[], long: number, roll: () => number): Perch[] {
    const left = [...ledges];
    const all: Perch[] = [];
    while (left.length) {
      const first = left.shift()!;
      all.push(first);
      const beside = left
        .filter((p) => Math.abs(p[1] - first[1]) < ROW_REACH[1] * long && Math.hypot(p[0] - first[0], p[2] - first[2]) < ROW_REACH[0] * long)
        .sort((a, b) => Math.hypot(a[0] - first[0], a[2] - first[2]) - Math.hypot(b[0] - first[0], b[2] - first[2]))
        .slice(0, Math.floor(roll() * ROW));
      for (const p of beside) {
        all.push(p);
        left.splice(left.indexOf(p), 1);
      }
    }
    return all;
  }

  // Whether the rock bears a top at (x, z), and not just a gap beside one.
  private bears(x: number, z: number): boolean {
    return this.rock.solid(x, this.rock.top(x, z) - 0.01, z);
  }

  // How far in from (x, z) on the map's line it begins to, be it on a broken pillar; null, nowhere near.
  private brink(x: number, z: number, way: [number, number]): number | null {
    const bears = (t: number) => this.bears(x + way[0] * t, z + way[1] * t);
    let t = -BEYOND;
    while (t < DEEP && !bears(t)) t += COARSE;
    return t < DEEP ? halved(t, bears) : null;
  }

  /** The cliff's brink nearest (x, z), and the way straight in from it. World units. */
  brinkBy(worldX: number, worldZ: number): { at: [number, number]; way: [number, number] } | null {
    const { eyeHeight: e } = this;
    const { at: [x, z], way, off } = this.onto(worldX / e, worldZ / e);
    const t = off > 0.03 ? null : this.brink(x, z, way);
    return t === null ? null : { at: [(x + way[0] * t) * e, (z + way[1] * t) * e], way };
  }

  /** How high the rock's top lies at (x, z), and whether there is any there, 0 or 1. World units. */
  topAt(worldX: number, worldZ: number): { y: number; on: number } {
    const [x, z] = [worldX / this.eyeHeight, worldZ / this.eyeHeight];
    return { y: SEA + this.rock.top(x, z) * this.eyeHeight, on: this.bears(x, z) ? 1 : 0 };
  }

  // At the brink by (x, z) on the map's line: its feet just in from there; a few a step behind.
  private edge(x: number, z: number, way: [number, number], body: number, roll: () => number, put: (x: number, y: number, z: number) => void): void {
    let t = this.brink(x, z, way);
    if (t === null || this.height(x, z, way)[2] < TALL) return;
    t += body * (roll() < 0.18 ? 0.8 + 0.8 * roll() : 0.16 + 0.12 * roll());
    const [a, b] = [x + way[0] * t, z + way[1] * t];
    if (this.bears(a, b)) put(a, this.rock.top(a, b), b);
  }

  // Where the cliff by (x, z) ends above and below, and how tall that makes it.
  private height(x: number, z: number, way: [number, number]): [number, number, number] {
    const top = this.rock.top(x + way[0] * DEEP, z + way[1] * DEEP);
    const foot = this.rock.foot(x - way[0] * 0.1, z - way[1] * 0.1);
    return [top, foot, top - foot];
  }

  // Every place up the face by (x, z) where it steps back by enough to stand on.
  private ledges(x: number, z: number, way: [number, number], body: number, put: (x: number, y: number, z: number) => void): void {
    const { rock } = this;
    const [top, foot, tall] = this.height(x, z, way);
    if (tall < TALL) return;
    const holds = (t: number, y: number) => rock.solid(x + way[0] * t, y, z + way[1] * t);
    // How far in the face is at a height, looked for from `from` on.
    const face = (y: number, from: number) => {
      let t = from;
      while (t < DEEP && !holds(t, y)) t += COARSE;
      while (t > -BEYOND && holds(t - COARSE, y)) t -= COARSE;
      return halved(t, (v) => holds(v, y));
    };
    let below = -BEYOND;
    const depths: [number, number][] = [];
    for (let y = foot + 0.12; y < Math.min(top, rock.top(x, z)) - 0.09; y += RISE) depths.push([y, (below = face(y, below))]);
    const deep = Math.max(body * 0.5, STEP_BACK);
    for (let k = 0; k + 3 < depths.length; k++) {
      const [y0, outer] = depths[k];
      const back = Math.min(depths[k + 2][1], depths[k + 3][1]) - outer;
      if (back < deep) continue;
      // Its feet on the rock, wherever just there that is; near the outer end, its tail over it if need be.
      const t = outer + Math.min(0.5 * back, body * 0.45);
      let y = y0 + 2 * RISE;
      while (y > y0 - 2 * RISE && !holds(t, y)) y -= 0.002;
      // (With room over it for the bird.)
      if (y > y0 - 2 * RISE && !holds(t, y + body * 0.6)) {
        put(x + way[0] * t, y, z + way[1] * t);
        k += 3;
      }
    }
  }
}
