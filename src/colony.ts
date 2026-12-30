// The birds that live on the rocks in the open sea (skerry.ts), all over them
// above the wrack. They are of the kind the flock is, drawn as it is, but not of
// it: they stay. Most sit on a nest, its mate often standing by; some sit on
// the bare rock and some stand. They face the same way, into the wind, near
// enough. A bird of prey near puts them up: they fly off, circle over their
// island, and come down where they were once it has been gone a while.

import { skerryHeight } from './skerry';

const SEA = -1.5;
const APART = 0.09; // between places, world units of 10 m
const DRY = 0.06; // no nest lower than this over the water
const STEEP = 0.9;
const WIND = 2.6; // the way they face (radians, from x to z)
/**
 * A nest, a scrape lined with dry grass: how far it reaches, how high its rim
 * stands, and the length of the drawn bird it is that big for. A herring gull's
 * is some 38 cm across (All About Birds); for a smaller bird it is drawn
 * smaller (skerry.wgsl).
 */
export const NEST = { wide: 0.019, high: 0.006, bird: 0.057 };

// The same colony each time.
let seed = 20;
const roll = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

const places: [number, number][] = [];
for (let x = -3; x <= 4; x += APART) {
  for (let z = -2.4; z <= 2.2; z += APART) {
    const [a, b] = [x + (roll() - 0.5) * APART * 0.8, z + (roll() - 0.5) * APART * 0.8];
    const h = skerryHeight(a, b);
    const e = 0.02;
    const steep = Math.hypot(skerryHeight(a + e, b) - skerryHeight(a - e, b), skerryHeight(a, b + e) - skerryHeight(a, b - e)) / (2 * e);
    if (h > DRY && steep < STEEP) places.push([a, b]);
  }
}

// As Bird in common.wgsl: where it is, its pose (on the ground; from 310 sitting), which way it faces.
const birds: number[] = [];
const bird = (x: number, y: number, z: number, phase: number) => {
  const way = WIND + (roll() - 0.5) * (roll() < 0.12 ? 6 : 1.1);
  birds.push(x, y, z, phase, Math.cos(way) * 0.01, 0, Math.sin(way) * 0.01, 0);
};
const nests: [number, number][] = [];
for (const [x, z] of places) {
  const y = SEA + skerryHeight(x, z);
  const does = roll();
  if (does < 0.55) {
    nests.push([x, z]);
    bird(x, y + NEST.high * 0.4, z, 311);
    if (roll() < 0.4) {
      const a = roll() * Math.PI * 2;
      const [px, pz] = [x + Math.cos(a) * 0.04, z + Math.sin(a) * 0.04];
      const h = skerryHeight(px, pz);
      if (h > 0.03) bird(px, SEA + h, pz, 300);
    }
  } else {
    bird(x, y, z, does < 0.75 ? 311 : 300);
  }
}

export const COLONY = { nests, birds: new Float32Array(birds), count: birds.length / 8 };

const REACH = 0.8; // how near a bird of prey puts one up, world units
const FLY = 0.7; // how fast they fly, world units a second (a starling's 7 m/s)

interface Flier {
  i: number; // which bird
  wait: number; // seconds before it goes
  calm: number; // seconds of peace left before it comes back
  peace: number; // and how many it wants
  turn: number; // where it circles: angle, radius, height, which way round
  round: number;
  high: number;
  way: number;
  vel: [number, number, number];
}

/** The colony as it is now: every bird at home, but those put up. */
export class Colony {
  readonly birds = COLONY.birds.slice();
  private readonly up = new Map<number, Flier>();

  /** `threats` are where birds of prey are; `beat` is wingbeats a second. Whether any bird moved. */
  update(dt: number, threats: readonly (readonly number[])[], beat: number): boolean {
    if (!(dt > 0)) return false;
    const home = COLONY.birds;
    const b = this.birds;
    // How near the nearest is to a point, and which way it lies from it. One
    // passing over is feared from higher up than from as far to one side.
    const near = (x: number, y: number, z: number) => {
      let d = Infinity;
      let off = [0, 0, 0];
      for (const t of threats) {
        const o = [x - t[0], y - t[1], z - t[2]];
        const far = Math.hypot(o[0], o[1] * 0.7, o[2]);
        if (far < d) [d, off] = [far, o];
      }
      return { d, off };
    };
    if (threats.length) {
      for (let i = 0; i < COLONY.count; i++) {
        if (this.up.has(i)) continue;
        const o = i * 8;
        const { d } = near(home[o], home[o + 1], home[o + 2]);
        if (d >= REACH) continue;
        const peace = 4 + Math.random() * 7;
        this.up.set(i, {
          i,
          wait: Math.random() * 0.25 + d * 0.3, // the nearest first
          calm: peace,
          peace,
          turn: Math.random() * Math.PI * 2,
          round: 0.25 + Math.random() * 0.55,
          high: 0.3 + Math.random() * 0.5,
          way: Math.random() < 0.8 ? 1 : -1,
          vel: [0, 0, 0],
        });
      }
    }
    let moved = false;
    for (const bird of this.up.values()) {
      const o = bird.i * 8;
      const v = bird.vel;
      if (bird.wait > 0) {
        bird.wait -= dt;
        if (bird.wait > 0) continue;
        const { off } = near(b[o], b[o + 1], b[o + 2]);
        const away = Math.atan2(off[2], off[0]) + (Math.random() - 0.5) * 1.6;
        v[0] = Math.cos(away) * 0.4;
        v[1] = 0.35 + Math.random() * 0.25;
        v[2] = Math.sin(away) * 0.4;
        b[o + 3] = Math.random() * Math.PI * 2; // its wing phase, no longer on the ground
      }
      moved = true;
      const threatened = near(home[o], home[o + 1], home[o + 2]).d < REACH * 1.3;
      bird.calm = threatened ? bird.peace : bird.calm - dt;
      const returning = bird.calm <= 0;
      bird.turn += (dt * bird.way * FLY) / bird.round;
      const to = returning
        ? [home[o] - b[o], home[o + 1] - b[o + 1], home[o + 2] - b[o + 2]]
        : [home[o] + Math.cos(bird.turn) * bird.round - b[o], home[o + 1] + bird.high - b[o + 1], home[o + 2] + Math.sin(bird.turn) * bird.round - b[o + 2]];
      const far = Math.hypot(to[0], to[1], to[2]);
      if (returning && far < 0.02) {
        b.set(home.subarray(o, o + 8), o);
        this.up.delete(bird.i);
        continue;
      }
      // Coming in, it slows the nearer it is.
      const speed = returning ? Math.min(FLY, far * 1.6 + 0.06) : FLY * Math.min(1, far * 3 + 0.5);
      const want = to.map((c) => (c / (far || 1)) * speed);
      const { d, off } = near(b[o], b[o + 1], b[o + 2]);
      if (d < REACH) {
        const push = ((1 - d / REACH) * 2.5 * FLY) / (Math.hypot(off[0], off[1], off[2]) || 1);
        for (let k = 0; k < 3; k++) want[k] += off[k] * push;
      }
      const turning = Math.min(1, dt * (returning && far < 0.3 ? 7 : 2.5));
      for (let k = 0; k < 3; k++) {
        v[k] += (want[k] - v[k]) * turning;
        b[o + k] += v[k] * dt;
        b[o + 4 + k] = v[k];
      }
      // Over the rock and the water, until it is coming down to its place.
      if (!returning || far > 0.2) b[o + 1] = Math.max(b[o + 1], SEA + Math.max(skerryHeight(b[o], b[o + 2]), 0) + 0.04);
      b[o + 3] = (b[o + 3] + Math.PI * 2 * beat * dt) % (Math.PI * 2);
    }
    return moved;
  }
}
