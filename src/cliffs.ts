// The coast's cliffs, for Falcon 3D: rock to fly beside and over but not
// through, and the wind that rises along them. A wind off the sea has nowhere
// to go at a cliff but up, so the air climbs in a band along the edge, a little
// out over the water and higher than the cliff itself; gulls, fulmars and
// peregrines hang there for hours. The more squarely it blows on the cliff, the
// harder it rises, and hardly at all at a valley's low mouth. A wind off the
// land spills over the edge instead, and the air there sinks. No wind, no lift.
//
// Places are in world units; the map's own are eye heights (coast-map.ts).

import { YAW, coastHeight, shoreAt } from './coast-map';

const OUT = 0.2; // eye heights the rock is taken to reach past the edge: the ribs stand out so far (coast.wgsl), and a wing needs room
const LIFT = 20; // for each unit of the wind's speed straight at a cliff an eye height tall
const MOST = 0.6; // world units a second, at most, in a gale (as over the hills)
const LEE = 0.5; // of the lift, the air sinking in a wind off the land
const SEAWARD = 0.5; // world units out from the edge where the lift has died away to a third
const LANDWARD = 0.3; // and in from it
const REACH = 1.3; // and above the cliff's top (as over the hills)
const BESIDE = 0.3; // eye heights either way over which the edge's way is felt

// Where the falcon may roam over the coast: round about these lines, from the
// flock's middle to the cliffs, along them, and in over the fields behind. By the landing page's first look:
// to its right and ahead, in eye heights.
const TO_CLIFFS: [number, number] = [-7.6, 3];
const RUNS: [[number, number], [number, number]][] = [
  [[0, 0], TO_CLIFFS],
  [[-9.5, -5], TO_CLIFFS],
  [TO_CLIFFS, [-7.5, 14]],
  [TO_CLIFFS, [-20, 5]],
  [[-20, -5], [-20, 16]],
];
export const SEA_BREEZE = 0.6; // radians either way of straight onto the land that the wind sets in from

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export class Cliffs {
  private runs: [number, number, number, number][];

  constructor(private eyeHeight: number) {
    // As coast-map.ts turns them, the other way.
    const [c, s] = [Math.cos(YAW) * eyeHeight, Math.sin(YAW) * eyeHeight];
    this.runs = RUNS.map(([[u0, v0], [u1, v1]]) => [c * u0 - s * v0, -s * u0 - c * v0, c * u1 - s * v1, -s * u1 - c * v1]);
  }

  // How high the ground lies at (x, z) above the sea's level, the rock reaching out by OUT.
  groundAt(x: number, z: number): number {
    return Math.max(coastHeight(x / this.eyeHeight, z / this.eyeHeight, OUT), 0) * this.eyeHeight;
  }

  // How far in from the rock's face (x, z) lies, below 0 on the sea's side, and the way straight inland.
  face(x: number, z: number): { inside: number; way: [number, number] } {
    const [px, pz] = [x / this.eyeHeight, z / this.eyeHeight];
    const inland = (dx: number, dz: number) => shoreAt(px + dx, pz + dz).inland;
    const wx = inland(BESIDE, 0) - inland(-BESIDE, 0);
    const wz = inland(0, BESIDE) - inland(0, -BESIDE);
    const w = Math.max(Math.hypot(wx, wz), 1e-6);
    return { inside: (inland(0, 0) + OUT) * this.eyeHeight, way: [wx / w, wz / w] };
  }

  // A flight from `from` to `to` that would go into the cliff's face, `low` the
  // height it may fly at over the sea: where it is held instead, against the
  // rock, and the way straight into it. Null if it meets none.
  meets(from: [number, number, number], to: [number, number, number], low: number): { at: [number, number, number]; way: [number, number] } | null {
    if (to[1] >= low + this.groundAt(to[0], to[2])) return null;
    // Already in over the land, or down on the shingle: that is ground to skim, not a wall.
    if (this.face(from[0], from[2]).inside > 1e-3) return null;
    let { inside, way } = this.face(to[0], to[2]);
    if (inside <= 0) return null;
    let [x, , z] = to;
    const first = way;
    for (let k = 0; k < 6 && inside > 0; k++) {
      x -= way[0] * (inside + 1e-4);
      z -= way[1] * (inside + 1e-4);
      ({ inside, way } = this.face(x, z));
    }
    return { at: inside > 0 ? [from[0], to[1], from[2]] : [x, to[1], z], way: inside > 0 ? first : way };
  }

  // How much of the way from `at` to `eye` is clear of the rock, 0 to 1: a camera keeps on that part of it.
  clear(at: [number, number, number], eye: [number, number, number], low: number): number {
    const STEPS = 12;
    const under = (t: number) => {
      const [x, y, z] = at.map((v, i) => v + (eye[i] - v) * t);
      return y < low + this.groundAt(x, z) && this.face(x, z).inside > 0;
    };
    for (let k = 1; k <= STEPS; k++) {
      if (!under(k / STEPS)) continue;
      let [clear, hit] = [(k - 1) / STEPS, k / STEPS];
      for (let n = 0; n < 6; n++) {
        const middle = (clear + hit) / 2;
        if (under(middle)) hit = middle;
        else clear = middle;
      }
      return clear;
    }
    return 1;
  }

  // How fast the air rises at (x, y, z), world units a second, in a wind
  // blowing `wind` along x and z; below 0 where it sinks. Nothing near `ceiling`.
  liftAt(x: number, y: number, z: number, wind: [number, number], sea: number, ceiling: number): number {
    if (wind[0] === 0 && wind[1] === 0) return 0;
    const { inland, top } = shoreAt(x / this.eyeHeight, z / this.eyeHeight);
    const deep = inland * this.eyeHeight;
    const across = Math.exp(-((deep / (deep < 0 ? SEAWARD : LANDWARD)) ** 2));
    if (across < 0.01) return 0;
    const { way } = this.face(x, z);
    let up = (wind[0] * way[0] + wind[1] * way[1]) * LIFT * top;
    if (up < 0) up *= LEE;
    const above = Math.max(y - sea - top * this.eyeHeight, 0);
    return MOST * Math.tanh((up * across * Math.exp(-above / REACH)) / MOST) * (1 - smooth((y - (ceiling - 0.5)) / 0.5));
  }

  // The way a wind off the sea blows onto the cliffs (radians, from x to z).
  onshore(): number {
    const [, , x, z] = this.runs[0];
    const [wx, wz] = this.face(x, z).way;
    return Math.atan2(wz, wx);
  }

  // The nearest of the places it roams round about to (x, z).
  haunt(x: number, z: number): [number, number] {
    let best: [number, number] = [0, 0];
    let least = Infinity;
    for (const [ax, az, bx, bz] of this.runs) {
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
      const at: [number, number] = [ax + dx * t, az + dz * t];
      const far = Math.hypot(x - at[0], z - at[1]);
      if (far < least) [least, best] = [far, at];
    }
    return best;
  }
}
