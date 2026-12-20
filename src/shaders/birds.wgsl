// Mirrors writeLook() in flock.ts.
struct Look {
  sky_top: vec4f,
  sky_horizon: vec4f,
  bird: vec4f,
  sun: vec4f, // xyz: the way to the sun (or moon); w: 1 in 3D, where it is drawn, 0 in 2D
  light: vec4f, // rgb: its colour; w: how strong it is, 0 to 1
  ray_x: vec4f, // xyz: with ray_y and ahead, the way through a point on the screen (3D); w: 1 for the moon
  ray_y: vec4f,
  ahead: vec4f,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> birds: array<Bird>;
@group(0) @binding(2) var<uniform> look: Look;
@group(0) @binding(3) var<storage, read> predators: array<Predator, MAX_PREDATORS>;

// --- Sky: one full-screen triangle. In 2D, a gradient up the screen; in 3D,
// one by height above the horizon, with the sun (or moon) in it. ---

struct SkyOut {
  @builtin(position) pos: vec4f,
  @location(0) height: f32, // 0 at the bottom of the screen, 1 at the top
  @location(1) ndc: vec2f,
}

@vertex
fn vs_sky(@builtin(vertex_index) v: u32) -> SkyOut {
  let xy = vec2f(f32((v << 1u) & 2u), f32(v & 2u)) * 2.0 - 1.0;
  var out: SkyOut;
  out.pos = vec4f(xy, 0.0, 1.0);
  out.height = xy.y * 0.5 + 0.5;
  out.ndc = xy;
  return out;
}

// A tiny per-pixel offset that hides banding in the smooth gradient.
fn dither(frag: vec2f) -> f32 {
  return (fract(sin(dot(frag, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}

// The horizon colour stays near the bottom; the top colour fills the rest.
fn sky_at(height: f32) -> vec3f {
  let below = 1.0 - clamp(height, 0.0, 1.0);
  let t = 1.0 - below * below;
  return mix(look.sky_horizon.rgb, look.sky_top.rgb, t);
}

// In 3D the gradient runs from the horizon colour SKY_LOW radians below the
// horizon to the top colour SKY_HIGH above it, which is about the screen's
// bottom and top as the camera first looks; below the horizon it darkens a little.
const SKY_LOW = -0.2;
const SKY_HIGH = 0.65;
const SUN_SIZE = 0.03; // radians across the disc, larger than life
const MOON_SIZE = 0.022;

// The 3D sky seen along `d` (a unit vector). Toward the sun it glows, most of
// all along the horizon when the sun is low, and the far side of the sky is a
// little deeper. The moon glows far less.
fn open_sky(d: vec3f, with_disc: bool) -> vec3f {
  let elevation = asin(clamp(d.y, -1.0, 1.0));
  var c = sky_at((elevation - SKY_LOW) / (SKY_HIGH - SKY_LOW));
  c *= 1.0 - 0.15 * smoothstep(0.0, 0.5, -d.y);

  let sun = look.sun.xyz;
  let strength = look.light.w;
  let moon = look.ray_x.w > 0.5;
  let k = dot(d, sun);
  let low = 1.0 - smoothstep(0.05, 0.8, sun.y);
  c *= 1.0 - 0.12 * strength * (1.0 - k) * 0.5 * select(1.0, 0.3, moon);

  let toward = max(k, 0.0);
  let flat_d = normalize(vec3f(d.x, 0.0, d.z) + vec3f(1e-5, 0.0, 0.0));
  let flat_sun = normalize(vec3f(sun.x, 0.0, sun.z) + vec3f(1e-5, 0.0, 0.0));
  let band = pow(max(dot(flat_d, flat_sun), 0.0), 3.0) * exp(-abs(d.y) * 5.0) * low;
  let glow = 0.18 * pow(toward, 6.0) * (0.5 + low) + 0.45 * band + 0.5 * pow(toward, 300.0);
  c += look.light.rgb * strength * glow * select(1.0, 0.25, moon);

  let size = select(SUN_SIZE, MOON_SIZE, moon) * 0.5;
  let disc = smoothstep(cos(size * 1.3), cos(size), k) * smoothstep(-0.004, 0.004, d.y);
  let face = select(mix(look.light.rgb, vec3f(1.0, 0.98, 0.92), 0.7) * 1.3, vec3f(0.93, 0.95, 1.0), moon);
  return mix(c, face, disc * min(strength * 3.0, 1.0) * select(0.0, 1.0, with_disc));
}

// Low hills on the horizon all round, in three ridges, each nearer one higher,
// darker and less hazy. Against the sun they are silhouettes in its glow; with
// it behind you, their faces catch a little of its light. Below the nearest
// ridge is the land.
const LAND_BY_DAY = vec3f(0.2, 0.22, 0.15);
const RIDGE_EDGE = 0.0012; // radians: their outline's softness

// A ridge's height along it, 0 to about 1, at azimuth `az`: a few waves of
// whole numbers of hills round the horizon, so it closes up.
fn ridge(az: f32, n: i32) -> f32 {
  let s = f32(n) * 1.7;
  var h = 0.0;
  h += 0.50 * sin(3.0 * az + s);
  h += 0.30 * sin(7.0 * az + 2.3 * s);
  h += 0.18 * sin(13.0 * az + 0.7 * s);
  h += 0.10 * sin(29.0 * az + 3.1 * s);
  h += 0.05 * sin(61.0 * az + 1.3 * s);
  return 0.5 + 0.5 * h;
}

// Ridge `n` over `c`: `base` and `rise` in radians above the horizon, its foot
// and how much higher its hilltops; `haze`, how much of the air shows through.
// The land darkens below its crest, the nearer ridges the more.
fn over_ridge(c: vec3f, land: vec3f, air: vec3f, elevation: f32, az: f32, n: i32, base: f32, rise: f32, haze: f32) -> vec3f {
  let top = base + rise * ridge(az, n);
  let cover = smoothstep(top + RIDGE_EDGE, top - RIDGE_EDGE, elevation);
  let depth = 1.0 - 0.25 * f32(n) * smoothstep(0.0, 0.4, top - elevation);
  return mix(c, mix(land * depth, air, haze), cover);
}

fn sky_toward(d: vec3f) -> vec3f {
  var c = open_sky(d, true);
  let elevation = asin(clamp(d.y, -1.0, 1.0));
  if (elevation > 0.1) {
    return c;
  }
  let az = atan2(d.x, d.z);
  let sun = look.sun.xyz;
  let flat_d = normalize(vec3f(d.x, 0.0, d.z) + vec3f(1e-5, 0.0, 0.0));
  let flat_sun = normalize(vec3f(sun.x, 0.0, sun.z) + vec3f(1e-5, 0.0, 0.0));
  // The land itself: the horizon's colour, darkened, and lit a little from
  // the sun where it faces you (away from the sun).
  let facing = max(-dot(flat_d, flat_sun), 0.0) * max(sun.y + 0.1, 0.0);
  // By day it is olive and earthy; toward dusk and by night it takes the sky's colour.
  let day = select(look.light.w, 0.0, look.ray_x.w > 0.5) * smoothstep(0.0, 0.5, sun.y);
  let land = mix(mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.6) * 0.32, LAND_BY_DAY, day) + look.light.rgb * look.light.w * 0.12 * facing;
  // The air between, lit as the sky just above the hills.
  let air = open_sky(normalize(vec3f(flat_d.x, 0.06, flat_d.z)), false);
  c = over_ridge(c, land, air, elevation, az, 0, 0.03, 0.05, 0.55);
  c = over_ridge(c, land, air, elevation, az, 1, 0.014, 0.06, 0.35);
  c = over_ridge(c, land, air, elevation, az, 2, 0.0, 0.045, 0.16);
  return c;
}

// The sky behind a bird: by direction in 3D, by height on the screen in 2D.
fn sky_behind(view: vec3f, height: f32) -> vec3f {
  if (look.sun.w > 0.5) {
    return sky_toward(normalize(view));
  }
  return sky_at(height);
}

@fragment
fn fs_sky(in: SkyOut) -> @location(0) vec4f {
  var c: vec3f;
  if (look.sun.w > 0.5) {
    c = sky_toward(normalize(look.ray_x.xyz * in.ndc.x + look.ray_y.xyz * in.ndc.y + look.ahead.xyz));
  } else {
    c = sky_at(in.height);
  }
  return vec4f(c + dither(in.pos.xy), 1.0);
}

// --- Birds: a bird outline pointing along its velocity, its wings beating. ---

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) shade: f32, // 1 on the body, less toward the wing tips and tail
  @location(1) fog: f32,
  @location(2) height: f32, // on screen, as for the sky
  @location(3) alarm: f32, // a bird's alarm, darkening it as a wave of panic passes
  @location(4) view: vec3f, // from the eye to it (3D)
  @location(5) lit: f32, // how much of the sun falls on the side we see (3D)
  @location(6) through: f32, // how much sun shines through its wings, against the light (3D)
}

const BIRD_VERTICES = 150u + 51u; // seen from above, then its body from the side

// The bird seen from above, as 50 triangles: x forward, y to its left, in
// units of its size; z is the shade (1 on the body, less toward the wing tips
// and tail). A small round head, a slim body, a short tail, and long crescent
// wings: the wrist forward, the hand swept back to a curved, pointed tip.
var<private> SHAPE: array<vec3f, 150> = array<vec3f, 150>(
  vec3f(0.740, 0.000, 1.00),
  vec3f(0.690, 0.050, 1.00),
  vec3f(0.690, -0.050, 1.00),
  vec3f(0.690, 0.050, 1.00),
  vec3f(0.600, 0.080, 1.00),
  vec3f(0.600, -0.080, 1.00),
  vec3f(0.690, 0.050, 1.00),
  vec3f(0.600, -0.080, 1.00),
  vec3f(0.690, -0.050, 1.00),
  vec3f(0.600, 0.080, 1.00),
  vec3f(0.480, 0.080, 1.00),
  vec3f(0.480, -0.080, 1.00),
  vec3f(0.600, 0.080, 1.00),
  vec3f(0.480, -0.080, 1.00),
  vec3f(0.600, -0.080, 1.00),
  vec3f(0.480, 0.080, 1.00),
  vec3f(0.320, 0.110, 1.00),
  vec3f(0.320, -0.110, 1.00),
  vec3f(0.480, 0.080, 1.00),
  vec3f(0.320, -0.110, 1.00),
  vec3f(0.480, -0.080, 1.00),
  vec3f(0.320, 0.110, 1.00),
  vec3f(0.050, 0.100, 1.00),
  vec3f(0.050, -0.100, 1.00),
  vec3f(0.320, 0.110, 1.00),
  vec3f(0.050, -0.100, 1.00),
  vec3f(0.320, -0.110, 1.00),
  vec3f(0.050, 0.100, 1.00),
  vec3f(-0.180, 0.065, 0.85),
  vec3f(-0.180, -0.065, 0.85),
  vec3f(0.050, 0.100, 1.00),
  vec3f(-0.180, -0.065, 0.85),
  vec3f(0.050, -0.100, 1.00),
  vec3f(-0.180, 0.065, 0.85),
  vec3f(-0.260, 0.055, 0.85),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(-0.180, 0.065, 0.85),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(-0.180, -0.065, 0.85),
  vec3f(-0.260, 0.055, 0.85),
  vec3f(-0.500, 0.100, 0.60),
  vec3f(-0.560, 0.050, 0.60),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(-0.560, -0.050, 0.60),
  vec3f(-0.500, -0.100, 0.60),
  vec3f(-0.260, 0.055, 0.85),
  vec3f(-0.560, 0.050, 0.60),
  vec3f(-0.580, 0.000, 0.60),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(-0.580, -0.000, 0.60),
  vec3f(-0.560, -0.050, 0.60),
  vec3f(-0.260, 0.055, 0.85),
  vec3f(-0.500, 0.100, 0.60),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(-0.500, -0.100, 0.60),
  vec3f(-0.260, 0.055, 0.85),
  vec3f(-0.260, 0.055, 0.85),
  vec3f(-0.580, 0.000, 0.60),
  vec3f(-0.260, -0.055, 0.85),
  vec3f(0.280, 0.100, 1.00),
  vec3f(0.307, 0.236, 0.94),
  vec3f(-0.086, 0.216, 0.95),
  vec3f(0.280, -0.100, 1.00),
  vec3f(-0.086, -0.216, 0.95),
  vec3f(0.307, -0.236, 0.94),
  vec3f(0.280, 0.100, 1.00),
  vec3f(-0.086, 0.216, 0.95),
  vec3f(-0.120, 0.100, 1.00),
  vec3f(0.280, -0.100, 1.00),
  vec3f(-0.120, -0.100, 1.00),
  vec3f(-0.086, -0.216, 0.95),
  vec3f(0.307, 0.236, 0.94),
  vec3f(0.330, 0.400, 0.86),
  vec3f(-0.040, 0.360, 0.88),
  vec3f(0.307, -0.236, 0.94),
  vec3f(-0.040, -0.360, 0.88),
  vec3f(0.330, -0.400, 0.86),
  vec3f(0.307, 0.236, 0.94),
  vec3f(-0.040, 0.360, 0.88),
  vec3f(-0.086, 0.216, 0.95),
  vec3f(0.307, -0.236, 0.94),
  vec3f(-0.086, -0.216, 0.95),
  vec3f(-0.040, -0.360, 0.88),
  vec3f(0.330, 0.400, 0.86),
  vec3f(0.332, 0.510, 0.82),
  vec3f(0.018, 0.472, 0.83),
  vec3f(0.330, -0.400, 0.86),
  vec3f(0.018, -0.472, 0.83),
  vec3f(0.332, -0.510, 0.82),
  vec3f(0.330, 0.400, 0.86),
  vec3f(0.018, 0.472, 0.83),
  vec3f(-0.040, 0.360, 0.88),
  vec3f(0.330, -0.400, 0.86),
  vec3f(-0.040, -0.360, 0.88),
  vec3f(0.018, -0.472, 0.83),
  vec3f(0.332, 0.510, 0.82),
  vec3f(0.300, 0.620, 0.77),
  vec3f(0.060, 0.580, 0.78),
  vec3f(0.332, -0.510, 0.82),
  vec3f(0.060, -0.580, 0.78),
  vec3f(0.300, -0.620, 0.77),
  vec3f(0.332, 0.510, 0.82),
  vec3f(0.060, 0.580, 0.78),
  vec3f(0.018, 0.472, 0.83),
  vec3f(0.332, -0.510, 0.82),
  vec3f(0.018, -0.472, 0.83),
  vec3f(0.060, -0.580, 0.78),
  vec3f(0.300, 0.620, 0.77),
  vec3f(0.212, 0.771, 0.70),
  vec3f(0.066, 0.684, 0.74),
  vec3f(0.300, -0.620, 0.77),
  vec3f(0.066, -0.684, 0.74),
  vec3f(0.212, -0.771, 0.70),
  vec3f(0.300, 0.620, 0.77),
  vec3f(0.066, 0.684, 0.74),
  vec3f(0.060, 0.580, 0.78),
  vec3f(0.300, -0.620, 0.77),
  vec3f(0.060, -0.580, 0.78),
  vec3f(0.066, -0.684, 0.74),
  vec3f(0.212, 0.771, 0.70),
  vec3f(0.080, 0.920, 0.63),
  vec3f(0.020, 0.800, 0.68),
  vec3f(0.212, -0.771, 0.70),
  vec3f(0.020, -0.800, 0.68),
  vec3f(0.080, -0.920, 0.63),
  vec3f(0.212, 0.771, 0.70),
  vec3f(0.020, 0.800, 0.68),
  vec3f(0.066, 0.684, 0.74),
  vec3f(0.212, -0.771, 0.70),
  vec3f(0.066, -0.684, 0.74),
  vec3f(0.020, -0.800, 0.68),
  vec3f(0.080, 0.920, 0.63),
  vec3f(-0.124, 1.039, 0.58),
  vec3f(-0.143, 0.974, 0.61),
  vec3f(0.080, -0.920, 0.63),
  vec3f(-0.143, -0.974, 0.61),
  vec3f(-0.124, -1.039, 0.58),
  vec3f(0.080, 0.920, 0.63),
  vec3f(-0.143, 0.974, 0.61),
  vec3f(0.020, 0.800, 0.68),
  vec3f(0.080, -0.920, 0.63),
  vec3f(0.020, -0.800, 0.68),
  vec3f(-0.143, -0.974, 0.61),
  vec3f(-0.124, 1.039, 0.58),
  vec3f(-0.300, 1.120, 0.54),
  vec3f(-0.143, 0.974, 0.61),
  vec3f(-0.124, -1.039, 0.58),
  vec3f(-0.143, -0.974, 0.61),
  vec3f(-0.300, -1.120, 0.54),
);

const WING_ROOT = 0.10; // wings turn about the line this far either side of the body

// The bird's body seen from the side, standing upright through the middle of
// SHAPE, so it has depth seen from the side too: (x, z, shade), x forward,
// z up, in its units.
var<private> SIDE: array<vec3f, 51> = array<vec3f, 51>(
  vec3f(0.800, 0.000, 1.00),
  vec3f(0.700, 0.035, 1.00),
  vec3f(0.700, -0.025, 1.00),
  vec3f(0.700, 0.035, 1.00),
  vec3f(0.620, 0.065, 1.00),
  vec3f(0.620, -0.050, 1.00),
  vec3f(0.700, 0.035, 1.00),
  vec3f(0.620, -0.050, 1.00),
  vec3f(0.700, -0.025, 1.00),
  vec3f(0.620, 0.065, 1.00),
  vec3f(0.520, 0.065, 1.00),
  vec3f(0.520, -0.060, 1.00),
  vec3f(0.620, 0.065, 1.00),
  vec3f(0.520, -0.060, 1.00),
  vec3f(0.620, -0.050, 1.00),
  vec3f(0.520, 0.065, 1.00),
  vec3f(0.400, 0.080, 1.00),
  vec3f(0.400, -0.100, 1.00),
  vec3f(0.520, 0.065, 1.00),
  vec3f(0.400, -0.100, 1.00),
  vec3f(0.520, -0.060, 1.00),
  vec3f(0.400, 0.080, 1.00),
  vec3f(0.200, 0.090, 1.00),
  vec3f(0.200, -0.110, 1.00),
  vec3f(0.400, 0.080, 1.00),
  vec3f(0.200, -0.110, 1.00),
  vec3f(0.400, -0.100, 1.00),
  vec3f(0.200, 0.090, 1.00),
  vec3f(0.000, 0.080, 1.00),
  vec3f(0.000, -0.090, 1.00),
  vec3f(0.200, 0.090, 1.00),
  vec3f(0.000, -0.090, 1.00),
  vec3f(0.200, -0.110, 1.00),
  vec3f(0.000, 0.080, 1.00),
  vec3f(-0.200, 0.050, 0.82),
  vec3f(-0.200, -0.050, 0.82),
  vec3f(0.000, 0.080, 1.00),
  vec3f(-0.200, -0.050, 0.82),
  vec3f(0.000, -0.090, 1.00),
  vec3f(-0.200, 0.050, 0.82),
  vec3f(-0.350, 0.030, 0.73),
  vec3f(-0.350, -0.010, 0.73),
  vec3f(-0.200, 0.050, 0.82),
  vec3f(-0.350, -0.010, 0.73),
  vec3f(-0.200, -0.050, 0.82),
  vec3f(-0.350, 0.030, 0.73),
  vec3f(-0.580, 0.020, 0.60),
  vec3f(-0.580, 0.000, 0.60),
  vec3f(-0.350, 0.030, 0.73),
  vec3f(-0.580, 0.000, 0.60),
  vec3f(-0.350, -0.010, 0.73),
);

const HAWK_VERTICES = 321u + 57u; // seen from above, then its body from the side

// A bird of prey, seen from above, in the same units as SHAPE but built
// differently: long broad wings with a ragged trailing edge ending in five
// splayed primaries ("fingers"), a short head with a hooked beak, a heavy
// body and a broad fanned tail. Drawn as a solid silhouette, dark brown (see
// fs_predator).
var<private> HAWK: array<vec2f, 321> = array<vec2f, 321>(
  vec2f(0.860, 0.000),
  vec2f(0.800, 0.040),
  vec2f(0.800, -0.040),
  vec2f(0.800, 0.040),
  vec2f(0.760, 0.100),
  vec2f(0.760, -0.100),
  vec2f(0.800, -0.040),
  vec2f(0.760, 0.100),
  vec2f(0.760, -0.100),
  vec2f(0.800, 0.040),
  vec2f(0.760, -0.100),
  vec2f(0.800, -0.040),
  vec2f(0.800, -0.040),
  vec2f(0.800, 0.040),
  vec2f(0.760, 0.100),
  vec2f(0.760, 0.100),
  vec2f(0.670, 0.150),
  vec2f(0.670, -0.150),
  vec2f(0.760, -0.100),
  vec2f(0.670, 0.150),
  vec2f(0.670, -0.150),
  vec2f(0.760, 0.100),
  vec2f(0.670, -0.150),
  vec2f(0.760, -0.100),
  vec2f(0.760, -0.100),
  vec2f(0.760, 0.100),
  vec2f(0.670, 0.150),
  vec2f(0.670, 0.150),
  vec2f(0.560, 0.170),
  vec2f(0.560, -0.170),
  vec2f(0.670, -0.150),
  vec2f(0.560, 0.170),
  vec2f(0.560, -0.170),
  vec2f(0.670, 0.150),
  vec2f(0.560, -0.170),
  vec2f(0.670, -0.150),
  vec2f(0.670, -0.150),
  vec2f(0.670, 0.150),
  vec2f(0.560, 0.170),
  vec2f(0.560, 0.170),
  vec2f(0.420, 0.260),
  vec2f(0.420, -0.260),
  vec2f(0.560, -0.170),
  vec2f(0.420, 0.260),
  vec2f(0.420, -0.260),
  vec2f(0.560, 0.170),
  vec2f(0.420, -0.260),
  vec2f(0.560, -0.170),
  vec2f(0.560, -0.170),
  vec2f(0.560, 0.170),
  vec2f(0.420, 0.260),
  vec2f(0.420, 0.260),
  vec2f(0.220, 0.310),
  vec2f(0.220, -0.310),
  vec2f(0.420, -0.260),
  vec2f(0.220, 0.310),
  vec2f(0.220, -0.310),
  vec2f(0.420, 0.260),
  vec2f(0.220, -0.310),
  vec2f(0.420, -0.260),
  vec2f(0.420, -0.260),
  vec2f(0.420, 0.260),
  vec2f(0.220, 0.310),
  vec2f(0.220, 0.310),
  vec2f(-0.040, 0.290),
  vec2f(-0.040, -0.290),
  vec2f(0.220, -0.310),
  vec2f(-0.040, 0.290),
  vec2f(-0.040, -0.290),
  vec2f(0.220, 0.310),
  vec2f(-0.040, -0.290),
  vec2f(0.220, -0.310),
  vec2f(0.220, -0.310),
  vec2f(0.220, 0.310),
  vec2f(-0.040, 0.290),
  vec2f(-0.040, 0.290),
  vec2f(-0.300, 0.190),
  vec2f(-0.300, -0.190),
  vec2f(-0.040, -0.290),
  vec2f(-0.300, 0.190),
  vec2f(-0.300, -0.190),
  vec2f(-0.040, 0.290),
  vec2f(-0.300, -0.190),
  vec2f(-0.040, -0.290),
  vec2f(-0.040, -0.290),
  vec2f(-0.040, 0.290),
  vec2f(-0.300, 0.190),
  vec2f(-0.300, 0.190),
  vec2f(-0.680, 0.310),
  vec2f(-0.680, -0.310),
  vec2f(-0.300, -0.190),
  vec2f(-0.680, 0.310),
  vec2f(-0.680, -0.310),
  vec2f(-0.300, 0.190),
  vec2f(-0.680, -0.310),
  vec2f(-0.300, -0.190),
  vec2f(-0.300, -0.190),
  vec2f(-0.300, 0.190),
  vec2f(-0.680, 0.310),
  vec2f(-0.680, 0.000),
  vec2f(-0.680, 0.310),
  vec2f(-0.730, 0.240),
  vec2f(-0.680, 0.000),
  vec2f(-0.730, 0.240),
  vec2f(-0.700, 0.180),
  vec2f(-0.680, 0.000),
  vec2f(-0.700, 0.180),
  vec2f(-0.750, 0.120),
  vec2f(-0.680, 0.000),
  vec2f(-0.750, 0.120),
  vec2f(-0.720, 0.060),
  vec2f(-0.680, 0.000),
  vec2f(-0.720, 0.060),
  vec2f(-0.760, 0.000),
  vec2f(-0.680, 0.000),
  vec2f(-0.760, 0.000),
  vec2f(-0.720, -0.060),
  vec2f(-0.680, 0.000),
  vec2f(-0.720, -0.060),
  vec2f(-0.750, -0.120),
  vec2f(-0.680, 0.000),
  vec2f(-0.750, -0.120),
  vec2f(-0.700, -0.180),
  vec2f(-0.680, 0.000),
  vec2f(-0.700, -0.180),
  vec2f(-0.730, -0.240),
  vec2f(-0.680, 0.000),
  vec2f(-0.730, -0.240),
  vec2f(-0.680, -0.310),
  vec2f(0.340, 0.170),
  vec2f(0.420, 0.550),
  vec2f(-0.380, 0.550),
  vec2f(0.340, -0.170),
  vec2f(-0.380, -0.550),
  vec2f(0.420, -0.550),
  vec2f(0.340, 0.170),
  vec2f(-0.380, 0.550),
  vec2f(-0.180, 0.170),
  vec2f(0.340, -0.170),
  vec2f(-0.180, -0.170),
  vec2f(-0.380, -0.550),
  vec2f(0.420, 0.550),
  vec2f(0.380, 0.950),
  vec2f(-0.320, 0.950),
  vec2f(0.420, -0.550),
  vec2f(-0.320, -0.950),
  vec2f(0.380, -0.950),
  vec2f(0.420, 0.550),
  vec2f(-0.320, 0.950),
  vec2f(-0.380, 0.550),
  vec2f(0.420, -0.550),
  vec2f(-0.380, -0.550),
  vec2f(-0.320, -0.950),
  vec2f(0.380, 0.950),
  vec2f(0.280, 1.180),
  vec2f(-0.180, 1.180),
  vec2f(0.380, -0.950),
  vec2f(-0.180, -1.180),
  vec2f(0.280, -1.180),
  vec2f(0.380, 0.950),
  vec2f(-0.180, 1.180),
  vec2f(-0.320, 0.950),
  vec2f(0.380, -0.950),
  vec2f(-0.320, -0.950),
  vec2f(-0.180, -1.180),
  vec2f(-0.196, 0.220),
  vec2f(-0.241, 0.305),
  vec2f(-0.284, 0.283),
  vec2f(-0.196, -0.220),
  vec2f(-0.284, -0.283),
  vec2f(-0.241, -0.305),
  vec2f(-0.241, 0.305),
  vec2f(-0.286, 0.391),
  vec2f(-0.329, 0.368),
  vec2f(-0.241, -0.305),
  vec2f(-0.329, -0.368),
  vec2f(-0.286, -0.391),
  vec2f(-0.286, 0.391),
  vec2f(-0.331, 0.476),
  vec2f(-0.374, 0.454),
  vec2f(-0.286, -0.391),
  vec2f(-0.374, -0.454),
  vec2f(-0.331, -0.476),
  vec2f(-0.331, 0.476),
  vec2f(-0.368, 0.562),
  vec2f(-0.419, 0.539),
  vec2f(-0.331, -0.476),
  vec2f(-0.419, -0.539),
  vec2f(-0.368, -0.562),
  vec2f(-0.368, 0.562),
  vec2f(-0.355, 0.647),
  vec2f(-0.414, 0.625),
  vec2f(-0.368, -0.562),
  vec2f(-0.414, -0.625),
  vec2f(-0.355, -0.647),
  vec2f(-0.355, 0.647),
  vec2f(-0.343, 0.733),
  vec2f(-0.401, 0.710),
  vec2f(-0.355, -0.647),
  vec2f(-0.401, -0.710),
  vec2f(-0.343, -0.733),
  vec2f(-0.343, 0.733),
  vec2f(-0.330, 0.818),
  vec2f(-0.388, 0.795),
  vec2f(-0.343, -0.733),
  vec2f(-0.388, -0.795),
  vec2f(-0.330, -0.818),
  vec2f(-0.330, 0.818),
  vec2f(-0.317, 0.904),
  vec2f(-0.375, 0.881),
  vec2f(-0.330, -0.818),
  vec2f(-0.375, -0.881),
  vec2f(-0.317, -0.904),
  vec2f(-0.317, 0.904),
  vec2f(-0.286, 0.989),
  vec2f(-0.355, 0.966),
  vec2f(-0.317, -0.904),
  vec2f(-0.355, -0.966),
  vec2f(-0.286, -0.989),
  vec2f(-0.286, 0.989),
  vec2f(-0.234, 1.075),
  vec2f(-0.303, 1.052),
  vec2f(-0.286, -0.989),
  vec2f(-0.303, -1.052),
  vec2f(-0.234, -1.075),
  vec2f(-0.234, 1.075),
  vec2f(-0.182, 1.160),
  vec2f(-0.251, 1.137),
  vec2f(-0.234, -1.075),
  vec2f(-0.251, -1.137),
  vec2f(-0.182, -1.160),
  vec2f(0.278, 1.100),
  vec2f(0.350, 1.463),
  vec2f(0.268, 1.481),
  vec2f(0.278, -1.100),
  vec2f(0.268, -1.481),
  vec2f(0.350, -1.463),
  vec2f(0.278, 1.100),
  vec2f(0.268, 1.481),
  vec2f(0.190, 1.100),
  vec2f(0.278, -1.100),
  vec2f(0.190, -1.100),
  vec2f(0.268, -1.481),
  vec2f(0.350, 1.463),
  vec2f(0.317, 1.509),
  vec2f(0.268, 1.481),
  vec2f(0.350, -1.463),
  vec2f(0.268, -1.481),
  vec2f(0.317, -1.509),
  vec2f(0.186, 1.100),
  vec2f(0.191, 1.519),
  vec2f(0.107, 1.521),
  vec2f(0.186, -1.100),
  vec2f(0.107, -1.521),
  vec2f(0.191, -1.519),
  vec2f(0.186, 1.100),
  vec2f(0.107, 1.521),
  vec2f(0.098, 1.100),
  vec2f(0.186, -1.100),
  vec2f(0.098, -1.100),
  vec2f(0.107, -1.521),
  vec2f(0.191, 1.519),
  vec2f(0.150, 1.558),
  vec2f(0.107, 1.521),
  vec2f(0.191, -1.519),
  vec2f(0.107, -1.521),
  vec2f(0.150, -1.558),
  vec2f(0.094, 1.100),
  vec2f(0.017, 1.511),
  vec2f(-0.066, 1.495),
  vec2f(0.094, -1.100),
  vec2f(-0.066, -1.495),
  vec2f(0.017, -1.511),
  vec2f(0.094, 1.100),
  vec2f(-0.066, 1.495),
  vec2f(0.006, 1.100),
  vec2f(0.094, -1.100),
  vec2f(0.006, -1.100),
  vec2f(-0.066, -1.495),
  vec2f(0.017, 1.511),
  vec2f(-0.032, 1.540),
  vec2f(-0.066, 1.495),
  vec2f(0.017, -1.511),
  vec2f(-0.066, -1.495),
  vec2f(-0.032, -1.540),
  vec2f(0.002, 1.100),
  vec2f(-0.142, 1.448),
  vec2f(-0.219, 1.414),
  vec2f(0.002, -1.100),
  vec2f(-0.219, -1.414),
  vec2f(-0.142, -1.448),
  vec2f(0.002, 1.100),
  vec2f(-0.219, 1.414),
  vec2f(-0.086, 1.100),
  vec2f(0.002, -1.100),
  vec2f(-0.086, -1.100),
  vec2f(-0.219, -1.414),
  vec2f(-0.142, 1.448),
  vec2f(-0.196, 1.465),
  vec2f(-0.219, 1.414),
  vec2f(-0.142, -1.448),
  vec2f(-0.219, -1.414),
  vec2f(-0.196, -1.465),
  vec2f(-0.090, 1.100),
  vec2f(-0.267, 1.359),
  vec2f(-0.333, 1.307),
  vec2f(-0.090, -1.100),
  vec2f(-0.333, -1.307),
  vec2f(-0.267, -1.359),
  vec2f(-0.090, 1.100),
  vec2f(-0.333, 1.307),
  vec2f(-0.178, 1.100),
  vec2f(-0.090, -1.100),
  vec2f(-0.178, -1.100),
  vec2f(-0.333, -1.307),
  vec2f(-0.267, 1.359),
  vec2f(-0.323, 1.363),
  vec2f(-0.333, 1.307),
  vec2f(-0.267, -1.359),
  vec2f(-0.333, -1.307),
  vec2f(-0.323, -1.363),
);
const HAWK_ROOT = 0.29; // its wings turn at the sides of its broad body

// The hawk's body seen from the side, standing upright through the middle of
// HAWK, so it has depth seen from any side and not only from below: (x, z),
// x forward, z up, in its units. The wings, thin as they are, stay flat.
var<private> HAWK_SIDE: array<vec2f, 57> = array<vec2f, 57>(
  vec2f(0.870, -0.040),
  vec2f(0.800, 0.050),
  vec2f(0.800, -0.070),
  vec2f(0.800, 0.050),
  vec2f(0.720, 0.100),
  vec2f(0.720, -0.090),
  vec2f(0.800, 0.050),
  vec2f(0.720, -0.090),
  vec2f(0.800, -0.070),
  vec2f(0.720, 0.100),
  vec2f(0.620, 0.120),
  vec2f(0.620, -0.100),
  vec2f(0.720, 0.100),
  vec2f(0.620, -0.100),
  vec2f(0.720, -0.090),
  vec2f(0.620, 0.120),
  vec2f(0.520, 0.100),
  vec2f(0.520, -0.110),
  vec2f(0.620, 0.120),
  vec2f(0.520, -0.110),
  vec2f(0.620, -0.100),
  vec2f(0.520, 0.100),
  vec2f(0.350, 0.120),
  vec2f(0.350, -0.170),
  vec2f(0.520, 0.100),
  vec2f(0.350, -0.170),
  vec2f(0.520, -0.110),
  vec2f(0.350, 0.120),
  vec2f(0.150, 0.120),
  vec2f(0.150, -0.180),
  vec2f(0.350, 0.120),
  vec2f(0.150, -0.180),
  vec2f(0.350, -0.170),
  vec2f(0.150, 0.120),
  vec2f(-0.050, 0.100),
  vec2f(-0.050, -0.140),
  vec2f(0.150, 0.120),
  vec2f(-0.050, -0.140),
  vec2f(0.150, -0.180),
  vec2f(-0.050, 0.100),
  vec2f(-0.300, 0.060),
  vec2f(-0.300, -0.060),
  vec2f(-0.050, 0.100),
  vec2f(-0.300, -0.060),
  vec2f(-0.050, -0.140),
  vec2f(-0.300, 0.060),
  vec2f(-0.500, 0.035),
  vec2f(-0.500, -0.010),
  vec2f(-0.300, 0.060),
  vec2f(-0.500, -0.010),
  vec2f(-0.300, -0.060),
  vec2f(-0.500, 0.035),
  vec2f(-0.760, 0.020),
  vec2f(-0.760, 0.000),
  vec2f(-0.500, 0.035),
  vec2f(-0.760, 0.000),
  vec2f(-0.500, -0.010),
);

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VOut {
  let b = birds[i];
  let w = wing_beat(b.vel, b.phase, i, p.time, p.extent.z > 0.0);
  var out: VOut;
  if (v < 150u) {
    out = bird_vertex(SHAPE[v], 0.0, false, WING_ROOT, 1.0, b.pos, b.vel, w, p.size);
  } else {
    let s = SIDE[v - 150u];
    out = bird_vertex(vec3f(s.x, 0.0, s.z), s.y, true, WING_ROOT, 1.0, b.pos, b.vel, w, p.size);
  }
  out.alarm = b.alarm;
  return out;
}

// Birds of prey, in their own shape. Those not hunting are not drawn.
@vertex
fn vs_predator(@builtin(vertex_index) v: u32, @builtin(instance_index) k: u32) -> VOut {
  if (k >= p.predators) {
    var out: VOut;
    out.pos = vec4f(2.0, 2.0, 2.0, 1.0); // off screen, and every vertex the same
    return out;
  }
  let h = predators[k];
  var w = wing_beat(h.vel, h.phase, k + 7919u, p.time, p.extent.z > 0.0);
  if (h.state == CRUISING) {
    // It mostly glides, wings out; now and then, or climbing, it flaps.
    let now_and_then = smoothstep(0.6, 0.85, sin(p.time * 0.35 + f32(k) * 2.3));
    let climbing = smoothstep(0.05, 0.2, h.vel.y / max(length(h.vel), 1e-6));
    w.z = max(now_and_then, climbing) * (1.0 - dive(h.vel, p.extent.z > 0.0));
  } else if (h.style == STOOP) {
    w.z = 0.0; // stooping, it holds its wings still, folding them as it dives
  } else {
    w.z = 1.0; // chasing, it flaps hard
  }
  // Its long wings beat shallowly, so its spread span and fingers stay in view.
  if (v < 321u) {
    return bird_vertex(vec3f(HAWK[v], 1.0), 0.0, false, HAWK_ROOT, 0.4, h.pos, h.vel, w, p.predator_size);
  }
  let s = HAWK_SIDE[v - 321u];
  return bird_vertex(vec3f(s.x, 0.0, 1.0), s.y, true, HAWK_ROOT, 0.4, h.pos, h.vel, w, p.predator_size);
}

// A vertex of a bird at `pos` flying along `vel`, its wings at `w` (see
// wing_beat), `size` long. `shape` is the vertex seen from above (x forward, y
// to its left, z its shade); its wings turn about lines `root` either side of
// its middle, their beat scaled by `beat`. `height` raises it above the wings'
// plane, for its body seen from the side (`profile`).
fn bird_vertex(shape: vec3f, height: f32, profile: bool, root: f32, beat: f32, pos: vec3f, vel: vec3f, w: vec3f, size: f32) -> VOut {
  let dir = normalize(vel);
  // A bird's left is level with the ground. Flying straight up or down it has
  // none, so near vertical it eases over to a fixed sideways axis rather than
  // spinning about as the level one swings round.
  let level = cross(p.up, dir);
  let fallback = normalize(cross(vec3f(0.0, 0.0, 1.0), dir) + vec3f(0.0, 0.0, 1e-4));
  let side = normalize(mix(fallback, normalize(level + vec3f(1e-6)), smoothstep(0.05, 0.3, length(level))));
  let up = cross(dir, side);
  let is3d = p.extent.z > 0.0;

  // Wing beats: each wing turns about its root, the outer wing further. The
  // upstroke lifts the wings high and the downstroke takes them well below
  // level. Seen from below (2D) the raised wings fold almost out of sight, so
  // the span snaps between full and narrow; in 3D the wings rise and fall. A
  // gliding bird holds them out, slightly raised; a diving one tucks them in,
  // swept back along its body.
  let tuck = dive(vel, is3d);
  let reach = max(abs(shape.y) - root, 0.0) * (1.0 - 0.6 * tuck);
  let outer = 0.75 + 0.45 * smoothstep(0.3, 1.0, abs(shape.y));
  let flap = min(p.flap * beat * (0.2 + 0.8 * w.x) * outer, 1.5);
  let angle = mix(mix(0.12, 0.3, tuck), flap, w.z);
  let sweep = -reach * (0.1 * w.y * w.z + 0.9 * tuck); // a little forward on the way down; back in a dive
  let span = sign(shape.y) * (min(abs(shape.y), root) + reach * cos(angle));
  let local = vec3f(shape.x + sweep, span, reach * sin(angle) + height) * size;
  // Lift seen from below (2D): each downstroke carries the bird up, away from
  // you, so it shrinks a little, then grows again as it sinks. (In 3D the
  // flight itself rises and sinks; see flock.wgsl.)
  var scale = 1.0;
  if (!is3d) {
    scale = 1.0 + 0.12 * w.x * w.z;
  }
  let world = pos + (dir * local.x + side * local.y + up * local.z) * scale;

  var out: VOut;
  out.pos = p.view_proj * vec4f(world, 1.0);
  out.height = out.pos.y / out.pos.w * 0.5 + 0.5;
  out.shade = shape.z;
  out.fog = p.fog * smoothstep(p.fog_start, p.fog_end, distance(world, p.eye));
  out.alarm = 0.0;

  // In 3D, sunlight: the face of it turned to us is lit as far as it faces
  // the sun, and with the sun behind it, light shines through its wings.
  if (is3d) {
    let wing = sign(shape.y) * select(0.0, angle, reach > 0.0);
    var n = select(up * cos(wing) - side * sin(wing), side, profile);
    let to_eye = normalize(p.eye - world);
    n *= select(-1.0, 1.0, dot(n, to_eye) >= 0.0);
    let sun = look.sun.xyz;
    let strength = look.light.w;
    out.view = world - p.eye;
    out.lit = max(dot(n, sun), 0.0) * strength;
    let behind = max(-dot(to_eye, sun), 0.0);
    out.through = pow(behind, 4.0) * max(-dot(n, sun), 0.0) * strength * select(0.0, 1.0, reach > 0.0);
  }
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // The head is the bird colour; the tail fades a little toward the sky, and
  // distant birds (in 3D) fade into the sky behind them.
  let tail = mix(look.bird.rgb, look.sky_horizon.rgb, 0.25);
  var colour = mix(tail, look.bird.rgb, in.shade);
  // Alarmed, a bird banks and shows its darker side: a wave of panic runs
  // dark through the flock.
  colour = sunlit(colour, max(look.bird.rgb * 2.2, look.bird.rgb + 0.08), in);
  colour *= 1.0 - 0.45 * smoothstep(0.0, 0.6, in.alarm);
  return vec4f(mix(colour, sky_behind(in.view, in.height), in.fog), 1.0);
}

// A bird's `colour` in sunlight (3D): toward its own lit colour, `albedo`
// in the light's colour, as far as it is lit, and brighter where the sun
// shines through its wings. The moon does this far less.
fn sunlit(colour: vec3f, albedo: vec3f, in: VOut) -> vec3f {
  if (look.sun.w < 0.5) {
    return colour;
  }
  let moon = select(1.0, 0.4, look.ray_x.w > 0.5);
  let lit = mix(colour, albedo * look.light.rgb, 0.85 * in.lit * moon);
  return lit + look.light.rgb * 0.35 * in.through * moon;
}

// A bird of prey is dark brown. At night, when the flock is pale in the
// moonlight, it is lit a little too, or it would be lost in the dark sky.
const HAWK_BROWN = vec3f(0.24, 0.14, 0.07);

@fragment
fn fs_predator(in: VOut) -> @location(0) vec4f {
  let lum = dot(look.bird.rgb, vec3f(0.3, 0.59, 0.11));
  let lit = mix(1.0, 1.9, smoothstep(0.25, 0.5, lum));
  let colour = sunlit(HAWK_BROWN * lit * mix(0.8, 1.0, in.shade), HAWK_BROWN * 2.0, in);
  return vec4f(mix(colour, sky_behind(in.view, in.height), in.fog), 1.0);
}

// --- Box: the 12 edges of the 3D world, as lines, shown while the camera
// turns or zooms. ---

@vertex
fn vs_box(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  // Edge e runs along `axis`; its other two coordinates come from the bits of k.
  let e = v / 2u;
  let axis = e / 4u;
  let k = e % 4u;
  var corner = vec3f(0.0);
  var bit = 0u;
  for (var a = 0u; a < 3u; a++) {
    if (a == axis) {
      corner[a] = select(-1.0, 1.0, v % 2u == 1u);
    } else {
      corner[a] = select(-1.0, 1.0, ((k >> bit) & 1u) == 1u);
      bit++;
    }
  }
  return p.view_proj * vec4f(corner * p.extent, 1.0);
}

@fragment
fn fs_box() -> @location(0) vec4f {
  return vec4f(look.bird.rgb, 0.55 * p.box_alpha);
}
