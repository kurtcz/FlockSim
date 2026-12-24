// Lays the country roads and farm tracks of the Hills and writes them to
// src/roads.ts:  node scripts/roads.mjs
// Run it again after any change to the lie of that land (swells, basin, the
// lakes) or its fields (field_among) in src/shaders/birds.wgsl, which is
// worked out again here and has to agree with it.
//
// Each road goes from one side of the land to the other and winds to either
// side of a middle line. Of all the ways it could take, it gets the one that costs least:
// climbing is dear, so it follows the contour lines and goes round a hill; so
// is cutting through a field, so it keeps to the borders; and it stays dry.
import { writeFileSync } from 'node:fs';

const POINTS = 128, STEP = 0.75; // as in birds.wgsl (ROAD_STEP)
// Where each runs: its middle, and across what (0: x goes by y, 1: y by x).
const ROADS = [
  { name: 'country road', turned: 0, middle: 5.6 },
  { name: 'country road', turned: 1, middle: -8 },
  { name: 'track', turned: 0, middle: -17, from: -8 }, // (it ends at the second road)
  { name: 'track', turned: 1, middle: 19 },
];
const AWAY = 7.5; // how far it may wander

const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
function laid(x, y) {
  const n = (Math.imul((x + 256 * y) >>> 0, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((n >>> ((n >>> 28) + 4)) ^ n) >>> 0, 277803737) >>> 0;
  return (((w >>> 22) ^ w) >>> 8) / 16777216;
}
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return mix(mix(laid(i, j), laid(i + 1, j), u), mix(laid(i, j + 1), laid(i + 1, j + 1), u), v);
}
function swells(x, y) {
  const broad = noise(x * 0.24 + 96.9, y * 0.24 + 164.1);
  const small = noise((0.8 * x - 0.6 * y) * 0.55 + 100.2, (0.6 * x + 0.8 * y) * 0.55 + 148.4);
  const t = Math.min(Math.max((0.8 * broad + 0.2 * small - 0.12) / 0.76, 0), 1);
  return t * t * (3 - 2 * t);
}
const LAKES = [[-5.5, 8.5, 9, 6, 0.8, 0.6], [18, 5, 14, 8.5, 0.28, -0.96], [-10, -22, 17, 10.5, 0.96, 0.28]];
function basin(x, y) {
  const px = x + 0.9 * Math.sin(y * 0.4 + 1.3) + 0.1 * Math.sin(y * 1.2 + 3.7) + 0.2 * Math.sin(y * 1.7 + 0.8);
  const py = y + 0.9 * Math.sin(x * 0.4 + 4.1) + 0.1 * Math.sin(x * 1.2 + 0.6) + 0.2 * Math.sin(x * 1.9 + 2.9);
  let deep = 0;
  LAKES.forEach(([lx, ly, long, wide, ax, ay], i) => {
    const ox = px - lx, oy = py - ly;
    const ex = (ox * ax + oy * ay) / long, ey = (-ox * ay + oy * ax) / wide;
    if (Math.abs(ex) >= 1.28 || Math.abs(ey) >= 1.6) return;
    const turn = 2.1 * i, v = ey + 0.42 * Math.sin(ex * 4.4 + turn + 0.6);
    const k = Math.max(1 - 0.62 * ex * ex - v * v * (2.1 - 1.35 * Math.sin(ex * 8 + turn + 2 * v)), 0);
    deep += k * k;
  });
  return 1 - Math.min(deep, 1);
}
const height = (x, y) => mix(-0.075, swells(x, y) * 0.78, smooth(0.5, 1, basin(x, y))) * smooth(44, 26, Math.hypot(x, y));
function ihash(x, y, salt) {
  let h = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801) ^ Math.imul(salt, 2654435769);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// How far to the nearest border of the fields, roughly.
function border(x, y) {
  const qx = x / 4 + 3.7, qy = y / 4 + 8.1, rise = swells(x, y), d = [];
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
    const cx = Math.floor(qx) + i, cy = Math.floor(qy) + j;
    d.push(Math.hypot(cx + 0.5 + (ihash(cx, cy, 201) - 0.5) * 0.7 - qx, cy + 0.5 + (ihash(cx, cy, 203) - 0.5) * 0.7 - qy, 1.5 * (0.25 + 0.5 * ihash(cx, cy, 207) - rise)));
  }
  d.sort((a, b) => a - b);
  return (d[1] - d[0]) * 2;
}

const FINE = STEP / 2, SIDE = 0.046875, TURN = SIDE / FINE; // the grid the ways are tried on
const LONG = POINTS * 2, WIDE = Math.round(AWAY / SIDE) * 2 + 1, K = 12;
const at = (road, along, across) => (road.turned ? [along, road.middle + across] : [road.middle + across, along]);

function route(road) {
  const cost = new Float32Array(LONG * WIDE), rise = new Float32Array(LONG * WIDE);
  for (let i = 0; i < LONG; i++) for (let j = 0; j < WIDE; j++) {
    const across = (j - (WIDE - 1) / 2) * SIDE, [x, y] = at(road, i * FINE - 48, across);
    rise[i * WIDE + j] = height(x, y);
    const dry = basin(x, y);
    cost[i * WIDE + j] = 1 + 4 * Math.min(border(x, y), 1.2) + 0.01 * across * across + (dry < 0.85 && !(y < road.from - 5) ? 40 * (0.85 - dry) + 4 : 0);
  }
  const states = WIDE * (2 * K + 1);
  const run = (start) => {
    let best = new Float32Array(states).fill(1e9);
    if (start === undefined) best.fill(0); else best[start] = 0;
    const from = [];
    for (let i = 0; i < LONG; i++) {
      const next = new Float32Array(states).fill(1e9), back = new Int32Array(states);
      const n = (i + 1) % LONG;
      for (let j = 0; j < WIDE; j++) for (let k = -K; k <= K; k++) {
        const s = j * (2 * K + 1) + k + K, so = best[s];
        if (so >= 1e9) continue;
        for (let d = -2; d <= 2; d++) {
          const l = k + d, m = j + l;
          if (l < -K || l > K || m < 0 || m >= WIDE) continue;
          const long = FINE * Math.hypot(1, l * TURN);
          const grade = (rise[n * WIDE + m] - rise[i * WIDE + j]) / long;
          const all = so + long * (cost[n * WIDE + m] + (grade / 0.05) ** 2 + 0.25 * d * d);
          const t = m * (2 * K + 1) + l + K;
          if (all < next[t]) { next[t] = all; back[t] = s; }
        }
      }
      best = next; from.push(back);
    }
    let end = start ?? best.indexOf(best.reduce((a, b) => Math.min(a, b)));
    const way = [];
    for (let i = LONG - 1; i >= 0; i--) { end = from[i][end]; way[i] = end; }
    return way;
  };
  // Its two ends have to meet, as the table repeats beyond the land.
  const way = run(run()[0]).map((s) => (Math.floor(s / (2 * K + 1)) - (WIDE - 1) / 2) * SIDE);
  const get = (i) => way[(i + LONG) % LONG];
  return Array.from({ length: POINTS }, (_, i) => (get(2 * i - 1) + 2 * get(2 * i) + get(2 * i + 1)) / 4);
}

// The points are those of a cubic B-spline, as road_at() in birds.wgsl draws it.
export function spline(c, along) {
  const q = (along + 48) / STEP, i = Math.floor(q), f = q - i, g = (n) => c[(((i + n) % POINTS) + POINTS) % POINTS];
  return ((1 - f) ** 3 * g(-1) + (3 * f ** 3 - 6 * f * f + 4) * g(0) + (-3 * f ** 3 + 3 * f * f + 3 * f + 1) * g(1) + f ** 3 * g(2)) / 6;
}
function tell(road, line) {
  let straight = 0, held = 0, held_at = 0, furthest = 0, climb = 0, steepest = 0, wet = 0, off = 0, long = 0, turn = 0, was;
  const grades = [];
  for (let a = Math.max(road.from ?? -32, -32); a < 32; a += 0.1) {
    const [x, y] = at(road, a, line(a)), [u, v] = at(road, a + 0.1, line(a + 0.1));
    const l = Math.hypot(u - x, v - y), g = Math.abs(height(u, v) - height(x, y)) / l, way = Math.atan2(v - y, u - x);
    if (was !== undefined) turn += Math.abs(way - was);
    // (straight as long as it keeps within 4 degrees of one way)
    if (Math.abs(way - held_at) > 0.07) { held = 0; held_at = way; }
    held += l; straight = Math.max(straight, held); furthest = Math.max(furthest, Math.abs(line(a)));
    was = way; grades.push(g); climb += g * l; long += l; off += border(x, y) * l; if (basin(x, y) < 0.5) wet++;
  }
  grades.sort((a, b) => a - b);
  return `${road.name} ${road.middle}: mean slope ${(climb / long * 100).toFixed(1)}%, steepest tenth over ${(grades[Math.floor(grades.length * 0.9)] * 100).toFixed(1)}%, steepest ${(grades.at(-1) * 100).toFixed(1)}%, ${(off / long).toFixed(2)} from a border, turns ${(turn * 57.3 / long).toFixed(1)} deg an eye height, longest straight ${straight.toFixed(1)}, wanders ${furthest.toFixed(1)}, wet ${wet}`;
}
const BEFORE = [[0.9, 1], [1.2, 2], [1, 0.4], [1.1, 3.1]];
const laidOut = ROADS.map((road, n) => {
  const points = route(road), [bend, start] = BEFORE[n];
  if (process.argv[2] === '--old') console.log('  old', tell(road, (a) => bend * (Math.sin(a * 0.31 + start) + 0.3 * Math.sin(a * 0.83 + 2 * start))));
  console.log(tell(road, (a) => spline(points, a)));
  return points;
});
writeFileSync(new URL('../src/roads.ts', import.meta.url), `// Made by scripts/roads.mjs, which says how. The roads of the Hills: how far
// each winds to the side of its middle line (ROAD_MIDDLES in birds.wgsl), in
// eye heights, at points evenly spaced along it.
export const ROADS = [
${laidOut.map((points) => `  [${points.map((p) => +p.toFixed(3)).join(', ')}],`).join('\n')}
];
`);
