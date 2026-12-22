// The ridge (Falcon 3D, over the mountains): one long ridge across the
// flying area, its shape as in ridge_height in common.wgsl, which draws it
// and keeps the flock off it. Here it keeps the falcon off it, and gives
// it ridge lift: where the wind blows against a face, the air is pushed up
// it and rises along the crest, and a raptor can hang there or run the
// ridge without a wingbeat, as kestrels, buzzards and eagles do. The
// harder the wind, the stronger the lift, so it is there when the thermals
// are not: under cloud, at dusk, in a gale. The band of lift lies over the
// windward face and a little out in front of it, reaching above the crest
// by about the ridge's own height; behind the crest, on the lee side, the
// air pours down. No wind, no lift.

const RIDGE_Z = -1.3;
const RIDGE_HALF = 1.3;
export const RIDGE_TOP = 1.65;

const line = (x: number) => RIDGE_Z + 0.45 * Math.sin(0.33 * x + 1.0) + 0.15 * Math.sin(0.9 * x + 2.0);
const crest = (x: number) => 1.1 + 0.28 * Math.sin(0.55 * x + 0.4) + 0.12 * Math.sin(1.45 * x + 1.3);

// Its height at x, z (world units) above the sea's level.
export function ridgeHeight(x: number, z: number): number {
  const u = (z - line(x)) / RIDGE_HALF;
  if (Math.abs(u) >= 1) return 0;
  const k = 1 - u * u;
  return Math.max(crest(x) * k * k + 0.05 * Math.sin(6.1 * x + 2.3 * z) * Math.sin(4.7 * z - 1.9 * x) * k, 0);
}

const LIFT = 10; // world units a second of lift for each unit of the wind's speed up a slope of 1
const MOST = 0.9; // at most this much, in a gale
const LEE = 0.5; // of that, the air sinking behind the crest
const SPREAD = 1.8; // how far out in front of the face the air begins to rise, of its width
const REACH = 0.9; // of the crest's height above the ground: how far above it the lift dies away to a third

// The ground as the wind feels it: the ridge, broadened, since the air
// starts to rise before it meets the face, and keeps rising over the crest.
const felt = (x: number, z: number) => {
  const u = (z - line(x)) / (RIDGE_HALF * SPREAD);
  if (Math.abs(u) >= 1) return 0;
  const k = 1 - u * u;
  return crest(x) * k * k;
};

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

// How fast the air rises at (x, y, z), world units a second, in a wind
// blowing `wind` (world units a second along x and z), the sea's level at
// `sea`; below 0 where it sinks in the lee. Nothing near `ceiling`.
export function ridgeLift(x: number, y: number, z: number, wind: [number, number], sea: number, ceiling: number): number {
  if (wind[0] === 0 && wind[1] === 0) return 0;
  const e = 0.02;
  const h = felt(x, z);
  const gx = (felt(x + e, z) - h) / e;
  const gz = (felt(x, z + e) - h) / e;
  // The wind up the slope here: up a face it lifts, down the lee it sinks.
  let up = (wind[0] * gx + wind[1] * gz) * LIFT;
  if (up < 0) up *= LEE;
  const above = Math.max(y - sea - ridgeHeight(x, z), 0);
  const fade = Math.exp(-above / (REACH * crest(x)));
  return Math.max(-MOST, Math.min(MOST, up * fade)) * (1 - smooth((y - (ceiling - 0.5)) / 0.5));
}
