// Slope lift (Falcon 3D, over the hills and the mountains): where the wind
// blows against rising ground or the edge of a wood, the air is turned up,
// and a raptor can hang there or run along the slope without a wingbeat, as
// kestrels and buzzards do. The harder the wind, the stronger the lift, so
// it is there when the thermals are not: under cloud, at dusk, in a gale.
// It is strongest low over the slope and dies away with height; behind the
// rise, on the lee side, the air sinks. No wind, no lift.
//
// The ground is the one you see: its shape comes from the drawing (bake_lie
// in birds.wgsl), read back once. The raptor and its cameras keep above it too.

export const LIE_SIDE = 416; // points a side, for each landscape
export const LIE_LANDS = 3; // the mountains, their woods adding to the height, then the hills; then the mountains' bare ground
// And what stands on the hills high enough to hide behind (see bake_cover).
export const COVER_SIDE = 512;
const COVER_HALF = 10;
const LIE_HALF = 26; // eye heights either way of the middle: past where the raptor may fly (ROAM in falcon3d.ts)
const FELT = 3; // points round about that the wind feels the ground over

const LIFT: [number, number] = [19, 24]; // lift for each unit of the wind's speed up a slope of 1, over the mountains and the hills: the hills are lower, but as good to soar over
const MOST = 0.6; // world units a second, at most, in a gale
const LEE = 0.5; // of the lift, the air sinking behind a rise
const REACH = 1.3; // world units above the ground where it has died away to a third

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export class Updraught {
  private felt: Float32Array[]; // the ground as the wind feels it, blurred: the air rises before it meets a slope

  cover: Float32Array | null = null; // the hedges' and trees' heights, once read back

  constructor(private lie: Float32Array) {
    this.felt = [];
    for (let land = 0; land < 2; land++) {
      const at = land * LIE_SIDE * LIE_SIDE;
      this.felt.push(blur(lie.subarray(at, at + LIE_SIDE * LIE_SIDE)));
    }
  }

  // How fast the air rises at (x, y, z), world units a second, in a wind
  // blowing `wind` (world units a second along x and z); below 0 where it
  // sinks. `sea`, the ground's level; an eye height is `eyeHeight` world
  // units. Nothing near `ceiling`.
  liftAt(x: number, y: number, z: number, farm: boolean, wind: [number, number], eyeHeight: number, sea: number, ceiling: number): number {
    if (wind[0] === 0 && wind[1] === 0) return 0;
    const land = farm ? 1 : 0;
    const e = 0.1;
    const [px, pz] = [x / eyeHeight, z / eyeHeight];
    const gx = (this.height(land, px + e, pz) - this.height(land, px - e, pz)) / (2 * e);
    const gz = (this.height(land, px, pz + e) - this.height(land, px, pz - e)) / (2 * e);
    let up = (wind[0] * gx + wind[1] * gz) * LIFT[land];
    if (up < 0) up *= LEE;
    const fade = Math.exp(-Math.max(y - sea, 0) / REACH);
    // Easing toward the most, not stopping dead at it.
    return MOST * Math.tanh((up * fade) / MOST) * (1 - smooth((y - (ceiling - 0.5)) / 0.5));
  }

  // How high the ground lies at (x, z), above the sea's level, all in world units.
  groundAt(x: number, z: number, farm: boolean, eyeHeight: number): number {
    const land = farm ? 1 : 2;
    const at = land * LIE_SIDE * LIE_SIDE;
    return rounded(this.lie, at, x / eyeHeight, z / eyeHeight) * eyeHeight;
  }

  // How high the hedges and trees stand over the ground at (x, z), world units.
  coverAt(x: number, z: number, eyeHeight: number): number {
    return Math.max(this.standing(x, z, eyeHeight), 0) * eyeHeight;
  }

  // Whether (x, z) lies in an orchard or a vineyard.
  plantedAt(x: number, z: number, eyeHeight: number): boolean {
    return this.standing(x, z, eyeHeight) < 0;
  }

  private standing(x: number, z: number, eyeHeight: number): number {
    if (!this.cover) return 0;
    const at = (v: number) => Math.round(((v / eyeHeight / COVER_HALF + 1) / 2) * (COVER_SIDE - 1));
    const [i, j] = [at(x), at(z)];
    return i < 0 || j < 0 || i >= COVER_SIDE || j >= COVER_SIDE ? 0 : this.cover[j * COVER_SIDE + i];
  }

  // How high the mountains' woods stand over the ground at (x, z), world units.
  woodsAt(x: number, z: number, eyeHeight: number): number {
    const at = (land: number) => between(this.lie, land * LIE_SIDE * LIE_SIDE, x / eyeHeight, z / eyeHeight);
    return (at(0) - at(2)) * eyeHeight;
  }

  private height(land: number, x: number, z: number): number {
    return between(this.felt[land], 0, x, z);
  }
}

// The same, but curving through the points as the ground does (Catmull-Rom), not
// straight from one to the next: birds stand on it, and it is known only
// every seven bird's lengths or so.
function rounded(h: Float32Array, at: number, x: number, z: number): number {
  const [u, v] = [x, z].map((w) => Math.min(Math.max(((w / LIE_HALF + 1) / 2) * (LIE_SIDE - 1), 1), LIE_SIDE - 2.001));
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const curve = (a: number, b: number, c: number, d: number, t: number) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const row = (n: number) => {
    const k = at + (j + n) * LIE_SIDE + i;
    return curve(h[k - 1], h[k], h[k + 1], h[k + 2], u - i);
  };
  return curve(row(-1), row(0), row(1), row(2), v - j);
}

// The height in `h`, from its place `at` on, at (x, z) in eye heights.
function between(h: Float32Array, at: number, x: number, z: number): number {
  const u = Math.min(Math.max(((x / LIE_HALF + 1) / 2) * (LIE_SIDE - 1), 0), LIE_SIDE - 1.001);
  const v = Math.min(Math.max(((z / LIE_HALF + 1) / 2) * (LIE_SIDE - 1), 0), LIE_SIDE - 1.001);
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [s, t] = [u - i, v - j];
  const k = at + j * LIE_SIDE + i;
  return (h[k] * (1 - s) + h[k + 1] * s) * (1 - t) + (h[k + LIE_SIDE] * (1 - s) + h[k + LIE_SIDE + 1] * s) * t;
}

function blur(h: Float32Array): Float32Array {
  const pass = (from: Float32Array, step: number, along: (k: number) => number) =>
    from.map((_, k) => {
      let sum = 0;
      for (let d = -FELT; d <= FELT; d++) {
        const i = Math.min(Math.max(along(k) + d, 0), LIE_SIDE - 1);
        sum += from[k + (i - along(k)) * step];
      }
      return sum / (2 * FELT + 1);
    });
  return pass(pass(h, 1, (k) => k % LIE_SIDE), LIE_SIDE, (k) => Math.floor(k / LIE_SIDE));
}
