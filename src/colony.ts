// The birds that live on the rocks in the open sea (skerry.ts), all over them
// above the wrack. They are of the kind the flock is, drawn as it is, but not of
// it: they stay. Most sit on a nest, its mate often standing by; some sit on
// the bare rock and some stand. They face the same way, into the wind, near
// enough.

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
