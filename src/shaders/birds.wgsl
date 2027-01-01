// Mirrors writeLook() in flock.ts.
struct Look {
  sky_top: vec4f, // w: how much of the sky cloud covers (3D), 0 to 1; past 1, overcast and how stormy (see sky_cover)
  sky_horizon: vec4f, // w: the clouds' clock, seconds
  bird: vec4f, // w: how hard it rains (3D), 0 dry to 1 a downpour
  sun: vec4f, // xyz: the way to the sun (or moon); w: 1 in 3D, where it is drawn, 0 in 2D
  light: vec4f, // rgb: its colour; w: how strong it is, 0 to 1
  ray_x: vec4f, // xyz: with ray_y and ahead, the way through a point on the screen (3D); w: 1 for the moon
  ray_y: vec4f,
  ahead: vec4f,
  // xy: where the eye is over the sea, z: its height above it, both in
  // heights of the eye as the landing page first looks (which keeps it at
  // 0, 0, 1); w: flags, 1 to leave predator 0 undrawn (Falcon 3D, seen through
  // its eyes), 2 to make birds pale against the sea (Falcon 3D, see fs), and
  // 4 times k + 1 to leave predator k undrawn (the landing page, likewise).
  eye_sea: vec4f,
  detail: vec4f, // x: how finely the ground near the eye is drawn: 1 flat, 2 in relief, 3 finer and further (DETAILS)
  // Falcon 3D over land, on a day of scattered cloud: a cumulus atop each
  // thermal. x: their flat bases' height over the sea, in eye heights (as
  // eye_sea); y: how many there are. w: 1 while the sea is drawn over the sky's
  // picture with waves (see sea.wgsl).
  cumulus_base: vec4f,
  // Each: xy where it is over the sea and z how wide, in eye heights; w how
  // far it has grown, 0 (none) to 1.
  cumulus: array<vec4f, 5>,
  // xy: how far the rain drifts in the wind (x and z) as it falls one unit,
  // the tangent of its lean from upright (3D, see Flock.rainLean).
  // z: the season, 0 in summer to 1 when the leaves have turned (season.ts);
  // w: and how much of spring there is.
  rain_lean: vec4f,
  // x: how much of winter there is, 0 to 1; y: 1 once the shadows of this land's
  // hills are worked out; z, w: the first row that bake_shade and bake_shrubs
  // work out in this frame.
  season: vec4f,
  // Falling snow (3D, see vs_flake). xy: how far the wind has carried it, x
  // and z, within SNOW_BOX; z: how strong the wind is, 0 to 1; w: the share
  // of a raft of eiders that are drakes (see vs_species).
  snow_drift: vec4f,
  snow_blow: vec4f, // xyz: how fast the wind carries it past the eye
  // xy: how far to one side the 3D sky's pixels look, on a screen from -1 to 1
  // (see steady.wgsl); z: 1 to note in its alpha how far off each looks;
  // w: how far the clouds in the round stand in for the painted ones, 0 to 1.
  aside: vec4f,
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
const SKY_HIGH = 0.78;
const SUN_SIZE = 0.03; // radians across the disc, larger than life
const MOON_SIZE = 0.03;

// What is brighter than a camera takes in, eased toward white as film does, not cut
// off at it. All that is drawn in 3D goes through this one curve: the land and the
// water by as_filmed, with more exposure, and the sky by eased.
fn film_curve(c: vec3f) -> vec3f {
  return select(0.65 + 0.35 * (1.0 - exp((0.65 - c) * 2.4)), c, c <= vec3f(0.65));
}

// `c` through that curve. Taken whole it keeps its colour, taken red, green and blue
// apart it pales: `pales` of it does, and all where it is far too bright, as toward the
// sun and on its path over the water, which burn out.
fn on_film(c: vec3f, pales: f32) -> vec3f {
  let top = max(max(c.r, c.g), c.b);
  if (top <= 0.65) {
    return c;
  }
  return mix(c * film_curve(vec3f(top)).x / top, film_curve(c), mix(pales, 1.0, smoothstep(1.0, 2.0, top)));
}

// The sky as filmed. (Kept whole, a blue sky would only darken; all apart, it would turn green.)
fn eased(c: vec3f) -> vec3f {
  return on_film(c, 0.4);
}

// The other way round: the light that comes out as `c`, near enough, where it is near white.
fn before_easing(c: vec3f) -> vec3f {
  return select(0.65 - log(1.0 - (min(c, vec3f(0.99)) - 0.65) / 0.35) / 2.4, c, c <= vec3f(0.65));
}

// The sky low over the horizon along `d`, `up` above it, as filmed: the colour of the
// haze before what is far off, and of the sky it stands before.
fn horizon_air(d: vec3f, up: f32) -> vec3f {
  let flat_d = normalize(vec3f(d.x, 0.0, d.z) + vec3f(1e-5, 0.0, 0.0));
  return eased(open_sky(normalize(vec3f(flat_d.x, up, flat_d.z)), false));
}

// Water of colour `c`, as filmed, through the haze over it, `lost` of it: its colour
// goes before light and dark do, as the land's (see through_air), and at the horizon it is the sky.
fn sea_in_air(c: vec3f, air: vec3f, lost: f32) -> vec3f {
  return mix(mix(c, vec3f(dot(c, vec3f(0.3, 0.59, 0.11))), 0.6 * lost), air, lost);
}

// The 3D sky seen along `d` (a unit vector), before it is filmed (see eased), which
// is how water mirrors it. Toward the sun it glows, most of all along the horizon
// when the sun is low, and the far side of the sky is a little deeper. The moon
// glows far less.
fn open_sky(d: vec3f, with_disc: bool) -> vec3f {
  let elevation = asin(clamp(d.y, -1.0, 1.0));
  var c = sky_at((elevation - SKY_LOW) / (SKY_HIGH - SKY_LOW));
  c *= 1.0 - 0.15 * smoothstep(0.0, 0.5, -d.y);
  let over = horizon();
  if (over == HILLS || over == MOUNTAINS) {
    // By day the sky over land pales toward the horizon, where one looks through
    // the most air, and the haze before the far hills is of that colour (see dry_sky_seen).
    let pale = mix(look.sky_horizon.rgb, vec3f(dot(look.sky_horizon.rgb, vec3f(0.3, 0.59, 0.11))), 0.25);
    c = mix(c, pale, 0.9 * full_day() * (1.0 - 0.5 * smoothstep(0.6, 1.0, sky_cover())) * exp(-max(d.y, 0.0) * 6.0));
  }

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
  if (moon) {
    // The moon's halo: light scattered in the air round it, a bright rim
    // close to the disc fading into a wide, faint, blue-white glow.
    let angle = sqrt(max(2.0 * (1.0 - k), 0.0));
    let halo = 0.55 * exp(-angle / 0.012) + 0.16 * exp(-angle / 0.05) + 0.05 * exp(-angle / 0.25);
    c += vec3f(0.72, 0.84, 1.0) * halo * min(strength * 3.0, 1.0);
  }

  let size = select(SUN_SIZE, MOON_SIZE, moon) * 0.5;
  let disc = smoothstep(cos(size * select(1.3, 1.08, moon)), cos(size), k) * smoothstep(-0.004, 0.004, d.y);
  var face = mix(look.light.rgb, vec3f(1.0, 0.98, 0.92), 0.7) * 3.0;
  if (moon && with_disc && disc > 0.0) {
    // Where on the disc, -1 to 1 across, with up as near the sky's up as it goes.
    let right = normalize(cross(sun, vec3f(0.0, 1.0, 0.0)) + vec3f(1e-5, 0.0, 0.0));
    let up = cross(right, sun);
    face = before_easing(moon_face(vec2f(dot(d, right), dot(d, up)) / size));
  }
  return mix(c, face, disc * min(strength * 3.0, 1.0) * select(0.0, 1.0, with_disc));
}

// The full moon's near side, `p` -1 to 1 across the disc as seen from the
// north: near-white highlands, with the greyer seas laid out as they are
// (Imbrium upper left, Crisium alone by the right limb, Procellarum spread
// down the left), and the bright young craters Copernicus, Kepler,
// Aristarchus and Tycho, low down.
const MARIA = array<vec4f, 14>(
  // x, y, radius, how dark
  vec4f(-0.30, 0.42, 0.27, 1.0), // Imbrium
  vec4f(0.14, 0.40, 0.16, 1.0), // Serenitatis
  vec4f(0.33, 0.12, 0.19, 0.95), // Tranquillitatis
  vec4f(0.20, 0.02, 0.09, 0.7), // Tranquillitatis, its western bay
  vec4f(0.70, 0.30, 0.11, 1.0), // Crisium
  vec4f(0.58, -0.16, 0.14, 0.8), // Fecunditatis
  vec4f(0.34, -0.30, 0.09, 0.85), // Nectaris
  vec4f(-0.62, 0.10, 0.25, 0.85), // Procellarum, north
  vec4f(-0.55, -0.22, 0.22, 0.8), // Procellarum, south
  vec4f(-0.18, -0.34, 0.16, 0.75), // Nubium
  vec4f(-0.52, -0.45, 0.09, 0.9), // Humorum
  vec4f(0.02, 0.17, 0.08, 0.7), // Vaporis and Sinus Medii
  vec4f(-0.15, 0.72, 0.09, 0.6), // Frigoris, west
  vec4f(0.18, 0.70, 0.08, 0.6), // Frigoris, east
);

fn moon_face(p: vec2f) -> vec3f {
  // Seen by eye the full moon is nearly white, its seas only a little greyer
  // than the highlands, and nothing on it has an edge: the grey thickens and
  // thins gradually, mottled within. So the seas here are soft overlapping
  // blobs whose shades add up, pushed about by broad, gentle noise, and no
  // finer than a few pixels on screen, lest they sparkle.
  let n = noise(p * 3.5 + 3.1) * 0.6 + noise(p * 7.0 + 9.7) * 0.4;
  let mottle = noise(p * 9.0 + 1.3);
  var field = 0.0;
  for (var i = 0; i < 14; i++) {
    let m = MARIA[i];
    let q = length(p - m.xy + (n - 0.5) * 0.12) / (m.z * 1.15);
    field += m.w * exp(-1.3 * q * q);
  }
  let dark = (1.0 - exp(-2.2 * field)) * (0.65 + 0.7 * n);
  var b = (0.97 - 0.21 * dark) * (0.96 + 0.07 * mottle);
  // Tycho, Copernicus, Kepler and Aristarchus: faint bright smudges, Tycho's
  // rays barely there.
  let tycho = vec2f(-0.12, -0.68);
  let t = p - tycho;
  let td = length(t);
  let a = atan2(t.y, t.x);
  let rays = pow(pnoise(vec2f((a / 6.2831853 + 0.5) * 24.0, 0.5), 24.0), 3.0) * smoothstep(1.2, 0.1, td);
  b += 0.04 * rays + 0.06 * exp(-td * td / 0.004);
  b += 0.05 * exp(-dot(p - vec2f(-0.30, 0.10), p - vec2f(-0.30, 0.10)) / 0.003); // Copernicus
  b += 0.04 * exp(-dot(p - vec2f(-0.56, 0.08), p - vec2f(-0.56, 0.08)) / 0.002); // Kepler
  b += 0.06 * exp(-dot(p - vec2f(-0.74, 0.34), p - vec2f(-0.74, 0.34)) / 0.002); // Aristarchus
  return vec3f(1.0, 0.985, 0.96) * min(b, 1.0);
}

// --- Clouds (3D): fair-weather cumulus on a deck high above, drifting
// slowly. They keep to the lower sky, so the flock overhead is seen against
// clear sky; toward the horizon they crowd together and fade into the haze,
// a soft bank of cloud where the sky meets the land or the sea. How much of
// the deck they cover is the Clouds setting, in look.sky_top.w: 0 is a clear
// sky; overcast (1), the deck closes over the whole sky, a mottled grey. ---

// How much of the sky cloud covers, 0 to 1, and how stormy it is, 0 to 1: a
// storm's deck is heavy and dark, its thick masses near black against the
// paler gaps between them, and it hides the sun.
fn sky_cover() -> f32 {
  return min(look.sky_top.w, 1.0);
}
fn sky_storm() -> f32 {
  return clamp(look.sky_top.w - 1.0, 0.0, 1.0);
}

const CLOUD_TOP = 0.5; // radians: they thin out from half this high, and are gone by it
const CLOUD_TALL = 0.5; // deck heights: how tall the tallest stand
const CLOUD_STEPS = 5;
const CLOUD_STAND = 0.09; // how much they stand up rather than lie flat, low in the sky
const CLOUD_SCALE = 0.4; // how many clouds to a deck height, about
const CLOUD_DRIFT = vec2f(0.022, 0.009); // cloud widths per second: one passes overhead in under a minute
const CLOUD_FAR = 30.0; // deck heights: by here, too small to make out, they are a bank of haze
// As they drift, the clouds change shape: each octave of their noise slides
// its own way through the others, this many of its own widths per second
// (the finer octaves, being smaller, change faster). A cloud swells, breaks
// up or melts away over a minute or two.
const CLOUD_CHURN = 0.012;
// Their clock (look.sky_horizon.w, seconds) starts again every CLOUD_PERIOD;
// over its last CLOUD_SEAM seconds the clouds fade into how they will be once
// it has, so they never jump.
const CLOUD_PERIOD = 3600.0;
const CLOUD_SEAM = 60.0;

// Cloud density at `q` on the deck at time `t`, about 0 to 1, from five
// octaves of noise; `fine` (0 to 1) drops the finer ones, far off, where they
// would only shimmer.
fn cloud_density(q: vec2f, fine: f32, t: f32) -> f32 {
  var h = 0.0;
  var a = 0.5;
  var p = q + CLOUD_DRIFT * t;
  for (var o = 0; o < 5; o++) {
    let keep = select(1.0, fine, o >= 2);
    if (keep > 0.0) {
      let way = f32(o) * 2.4 + 0.7; // each octave its own way
      let churn = vec2f(cos(way), sin(way)) * CLOUD_CHURN * t;
      h += a * mix(0.5, noise(p + churn), keep);
    } else {
      h += a * 0.5;
    }
    p = p * 2.03 + vec2f(1.7, 9.2);
    a *= 0.5;
  }
  return h;
}

// The clouds' density at `q` now, seamless as their clock starts again.
fn cloud_field(q: vec2f, fine: f32) -> f32 {
  let t = look.sky_horizon.w;
  let n = cloud_density(q, fine, t);
  let seam = smoothstep(CLOUD_PERIOD - CLOUD_SEAM, CLOUD_PERIOD, t);
  if (seam <= 0.0) {
    return n;
  }
  return mix(n, cloud_density(q, fine, t - CLOUD_PERIOD), seam);
}

// The light from the sky that fills a shadow on the ground. Under a clear or
// broken sky the whole blue dome lights what the sun does not reach, so a
// The light from the sky that fills a shadow on the ground. Under a clear or
// broken sky the whole blue dome lights what the sun does not reach, so a
// shadow keeps a good share of the day's light; under a deck of cloud the
// sky is the only light, and it is set by the grey of the deck itself. (Over
// snow the light goes up and down between the two: the land is as pale as the sky.)
fn ground_ambient() -> vec3f {
  let open = 1.0 - smoothstep(0.6, 1.0, sky_cover());
  return mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5) * mix(mix(0.4, 1.05 + 0.4 * laden(), winter()), 1.1, open);
}

// How much sun reaches the ground at `p` (eye heights from below the eye,
// as the landscapes lay it out), 1 in the open to 0 under a cloud: look from
// there toward the sun, up to the deck, and see what cloud is in the way.
// The shadows slide over the land as the clouds drift and change as they
// do. `fp` is a pixel's footprint there, in eye heights: far off, the
// cloud's finer detail is left out of its shadow.
const CLOUD_DECK = 4.0; // eye heights the deck is above the eye (low, for shadows the land's size)
fn sun_through(p: vec2f, fp: f32) -> f32 {
  let round = look.aside.w;
  if (round >= 1.0) {
    return volume_shade(p);
  }
  let painted = painted_shade(p, fp);
  if (round <= 0.0) {
    return painted;
  }
  return mix(painted, volume_shade(p), round);
}
fn painted_shade(p: vec2f, fp: f32) -> f32 {
  let cover = sky_cover();
  if (cover <= 0.001) {
    return 1.0;
  }
  let sun = look.sun.xyz;
  let deck = (p + sun.xz / max(sun.y, 0.12) * (CLOUD_DECK + 1.0)) / CLOUD_DECK;
  let n = cloud_field(deck * CLOUD_SCALE, 1.0 - smoothstep(1.5, 6.0, fp));
  // Softer-edged than the clouds themselves: the sun is not a point.
  let edge = 1.0 - cover;
  let shadow = smoothstep(edge - 0.05, edge + 0.1, n);
  // Some of the sun still comes through a cloud, and more is scattered down
  // from its sunlit sides and the open sky round it, so a cloud's shadow on
  // the ground is dim, not dark: least so among a few small clouds, more
  // where many crowd the sky. Overcast, the whole deck glows: the light
  // comes from all over the sky, not from the sun, so it is dim but not gone.
  let broken = mix(0.78, 0.66, smoothstep(0.42, 0.68, cover));
  // A storm's deck looks darker from below, but enough light still comes
  // through it that the land under it is dim, not lost.
  let overcast = mix(0.6, 0.75, sky_storm());
  let glow = mix(broken, overcast, smoothstep(0.7, 1.0, cover));
  return 1.0 - shadow * (1.0 - glow);
}

// `c`, the sky along `d`, with any cloud in front of it, as water mirrors it:
// the ripples break it up, so the clouds' flanks are only roughly there.
fn with_clouds(c: vec3f, d: vec3f) -> vec3f {
  let round = look.aside.w;
  if (round >= 1.0) {
    return volume_over(c, volume_mirrored(d));
  }
  let painted = clouds_in(c, d, false);
  if (round <= 0.0) {
    return painted;
  }
  return mix(painted, volume_over(c, volume_mirrored(d)), round);
}

// The same, with the billows that are too fine for that.
fn clouds_over(c: vec3f, d: vec3f) -> vec3f {
  let round = look.aside.w;
  if (round >= 1.0) {
    return volume_over(c, volume_seen(d));
  }
  let painted = clouds_in(c, d, true);
  if (round <= 0.0) {
    return painted;
  }
  return mix(painted, volume_over(c, volume_seen(d)), round);
}

// The clouds in the round, worked out before this is drawn (clouds.wgsl), at
// Medium and High. rgb: their light, by the measure of
// light, not of the screen; a: how much of the sky shows through.
@group(1) @binding(0) var volume_sampler: sampler; // repeats
@group(1) @binding(1) var volume_picture: texture_2d<f32>; // as they are on the screen
@group(1) @binding(2) var volume_shadow: texture_2d<f32>; // how much sun they let through to the ground
@group(1) @binding(3) var volume_map: texture_2d<f32>; // all round, and up from the horizon
const CLOUD_KM = 0.095; // km to an eye height, as in clouds.ts
const SHADE_WIDE = 24.0; // km, as in clouds.wgsl

// What there is of them along `d`: on the screen, or if it is not there, on the map.
fn volume_seen(d: vec3f) -> vec4f {
  let deep = dot(d, look.ahead.xyz);
  if (deep > 0.02) {
    let ndc = vec2f(dot(d, look.ray_x.xyz) / dot(look.ray_x.xyz, look.ray_x.xyz), dot(d, look.ray_y.xyz) / dot(look.ray_y.xyz, look.ray_y.xyz)) / deep;
    if (max(abs(ndc.x), abs(ndc.y)) <= 1.02) {
      // (Half a texel in from the edge: past it, the picture starts again.)
      let edge = 0.5 / vec2f(textureDimensions(volume_picture));
      let seen = textureSampleLevel(volume_picture, volume_sampler, clamp(vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5), edge, 1.0 - edge), 0.0);
      if (seen.a <= 1.001) {
        return seen;
      } // (else the land hid that sky a frame ago, and it was not looked at)
    }
  }
  return volume_mirrored(d);
}
fn volume_mirrored(d: vec3f) -> vec4f {
  let up = sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963);
  return textureSampleLevel(volume_map, volume_sampler, vec2f(atan2(d.x, -d.z) / 6.2831853, clamp(up, 0.01, 0.99)), 0.0);
}
// The clouds `k` before `c`. Bright cloud nears white slowly, so that its heads keep their forms.
fn volume_over(c: vec3f, k: vec4f) -> vec3f {
  if (k.a > 0.999) {
    return c;
  }
  let own = k.rgb / (1.0 - k.a);
  let most = max(max(own.r, own.g), max(own.b, 1e-4));
  let held = select(most, 0.55 + 0.45 * (1.0 - exp(-(most - 0.55) / 0.45)), most > 0.55);
  let light = pow(max(c, vec3f(0.0)), vec3f(2.2)) * k.a + own * (held / most) * (1.0 - k.a);
  return pow(light, vec3f(1.0 / 2.2));
}
// Their shade on the ground at `p`; beyond the map, as much as they give on the whole.
fn volume_shade(p: vec2f) -> f32 {
  let texel = SHADE_WIDE / f32(textureDimensions(volume_shadow).x);
  let middle = round(look.eye_sea.xy * CLOUD_KM / texel) * texel;
  let uv = (p * CLOUD_KM - middle) / SHADE_WIDE;
  let away = smoothstep(0.38, 0.48, max(abs(uv.x), abs(uv.y)));
  let whole = select(0.88, mix(0.6, 0.75, sky_storm()), sky_cover() > 0.85);
  return mix(textureSampleLevel(volume_shadow, volume_sampler, uv + 0.5, 0.0).r, whole, away);
}

// The thin, flat clouds, drawn at Low (and while those in the round come).
fn clouds_in(c: vec3f, d: vec3f, fine_too: bool) -> vec3f {
  // (What water mirrors takes fewer steps.)
  let most = select(2, CLOUD_STEPS, fine_too);
  let cover = sky_cover();
  if (cover <= 0.001) {
    return c;
  }
  let overcast = smoothstep(0.6, 1.0, cover);
  let elevation = asin(clamp(d.y, -1.0, 1.0));
  let low = 1.0 - (1.0 - overcast) * smoothstep(0.5 * CLOUD_TOP, CLOUD_TOP, elevation);
  let up = smoothstep(-0.002, 0.004, elevation) * low;
  if (up <= 0.0) {
    return c;
  }
  // Where the ray meets the deck, in deck heights; low down not as far off as
  // on a flat sheet, or they lie as streaks: real ones stand as tall as they are broad.
  let at = d.xz / (max(d.y, 0.0) + CLOUD_STAND);
  let far = length(at);
  let blur = smoothstep(0.3 * CLOUD_FAR, CLOUD_FAR, far);
  let q = at * CLOUD_SCALE;
  let edge = 1.0 - cover;
  let sun = look.sun.xyz;
  let moon = look.ray_x.w > 0.5;
  let flat_sun = normalize(sun.xz + vec2f(1e-5, 0.0));
  var n = 0.5;
  var seen = 0.0; // how much cloud is in the way
  var lit = 0.55; // and how light it is, 0 to 1
  // (Branches, not select(), which would work out the noise either way.)
  if (blur < 1.0) {
    // Heaped clouds stand on a flat base, all at one height, and are the
    // taller the denser. Look up through them in a few steps: first at the
    // base, grey in its own shadow where the cloud is thick over it; then,
    // where the line of sight passes by, at the flanks beyond.
    let tall = CLOUD_TALL * (1.0 - overcast);
    let steps = select(most, 1, overcast >= 1.0);
    let from_sun = 0.5 - 0.5 * dot(normalize(at + vec2f(1e-5, 0.0)), flat_sun);
    var lights = 0.0;
    for (var i = 0; i < steps; i++) {
      let z = f32(i) / f32(most - 1) * select(1.0, 0.4, most == 2);
      let here = q * (1.0 + tall * z);
      let whole = cloud_field(here, (1.0 - blur) * (1.0 - 0.7 * smoothstep(3.0, 9.0, far)));
      // In billows, round outward and creased between, large and small.
      let drift = here + CLOUD_DRIFT * look.sky_horizon.w;
      let heaps = abs(noise(drift * 7.0 + vec2f(3.1, 8.2 + 2.0 * z)) - 0.5) + 0.5 * abs(noise(drift * 17.0 + vec2f(6.4, 1.9 + 4.0 * z)) - 0.5);
      let billow = (heaps - 0.17) * (1.0 - smoothstep(3.0, 9.0, far)) * (1.0 - 0.6 * overcast);
      let dense = whole + 0.3 * billow - edge;
      if (i == 0) {
        n = whole;
      }
      let a = smoothstep(-0.03, 0.09, dense - 0.2 * z);
      var light = 0.9 - 0.6 * smoothstep(-0.02, 0.26, dense - 0.15 * billow);
      if (i > 0) {
        light = clamp(mix(0.55, 0.85, from_sun) + 0.25 * z + 1.3 * billow, 0.0, 1.0);
      }
      lights += light * a * (1.0 - seen);
      seen += a * (1.0 - seen);
      if (seen > 0.97) {
        break;
      }
    }
    lit = lights / max(seen, 1e-3);
    if (overcast > 0.0) {
      // Lit from the side the sun is on: denser toward the sun is in shade.
      lit = mix(lit, clamp(0.55 + (n - cloud_field(q + flat_sun * 0.12, 1.0 - blur)) * 5.0, 0.0, 1.0), overcast);
    }
    lit = mix(lit, 0.55, blur);
  }
  // Far off, many clouds to a pixel: what shows is their cover, a haze.
  let fill = mix(seen, cover * mix(0.8, 1.0, overcast), blur);
  let strength = look.light.w * select(1.0, 0.35, moon);
  let ambient = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.45 - 0.3 * day_sun()) * 0.8;
  // (By day grey in their shade, not blue.)
  let grey = vec3f(dot(ambient, vec3f(0.3, 0.59, 0.11)));
  var col = mix(ambient, mix(grey, ambient, 0.3), (1.0 - overcast) * day_sun()) + look.light.rgb * strength * mix(0.0, 0.54, lit);
  // Overcast, the deck is one sheet: thicker patches darker, thinner paler.
  // A storm's is lumpier: dark masses, heavy below, with paler rifts.
  let storm = sky_storm();
  let mass = smoothstep(0.35, 0.7, n);
  let heavy = mix(0.7 + 0.6 * n, mix(1.25, 0.35, mass), storm);
  col *= mix(1.0, heavy, overcast * (1.0 - blur));
  col *= 1.0 - 0.25 * storm * blur;
  // Toward the sun: thick cloud stands dark against it, thin edges glow.
  // Behind a closed deck the sun is only a paler patch.
  let toward = pow(max(dot(d, sun), 0.0), 6.0) * (1.0 - 0.7 * overcast);
  col *= 1.0 - 0.45 * toward * smoothstep(0.3, 1.0, fill) * look.light.w;
  col += look.light.rgb * strength * toward * (1.0 - fill) * fill * 2.5;

  // The further off, the more air between: they pale into the sky behind.
  let haze = 1.0 - exp(-far / CLOUD_FAR * 1.6);
  col = mix(col, c, haze * 0.75);
  return mix(c, col, fill * up);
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
  // The nearer the ground (the further below the horizon), the less air between.
  let thin = haze * mix(1.0, 0.25, smoothstep(0.0, 0.25, top - elevation));
  return mix(c, mix(land * depth, air, thin), cover);
}

fn sky_toward(d: vec3f) -> vec3f {
  return sky_seen(d);
}

// The sky and what lies round the horizon along `d`; in the rain, if it rains.
fn sky_seen(d: vec3f) -> vec3f {
  var c = dry_sky_seen(d);
  //<clouds>
  let rain = sky_rain();
  if (rain > 0.0) {
    c = in_rain(c, d, rain);
  }
  //</clouds>
  return c;
}

// How hard it rains: 0 dry to 1 a downpour (3D).
fn sky_rain() -> f32 {
  return look.bird.w;
}

// What is seen along `d` as `c`, through the rain. The ground is wet:
// darker and duller, and toward the horizon it gives back a little of the
// sky, as wet roads and roofs do, the city's most. And the rain hangs a grey
// veil over what is far, thickest along the horizon, where the most of it
// lies between. Falling snow hides more than rain.
fn in_rain(c: vec3f, d: vec3f, rain: f32) -> vec3f {
  var w = c;
  let below = smoothstep(0.0, -0.04, d.y) * rain * (1.0 - winter()); // (snow wets nothing)
  if (below > 0.0) {
    w = mix(w, vec3f(luminance(w)), 0.18 * below) * (1.0 - 0.2 * below);
    let paved = select(0.12, 0.3, horizon() == CITY);
    let grazing = pow(clamp(1.0 + d.y, 0.0, 1.0), 10.0);
    w = mix(w, look.sky_horizon.rgb, paved * grazing * below);
  }
  let veil = eased(mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.3) * 0.94);
  return mix(w, veil, rain * mix(0.55, 0.75, winter()) * exp(-abs(d.y) * mix(9.0, 6.0, winter())));
}

// The rain landing on water, at `p` (eye heights) over a pixel `foot` wide:
// each drop throws up a little splash where it lands, then a ring spreads
// out from it and fades. x: how much ring is here, 0 to 1; y: how much
// splash. Two scatterings of drops, one finer, more of them the harder it
// rains. Too small to see apart, further off, the rings roughen the water
// evenly, what they average to, and the splashes are white flecks a pixel or
// so across that come and go: so many drops land in each that one always
// shows somewhere, which is how rain on water looks from high up.
const SPLASH_CELL = 0.014; // eye heights between drops, the coarser scattering
fn rain_splash(p: vec2f, foot: f32) -> vec2f {
  let rain = sky_rain();
  if (rain <= 0.0) {
    return vec2f(0.0);
  }
  let t = look.ray_y.w;
  var ring = 0.0;
  var splash = 0.0;
  var far = 0.0;
  for (var k = 0; k < 2; k++) {
    let cell = SPLASH_CELL * select(1.0, 0.55, k == 1);
    let near = smoothstep(cell * 0.35, cell * 0.1, foot);
    let q = p / cell + vec2f(17.3, 5.1) * f32(k);
    let id = floor(q);
    let seed = id + vec2f(31.7, 11.3) * f32(k);
    // One drop to a cell, at its own spot and time; in a light rain most cells stay still.
    let falls = step(hash2(seed + vec2f(7.7, 2.9)), 0.35 + 0.65 * rain);
    let at = vec2f(hash2(seed), hash2(seed + vec2f(3.1, 8.7))) * 0.5 + 0.25;
    let age = fract(t * (0.9 + 0.5 * hash2(seed + vec2f(5.5, 1.3))) + hash2(seed + vec2f(9.1, 4.2)));
    let r = length(fract(q) - at);
    let width = 0.035 + 0.05 * age;
    let edge = (r - 0.04 - 0.42 * age) / width;
    ring += near * falls * exp(-edge * edge) * (1.0 - age) * (1.0 - age);
    splash += near * falls * smoothstep(0.08, 0.0, age) * smoothstep(0.07, 0.02, r);
    far += (1.0 - near) * (0.35 + 0.65 * rain) * 0.1;
  }
  // The flecks: laid out in cells about three pixels across, at the nearest
  // two sizes in steps of two, blended, so they keep their size on screen
  // and grow no grid as the view moves.
  let fine_cell = SPLASH_CELL * 0.55;
  let level = max(log2(foot * 3.0 / fine_cell), 0.0);
  let shown = smoothstep(0.0, 1.0, log2(foot * 3.0 / fine_cell) + 1.0); // none where the splashes show as they are
  var fleck = 0.0;
  for (var k = 0; k < 2; k++) {
    let l = floor(level) + f32(k);
    let weight = select(fract(level), 1.0 - fract(level), k == 0);
    let q = p / (fine_cell * exp2(l)) + vec2f(4.3, 9.7) * l;
    let id = floor(q);
    let flash = floor(t * 7.0 + 13.0 * hash2(id + vec2f(l, 2.2)));
    let seed = id + vec2f(flash * 0.37, flash * 1.91 + l);
    let on = step(hash2(seed), 0.16 * (0.35 + 0.65 * rain));
    let spot = vec2f(hash2(seed + vec2f(1.3, 6.1)), hash2(seed + vec2f(8.2, 0.4))) * 0.6 + 0.2;
    fleck += weight * on * smoothstep(0.36, 0.12, length(fract(q) - spot));
  }
  splash += shown * fleck * 1.3;
  return vec2f(min(ring + far, 1.0), min(splash, 1.0)) * rain;
}

// Water `c` with the rain landing on it at `p` over a pixel `foot` wide: the
// rings, tilted up, mirror the sky higher up and break up what the water
// mirrors; the splashes are white.
fn rained_on(c: vec3f, p: vec2f, foot: f32) -> vec3f {
  let s = rain_splash(p, foot);
  if (s.x + s.y <= 0.0) {
    return c;
  }
  let lit = look.light.rgb * look.light.w * max(look.sun.y, 0.0) * 0.4 + mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.5) * 0.7;
  let sky = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.4);
  let w = mix(c, sky, s.x * 0.55);
  return mix(w, lit, s.y);
}

// --- Cumuli (Falcon 3D): a fair-weather cloud atop each thermal, where the
// rising air cools and its moisture condenses. Each is a few round puffs
// on one flat base, the middle one towering as the cloud grows; seen from
// below the base is grey, the sides lit as the sun falls on them. Unlike
// the deck's clouds, painted on the sky far off, they hang over a place,
// so the bird can fly to the one it sees and find the thermal under it.

// The puffs of a cloud, in its widths: xyz from the middle of its base (y
// up), w how wide. The last two are its tower, which rises as it grows.
const PUFFS = array<vec4f, 7>(
  vec4f(0.0, 0.2, 0.0, 0.5),
  vec4f(0.5, 0.1, 0.16, 0.36),
  vec4f(-0.46, 0.12, -0.14, 0.4),
  vec4f(0.14, 0.08, -0.46, 0.34),
  vec4f(-0.16, 0.1, 0.46, 0.35),
  vec4f(0.1, 0.55, 0.04, 0.36),
  vec4f(-0.1, 0.82, -0.04, 0.25),
);

fn with_cumuli(c: vec3f, d: vec3f) -> vec3f {
  let count = u32(look.cumulus_base.y + 0.5);
  if (count == 0u || d.y <= 0.002) {
    return c;
  }
  let eye = vec3f(look.eye_sea.x, look.eye_sea.z, look.eye_sea.y);
  let base = look.cumulus_base.x;
  let to_base = (base - eye.y) / d.y;
  if (to_base <= 0.0) {
    return c;
  }
  let sun = look.sun.xyz;
  let moon = look.ray_x.w > 0.5;
  let strength = look.light.w * select(1.0, 0.35, moon);
  let ambient = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.45);
  var out = c;
  for (var i = 0u; i < min(count, 5u); i++) {
    let k = look.cumulus[i];
    if (k.w <= 0.01) {
      continue;
    }
    let mid = vec3f(k.x, base, k.y);
    let r = k.z;
    // Too far off this way to touch it: skip its puffs.
    let along = dot(mid - eye, d);
    if (along <= 0.0 || length(mid - eye - d * along) > r * 1.7) {
      continue;
    }
    let turn = f32(i) * 2.4;
    let cs = vec2f(cos(turn), sin(turn));
    let seed = vec2f(f32(i) * 7.3, f32(i) * 3.1);
    var cover = 0.0;
    var shade = 0.0;
    var weight = 0.0;
    for (var j = 0; j < 7; j++) {
      let pf = PUFFS[j];
      // It swells as it grows; the tower rises last.
      let grow = select(mix(0.55, 1.0, k.w), smoothstep(0.3, 1.0, k.w), j >= 5);
      let pr = pf.w * r * grow;
      if (pr <= 0.0) {
        continue;
      }
      let centre = mid + vec3f(pf.x * cs.x - pf.z * cs.y, pf.y * grow, pf.x * cs.y + pf.z * cs.x) * r;
      let b = dot(centre - eye, d);
      if (b <= 0.0) {
        continue;
      }
      let closest = eye + d * b;
      let m = length(closest - centre);
      if (m >= pr * 1.2) {
        continue;
      }
      // Nothing under the flat base: a ray that leaves the puff below it misses.
      let sq = sqrt(max(pr * pr - m * m, 0.0));
      let leave = b + sq;
      if (leave <= to_base) {
        continue;
      }
      // Its rim eaten into by billows and wisps.
      let q = (closest.xz + vec2f(closest.y * 0.7, -closest.y * 0.5)) / pr;
      let n = 0.6 * noise(q * 2.2 + seed) + 0.4 * noise(q * 5.1 + seed.yx);
      let edge = 1.0 - m / pr + 0.5 * (n - 0.5);
      let a = smoothstep(0.0, 0.28, edge) * smoothstep(0.0, 0.08 * pr, leave - to_base);
      if (a <= 0.0) {
        continue;
      }
      // Where the ray meets it: lit on the sun's side, and white at the
      // top, grey toward the base, in the shade of the cloud above.
      let surface = max(b - sq * 0.8, to_base);
      let at = eye + d * surface;
      let normal = normalize(at - centre);
      let lit = clamp(dot(normal, sun) * 0.5 + 0.5, 0.0, 1.0);
      let high = smoothstep(-0.05, 0.9, (at.y - base) / r);
      shade += mix(0.25, 1.0, high) * mix(0.45, 1.0, lit) * (0.85 + 0.3 * n) * a;
      weight += a;
      cover = 1.0 - (1.0 - cover) * (1.0 - a);
    }
    if (weight <= 0.0) {
      continue;
    }
    let sh = clamp(shade / weight, 0.0, 1.0);
    let col = ambient * mix(0.8, 0.5, sh) + look.light.rgb * strength * (0.12 + 0.95 * sh);
    // Far off, it pales into the sky behind.
    let haze = 1.0 - exp(-along / 60.0);
    out = mix(out, mix(col, c, haze * 0.6), cover * smoothstep(0.0, 0.3, k.w));
  }
  return out;
}

fn dry_sky_seen(d: vec3f) -> vec3f {
  let waves_over = look.cumulus_base.w > 0.5;
  if (waves_over && d.y < 0.0) {
    // The waves cover it, all but a sliver along the horizon.
    return horizon_air(d, 0.003);
  }
  var c = open_sky(d, true);
  //<clouds>
  c = clouds_over(c, d);
  c = with_cumuli(c, d);
  //</clouds>
  c = eased(c);
  //<land>
  let elevation = asin(clamp(d.y, -1.0, 1.0));
  let kind = horizon();
  // Where the hills and valleys underneath are met (from low among them, also
  // above the horizon).
  var ray = LandRay(false, 0.0, ReliefHit(false, 0.0, Ground(0.0, M_GROUND, vec2f(0.0), 0.0, 0), vec3f(0.0)));
  if (kind == NO_HORIZON) {
    return c;
  }
  if (kind == HILLS || kind == MOUNTAINS) {
    ray = land_ray(d, kind == HILLS);
    seen_at = select(select(0.0, eye_height() / max(-d.y, 1e-4), d.y < -0.001), ray.t, ray.found);
  }
  if (!ray.found && elevation > select(select(0.1, 0.2, kind == CITY), 0.32, kind == MOUNTAINS)) {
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
  let day = full_day();
  let land = mix(mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.6) * 0.32, LAND_BY_DAY, day) + look.light.rgb * look.light.w * 0.12 * facing;
  // The air between, lit as the sky just above the horizon.
  let air = horizon_air(d, 0.06);
  if (kind == SEA && waves_over) {
    return c;
  }
  if (kind == SEA) {
    // The sea fades into the sky right at the horizon, so they meet in a haze.
    return sea(c, d, elevation, horizon_air(d, 0.003));
  }
  if (kind == CITY) {
    c = over_ridge(c, land, air, elevation, az, 0, 0.004, 0.012, 0.55);
    c = over_city(c, land, air, elevation, az, 1, 0.4, day);
    c = over_oldtown(c, land, air, elevation, az, day);
    return city_ground(c, land, air, d, elevation, day);
  }
  // The haze is a little darker than the sky behind, so even the farthest range shows.
  let farm = kind != MOUNTAINS;
  let mist = mix(air, mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.7), mix(select(0.45, 0.4, farm), 0.22, day)) * select(0.94, 0.96, farm);
  return countryside(c, land, mist, d, elevation, az, day, farm, ray);
  //</land>
}

// All there is of the land or the sea on a device that can't compile the rest
// (see LIGHTER in flock.ts): one colour below the horizon, paling toward it.
fn plain_land(c: vec3f, d: vec3f) -> vec3f {
  let kind = horizon();
  if (kind == NO_HORIZON) {
    return c;
  }
  let sky = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.6);
  let near = select(mix(sky * mix(0.32, 0.6, winter()), mix(LAND_BY_DAY, LYING_SNOW * 0.8, winter()), full_day()), sky * vec3f(0.4, 0.5, 0.55), kind == SEA);
  let below = mix(near, eased(look.sky_horizon.rgb), 0.7 * exp(min(d.y, 0.0) * 12.0));
  return mix(c, below, smoothstep(0.002, -0.002, d.y));
}

// How far the eye has left the landing page's viewpoint, in the middle and 1
// eye height up, for which the layers of land_from_home are composed: 0
// there, 1 a little way off.
fn roaming() -> f32 {
  let e = look.eye_sea.xyz;
  return smoothstep(0.05, 0.6, length(vec3f(e.xy * 0.5, (e.z - 1.0) * 2.0)));
}

// How far it is day, over the land: 0 at night and with the sun down, to 1.
fn full_day() -> f32 {
  return select(look.light.w, 0.0, look.ray_x.w > 0.5) * smoothstep(0.0, mix(0.5, 0.3, winter()), look.sun.y);
}

// How much of the land's own shape and colours shows, over the plain colour
// it takes from the sky: all by day, most of it with the sun low or just
// down, about half by moonlight.
fn land_shows(day: f32) -> f32 {
  return max(day, select(0.8, 0.5, look.ray_x.w > 0.5));
}

// The sunlight (or moonlight) the land is lit with, going as the sun sets.
fn land_light(day: f32) -> vec3f {
  let low = look.light.w * smoothstep(-0.02, 0.12, look.sun.y) * select(0.8, 0.3, look.ray_x.w > 0.5);
  return look.light.rgb * mix(low, 1.0, day);
}

// How brightly the sky lights a slope with normal `n`: by day about evenly;
// with the sun low, or just down, the glow is on its side, so a slope that
// faces it stands out from one that faces away.
fn sky_side(n: vec3f, day: f32) -> f32 {
  let glow = normalize(vec3f(look.sun.x, 0.0, look.sun.z) + vec3f(1e-4, 0.0, 0.0));
  return mix(1.0 + 0.85 * dot(n, glow), 1.0, day);
}

// Range or hill `n` round the horizon, the farthest first: its foot from the
// middle and how much higher its crest (radians), how much of the air lies
// before it, and how far off it is. The hills' air is a little thicker in the
// open (see open_country).
fn range_layout(n: i32, farm: bool, open: bool) -> vec4f {
  if (farm) {
    switch (n) {
      case 0: { return vec4f(0.012, 0.045, select(0.76, 0.8, open), 220.0); }
      case 1: { return vec4f(0.002, 0.055, select(0.56, 0.62, open), 90.0); }
      case 2: { return vec4f(-0.015, 0.06, select(0.34, 0.38, open), 45.0); }
      default: { return vec4f(-0.04, 0.065, select(0.17, 0.23, open), 25.0); }
    }
  }
  if (n >= 4) {
    return vec4f(-0.05, 0.05, 0.03, RANGE_DIST * 0.0625); // the nearest, a dark wooded foreground
  }
  return vec4f(RANGE_BASE[n], RANGE_RISE[n], RANGE_HAZE[n], RANGE_DIST / f32(1 << u32(n)));
}

// How the land is laid out along a line of sight: which ranges or hills are
// drawn, `first` up to `end`, and of each its crest (-1, not yet worked out),
// how much of it shows over the ground, and the elevation and azimuth it is
// drawn at; `ground`, how much of the ground shows, and `lost`, how far that
// has gone over into the haze.
struct Layout {
  first: i32,
  end: i32,
  crest: array<f32, 5>,
  stands: array<f32, 5>,
  es: array<f32, 5>,
  azs: array<f32, 5>,
  ground: f32,
  lost: f32,
}

// The land for an eye flying over it, at any height: the ground runs on
// unbroken to the foot of each range, and shows between them, since from high
// up you look down on what lies there. Each range stands on it, `far` off, and
// its lower slopes go over into it. It stands there in the world, on a circle
// round the middle, so the eye moves toward it and away from it. Only the far
// ranges stand (the first NEAR_RANGE): the nearer ones of land_from_home would
// be walls crossing the ground, ringed round the middle as seen from above,
// and the ground with its own hills takes their place. A range keeps its height however high the eye
// climbs (one that sank would rise out of nowhere on the way down), and over
// its crest the ground runs on beyond it.
const NEAR_RANGE = 2;
fn open_country(d: vec3f, elevation: f32, farm: bool, ray: LandRay) -> Layout {
  let eye = look.eye_sea.xyz;
  let way = d.xz / max(length(d.xz), 1e-4);
  let along = dot(eye.xy, way);
  let farthest = select(FARTHEST, 0, farm);
  var out: Layout;
  out.first = farthest;
  out.end = NEAR_RANGE;
  for (var n = 0; n < 5; n++) {
    out.crest[n] = -1.0;
    out.stands[n] = 1.0;
  }
  var bare = ray.found; // whether the ground shows
  if (ray.found) {
    out.first = 3; // its hills stand before all the ranges
  }
  for (var n = NEAR_RANGE - 1; n >= out.first; n--) {
    let range = range_layout(n, farm, true);
    let far = range.w;
    // Where the line of sight comes to it, and how high above the ground.
    let to = -along + sqrt(max(along * along + far * far - dot(eye.xy, eye.xy), 0.0));
    let at = eye.xy + way * to;
    let height = eye.z + elevation * to;
    // The elevation and the azimuth it would be seen at from the landing page's viewpoint.
    let e = (height - 1.0) / far;
    let az = atan2(at.x, at.y);
    out.es[n] = e;
    out.azs[n] = az;
    let spurs = 0.6 + 0.8 * around(az, 40.0, 171.0 + f32(n)); // the slopes come down lower here, less there
    let stands = smoothstep(0.0, select(0.035, 0.02, farm) * far * spurs, height);
    out.stands[n] = stands;
    if (stands <= 0.0) {
      out.first = n + 1;
      bare = true;
      break;
    }
    var crest: f32;
    if (farm) {
      crest = ridge(az, n);
    } else {
      crest = range_crest(e, az, n, range.x, range.y);
    }
    out.crest[n] = crest;
    if (stands >= 1.0 && e < range.x + range.y * crest - RIDGE_EDGE) {
      out.first = n;
      break;
    }
  }
  // Behind the foot of the farthest range the ground runs on, not the sky:
  // as far as the horizon, and above that only where the range itself stands
  // before the sky. So too where the eye looks down past over its crest.
  let range = range_layout(farthest, farm, true);
  let crest = out.crest[farthest];
  let e = out.es[farthest];
  let top = range.x + range.y * max(crest, 0.0);
  let to_farthest = out.first == farthest;
  if (bare || (to_farthest && (out.stands[farthest] < 1.0 || e > top - RIDGE_EDGE))) {
    var ground = select(smoothstep(PIXEL_ANGLE, -PIXEL_ANGLE, elevation), 1.0, ray.found);
    if (to_farthest && crest >= 0.0) {
      ground = max(ground, smoothstep(top + RIDGE_EDGE, top - RIDGE_EDGE, e));
    }
    out.ground = ground;
    // Far off, its fields are too small to make out: it goes over into the haze.
    let off = eye.z / max(-elevation, 1e-4);
    // Not where a hill or a wood stands in the way: the line of sight to its
    // top may run level, but it is near, and has its own air already.
    let far = range_layout(0, farm, true).w;
    out.lost = select(smoothstep(0.7 * far, 6.0 * far, off), 0.0, ray.found);
  }
  out.first = min(out.first, out.end);
  return out;
}

// The land as composed for the landing page's viewpoint: range behind range or
// ridge behind ridge, each nearer one darker, mist in the valleys between, and
// the valley floor before them all.
fn land_from_home(d: vec3f, elevation: f32, az: f32, farm: bool, ray: LandRay) -> Layout {
  var out: Layout;
  out.end = select(5, 4, farm);
  out.first = select(FARTHEST, 0, farm);
  out.ground = 1.0;
  for (var n = 0; n < 5; n++) {
    out.crest[n] = -1.0;
    out.stands[n] = 1.0;
    // Each as seen from the eye's own height (see lift).
    out.es[n] = elevation - lift(range_layout(n, farm, false).w);
    out.azs[n] = az;
  }
  if (home_land(ray, d, az) || elevation < valley_edge(-0.06, az) + lift(VALLEY_DIST) - VALLEY_EDGE) {
    out.first = out.end;
    return out;
  }
  // Where a nearer one stands solid, those behind it don't show: start from
  // the nearest one that hides the rest. (Each crest is worked out once: here,
  // then to draw it and those in front.)
  for (var n = out.end - 1; n >= 1; n--) {
    let range = range_layout(n, farm, false);
    let e = out.es[n];
    var crest: f32;
    if (farm) {
      crest = ridge(az, n);
    } else {
      crest = range_crest(e, az, n, range.x, range.y);
    }
    out.crest[n] = crest;
    if (e < range.x + range.y * crest - RIDGE_EDGE) {
      out.first = n;
      break;
    }
  }
  return out;
}

// Hills or mountains. Away from the landing page's own viewpoint the land is
// laid out afresh (see open_country); on the way there, one turns into the
// other. Whichever it is, the ground, a hill and a range are each drawn from
// one place in here, by going round these loops, and the fields of the ground
// and of the hills are painted in one place too, between finding where the line
// of sight meets either and lighting it: Direct3D's compilers copy a
// function out wherever it is called, these are the longest there are, and
// from a dozen places they took a PC minutes and gigabytes to compile.
fn countryside(c0: vec3f, land: vec3f, mist: vec3f, d: vec3f, elevation: f32, az: f32, day: f32, farm: bool, ray: LandRay) -> vec3f {
  let away = roaming();
  var seen = c0;
  for (var pass_at = select(1, 0, away > 0.0); pass_at < select(2, 1, away >= 1.0); pass_at++) {
    let open = pass_at == 0;
    var plan: Layout;
    if (open) {
      plan = open_country(d, elevation, farm, ray);
    } else {
      plan = land_from_home(d, elevation, az, farm, ray);
    }
    var c = c0;
    // In the open the ground lies behind the ranges, else before them.
    let count = plan.end - plan.first + 1;
    for (var k = 0; k < count; k++) {
      let on_floor = k == select(count - 1, 0, open);
      let n = select(plan.first + k - select(0, 1, open), 0, on_floor);
      let stands = select(plan.stands[n], plan.ground, on_floor);
      if (stands <= 0.0) {
        continue;
      }
      let range = range_layout(n, farm, open);
      var floor_at: FloorSpot;
      var hill_at: HillSpot;
      var fields: FieldSpot;
      if (on_floor) {
        floor_at = floor_spot(d, elevation, az, select(-0.06, 0.0, open), farm, ray, open);
        fields = floor_at.fields;
      } else if (farm) {
        hill_at = hill_spot(c, land, mist, plan.es[n], plan.azs[n], n, range.x, range.y, range.z, range.w, day);
        fields = hill_at.fields;
      }
      var painted = vec4f(0.0, 0.0, 0.0, 1.0);
      if (fields.seen) {
        painted = farmland(fields.p, fields.fp, fields.woods, fields.trees, fields.away);
      }
      var over: vec3f;
      if (on_floor) {
        over = mix(valley_floor(c, land * select(0.6, 1.0, farm), mist, d, day, farm, ray, open, floor_at, painted), mist, plan.lost);
      } else if (farm) {
        over = over_hills(land, mist, plan.es[n], plan.azs[n], n, range.z, day, hill_at, painted);
      } else {
        over = over_range(c, land * select(1.0, 0.6, n == 4), mist, d, plan.es[n], plan.azs[n], n, range.x, range.y, range.z, day, plan.crest[n]);
      }
      c = mix(c, over, stands);
    }
    seen = select(mix(c, seen, away), c, open || away <= 0.0);
  }
  return seen;
}

// The landscapes are painted far to near, each layer over the ones behind.
// Below a layer's crest (its ground, not counting the trees along it, which
// only stand higher) it covers them wholly, so they need not be worked out
// at all: the picture is the same, and the land filling the view costs one
// layer or two a pixel, not five or six.

// Range `n`'s crest (range_height) at `az`, where it can reach up to
// `elevation`; where it can't, 0, as good as any height there: nothing of it
// shows, and it stands solid nowhere.
fn range_crest(elevation: f32, az: f32, n: i32, base: f32, rise: f32) -> f32 {
  if (!range_reaches(elevation, n, base, rise)) {
    return 0.0;
  }
  return range_height(az, n);
}

// Whether range `n` can reach up to `elevation` anywhere round the horizon:
// its crest (range_shape) is at most 1.1 of its rise, and the conifers on the
// near ranges stand up to about 0.03 over it. Above that the sky shows, and
// the range need not be worked out at all.
fn range_reaches(elevation: f32, n: i32, base: f32, rise: f32) -> bool {
  return elevation < base + rise * 1.1 + RIDGE_EDGE + select(0.0, 0.035, n >= 3);
}

// The elevation the valley floor starts below, and how soft its edge is.
const VALLEY_EDGE = 0.003;
fn valley_edge(edge_at: f32, az: f32) -> f32 {
  return edge_at + 0.012 * sin(3.0 * az + 1.3) + 0.006 * sin(11.0 * az + 0.4);
}

// The horizons (look.ahead.w).
const HILLS = 0;
const SEA = 1;
const MOUNTAINS = 2;
const CITY = 3;
const NOTHING = 4; // also the canyon, which draws its own land
const NO_HORIZON = 4;
const FLAT = 5; // none at all: the 2D sky, when it is compiled for that alone
// Where the sky is compiled for one horizon, its number stands in place of each
// call, and the compiler leaves out the others, long to compile (see drawCode in flock.ts).
fn horizon() -> i32 {
  return i32(look.ahead.w + 0.5);
}

fn hash1(x: f32) -> f32 {
  return fract(sin(x * 127.1 + 311.7) * 43758.5453);
}

// Mountains: range behind range, as seen through the air. The far ones are
// the tall ones, bare rock with snow on their heights; the near ones lower
// and wooded, their crests toothed with conifers. No two are alike: some
// stretches stand steep, more are broad massifs with rounded shoulders, and
// the crest sags into saddles between them. By day their faces take the sun
// or lie in shade, spurs running down from each peak and broadening as they
// go, gullies between; the further away, the more the haze flattens them
// toward its own pale colour. Toward dusk and at night they are silhouettes.
const ROCK = vec3f(0.6, 0.56, 0.5);
const SNOW = vec3f(0.95, 0.96, 1.0);
const FOREST = vec3f(0.11, 0.18, 0.08);
const FOREST_FLOOR = vec3f(0.115, 0.105, 0.06); // needles and moss under the conifers
const MEADOW = vec3f(0.29, 0.31, 0.13);

// How far autumn has come, 0 in summer to 1 when the leaves have turned.
// Its colours, here and below, are sampled from dated photographs taken from
// the air and from the hills (see docs/ideas-world-and-predators.md,
// section 3), darkened as far as the summer ones are.
fn autumn() -> f32 {
  return look.rain_lean.z;
}

// How much of spring there is, 0 in summer to 1 about the first of May, when
// the leaves are fresh and the orchards in blossom. Its colours are taken from
// dated photographs as autumn's are.
fn spring() -> f32 {
  return look.rain_lean.w;
}

// How far winter has come, 0 to 1 when the broad-leaved trees are bare, the
// land lies under snow and the lakes are frozen; what rains, snows.
fn winter() -> f32 {
  return look.season.x;
}

// How much snow lies on the trees: while it snows even bare twigs and an oak's
// dead leaves are white with it; under a clear sky most has blown or melted off.
fn laden() -> f32 {
  return winter() * smoothstep(0.0, 0.6, sky_rain());
}

// The light that snow lying all round throws up at what stands on it, on a side
// with normal `n`: the most from below, some on every side, as it comes through
// between the twigs. `sun_here`, how much sun gets through the clouds there.
// Without it, whatever is turned from the sun is black against the snow.
fn snow_light(n: vec3f, day: f32, sun_here: f32) -> vec3f {
  if (winter() <= 0.0) {
    return vec3f(0.0);
  }
  let snow = LYING_SNOW * (land_light(day) * 1.1 * ground_facing(vec3f(0.0, 1.0, 0.0)) * sun_here + ground_ambient());
  return snow * (0.55 - 0.3 * n.y) * winter();
}

// The glare of sunlit snow, to add to it: dazzling toward the sun, a little
// all round, and near the eye single crystals that flash. Only where the sun
// itself shines: none in a shadow (`open`, as the land's shade) nor under
// cloud (`sun_here`, see sun_through), so an overcast sky leaves snow matt.
// `c`, the ground's colour there, tells how much of it is snow.
fn snow_glare(c: vec3f, n: vec3f, d: vec3f, p: vec2f, fp: f32, open: f32, sun_here: f32) -> vec3f {
  let snowy = smoothstep(0.55, 0.76, min(c.r, min(c.g, c.b))) * winter();
  let shining = select(look.light.w, 0.0, look.ray_x.w > 0.5) * smoothstep(0.0, 0.08, look.sun.y) * smoothstep(0.8, 1.0, sun_here) * smoothstep(0.7, 1.0, open);
  if (snowy * shining <= 0.0) {
    return vec3f(0.0);
  }
  let toward = max(dot(reflect(d, n), look.sun.xyz), 0.0);
  let t2 = toward * toward;
  let t8 = t2 * t2 * t2 * t2;
  var bright = (0.14 + 0.3 * across_from_sun(normalize(vec3f(d.x, 0.0, d.z) + vec3f(1e-5, 0.0, 0.0)))) * max(dot(n, look.sun.xyz) + 0.4, 0.0) + 0.16 * t2 * t2 + 0.4 * t8 * t8;
  // (Each crystal flashes from its own direction, so they twinkle as the eye moves.)
  let near = smoothstep(0.004, 0.0015, fp);
  if (near > 0.0) {
    let cell = floor(p * 170.0);
    let flash = fract(ihash(cell, 311u) + dot(d, vec3f(3.1, 5.3, 4.1)));
    bright += near * step(0.988, flash) * step(length(fract(p * 170.0) - 0.5), 0.35) * (0.25 + 0.75 * t2);
  }
  return look.light.rgb * bright * snowy * shining;
}

// The same on the ranges along the horizon, to add over their haze (`thick`),
// which the glare comes through. Across from the sun their faces are fully
// lit (`sunlit`) and throw its light back at the eye; those toward the sun
// turn their shaded side to it, and don't shine.
fn far_glare(c: vec3f, n: vec3f, d: vec3f, sunlit: f32, sun_here: f32, thick: f32) -> vec3f {
  let across = -dot(normalize(d.xz + vec2f(1e-5, 0.0)), normalize(look.sun.xz + vec2f(1e-5, 0.0))); // 1 opposite the sun
  // (Only the faces turned most to it, so that spurs and gullies still show.)
  let lit = smoothstep(0.55, 1.0, sunlit) * smoothstep(-0.3, 0.6, across) * winter();
  if (lit <= 0.0) {
    return vec3f(0.0);
  }
  return snow_glare(c, n, d, vec2f(0.0), 1.0, 1.0, sun_here) * 1.3 * lit * (1.0 - 0.6 * thick);
}

// Hoarfrost on the trees, 0 to 1: white after a clear cold night, melting off as
// the sun climbs through the morning.
fn hoarfrost() -> f32 {
  if (winter() <= 0.0) {
    return 0.0;
  }
  // (-1 as the sun rises, 1 as it sets: see valley_mist.)
  let toward_set = dot(normalize(look.sun.xz + vec2f(1e-5, 0.0)), vec2f(-0.5646, -0.8253));
  return winter() * smoothstep(0.15, -0.55, toward_set) * (1.0 - smoothstep(0.4, 0.8, sky_cover())) * (1.0 - laden());
}
const RIME = vec3f(0.7, 0.72, 0.77);
// On a crown it is a silvery grey, as twigs and shade show between: as white as
// the snow, a sunlit tree vanished before it and left its trunk standing.
const RIMED_CROWN = vec3f(0.375, 0.44, 0.475); // (bluer than it looks: morning sun is warm)
// Bare twigs, or in winter an oak's dry leaves, with the hoarfrost on them.
fn frosted(twigs: vec3f) -> vec3f {
  return mix(twigs, RIMED_CROWN, 0.85 * hoarfrost());
}
// How much lighter the frost makes crowns painted flat on the ground, which lack the
// bright faces that a standing one turns to the sun.
fn frosted_flat() -> f32 {
  return 1.0 + 0.7 * hoarfrost();
}
// (Thicker on the leaves: their russet, showing through a thin white, is pink.)
fn frosted_leaves(leaves: vec3f) -> vec3f {
  return mix(leaves, RIMED_CROWN, 0.92 * min(1.4 * hoarfrost(), 1.0));
}

// Fresh snow on the ground: not as white as SNOW, or its drifts and the light
// on them could not be told apart.
const LYING_SNOW = vec3f(0.8, 0.82, 0.87);

// The ground `c` at `p` under winter's snow, lying as `deep` as it does there: at
// 1 it covers everything, below that what is under it shows between the drifts.
fn lay_snow(c: vec3f, p: vec2f, fp: f32, deep: f32) -> vec3f {
  let much = mix(deep, 1.0, 0.75 * laden()) * winter(); // (as it falls it covers nearly all)
  if (much <= 0.0) {
    return c;
  }
  let drifts = 0.7 * fine(noise(p * 0.9 + vec2f(3.7, 5.3)), 1.1, fp) + 0.3 * fine(noise(p * 13.0 + vec2f(1.1, 8.6)), 0.077, fp);
  let lies = clamp(much + (1.0 - much) * min(4.0 * much, 1.0) * 1.5 * (drifts - 0.5), 0.0, 1.0);
  // Tufts and clods stand out of it, thick where the wind has thinned it and
  // hardly any in the drifts; the snow itself is packed, blown and shaded unevenly.
  var poking = 0.0;
  if (fp < 0.05 && much > 0.8) {
    let thin = smoothstep(0.6, 0.3, drifts);
    let tufts = 0.6 * fine(noise(p * 85.0 + vec2f(6.4, 2.9)), 0.012, fp) + 0.4 * fine(noise(p.yx * vec2f(310.0, 190.0)), 0.004, fp);
    poking = smoothstep(0.8 - 0.22 * thin, 0.98 - 0.22 * thin, tufts) * (0.4 + 0.5 * thin) * (1.0 - laden());
    poking = mix(poking, 0.07 * thin, smoothstep(0.006, 0.03, fp)) * smoothstep(0.05, 0.03, fp);
  }
  let tone = 0.9 + 0.14 * smoothstep(0.2, 0.75, drifts);
  return mix(c, LYING_SNOW * mix(vec3f(tone * 0.98, tone * 0.99, tone), vec3f(tone), drifts), lies * (1.0 - poking));
}

// Mountain grass in the sun: green in summer, tawny in autumn, the more so
// the higher (`high`, 0 to 1); in spring fresh low down, and on high still
// dull where the snow has just gone.
fn meadow_green(high: f32) -> vec3f {
  let green = mix(MEADOW, mix(vec3f(0.24, 0.33, 0.11), vec3f(0.34, 0.34, 0.18), high), spring());
  return mix(green, vec3f(0.46, 0.37, 0.15), max(autumn(), winter()) * mix(0.9, 0.95, high));
}

fn hash2(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}

// Value noise that repeats every `period` in x, so it closes round the horizon.
fn pnoise(p: vec2f, period: f32) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let x0 = i.x - period * floor(i.x / period);
  let x1 = x0 + 1.0 - period * step(period - 1.5, x0);
  return mix(
    mix(hash2(vec2f(x0, i.y)), hash2(vec2f(x1, i.y)), u.x),
    mix(hash2(vec2f(x0, i.y + 1.0)), hash2(vec2f(x1, i.y + 1.0)), u.x),
    u.y,
  );
}

// The same noise on open ground, which doesn't wrap, read from a table: the
// ground near the eye asks for it hundreds of times a pixel. Each texel holds
// the four corners of its cell, so one read is enough. (The table repeats
// every NOISE_SIDE cells, too far apart to be seen.)
const NOISE_SIDE = 512;

// What the table holds at the corner `i`. hash2 takes the sine of large
// numbers, which each graphics chip rounds in its own way; where the hills and
// valleys are read from (LAID, see swells) it is worked out in whole numbers,
// so that the same hills stand on every device, and none over the eye.
const LAID = vec2f(64.0, 192.0);

fn laid(i: vec2f) -> f32 {
  if (any(i < vec2f(LAID.x)) || any(i >= vec2f(LAID.y))) {
    return hash2(i);
  }
  let n = (u32(i.x) + 256u * u32(i.y)) * 747796405u + 2891336453u;
  let w = ((n >> ((n >> 28u) + 4u)) ^ n) * 277803737u;
  return f32(((w >> 22u) ^ w) >> 8u) / 16777216.0;
}
@group(0) @binding(19) var noise_baked: texture_storage_2d<rgba16float, write>;
@group(0) @binding(20) var noise_table: texture_2d<f32>;

@compute @workgroup_size(8, 8)
fn bake_noise(@builtin(global_invocation_id) id: vec3u) {
  // Its middle at the origin, where the hash is most accurate.
  let at = vec2i(id.xy);
  let i = vec2f(select(at, at - NOISE_SIDE, at >= vec2i(NOISE_SIDE / 2)));
  // (The last cell joins the first, or fine textures would have a crease where it repeats.)
  let next = select(i + 1.0, vec2f(f32(-NOISE_SIDE / 2)), i + 1.0 >= vec2f(f32(NOISE_SIDE / 2)));
  textureStore(noise_baked, at, vec4f(laid(i), laid(vec2f(next.x, i.y)), laid(vec2f(i.x, next.y)), laid(next)));
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  let c = textureLoad(noise_table, vec2i(i) & vec2i(NOISE_SIDE - 1), 0);
  let across = mix(c.xz, c.yw, u.x);
  return mix(across.x, across.y, u.y);
}

// The same noise (x), and its slope along x and y (yz).
fn noise_slope(p: vec2f) -> vec3f {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  let du = 6.0 * f * (1.0 - f);
  let c = textureLoad(noise_table, vec2i(i) & vec2i(NOISE_SIDE - 1), 0);
  let k = c.x - c.y - c.z + c.w;
  return vec3f(c.x + (c.y - c.x) * u.x + (c.z - c.x) * u.y + k * u.x * u.y, du * (vec2f(c.y - c.x, c.z - c.x) + k * u.yx));
}

// The ripples on a lake at `p`, seen from `dist`: which way the water slopes there,
// both ways, and (z) the spread of the slopes too fine to see. A light wind
// ruffles it in patches and leaves it nearly smooth between them.
fn lake_ripples(p: vec2f, fp: f32, dist: f32) -> vec3f {
  let t = look.ray_y.w;
  let wind = 0.25 + 0.75 * smoothstep(0.35, 0.65, noise(p * vec2f(0.35, 0.8) + vec2f(0.02 * t, 5.0)));
  var slope = vec2f(0.0);
  var unseen = 0.0;
  // (Each layer turned its own way, or they show as a weave.)
  var q = vec2f(0.8 * p.x + 0.6 * p.y, 0.8 * p.y - 0.6 * p.x) * 9.0;
  var turn = vec2f(0.8, 0.6);
  var steep = 0.05;
  for (var i = 0; i < 2; i++) {
    let shows = smoothstep(0.9, 0.25, fp * select(9.0, 26.0, i == 1));
    unseen += steep * steep * 0.3 * (1.0 - shows);
    if (shows > 0.0) {
      let s = noise_slope(q + vec2f(0.5, 0.9) * t * (1.0 + f32(i))).yz * steep * shows;
      slope += vec2f(turn.x * s.x - turn.y * s.y, turn.y * s.x + turn.x * s.y);
    }
    q = vec2f(0.28 * p.x - 0.96 * p.y, 0.96 * p.x + 0.28 * p.y) * 26.0;
    turn = vec2f(0.28, -0.96);
    steep = 0.04;
  }
  return vec3f(slope * wind, unseen * wind * wind);
}

// Glints far off, as short bright dashes, 1 on average (see sea()): `rel`, which way on
// the level, `down`, how far below it, as a share of the line of sight.
fn glint_dashes(rel: vec2f, down: f32, t: f32) -> f32 {
  // A whole number of them round the horizon, so the rows close up.
  let dashes_round = round(6.2831853 / (PIXEL_ANGLE * 6.0));
  let dash_at = vec2f((atan2(rel.y, rel.x) / 6.2831853 + 0.5) * dashes_round, asin(min(down, 1.0)) / (PIXEL_ANGLE * 1.4));
  let dash_cell = floor(dash_at);
  let dash_id = hash2(dash_cell);
  let dash_len = 0.35 + 0.6 * hash2(dash_cell + vec2f(5.3, 1.1));
  // Each set somewhere along its cell, not in its middle, so they fall in no
  // grid, and some brighter than others.
  let dash_mid = 0.5 + (hash2(dash_cell + vec2f(8.1, 3.6)) - 0.5) * (1.0 - dash_len);
  let dash_shape = smoothstep(dash_len * 0.5, dash_len * 0.5 - 0.15, abs(fract(dash_at.x) - dash_mid));
  let twinkle = smoothstep(0.55, 1.0, sin(t * (2.0 + 6.0 * dash_id) + 6.2831853 * hash2(dash_cell + vec2f(2.9, 7.7))));
  let bright = 0.25 + 1.5 * pow(hash2(dash_cell + vec2f(4.4, 9.2)), 2.0); // (mean 0.75)
  return dash_shape * twinkle * bright / (0.107 * 0.75); // (their mean, so on average the same light)
}

// The sun on a lake whose ripples are `waves`, as on the sea (see sea()).
fn lake_glints(d: vec3f, waves: vec3f, sunshine: f32) -> vec3f {
  if (look.sun.y <= 0.0) {
    return vec3f(0.0);
  }
  let between = normalize(look.sun.xyz - d);
  let miss = vec2f(-between.x, -between.z) / max(between.y, 0.05) - waves.xy;
  let spread = 0.0006 + waves.z;
  let catches = 0.02 + 0.98 * pow(1.0 - clamp(dot(between, -d), 0.0, 1.0), 5.0);
  let smooth_path = 6.0 * exp(-dot(miss, miss) / (2.0 * spread)) / spread * catches / (4.0 * max(-d.y, 0.05));
  // (Of single glints, not one white column.)
  let glint = 2.5 * (1.0 - exp(-smooth_path * mix(0.12, 0.5 * glint_dashes(d.xz, max(-d.y, 0.0005), look.ray_y.w), 0.85) / 2.5));
  return look.light.rgb * look.light.w * glint * (1.0 - smoothstep(0.6, 1.0, sky_cover())) * smoothstep(0.7, 1.0, sunshine);
}

// Noise along the horizon, `cells` (a whole number) of it round, so it closes up.
fn around(az: f32, cells: f32, seed: f32) -> f32 {
  return pnoise(vec2f(az / 6.2831853 * cells, seed), cells);
}

// Smooth maximum: the saddle between two peaks is rounded, not a notch.
fn smax(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}

// How steep the mountains of range `n` stand along this stretch, 0 to 1.
fn range_steep(az: f32, n: i32) -> f32 {
  // (The high ranges are steep all along, or they would look like great domes.)
  return mix(select(select(0.0, 0.35, n == 2), 0.6, n <= 1), 1.0, smoothstep(0.25, 0.75, around(az, 5.0, 3.1 + f32(n) * 7.0)));
}

// Range `n`'s crest, 0 to about 1, at azimuth `az`: a row of peaks, one to
// each of a whole number of stretches round the horizon, each its own height,
// breadth and shape (a rounded dome, a straight-sided pyramid, now and then
// a horn with hollowed flanks), on a lower ridge that joins them, roughened
// along its length. With `blur` (radians) it is as if smoothed that wide: how
// the faces run below the crest, the spurs broadening as they go down and the
// small notches and towers smoothing out.
fn range_shape(az: f32, n: i32, blur: f32) -> f32 {
  let k = f32(n);
  let forested = n >= 3;
  let cells = 15.0 + 6.0 * k;
  let cell = 6.2831853 / cells; // radians
  let x = az / cell;
  let steep = range_steep(az, n);
  let rugged = smoothstep(0.2, 0.8, around(az, 4.0, 9.7 + k * 5.0));
  // The ridge joining the peaks, its waves smoothed out by the blur.
  let sag = (around(az, 9.0, 1.3 + k * 4.0) - 0.5) * exp(-pow(blur / (6.2831853 / 9.0) * 2.0, 2.0));
  var h = select(0.21 + 0.18 * sag, 0.4 + 0.2 * sag, forested);
  let b = min(blur / cell, 1.6);
  for (var o = -3; o <= 3; o++) {
    let t = floor(x) + f32(o);
    let id = t - cells * floor(t / cells) + k * 101.0;
    let at = t + 0.5 + (hash1(id) - 0.5) * 0.6;
    let tall = select(0.3 + 0.7 * pow(hash1(id + 0.13), 0.7), 0.55 + 0.45 * hash1(id + 0.13), forested);
    // in cells either side; the taller a peak, the broader its foot
    let wide = select(mix(1.45, 0.75, steep) * (0.75 + 0.45 * hash1(id + 0.29)), 1.4 + 0.5 * hash1(id + 0.29), forested) * (0.8 + 0.25 * tall);
    let pointed = select(pow(hash1(id + 0.47), 2.0) * steep * select(0.4, 0.7, n <= 1), 0.0, forested);
    // Most rounded only on top, some broad domes; one flank often steeper.
    let round_top = select(pow(hash1(id + 0.61), 2.0) * (1.0 - steep), 0.8, forested);
    let lean = select((hash1(id + 0.83) - 0.5) * 0.6, 0.0, forested);
    let span = sqrt(wide * wide + b * b);
    let tip = 0.06 * wide + 0.5 * b;
    let dx = (x - at) * select(1.0 + lean, 1.0 - lean, x < at);
    let u = min(sqrt(dx * dx + tip * tip) / span, 1.0);
    let dome = 1.0 - u * u;
    let horn = (1.0 - u) * (1.0 - u);
    let pyramid = (1.0 - u) * (1.0 + 0.6 * u);
    h = smax(h, tall * mix(mix(pyramid, dome, round_top), horn, pointed), 0.1);
  }
  // Notches, shoulders and small towers along the crest, finer and finer,
  // each kept only while it is wider than the blur and than a pixel.
  var detail = 0.0;
  var amp = select(mix(select(0.06, 0.11, n <= 1), select(0.13, 0.17, n <= 1), rugged), 0.02, forested);
  var f = cells * 3.0;
  let fuzz = max(blur, PIXEL_ANGLE * 1.5);
  for (var o = 0; o < 5; o++) {
    let wave = 6.2831853 / f;
    let keep = exp(-pow(fuzz / wave * 2.0, 2.0));
    if (keep < 0.002) {
      break; // this and all finer: smoothed away
    }
    detail += amp * keep * (around(az, f, 17.0 + k * 3.0 + f32(o) * 5.3) - 0.5);
    f *= 2.0;
    amp *= 0.5;
  }
  return clamp(h + detail * 2.0 * smoothstep(0.1, 0.5, h), 0.0, 1.1);
}

// range_shape(az + es) - range_shape(az - es), the two worked out together:
// each peak's size and shape counted once for both.
fn range_slope(az: f32, es: f32, n: i32, blur: f32) -> f32 {
  let k = f32(n);
  let forested = n >= 3;
  let cells = 15.0 + 6.0 * k;
  let cell = 6.2831853 / cells;
  let a = vec2f(az + es, az - es);
  let x = a / cell;
  let steep = vec2f(range_steep(a.x, n), range_steep(a.y, n));
  let rugged = smoothstep(vec2f(0.2), vec2f(0.8), vec2f(around(a.x, 4.0, 9.7 + k * 5.0), around(a.y, 4.0, 9.7 + k * 5.0)));
  let smooth_sag = exp(-pow(blur / (6.2831853 / 9.0) * 2.0, 2.0));
  let sag = (vec2f(around(a.x, 9.0, 1.3 + k * 4.0), around(a.y, 9.0, 1.3 + k * 4.0)) - 0.5) * smooth_sag;
  var h = select(0.21 + 0.18 * sag, 0.4 + 0.2 * sag, forested);
  let b = min(blur / cell, 1.6);
  // the peaks round either point: those round both, counted once
  let lo = floor(x.y) - 3.0;
  let count = i32(floor(x.x) + 3.0 - lo);
  for (var o = 0; o <= count; o++) {
    let t = lo + f32(o);
    let id = t - cells * floor(t / cells) + k * 101.0;
    let at = t + 0.5 + (hash1(id) - 0.5) * 0.6;
    let tall = select(0.3 + 0.7 * pow(hash1(id + 0.13), 0.7), 0.55 + 0.45 * hash1(id + 0.13), forested);
    let r29 = hash1(id + 0.29);
    let r47 = hash1(id + 0.47);
    let r61 = hash1(id + 0.61);
    let lean = select((hash1(id + 0.83) - 0.5) * 0.6, 0.0, forested);
    for (var p = 0; p < 2; p++) {
      let xp = x[p];
      let sp = steep[p];
      let wide = select(mix(1.45, 0.75, sp) * (0.75 + 0.45 * r29), 1.4 + 0.5 * r29, forested) * (0.8 + 0.25 * tall);
      let pointed = select(pow(r47, 2.0) * sp * select(0.4, 0.7, n <= 1), 0.0, forested);
      let round_top = select(pow(r61, 2.0) * (1.0 - sp), 0.8, forested);
      let span = sqrt(wide * wide + b * b);
      let tip = 0.06 * wide + 0.5 * b;
      let dx = (xp - at) * select(1.0 + lean, 1.0 - lean, xp < at);
      let u = min(sqrt(dx * dx + tip * tip) / span, 1.0);
      let dome = 1.0 - u * u;
      let horn = (1.0 - u) * (1.0 - u);
      let pyramid = (1.0 - u) * (1.0 + 0.6 * u);
      h[p] = smax(h[p], tall * mix(mix(pyramid, dome, round_top), horn, pointed), 0.1);
    }
  }
  var detail = vec2f(0.0);
  var amp = select(mix(vec2f(select(0.06, 0.11, n <= 1)), vec2f(select(0.13, 0.17, n <= 1)), rugged), vec2f(0.02), forested);
  var f = cells * 3.0;
  let fuzz = max(blur, PIXEL_ANGLE * 1.5);
  for (var o = 0; o < 5; o++) {
    let wave = 6.2831853 / f;
    let keep = exp(-pow(fuzz / wave * 2.0, 2.0));
    if (keep < 0.002) {
      break;
    }
    let seed = 17.0 + k * 3.0 + f32(o) * 5.3;
    detail += amp * keep * (vec2f(around(a.x, f, seed), around(a.y, f, seed)) - 0.5);
    f *= 2.0;
    amp *= 0.5;
  }
  let shaped = clamp(h + detail * 2.0 * smoothstep(vec2f(0.1), vec2f(0.5), h), vec2f(0.0), vec2f(1.1));
  return shaped.x - shaped.y;
}

// Range `n`'s crest, sharp, as range_shape draws it. The ranges never
// change, so their crests are worked out once (bake_crests) at CREST_SAMPLES
// azimuths round the horizon, several to the finest notch range_shape keeps,
// and read between them here: they are a good share of a mountain sky's work
// and many birds' fog.
fn range_height(az: f32, n: i32) -> f32 {
  let u = fract(az / 6.2831853 + 0.5) * f32(CREST_SAMPLES);
  let i = min(u32(u), CREST_SAMPLES - 1u);
  let base = u32(n) * CREST_SAMPLES;
  return mix(crest_at(base + i), crest_at(base + (i + 1u) % CREST_SAMPLES), u - f32(i));
}

// The conifers along wooded range `n`'s crest, how far they stand above it:
fn conifers(az: f32, n: i32) -> f32 {
  let k = f32(n);
  // Along the crest, standing out of the forest's mass: spaced,
  // sized and leaning a little at random, some overlapping, some missing,
  // taller in some stretches than others.
  let trees = select(1796.0, 898.0, n == 4); // a whole number round the horizon
  let w = 6.2831853 / trees;
  let at = (az + 3.14159265) / w; // counted from behind, so the row closes up
  let way = vec2f(sin(az), cos(az));
  let stretch = 0.55 + 0.9 * noise(way * 9.0 + vec2f(k * 13.0, 0.0));
  var crown = w * 0.5 * (0.8 + 0.4 * noise(way * 60.0 + vec2f(0.0, k * 5.0))); // the mass
  for (var o = -1; o <= 1; o++) {
    let t = floor(at) + f32(o);
    let id = t - trees * floor(t / trees) + k * 3001.0;
    let centre = t + 0.5 + (hash1(id) - 0.5) * 0.9;
    let half = 0.4 + 0.45 * hash1(id + 0.37);
    let tall = (0.9 + 2.0 * pow(hash1(id + 0.71), 1.5)) * stretch * step(0.15, hash1(id + 0.53));
    let x = abs(at - centre) / half;
    crown = max(crown, w * tall * (1.0 - x));
  }
  return crown;
}

const CREST_SAMPLES = 32768u;
@group(0) @binding(16) var<storage, read> crests: array<f32>; // CREST_SAMPLES to each range, nearest last
@group(0) @binding(17) var<storage, read_write> crests_baked: array<f32>; // the same, to fill

@compute @workgroup_size(64)
fn bake_crests(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= CREST_SAMPLES * 5u) {
    return;
  }
  let az = (f32(id.x % CREST_SAMPLES) / f32(CREST_SAMPLES) - 0.5) * 6.2831853;
  crests_baked[id.x] = range_shape(az, i32(id.x / CREST_SAMPLES), 0.0);
}

// The lie of the land under where a raptor flies, for the wind that blows up
// its slopes (see updraught.ts), worked out once: over the mountains, then
// over the hills, LIE_SIDE points a side, LIE_HALF eye heights either way; and
// after these the mountains' bare ground, to keep the raptor above it.
const LIE_SIDE = 416u;
const LIE_HALF = 26.0;
@group(0) @binding(18) var<storage, read_write> lie_baked: array<f32>;

@compute @workgroup_size(64)
fn bake_lie(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= LIE_SIDE * LIE_SIDE * 3u) {
    return;
  }
  let layer = id.x / (LIE_SIDE * LIE_SIDE);
  let farm = layer == 1u;
  let k = id.x % (LIE_SIDE * LIE_SIDE);
  let at = (vec2f(f32(k % LIE_SIDE), f32(k / LIE_SIDE)) / f32(LIE_SIDE - 1u) * 2.0 - 1.0) * LIE_HALF;
  // A wood turns the wind up as a rise does.
  let wood = select(0.0, 0.3 * smoothstep(0.4, 0.58, fir_stands(at)), layer == 0u);
  lie_baked[id.x] = land_height(at, farm) + wood;
}

// What stands on the hills high enough to hide a goshawk coming at birds on
// the ground (Falcon 3D's feeding flock): the hedges' and thickets' bushes,
// the woods and the lone trees, how high over the ground in eye heights,
// COVER_SIDE points a side, COVER_HALF eye heights either way. As shrub_made,
// wood_made and lone_tree_made place them, but rounder.
const COVER_SIDE = 512u;
const COVER_HALF = 10.0;

@compute @workgroup_size(64)
fn bake_cover(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= COVER_SIDE * COVER_SIDE) {
    return;
  }
  let p = (vec2f(f32(id.x % COVER_SIDE), f32(id.x / COVER_SIDE)) / f32(COVER_SIDE - 1u) * 2.0 - 1.0) * COVER_HALF;
  let dry = basin(p) > lake_level(true) + 0.02;
  var top = 0.0;
  if (dry) {
    let f = field_at(p);
    let clear = off_lane(f.lane);
    var hedge = 0.0;
    if (f.edge < 0.1) {
      let width = hedge_wide(p);
      hedge = sqrt(smoothstep(width, width * 0.35, f.edge)) * hedge_stands(p) * clear;
    }
    let stands = wood_stands(p);
    let wooded = sqrt(smoothstep(0.575, 0.625, stands));
    let scrub = field_scrub(p, f, stands, wooded, 0.0, clear);
    top = bushes_up(max(hedge, 1.2 * scrub), 0.75) * hedge_grown(p);
    if (wooded * clear > 0.3) {
      top = 0.16;
    }
    let cell = floor(p * 2.5);
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let c = cell + vec2f(f32(i), f32(j));
        if (hash2(c + 41.0) >= 0.049) {
          continue;
        }
        let at = lone_fir_place(c);
        let wide = (0.13 + 0.1 * hash2(c + 5.0)) / 2.5;
        if (length(p - at) < wide && basin(at) > lake_level(true) + 0.03 && off_lane(lane_at(at)) > 0.9) {
          top = max(top, 0.19 * (0.8 + 0.45 * hash2(c + 23.0)));
        }
      }
    }
    // (Orchards and vineyards hide no goshawk, but no flock comes down in them:
    // below 0, see Updraught.plantedAt.)
    let pick = hash2(f.cell + 61.0); // (as farmland)
    if (top <= 0.0 && (is_orchard(pick) || pick >= 0.9)) {
      top = -1.0;
    }
  }
  lie_baked[id.x] = top;
}

// How high the land lies, roughly: worked out once at NOISE_SIDE points a side
// over LAND_HALF eye heights either way, where all of it is level again, and
// evened out in between. Each texel holds the four points about it. They lie
// below the noise in its texture, the mountains first, then the hills. It is
// off by less than LAND_OFF, so it can tell what is well over the ground, or
// under it, without working out the height itself.
const LAND_HALF = 45.0;
const LAND_OFF = 0.065;
const HILLS_OFF = 0.02; // (the Hills, which are gentler: found 0.012 off at the most)
@group(0) @binding(24) var<storage, read_write> near_baked: array<vec2u>;

@compute @workgroup_size(64)
fn bake_near(@builtin(global_invocation_id) id: vec3u) {
  let side = u32(NOISE_SIDE);
  let farm = id.x >= side * side;
  let k = id.x % (side * side);
  let at = vec2f(f32(k % side), f32(k / side));
  let grid = 2.0 * LAND_HALF / f32(NOISE_SIDE);
  var h: vec4f;
  if (id.x >= 2 * side * side) { // (last, the heights of the hedges' bushes: see hedge_bushes)
    for (var i = 0; i < 4; i++) {
      h[i] = bushes_at((at + vec2f(f32(i & 1), f32(i >> 1u))) * (BUSHES_ROUND / f32(NOISE_SIDE)), vec2f(0.0), 1.0, false).x;
    }
    near_baked[id.x] = vec2u(pack2x16float(h.xy), pack2x16float(h.zw));
    return;
  }
  for (var i = 0; i < 4; i++) {
    h[i] = land_height((at + vec2f(f32(i & 1), f32(i >> 1u))) * grid - LAND_HALF, farm);
  }
  near_baked[id.x] = vec2u(pack2x16float(h.xy), pack2x16float(h.zw));
}

fn land_near(p: vec2f, farm: bool) -> f32 {
  let q = clamp((p + LAND_HALF) * (f32(NOISE_SIDE) / (2.0 * LAND_HALF)), vec2f(0.0), vec2f(f32(NOISE_SIDE) - 0.01));
  let i = vec2i(q);
  let f = q - vec2f(i);
  let c = textureLoad(noise_table, i + vec2i(0, select(NOISE_SIDE, 2 * NOISE_SIDE, farm)), 0);
  let across = mix(c.xz, c.yw, f.x);
  return mix(across.x, across.y, f.y);
}

// The hills' own shadows: for each point of that grid how high the shadow of
// the land toward the sun reaches there. Worked out as the sun moves or the land
// changes, a band of rows at each frame (see Flock.bakeShade), and looked up in
// the last rows of the noise's texture.
const SHADE_ROW = ROAD_ROW + 1 + FIELD_ROWS + NOISE_SIDE;
@compute @workgroup_size(64)
fn bake_shade(@builtin(global_invocation_id) id: vec3u) {
  let side = u32(NOISE_SIDE);
  let row = id.x / side; // of the band
  let at = vec2f(f32(id.x % side), f32(row + u32(look.season.z)));
  let farm = horizon() != MOUNTAINS;
  let grid = 2.0 * LAND_HALF / f32(NOISE_SIDE);
  let way = toward_sun();
  let climb = max(look.sun.y, 0.02) / max(length(look.sun.xz), 1e-3);
  var h: vec4f;
  for (var i = 0; i < 4; i++) {
    let p = (at + vec2f(f32(i & 1), f32(i >> 1u))) * grid - LAND_HALF;
    var top = -2.0;
    var s = 0.25;
    for (var k = 0; k < 48; k++) {
      if (s * climb > land_top(farm) + 0.3) {
        break;
      }
      top = max(top, land_near(p + way * s, farm) - s * climb);
      s += max(0.17, 0.08 * s);
    }
    // The ranges' too, which stand beyond: only those drawn (see open_country),
    // or a range not to be seen lays its shadow on the ground in a great arc.
    if (!farm) {
      for (var n = FARTHEST; n < NEAR_RANGE; n++) {
        let far = RANGE_DIST * exp2(-f32(n));
        let along = dot(p, way);
        let inside = along * along + far * far - dot(p, p);
        let to = -along + sqrt(max(inside, 0.0));
        if (inside > 0.0 && to > 0.0) {
          let at = p + way * to;
          let crest = RANGE_BASE[n] + RANGE_RISE[n] * range_height(atan2(at.x, at.y), n);
          top = max(top, 1.0 + crest * far - to * climb);
        }
      }
    }
    h[i] = top;
  }
  near_baked[id.x] = vec2u(pack2x16float(h.xy), pack2x16float(h.zw));
}

// The shrubs round about the eye (see shrub_made): the table goes along with it
// and holds each square at its place modulo the table's side.
@compute @workgroup_size(64)
fn bake_shrubs(@builtin(global_invocation_id) id: vec3u) {
  let side = u32(NOISE_SIDE);
  let at = vec2f(f32(id.x % side), f32(id.x / side + u32(look.season.w)));
  let first = floor(shrub_among(look.eye_sea.xy)) - f32(NOISE_SIDE) / 2.0;
  let away = at - first;
  let c = first + away - f32(NOISE_SIDE) * floor(away / f32(NOISE_SIDE));
  let made = shrub_made(c, horizon() != MOUNTAINS);
  near_baked[id.x] = vec2u(pack2x16float(made.xy), pack2x16float(made.zw));
}

// How much of the sun the hills leave at `p`, `h` high: 0 in the shadow of one, to 1.
// (Not in the shallowest of it, where the rough heights can't tell; softer the
// further the shadow falls.)
fn hill_sun(p: vec2f, h: f32) -> f32 {
  if (look.season.y < 0.5 || look.sun.y <= 0.0) {
    return 1.0;
  }
  let q = clamp((p + LAND_HALF) * (f32(NOISE_SIDE) / (2.0 * LAND_HALF)), vec2f(0.0), vec2f(f32(NOISE_SIDE) - 0.01));
  let i = vec2i(q);
  let f = q - vec2f(i);
  let c = textureLoad(noise_table, i + vec2i(0, SHADE_ROW), 0);
  let across = mix(c.xz, c.yw, f.x);
  return smoothstep(0.11, 0.015, mix(across.x, across.y, f.y) - h);
}

// The trees, worked out once at the start and looked up: whether one stands in
// a place depends on the water, the height and the woods about it, too much
// to work out for every ray that passes. Each texel is one place, two numbers
// or four (see below), under the rough heights in the noise's texture: first
// the places of the mountains' stands (STAND_GRID), in four squares of
// NOISE_SIDE; then the plots of the lone trees, 0.4 eye heights across, of the
// mountains and of the hills. No tree stands further out than they reach, some
// 51 eye heights from the middle.
const PLOTS = 128; // of lone trees, from the middle to the edge

@compute @workgroup_size(64)
fn bake_trees(@builtin(global_invocation_id) id: vec3u) {
  let side = u32(NOISE_SIDE);
  let at = vec2i(i32(id.x % side), i32(id.x / side));
  var tree: vec4f;
  if (at.y < 4 * NOISE_SIDE) {
    let square = at.y / NOISE_SIDE;
    tree = stand_made(vec2f(vec2i(at.x, at.y % NOISE_SIDE) - NOISE_SIDE * vec2i(1 - (square & 1), 1 - (square >> 1u))));
  } else if (at.y >= 4 * NOISE_SIDE + 2 * PLOTS + FIELD_ROWS) {
    // (And last the trees of the hills' woods.)
    tree = wood_made(vec2f(vec2i(at.x, at.y - 4 * NOISE_SIDE - 2 * PLOTS - FIELD_ROWS) - NOISE_SIDE / 2));
  } else if (at.y >= 4 * NOISE_SIDE + 2 * PLOTS) {
    // (After the trees, though they lie below the roads: which way the fields' rows run.)
    let k = at.x + (at.y - 4 * NOISE_SIDE - 2 * PLOTS) * NOISE_SIDE;
    tree = vec4f(field_rows_made(vec2f(vec2i(k % ROWS_SIDE, k / ROWS_SIDE) - ROWS_FROM)), 0.0, 0.0);
  } else {
    let farm = at.x >= 2 * PLOTS;
    let cell = vec2f(vec2i(at.x % (2 * PLOTS), at.y - 4 * NOISE_SIDE) - PLOTS);
    if (farm) {
      tree = lone_tree_made(cell);
    } else {
      let f = lone_fir_made(cell);
      tree = vec4f(land_height(f.at, false), f.tall, f32(f.kind), f.lean);
    }
  }
  near_baked[id.x] = vec2u(pack2x16float(tree.xy), pack2x16float(tree.zw));
}

// Where each plot's lone fir stands, to the last bit: read back, for the trees
// to be solid (see solid.ts).
@compute @workgroup_size(64)
fn bake_spots(@builtin(global_invocation_id) id: vec3u) {
  let cell = vec2f(vec2i(i32(id.x) % (2 * PLOTS), i32(id.x) / (2 * PLOTS)) - PLOTS);
  near_baked[id.x] = bitcast<vec2u>(lone_fir_place(cell));
}

// The tree at the place `c` of the mountains' stands: how high the ground
// lies, how tall it is (0, no tree), its kind and its lean; without a tree,
// last how far the nearest stand is.
fn stand_made(c: vec2f) -> vec4f {
  let place = ihash(c, 71u);
  let at = stand_place(c) * STAND_GRID;
  let b = basin(at);
  let level = lake_level(false);
  if (b < level + 0.006) {
    return vec4f(0.0, 0.0, 0.0, stands_away(c)); // in the lake
  }
  let h = basin_height(at, false, b);
  let a = alp(at, h);
  let wooded = sqrt(smoothstep(0.48, 0.545, fir_stands_about(at, a, b - level)));
  if (wooded < 0.25) {
    return vec4f(0.0, 0.0, 0.0, stands_away(c));
  }
  if (place >= stand_density(a)) {
    return vec4f(0.0);
  }
  let kind = alpine_kind(c, a);
  return vec4f(h, stand_tall(ihash(c, 29u), kind, a) * wooded, f32(kind), alpine_lean(c, a));
}
// Where no stand grows: how many places away the nearest is at least, for a
// ray to go on by.
fn stands_away(c: vec2f) -> f32 {
  var clear = 12.0;
  for (var j = -6; j <= 6; j++) {
    for (var i = -6; i <= 6; i++) {
      let away = vec2f(f32(i), f32(j)) * 2.0;
      if (fir_stands((c + 0.5 + away) * STAND_GRID) > 0.43) {
        clear = min(clear, max(abs(away.x), abs(away.y)) - 2.0);
      }
    }
  }
  return max(clear, 0.0);
}
fn stand_tree(c: vec2f) -> vec4f {
  let i = vec2i(c) + NOISE_SIDE;
  if (any(i < vec2i(0)) || any(i >= vec2i(2 * NOISE_SIDE))) {
    return vec4f(0.0);
  }
  let square = i / NOISE_SIDE;
  return textureLoad(noise_table, i % NOISE_SIDE + vec2i(0, (3 + square.x + 2 * square.y) * NOISE_SIDE), 0);
}

// The tree at the place `c` of the hills' woods, WOOD_GRID eye heights across:
// how high the ground lies, how tall it is (0, no tree) and its kind, the one
// whose colour wood_leaves gives the painted crowns there.
const WOOD_GRID = 0.175;
const FIELD_ROWS = 2; // (see field_rows)
fn wood_made(c: vec2f) -> vec4f {
  let at = stand_place(c) * WOOD_GRID;
  let b = basin(at);
  let lane = lane_at(at);
  let wooded = sqrt(smoothstep(0.575, 0.615, wood_stands(at))) * sqrt(smoothstep(0.015, 0.13, lane.off - lane.half));
  if (wooded < 0.3 || b < lake_level(true) + 0.03) {
    // No tree: how many places away the nearest wood is at least, for a ray to go on by.
    var clear = 12.0;
    for (var j = -6; j <= 6; j++) {
      for (var i = -6; i <= 6; i++) {
        let away = vec2f(f32(i), f32(j)) * 2.0;
        if (wood_stands(at + away * WOOD_GRID) > 0.545) {
          clear = min(clear, max(abs(away.x), abs(away.y)) - 2.0);
        }
      }
    }
    return vec4f(0.0, 0.0, 0.0, max(clear, 0.0));
  }
  let q = vec2f(0.8 * at.x - 0.6 * at.y, 0.6 * at.x + 0.8 * at.y);
  let lean = ihash(c, 53u) + 0.9 * (0.65 * noise(q * 0.31 + vec2f(8.0, 1.0)) + 0.35 * noise(q * 0.83) - 0.5);
  let chance = ihash(c, 67u);
  let light = select(select(TREE_BIRCH, 1, chance < 0.7), 2, chance < 0.4);
  let kind = select(select(light, TREE_BEECH, lean < 0.72), 0, lean < 0.36);
  // Taller within than at the edge, and some standing out over the others.
  let size = ihash(c, 29u);
  return vec4f(land_height(at, true), (0.135 + 0.075 * size * size + 0.02 * ihash(c, 37u)) * mix(0.65, 1.0, wooded), f32(kind), 0.0);
}
fn wood_tree(c: vec2f) -> vec4f {
  let i = vec2i(c) + NOISE_SIDE / 2;
  if (any(i < vec2i(0)) || any(i >= vec2i(NOISE_SIDE))) {
    return vec4f(0.0);
  }
  return textureLoad(noise_table, i + vec2i(0, ROAD_ROW + 1 + FIELD_ROWS), 0);
}

// The plot `cell` of the hills' lone trees: how high the ground lies where the
// tree would stand; whether it is dry there (1) or not (0), off the lanes, and
// on the bank of a lake where one of the trees of the banks stands.
fn lone_tree_made(cell: vec2f) -> vec4f {
  let at = lone_fir_place(cell);
  return vec4f(land_height(at, true), select(0.0, 1.0, basin(at) > lake_level(true) + 0.03), select(0.0, 1.0, off_lane(lane_at(at)) > 0.9), select(0.0, 1.0, bank_tree(hash2(cell + 41.0), at)));
}
fn lone_plot(cell: vec2f, farm: bool) -> vec4f {
  let i = vec2i(cell) + PLOTS;
  if (any(i < vec2i(0)) || any(i >= vec2i(2 * PLOTS))) {
    return vec4f(0.0);
  }
  return textureLoad(noise_table, i + vec2i(select(0, 2 * PLOTS, farm), 7 * NOISE_SIDE), 0);
}

// The gullies on a face, 0 in a gully's bed to 1 on the rib between two:
// ridged noise, longer than wide, detail finer than a pixel left out.
fn gullies(q: vec2f, period: f32, scale: f32) -> f32 {
  var h = 0.0;
  var a = 0.5;
  var p = q;
  var per = period;
  var px = PIXEL_ANGLE * scale;
  // (What is finer comes from the rock's picture: see rock_at.)
  for (var o = 0; o < 3; o++) {
    let keep = 1.0 - smoothstep(0.35, 1.0, px);
    h += a * mix(0.5, 1.0 - abs(2.0 * pnoise(p, per) - 1.0), keep);
    p = p * 2.0 + vec2f(0.0, 1.7);
    per *= 2.0;
    px *= 2.0;
    a *= 0.5;
  }
  return h / 0.875;
}

// The rock's picture (see rock.ts) at `p`, which it fills once from one whole
// number to the next, with pixels `px` wide: how the surface slopes (xy), how
// much it stands out (z) and how pale it is (w), these two from -0.5 to 0.5.
const CLIFF = 0; // a face, y up it
const STONES = 1; // loose, from above
@group(0) @binding(22) var rock_face: texture_2d_array<f32>;
fn rock_at(p: vec2f, layer: i32, px: f32) -> vec4f {
  let c = textureSampleLevel(rock_face, tree_sampler, p, layer, log2(max(px * 512.0, 1.0))) - 128.0 / 255.0;
  return c * vec4f(2.0, 2.0, 1.0, 1.0);
}

// Beech and birch among a far forest's conifers, once they have turned.
const FOREST_TURNED = vec3f(0.31, 0.21, 0.07);
const FOREST_GOLD = vec3f(0.5, 0.39, 0.12); // the larches among them
const FOREST_FRESH = vec3f(0.21, 0.32, 0.08); // and in spring
const FOREST_BARE = vec3f(0.2, 0.16, 0.13); // and in winter
const FAR_NEEDLES = vec3f(0.07, 0.115, 0.115); // the conifers in winter, from afar

// How far down the snow comes, as a share of where it ends in summer: the
// first of it falls on the high ranges in October, and in spring the
// winter's still lies there, a good way further down. In winter it lies
// right down to the valleys.
fn first_snow() -> f32 {
  return 1.0 - 0.35 * autumn() - 0.5 * spring() - 0.97 * winter();
}

// How much mist lies in the valleys between the ranges, 0 to 1: most at
// night and at dawn, burning off as the sun climbs through the morning, a
// little coming back as it sinks in the evening; under a grey sky it stays,
// and more so in rain.
fn valley_mist(day: f32) -> f32 {
  let sun = look.sun.xyz;
  // The sun goes round from opposite where it sets, at sunrise, to where
  // it sets (see sky.ts: SUNSET_AZIMUTH): -1 rising, +1 setting.
  let toward_set = dot(normalize(sun.xz + vec2f(1e-5, 0.0)), vec2f(-0.5646, -0.8253));
  let rising = smoothstep(0.3, -0.5, toward_set);
  let low = smoothstep(0.75, 0.25, sun.y);
  let by_day = 0.12 + 0.08 * autumn() + low * mix(0.35, 0.88, rising) * (1.0 - 0.6 * winter()); // (all day long the winter sun is low)
  // Thinner for an eye flying among it, which has more of it to look through.
  let clear = mix(0.7, by_day, day) * mix(1.0, 0.6, roaming());
  return mix(clear, 1.0, min(sky_cover() * 0.6 + sky_storm() * 0.4 + sky_rain() * 0.3, 1.0));
}

// How nearly the way `toward` (level) lies across from the sun, 0 to 1, where
// everything shows its lit side: none under cloud, nor by the moon.
fn across_from_sun(toward: vec3f) -> f32 {
  let across = -dot(toward.xz, normalize(look.sun.xz + vec2f(1e-4, 0.0)));
  let shining = select(look.light.w, 0.0, look.ray_x.w > 0.5) * smoothstep(-0.02, 0.1, look.sun.y);
  return smoothstep(-0.25, 0.85, across) * shining * (1.0 - smoothstep(0.35, 0.8, sky_cover()));
}

// How far what is seen is sunlit snow on a range, 0 to 1. It glitters, by single
// pixels of the screen, which are far finer than the land is drawn: see
// steady_show in steady.wgsl, told by far_code.
var<private> snow_shines: f32 = 0.0;

// Range `n` over `c`: `base` and `rise` in radians above the horizon, its foot
// and how much higher its crest; `haze`, how much of the air lies between.
fn over_range(c: vec3f, land: vec3f, mist: vec3f, d: vec3f, elevation: f32, az: f32, n: i32, base: f32, rise: f32, haze: f32, day: f32, known_crest: f32) -> vec3f {
  if (!range_reaches(elevation, n, base, rise)) {
    return c;
  }
  let k = f32(n);
  var crest = known_crest; // -1 if not yet worked out
  if (crest < 0.0) {
    crest = range_height(az, n);
  }
  let ground_top = base + rise * crest;
  var top = ground_top;
  let forested = n >= 3;
  if (forested) {
    top += conifers(az, n);
  }
  let cover = smoothstep(top + RIDGE_EDGE, top - RIDGE_EDGE, elevation);
  if (cover <= 0.0) {
    return c;
  }
  let depth_in = max(ground_top - elevation, 0.0);
  let down = depth_in / rise; // how far down the face, in crest heights
  // Below the horizon the face passes for level ground seen from above, but
  // not where the ground itself shows (open_country).
  let as_ground = smoothstep(0.0, 0.03, -elevation) * (1.0 - roaming());
  let range_dist = RANGE_DIST * pow(0.5, k);
  let alt = elevation * range_dist; // eye heights above the ground out there
  let toward = vec3f(sin(az), 0.0, cos(az));
  // Mist in the valley in front: lying level, thickest low down and thinning
  // upward to a top that rises and falls along the valley, so the spurs
  // stand out of it; not a band following the crest's outline.
  let above_foot = (elevation - base) / rise; // in crest heights
  // How much of it there is follows the hour and the weather (valley_mist):
  // more mist lies deeper as well as thicker.
  let amount = valley_mist(day);
  let mist_top = (mix(0.2, 0.5, around(az, 5.0, 91.0 + k)) + 0.08 * (around(az, 37.0, 93.0 + k) - 0.5)) * mix(0.4, 1.1, amount);
  let valley = smoothstep(mist_top + 0.15, mist_top - 0.2, above_foot) * amount * select(1.0, 0.0, n == 4);
  // Across from the sun the air throws little light at the eye, and the ranges
  // stand clear in it, their whole lit side turned to you (`away`); toward the sun they fade into it.
  let away = across_from_sun(toward);
  let clear = haze * (1.0 - 0.68 * away);
  let thick = mix(clear, clear + (1.0 - clear) * 0.22, valley);
  if (!RELIEF) {
    return mix(c, land, cover); // (for the glare, which only asks whether the sun stands behind it)
  }

  // The lie of its faces: below each peak a spur running down, broadening as
  // it goes, so each side of it faces its own way; under each saddle a hollow.
  let blur = depth_in * 0.9;
  let es = max(blur * 0.3, 0.003);
  let lat = clamp(range_slope(az, es, n, blur) / (2.0 * es) * rise, -2.0, 2.0);
  // Gullies over that, running down the fall line, slanting off the spurs.
  let period = 20.0 * round(6.0 * (1.0 + (4.0 - k) * 0.6));
  let scale = period / 6.2831853;
  // (Slanted only a little: more folds them into rings round the peaks.)
  var q = vec2f(az * scale + clamp(lat, -1.2, 1.2) * depth_in * scale * 0.55, depth_in * scale * 0.5);
  q.x += 1.2 * (pnoise(vec2f(q.x * 0.35, q.y * 0.5 + 3.0), period * 0.35) - 0.5);
  let e = 0.12;
  let g0 = gullies(q, period, scale);
  let gx = (gullies(q + vec2f(e, 0.0), period, scale) - g0) / e;
  let gy = (gullies(q + vec2f(0.0, e), period, scale) - g0) / e;
  let steep = range_steep(az, n);
  let relief = select(1.6, 0.3, forested);
  // Ledges, joints and flutes, at half strength (from so far off the spurs and hollows are seen, the beds only here and there), less of them on the gentler ground below; the
  // beds lie level, tipping a little with the spurs. (Closed round the horizon: the period is so many times twenty.)
  var stone = vec4f(0.0);
  if (!forested) {
    let px = PIXEL_ANGLE * scale / 20.0;
    let on_face = vec2f(q.x + 7.0 * k, elevation * scale + 0.25 * lat * depth_in * scale + 5.0 * k) / 20.0;
    stone = (0.4 * rock_at(on_face, CLIFF, px) + rock_at(on_face * vec2f(5.0, 4.0) + 0.3 * lat, CLIFF, px * 4.0)) * mix(1.0, 0.45, smoothstep(0.2, 0.9, down)) * 0.5;
  }
  let side = lat + gx * 0.4 * relief + 1.5 * stone.x;
  // Steep high up, easing toward the foot; steeper where the range is.
  let up = mix(0.3, 0.9, smoothstep(0.05, 1.0, down)) * mix(1.3, 0.7, steep) - gy * 0.1 * relief - 1.5 * stone.y;
  let aside = vec3f(cos(az), 0.0, -sin(az));
  // Far below the horizon you look down on level ground.
  let level = select(0.0, smoothstep(0.0, 0.08, -elevation), n == 4);
  let normal = normalize(mix(-toward - aside * side + vec3f(0.0, max(up, 0.05), 0.0), vec3f(0.0, 1.0, 0.0), level));
  // The faces are lit as a little less steep than drawn: the ledges, spurs
  // and slabs over them catch the sun from above even when it is behind.
  // (Less so across from it, where each spur is to have a lit and a shaded side.)
  let faces = normalize(normal + vec3f(0.0, 0.45 - 0.35 * away, 0.0));
  // (With the sun high every face gets much the same of it: there what turns
  // to it and what turns away is set further apart, or noon looks flat.)
  let noon = mix(0.45, 1.0, smoothstep(0.4, 0.8, look.sun.y)) * away * select(1.0, 0.0, forested);
  let plain_sun = max(dot(faces, look.sun.xyz), 0.0);
  let sunlit = mix(plain_sun, 1.45 * smoothstep(0.32, 0.95, plain_sun), noon);
  // How level the ground is here, its ledges and joints left out: what grows on it doesn't follow those.
  let up_all = up + 1.5 * stone.y;
  let side_all = side - 1.5 * stone.x;
  let flat = mix(max(up_all, 0.05) / sqrt(1.0 + side_all * side_all + up_all * up_all), 1.0, level);
  let channel = 1.0 - smoothstep(0.3, 0.55, g0); // in a gully's bed

  // The rock: grey or pale limestone, warm granite, dark slate, by stretches;
  // in some, laid in beds that show as bands across the faces.
  let tone = smoothstep(0.2, 0.8, around(az, 3.0, 21.0 + k * 2.0));
  var rock = mix(vec3f(0.31, 0.3, 0.285), vec3f(0.5, 0.48, 0.445), tone) * (1.0 - 0.3 * winter());
  rock = mix(rock, rock * vec3f(1.1, 0.93, 0.78), smoothstep(0.55, 0.85, around(az, 4.0, 27.0 + k * 3.0)));
  let bedded = smoothstep(0.45, 0.8, around(az, 3.0, 61.0 + k)) * (1.0 - smoothstep(0.3, 1.0, PIXEL_ANGLE * scale * 6.0));
  rock *= (0.85 + 0.3 * g0) * max(1.0 + (0.7 + 0.3 * bedded) * stone.w + 1.1 * stone.z, 0.3);
  // Scree fanning out of the gullies, paler, below the cliffs.
  let scree = channel * smoothstep(0.35, 0.6, flat) * 0.6;
  var ground = mix(rock, vec3f(0.6, 0.58, 0.54), scree);

  // Grass and forest: forest up to a treeline (all over the near ranges),
  // with clearings and, down the gullies, avalanche tracks; alpine grass
  // above it, high up the gentler slopes in the green stretches; cliffs bare.
  let wobble = (g0 - 0.5) * 2.0 + (pnoise(q * 0.4 + vec2f(0.0, 9.0), period * 0.4) - 0.5) * 2.0;
  let treeline = mix(3.5, 7.5, around(az, 4.0, 71.0 + k));
  let green = smoothstep(0.3, 0.75, around(az, 3.0, 33.0 + k * 4.0));
  let grassline = treeline + mix(1.0, 16.0, green);
  // The forest climbs higher on the spurs and in sheltered stretches, and thins out toward its edge.
  let reach_up = treeline * (0.55 + 0.9 * pnoise(vec2f(q.x * 0.12, 5.0 + k), period * 0.12));
  var wooded = smoothstep(0.7, -0.7, (alt - reach_up) / max(treeline * 0.22, 0.4) + wobble * 1.3) * smoothstep(0.12, 0.3, flat);
  wooded *= 1.0 - 0.7 * channel * smoothstep(0.55, 0.35, flat);
  wooded = select(wooded, 1.0, forested);
  let grassy = smoothstep(0.5, -0.5, (alt - grassline) / (grassline * 0.1) + wobble) * smoothstep(0.38, 0.6, flat + 0.15 * green);
  let grass = meadow_green(smoothstep(0.0, treeline, alt));
  ground = mix(ground, grass * (0.8 + 0.4 * g0), grassy);
  // Tree crowns: on the slopes, and below the horizon, the forest seen from
  // above, in perspective, blurring to an even tone far off.
  let qf = vec2f(az * scale * 1.2, depth_in * scale);
  var crowns = pnoise(qf * 6.0, period * 7.2);
  if (winter() > 0.0) {
    // Against the snow the trees show finer: upright, a few pixels wide.
    let px = PIXEL_ANGLE * scale * 1.2;
    // (Three layers, each slanting its own way and bent, so that no rows show.)
    let bend = 2.0 * crowns;
    let trees = pnoise(vec2f(qf.x * 40.0 + qf.y * 17.0 + 2.0 * bend, qf.y * 23.0 + 2.0 * bend + 1.3 * sin(az * round(scale * 27.0))), period * 48.0);
    let clumps = pnoise(vec2f(qf.x * 15.0 - qf.y * 9.0 + bend, qf.y * 10.0 - bend + 0.8 * sin(az * round(scale * 13.0))), period * 18.0);
    let few = pnoise(vec2f(qf.x * 25.0 + qf.y * 14.0 - bend, qf.y * 15.0 + bend + sin(az * round(scale * 19.0)) + 7.3), period * 30.0);
    let finer = 0.2 * crowns + 0.2 * mix(clumps, 0.5, smoothstep(0.6, 1.8, px * 15.0)) + 0.3 * mix(few, 0.5, smoothstep(0.6, 1.8, px * 25.0)) + 0.3 * mix(trees, 0.5, smoothstep(0.6, 1.8, px * 40.0));
    crowns = mix(crowns, clamp(0.45 + 2.6 * (finer - 0.5), 0.0, 1.0), winter());
  }
  if (winter() < 1.0 && wooded > 0.0) {
    // Single treetops, where they are not too small to see.
    let px = PIXEL_ANGLE * scale * 1.2;
    let tops = pnoise(vec2f(qf.x * 25.0 + qf.y * 14.0 - 2.0 * crowns, qf.y * 19.0 + 2.0 * crowns + 7.3), period * 30.0);
    crowns = mix(crowns, clamp(0.5 + 0.5 * (crowns - 0.5) + 1.5 * (tops - 0.5), 0.0, 1.0), 0.8 * (1.0 - smoothstep(0.6, 1.8, px * 25.0)) * (1.0 - winter()));
  }
  // At its upper edge the forest breaks up into groups and single trees.
  wooded = clamp(wooded + 3.0 * wooded * (1.0 - wooded) * (crowns - 0.5) * 1.6, 0.0, 1.0);
  if (as_ground > 0.0) {
    let below = max(-d.y, 0.0005);
    let at = d.xz / below * 60.0;
    let footprint = PIXEL_ANGLE * (1.0 + dot(d.xz, d.xz) / (below * below)) * 60.0;
    let canopy = mix(noise(at) * 0.6 + noise(at * 2.3) * 0.4, 0.5, smoothstep(0.2, 0.8, footprint));
    crowns = mix(crowns, canopy, as_ground);
  }
  // Clearings in the forest of the nearer ranges: small, ragged-edged, a few
  // trees still standing in them, their grass darker down the gullies, and
  // only a little paler than the forest round them, as a glade looks from
  // afar. Where you look down on level ground they give way to its own.
  var clearing = smoothstep(0.66, 0.84, pnoise(qf * 0.5 + vec2f(0.0, 7.0), period * 0.6) + 0.12 * (g0 - 0.5)) * select(0.0, 0.75, n >= 2 && n <= 3);
  clearing *= (1.0 - 0.5 * smoothstep(0.55, 0.8, crowns)) * (1.0 - as_ground);
  let glade = mix(grass * 0.62, FOREST * 1.1, 0.25) * (0.8 + 0.4 * g0);
  // Out of summer the broadleaved trees show among the conifers, most of them low down.
  var forest = FOREST;
  if (autumn() + spring() + winter() > 0.0) {
    let broad = smoothstep(0.42, 0.68, 0.6 * pnoise(qf * 1.5 + vec2f(3.0, 1.0), period * 1.8) + 0.4 * crowns) * smoothstep(treeline, treeline * 0.2, alt);
    forest = mix(mix(mix(FOREST, FOREST_FRESH, 0.8 * broad * spring()), FOREST_TURNED, 0.8 * broad * autumn()), FOREST_BARE, 0.8 * broad * winter());
    // Larches in stands among the spruces, more of them higher up, golden in October.
    let larches = smoothstep(0.5, 0.62, 0.7 * pnoise(qf * 0.75 + vec2f(6.0, 11.0), period * 0.9) + 0.3 * crowns + 0.1 * smoothstep(0.0, treeline, alt));
    forest = mix(forest, FOREST_GOLD, 0.75 * larches * autumn());
    forest = mix(forest, mix(FAR_NEEDLES * 1.3, FOREST_BARE * 0.8, 0.5 * broad), winter());
  }
  ground = mix(ground, mix(forest * (1.15 - 0.6 * (1.0 - crowns)), glade, clearing), wooded);

  // Snow above a snowline that differs from stretch to stretch, so the tall
  // ranges are white on high and the lower ones only now and then. It lies
  // where the ground is not too steep and runs down the gullies; on the
  // steepest faces the rock shows through. (In winter it lies on the forests
  // too, on the crowns and not between them.)
  // (The high range behind is so much taller that this would leave it white to the foot: there only the summits keep theirs.)
  let snowline = mix(11.0, select(40.0, 21.0, n == 1), smoothstep(0.15, 0.85, around(az, 2.0, 41.0) * 0.7 + around(az, 5.0, 45.0 + k) * 0.3)) * first_snow();
  let patchy = pnoise(q * 0.7 + vec2f(0.0, 13.0), period * 0.7) - 0.5;
  let over = max((alt - snowline) / snowline + mix(0.45, 0.1, winter()) * (channel - 0.4) + 0.4 * patchy + 0.6 * stone.w, mix(-1.0e3, 0.2, winter())); // (in winter down to the foot)
  let lie = smoothstep(0.12, 0.38, mix(flat, normal.y, 0.7) + 0.2 * channel + 0.12 * winter()); // (on the ledges too)
  // the ribs between the gullies blown bare where the face is steep
  let ribs = smoothstep(0.55, 0.8, g0) * smoothstep(0.55, 0.25, flat);
  let snow = smoothstep(-0.1, 0.14, over) * mix(lie, 1.0, 0.55 * smoothstep(0.0, 0.3, over)) * (1.0 - mix(0.85, 0.75, winter()) * ribs) * select(1.0, winter(), forested) * (1.0 - winter() * wooded * (1.0 - clearing) * (0.9 - mix(0.6, 0.75, laden()) * smoothstep(0.35, 0.8, crowns)));
  // (Across from the sun, where it dazzles, a place is white or bare, not grey between the two.)
  let white = mix(snow, smoothstep(0.25, 0.65, snow), away * select(1.0, 0.0, forested));
  ground = mix(ground, SNOW, white);

  // Lit by the sun, and in shade by the blue sky. Clouds' shadows fall on it
  // as on level ground this range's distance off (each nearer range about
  // half as far; its heights further back than its foot), or, below the
  // horizon, where you look down on the ground.
  let ambient = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5) * mix(1.0, 0.4, day) * sky_side(normal, day);
  var on_ground = toward.xz * range_dist * (1.0 + 2.5 * max(elevation, 0.0));
  if (as_ground > 0.0) {
    on_ground = mix(on_ground, d.xz / max(-d.y, 0.0005), as_ground);
  }
  let shade = sun_through(on_ground, PIXEL_ANGLE * range_dist * 3.0);
  // The sky lights the faces that look up at it more than the steep ones,
  // and reaches less into the gullies, so the relief shows even in shade,
  // looking toward the sun; and against it the crests are rimmed with light.
  let skylit = ambient * (0.35 + 1.0 * normal.y) * mix(0.55 + 0.7 * g0, 2.3 + 0.3 * g0, 0.85 * winter() * snow); // (in shade snow is as pale as the sky, and lights up its own gullies)
  let behind = max(dot(toward.xz, normalize(look.sun.xz + vec2f(1e-4, 0.0))), 0.0);
  let rim = pow(behind, 3.0) * smoothstep(0.06, 0.0, down) * smoothstep(-0.1, 0.3, look.sun.y) * 0.6;
  // A forest's canopy stands level whatever the slope beneath, its crowns
  // lit on top, the gaps between them dark, even with the sun behind.
  let canopy_lit = max(dot(normalize(normal + vec3f(0.0, 1.6, 0.0)), look.sun.xyz), 0.0) * (0.45 + 0.9 * crowns);
  let sun_on = mix(sunlit * (1.0 - 0.3 * noon * grassy * (1.0 - white)), canopy_lit, wooded * (1.0 - clearing)); // (grass so bright would be lime)
  // The beds of the gullies lie in the shade of their sides, the deeper on bare rock.
  let gullied = mix(mix(mix(0.42, 0.14, noon), mix(1.12, 1.35, noon), smoothstep(0.25, 0.62, g0)), 1.0, max(select(0.0, 0.7, forested), 0.6 * white * away));
  // Across from the sun no shadow is seen between stones or trees: rock and forest are at their brightest.
  let daylit = ground * (land_light(day) * (1.1 * sun_on * (1.0 + mix(0.35, 0.5, max(snow, wooded)) * away) * gullied + rim) * shade + skylit * (1.0 - 0.3 * away - 0.35 * noon * (1.0 - white)));
  let land_here = mix(land, as_filmed(daylit, day), land_shows(day));

  // Sunlit snow throws nearly all the light back at the eye, in every season, and shines
  // through the haze: white by day, of the sun's colour when it is low.
  let seen = through_air(land_here, mist, thick, d);
  let dazzle = smoothstep(0.12, 0.6, plain_sun) * smoothstep(0.6, 1.0, shade) * smoothstep(0.0, 0.6, away) * white * (1.0 - 0.4 * thick);
  snow_shines = mix(snow_shines, dazzle, cover);
  if (dazzle <= 0.0) {
    return mix(c, seen, cover);
  }
  let brightest = max(max(look.light.r, look.light.g), max(look.light.b, 0.01));
  let sun_white = mix(look.light.rgb / brightest, vec3f(0.98, 0.99, 1.0), 0.95 * smoothstep(0.2, 0.3, look.sun.y)) * smoothstep(0.0, 0.5, brightest);
  // (The spurs and hollows in it stay just visible below pure white, blue from the sky; and by day all of it
  // a touch, or the white of its glitter would not show.)
  // (By day; low, the sun's own colour is enough. And in winter: small patches so blue look like holes into the sky.)
  let blue = smoothstep(0.2, 0.3, look.sun.y) * mix(0.15, 1.0, winter());
  let snowy = mix(seen, sun_white * mix(vec3f(0.97), vec3f(0.89, 0.935, 0.985), blue) * (0.89 + 0.09 * smoothstep(0.2, 0.65, plain_sun)) * mix(mix(vec3f(0.88), vec3f(0.82, 0.89, 0.97), blue), vec3f(1.0), smoothstep(0.15, 0.5, g0)), 0.94 * dazzle);
  return mix(c, snowy, cover);
}

// Detail of `size` (eye heights across) fades to its mean as a pixel's
// footprint on the ground grows past it.
fn fine(n: f32, size: f32, footprint: f32) -> f32 {
  return mix(n, 0.5, smoothstep(0.25, 1.0, footprint / size));
}

const TREES = vec3f(0.145, 0.215, 0.085); // broadleaf crowns, seen from above
// What grows by the water: alder, dark, and willow, grey-green; reeds, and their plumes.
const ALDER = vec3f(0.12, 0.18, 0.07);
const WILLOW = vec3f(0.2, 0.26, 0.12);
const REED = vec3f(0.27, 0.36, 0.13);
const REED_PLUMES = vec3f(0.45, 0.38, 0.23);

// Willow yellows as autumn comes, alder dulls to olive brown, and reeds dry to
// straw, bleached and greyer in winter, till the new ones are up, after spring. Willow is among
// the first in leaf, yellow-green. Bare, alder is purplish and willow the colour
// of dull straw, the lightest of them, as photographs of both in winter have them.
fn alder() -> vec3f {
  return mix(mix(ALDER, vec3f(0.18, 0.26, 0.08), spring()), mix(vec3f(0.22, 0.19, 0.08), frosted(vec3f(0.178, 0.15, 0.128)), winter()), max(autumn(), winter()));
}
fn willow() -> vec3f {
  return mix(mix(WILLOW, vec3f(0.33, 0.36, 0.13), spring()), mix(vec3f(0.38, 0.34, 0.11), frosted(vec3f(0.2, 0.178, 0.137)), winter()), max(autumn(), winter()));
}
fn reed() -> vec3f {
  return mix(mix(REED, vec3f(0.46, 0.39, 0.21), max(max(autumn(), spring()), winter())), vec3f(0.36, 0.31, 0.24), winter());
}

// The colour each kind of tree turns, in TREE_LEAVES' order, and (w) how far
// autumn has come when it begins to: birch, lime, maple and poplar first, to
// yellow; beech after them, to copper; the oaks last, to russet. Ash drops
// its leaves early, hardly yellowed; spruce and pine stay green. Of the maples
// every other one turns red.
const RED_LEAVES = vec3f(0.44, 0.14, 0.05);
const TURNED = array<vec4f, 12>(
  vec4f(0.31, 0.19, 0.075, 0.5), vec4f(0.45, 0.35, 0.09, 0.1), vec4f(0.5, 0.33, 0.08, 0.15), vec4f(0.26, 0.27, 0.09, 0.1), vec4f(0.27, 0.17, 0.065, 0.5),
  vec4f(0.0, 0.0, 0.0, 9.0), vec4f(0.0, 0.0, 0.0, 9.0), vec4f(0.45, 0.37, 0.1, 0.2), vec4f(0.49, 0.38, 0.1, 0.1), vec4f(0.4, 0.23, 0.07, 0.3),
  vec4f(0.4, 0.23, 0.07, 0.3), vec4f(0.46, 0.345, 0.06, 0.05),
);

// The fresh leaves of spring, in the same order: beech, birch, lime and maple
// the lightest; the oaks, just out, yellower and duller; the ash, the last of
// all, still mostly twigs.
const FRESH = array<vec3f, 12>(
  vec3f(0.24, 0.3, 0.09), vec3f(0.22, 0.31, 0.09), vec3f(0.27, 0.32, 0.1), vec3f(0.22, 0.22, 0.13), vec3f(0.23, 0.29, 0.09),
  vec3f(0.0), vec3f(0.0), vec3f(0.25, 0.3, 0.11), vec3f(0.25, 0.32, 0.09), vec3f(0.22, 0.33, 0.08),
  vec3f(0.22, 0.33, 0.08), vec3f(0.24, 0.33, 0.11),
);

// The twigs of the bare crowns in winter, in the same order, and the fruit
// trees': the birch's faintly purplish (more, and it is pink in the sun), the ash's grey, the others brown.
const BARE = array<vec3f, 12>(
  vec3f(0.2, 0.165, 0.125), vec3f(0.2, 0.156, 0.122), vec3f(0.22, 0.175, 0.135), vec3f(0.24, 0.22, 0.18), vec3f(0.19, 0.16, 0.125),
  vec3f(0.0), vec3f(0.0), vec3f(0.24, 0.2, 0.145), vec3f(0.18, 0.156, 0.146), vec3f(0.215, 0.178, 0.142), vec3f(0.195, 0.165, 0.14),
  vec3f(0.17, 0.125, 0.085),
);
const DEAD_LEAVES = vec3f(0.44, 0.24, 0.115); // an oak's, in winter: russet, as in a photograph of one over snow
const BLOSSOM = vec3f(0.6, 0.56, 0.45); // cherry, hawthorn and blackthorn, a whole tree or bush of it

// Leaves that are `green` in summer, on a tree of `kind`, as autumn and spring
// have them. `chance`, the tree's own, 0 to 1: some turn before their
// neighbours, and a few still have a little green when the rest have turned.
// Some of the maples that turn red stand for wild cherries: in spring they blossom.
// In winter there are none on them, and it is the twigs' colour; but the oaks
// (kind 0, not the old ones) keep many of theirs, dead and dry.
fn turned_leaves(summer: vec3f, kind: i32, chance: f32) -> vec3f {
  let leaves = colour_in_leaf(summer, kind, chance);
  if (winter() <= 0.0 || kind == TREE_SPRUCE || kind == TREE_PINE) {
    return leaves;
  }
  return mix(leaves, select(frosted(BARE[min(kind, TREE_LARCH)] * 1.35 * (0.88 + 0.24 * chance)), frosted_leaves(DEAD_LEAVES * (0.88 + 0.24 * chance)), kind == 0), winter());
}

fn colour_in_leaf(summer: vec3f, kind: i32, chance: f32) -> vec3f {
  var green = summer;
  if (spring() > 0.0 && kind != TREE_SPRUCE && kind != TREE_PINE) {
    let cherry = kind == 2 && fract(chance * 7.3) < 0.3;
    green = mix(summer, select(FRESH[kind] * (0.9 + 0.2 * chance), mix(FRESH[kind], BLOSSOM, 0.6), cherry), 0.92 * spring());
  }
  if (autumn() <= 0.0) {
    return green;
  }
  let to = TURNED[kind];
  let so_far = smoothstep(to.w, to.w + 0.3, autumn() * (0.85 + 0.3 * chance));
  let red = kind == 2 && fract(chance * 7.3) < 0.5;
  return mix(green, select(to.rgb, RED_LEAVES, red), so_far * mix(0.8, 1.0, smoothstep(0.02, 0.2, chance)));
}

// A crown of the broadleaf woods at `p`: oak, beech, and maple, lime and birch
// among them, one or the other more common from stretch to stretch, so their
// colours run into one another. `pick` and `chance`, the tree's own, 0 to 1;
// `far`, how far to blur it to the woods' average there.
fn wood_leaves(pick: f32, chance: f32, p: vec2f, far: f32) -> vec3f {
  if (autumn() + spring() + winter() <= 0.0) {
    return TREES;
  }
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  let stretch = 0.9 * (0.65 * noise(q * 0.31 + vec2f(8.0, 1.0)) + 0.35 * noise(q * 0.83) - 0.5);
  var one = vec3f(0.0);
  if (far < 1.0) {
    let lean = pick + stretch;
    // (In winter some of the oaks are bare, as the old ones are.)
    let oak = select(0, TREE_OLD_OAK, winter() > 0.5 && fract(chance * 5.7) < 0.4);
    let light = select(select(TREE_BIRCH, 1, chance < 0.7), 2, chance < 0.4); // lime, maple
    one = turned_leaves(TREES, select(select(light, TREE_BEECH, lean < 0.72), oak, lean < 0.36), chance);
    if (spring() > 0.0 && lean >= 0.72 && light == 2 && fract(chance * 7.3) < 0.3) {
      // A cherry's blossom in clumps, among its first leaves.
      let clumps = 0.55 * noise(p * 34.0) + 0.45 * noise(p * 95.0);
      one = mix(mix(one, BLOSSOM * 0.95, 0.5 * spring()), FRESH[2] * 0.75, spring() * smoothstep(0.38, 0.6, clumps));
    }
  }
  if (far > 0.0) {
    let oaks = clamp(0.36 - stretch, 0.0, 1.0);
    let lights = clamp(0.28 + stretch, 0.0, 1.0);
    let mean = mix(turned_leaves(TREES, 0, 0.5), BARE[TREE_OLD_OAK], 0.4 * winter()) * oaks + mix(mix(turned_leaves(TREES, 2, 0.5), BLOSSOM, 0.2 * spring()), RED_LEAVES, 0.2 * autumn()) * lights + turned_leaves(TREES, TREE_BEECH, 0.5) * (1.0 - oaks - lights);
    one = mix(one, mean, far);
  }
  if (winter() > 0.0) {
    // Through the bare crowns the snow on the ground and along the boughs shows.
    let through = mix(smoothstep(0.42, 0.72, 0.4 * noise(p * 71.0 + vec2f(4.0, 1.0)) + 0.6 * noise(p * 197.0)) * 0.5, 0.24, max(far, 0.3));
    one = mix(one, LYING_SNOW, mix(through, 0.68, 0.85 * laden()) * winter());
  }
  return one;
}

// Where the sun casts a shadow from: the way toward it along the ground, and
// how far a tree of eye height `tall` throws its shadow.
fn toward_sun() -> vec2f {
  return normalize(look.sun.xz + vec2f(1e-4, 0.0));
}
// (How much of the sun the painted trees, hedges and woods of the Hills keep
// off. In photographs their shade is about a third as bright as the field beside
// it; not quite so dark here, as the painted bands are broader than real ones.)
const PAINTED_SHADE = 0.5;
fn shadow_reach(tall: f32) -> f32 {
  return clamp(tall / max(look.sun.y, 0.08), 0.0, 2.5);
}

// A lone tree at `p` (eye heights on the ground), one in every `density` of
// a grid of plots: how much its crown covers, and where on it (-1 to 1).
// `away`, how far from a lake `p` is (see lake_bank): on its banks stand more.
fn tree_dot(p: vec2f, density: f32, away: f32) -> vec3f {
  let g = p * 2.5;
  let cell = floor(g);
  let size = 0.13 + 0.1 * hash2(cell + 5.0);
  let spot = fract(g) - 0.5 - (vec2f(hash2(cell), hash2(cell + 17.0)) - 0.5) * 0.5;
  let pick = hash2(cell + 41.0);
  var there = pick <= density;
  if (!there && away < BANK_WIDEST + 0.1 && pick < BANK_TREES) {
    there = lone_plot(cell, true).w > 0.5;
  }
  if (there) {
    there = lone_plot(cell, true).z > 0.5;
  }
  let cover = select(0.0, smoothstep(size, size * 0.7, length(spot)), there);
  return vec3f(cover, spot / size);
}

// A wood's canopy seen from above at `p` (eye heights on the ground): round
// crowns, each a dome lit on its sunny side, crowding one another, with dark
// gaps between. a, how bright, about 1 on average; rgb, the colour of its
// leaves. Far off it evens out to the average.
fn canopy(p: vec2f, fp: f32) -> vec4f {
  let spacing = 0.22; // eye heights between crowns
  let distant = 0.97 * (0.85 + 0.3 * fine(noise(p * 1.2 + vec2f(2.0, 9.0)), 0.8, fp));
  let season = smoothstep(0.55, 0.8, noise(p * 0.25 + vec2f(8.0, 1.0)));
  // Even in summer a crown turns now and then, more of them in some stretches.
  let turning = 0.025 + 0.1 * season;
  if (fp >= 0.5 * spacing) {
    // Each crown finer than a pixel: their mean.
    if (autumn() + spring() + winter() > 0.0) {
      return vec4f(wood_leaves(0.0, 0.0, p, 1.0), distant);
    }
    return vec4f(mix(mix(TREES, vec3f(0.36, 0.33, 0.09), turning * 0.39), vec3f(0.34, 0.18, 0.07), turning * 0.21), distant);
  }
  let g = p / spacing;
  let cell = floor(g);
  // Of the crowns round about, the one standing highest here shows.
  var top = 0.0;
  var spot = vec2f(0.0);
  var id = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = cell + vec2f(f32(i), f32(j));
      let centre = c + 0.5 + (vec2f(hash2(c + 3.0), hash2(c + 11.0)) - 0.5) * 0.8;
      let size = 0.42 + 0.48 * hash2(c + 29.0);
      let off = (g - centre) / size;
      let h = size * (0.7 + 0.3 * hash2(c + 37.0)) * sqrt(max(1.0 - dot(off, off), 0.0));
      if (h > top) {
        top = h;
        spot = off;
        id = c;
      }
    }
  }
  let r2 = min(dot(spot, spot), 1.0);
  let inside = smoothstep(0.0, 0.06, top);
  // Its leafy surface: a dome, lumpy, lit on the sunny side.
  let lump = vec2f(noise(p * 28.0 + id * 7.0), noise(p * 28.0 + id * 7.0 + vec2f(5.2, 1.3))) - 0.5;
  let up = sqrt(1.0 - r2);
  let normal = normalize(vec3f(spot.x + lump.x * 0.9, up + 0.2, spot.y + lump.y * 0.9));
  let lit = max(dot(normal, look.sun.xyz), 0.0);
  let rim = 1.0 - 0.35 * smoothstep(0.5, 1.0, r2); // darker toward its edge, where it meets the next
  var shade = mix(0.32, (0.62 + 0.72 * lit) * rim * (0.75 + 0.5 * hash2(id + 41.0)), inside);
  let turned = step(hash2(id + 53.0), turning) * inside;
  let rust = step(0.65, hash2(id + 67.0));
  let far = smoothstep(0.15, 0.5, fp / spacing);
  shade = mix(shade, distant, far);
  if (autumn() + spring() + winter() > 0.0) {
    return vec4f(wood_leaves(hash2(id + 53.0), hash2(id + 67.0), p, far), shade);
  }
  let gold = mix(turned * (1.0 - rust), turning * 0.65, far);
  var leaves = mix(TREES, vec3f(0.36, 0.33, 0.09), gold * 0.6);
  leaves = mix(leaves, vec3f(0.34, 0.18, 0.07), mix(turned * rust, turning * 0.35, far) * 0.6);
  return vec4f(leaves, shade);
}

// Lone trees: x, a crown's cover; y, its shadow's; z, how sunlit the crown is.
// `away` and `thick`, as lake_bank has them.
fn lone_trees(p: vec2f, fp: f32, density: f32, away: f32, thick: f32) -> vec3f {
  let mean = max(density, BANK_TREES * thick) * 0.12;
  if (fp >= 0.3) {
    return vec3f(mean, mean, 0.6); // (each too small to be seen)
  }
  let sun_way = toward_sun();
  let t = tree_dot(p, density, away);
  // (The crown's shadow, and, so that it joins the tree's foot, one half as far.)
  let reach = sun_way * shadow_reach(0.12);
  let s = max(tree_dot(p + reach, density, away).x, 0.85 * tree_dot(p + 0.45 * reach, density, away).x) * (1.0 - t.x);
  let lit = clamp(0.55 + 0.45 * dot(t.yz, sun_way), 0.15, 1.0);
  let far = smoothstep(0.08, 0.3, fp);
  return vec3f(mix(t.x, mean, far), mix(s, mean, far), mix(lit, 0.6, far));
}

// Crops, picked by chance: mostly green, some ripe, some ploughed, some vines.
// (Measured in aerial photographs from Wikimedia Commons, most of them of
// Münsterland, and divided by the light that falls on them here. Real greens
// lean to yellow: their red is about 0.8 of their green.)
const CROPS: array<vec3f, 7> = array<vec3f, 7>(
  vec3f(0.29, 0.35, 0.15), // young wheat
  vec3f(0.265, 0.325, 0.125), // pasture
  vec3f(0.295, 0.365, 0.155), // fresh grass
  vec3f(0.62, 0.475, 0.225), // ripe wheat
  vec3f(0.56, 0.455, 0.042), // rape in flower
  vec3f(0.35, 0.275, 0.19), // ploughed
  vec3f(0.31, 0.355, 0.15), // vines
);
// The same fields in autumn: the wheat is cut, the ground worked and sown.
const AUTUMN_CROPS: array<vec3f, 7> = array<vec3f, 7>(
  vec3f(0.25, 0.37, 0.13), // winter wheat, up
  vec3f(0.33, 0.34, 0.14), // pasture, fading
  vec3f(0.56, 0.45, 0.25), // stubble
  vec3f(0.39, 0.30, 0.16), // harrowed and drilled
  vec3f(0.2, 0.32, 0.12), // winter rape, in leaf
  vec3f(0.34, 0.25, 0.14), // ploughed
  vec3f(0.48, 0.38, 0.13), // vines, yellow
);

// And in spring: nearly all of it green, and the rape in flower.
const SPRING_CROPS: array<vec3f, 7> = array<vec3f, 7>(
  vec3f(0.205, 0.30, 0.085), // winter wheat
  vec3f(0.265, 0.34, 0.10), // pasture
  vec3f(0.30, 0.38, 0.13), // fresh grass
  vec3f(0.26, 0.34, 0.12), // winter barley
  vec3f(0.57, 0.465, 0.042), // rape in flower
  vec3f(0.385, 0.31, 0.22), // sown, still bare
  vec3f(0.35, 0.39, 0.18), // vines, hardly in leaf
);

struct Field {
  cell: vec2f,  // which field
  plot: vec2f,  // the same, but for the roads that divide it
  rise: f32,    // how high it lies here, 0 in the hollows to 1 on the tops
  edge: f32,    // how far to a hedged edge, eye heights
  border: f32,  // how far to any edge, hedged or not
  inward: vec2f, // which way it lies from the border to the neighbour nearest
  lane: Lane,   // the road or track nearest to it
}

// About how far across a field is, in eye heights, and how strongly the lie of
// the land draws the fields' borders along the contour lines.
const FIELD_WIDE = 4.0;
const FIELD_LEVEL = 1.5;

// Fields at `p`: large, no two alike. Each is the land nearest to one of the
// points strewn about, of its own height too, so on level ground the borders run
// straight and on a slope they bend along it; the roads and tracks divide them
// as well. Some edges are hedged.
fn field_middle(plot: vec2f) -> vec2f {
  return plot + 0.5 + (vec2f(ihash(plot, 201u), ihash(plot, 203u)) - 0.5) * 0.7;
}
fn field_at(p: vec2f) -> Field {
  return field_among(p, swells(p, true));
}
// `rise`, the lie of the land there (see swells).
fn field_among(p: vec2f, rise: vec3f) -> Field {
  let q = p / FIELD_WIDE + vec2f(3.7, 8.1);
  let c0 = floor(q);
  var near = vec3f(0.0);
  var next = vec3f(0.0);
  var near_id = c0;
  var next_id = c0;
  var near_d = 1e3;
  var next_d = 1e3;
  for (var k = 0; k < 9; k++) {
    // (The one `p` is in first, so that most others prove too far off to look at.)
    let c = c0 + vec2f(f32((k + 1) % 3 - 1), f32(((k + 1) / 3 + 1) % 3 - 1));
    let least = max(abs(c + 0.5 - q) - 0.35, vec2f(0.0));
    if (dot(least, least) >= next_d) {
      continue;
    }
    let off = vec3f(field_middle(c) - q, FIELD_LEVEL * (0.25 + 0.5 * ihash(c, 207u) - rise.x));
    let r = dot(off, off);
    if (r < near_d) {
      next = near;
      next_id = near_id;
      next_d = near_d;
      near = off;
      near_id = c;
      near_d = r;
    } else if (r < next_d) {
      next = off;
      next_id = c;
      next_d = r;
    }
  }
  // How far to the border between the two: how much nearer the one is, by how fast that changes.
  let apart = next - near;
  let change = length(apart.xy - apart.z * FIELD_LEVEL * FIELD_WIDE * rise.yz);
  let side = (next_d - near_d) / (2.0 * max(change, 0.15)) * FIELD_WIDE;
  // Whether an edge is hedged: from either side of it the same answer.
  var edge = select(1.0e3, side, hash2(near_id + next_id + 23.0) < 0.6);
  let lane = lane_at(p);
  // Along a road a hedge on either side, in stretches.
  let beside = lane.off - lane.half - 0.075;
  if (beside < 0.4 && noise(p * 0.3 + vec2f(5.3, 2.9)) > 0.5) {
    edge = min(edge, abs(beside));
  }
  let inward = apart.z * FIELD_LEVEL * FIELD_WIDE * rise.yz - apart.xy;
  return Field(near_id + lane.part * vec2f(37.0, 17.0), near_id, rise.x, edge, min(side, max(lane.off - lane.half, 0.0)), inward, lane);
}

// Which way the rows of a field lie one beside the other. They are parallel all
// over it, and as a farmer would sooner work level than up and down, they run
// the way that climbs least, taken over the whole field; where it is nearly level, any way.
// The slope of the ground between four heights `d` apart, its angle doubled.
fn slope_doubled(a: f32, b: f32, c: f32, e: f32, d: f32) -> vec2f {
  let g = vec2f(b + e - a - c, c + e - a - b) / (2.0 * d);
  return vec2f(g.x * g.x - g.y * g.y, 2.0 * g.x * g.y);
}
fn field_rows_made(plot: vec2f) -> vec2f {
  let at = (field_middle(plot) - vec2f(3.7, 8.1)) * FIELD_WIDE;
  let d = 1.3;
  // The slope in each quarter of it, and of all of them the way it mostly goes:
  // up or down is the same, so it is their angle doubled that is summed.
  let turn = 6.2832 * hash2(plot + 47.0);
  var steep = 0.0002 * vec2f(cos(turn), sin(turn));
  let h00 = land_height(at + vec2f(-d, -d), true);
  let h10 = land_height(at + vec2f(0.0, -d), true);
  let h20 = land_height(at + vec2f(d, -d), true);
  let h01 = land_height(at + vec2f(-d, 0.0), true);
  let h11 = land_height(at, true);
  let h21 = land_height(at + vec2f(d, 0.0), true);
  let h02 = land_height(at + vec2f(-d, d), true);
  let h12 = land_height(at + vec2f(0.0, d), true);
  let h22 = land_height(at + vec2f(d, d), true);
  steep += slope_doubled(h00, h10, h01, h11, d) + slope_doubled(h10, h20, h11, h21, d)
    + slope_doubled(h01, h11, h02, h12, d) + slope_doubled(h11, h21, h12, h22, d);
  // Half that angle, from its cosine; the larger part first, as the other would be coarse.
  let turned = steep / max(length(steep), 1e-9);
  let large = sqrt(0.5 + 0.5 * abs(turned.x));
  let small = 0.5 * turned.y / large;
  return select(vec2f(abs(small), select(large, -large, turned.y < 0.0)), vec2f(large, small), turned.x >= 0.0);
}
// Worked out once for each field at the start (see bake_trees), as every point
// of the farmland asks for it: in two rows below the roads, ROWS_SIDE fields a
// side. (They repeat beyond, where the rows are too far off to be seen.)
const ROWS_SIDE = 32;
fn field_rows(f: Field) -> vec2f {
  let i = (vec2i(f.plot) + ROWS_FROM) & vec2i(ROWS_SIDE - 1);
  let k = i.x + i.y * ROWS_SIDE;
  return textureLoad(noise_table, vec2i(k % NOISE_SIDE, ROAD_ROW + 1 + k / NOISE_SIDE), 0).xy;
}
const ROWS_FROM = vec2i(11, 7); // so that the land's fields are the ones worked out

// The few roads among the fields: two country roads, which cross, and two farm
// tracks. They wind as old country roads do: along the hillsides rather than over
// them, on a gentle slope, between the fields where they can, and clear of the
// lakes. scripts/roads.mjs finds their ways.
struct Lane {
  off: f32,   // how far to the middle of the nearest
  half: f32,  // half as wide as it is
  track: f32, // 1 where it is a track, 0 a road
  part: f32,  // which of the parts they divide the land into this is
}
// The line each road winds about, and how far apart along it the points are that
// draw it (POINTS and STEP in scripts/roads.mjs). They lie in the last row of the
// noise's texture, each texel holding four in a row, one road after another, and
// repeat beyond the land.
const ROAD_MIDDLES = vec4f(5.6, -8.0, -17.0, 19.0);
const ROAD_POINTS = 128;
const ROAD_STEP = 0.75;
const ROAD_ROW = 7 * NOISE_SIDE + 2 * PLOTS;
// How far `along.x` is from road `n` as `along.y` goes on; its sign, the side.
fn road_off(along: vec2f, n: i32) -> f32 {
  let q = along.y / ROAD_STEP + f32(ROAD_POINTS / 2);
  let i = floor(q);
  let f = q - i;
  let c = textureLoad(noise_table, vec2i((i32(i) & (ROAD_POINTS - 1)) + n * ROAD_POINTS, ROAD_ROW), 0);
  // A smooth curve by the four points (a cubic B-spline), and how fast it goes aside.
  let g = 1.0 - f;
  let aside = dot(c, vec4f(g * g * g, (3.0 * f - 6.0) * f * f + 4.0, ((3.0 - 3.0 * f) * f + 3.0) * f + 1.0, f * f * f)) / 6.0;
  let steep = dot(c, vec4f(-g * g, (3.0 * f - 4.0) * f, (2.0 - 3.0 * f) * f + 1.0, f * f)) * (0.5 / ROAD_STEP);
  return (along.x - ROAD_MIDDLES[n] - aside) / sqrt(1.0 + steep * steep);
}
fn lane_at(p: vec2f) -> Lane {
  let one = road_off(p, 0);
  let two = road_off(p.yx, 1);
  var three = road_off(p, 2);
  let four = road_off(p.yx, 3);
  let part = step(0.0, one) + 2.0 * step(0.0, two) + 4.0 * step(0.0, three) * step(0.0, two) + 8.0 * step(0.0, four);
  if (two < 0.0) {
    three = 1e3; // (it ends at the road)
  }
  let road = min(abs(one), abs(two));
  let track = min(abs(three), abs(four));
  if (track - 0.016 < road - 0.022) {
    return Lane(track, 0.016, 1.0, part);
  }
  return Lane(road, 0.022, 0.0, part);
}
// 0 on a road and its verges, where neither hedge nor tree stands, to 1 beside it.
fn off_lane(lane: Lane) -> f32 {
  return smoothstep(0.015, 0.05, lane.off - lane.half);
}
// The ground `c` with the roads painted on it: worn asphalt, and of the
// tracks two ruts of bare earth with grass between; a grass verge along both.
fn paint_lanes(c: vec3f, p: vec2f, fp: f32, lane: Lane) -> vec3f {
  let soft = max(0.004, 0.7 * fp);
  if (lane.off > lane.half + 0.05 + soft) {
    return c;
  }
  let worn = 0.85 + 0.3 * fine(noise(p * 23.0), 0.045, fp);
  let seen = clamp(2.0 * lane.half / max(fp, 1e-4), 0.0, 1.0); // (narrower than a pixel, it fades)
  var verge = mix(vec3f(0.29, 0.36, 0.16), vec3f(0.4, 0.37, 0.18), 0.7 * max(autumn(), winter())) * worn;
  verge = lay_snow(verge, p, fp, 0.93);
  var out = mix(c, verge, smoothstep(lane.half + 0.05, lane.half + 0.025, lane.off) * seen);
  let on = smoothstep(lane.half + 0.5 * soft, lane.half - 0.5 * soft, lane.off + 0.004 * (noise(p * 31.0) - 0.5)) * seen;
  let ruts = mix(smoothstep(0.004, 0.008, lane.off), 0.7, smoothstep(0.004, 0.012, fp));
  var top = select(vec3f(0.31, 0.29, 0.255) * (0.94 + 0.12 * fine(noise(p * 90.0), 0.011, fp)) / worn, mix(verge, vec3f(0.5, 0.42, 0.3), ruts), lane.track > 0.5) * worn;
  // (The roads are cleared, but for a little snow; the tracks have only been driven on.)
  top = lay_snow(top, p, fp, select(0.3, 0.45 * ruts + 0.95 * (1.0 - ruts), lane.track > 0.5));
  return mix(out, top, on);
}

// Some of the fresh grass is orchard: whether the field that drew `pick` (see
// farmland) is one.
fn is_orchard(pick: f32) -> bool {
  return pick >= 0.46 && pick < 0.6;
}

// The orchard's trees, in straight rows a little uneven, each orchard's its own
// way round, a tree missing here and there: the one in whose place `p` lies.
// `size`, about 1; 0 where there is none, as at the edge of the field `f`,
// nearer than a crown reaches. `chance`, the tree's own, 0 to 1.
struct FruitTree {
  at: vec2f,
  size: f32,
  chance: f32,
}
const ORCHARD_ROWS = vec2f(0.15, 0.11);
fn orchard_place(p: vec2f, across: vec2f) -> vec2f {
  return floor(vec2f(dot(p, vec2f(across.y, -across.x)), dot(p, across)) / ORCHARD_ROWS);
}
// (`sure`: a place and how far round it no field but `f` begins, see field_sure.)
fn orchard_tree(p: vec2f, f: Field, sure: vec3f) -> FruitTree {
  let across = field_rows(f);
  return orchard_tree_in(orchard_place(p, across), across, f, sure);
}
fn field_sure(p: vec2f, f: Field) -> vec3f {
  return vec3f(p, 0.8 * f.border);
}
// The tree of place `c`, wherever that is.
fn orchard_tree_at(c: vec2f, across: vec2f) -> FruitTree {
  let place = (c + 0.5 + (vec2f(ihash(c, 131u), ihash(c, 137u)) - 0.5) * vec2f(0.3, 0.2)) * ORCHARD_ROWS;
  let at = vec2f(across.y, -across.x) * place.x + across * place.y;
  return FruitTree(at, (0.75 + 0.5 * ihash(c, 149u)) * step(0.06, ihash(c, 139u)), ihash(c, 151u));
}
// The same, if it stands in the field `f` with room for it.
fn orchard_tree_in(c: vec2f, across: vec2f, f: Field, sure: vec3f) -> FruitTree {
  var tree = orchard_tree_at(c, across);
  let at = tree.at;
  if (tree.size > 0.0) {
    // (Asked where the tree stands, not at `p`, or its crown is cut off at the edge.
    // Well inside the field that is known already, and to look it up costs a good deal.)
    if (distance(at, sure.xy) + 0.08 > sure.z) {
      let own = field_among(at, swells(at, true));
      if (any(own.cell != f.cell) || own.border < 0.08) {
        tree.size = 0.0;
        return tree;
      }
    }
    let away = basin(at) - lake_level(true);
    if (away < 0.047 || wood_stands(at) > 0.56 || lake_bank(at, away, true).x > 0.5) {
      tree.size = 0.0;
    }
  }
  return tree;
}
// Whether the ray can pass through its crown at all, beside it or above: asked before
// whether it stands, which costs more.
fn meets_fruit_tree(o: vec3f, d: vec3f, across: f32, tree: FruitTree) -> bool {
  let off = tree.at - o.xz;
  if (tree.size <= 0.0 || abs(off.x * d.z - off.y * d.x) >= 0.1 * across) {
    return false;
  }
  let low = o.y + (d.y * dot(off, d.xz) / across - 0.1 * abs(d.y)) / across;
  return low < land_near(tree.at, true) + HILLS_OFF + 0.108 * tree.size;
}
const FRUIT_WIDE = 0.047; // half as wide as its crown is

// The belt of trees round the lakes in the hills, closed and right down to the
// water, as round the ponds and reservoirs of farmland: some crowns deep, here
// and there widening into a wood, with a few narrow gaps where the water
// shows. 0 to 1 at `p`, `away` from the lake (see lake_bank).
fn lake_belt(p: vec2f, away: f32) -> f32 {
  if (away < 0.003 || away > BELT_WIDEST) {
    return 0.0;
  }
  let wood = noise(p * 0.42 + vec2f(3.3, 8.7));
  let uneven = noise(p * 1.7 + vec2f(1.4, 6.0));
  let edge = 0.08 + 0.06 * uneven + (BELT_WIDEST - 0.14) * smoothstep(0.42, 0.66, wood);
  let gap = smoothstep(0.2, 0.25, noise(p * 0.8 + vec2f(6.1, 2.9)));
  return gap * smoothstep(0.003, 0.009, away) * smoothstep(edge, edge - 0.01, away);
}
const BELT_WIDEST = 0.42;
// The tree of it in whose place `p` lies, about 1 in `size` again.
const GROVE_GRID = 0.13;
const GROVE_WIDE = 0.075; // half as wide as a crown is
fn grove_tree(p: vec2f, away: f32) -> FruitTree {
  if (away < 0.001 || away > BELT_WIDEST + 0.02) {
    return FruitTree(vec2f(0.0), 0.0, 0.0);
  }
  return grove_tree_in(grove_place(p));
}
// (Its places on a grid turned, to lie along nothing else, its rows wavy and
// each begun at a place of its own, so that no lattice shows from above.)
fn grove_place(p: vec2f) -> vec2f {
  let q = vec2f(0.82 * p.x + 0.57 * p.y, 0.82 * p.y - 0.57 * p.x) / GROVE_GRID;
  let row = floor(q.y + grove_wave(q.x));
  return vec2f(floor(q.x - ihash(vec2f(row, 7.0), 183u)), row);
}
fn grove_wave(x: f32) -> f32 {
  return 1.2 * sin(0.25 * x) + 0.5 * sin(0.6 * x + 1.0);
}
fn grove_tree_in(c: vec2f) -> FruitTree {
  var tree = FruitTree(vec2f(0.0), 0.0, 0.0);
  var at = c + 0.5 + (vec2f(ihash(c, 161u), ihash(c, 163u)) - 0.5) * 0.66;
  at.x += ihash(vec2f(c.y, 7.0), 183u);
  at.y -= grove_wave(at.x);
  at *= GROVE_GRID;
  tree.at = vec2f(0.82 * at.x - 0.57 * at.y, 0.82 * at.y + 0.57 * at.x) / 0.9973;
  let here = lake_belt(tree.at, basin(tree.at) - lake_level(true));
  tree.chance = ihash(c, 167u);
  tree.size = select(0.0, 0.7 + 0.45 * ihash(c, 173u), ihash(c, 179u) < here * 0.95);
  return tree;
}
// Mostly alder and willow, here and there a birch.
fn grove_kind(chance: f32) -> i32 {
  return select(select(TREE_BIRCH, 2 + BY_LAKE, chance < 0.82), 1 + BY_LAKE, chance < 0.45);
}

// The leaves of an orchard's tree, or its blossom: each orchard is all of
// cherries, white, or of apples, white from pink buds, or of peaches, pink.
// `chance`, the tree's own.
// `leafy`, 0 to 1, how far the first leaves show among it.
fn orchard_leaves(sort: f32, chance: f32, leafy: f32) -> vec3f {
  let green = turned_leaves(TREES * 1.35, 3, chance);
  if (winter() > 0.0) {
    return mix(green, frosted(BARE[10] * 1.35 * (0.85 + 0.3 * chance)), winter());
  }
  if (spring() <= 0.0) {
    return green;
  }
  let petals = select(select(vec3f(0.78, 0.4, 0.5), vec3f(0.78, 0.62, 0.61), sort < 0.7), vec3f(0.76, 0.74, 0.65), sort < 0.35);
  let leaves = vec3f(0.22, 0.27, 0.09);
  return mix(green, mix(petals * (0.8 + 0.25 * chance), leaves, leafy), 0.95 * spring());
}

// How far apart flowers stand, a tuft of them to a square: some 40 cm. (Any
// further, and each is a disc as broad as a table.)
const FLOWERS = 0.0042;

// Spring flowers in the grass `c` at `p`, `thick` 0 to 1 how many: in patches
// that run into one another, each mostly of one kind, dots close by and their
// share of the colour further off. `mostly`, 0 to 1, leans toward a kind.
fn spring_flowers(c: vec3f, p: vec2f, fp: f32, mostly: f32, thick: f32) -> vec3f {
  let some = thick * spring();
  if (some <= 0.0) {
    return c;
  }
  let r = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  let patches = some * smoothstep(0.3, 0.68, 0.6 * noise(r * 0.9 + vec2f(5.1, 2.7)) + 0.4 * fine(noise(p * 2.7 + vec2f(1.3, 7.7)), 0.37, fp));
  if (patches <= 0.0) {
    return c;
  }
  let q = r / FLOWERS + 2.6 * vec2f(noise(r * 21.0), noise(r * 21.0 + vec2f(4.7, 8.8)));
  let id = floor(q);
  let pick = mostly + 0.5 * (noise(r * 0.45 + vec2f(3.9, 6.1)) - 0.5) + 0.16 * (ihash(id, 173u) - 0.5);
  var petals = vec3f(0.76, 0.63, 0.1); // dandelions, yellow
  petals = select(petals, vec3f(0.8, 0.8, 0.74), pick > 0.52); // daisies, white
  petals = select(petals, vec3f(0.66, 0.5, 0.71), pick > 0.76); // cuckooflower, lilac
  let off = q - id - 0.5 - (vec2f(ihash(id, 179u), ihash(id, 181u)) - 0.5) * 0.5;
  let spot = step(ihash(id, 191u), 0.6 * patches) * smoothstep(0.34, 0.16, length(off)) * (0.5 + 0.5 * ihash(id, 167u));
  return mix(c, petals, mix(spot, 0.2 * patches, smoothstep(0.0011, 0.0035, fp)) * 0.9);
}

// The wild meadows of the mountains, all in flower in spring: as
// spring_flowers, but thicker, and the kinds mixed in every patch, with now
// one and now another the most.
fn wild_flowers(c: vec3f, p: vec2f, fp: f32, thick: f32) -> vec3f {
  let some = thick * spring();
  if (some <= 0.0) {
    return c;
  }
  let r = vec2f(0.6 * p.x - 0.8 * p.y, 0.8 * p.x + 0.6 * p.y);
  let patches = some * smoothstep(0.2, 0.55, 0.6 * noise(r * 1.1 + vec2f(2.1, 6.7)) + 0.4 * fine(noise(p * 3.3 + vec2f(8.3, 1.7)), 0.3, fp));
  if (patches <= 0.0) {
    return c;
  }
  let q = r / FLOWERS + 2.6 * vec2f(noise(r * 23.0), noise(r * 23.0 + vec2f(4.7, 8.8)));
  let id = floor(q);
  let far = smoothstep(0.0011, 0.0035, fp);
  let pick = 0.05 + 0.9 * noise(r * 0.8 + vec2f(7.9, 3.1)) + 0.55 * (ihash(id, 173u) - 0.5) * (1.0 - far);
  var petals = vec3f(0.8, 0.64, 0.06); // buttercups and hawkbit, yellow
  petals = mix(petals, vec3f(0.8, 0.8, 0.7), smoothstep(0.48, 0.52, pick)); // daisies and yarrow, white
  petals = mix(petals, vec3f(0.34, 0.27, 0.66), smoothstep(0.6, 0.64, pick)); // bellflowers, violet
  petals = mix(petals, vec3f(0.68, 0.3, 0.46), smoothstep(0.76, 0.8, pick)); // clover and campion, pink
  let off = q - id - 0.5 - (vec2f(ihash(id, 179u), ihash(id, 181u)) - 0.5) * 0.5;
  let spot = step(ihash(id, 191u), 0.8 * patches) * smoothstep(0.28 + 0.12 * ihash(id, 167u), 0.14, length(off)) * (0.5 + 0.5 * ihash(id, 193u));
  // (From afar the grass shows between them: violet and pink all over it is pastel.)
  return mix(c, petals, mix(spot, 0.27 * patches * (1.0 - 0.65 * smoothstep(0.5, 0.62, pick)), far) * 0.9);
}

// How much of the hedges and thickets at `p` is in blossom, in stretches: the
// blackthorn and hawthorn among them.
fn hedge_blossom(p: vec2f) -> f32 {
  return spring() * smoothstep(0.5, 0.66, noise(vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) * 1.9 + vec2f(2.2, 8.4)));
}

// Blossom among the twigs and first leaves of a bush close by, evening out further off.
fn blossom_specks(p: vec2f, fp: f32) -> f32 {
  return mix(smoothstep(0.25, 0.7, 0.5 * noise(p * 90.0) + 0.5 * noise(p * 210.0 + vec2f(3.0, 1.0))), 0.75, smoothstep(0.004, 0.012, fp));
}

// How much of `p` is under trees: hedgerows (with gaps) and woods, `woods`
// 0 to 1 how wooded the country is; `hedged`, how much of the hedges there is.
// y, how near a wood is, 1 at its edge.
fn hedges_and_woods(p: vec2f, f: Field, fp: f32, woods: f32, hedged: f32) -> vec2f {
  let width = hedge_wide(p);
  let gaps = hedge_stands(p);
  var hedge = smoothstep(width, width * 0.5, f.edge) * gaps;
  hedge = mix(hedge, 0.045, smoothstep(0.03, 0.2, fp));
  let stands = noise(p * 0.07 + vec2f(1.0, 5.0)) * 0.6 + noise(p * 0.25) * 0.3 + noise(p * 0.9) * 0.1;
  let wooded = smoothstep(0.64 - woods * 0.3, 0.67 - woods * 0.3, stands);
  return vec2f(max(hedge * hedged, wooded) * off_lane(f.lane), smoothstep(0.58 - woods * 0.3, 0.6 - woods * 0.3, stands));
}

// The banks of the lakes: how far out from the water, as
// basin() climbs, they reach at the widest, and how many of the plots for a
// lone tree hold one where they are thickest grown.
const BANK_WIDEST = 0.3;
const BANK_TREES = 0.55;

// What grows on the bank of a lake at `p`, `away` from the water's edge (what
// basin() is there above the water's level, below 0 in the water): x, whether
// it is bank at all, 0 to 1, rough grass and no field or meadow; y, how thick bushes
// and trees grow, leaving gaps where the water shows; z, the reeds, in beds
// along the edge, their feet in the water. The painting and the relief both
// go by this. In the mountains, where no field is in the way, it is wider and
// thicker grown.
fn lake_bank(p: vec2f, away: f32, farm: bool) -> vec3f {
  if (away > BANK_WIDEST || away < -0.03) {
    return vec3f(0.0);
  }
  let wide = select(vec2f(0.08, 0.22), vec2f(0.035, 0.17), farm);
  let brim = wide.x + wide.y * smoothstep(0.2, 0.8, noise(p * 0.55 + vec2f(4.6, 2.3)));
  let strip = smoothstep(brim, brim - 0.012, away);
  // (Each patchwork is only looked up where it can show.)
  var thick = 0.0;
  if (away > 0.02 && away < brim) {
    let groves = smoothstep(select(0.25, 0.4, farm), select(0.6, 0.75, farm), noise(p * 1.1 + vec2f(7.9, 5.1)));
    thick = smoothstep(0.15, 0.6, groves * smoothstep(0.02, 0.045, away) * smoothstep(brim, brim - 0.03, away));
  }
  var reeds = 0.0;
  if (away < 0.03) {
    let beds = smoothstep(0.0, 0.1, noise(p * 1.1 + vec2f(1.6, 9.4)) - select(0.42, 0.4, farm));
    reeds = beds * smoothstep(-0.026, -0.018, away) * smoothstep(0.03, 0.018, away);
  }
  return vec3f(strip, thick, reeds);
}

// Noise for tufts and patches on open ground: on two grids turned against each
// other, as on one alone they show from above as a weave. As strong as noise().
fn tufts(p: vec2f) -> f32 {
  let one = noise(vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y));
  let other = noise(vec2f(0.95 * p.x + 0.31 * p.y, 0.95 * p.y - 0.31 * p.x) * 1.27 + vec2f(5.7, 3.8));
  return clamp(0.5 + 0.7 * (one + other - 1.0), 0.0, 1.0);
}

// What stands on open ground at `p`, seen along `d`: grass and its seed heads, or
// a crop's ears, `tall` (0 to 1). Thin stems, each of its own height, that the line of
// sight goes down among in a few steps: so from the side they are upright
// strokes, and from above dots. x, how light: the tips stand in the sun, the foot in shade;
// y, whether a tip.
const SWARD_TALL = 0.0085; // the tallest
const SWARD_SEEN = 0.0055; // the pixel's footprint from which it is all a blur
const SWARD_ENDS = 0.7 * SWARD_SEEN; // and from which turf_tint() alone shows it
// What grows where farmland() last looked: x, how tall; y, how far in patches,
// long and short, with flowers. As in the mountains' meadows, unless it says otherwise.
var<private> growing: vec2f = vec2f(0.75, 1.0);
fn sward(p: vec2f, d: vec3f, tall: f32, fp: f32) -> vec2f {
  // (Fewer where a stem is hardly wider than a pixel. The clumps are looked up once for all steps.)
  let steps = select(3, select(4, 5, high_detail()), fp < 0.4 * SWARD_SEEN);
  let clump = 0.38 * noise(p * 130.0 + vec2f(3.7, 1.1));
  // (The stems' grid is bent by them, and turned by the golden ratio, or it shows as upright lines where one looks along it.)
  let bent = vec2f(5.0, -4.0) * clump;
  let slip = d.xz / max(-d.y, 0.22) * SWARD_TALL * (0.3 + 0.7 * tall) / f32(steps);
  // They lean with the wind, all together, some more and some less.
  let lean = vec2f(0.0022, 0.0009) * noise(p * 5.0) * tall / f32(steps);
  var q = p;
  var level = 1.0;
  var above = 0.3;
  for (var k = 0; k < steps; k++) {
    let stem = 0.62 * noise(vec2f(0.8507 * q.x - 0.5257 * q.y, 0.5257 * q.x + 0.8507 * q.y) * 390.0 + bent) + clump;
    let over = level - stem * 1.45;
    if (over < 0.0) {
      // (Between this step and the last, or they lie in terraces.)
      level = min(level - over / (above - over) / f32(steps), 1.0);
      break;
    }
    above = over;
    level -= 1.0 / f32(steps);
    q += slip + lean;
  }
  // (Fainter from above, where they are seen end on.)
  let near = (1.0 - smoothstep(0.3 * SWARD_SEEN, SWARD_ENDS, fp)) * mix(1.0, 0.6, smoothstep(0.3, 0.6, -d.y));
  return vec2f(mix(1.0, 0.5 + 0.82 * level, near), near * smoothstep(0.7, 0.95, level));
}

// Blades and stalks standing at `p`, up to `tall` high and `wide` apart, met by the line
// of sight along `d`, which enters among them there. They stand in rows across the
// view, each a flat picture: so they are upright from the side however near the eye is,
// where noise on the ground is flat blots. x, how high up one is met, 0 at the foot to 1;
// y, how far up its own length; z, a chance of its own; w, whether any is met: if not, x is
// how deep the gap between them is seen into.
const BLADE = 0.0002; // some 2 cm
const HEAD_APART = 0.0011; // the flowers, at the nearest
const BLADES_SEEN = 0.0011; // a pixel's width there, from which sward() shows them
// (`heads`, 0 to 1, how many flowers stand among them: there w is 2.)
// The rows are `gap` apart: the same wherever `tall` differs a little, or they lie in whorls.
fn blades(p: vec2f, d: vec3f, tall: f32, wide: f32, gap: f32, rows: i32, heads: f32) -> vec4f {
  // (Where the rows change from one way to the other, ragged, or it shows as a line.)
  let turn = abs(d.x) * (0.45 + 1.1 * noise(p * 0.2 / gap + 5.3)) < abs(d.z);
  let way = select(d.xz, d.zx, turn);
  let start = select(p, p.yx, turn);
  let onward = select(-1.0, 1.0, way.x > 0.0);
  let ahead = max(abs(way.x), 1e-3);
  let sinks = max(-d.y, 0.1) / ahead / tall;
  let u = start.x * onward / gap;
  let first = floor(u) + 1.0;
  // The wind bends them over, more in a gust, and they swing back and forth in it.
  // (Slowly: the frames before show through, see steady.wgsl, and would blur what is fast.)
  let gust = gusts(p);
  let sway = tall * (0.6 * gust + 0.13 * gust * sin(look.sky_horizon.w * 2.3 + 40.0 * (p.x + p.y)));
  var level = 1.0;
  for (var k = 0; k < rows; k++) {
    let row = first + f32(k);
    let far = (row - u) * gap;
    level = 1.0 - far * sinks;
    if (level <= -0.2) {
      break;
    }
    let y = start.y + way.y / ahead * far + sway * level * abs(level);
    if (heads > 0.0) {
      let spot = y / HEAD_APART + 0.41 * row;
      let one = vec2f(floor(spot), row * onward);
      let which = ihash(one, 199u);
      if (which < heads) {
        let off = vec2f((spot - one.x - 0.3 - 0.4 * fract(which * 91.0)) * HEAD_APART, (level - 0.95 + 0.4 * fract(which * 57.0)) * tall * 0.8);
        // (Seen from above and aside; petals round a darker middle, or it is a plain disc.)
        let r2 = dot(off, off) / (HEAD_APART * HEAD_APART * 0.036);
        if (r2 < 1.0) {
          let petals = 0.78 + 0.22 * cos(6.0 * atan2(off.y, off.x) + which * 90.0);
          if (r2 < petals) {
            return vec4f(level, select(0.75 + 0.25 * petals, 0.5, r2 < 0.09), fract(which * 31.7), 2.0);
          }
        }
      }
    }
    // (They lean this way and that, in tufts.)
    let q = (y + 0.6 * tall * level * abs(level) * (noise(vec2f(y * 0.26 / gap, row * 0.7)) - 0.5)) / wide + 0.37 * row;
    let id = vec2f(floor(q), row * onward);
    let chance = ihash(id, 227u);
    // (Each a little before or behind its row, or their tops lie in lines.)
    let own = far + (fract(chance * 13.7) - 0.5) * 1.6 * gap;
    let high = 1.0 - own * sinks;
    let up = high / (1.0 - 0.6 * chance * chance);
    if (own > 0.0 && up > 0.0 && up < 1.0) {
      // Narrower toward the tip, and bent over there.
      let bent = (fract(chance * 7.3) - 0.5) * 0.6 * up * up;
      if (abs(q - id.x - 0.5 - bent) < 0.34 * (1.0 - up * up) + 0.05) {
        return vec4f(high, up, fract(chance * 31.7), 1.0);
      }
    }
  }
  return vec4f(max(level, 0.0), 0.0, 0.5, 0.0);
}

// The crops that are not green, where farmland() last looked: x, how far rape in flower; y, ripe
// wheat. And how high up them the line of sight comes in: 1 over their tops, less through
// the side of the field.
var<private> cropped: vec2f = vec2f(0.0);
// How far farmland() last found a field that is not ploughed, whatever its colour: stubble
// and seedbeds stand up from the ground too, if less than grass.
var<private> stubbly: f32 = 0.0;
// Where it is grass or stubble whatever its colour, dry in autumn too: only the coast says so (see close_ground).
var<private> grassy: f32 = 0.0;
// Bare soil, where farmland() last looked: x, how far it is that (0 under snow); y, how rough, 1
// ploughed, less where it is harrowed and sown; z, how far across the rows. And the way across them.
var<private> soil: vec3f = vec3f(0.0);
var<private> soil_across: vec2f = vec2f(1.0, 0.0);
var<private> crop_side: f32 = 1.0;
// How high up what stands there grass_before() last met it, as a share of its height.
var<private> stood: f32 = 1.0;
const RAPE_TALL = 1.6; // as a share of SWARD_TALL: some 1.3 m
const WHEAT_TALL = 1.0;

// The grain of what stands close together at `p`, heads or tufts and the gaps between them,
// 0 on average, seen along `d`. They stand up, so a slanting line of sight does not flatten
// them as it does the ground: the grain is drawn out along it, by whole doublings, and is as
// round on the screen as from above. Where it is finer than a pixel it fades to nothing.
fn stood_grain(p: vec2f, d: vec3f, fp: f32, across: f32) -> f32 {
  // (Along the nearest of eight directions, or it would swim as the eye turns.)
  // (And where one gives way to the next, along no straight line.)
  let ragged = noise(p * 9.0);
  let turn = 0.3927 * floor(atan2(d.z, d.x) / 0.3927 + noise(p * 0.7 + 5.3) + 0.5 * ragged);
  let along = vec2f(cos(turn), sin(turn));
  let drawn = exp2(floor(clamp(log2(max(fp / across, 1.0)) + 0.9 * ragged - 0.4, 0.0, 5.0)));
  let g = vec2f(along.x * p.y - along.y * p.x, dot(along, p) / drawn);
  let q = vec2f(g.x + 0.31 * g.y, g.y - 0.31 * g.x);
  let seen = max(across, 0.7 * fp / drawn);
  var n = 0.0;
  if (seen < 0.028) {
    n += 0.12 * (fine(noise(g * 36.0 + vec2f(5.2, 1.4)), 0.028, seen) - 0.5);
  }
  if (seen < 0.0125) {
    n += 0.3 * (fine(noise(q * 80.0 + vec2f(3.3, 8.8)), 0.0125, seen) - 0.5);
  }
  if (seen < 0.0055) {
    n += 0.6 * (fine(noise(g * 185.0 + vec2f(1.9, 6.1)), 0.0055, seen) - 0.5);
  }
  if (seen < 0.0024) {
    n += 1.1 * (fine(noise(q * 420.0 + vec2f(7.7, 2.4)), 0.0024, seen) - 0.5);
  }
  return n;
}

// The same in grass and young corn, as a tint: tufts, and the shade between them. It takes over
// where sward() ends (see past_sward), with less contrast than in the crops, as in photographs.
const TURF_SEEN = 0.0125; // a pixel's width there, from which it is all one green
fn turf_tint(p: vec2f, d: vec3f, fp: f32, across: f32) -> vec3f {
  // (Fainter nearer by, where a tuft is some pixels wide, or the ground is mottled.)
  let strong = mix(0.6, 1.0, smoothstep(0.0008, 0.0035, across));
  return max(1.0 + strong * stood_grain(p, d, fp, across) * vec3f(1.35, 1.16, 1.28), vec3f(0.3));
}

// How far the grain that lies flat on the ground gives way to that which stands: the
// line of sight draws the first out into streaks.
fn past_sward(fp: f32) -> f32 {
  return smoothstep(0.1 * SWARD_SEEN, 0.5 * SWARD_SEEN, fp);
}

// How far the clods that lie flat on the ground, shaped by the sun, give way to standing ones.
fn past_soil(fp: f32) -> f32 {
  return smoothstep(0.0011, 0.0036, fp);
}

// How much wider the pixels really drawn are than PIXEL_ANGLE, for lines so fine and even that
// they would beat against them in false rings. Where the land isn't joined to the frames before
// (at Low, and on devices of the compatibility level) it is drawn at half the picture's height
// or less, with nothing to smooth such lines.
fn drawn_coarser() -> f32 {
  let angle = 2.0 * length(look.ray_y.xyz) / max(look.detail.z, 1.0);
  return max(1.0, angle * select(3.2, 1.0, look.aside.z > 0.5) / PIXEL_ANGLE);
}

// Ploughed or sown soil at `p`, seen along `d`, as a tint: clods with their shade between them,
// in furrows or in the drill's fine rows. The clods stand up, so they are as round on the screen
// as from above; the furrows do lie flat, and each kind is seen as far off as a pixel is narrower
// than it, measured across them: looking along the rows, much further than over them.
// (After photographs from Wikimedia Commons: see docs/photorealism-plan.md.)
fn soil_tint(p: vec2f, d: vec3f, fp: f32, across: f32) -> vec3f {
  let over = dot(normalize(d.xz + vec2f(1e-5, 0.0)), soil_across);
  let wide = drawn_coarser() * sqrt(mix(across * across, fp * fp, over * over));
  // (Close by they are solid, each with its side to the sun: see field_work.)
  let far = past_soil(fp);
  var clods = 0.0;
  if (far > 0.0) {
    clods = far * mix(0.45, 1.0, smoothstep(0.0007, 0.0028, across)) * stood_grain(p, d, fp, across);
  }
  var n = mix(1.25, 2.1, soil.y) * clods;
  // (Low sun across them shows them best.)
  let lit = 0.6 + 0.4 * abs(dot(toward_sun(), soil_across));
  let x = soil.z + 0.0035 * soil.y * clods;
  let apart = select(0.0048, 0.0095, soil.y > 0.5);
  if (wide < apart) {
    n += mix(0.3, 0.42, soil.y) * lit * (fine(0.5 + 0.5 * sin(x * 6.2831853 / apart), apart, wide) - 0.5);
  }
  if (wide < 4.0 * apart) {
    // The passes of the plough or the drill, each with its deeper furrow.
    let part = fract(x / (4.0 * apart));
    let deep = smoothstep(0.0, 0.12, part) * smoothstep(0.42, 0.3, part) - 0.3;
    n -= mix(0.13, 0.2, soil.y) * lit * deep * smoothstep(4.0 * apart, apart, wide);
  }
  // (The shade is a little bluer than the soil, not black.)
  return clamp(1.0 + n * vec3f(1.04, 1.0, 0.94), vec3f(0.3), vec3f(1.8));
}

// Rape in flower, or ripe wheat, at `p`, seen along `d`, as a tint of the field's own colour:
// heads in the sun and the gaps between them, dark green in the one and brown in the
// other. A speckle, finer than which nothing is seen from further off than some 40 m, and
// which fades to the field's colour, not to a smear; nearer, plant by plant.
// (After photographs from Wikimedia Commons: see docs/photorealism-plan.md.)
fn crop_tint(p: vec2f, d: vec3f, fp: f32, across: f32) -> vec3f {
  let rape = cropped.x > cropped.y;
  // (Over a brow within the field only the heads are seen: those before hide the stems.)
  let side = min(crop_side, mix(0.88, 1.0, stood));
  var tint = vec3f(1.0);
  let steep = smoothstep(0.55, 0.8, -d.y);
  let near = smoothstep(BLADES_SEEN, 0.45 * BLADES_SEEN, across) * (1.0 - steep);
  if (near < 1.0) {
    let n = stood_grain(p, d, fp, across);
    let lit = clamp(0.68 + n, 0.0, 1.0);
    tint = select(mix(vec3f(0.5, 0.42, 0.32), vec3f(1.235, 1.273, 1.32), lit), mix(vec3f(0.4, 0.58, 0.8), vec3f(1.282, 1.198, 1.094), lit), rape);
    let above = steep * smoothstep(BLADES_SEEN, 0.45 * BLADES_SEEN, across);
    if (above > 0.0) {
      tint = mix(tint, crop_heads(p, across, rape), above);
    }
    // Through the field's side, the stems.
    tint *= mix(select(vec3f(0.66, 0.6, 0.52), vec3f(0.36, 0.6, 1.5), rape), vec3f(1.0), smoothstep(0.35, 0.85, side));
  }
  if (near > 0.0) {
    tint = mix(tint, crop_plants(p, d, side, fp, across, rape), near);
  }
  return tint;
}

// The heads from straight above, where no row stands up before the next: round ones, each at a
// place of its own, over the leaves or the straw.
fn crop_heads(p: vec2f, across: f32, rape: bool) -> vec3f {
  let wide = 1.25 * blade_width(p, across, select(0.0004, 0.0011, rape));
  let q = vec2f(0.8507 * p.x - 0.5257 * p.y, 0.5257 * p.x + 0.8507 * p.y) / wide;
  let id = floor(q - 0.5);
  let ragged = noise(q * 4.3 + 1.7) + noise(q * 9.1 + 6.4) - 1.0;
  var top = 0.0;
  for (var k = 0; k < 4; k++) {
    let cell = id + vec2f(f32(k & 1), f32(k >> 1u));
    let chance = ihash(cell, 239u);
    let off = q - cell - 0.5 - 0.9 * (vec2f(fract(chance * 17.3), fract(chance * 91.7)) - 0.5);
    let size = 0.36 + 0.34 * fract(chance * 41.9);
    // (The higher heads are the lighter, and hide those beside them.)
    let ball = 1.0 - dot(off, off) / (size * size) + 0.8 * ragged;
    if (ball > 0.0) {
      top = max(top, (0.62 + 0.38 * sqrt(min(ball, 1.0))) * (0.78 + 0.44 * fract(chance * 31.7)));
    }
  }
  if (top <= 0.0) {
    return select(vec3f(0.6, 0.5, 0.38), vec3f(0.36, 0.5, 0.8), rape);
  }
  if (across < 0.00025) {
    let bits = noise(q * select(7.0, 5.0, rape) + 3.7);
    top *= mix(1.0, 0.66 + 0.68 * bits, smoothstep(0.00025, 0.0001, across));
  }
  return select(vec3f(1.3, 1.33, 1.4), vec3f(1.36, 1.28, 1.12), rape) * top;
}

// The same, plant by plant, in rows across the view (see blades): heads of rape, each a loose
// cone of flowers on a green stem with leaves; ears of wheat, nodding on their straws.
fn crop_plants(p: vec2f, d: vec3f, side: f32, fp: f32, across: f32, rape: bool) -> vec3f {
  let least = select(0.00024, 0.0011, rape);
  let wide = blade_width(p, across, least);
  // (Fewer rows are looked at below High, so they stand further apart.)
  let gap = blade_width(p, 0.5 * fp, 0.0009) * select(1.5, 1.0, high_detail());
  let tall = SWARD_TALL * select(WHEAT_TALL, RAPE_TALL, rape);
  let turn = abs(d.x) * (0.45 + 1.1 * noise(p * 0.2 / gap + 5.3)) < abs(d.z);
  let way = select(d.xz, d.zx, turn);
  let start = select(p, p.yx, turn);
  let onward = select(-1.0, 1.0, way.x > 0.0);
  let ahead = max(abs(way.x), 1e-3);
  let sinks = max(-d.y, 0.1) / ahead / tall;
  let u = start.x * onward / gap;
  let first = floor(u) + 1.0;
  let gust = gusts(p);
  let sway = tall * (0.3 * gust + 0.07 * gust * sin(look.sky_horizon.w * 2.3 + 40.0 * (p.x + p.y)));
  // (A head is never flatter than it is wide, or it would be a dash.)
  let long = max(select(0.12, 0.24, rape), select(1.7, 1.1, rape) * wide / tall);
  var level = side;
  for (var k = 0; k < select(5, 7, high_detail()); k++) {
    let row = first + f32(k);
    let far = (row - u) * gap;
    level = side - far * sinks;
    if (level <= -0.2) {
      break;
    }
    let y = start.y + way.y / ahead * far + sway * level * abs(level);
    // (Each row begins at a place of its own, or the plants stand in lines toward the eye.)
    let q = y / wide + ihash(vec2f(row * onward, 11.0), 229u);
    let id = floor(q);
    let chance = ihash(vec2f(id, row * onward), 227u);
    let own = far + (fract(chance * 13.7) - 0.5) * 1.6 * gap;
    let high = side - own * sinks;
    if (own <= 0.0 || high <= 0.0 || (high_detail() && fract(chance * 51.3) < 0.2)) {
      continue;
    }
    let down = (1.0 - 0.4 * chance - high) / long; // from the top of its head, 1 at its foot
    if (down < 0.0) {
      continue;
    }
    let lean = (fract(chance * 7.3) - 0.5) * 0.5;
    if (down < 1.0) {
      let up = 1.0 - down;
      let x = q - id - 0.5 - lean * select(up * up, 0.3 * up, rape);
      let half = select(0.3 * sqrt(4.0 * down * up), 0.5 * sqrt(1.0 - up * up) * (1.0 - 0.4 * down * down), rape);
      if (abs(x) < half) {
        // Lit from above, darker beneath; close by, flower by flower and grain by grain.
        var lit = (0.6 + 0.5 * up) * (0.76 + 0.48 * fract(chance * 31.7)) * (0.55 + 0.45 * high);
        if (across < 0.00025) {
          let bits = noise(vec2f(x * select(5.0, 9.0, rape), down * select(9.0, 7.0, rape)) + chance * 90.0);
          lit *= mix(1.0, 0.68 + 0.64 * bits, smoothstep(0.00025, 0.0001, across));
        }
        return select(vec3f(1.62, 1.66, 1.75), vec3f(1.6, 1.5, 1.3), rape) * lit;
      }
    } else {
      let x = abs(q - id - 0.5);
      let leaf = 0.34 * ihash(vec2f(id + floor(high * 5.0) * 37.0, row), 233u);
      if (x < select(0.13, 0.1 + leaf, rape)) {
        return select(vec3f(1.02, 0.96, 0.84), vec3f(0.36, 0.62, 1.9), rape) * (0.4 + 0.75 * high);
      }
    }
  }
  return select(vec3f(0.5, 0.42, 0.32), vec3f(0.3, 0.42, 0.8), rape) * (0.6 + 0.7 * max(level, 0.0));
}

// The wind over the grass at `p`: gusts of some 20 m that go across the land, 0 to 1.
fn gusts(p: vec2f) -> f32 {
  let t = look.sky_horizon.w;
  return noise(p * vec2f(5.2, 6.1) - vec2f(0.4, 0.22) * t);
}

// How wide blades() are to be at `p`, where a pixel is `across`: as they are, or as
// tufts of them, twice as wide each time they would be finer than a few pixels.
fn blade_width(p: vec2f, across: f32, least: f32) -> f32 {
  return least * exp2(floor(max(log2(across * 3.0 / least), 0.0) + 0.9 * noise(p * 260.0)));
}

// How tall the grass or the crop at `p` stands, on ground `h` high, as a share of SWARD_TALL (see growing).
fn grown_tall(p: vec2f, h: f32, farm: bool) -> f32 {
  if (!farm) {
    return 0.75 * smoothstep(0.62, 0.5, alp(p, h)) * (0.45 + 0.75 * noise(p * 2.9 + vec2f(6.1, 2.4)));
  }
  let f = field_at(p);
  let pick = hash2(f.cell + 61.0);
  var tall = select(select(0.6, 0.75, pick >= 0.6), 0.95, pick >= 0.74);
  tall = select(select(tall, 0.4, pick >= 0.2), 0.3, pick >= 0.4);
  if (pick >= 0.8) {
    tall = 0.0; // ploughed, or vines
  } else if (pick >= 0.6) {
    tall = mix(mix(select(WHEAT_TALL, RAPE_TALL, pick >= 0.74), select(0.75, RAPE_TALL, pick >= 0.74), spring()), 0.25, autumn());
  }
  return max(tall, 0.95 * smoothstep(0.045, 0.02, f.border)) * off_lane(f.lane);
}

// Whether grass standing at `p` hides what lies behind it from a ray along `d` that passes
// there `gap` over the ground and does not meet it: the few rows just before, each blade
// of its own height. blades() begins at the tips, as if the ground lay so high, so without
// this none stands up before a trunk, a hedge or the land beyond a rise.
fn grass_before(p: vec2f, d: vec3f, gap: f32, across: f32, h: f32, farm: bool) -> bool {
  let tall = SWARD_TALL * grown_tall(p, h, farm) * (1.0 - winter());
  if (gap >= tall) {
    return false;
  }
  let turn = abs(d.x) < abs(d.z);
  let way = select(d.xz, d.zx, turn);
  let start = select(p, p.yx, turn);
  let onward = select(-1.0, 1.0, way.x > 0.0);
  let ahead = max(abs(way.x), 1e-3);
  let apart = 0.003;
  let rape = tall > 1.2 * SWARD_TALL;
  let wide = blade_width(p, 0.6 * across, select(BLADE, 0.0011, rape));
  let u = start.x * onward / apart;
  let sway = 0.6 * tall * gusts(p);
  for (var k = 0; k < 5; k++) {
    let row = floor(u) - f32(k);
    let far = (row - u) * apart;
    let level = (gap - min(far, 0.0) * max(-d.y, 0.0) / ahead) / tall;
    if (level >= 1.0) {
      break;
    }
    let y = start.y + way.y / ahead * far + sway * level * level;
    let q = y / wide + 0.37 * row;
    let id = vec2f(floor(q), row * onward);
    let chance = ihash(id, 227u);
    // (In tufts, or their tops make a hem.)
    let high = (1.0 - 0.6 * chance * chance) * (0.4 + 0.6 * noise(vec2f(y * 90.0, row * 0.7)));
    let up = level / high;
    let bent = (fract(chance * 7.3) - 0.5) * 0.6 * up * up;
    // (Rape ends in round heads.)
    if (up < 1.0 && abs(q - id.x - 0.5 - bent) < select(0.36 * (1.0 - up * up) + 0.06, 0.5 * sqrt(1.0 - up), rape)) {
      stood = level;
      return true;
    }
  }
  return false;
}

// The rough grass on the banks of the lakes, `away` from the water (see
// lake_bank), and along the fields' borders: in tussocks, lusher toward the edge.
// (Each layer finer than the last, or from close by it is a blur beside sharp fields.
fn rough_grass(p: vec2f, fp: f32, away: f32) -> vec3f {
  // None is worked out where it is finer than a pixel.)
  var tussocks = 0.5;
  if (fp < 0.43) {
    tussocks += 0.35 * (fine(noise(p * 2.3 + vec2f(5.7, 3.8)), 0.43, fp) - 0.5);
  }
  if (fp < 0.09) {
    tussocks += 0.35 * (fine(noise(p * 11.0), 0.09, fp) - 0.5);
  }
  if (fp < 0.023) {
    tussocks += 0.6 * (fine(noise(vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 43.0 + vec2f(2.9, 7.1)), 0.023, fp) - 0.5);
  }
  if (fp < 0.0085) {
    tussocks += 0.5 * (fine(noise(vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) * 118.0), 0.0085, fp) - 0.5);
  }
  tussocks = clamp(tussocks, 0.0, 1.0);
  var rough = mix(vec3f(0.27, 0.34, 0.15), vec3f(0.44, 0.42, 0.23), smoothstep(0.3, 0.7, tussocks));
  rough = mix(rough, mix(vec3f(0.22, 0.31, 0.11), vec3f(0.36, 0.38, 0.18), smoothstep(0.3, 0.7, tussocks)), 0.8 * spring());
  let dry = max(autumn(), winter());
  rough = mix(rough, mix(vec3f(0.36, 0.34, 0.16), vec3f(0.53, 0.47, 0.29), smoothstep(0.3, 0.7, tussocks)), 0.75 * dry);
  rough = mix(rough, vec3f(0.22, 0.32, 0.13), smoothstep(0.06, 0.0, away) * (0.7 - 0.4 * dry) * (1.0 - winter()));
  return lay_snow(rough * (0.85 + 0.3 * tussocks), p, fp, 0.99 - 0.12 * smoothstep(0.45, 0.8, tussocks));
}

// Bushes crowding one another, painted flat: x, how light the leaves are; y,
// whether there is a crown here at all; z, 0 to 1, different for each.
fn bush_crowns(p: vec2f, fp: f32) -> vec3f {
  let q = p / 0.095;
  let c0 = floor(q - 0.5);
  // Their outlines uneven, as the boughs are.
  let boughs = vec2f(noise(p * 46.0 + vec2f(5.3, 1.9)), noise(p * 46.0 + vec2f(1.7, 8.2))) - 0.5;
  var top = 0.0;
  var spot = vec2f(0.0);
  var id = c0;
  for (var j = 0; j <= 1; j++) {
    for (var i = 0; i <= 1; i++) {
      let c = c0 + vec2f(f32(i), f32(j));
      let centre = c + 0.5 + (vec2f(ihash(c, 83u), ihash(c, 89u)) - 0.5) * 0.6;
      let size = 0.46 + 0.24 * ihash(c, 97u);
      let off = (q - centre) / size + boughs * 0.55;
      let h = size * sqrt(max(1.0 - dot(off, off), 0.0));
      if (h > top) {
        top = h;
        spot = off;
        id = c;
      }
    }
  }
  let up = sqrt(max(1.0 - dot(spot, spot), 0.0));
  let sprays = fine(noise(p * 130.0), 0.0077, fp);
  let lit = max(dot(normalize(vec3f(spot.x, up + 0.25, spot.y)), look.sun.xyz), 0.0);
  return vec3f((0.6 + 0.65 * lit) * (0.72 + 0.28 * up) * (0.78 + 0.44 * sprays), smoothstep(0.0, 0.16, top), ihash(id, 101u));
}

// Shingle at `p`: stones from grey to brown, `wet` 0 to 1 darker and browner.
fn shingle(p: vec2f, fp: f32, wet: f32) -> vec3f {
  var stones = 0.5;
  if (fp < 0.09) {
    stones += 0.5 * (fine(noise(p * 11.0 + vec2f(4.2, 0.9)), 0.09, fp) - 0.5);
  }
  if (fp < 0.013) {
    stones += 0.9 * (fine(noise(vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 78.0), 0.013, fp) - 0.5);
  }
  return mix(vec3f(0.29, 0.265, 0.22), vec3f(0.5, 0.48, 0.43), clamp(stones, 0.0, 1.0)) * mix(vec3f(1.0), vec3f(0.56, 0.53, 0.48), wet);
}

// The bank `c` at `p`, `away` from the water, with the strand along it: shingle,
// here a wide spit and there hardly any, wet where the water laps; none among
// the `reeds`.
fn strand(c: vec3f, p: vec2f, fp: f32, away: f32, farm: bool, reeds: f32) -> vec3f {
  if (away > 0.034 || reeds >= 1.0) {
    return c;
  }
  let wide = select(0.007, 0.004, farm) + select(0.024, 0.013, farm) * smoothstep(0.35, 0.72, noise(p * 0.8 + vec2f(2.7, 6.6)));
  let ragged = 0.006 * (noise(p * 9.0 + vec2f(7.3, 1.8)) - 0.5);
  let there = smoothstep(wide + 0.002, wide * 0.7, away + ragged) * (1.0 - reeds);
  if (there <= 0.0) {
    return c;
  }
  let wet = smoothstep(0.0065, 0.002, away + 0.5 * ragged) * (1.0 - winter()); // (the ice laps at nothing)
  return mix(c, lay_snow(shingle(p, fp, wet), p, fp, 0.9 * (1.0 - wet)), there);
}

// The ground `c` with the thickets and the reeds of a lake's `bank` (see
// lake_bank) painted on it, `much` of them.
fn bank_plants(c: vec3f, p: vec2f, fp: f32, bank: vec3f, much: f32) -> vec3f {
  var out = c;
  if (bank.y > 0.0) {
    let grown = scrub(p, bank.y);
    let far = smoothstep(0.02, 0.07, fp);
    var cover = mix(smoothstep(0.0, 0.3, grown.x), 0.65 * bank.y, far);
    var leaves = mix(alder(), willow(), mix(grown.y, 0.4, smoothstep(0.05, 0.2, fp))) * 1.1 * frosted_flat();
    if (far < 1.0 && much > 0.0) {
      // Between the crowns shade; in winter the snow shows through there.
      let bush = bush_crowns(p, fp);
      let gap = mix(0.5, 0.75, max(hoarfrost(), 0.4 * winter()));
      let lit = mix(gap, bush.x, bush.y) * (0.85 + 0.3 * bush.z);
      leaves *= mix(mix(lit, 0.95, 0.4 * hoarfrost()), 0.9, far);
      let twigs = bush.y * (0.62 + 0.3 * smoothstep(0.55, 1.0, bush.x)); // bare, they can be seen through
      cover = mix(cover * mix(1.0, 0.35 + 0.65 * twigs, winter()), cover, far);
    }
    out = mix(out, leaves, cover * much);
  }
  var reeds = mix(reed(), REED_PLUMES, 0.35 * (1.0 - 0.6 * winter()));
  if (winter() > 0.0 && bank.z * much > 0.0) {
    // Broken down in tufts, with snow between them.
    reeds *= mix(1.0, 0.7 + 0.6 * fine(noise(p * 13.0 + vec2f(3.1, 8.7)), 0.077, fp), winter());
    reeds = lay_snow(reeds, p, fp, 0.35);
  }
  return mix(out, reeds, bank.z * much);
}

// Where scrub gathers along the borders of the fields and round the woods:
// above about 0.5, and between lie open stretches.
fn scrub_patches(p: vec2f) -> f32 {
  return noise(vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 1.3 + vec2f(3.4, 6.8));
}

// The thicket (see there) of scrub at `p` among the fields, where it grows
// `thick`, 0 to 1: in clumps, closed in the middle, with not one stray bush
// where it is 0.
fn scrub(p: vec2f, thick: f32) -> vec2f {
  if (thick <= 0.0) {
    return vec2f(0.0);
  }
  return thicket(p, 1.2 * thick - 0.35);
}

// The bushes of the hedges and thickets among the fields, each a round crown of
// its own, ragged, with dark gaps between them: x, how high they stand at `p`,
// 0 to 1; y, how far up its crown this is; z, 0 to 1, different for each (of
// what kind it is). `full`, with the sprays of leaves too.
// They repeat every BUSHES_ROUND bushes, some 200 m, so that a table can hold
// their heights: a ray on its way asks for them at every step, and working them
// out each time took a tenth of the whole picture's time.
const BUSHES_ROUND = 32.0;
const BUSH_ROW = SHADE_ROW + NOISE_SIDE; // where in the noise's texture the table is

// `p` among the bushes, one to each square.
fn bush_place(p: vec2f) -> vec2f {
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) / (0.062 * BUSHES_ROUND);
  return (q - floor(q)) * BUSHES_ROUND;
}

fn hedge_bushes(p: vec2f, lod: f32, full: bool) -> vec3f {
  if (ray_height >= 0.0) {
    let t = bush_place(p) * (f32(NOISE_SIDE) / BUSHES_ROUND);
    let i = floor(t);
    let u = t - i;
    let h = textureLoad(noise_table, (vec2i(i) & vec2i(NOISE_SIDE - 1)) + vec2i(0, BUSH_ROW), 0);
    let across = mix(h.xz, h.yw, u.x);
    return vec3f(mix(across.x, across.y, u.y), 0.5, 0.5);
  }
  return bushes_at(bush_place(p), p, lod, full);
}

// The same, worked out: `q`, the place among the bushes (see bush_place).
fn bushes_at(q: vec2f, p: vec2f, lod: f32, full: bool) -> vec3f {
  let c0 = floor(q - 0.5);
  let boughs = noise(q * 3.6 + vec2f(5.3, 1.9));
  let ragged = vec2f(boughs, noise(q.yx * 2.9 + vec2f(1.7, 8.2))) - 0.5;
  var top = 0.0;
  var up = 0.0;
  var id = c0;
  for (var k = 0; k < 4; k++) {
    let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
    let round = c - BUSHES_ROUND * floor(c / BUSHES_ROUND);
    // (One draw does for all of a bush.)
    let size = ihash(round, 97u);
    let more = fract(size * vec3f(37.31, 151.7, 613.9));
    let centre = c + 0.25 + more.xy * 0.5;
    let off = (q - centre) / (0.5 + 0.22 * size) + ragged * 0.62;
    let r2 = dot(off, off);
    if (r2 < 1.0) {
      let dome = sqrt(1.0 - r2);
      let h = dome * (0.5 + 0.5 * size * more.z);
      if (h > top) {
        top = h;
        up = dome;
        id = round;
      }
    }
  }
  var sprays = 0.5;
  if (full && lod < 0.008) {
    sprays = fine(noise(p * 150.0 + vec2f(3.0, 7.0)), 0.0067, lod);
  }
  let leaves = 0.55 * (boughs - 0.5) + 0.5 * (sprays - 0.5);
  return vec3f(clamp(0.2 + 0.8 * top + 0.28 * leaves, 0.0, 1.0), clamp(up + 0.7 * leaves, 0.0, 1.0), ihash(id, 107u));
}

// How high above the ground they reach where they grow `thick`, 0 to 1, and
// stand `high` (see above): thinning out into single bushes, not into a wedge.
fn bushes_up(thick: f32, high: f32) -> f32 {
  return clamp(1.7 * thick - 1.0 * (1.0 - high), 0.0, 1.0) * (0.008 + 0.047 * high);
}

// The shrub in square `c` of a grid laid like bush_place's (finer, not repeating): how
// high the ground lies under it, how tall it is (0, none), its sort (0 of the
// hedges and field borders, 1 of the banks and wood edges, 2 dwarf pine and
// alpenrose) with which of that sort's in the fraction, and where in its square
// it stands, across in 32nds and along in the fraction. Worked out once.
const SHRUB_GRID = 0.05;
const SHRUB_ROW = BUSH_ROW + NOISE_SIDE;
fn shrub_made(c: vec2f, farm: bool) -> vec4f {
  let round = c - BUSHES_ROUND * floor(c / BUSHES_ROUND);
  let size = ihash(round, 97u); // (as bushes_at has it, whose shape casts the shadows)
  let more = fract(size * vec3f(37.31, 151.7, 613.9));
  var within = 0.25 + more.xy * 0.5;
  var at = shrub_at(c + within);
  let b = basin(at);
  let level = lake_level(farm);
  if (b < level + 0.006) {
    return vec4f(0.0);
  }
  let h = basin_height(at, farm, b);
  let high = 0.2 + 0.8 * (0.5 + 0.5 * size * more.z);
  let dry = smoothstep(0.75, 0.35, smoothstep(level + 0.1, level, b));
  let bank = lake_bank(at, b - level, farm);
  var tall = 0.0;
  var sort = 0.0;
  var which = ihash(round, 107u);
  if (farm) {
    let stands = wood_stands(at);
    let f = field_among(at, swells_here);
    let clear = off_lane(f.lane);
    var hedge = 0.0;
    if (f.edge < 0.1) {
      let width = hedge_wide(at);
      hedge = sqrt(smoothstep(width, width * 0.35, f.edge)) * hedge_stands(at) * dry * clear * (1.0 - bank.x);
    }
    let wooded = sqrt(smoothstep(0.575, 0.625, stands)) * dry;
    let grown = field_scrub(at, f, stands, wooded, bank.x, dry * clear);
    tall = bushes_up(max(hedge, 1.2 * grown), high) * hedge_grown(at);
    if (tall == 0.0 && dry > 0.5 && clear > 0.9) {
      // One standing alone.
      let lone = lone_bush(floor(at / LONE_BUSH_GRID));
      let q = shrub_among(lone.xy);
      if (lone.z > 0.0 && all(floor(q) == c)) {
        within = clamp(q - c, vec2f(0.25), vec2f(0.75));
        tall = lone.z * (0.65 + 0.5 * lone.w);
      }
    }
  } else {
    let a = alp(at, h);
    let stands = fir_stands_about(at, a, b - level);
    let wooded = sqrt(smoothstep(0.48, 0.545, stands));
    let green = 0.22 * smoothstep(0.42, 0.47, stands) * (1.0 - wooded) * smoothstep(0.66, 0.5, a);
    // (Of a few spots in the square the one where they grow highest: they are
    // small for it, and at one spot most would be missed.)
    var edge = vec2f(0.0);
    var low = vec2f(0.0);
    let dwarf = dwarf_pines(at, a) * (1.0 - wooded) * dry;
    for (var k = 0; k < 4 && green + dwarf > 0.0; k++) {
      let spot = vec2f(0.25 + 0.5 * f32(k & 1), 0.25 + 0.5 * f32(k >> 1)) + 0.2 * (more.xy - 0.5);
      let e = thicket(shrub_at(c + spot) * 1.3, green * 0.75) * step(0.001, green);
      let l = thicket(shrub_at(c + spot), dwarf) * step(0.001, dwarf);
      if (max(e.x, l.x) > max(edge.x, low.x)) {
        edge = e;
        low = l;
        within = spot;
      }
    }
    tall = 0.055 * edge.x * (0.7 + 0.5 * high);
    sort = 1.0;
    which = edge.y;
    if (0.04 * low.x > tall) {
      tall = 0.04 * low.x * (0.7 + 0.5 * high);
      sort = 2.0;
      which = low.y;
    }
  }
  if (bank.y > 0.0) {
    let grown = scrub(at, bank.y);
    if (0.06 * grown.x > tall) {
      tall = 0.06 * grown.x * (0.7 + 0.5 * high);
      sort = 1.0;
      which = grown.y;
    }
  }
  if (tall < 0.005) {
    return vec4f(0.0);
  }
  let place = clamp(within, vec2f(0.0), vec2f(0.98));
  return vec4f(h, tall, sort + 0.96 * mix(which, more.z, 0.15), floor(place.x * 32.0) + place.y);
}
// The place `q` among the squares on the land, and back.
fn shrub_at(q: vec2f) -> vec2f {
  return vec2f(0.8 * q.x + 0.6 * q.y, 0.8 * q.y - 0.6 * q.x) * SHRUB_GRID;
}
fn shrub_among(p: vec2f) -> vec2f {
  return vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) / SHRUB_GRID;
}
fn shrub(c: vec2f) -> vec4f {
  return textureLoad(noise_table, (vec2i(c) & vec2i(NOISE_SIDE - 1)) + vec2i(0, SHRUB_ROW), 0);
}

// How thick scrub grows at `p` along the borders of field `f` and round the woods.
fn field_scrub(p: vec2f, f: Field, stands: f32, wooded: f32, on_bank: f32, open: f32) -> f32 {
  let fringe = smoothstep(0.54, 0.575, stands) * (1.0 - smoothstep(0.59, 0.61, stands));
  let margin = max(smoothstep(0.13, 0.04, f.edge), 0.9 * smoothstep(0.12, 0.04, f.border)) * (1.0 - on_bank);
  let edgy = max(margin, fringe) * (1.0 - wooded) * open;
  if (edgy > 0.15) {
    let thick = smoothstep(0.15, 0.6, edgy * smoothstep(0.44, 0.56, scrub_patches(p)));
    // (Its edge uneven; what grows in it is the bushes' own shape.)
    if (thick > 0.1) {
      return sqrt(clamp(1.8 * thick - 0.95 + 1.5 * (noise(p * 13.0 + vec2f(3.3, 8.1)) - 0.5), 0.0, 1.0));
    }
  }
  return 0.0;
}

// How far a hedge reaches to either side of its line at `p`.
fn hedge_wide(p: vec2f) -> f32 {
  return 0.034 + 0.05 * noise(p * 5.0) + 0.04 * smoothstep(0.35, 0.8, noise(p * 1.7 + vec2f(8.3, 2.9)));
}

// Along a hedge's line at `p`, how much of it stands there: none in the gaps, thinning
// out toward them, or it would end as if cut off.
fn hedge_stands(p: vec2f) -> f32 {
  return smoothstep(0.2, 0.33, noise(p * 0.9 + vec2f(3.0, 0.0)));
}

// How tall the shrubs are let grow round `p`, against the tallest: one hedge is cut or
// young, the next has not been touched for years, and each goes up and down. (Never much
// lower: a low shrub is narrow as well, and the hedge would fall apart into dots.)
fn hedge_grown(p: vec2f) -> f32 {
  return clamp(0.72 + 0.5 * (noise(p * 0.55 + vec2f(1.6, 7.3)) - 0.3) + 0.5 * (noise(p * 3.3 + vec2f(5.9, 0.4)) - 0.4), 0.62, 1.12);
}

// Whether the bank of a lake has a tree at `at`, `pick` its plot's chance.
fn bank_tree(pick: f32, at: vec2f) -> bool {
  return pick < BANK_TREES * lake_bank(at, basin(at) - lake_level(true), true).y;
}

// On how many of the worked fields the wind leaves only a thin layer of snow in winter.
const THIN_SNOW = 0.75;

// The rows of a vineyard, 1 along the middle of a row: evenly apart. (Along
// the contour lines they ran together on steep ground, parted on level, and
// crossed on every saddle.)
fn vine_rows(p: vec2f, f: Field) -> f32 {
  return 0.5 + 0.5 * sin((dot(p, field_rows(f)) + 0.05 * noise(p * 0.8)) * 6.2831853 * 11.0);
}

// A soft edge broken up into tufts, `soft` how far it has come, 0 to 1: with
// distance, as the tufts grow finer than a pixel, soft again.
fn tufted(soft: f32, p: vec2f, fp: f32) -> f32 {
  if (soft <= 0.0 || soft >= 1.0 || fp > 0.045) {
    return soft;
  }
  let ragged = 0.55 * noise(p * 21.0 + vec2f(4.1, 9.7)) + 0.45 * noise(vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) * 57.0);
  return mix(smoothstep(0.42, 0.58, soft + 0.9 * (ragged - 0.5)), soft, smoothstep(0.015, 0.045, fp));
}

// What the work on a field leaves to see in it, as a factor on its colour; `i`,
// its crop. After aerial photographs from Wikimedia Commons (Grindon, Dülmen):
// through what is sown run the sprayer's wheel tracks, in thin pairs far
// apart, along the rows and once round the field; a mown meadow lies in broad
// swaths, stubble in the combine's, with straw between; ploughed land is clods
// in furrows; a pasture has no lines at all.
// `bare`, whether what is sown is not up yet.
fn field_work(p: vec2f, f: Field, i: i32, fp: f32, bare: bool) -> vec3f {
  if (fp > 0.2 || i == 6) {
    return vec3f(1.0);
  }
  let cut = max(autumn(), winter());
  let across = field_rows(f);
  let x = dot(p, across) + 0.012 * noise(p * 0.8);
  let y = dot(p, vec2f(-across.y, across.x));
  let calm = 1.0 - 0.7 * winter();
  let ploughed = i == 5 && spring() < 0.5;
  let stubble = i == 2 && cut > 0.5;
  let sown = !ploughed && !stubble && i != 1 && i != 2;
  var out = vec3f(1.0);
  // The headland, worked round the field along its border.
  let head = 0.13;
  let inside = smoothstep(head - 0.004, head + 0.004, f.border);
  if (ploughed) {
    // Each pass of the plough lays the furrows the other way: light and dark by turns.
    out *= 1.0 + 0.09 * (smoothstep(-0.3, 0.3, sin(x / 0.075 * 3.14159265)) - 0.5) * smoothstep(0.075, 0.025, fp) * inside;
  }
  if (sown) {
    // (No thinner than a pixel, but fainter then, or it would break into dots.)
    let bright = cropped.x + cropped.y > 0.5; // (their tracks are seen from further off)
    let thin = max(0.0024, select(1.9, 1.5, bright) * fp);
    let x_pair = abs((fract(x / 0.27) - 0.5) * 0.27);
    let along = smoothstep(thin, 0.3 * thin, abs(x_pair - 0.0095)) * inside;
    let round = smoothstep(thin, 0.3 * thin, abs(abs(f.border - head) - 0.0095));
    let track = max(along, round) * 0.0024 / thin * select(smoothstep(0.012, 0.005, fp), smoothstep(0.03, 0.01, fp), bright);
    // (Dark green in rape, brown in ripe wheat; in green corn the pale soil shows, as in photographs from above.)
    // (In bare soil they are pressed smooth, and a little darker.)
    let green = select(select(vec3f(0.36, 0.56, 1.0), vec3f(0.62, 0.55, 0.46), i == 3), vec3f(1.6, 1.3, 1.5), i == 0 || i == 5);
    out = mix(out, select(green, vec3f(0.7, 0.68, 0.66), bare), track * calm);
  } else if (i == 2) {
    // Each swath one way and the next back, so light and dark by turns.
    let wide = select(0.085, 0.11, stubble);
    let swath = smoothstep(-0.25, 0.25, sin(x / wide * 3.14159265)) - 0.5;
    out *= 1.0 + 0.1 * swath * smoothstep(0.1, 0.03, fp) * inside * calm;
    if (stubble) {
      let straw = smoothstep(0.012, 0.004, abs((fract(x / wide) - 0.5) * wide) + 0.012 * (noise(p * 60.0) - 0.5));
      out *= 1.0 + 0.2 * straw * smoothstep(0.03, 0.01, fp) * calm;
    }
  }
  let earth = ploughed || bare;
  stubbly = select(0.7 * (1.0 - winter()), 0.0, earth);
  soil = vec3f(select(0.0, 1.0 - winter(), earth), select(0.35, 1.0, ploughed), x);
  soil_across = across;
  if (fp >= 0.02 || cropped.x + cropped.y > 0.99) {
    return out; // (see crop_tint)
  }
  if (earth && fp >= 0.0036 && winter() <= 0.0) {
    return out; // (see soil_tint)
  }
  // Close by: clods, straw, ears and blades, each layer only where it is no finer than a pixel.
  let turned = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  var grain = 0.0;
  if (earth) {
    // (Under thin snow the furrows alone; else see soil_tint.)
    if (ploughed && winter() > 0.0) {
      let furrow = 0.5 + 0.5 * sin((x + 0.004 * noise(p * 40.0)) * 6.2831853 / 0.017);
      grain += 0.34 * winter() * (fine(furrow, 0.017, fp) - 0.5);
    }
    // Clods, each lit on the side to the sun and dark on the other, crumbs between them.
    let sun_side = toward_sun() * 0.4;
    let turned_sun = vec2f(0.8 * sun_side.x - 0.6 * sun_side.y, 0.6 * sun_side.x + 0.8 * sun_side.y);
    let rough = select(0.45, 1.0, ploughed);
    grain += 0.14 * rough * (fine(noise(turned * 95.0), 0.0105, fp) - 0.5);
    if (fp < 0.006 && ploughed) {
      let q = p * 170.0 + vec2f(3.1, 0.7);
      grain += 0.7 * (noise(q) - noise(q + sun_side)) * smoothstep(0.006, 0.002, fp);
    }
    if (fp < 0.0036) {
      let q = turned * 370.0 + vec2f(5.3, 2.9);
      grain += 1.1 * rough * (noise(q) - noise(q + turned_sun)) * smoothstep(0.0036, 0.0013, fp);
    }
    if (fp < 0.002) {
      let q = p * 790.0;
      grain += 1.1 * mix(rough, 1.0, 0.4) * (noise(q) - noise(q + sun_side)) * smoothstep(0.002, 0.0007, fp);
    }
    if (fp < 0.0005) {
      let q = turned * 2300.0;
      grain += 0.7 * (noise(q) - noise(q + turned_sun)) * smoothstep(0.0005, 0.00015, fp);
    }
    grain *= 1.0 - past_soil(fp) * (1.0 - winter()); // (see soil_tint)
  } else {
    // (In rows where it is sown or cut, in tufts where it is grass.)
    // (Further off it stands: see turf_tint.)
    if (fp >= 0.5 * SWARD_SEEN && winter() < 0.05) {
      return out;
    }
    let rows = (sown && i != 4) || stubble;
    let q = select(turned * 78.0, vec2f(x * 150.0, y * 48.0), rows);
    grain += select(0.22, 0.28, rows) * (fine(noise(q + vec2f(3.3, 8.8)), select(0.0128, 0.0067, rows), fp) - 0.5);
    if (fp < 0.005) {
      grain += 0.42 * (fine(noise(turned.yx * 205.0 + vec2f(1.9, 6.1)), 0.005, fp) - 0.5);
    }
    if (fp < 0.0022) {
      grain += 0.4 * (fine(noise(vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) * 440.0), 0.0022, fp) - 0.5);
    }
    grain *= 1.0 - past_sward(fp) * (1.0 - winter());
  }
  return out * (1.0 + grain * calm);
}

// How grass and crops at `p` differ from place to place, as a tint: dry, thin
// and pale where the soil is poor, lush and dark where it is damp, in patches
// with ragged borders, some as wide as a house and some as wide as a field.
fn patchwork(p: vec2f, fp: f32) -> vec3f {
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  let bent = q + 0.16 * sin(q.yx * 2.9 + vec2f(0.4, 2.2));
  let n = 0.5 * noise(bent * 0.75 + vec2f(31.7, 5.9)) + 0.32 * fine(noise(p * 2.6 + vec2f(7.3, 40.6)), 0.38, fp) + 0.18 * fine(noise(bent * 8.5 + vec2f(3.4, 1.8)), 0.12, fp);
  return mix(vec3f(1.0), vec3f(1.2, 1.09, 0.95), smoothstep(0.5, 0.72, n)) * mix(vec3f(1.0), vec3f(0.74, 0.86, 0.76), smoothstep(0.48, 0.28, n));
}

// A round bale of hay or straw lying about `p`, met by a line that rises from
// there by `slope` as it goes `way` (toward the eye, or the sun): x how light
// it is there, 0 where none is met; y 1 on its end, wound in rings, 0 on its
// side. In the rows they were pressed in, `across` them.
const BALE = 0.0085; // eye heights: half as high as it is
fn bale_met(p: vec2f, way: vec2f, slope: f32, across: vec2f) -> vec2f {
  let along = vec2f(across.y, -across.x);
  let mid = p + way * min(BALE / slope, 0.05);
  let q = vec2f(dot(mid, across) / 0.22, dot(mid, along) / 0.17);
  let c = floor(q);
  if (ihash(c, 311u) > 0.62) {
    return vec2f(0.0);
  }
  let at = (c + 0.5 + vec2f(0.08, 0.36) * (vec2f(ihash(c, 313u), ihash(c, 317u)) - 0.5)) * vec2f(0.22, 0.17);
  // Which way its axis lies: mostly across the rows, as the baler let it go.
  let turn = 0.9 * (ihash(c, 331u) - 0.5);
  let axis = across * cos(turn) + along * sin(turn);
  let side = vec2f(-axis.y, axis.x);
  let from_it = p - across * at.x - along * at.y;
  let o = vec3f(dot(from_it, axis), dot(from_it, side), -BALE);
  let v = vec3f(dot(way, axis), dot(way, side), slope);
  // The far end of the way out is the first the eye meets.
  let a = dot(v.yz, v.yz);
  let b = dot(o.yz, v.yz);
  let k = b * b - a * (dot(o.yz, o.yz) - BALE * BALE);
  if (k <= 0.0) {
    return vec2f(0.0);
  }
  let near = (-b + sqrt(k)) / a;
  let far = (-b - sqrt(k)) / a;
  let half_long = 0.92 * BALE;
  let on = o + v * near;
  if (near > 0.0 && abs(on.x) <= half_long) {
    let up = on.yz / BALE;
    let sun = look.sun.xyz;
    let faces = up.x * dot(sun.xz, side) + up.y * sun.y;
    return vec2f(0.42 + 0.75 * max(faces, 0.0) + 0.1 * up.y, 0.0);
  }
  // Past its side: its end, if the line goes in there.
  let s = (sign(v.x) * half_long - o.x) / select(v.x, 1e-5, abs(v.x) < 1e-5);
  if (s > max(far, 0.0) && s < near) {
    let r = length((o + v * s).yz) / BALE;
    let faces = max(sign(v.x) * dot(look.sun.xz, axis), 0.0);
    return vec2f((0.4 + 0.7 * faces) * (0.86 + 0.14 * sin(r * 22.0)), 1.0);
  }
  return vec2f(0.0);
}

// How much of a pasture's fence, posts and two rails, is met by such a line
// from `p`, 0 to 1. It stands a little inside the field's border.
const FENCE_IN = 0.125; // clear of a hedge, if there is one
const FENCE_TALL = 0.0125;
fn fence_met(p: vec2f, f: Field, way: vec2f, slope: f32, fp: f32) -> f32 {
  let inward = normalize(f.inward + vec2f(1e-5, 0.0));
  let goes = dot(way, inward);
  let s = (FENCE_IN - f.border) / select(goes, 1e-4, abs(goes) < 1e-4);
  let high = s * slope;
  if (s < 0.0 || high > FENCE_TALL) {
    return 0.0;
  }
  let on = p + way * s;
  let t = dot(on, vec2f(-inward.y, inward.x)) / 0.034;
  let thick = max(0.0016, 0.8 * fp);
  let post = smoothstep(thick, 0.4 * thick, abs(fract(t) - 0.5) * 0.034) * min(0.0016 / thick * 1.4, 1.0);
  let rails = min(abs(high - 0.0055), abs(high - 0.0102));
  let thin = max(0.0009, 0.6 * fp);
  let rail = smoothstep(thin, 0.4 * thin, rails) * min(0.0009 / thin * 1.4, 1.0);
  return max(post, rail);
}

// Where farmland is to be painted, and how (see farmland); `seen`, whether it is at all.
struct FieldSpot {
  p: vec2f,
  fp: f32,
  woods: f32,
  trees: f32,
  away: f32,
  seen: bool,
}

// Farmland at `p`: rgb, its colour; a, how much of the sun reaches it.
// `flat_trees`, how much of its trees and hedges to paint (near the eye
// they stand in relief instead; their shadows there are cast in relief too,
// all but the lone trees'). `away`, how far from a lake it is (see
// lake_bank), 1 where there are none.
fn farmland(p: vec2f, fp: f32, woods: f32, flat_trees: f32, away: f32) -> vec4f {
  let f = field_at(p);
  let pick = hash2(f.cell + 61.0);
  let orchard = is_orchard(pick);
  let i = select(select(select(select(select(select(i32(pick / 0.6 * 3.0), 3, pick >= 0.6), 4, pick >= 0.74), 5, pick >= 0.8), 6, pick >= 0.9), 0, false), 1, orchard);
  // (Of the land that is ploughed in summer, half is up and green by spring.)
  let sprung = SPRING_CROPS[select(min(i, 6), 3, i == 5 && pick < 0.85)];
  var crop = mix(mix(CROPS[min(i, 6)], sprung, spring()), AUTUMN_CROPS[min(i, 6)], smoothstep(0.0, 0.6, max(autumn(), winter()))) * (0.85 + 0.3 * hash2(f.cell + 7.0));
  // (Lusher and darker in stretches, drier and yellower between them.)
  // (What is in flower or ripe is of one colour from end to end.)
  stubbly = 0.0;
  soil = vec3f(0.0);
  cropped = vec2f(select(0.0, 1.0, i == 4), select(0.0, 1.0 - spring(), i == 3)) * (1.0 - smoothstep(0.0, 0.6, max(autumn(), winter())));
  let even = 1.0 - 0.65 * max(cropped.x, cropped.y);
  let lush = fine(noise(p * 0.7 + vec2f(2.0, 0.0)), 1.4, fp);
  crop *= mix(vec3f(1.0), mix(vec3f(0.84, 0.88, 0.86), vec3f(1.17, 1.12, 1.08), lush), even);
  // (Most in pasture, least in what is sown and sprayed evenly.)
  let patches = patchwork(p, fp);
  // (Bare soil is lighter where it is dry and darker where damp, no greener.)
  crop *= mix(vec3f(1.0), select(patches, vec3f(patches.y), i == 5), select(0.5, 1.0, i == 1 || i == 2) * (1.0 - winter()) * even * even);
  // Rows of vines; tractor lines in the rest, where they are not too fine to be seen.
  var vine = 0.5;
  if (i == 6 && fp < 0.16) {
    vine = fine(vine_rows(p, f), 0.09, fp);
  }
  crop = mix(crop, crop * 0.55, select(0.0, 0.6 * vine, i == 6));
  var lines = 0.5;
  if (winter() > 0.0 && fp < 0.2) {
    lines = fine(0.5 + 0.5 * sin((dot(p, field_rows(f)) + 0.05 * noise(p * 0.8)) * 6.2831853 * 5.0), 0.2, fp);
  }
  let bare = select(i == 3 && autumn() > 0.5, i == 5 && pick >= 0.85, spring() > 0.5);
  crop *= field_work(p, f, i, fp, bare);
  if (i == 1 && !orchard && fp < 0.03) {
    // Paths the cattle have trodden, winding, bare and pale.
    let bends = noise_slope(p * 0.55 + vec2f(14.2, 3.9));
    let off_path = abs(bends.x - 0.5) / max(0.55 * length(bends.yz), 0.12);
    let wide = 0.0045 * (0.6 + 0.8 * noise(p * 9.0));
    let trodden = smoothstep(wide + 0.5 * fp + 0.002, wide * 0.4, off_path) * min(wide / fp, 1.0) * smoothstep(0.03, 0.015, fp);
    crop = mix(crop, vec3f(0.44, 0.38, 0.25), 0.6 * trodden * (1.0 - winter()));
  }
  // (A pasture grazed here and left there; under fruit trees and in a meadow mown.)
  growing = select(select(select(vec2f(select(0.6, 0.75, i == 3), 0.0), vec2f(0.95, 0.0), i == 4), vec2f(0.3, 0.2), i == 2), select(vec2f(0.55, 0.9), vec2f(0.35, 0.4), orchard), i == 1);

  // The wind sweeps the snow off open fields: where it lies thin the furrows show, softly
  // and in patches. In the hollows, where it gathers, it hides them.
  if (winter() > 0.0) {
    var deep = 0.99;
    if (i != 1 && hash2(f.cell + 97.0) < THIN_SNOW) {
      let open = smoothstep(0.05, 0.4, f.rise);
      let swept = open * smoothstep(0.2, 0.65, noise(p * 0.6 + vec2f(8.3, 1.7)));
      deep = 0.97 - swept * (0.03 + 0.13 * lines);
    }
    crop = lay_snow(crop, p, fp, deep);
    if (fp < 0.02) {
      // The trail of a fox or a hare, wandering across the fields: dark dints in a line.
      let bends = noise_slope(p * 0.42 + vec2f(5.7, 21.3));
      let off_trail = abs(bends.x - 0.47) / max(0.42 * length(bends.yz), 0.1);
      let dint = 0.35 + 0.65 * smoothstep(0.35, 0.65, noise(p * 60.0));
      crop *= 1.0 - 0.3 * dint * smoothstep(0.004 + fp, 0.0015, off_trail) * min(0.004 / fp, 1.0) * smoothstep(0.02, 0.008, fp);
    }
  }

  if (i == 1 || i == 2) {
    let kinds = hash2(f.cell + 83.0);
    crop = spring_flowers(crop, p, fp, 0.85 * kinds, 0.35 + 0.65 * fract(kinds * 5.3));
  }
  if (orchard) {
    // (From the side the crowns hide more of the grass than their share of it.)
    let far = smoothstep(0.02, 0.07, fp);
    var tree = FruitTree(p, 0.0, 0.5);
    if (far < 1.0) {
      tree = orchard_tree(p, f, field_sure(p, f));
    }
    let off = (p - tree.at) / (FRUIT_WIDE * max(tree.size, 0.01));
    // Ragged crowns, open in places, lit on one side.
    let rag = noise(p * 75.0) - 0.5;
    let crown = smoothstep(1.05, 0.65, length(off) + 0.7 * rag) * step(0.01, tree.size);
    let lit = clamp(0.75 + 0.35 * dot(off, toward_sun()) + 0.5 * rag, 0.35, 1.1);
    let cover = mix(crown, 0.45 * smoothstep(0.1, 0.18, f.border), far);
    let chance = mix(tree.chance, 0.5, far);
    crop = mix(crop, orchard_leaves(hash2(f.cell + 71.0), chance, 0.35) * mix(lit, 0.8, far) * frosted_flat(), cover * flat_trees * (1.0 - 0.45 * winter()));
  }

  // By a lake the fields stop short of the water: rough grass in tussocks,
  // lusher toward the edge, with scrub on it and reeds.
  let bank = lake_bank(p, away, true);
  let grown_over = hedges_and_woods(p, f, fp, woods, 1.0 - bank.x);
  // So they do, further off, by a narrower strip, where scrub grows along
  // their borders and round the woods (see ground_at).
  var verge = max(smoothstep(0.17, 0.12, f.border), grown_over.y) * smoothstep(0.25, 0.08, fp);
  if (verge > 0.0) {
    verge *= smoothstep(0.38, 0.46, scrub_patches(p));
  }
  // (A narrow balk of grass is left everywhere, of one colour on either side: or where
  // several fields meet, their corners are squares of as many colours.)
  verge = max(verge, smoothstep(0.045, 0.012, f.border) * smoothstep(0.05, 0.015, fp));
  let grassy = tufted(max(bank.x, verge), p, fp);
  if (grassy > 0.0) {
    // (Along the fields it is of the field's own colour in part.)
    crop = mix(crop, mix(rough_grass(p, fp, away), crop, 0.3 * smoothstep(0.012, 0.08, f.border) * (1.0 - bank.x) * (1.0 - winter())), grassy);
    growing = mix(growing, vec2f(0.95, 0.7), grassy);
  }
  crop_side = 1.0;
  if (max(cropped.x, cropped.y) > 0.0) {
    cropped *= (1.0 - grassy) * off_lane(f.lane);
    // Seen from outside, over the border, a field shows its side: as far in as the line of
    // sight takes to sink from its top to the ground.
    let to_p = p - look.eye_sea.xy;
    let away_from = max(length(to_p), 1e-4);
    let inward = dot(to_p, normalize(f.inward + vec2f(1e-5, 0.0))) / away_from;
    let deep = SWARD_TALL * select(WHEAT_TALL, RAPE_TALL, i == 4) * min(away_from / max(look.eye_sea.z - 0.7 * f.rise, 0.02), 12.0) * inward;
    if (deep > 0.0 && f.border < 0.03 + deep) {
      crop_side = clamp((f.border - 0.03) / deep, 0.0, 1.0);
    }
  }
  crop = paint_lanes(bank_plants(strand(crop, p, fp, away, true, bank.z), p, fp, bank, max(flat_trees, on_paint())), p, fp, f.lane);
  let belt = lake_belt(p, away);
  if (belt > 0.0) {
    // In the shade of its trees, bare earth and ivy; from further off, leaves.
    let shaded = mix(vec3f(0.09, 0.1, 0.05), mix(alder(), willow(), 0.4) * 0.55 * frosted_flat(), flat_trees);
    crop = mix(crop, lay_snow(shaded * (0.8 + 0.4 * fine(noise(p * 9.0), 0.11, fp)), p, fp, 0.8 - (0.55 - 0.3 * hoarfrost()) * flat_trees), belt * 0.9);
  }
  if (flat_trees > 0.0) {
    let tree = grove_tree(p, away);
    if (tree.size > 0.0) {
      let off = (p - tree.at) / (GROVE_WIDE * tree.size);
      let rag = noise(p * 60.0) - 0.5;
      let kind = grove_kind(tree.chance);
      let leaves = select(select(turned_leaves(TREES * 1.35, TREE_BIRCH, tree.chance), willow() * 1.1, kind == 2 + BY_LAKE), alder(), kind == 1 + BY_LAKE);
      let lit = clamp(0.65 + 0.4 * dot(off, toward_sun()) + 0.4 * rag, 0.3, 1.1) + 0.2 * hoarfrost();
      crop = mix(crop, leaves * lit * frosted_flat(), smoothstep(1.05, 0.7, length(off) + 0.5 * rag) * flat_trees * (1.0 - 0.4 * winter()));
    }
  }

  var trees = grown_over.x * flat_trees;
  var lone = lone_trees(p, fp, 0.04 + 0.06 * woods, away, bank.y);
  if (winter() > 0.0) {
    // Not where they still stand (see lone_tree_hit); beyond, faint and ragged:
    // the snow shows through bare twigs, and a dark disc on it is no tree.
    lone.x *= mix(1.0, (1.0 - tree_stands(length(p - look.eye_sea.xy))) * (0.3 + 0.5 * fine(noise(p * 60.0), 0.017, fp)), winter());
  }
  var cano = vec4f(0.0);
  if (max(trees, lone.x * flat_trees) > 0.0) {
    cano = canopy(p, fp);
  }
  let crowns = clamp(cano.a * 0.6, 0.0, 1.0);
  var leaves = cano.rgb;
  if (spring() > 0.0) {
    leaves = mix(leaves, BLOSSOM, 0.6 * hedge_blossom(p) * (1.0 - grown_over.y));
  }
  var colour = mix(crop, leaves * cano.a * frosted_flat(), trees);
  // (Each lone tree of the kind that stands there in relief.)
  let spot = floor(p * 2.5);
  let lone_kind = lone_tree_kind(spot);
  var lone_leaves = turned_leaves(TREES * 1.35, lone_kind, ihash(spot, 83u)) / 1.35;
  if (winter() > 0.0 && (lone_kind == TREE_SPRUCE || lone_kind == TREE_PINE)) {
    // Dark needles, and snow on the boughs.
    let needles = lone_leaves * TREE_LEAVES[lone_kind] * WINTER_NEEDLES;
    lone_leaves = mix(lone_leaves, mix(needles, LYING_SNOW * 0.6, mix(0.25, 0.6, laden())), winter());
  }
  if (lone_kind != TREE_SPRUCE && lone_kind != TREE_PINE) {
    lone_leaves *= frosted_flat();
  }
  colour = mix(colour, lone_leaves * 1.6 * (0.6 + 0.8 * lone.z), lone.x * flat_trees * (1.0 - 0.4 * winter()));

  // Hedges and woods throw long shadows when the sun is low: a hedge is
  // not much taller than a lone tree, and light gets round and through it,
  // so its shadow is a band beside it, not a pall over the field.
  var shade_trees = 0.0;
  let shades = max(flat_trees, on_paint());
  if (shades > 0.0 && trees < 1.0) {
    // (No further than it is wide: beyond that this one look is a shadow cut loose from what throws it.)
    let source = p + toward_sun() * min(shadow_reach(0.16), 0.2);
    shade_trees = hedges_and_woods(source, field_at(source), fp, woods, 1.0 - bank.x).x * shades;
  }
  if (orchard && winter() > 0.0 && look.sun.y > 0.0) {
    // The orchard's bare trees throw a thin shade, light among the boughs.
    let way = toward_sun();
    let tree = orchard_tree(p + way * shadow_reach(0.045), f, field_sure(p, f));
    if (tree.size > 0.0) {
      let shift = p + way * shadow_reach(0.045) - tree.at;
      let off = shift / (FRUIT_WIDE * tree.size);
      let boughs = noise(vec2f(dot(shift, way) * 45.0, dot(shift, vec2f(-way.y, way.x)) * 110.0) + tree.chance * 90.0);
      let twiggy = mix(smoothstep(0.3, 0.7, boughs), 0.5, smoothstep(0.006, 0.02, fp));
      shade_trees = max(shade_trees, 1.6 * twiggy * smoothstep(1.1, 0.5, length(off)) * winter() * smoothstep(0.006, 0.02, fp)); // (nearer: orchard_sun)
    }
  }
  var in_shadow = max(shade_trees * (1.0 - trees), lone.y);
  // Bales on mown meadows and stubble; fences round the pastures.
  let mown = i == 2 && hash2(f.cell + 29.0) < 0.55 && spring() + winter() < 0.4;
  let baled = mown && f.border > 0.15;
  let fenced = (i == 1 || (i == 2 && !mown && autumn() < 0.5)) && !orchard && f.border < 0.2 && f.lane.off > f.lane.half + 0.22;
  if (fp < 0.006 && (baled || fenced) && bank.x + trees + belt < 0.9) {
    let to_eye = look.eye_sea.xy - p;
    let away_from = max(length(to_eye), 1e-4);
    let eye_slope = max((look.eye_sea.z - 0.7 * f.rise) / away_from, 0.12);
    let sun_way = toward_sun();
    let sun_slope = max(look.sun.y, 0.05) / max(length(look.sun.xz), 0.05);
    let shown = smoothstep(0.006, 0.004, fp);
    if (baled) {
      let across = field_rows(f);
      let met = bale_met(p, to_eye / away_from, eye_slope, across);
      if (met.x > 0.0) {
        growing = vec2f(0.0);
        let straw = mix(vec3f(0.62, 0.55, 0.3), vec3f(0.66, 0.53, 0.29), autumn()) * (0.88 + 0.24 * fine(noise(p * 330.0), 0.003, fp));
        return vec4f(mix(colour, straw * met.x, shown), 1.0);
      }
      in_shadow = max(in_shadow, select(0.0, 0.9, bale_met(p, sun_way, sun_slope, across).x > 0.0) * shown);
    } else {
      in_shadow = max(in_shadow, 0.6 * shown * fence_met(p, f, sun_way, sun_slope, fp));
      let met = shown * fence_met(p, f, to_eye / away_from, eye_slope, fp);
      if (met > 0.0) {
        colour = mix(colour, vec3f(0.2, 0.165, 0.125), met);
        growing *= 1.0 - met;
      }
    }
  }
  let painted = on_paint() * (1.0 - flat_trees);
  if (painted > 0.0) {
    // Trees stand here on the painted ground: a wood's has its floor under them, in
    // shade, and an orchard's the shade of each tree.
    let within = smoothstep(0.575, 0.6, wood_stands(p)) * painted * smoothstep(0.0, 0.03, away) * smoothstep(0.0, 0.04, f.lane.off - f.lane.half);
    if (within > 0.0) {
      let herbs = smoothstep(0.32, 0.54, 0.65 * noise(p * 8.0 + vec2f(4.1, 1.7)) + 0.35 * noise(p * 29.0));
      let litter = mix(vec3f(0.165, 0.135, 0.08), mix(vec3f(0.14, 0.19, 0.065), vec3f(0.24, 0.17, 0.08), 0.6 * autumn()), herbs) * (0.6 + 0.8 * fine(noise(p * 90.0), 0.011, fp));
      colour = mix(colour, litter, within * (1.0 - winter()));
      in_shadow = max(in_shadow, 0.9 * within * smoothstep(0.75, 0.45, 0.6 * noise(p * 13.0 + vec2f(2.8, 6.3)) + 0.4 * noise(p * 41.0)));
    }
    if (orchard && look.sun.y > 0.0) {
      let at = vec3f(p.x, land_height(p, true), p.y);
      in_shadow = max(in_shadow, painted * (1.0 - orchard_sun(at, fp, false)));
    }
  }
  let sun_in = (1.0 - PAINTED_SHADE * (1.0 - 0.4 * winter()) * in_shadow) * mix(1.0, 0.85 + 0.15 * crowns, max(trees, lone.x * flat_trees));
  if (soil.x > 0.0) {
    // (Not on a road, nor on the grass at the field's border or under what is painted there.)
    soil.x *= smoothstep(0.02, 0.05, crop.g - crop.b) * smoothstep(1.08, 1.18, crop.r / max(crop.g, 0.01));
  }
  return vec4f(colour, sun_in);
}

// How much sun reaches the ground there with no trees painted on it: all, but
// in the lone trees' shadows.
fn lone_shade(p: vec2f, fp: f32, woods: f32, away: f32) -> f32 {
  return 1.0 - PAINTED_SHADE * (1.0 - 0.4 * winter()) * lone_trees(p, fp, 0.04 + 0.06 * woods, away, lake_bank(p, away, true).y).y;
}

// --- The ground near the eye, in relief (Hills and Mountains, 3D) ---
// Far off, the valley floor is painted flat, as the ground looks from high
// up. Near the eye, where a camera following a bird of prey low over it sees
// it close, it stands up in relief: it swells and dips, with lakes lying in
// the hollows; woods are a mass of round crowns, hedgerows run along the
// field edges, bushes dot the field margins, vines stand in rows; in the
// mountains the plants change with the height (see alp). A ray
// from the eye is marched through it to where it meets it. With distance
// the relief sinks back into the flat painting, so the two meet unseen.
// The hills and valleys themselves are there at any distance (land_hit): only
// what grows on them turns to paint.
// All in eye heights (as the landing page first looks), with the lowest dry ground
// at about 0 and the eye look.eye_sea.z above it.

const RELIEF_LOW = -0.22; // no ground lies lower
// How high the hills rise at most, among the fields and in the mountains.
const HILLS_RISE = 0.78;
const ALPS_RISE = 1.35;
// No bare ground lies higher,
fn land_top(farm: bool) -> f32 {
  return select(ALPS_RISE, HILLS_RISE, farm) + 0.03;
}
// and nothing that grows on it, but the lone trees, stands higher.
fn relief_top(farm: bool) -> f32 {
  return land_top(farm) + TREES_TALL;
}
// The steepest the bare ground gets, but for a few banks of the lakes in the
// mountains, which rise a little faster (up to 1.15).
fn land_steep(farm: bool) -> f32 {
  return select(0.85, 0.6, farm);
}
// How far from the middle the hills begin to level out, and where they have:
// the ranges round the horizon stand on level ground.
const HILLS_END = vec2f(27.0, 44.0);
const VALLEY_DIST = 16.7; // about how far off the valley floor meets the hills (1 / its edge's elevation)
const RANGE_BASE = vec4f(0.02, 0.01, -0.005, -0.025); // where the ranges' feet lie from the middle, radians, the farthest first
const RANGE_RISE = vec4f(0.26, 0.24, 0.12, 0.07); // and how much higher their crests
const RANGE_HAZE = vec4f(0.76, 0.56, 0.36, 0.2); // how much of the air lies before each, the farthest first
const FARTHEST = 1; // the first of them drawn: the one behind it, twice as far, only looked like a great lump over the peaks
const RANGE_DIST = 180.0; // how far off the farthest mountain range is; each nearer one half as far

const M_GROUND = 0;
const M_WATER = 1;
const M_WOOD = 2;
const M_BUSH = 4;
const M_FIR = 5;
const M_ROCK = 6;
const M_VINE = 7;
const M_CROWN = 8; // a lone tree's crown
const M_TRUNK = 9;
const M_LITTER = 10; // the floor of a mountain forest
const M_REED = 11;
const M_ORCHARD = 12; // (a grove by a lake, only casting shadows: to the eye they are pictures)

fn eye_height() -> f32 {
  return max(look.eye_sea.z, 1e-3);
}

// The landscapes round the horizon are painted as they look from 1 eye
// height up. From lower down, what stands `dist` away rises this much
// (radians) in the view, toward the horizon; from higher up it sinks.
fn lift(dist: f32) -> f32 {
  return (1.0 - eye_height()) / dist;
}

// Whether a pipeline draws the ground in relief at all: only the sky's own do.
// It is by far the longest part to compile, and the glare, which asks only whether
// the sun stands behind the land, is compiled without it, and with the land in one
// colour (see flock.ts).
override RELIEF: bool = true;

// How much the ground at `p` stands in relief: 1 near the eye, sinking to 0 by relief_reach().
fn relief_fade(p: vec2f) -> f32 {
  let reach = max(relief_reach(), 0.01);
  return 1.0 - smoothstep(reach * 0.5, reach, length(p - look.eye_sea.xy));
}

// So with the trees, shrubs and hedges of the hills, which stand up from the
// pictures at Low as well, where the ground itself is only painted.
const LOW_FARM = 7.0; // (as at Medium)
fn farm_reach() -> f32 {
  var reach = relief_reach();
  //<trees>
  reach = max(reach, LOW_FARM);
  //</trees>
  return reach;
}
fn farm_fade(p: vec2f) -> f32 {
  let reach = max(farm_reach(), 0.01);
  return 1.0 - smoothstep(reach * 0.5, reach, length(p - look.eye_sea.xy));
}
// 1 where they stand so on painted ground, 0 where there is relief.
fn on_paint() -> f32 {
  return 1.0 - min(relief_reach() / max(farm_reach(), 0.01), 1.0);
}

fn high_detail() -> bool {
  return look.detail.x > 2.5;
}

// How far from below the eye the ground stands in relief.
fn relief_reach() -> f32 {
  var detail = look.detail.x; // 1 Low, 2 Medium, 3 High, and between them on the way
  //<painted>
  detail = 1.0; // (this shader has none)
  //</painted>
  return 7.0 * clamp(detail - 1.0, 0.0, 1.0) + 4.0 * clamp(detail - 2.0, 0.0, 1.0);
}

// A cheaper hash than hash2, for what only the relief needs.
fn ihash(p: vec2f, salt: u32) -> f32 {
  let c = bitcast<vec2u>(vec2i(floor(p)));
  var h = (c.x * 1597334677u) ^ (c.y * 3812015801u) ^ (salt * 2654435769u);
  h = (h ^ (h >> 16u)) * 2246822519u;
  h = (h ^ (h >> 13u)) * 3266489917u;
  h ^= h >> 16u;
  return f32(h) / 4294967296.0;
}

// The lie of the land, 0 in the valleys to 1 on the hilltops (x), and its
// slope (yz): small hills, some eye heights across, with valleys between.
// Laid so that the middle, over which the birds fly, is a valley.
fn swells(p: vec2f, farm: bool) -> vec3f {
  let broad = noise_slope(p * 0.24 + select(vec2f(118.1, 150.6), vec2f(96.9, 164.1), farm));
  // (The smaller ones on a grid turned against the other's, so that neither shows.)
  let small = noise_slope(vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 0.55 + vec2f(100.2, 148.4));
  let slope = 0.8 * 0.24 * broad.yz + 0.2 * 0.55 * vec2f(0.8 * small.y + 0.6 * small.z, 0.8 * small.z - 0.6 * small.y);
  let t = clamp((0.8 * broad.x + 0.2 * small.x - 0.12) / 0.76, 0.0, 1.0);
  return vec3f(t * t * (3.0 - 2.0 * t), 6.0 * t * (1.0 - t) / 0.76 * slope);
}

// The three lakes there are, few and large: in eye heights, where each one's
// basin has its middle (xy) and half its length and width out to its rim. The
// water reaches a little over half as far. They lie each a different way from
// where the birds fly, so a view holds from none to all three.
const LAKES = array<vec4f, 3>(
  vec4f(-5.5, 8.5, 9.0, 6.0),
  vec4f(18.0, 5.0, 14.0, 8.5),
  vec4f(-10.0, -22.0, 17.0, 10.5),
);
const LAKE_TURNS = array<vec2f, 3>(vec2f(0.8, 0.6), vec2f(0.28, -0.96), vec2f(0.96, 0.28)); // which way each one's length lies

// The basins the lakes lie in: 1 on open land, sinking smoothly to 0 in the
// middle of one. Water fills them up to lake_level(), so the shores
// wind as those of a flooded valley do, with arms, bays and headlands.
// The painting (valley_floor) and the relief (ground_at) both go by this, so
// one goes over into the other.
fn basin(at: vec2f) -> f32 {
  // Bent a little, for shores that wind.
  let p = at + 0.9 * sin(at.yx * 0.4 + vec2f(1.3, 4.1)) + 0.1 * sin(at.yx * 1.2 + vec2f(3.7, 0.6)) + 0.2 * sin(at.yx * vec2f(1.7, 1.9) + vec2f(0.8, 2.9));
  var deep = 0.0;
  for (var i = 0; i < 3; i++) {
    let lake = LAKES[i];
    let along = LAKE_TURNS[i];
    let off = p - lake.xy;
    let e = vec2f(dot(off, along), dot(off, vec2f(-along.y, along.x))) / lake.zw;
    if (abs(e.x) >= 1.28 || abs(e.y) >= 1.6) {
      continue;
    }
    // Its length swings from side to side, and its width swells into bays.
    let turn = 2.1 * f32(i);
    let v = e.y + 0.42 * sin(e.x * 4.4 + turn + 0.6);
    let bays = sin(e.x * 8.0 + turn + 2.0 * v);
    let k = max(1.0 - 0.62 * e.x * e.x - v * v * (2.1 - 1.35 * bays), 0.0);
    deep += k * k;
  }
  return 1.0 - min(deep, 1.0);
}

// Which of the lakes `at` lies by (x), and on which side of its length (y, below
// 0 to the one, above to the other, 1 about at its rim). The three in the
// mountains have the same turquoise water, but each its own shores: the first
// lies in mixed woods; the second, the tarn, has spruce all round it; the third
// a wood along one side and meadow along the other.
fn lake_near(at: vec2f) -> vec2f {
  var best = vec2f(0.0);
  var nearest = 1e9;
  for (var i = 0; i < 3; i++) {
    let lake = LAKES[i];
    let along = LAKE_TURNS[i];
    let off = at - lake.xy;
    let e = vec2f(dot(off, along), dot(off, vec2f(-along.y, along.x))) / lake.zw;
    if (dot(e, e) < nearest) {
      nearest = dot(e, e);
      best = vec2f(f32(i), e.y);
    }
  }
  return best;
}

// How close the woods stand round the lakes in the mountains, `away` from the
// water (see lake_bank): 1 closed, 0 as elsewhere, below 0 kept open as meadow.
fn shore_woods(p: vec2f, away: f32) -> f32 {
  if (away <= 0.002 || away >= 0.4) {
    return 0.0;
  }
  let near = lake_near(p);
  // A few gaps where the water shows, fewest round the tarn.
  let gaps = select(vec2f(0.24, 0.32), vec2f(0.1, 0.16), near.x == 1.0);
  var closed = smoothstep(gaps.x, gaps.y, noise(stand_bent(p) * 0.6 + vec2f(8.2, 3.7)));
  if (near.x == 2.0) {
    closed *= 1.0 - 1.7 * smoothstep(-0.05, 0.1, near.y + 0.5 * (noise(stand_bent(p) * 0.4 + vec2f(5.5, 1.2)) - 0.5));
  }
  return closed * smoothstep(0.002, 0.009, away) * smoothstep(0.4, 0.3, away);
}

// What the lake mirrors at `p` of its shore, looked at along `way` with the
// line of sight rising by `rise` for each eye height out: how far the bank and
// its trees hide the sky there (x), and how much of that is trees (y).
fn shore_mirrored(p: vec2f, way: vec2f, rise: f32, farm: bool) -> vec2f {
  let level = lake_level(farm);
  var seen = vec2f(0.0);
  var out = 0.05;
  var before = vec2f(0.0, basin(p)); // the step before: how far out, and the basin there
  var ashore = false;
  for (var i = 0; i < 14; i++) {
    var up = rise * out;
    if (up > 0.6) {
      break;
    }
    var q = p + way * out;
    var b = basin(q);
    if (!ashore && b > level + 0.015) {
      // Back to the shore just passed, or the steps would show as bands.
      ashore = true;
      out = mix(before.x, out, clamp((level + 0.015 - before.y) / max(b - before.y, 1e-4), 0.0, 1.0));
      up = rise * out;
      q = p + way * out;
      b = basin(q);
    }
    before = vec2f(out, b);
    if (b > level + 0.003) {
      let ground = basin_height(q, farm, b) - water_level(farm);
      var woods = 0.0;
      if (farm) {
        woods = lake_belt(q, b - level);
      } else {
        woods = max(shore_woods(q, b - level), 0.0);
      }
      let top = ground + woods * (0.09 + 0.1 * noise(q * 9.0));
      let hidden = smoothstep(-0.05, 0.05, top - up);
      if (hidden > seen.x) {
        seen = vec2f(hidden, woods * smoothstep(-0.02, 0.02, up - ground));
      }
    }
    out *= 1.27;
  }
  return seen;
}

fn lake_level(farm: bool) -> f32 {
  return select(0.6, 0.5, farm);
}

// How high the ground lies: the hills, falling away into the basins from all
// round, down to the water, which so lies lowest of all.
fn land_height(p: vec2f, farm: bool) -> f32 {
  return basin_height(p, farm, basin(p));
}

// What swells() gave for the last place whose height was asked for.
var<private> swells_here: vec3f;

fn basin_height(p: vec2f, farm: bool, b: f32) -> f32 {
  swells_here = swells(p, farm);
  let rise = swells_here.x * select(ALPS_RISE, HILLS_RISE, farm);
  let h = mix(water_level(farm), rise, smoothstep(lake_level(farm), 1.0, b));
  return h * smoothstep(HILLS_END.y, HILLS_END.x, length(p));
}

fn water_level(farm: bool) -> f32 {
  return select(-0.15, -0.075, farm);
}

struct Ground {
  h: f32, // how high it stands here
  mat: i32, // what it is (M_...)
  id: vec2f, // which plant or stone
  up: f32, // how far up it, 0 at its foot to 1 at its top: the lower, the more shaded
  kind: i32, // of tree, for a tree
}

fn take(g: ptr<function, Ground>, h: f32, mat: i32, id: vec2f, up: f32) {
  if (h > (*g).h) {
    (*g).h = h;
    (*g).mat = mat;
    (*g).id = id;
    (*g).up = up;
  }
}

// A cone of a fir, `r2` its squared distance out over its squared radius: in
// tiers of drooping branches, each one's tips lower than its root.
fn fir(r2: f32, tall: f32, tiers: f32) -> f32 {
  let k = 1.0 - sqrt(r2);
  return tall * k * (1.0 - 0.1 * fract(k * tiers));
}

// How far up the mountain the ground at `p` counts as lying, 0 to 1, `h` its
// height: the swells stand for a mountainside, climbing in a few eye heights
// what takes a mountain hundreds of metres, and some parts of the valley lie
// higher than others. What grows goes by it, in belts:
// to about 0.35, the valley: beech and birch among the spruces, bushes by the water;
// to 0.58, the forest: spruce, thick, and some pine;
// to 0.72, the tree line: the same trees small, crooked and scattered;
// to 0.82, dwarf pine and alpenrose, low and dark, in alpine meadow;
// above, flowers and scree, then rock, lichen and patches of snow.
fn alp(p: vec2f, h: f32) -> f32 {
  let broad = noise(p * 0.085 + vec2f(150.3, 90.9)) - 0.5;
  let ragged = noise(p * 1.1 + vec2f(3.1, 7.7)) - 0.5;
  return clamp(0.27 + 0.34 * h + 0.42 * broad + 0.12 * ragged, 0.0, 1.0);
}

// How many of the places in a stand hold a tree, and how big those are: fewer
// and smaller up at the tree line.
fn stand_density(a: f32) -> f32 {
  return mix(0.9, 0.22, smoothstep(0.54, 0.68, a));
}
fn alpine_size(a: f32) -> f32 {
  return mix(1.0, 0.45, smoothstep(0.48, 0.74, a));
}

// How thick the dwarf pine and alpenrose grow above the tree line, 0 to 1. The
// noise is asked for on two grids turned against each other, and bent, so
// that no straight edge of either shows in the outline of a patch.
fn dwarf_pines(p: vec2f, a: f32) -> f32 {
  let height = smoothstep(0.58, 0.66, a) * smoothstep(0.86, 0.78, a);
  if (height <= 0.0) {
    return 0.0;
  }
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  let bent = q + 0.22 * sin(p.yx * 3.1 + vec2f(0.4, 2.2));
  let n = 0.6 * noise(bent * 1.15 + vec2f(1.7, 5.9)) + 0.4 * noise(p * 2.3 + vec2f(7.3, 0.6));
  return height * smoothstep(0.45, 0.64, n);
}

// The thicket that bushes make at `p`, where they grow `dwarf` thick: x how
// high it stands, 0 to 1, bushes grown into one another, their tops rounded
// and hollows between them; y the share of the second of its two kinds
// (alpenrose among dwarf pine, willow among alder).
fn thicket(p: vec2f, dwarf: f32) -> vec2f {
  let q = vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x);
  let r = vec2f(0.95 * p.x - 0.31 * p.y, 0.31 * p.x + 0.95 * p.y);
  let bushes = 0.6 * noise(q * 13.0 + vec2f(3.3, 8.1)) + 0.4 * noise(r * 24.0 + vec2f(6.7, 1.4));
  // Closed in the middle of a patch, giving out in single bushes at its edge.
  let up = 1.5 * dwarf + 1.7 * (bushes - 0.5) - 0.45;
  if (up <= 0.0) {
    return vec2f(0.0);
  }
  return vec2f(sqrt(min(up, 1.0)) * (0.3 + 0.7 * smoothstep(0.25, 0.7, bushes)), smoothstep(0.55, 0.62, noise(r * 5.0 + vec2f(2.9, 4.8))));
}

// Of the trees at `p`, at height `a`, the share with broad leaves: hardly any
// round the tarn, which lies in the spruces (see lake_near).
fn broadleaved(p: vec2f, a: f32) -> f32 {
  let tarn = LAKES[1];
  return 0.45 * smoothstep(0.44, 0.28, a) * mix(0.12, 1.0, smoothstep(tarn.z * 1.0, tarn.z * 1.7, distance(p, tarn.xy)));
}

// The kind of the mountain tree `id` (its place in the grid of STAND_GRID), standing at height `a`.
fn alpine_kind(id: vec2f, a: f32) -> i32 {
  let r = ihash(id, 77u);
  let broad = broadleaved(id * STAND_GRID, a);
  if (r < broad) {
    return select(TREE_BIRCH, TREE_BEECH, r < broad * 0.55);
  }
  if (ihash(id, 81u) < larches(id * STAND_GRID, a)) {
    return TREE_LARCH;
  }
  return select(TREE_SPRUCE, TREE_PINE, ihash(id, 79u) < 0.13);
}
// Of the mountains' trees, whether one of `kind` is round, not a cone.
fn broad_leaved(kind: i32) -> bool {
  return kind == TREE_BIRCH || kind == TREE_BEECH;
}
// Of the conifers at `p`, at height `a`, the share that are larches: few down in
// the valley, up toward the tree line in places most of them.
fn larches(p: vec2f, a: f32) -> f32 {
  return mix(0.03, mix(0.3, 0.75, smoothstep(0.42, 0.62, a)), smoothstep(0.42, 0.62, noise(p * 0.23 + vec2f(3.1, 7.7))));
}

// How the tree `id` differs in colour from others of its kind (no two trees of a kind are quite of one colour: some yellower, some bluer).
fn own_tint(id: vec2f) -> vec3f {
  return mix(vec3f(0.93, 0.97, 1.05), vec3f(1.1, 1.04, 0.91), ihash(id, 37u));
}

// The colour of a mountain tree's leaves; here and there in the forest a
// spruce has died, and stands grey.
fn alpine_leaves(id: vec2f, kind: i32) -> vec3f {
  let dead = kind == TREE_SPRUCE && ihash(id, 31u) < 0.005;
  let leaves = turned_leaves(TREES * 1.35 * TREE_LEAVES[kind], kind, ihash(id, 83u));
  // (Broad leaves no more than some three times as light as spruce, as in photographs.)
  return select(leaves, vec3f(0.3, 0.28, 0.25), dead) * (0.8 + 0.4 * ihash(id, 19u)) * select(1.0, mix(0.72, 1.0, hoarfrost()), broad_leaved(kind))
    * select(winter_needles(kind), vec3f(1.0), dead) * own_tint(id);
}
// Conifers' needles in winter beside those in summer: nearly black, with hardly any green.
const WINTER_NEEDLES = vec3f(0.62, 0.5, 0.85);
// What winter makes of the leaves of a tree of `kind`: only needles darken.
fn winter_needles(kind: i32) -> vec3f {
  if (kind != TREE_SPRUCE && kind != TREE_PINE) {
    return vec3f(1.0);
  }
  // (In summer less green than other leaves: measured in photographs from the air.)
  return mix(vec3f(1.75, 1.4, 1.75), WINTER_NEEDLES, winter());
}

struct AlpineTree {
  at: vec2f,
  rad: f32, // of its crown; 0, no tree
  tall: f32,
  kind: i32,
  lean: f32, // how far its top leans over, for each eye height up
}

// The lone tree on the mountain meadows in `cell` of the grid of their plots,
// 0.4 eye heights across. The painting and the relief both go by this, so
// they agree.
fn lone_fir_place(cell: vec2f) -> vec2f {
  return (cell + 0.5 + (vec2f(hash2(cell), hash2(cell + 17.0)) - 0.5) * 0.5) / 2.5;
}
const LONE_FIR_WIDEST = 0.0811; // the most that half its width can be
fn lone_fir(cell: vec2f) -> AlpineTree {
  let t = lone_plot(cell, false);
  let kind = i32(t.z);
  return AlpineTree(lone_fir_place(cell), t.y * lone_fir_wide(kind), t.y, kind, t.w);
}
fn lone_fir_wide(kind: i32) -> f32 {
  return select(0.32, 0.45, broad_leaved(kind));
}
fn lone_fir_made(cell: vec2f) -> AlpineTree {
  var tree = AlpineTree(vec2f(0.0), 0.0, 0.0, TREE_SPRUCE, 0.0);
  let pick = hash2(cell + 41.0);
  if (pick >= BANK_TREES) {
    return tree;
  }
  let at = lone_fir_place(cell);
  let b = basin(at);
  if (b < lake_level(false) + 0.02 || (pick >= 0.45 && b > lake_level(false) + BANK_WIDEST)) {
    return tree; // by the water; or too few of them here for this one
  }
  let a = alp(at, basin_height(at, false, b));
  // More of them where the forest gives out, and none far above it.
  var density = mix(0.12, 0.45, smoothstep(0.52, 0.62, a)) * smoothstep(0.8, 0.7, a);
  // And more on the banks of the lakes, among the willows.
  let banked = BANK_TREES * lake_bank(at, b - lake_level(false), false).y;
  density = max(density, banked);
  if (pick >= density || fir_stands_about(at, a, b - lake_level(false)) > 0.5) {
    return tree; // or in a stand of trees
  }
  tree.at = at;
  tree.kind = alpine_kind(cell, a);
  if (banked > 0.0) {
    tree.kind = select(TREE_BIRCH, TREE_SPRUCE, ihash(cell, 77u) < 0.35);
  }
  tree.tall = (0.11 + 0.07 * ihash(cell, 7u)) * alpine_size(a);
  tree.rad = tree.tall * lone_fir_wide(tree.kind);
  tree.lean = alpine_lean(cell, a);
  return tree;
}

fn alpine_lean(id: vec2f, a: f32) -> f32 {
  return (ihash(id, 37u) - 0.5) * 0.9 * smoothstep(0.5, 0.7, a);
}

// How much more readily trees stand at `p`, at height `a` (see alp). The floor
// of the valley is mostly cleared for hay and grazing; the slopes above it are
// forest, broken only by a few clearings, which gives out toward the tree line.
// Further out the woods gather in some parts of the valley and leave others
// open, and close up again toward the foot of the ranges. Round the lakes, `away`
// from the water (see lake_bank), they close in down to the water (see
// shore_woods).
fn forest_belt(p: vec2f, a: f32, away: f32) -> f32 {
  let out = length(p);
  let broad = (noise(p * 0.045 + vec2f(2.7, 6.1)) - 0.52) * 0.5 * smoothstep(8.0, 22.0, out);
  let groves = 0.75 * shore_woods(p, away);
  return broad + groves + 0.17 * smoothstep(0.29, 0.4, a) - 0.57 * smoothstep(0.58, 0.78, a) + 0.14 * smoothstep(18.0, 42.0, out);
}

// Where the trees stand thick: above about 0.5.
fn fir_stands(p: vec2f) -> f32 {
  return fir_stands_at(p, 0.0, alp(p, land_height(p, false)), basin(p) - lake_level(false));
}

// Where to ask for the finer noise in the outline of a stand: on a grid turned
// and bent, so that no small stand or clearing comes out square.
fn stand_bent(p: vec2f) -> vec2f {
  return vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) + 0.2 * sin(p.yx * 3.3 + vec2f(1.1, 2.7));
}

// The same at height `a` (see alp), `away` from a lake (see lake_bank), with
// what is finer than the footprint `fp` left out.
fn fir_stands_at(p: vec2f, fp: f32, a: f32, away: f32) -> f32 {
  let bent = stand_bent(p);
  return forest_belt(p, a, away) + noise(stand_bent(p) * 0.33 + vec2f(5.3, 9.1)) * 0.55 + fine(noise(bent * 0.9), 1.1, fp) * 0.3 + fine(noise(bent * 2.6), 0.4, fp) * 0.15;
}

// The same, quicker, for the relief: only where the edge of a stand may be
// near is it exact (see how ground_at uses it).
fn fir_stands_about(p: vec2f, a: f32, away: f32) -> f32 {
  let rough = forest_belt(p, a, away) + noise(stand_bent(p) * 0.33 + vec2f(5.3, 9.1)) * 0.55;
  if (rough < -0.03 || rough > 0.55) {
    return rough; // (what is left out only ever adds to it)
  }
  let bent = stand_bent(p);
  return rough + noise(bent * 0.9) * 0.3 + noise(bent * 2.6) * 0.15;
}

// How far the domes of the hills' woods have sunk into the undergrowth at `p`,
// 0 to 1, where near the eye their trees stand up from the pictures instead.
fn wood_sunk(p: vec2f) -> f32 {
  return step(length(p - look.eye_sea.xy), relief_reach());
}
// How far the mountains' trees, and in winter the hills' lone ones, stand up
// from the pictures: on beyond the relief (see far_trees_hit), to where they
// are a few pixels high, and at Low, which has no relief, and in a shader made
// without it, too. (Nowhere in a shader made without these trees: there they
// are all painted.)
fn trees_reach() -> f32 {
  var reach = 0.0;
  //<trees>
  reach = max(relief_reach() * 2.5, LOW_TREES);
  //</trees>
  return reach;
}
const LOW_TREES = 17.5; // (as at Medium)
// Whether the trees stand on so, beyond the relief: in the hills in winter only.
fn far_trees(farm: bool) -> bool {
  return !farm || winter() > 0.5;
}
// Whether what a ray met is from the pictures: a tree or a shrub.
fn from_pictures(g: Ground) -> bool {
  return g.mat == M_CROWN || g.mat == M_TRUNK || (g.mat == M_BUSH && g.kind >= TREE_SHRUBS);
}
// Whether what a ray met is one of them: in the hills the lone ones, not the orchards'.
fn stands_on(g: Ground, farm: bool) -> bool {
  return far_trees(farm) && (g.mat == M_CROWN || g.mat == M_TRUNK) && !(farm && g.kind == TREE_FRUIT);
}
// How tall a tree `dist` away still stands, sinking into the painting at the last.
fn tree_stands(dist: f32) -> f32 {
  let reach = trees_reach();
  return 1.0 - smoothstep(reach * 0.75, max(reach, 0.001), dist);
}
// Whether the ground is asked for with the cones the pictures stand in for
// left out: so for a ray from the eye, but not for the shadows they cast.
var<private> pictured: bool = false;
// So with the shrubs, which the ray looks up by itself (see shrubs_hit).
var<private> shrubs_pictured: bool = false;
// So the orchards' trees: whether ground_at last found itself in an orchard,
// which field that is and its sort, -1 for a tree of a grove by a lake, for
// the ray to look up their pictures; and whether it may be among such groves.
var<private> orchard_pictured: bool = false;
var<private> orchard_about: bool = false;
var<private> orchard_field: Field;
var<private> orchard_sort: f32;
// xy, z: a place and how far round it no other field begins; w: 1 if that one,
// orchard_field, is an orchard.
var<private> orchard_known: vec4f = vec4f(0.0);
var<private> grove_about: bool = false;
// How high the ray stands where it asks for the ground: what is lower than
// that can be left out (mountains only).
var<private> ray_height: f32 = -1.0;
// How far above all that can grow round here the ray then turned out to be, and
// for how far across that holds: it can stride on so far, unhindered.
var<private> ray_spare: vec2f = vec2f(0.0);
// The tallest the mountains' plants grow above the ground, a little over: the
// trees, the bushes in the valley, and what lies low on the open meadows.
const TREES_TALL = 0.21;
const BUSHES_TALL = 0.075;
const LOW_TALL = 0.048;
// And among the fields: the woods, and all else (but the lone trees, which
// are pictures).
const WOODS_TALL = 0.19;
const HEDGES_TALL = 0.08;
// The groves by the lakes (pictures too, but looked for from the ground: see relief_hit).
const GROVES_TALL = 0.22;

// The place `c` in the stands' grid, STAND_GRID eye heights across: where its
// tree would stand. Nearly anywhere in it, or the treetops show as rows from
// above; but no nearer its edge than lets a crown of the widest radius, 0.58,
// be found from the four places round a point (ground_at, stands_from_above).
const STAND_GRID = 0.1;
fn stand_place(c: vec2f) -> vec2f {
  return c + 0.5 + (vec2f(ihash(c, 3u), ihash(c, 11u)) - 0.5) * 0.84;
}
// The height of the tree there, by its size (0 to 1), kind and height up the mountain.
fn stand_tall(size: f32, kind: i32, a: f32) -> f32 {
  // (Every fifth or so is young, and stands lower; its size's last digits say which.)
  let young = fract(size * 57.0);
  return (0.1 + 0.09 * size) * alpine_size(a) * select(1.0, 0.85, broad_leaved(kind)) * mix(1.0, 0.55 + 1.9 * young, step(young, 0.2));
}

// Where the woods stand among the fields at `p`: above about 0.6.
fn wood_stands(p: vec2f) -> f32 {
  return noise(p * 0.07 + vec2f(1.0, 5.0)) * 0.6 + noise(p * 0.25) * 0.3 + noise(p * 0.9) * 0.1;
}

// The bush standing alone in square `c`, if one does: where, how far it reaches
// (0, none), and how tall it is for that. Only out in a field of grass, no crop.
const LONE_BUSH_GRID = 0.15;
fn lone_bush(c: vec2f) -> vec4f {
  if (ihash(c, 83u) >= 0.03) {
    return vec4f(0.0);
  }
  let at = (c + 0.5 + (vec2f(ihash(c, 89u), ihash(c, 97u)) - 0.5) * 0.3) * LONE_BUSH_GRID;
  let pick = hash2(field_at(at).cell + 61.0); // (see farmland)
  if (pick < 0.2 || pick >= 0.46) { // (in the grass, but for the orchards)
    return vec4f(0.0);
  }
  return vec4f(at, (0.22 + 0.16 * ihash(c, 101u)) * LONE_BUSH_GRID, ihash(c, 107u));
}
// (None in winter: the snow lies over them, and what looked out were dark pebbles.)
fn take_bush(g: ptr<function, Ground>, p: vec2f, ground: f32, lumps: f32) {
  let c = floor(p / LONE_BUSH_GRID);
  if (winter() > 0.5 || ihash(c, 83u) >= 0.03) {
    return;
  }
  let bush = lone_bush(c);
  let off = (p - bush.xy) / max(bush.z, 1e-4);
  let r2 = dot(off, off) * (1.0 + 0.5 * (lumps - 0.5));
  if (bush.z > 0.0 && r2 < 1.0) {
    let dome = sqrt(1.0 - r2);
    let h = bush.z * (0.65 + 0.5 * bush.w) * dome * (0.75 + 0.5 * lumps);
    take(g, ground + h, M_BUSH, c, dome);
  }
}
// A thicket (see there), `h` high.
fn take_thicket(g: ptr<function, Ground>, ground: f32, h: f32, id: f32, grown: vec2f) {
  take(g, ground + h, M_BUSH, vec2f(id, grown.y), grown.x);
}
// How high the shrubs reach that shrubs_hit would look at from `p`: by where
// each stands. (By how thick they grow at `p`, crowns were cut off straight
// that stand out over where it is too thin for any.)
fn shrubs_reach(p: vec2f) -> f32 {
  let c0 = floor(shrub_among(p) - 0.5);
  var top = -1e3;
  for (var k = 0; k < 4; k++) {
    let s = shrub(c0 + vec2f(f32(k & 1), f32(k >> 1)));
    if (s.y > 0.0) {
      top = max(top, s.x + 1.1 * s.y);
    }
  }
  return top;
}

// The ground at `p`, `lod` about a pixel's footprint there: what stands
// there, and how high, the plants above the land's swells. Without `full`,
// leaving out what is too small to matter to where a ray meets it (the
// leaves' lumps, stones, vines), for marching rays through it.
fn ground_at(p: vec2f, farm: bool, lod: f32, full: bool) -> Ground {
  var g = Ground(0.0, M_GROUND, vec2f(0.0), 0.0, 0);
  let fade = relief_fade(p);
  // Lakes, where the valley floor's painting has them, fill the hollows.
  let lake_n = basin(p);
  let level = lake_level(farm);
  let shore = smoothstep(level + 0.1, level, lake_n);
  let wl = water_level(farm);
  let base = basin_height(p, farm, lake_n);
  g.h = base;
  if (lake_n < level) {
    g.h = wl;
    g.mat = M_WATER;
  }
  if (fade <= 0.0) {
    return g;
  }
  let bare = g.h;
  // Whether anything that grows among the fields reaches up to the ray.
  var stands = 0.0;
  var bank = vec3f(0.0);
  if (farm) {
    let above = ray_height - g.h;
    var tallest = WOODS_TALL;
    if (orchard_pictured && lake_n - level < BELT_WIDEST + 0.1) {
      tallest = GROVES_TALL;
      grove_about = above <= GROVES_TALL;
    }
    if (above > HEDGES_TALL) {
      if (above > tallest) {
        ray_spare = vec2f(above - tallest, 1e3);
        return g;
      }
      if (orchard_pictured && above < ORCHARDS_TALL && lake_n >= level) {
        // (An orchard's trees reach over the hedges. Up to the field's border it is the same one.)
        if (distance(p, orchard_known.xy) >= orchard_known.z) {
          orchard_field = field_among(p, swells_here);
          orchard_sort = hash2(orchard_field.cell + 71.0);
          orchard_known = vec4f(p, 0.8 * orchard_field.border, select(0.0, 1.0, is_orchard(hash2(orchard_field.cell + 61.0))));
        }
        orchard_about = orchard_known.w > 0.5;
      }
      stands = wood_stands(p);
      if (lake_n < level || stands <= 0.575) {
        return g;
      }
    } else {
      stands = wood_stands(p);
      bank = lake_bank(p, lake_n - level, farm);
    }
  } else if (ray_height - g.h < BUSHES_TALL) {
    bank = lake_bank(p, lake_n - level, farm);
  }
  if (bank.z > 0.0) {
    // Reeds, their tops uneven.
    var stalks = 0.25 + 0.5 * noise(p * 21.0);
    if (full) {
      stalks += 0.5 * (fine(noise(p * 75.0), 0.013, lod) - 0.5);
    }
    take(&g, g.h + 0.046 * sqrt(bank.z) * (0.45 + 0.9 * stalks), M_REED, vec2f(0.0), sqrt(bank.z) * smoothstep(0.1, 0.75, stalks));
  }
  if (lake_n < level) {
    g.h = mix(bare, g.h, fade);
    return g;
  }
  let dry = smoothstep(0.75, 0.35, shore); // nothing tall grows at the water's edge
  var lumps = 0.5;
  let ground = base;
  if (farm) {
    if (full) {
      lumps = fine(noise(p * 17.0), 0.06, lod);
    }
    let f = field_among(p, swells_here);
    let clear = off_lane(f.lane);
    // Hedgerows, with gaps, along the hedged field edges.
    var hedge = 0.0;
    if (f.edge < 0.1 && !shrubs_pictured) {
      let width = hedge_wide(p);
      hedge = sqrt(smoothstep(width, width * 0.35, f.edge)) * hedge_stands(p) * dry * clear * (1.0 - bank.x);
    }
    // Woods: round crowns crowding one another, sinking toward the wood's edge.
    // (Lower toward a road, where the trees at the edge have branches to the ground.)
    var wooded = sqrt(smoothstep(0.575, 0.625, stands)) * dry;
    if (wooded > 0.0) {
      wooded *= sqrt(smoothstep(0.015, 0.13, f.lane.off - f.lane.half));
    }
    if (wooded > 0.0) {
      // The trees stand in rows that are bent, each begun at a place of its own,
      // or from above they show as a lattice. (Bent gently: the crowns are bent as well.)
      let spacing = 0.2;
      let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) / spacing
        + 0.9 * sin(p.yx * vec2f(1.0, 0.8) + vec2f(0.7, 2.4)) + 0.2 * sin(p * vec2f(2.3, 2.7) + vec2f(1.9, 5.1));
      let row = floor(q.y - 0.5);
      var top = 0.0;
      var id = vec2f(floor(q.x), row);
      var up = 0.0;
      let sunk = select(0.0, wood_sunk(p), orchard_pictured); // (where its trees stand up from the pictures)
      if (sunk < 1.0) {
      // Its boughs, each a bunch of leaves of its own, with shade between them,
      // and which make the crowns' outlines uneven.
      let boughs = noise(p * 27.0 + vec2f(3.1, 7.7));
      let bunches = 0.62 * boughs + 0.38 * fine(noise(p * 61.0), 0.016, lod);
      let ragged = vec2f(boughs, noise(vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) * 19.0 + vec2f(8.3, 2.9))) - 0.5;
      for (var j = 0; j <= 1; j++) {
        let begun = ihash(vec2f(row + f32(j), 7.0), 5u);
        let first = floor(q.x - begun - 0.5);
        for (var i = 0; i <= 1; i++) {
          let c = vec2f(first + f32(i), row + f32(j));
          // (The smaller the crown, the further out it may stand; none reaches beyond the
          // four places looked at, or it would be cut off straight.)
          let size = ihash(c, 29u);
          let rad = 0.45 + 0.21 * size * size;
          let centre = c + vec2f(0.5 + begun, 0.5) + (vec2f(ihash(c, 3u), ihash(c, 11u)) - 0.5) * (2.0 - 2.42 * rad);
          let off = (q - centre) / rad + ragged * 0.42;
          let r2 = dot(off, off);
          if (r2 < 1.0) {
            let dome = sqrt(1.0 - r2);
            let h = 0.035 + 0.05 * ihash(c, 37u) + rad * spacing * 0.6 * dome + 0.028 * (bunches - 0.5) * smoothstep(0.0, 0.4, dome);
            if (h > top) {
              top = h;
              id = c;
              up = dome * smoothstep(0.1, 0.62, bunches + 0.12 * dome);
            }
          }
        }
      }
      }
      let under = 0.04 + 0.015 * lumps + 0.02 * sunk * lumps; // the undergrowth in the gaps
      top = mix(top, 0.0, sunk);
      if (top + 0.012 * (lumps - 0.5) < under) {
        id = vec2f(1000.0, 201.0); // (one that is green: no crown's gold or rust on the ground)
      }
      if (sunk < 1.0) {
        take(&g, ground + max(top + 0.012 * (lumps - 0.5), under) * wooded, M_WOOD, id, up * wooded);
      } else {
        // The bare floor thins out into the grass, in tufts, and is lighter there.
        let within = smoothstep(0.35, 0.95, wooded + 0.5 * (lumps - 0.5));
        if (within > 0.0) {
          take(&g, ground + under * within, M_WOOD, id, 0.8 * (1.0 - within));
        }
      }
    }
    // Scrub, in thickets grown together, along the field borders and round
    // the woods, where the wood thins out into the open; and a few bushes alone.
    if (!shrubs_pictured) {
      // (Hedge and scrub are asked for together: each time costs a good deal.)
      let thick = max(hedge, 1.2 * field_scrub(p, f, stands, wooded, bank.x, dry * clear));
      if (thick > 0.1) {
        let bushes = hedge_bushes(p, lod, full);
        take(&g, ground + bushes_up(thick, bushes.x) * hedge_grown(p), M_BUSH, vec2f(2500.0, bushes.z), bushes.y);
      }
      if (dry > 0.5 && clear > 0.9) {
        take_bush(&g, p, ground, lumps);
      }
    }
    if (orchard_pictured && is_orchard(hash2(f.cell + 61.0))) {
      orchard_about = true;
      orchard_field = f;
      orchard_sort = hash2(f.cell + 71.0);
      orchard_known = vec4f(p, 0.8 * f.border, 1.0);
    }
    if (!orchard_pictured) {
      // The groves by the lakes, for their shadows.
      let tree = grove_tree(p, lake_n - level);
      if (tree.size > 0.0) {
        let off = (p - tree.at) / (0.8 * GROVE_WIDE * tree.size);
        let r2 = dot(off, off);
        if (r2 < 1.0) {
          let dome = sqrt(1.0 - r2);
          take(&g, ground + (0.06 + 0.1 * dome * (0.7 + 0.6 * lumps)) * tree.size, M_ORCHARD, vec2f(0.0), dome);
        }
      }
    }
    // Vines in rows.
    if (full && bank.x < 0.5 && hash2(f.cell + 61.0) >= 0.9) {
      let row = vine_rows(p, f);
      var leafy = fine(noise(p * 83.0 + vec2f(2.7, 6.3)), 0.012, lod);
      if (lod < 0.0012) {
        // (Shoot by shoot from near by, or a row is a smooth wall.)
        leafy = mix(leafy, 0.4 * leafy + 0.6 * noise(p * 390.0 + vec2f(1.1, 7.9)), smoothstep(0.0012, 0.0004, lod));
      }
      let h = 0.021 * smoothstep(0.62, 0.95, row + 0.35 * (leafy - 0.5)) * smoothstep(0.08, 0.2, f.border) * (0.55 + 0.3 * lumps + 0.4 * leafy);
      if (h > 0.0015) {
        take(&g, ground + mix(h, 0.004, smoothstep(0.012, 0.035, lod)), M_VINE, f.cell, clamp(0.25 + h * 40.0, 0.0, 1.0));
      }
    }
  } else {
    // Nothing that grows reaches up to the ray. For one from the eye there are
    // no cones, only pictures of trees, which are not part of the ground.
    let above = ray_height - ground;
    if (above > select(TREES_TALL, BUSHES_TALL, pictured)) {
      ray_spare = vec2f(above - select(TREES_TALL, BUSHES_TALL, pictured), 1e3);
      g.h = bare;
      return g;
    }
    // Stands of trees, crowded, sinking toward the stand's edge.
    let a = alp(p, base);
    if (pictured && a > 0.66 && above > LOW_TALL) {
      g.h = bare;
      return g;
    }
    let density = stand_density(a);
    stands = fir_stands_about(p, a, lake_n - level);
    let wooded = sqrt(smoothstep(0.48, 0.545, stands));
    let coned = wooded > 0.0 && !pictured;
    let fringe = smoothstep(0.42, 0.47, stands) * (1.0 - wooded) * smoothstep(0.66, 0.5, a);
    let green = 0.22 * fringe;
    if (!coned && pictured && above > select(LOW_TALL, BUSHES_TALL, max(green, bank.y) > 0.0)) {
      g.h = bare;
      return g;
    }
    if (full) {
      lumps = fine(noise(p * 17.0), 0.06, lod);
    }
    if (wooded > 0.0) {
      let q = p / STAND_GRID;
      let c0 = floor(q - 0.5);
      var top = 0.0;
      var id = c0;
      var up = 0.0;
      var kind = TREE_SPRUCE;
      if (coned) {
        var frays = -1.0; // how uneven their edges are here, worked out once for all four
        for (var j = 0; j <= 1; j++) {
          for (var i = 0; i <= 1; i++) {
            let c = c0 + vec2f(f32(i), f32(j));
            // (Those that stand in the pictures: at a stand's edge others would cast shade from nowhere.)
            let tree = stand_tree(c);
            if (tree.y > 0.0) {
              let centre = stand_place(c);
              let size = ihash(c, 29u);
              let rad = min((0.36 + 0.22 * size) * mix(0.55, 1.0, alpine_size(a)), 4.0 * tree.y); // (a young one slimmer)
              let off = (q - centre) / rad;
              var r2 = dot(off, off);
              if (r2 < 1.0) {
                // (Its boughs end unevenly, or its shade would be a disc: plain to see on snow.)
                if (frays < 0.0) {
                  frays = noise(p * mix(42.0, 71.0, winter()));
                }
                r2 *= 1.0 + 1.4 * frays;
                // (On snow it shows whole. There it is a narrower one, frayed, and
                // bare boughs let the sun through in flecks.)
                r2 *= 1.0 + winter() * (0.7 + select(1.3, 3.0, broad_leaved(i32(tree.z))) * frays);
              }
              if (r2 < 1.0) {
                let k = i32(tree.z);
                let tall = tree.y;
                var h = 0.0;
                var above = 0.0;
                if (broad_leaved(k)) {
                  // A round crown, uneven as its boughs are.
                  above = max(1.0 - r2 * (0.75 + 0.7 * noise(q * 5.0)), 0.0);
                  h = tall * pow(above, 0.6);
                } else {
                  above = 1.0 - sqrt(r2);
                  h = fir(r2, tall, 6.0 + 2.0 * ihash(c, 43u));
                }
                if (h > top) {
                  top = h;
                  id = c;
                  up = above;
                  kind = k;
                }
              }
            }
          }
        }
      }
      // Among them, where they stand thick, the forest's floor.
      let thick = smoothstep(0.4, 0.8, density);
      // (At the wood's edge it gives out among the grass in tufts, not along a line.)
      let core = wooded * thick;
      var within = core;
      if (core > 0.0 && core < 0.98) {
        var tufty = 0.5;
        if (lod < 0.02 && winter() < 1.0) { // (snow hides them)
          tufty = fine(noise(vec2f(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) * 53.0), 0.02, lod);
        }
        tufty = 0.6 * lumps + 0.4 * tufty;
        within = smoothstep(0.3, 0.85, wooded * core + 1.1 * (tufty - 0.5) * (1.0 - core)) * smoothstep(0.0, 0.1, core);
      }
      // (Where it is thin, blades of grass stand between: a strip with neither looks shaved.)
      if (within > 0.1 && (within > 0.55 || winter() >= 1.0 || within > 0.1 + 0.45 * noise(p.yx * 83.0 + vec2f(4.1, 8.6)))) {
        take(&g, ground + (0.004 + 0.012 * lumps) * within, M_LITTER, vec2f(0.0), within);
      }
      if (top > 0.0) {
        take(&g, ground + top, M_FIR, id, up);
        g.kind = kind;
      }
    }
    // Lone trees in the meadows, where the painting has them, for the
    // shadows they cast (they are drawn from the pictures: lone_fir_hit).
    if (!pictured) {
      let plot = floor(p * 2.5);
      let spot = p - lone_fir_place(plot);
      var lone = AlpineTree(vec2f(0.0), 0.0, 0.0, TREE_SPRUCE, 0.0);
      if (dot(spot, spot) < 0.45 * LONE_FIR_WIDEST * LONE_FIR_WIDEST) {
        lone = lone_fir(plot);
      }
      if (lone.rad > 0.0) {
        // (Slimmer than the painted one: the ground inside it is all shade.)
        var r2 = dot(spot, spot) / (0.45 * lone.rad * lone.rad);
        if (broad_leaved(lone.kind)) {
          r2 *= 1.0 + 1.1 * noise(p * 55.0); // (its boughs end unevenly, and so does its shade)
        }
        if (r2 < 1.0) {
          take(&g, ground + lone.tall * select(1.0 - sqrt(r2), sqrt(1.0 - r2), broad_leaved(lone.kind)), M_FIR, floor(p * 2.5), 1.0 - sqrt(r2));
          g.kind = lone.kind;
        }
      }
    }
    // Bushes: a few at the forest's edge; above the trees dwarf pine and alpenrose, lying low.
    if (green > 0.0 && !shrubs_pictured) {
      let grown = thicket(p * 1.3, green * 0.75);
      if (grown.x > 0.0) {
        take_thicket(&g, ground, 0.055 * grown.x * (0.85 + 0.3 * lumps), 2000.0, grown);
      }
    }
    var dwarf = 0.0;
    if (!shrubs_pictured) {
      dwarf = dwarf_pines(p, a) * (1.0 - wooded) * dry;
    }
    if (dwarf > 0.0) {
      let grown = thicket(p, dwarf);
      if (grown.x > 0.0) {
        take_thicket(&g, ground, 0.04 * grown.x * (0.85 + 0.3 * lumps), 3000.0, grown);
      }
    }
    // Boulders, more of them high up.
    let rq = p / 0.3;
    let rc = floor(rq);
    if (full && ihash(rc, 53u) < (0.1 + 0.4 * smoothstep(0.66, 0.85, a)) * (1.0 - wooded) && lod < 0.03) {
      let centre = rc + 0.5 + (vec2f(ihash(rc, 59u), ihash(rc, 61u)) - 0.5) * 0.4;
      let rad = 0.04 + 0.07 * ihash(rc, 67u);
      let off = (rq - centre) / rad;
      if (dot(off, off) < 1.4) {
        // Broken stone: flat sides, each its own way, and a top worn round.
        let turn = 3.1416 * ihash(rc, 71u);
        let sides = abs(vec3f(dot(off, vec2f(cos(turn), sin(turn))), 1.12 * dot(off, vec2f(cos(turn + 1.2), sin(turn + 1.2))), 0.95 * dot(off, vec2f(cos(turn + 2.0), sin(turn + 2.0)))));
        let out = max(sides.x, max(sides.y, sides.z)) + 0.12 * length(off);
        if (out < 1.0) {
          let tip = 0.8 + 0.25 * dot(off, vec2f(cos(turn + 0.7), sin(turn + 0.7)));
          take(&g, ground + rad * 0.3 * 0.75 * min(2.6 * (1.0 - out), tip - 0.25 * out * out), M_ROCK, rc, 1.0);
        }
      }
    }
  }
  // Willow and alder scrub on the banks of the lakes.
  if (bank.y > 0.0 && !shrubs_pictured) {
    let grown = scrub(p, bank.y);
    if (grown.x > 0.0) {
      take_thicket(&g, ground, 0.06 * grown.x * (0.85 + 0.3 * lumps), 2000.0, grown);
    }
  }
  // Sinking back into the painting with distance; close by, never up to the eye.
  g.h = mix(bare, g.h, fade);
  let off = p - look.eye_sea.xy;
  if (dot(off, off) < 0.09) {
    g.h = min(g.h, max(bare, eye_height() - 0.05));
  }
  return g;
}

struct ReliefHit {
  found: bool,
  t: f32, // how far along the ray
  g: Ground,
  n: vec3f, // for lone trees, which are not part of the ground's height (zero for the rest)
}

// The lone trees' pictures, baked from trees grown by an L-system
// (trees.ts): TREE_KINDS trees, each seen from TREE_VIEWS × TREE_VIEWS ways
// over the upper half of the sky. A tree stands in a sphere of radius 1
// about its middle, its foot TREE_HALF below it.
@group(0) @binding(9) var tree_look: texture_2d<f32>; // rgb its normal, a its cover
@group(0) @binding(10) var tree_more: texture_2d<f32>; // r how far toward the eye, g its sky, b bark, a the leaves' tint
@group(0) @binding(11) var tree_sampler: sampler;
// (A tile's pixels and the mip levels: there is a fine atlas and a coarse one.)
fn tree_tile() -> f32 {
  return f32(textureDimensions(tree_look).x) / f32(TREE_VIEWS * TREE_ACROSS);
}
fn tree_blur(texels: f32) -> f32 {
  return clamp(log2(max(texels * 1.2, 1.0)), 0.0, f32(textureNumLevels(tree_look)) - 1.0);
}
const TREE_VIEWS = 6;
const TREE_ACROSS = 4; // kinds across the atlas
const TREE_SHARE_OF_ATLAS = 1.0 / 24.0; // a tile's side: TREE_VIEWS × TREE_ACROSS of them, and as many down
const TREE_HALF = 0.8;
const SHRUB_HALF = 0.55; // the same of a shrub
const TREE_MARGIN = 0.94;

// The way (toward the eye) of view `v`: the middle of the grid looks
// straight down, its edges along the horizon.
fn tree_view_way(v: vec2i) -> vec3f {
  let a = vec2f(v) / f32(TREE_VIEWS - 1) * 2.0 - 1.0;
  let px = (a.x + a.y) * 0.5;
  let pz = (a.x - a.y) * 0.5;
  return normalize(vec3f(px, 1.0 - abs(px) - abs(pz), pz));
}

struct TreeSeen {
  found: bool,
  t: f32,
  n: vec3f, // in the tree's frame
  sky: f32,
  bark: f32,
  tint: f32,
}

// Leaves seen from near by, in three layers, each on squares of `q` of its own size
// and turn, with some left out: how light the one met is, 0.3 to 1, or less in the gaps.
fn leaves_near(q: vec2f) -> f32 {
  var light = 0.16;
  // (In sprays: here crowded, there thin; and a little out of line, or the squares show.)
  let spray = noise(q * 0.23 + 3.1);
  let bent = q + 0.6 * vec2f(noise(q * 0.4 + 9.2), noise(q.yx * 0.4 + 4.6));
  for (var k = 0; k < 3; k++) {
    let turned = 0.9 + 1.3 * f32(k);
    let cs = vec2f(cos(turned), sin(turned));
    let at = vec2f(bent.x * cs.x - bent.y * cs.y, bent.x * cs.y + bent.y * cs.x) * (0.75 + 0.3 * f32(k)) + 7.3 * f32(k);
    let c = floor(at);
    let own = ihash(c, 311u + u32(k));
    if (own > 0.62 + 0.5 * spray) {
      continue;
    }
    let turn = 6.2831853 * fract(own * 41.0);
    let off = at - c - 0.5 - (vec2f(fract(own * 73.0), fract(own * 197.0)) - 0.5) * 0.4;
    let along = off.x * cos(turn) + off.y * sin(turn);
    let across = off.y * cos(turn) - off.x * sin(turn);
    // Pointed at both ends, some seen edge on.
    if (abs(across) < (0.1 + 0.2 * fract(own * 17.0)) * (1.0 - 2.1 * abs(along)) * (1.0 + 2.0 * abs(along))) {
      light = 0.3 + 0.17 * f32(k) + 0.35 * fract(own * 91.0);
    }
  }
  return light;
}

// Leaves some 20 cm across at `at`, met along `d`: in rows across the view, each upright, as
// blades() has them. Laid on a surface seen edge on they are flat as lily pads. The more
// it is seen so, the further apart the rows, so that whole leaves show above the next.
fn leaves_standing(at: vec3f, d: vec3f) -> f32 {
  let turn = abs(d.x) < abs(d.z);
  let way = select(d.xz, d.zx, turn);
  let start = select(at.xz, at.zx, turn);
  let onward = select(-1.0, 1.0, way.x > 0.0);
  let ahead = max(abs(way.x), 1e-3);
  let sinks = max(-d.y, 0.05) / ahead;
  let gap = 0.003 * exp2(floor(clamp(log2(0.75 / sinks), 0.0, 3.0) + 0.9 * noise(at.xz * 160.0)));
  let u = start.x * onward / gap;
  for (var k = 0; k < 5; k++) {
    let row = floor(u) + 1.0 + f32(k);
    let far = (row - u) * gap;
    // (One layer to a row, turned its own way: they need no more, the rows lying so close.)
    let q = vec2f(start.y + way.y / ahead * far, at.y - sinks * far) * 400.0 + vec2f(17.3, 5.9) * (row % 64.0);
    let c = floor(q);
    let own = ihash(c, 311u);
    let turn_by = 6.2831853 * fract(own * 41.0);
    let off = q - c - 0.5 - (vec2f(fract(own * 73.0), fract(own * 197.0)) - 0.5) * 0.4;
    let along = off.x * cos(turn_by) + off.y * sin(turn_by);
    let aside = off.y * cos(turn_by) - off.x * sin(turn_by);
    if (abs(aside) < (0.14 + 0.2 * fract(own * 17.0)) * (1.0 - 3.6 * along * along)) {
      return (0.42 + 0.5 * fract(own * 91.0)) * (1.0 - 0.13 * f32(k));
    }
  }
  return 0.12;
}

// Straight twigs running up and out from the crown's foot, one or so to each square of `size`.
fn twigs_near(p: vec2f, size: f32, thick: f32, texels: f32) -> f32 {
  let home = floor(p / size);
  var most = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = home + vec2f(f32(i), f32(j));
      let chance = vec3f(ihash(cell, 71u), ihash(cell, 72u), ihash(cell, 73u));
      let c = (cell + chance.xy) * size;
      let away = c - vec2f(select(select(0.0, 3.0, p.x > 1.7), 7.0, p.x > 5.0), select(select(-0.5, 2.5, p.x > 1.7), 6.5, p.x > 5.0));
      let turn = atan2(away.x, max(away.y, 0.02)) + 1.5 * (chance.z - 0.5);
      let way = vec2f(sin(turn), cos(turn));
      let along = clamp(dot(p - c, way) / size, -0.8, 0.8);
      let wide = thick * (0.75 - 0.5 * along);
      let far = length(p - c - way * along * size);
      let soft = 0.0045 * texels + 0.0006;
      most = max(most, 1.0 - smoothstep(wide - soft, wide + soft, far));
    }
  }
  return most;
}

// Tree `kind` along the ray `o` + `d` t, both in its frame; `texels`, how many
// of its pictures' pixels one on the screen spans. Blends the four views round the way to
// the eye, each where the ray crosses the plane through the tree's middle
// facing that view.
var<private> desert: bool = false; // in the canyons, where junipers stand in the northern conifers' places and sagebrush in the dwarf pine's (see CANYON_KINDS)
var<private> twiggy: bool = false; // in the marsh, where one flies in among the bare crowns: they get finer twigs than their pictures', as the canyons' do
var<private> coastal: bool = false; // on the coast, where gorse stands in the dwarf pine's place and a wind-bent hawthorn in the fruit tree's (see COAST_KINDS)
fn tree_seen(o: vec3f, d: vec3f, kind: i32, texels: f32) -> TreeSeen {
  let lod = tree_blur(texels);
  var out = TreeSeen(false, 0.0, vec3f(0.0, 1.0, 0.0), 1.0, 0.0, 0.0);
  let a = dot(d, d);
  let b = dot(o, d);
  let disc = b * b - a * (dot(o, o) - 1.0);
  if (disc <= 0.0 || -b + sqrt(disc) < 0.0) {
    return out;
  }
  var eye = -d / sqrt(a);
  eye.y = max(eye.y, 0.0);
  let p = eye.xz / (abs(eye.x) + eye.y + abs(eye.z));
  let grid = (vec2f(p.x + p.y, p.x - p.y) * 0.5 + 0.5) * f32(TREE_VIEWS - 1);
  let v0 = clamp(vec2i(floor(grid)), vec2i(0), vec2i(TREE_VIEWS - 2));
  let w = clamp(grid - vec2f(v0), vec2f(0.0), vec2f(1.0));
  let corner = vec2f(f32(kind % TREE_ACROSS), f32(kind / TREE_ACROSS)) * f32(TREE_VIEWS);
  // Mixed, the views of bare twigs, each elsewhere in each, blur into a clump:
  // so nearly all from the nearest view, and others only as it changes over.
  // So with leaves and needles, seen from near enough to tell them apart.
  let shrubby = kind >= TREE_SHRUBS;
  let bare = winter() > 0.5 && kind != TREE_SPRUCE && kind != TREE_PINE && kind != TREE_DWARF_PINE;
  let main = max(w.x, 1.0 - w.x) * max(w.y, 1.0 - w.y);
  var cover = 0.0;
  var most = 0.0;
  var facing = vec2f(0.0); // where the ray meets the nearest view's picture
  var n = vec3f(0.0);
  var uvs: array<vec2f, 4>;
  var weights: array<f32, 4>;
  var ts: array<f32, 4>;
  var across: array<f32, 4>;
  for (var k = 0; k < 4; k++) {
    let v = v0 + vec2i(k & 1, k >> 1);
    var wk = select(1.0 - w.x, w.x, (k & 1) == 1) * select(1.0 - w.y, w.y, (k >> 1) == 1);
    wk = smoothstep(0.7, 1.0, wk / main);
    if (wk < 0.02) {
      continue;
    }
    let f = tree_view_way(v);
    let right = normalize(cross(vec3f(0.0, 1.0, 0.0), f));
    let up = cross(f, right);
    let df = dot(d, f);
    let t = -dot(o, f) / df;
    let q = o + d * t;
    let local = vec2f(dot(q, right), dot(q, up));
    if (wk >= 1.0) {
      facing = local;
    }
    let uv = (corner + vec2f(v) + 0.5 + local * vec2f(0.5, -0.5) * TREE_MARGIN) * TREE_SHARE_OF_ATLAS;
    var c = vec4f(0.0);
    if (wk > 0.0 && max(abs(local.x), abs(local.y)) < 1.0) {
      c = textureSampleLevel(tree_look, tree_sampler, uv, lod);
    }
    cover += wk * c.a;
    most = max(most, wk * c.a);
    n += (c.rgb * 2.0 - 1.0) * wk * c.a;
    uvs[k] = uv;
    weights[k] = wk * c.a;
    ts[k] = t;
    across[k] = df;
  }
  if (most < 0.09) {
    return out; // (less than any tree needs, below)
  }
  // Mixing the views smooths the crown's outline and its shades: boughs make
  // both uneven again.
  let middle = o - d * (b / a);
  let boughs = noise(vec2f(middle.x - 0.7 * middle.z, middle.y + 0.3 * middle.z) * 9.0 + f32(kind) * 5.3) - 0.5;
  var enough = 0.0;
  if (bare) {
    // Twigs cover little of a pixel, the less the further off, and would vanish.
    enough = mix(0.17, 0.24, smoothstep(0.6, 1.5, texels)) + 0.16 * boughs;
  } else {
    // (Each gap costs time: the line of sight goes on to the next tree. Least in
    // the orchards, where it meets the most of them.)
    enough = mix(select(0.29, 0.22, kind == TREE_FRUIT || shrubby), 0.42, smoothstep(1.0, 4.0, texels)) + 0.22 * boughs;
  }
  let gorse = coastal && kind == TREE_DWARF_PINE;
  if (coastal && (gorse || kind == TREE_FRUIT)) {
    enough += 0.1; // (Thin crowns, that let more light through.)
  }
  // Nearer than their pictures are fine, conifers get twigs and needles of their own.
  var needles = 0.0;
  var leaved = false;
  let close = smoothstep(0.9, 0.35, texels);
  if (close > 0.0 && !desert && (kind == TREE_SPRUCE || kind == TREE_PINE || kind == TREE_LARCH)) {
    let q = vec2f(middle.x - 0.7 * middle.z, middle.y + 0.25 * abs(middle.x + middle.z));
    needles = (0.6 * noise(q * vec2f(44.0, 78.0)) + 0.4 * noise(q.yx * vec2f(150.0, 105.0)) - 0.5) * close;
    enough += 0.75 * needles;
  }
  // A bare crown seen so near gets twigs of its own, running out from its middle.
  if (close > 0.0 && bare && ((desert && kind < TREE_SPRUCE) || twiggy)) {
    // (Up in the crown: laid on a trunk they would cut it to splinters.)
    let crown = select(1.0, smoothstep(-0.5, -0.2, facing.y), twiggy);
    let twig = max(twigs_near(facing, 0.17, 0.011, texels), max(twigs_near(facing + 3.0, 0.085, 0.0055, texels), twigs_near(facing + 7.0, 0.045, 0.0032, texels)));
    needles = 0.5 * (0.3 - twig) * close * crown;
    enough += (0.75 * (1.0 - twig) - 0.08) * close * crown * (1.0 - smoothstep(0.8, 0.97, most));
  }
  // The rest get leaves of their own.
  if (close > 0.0 && !bare && (desert || ((kind < TREE_SPRUCE || kind > TREE_PINE) && kind != TREE_LARCH && (kind != TREE_DWARF_PINE || gorse)))) {
    if (most < enough - 0.35) {
      return out; // (no leaf reaches so far out of its crown)
    }
    // (Laid on the picture itself: across the view they would be drawn out into stripes.)
    let small = select(1.0, 1.9, gorse || (desert && (kind == TREE_SPRUCE || kind == TREE_PINE || kind == TREE_DWARF_PINE))); // (gorse has spines, juniper and sagebrush the smallest leaves)
    var leaf = leaves_near(facing * 36.0 * small);
    let finer = smoothstep(0.3, 0.12, texels);
    if (finer > 0.0) {
      leaf = mix(leaf, 0.4 * leaf + 0.6 * leaves_near(facing * 80.0 * small + 3.7), finer);
    }
    needles = (0.42 - leaf) * close;
    leaved = true;
    enough += 0.6 * needles;
  }
  if (most < enough) {
    return out;
  }
  var t = 0.0;
  var more = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    if (weights[k] > 0.0) {
      let m = textureSampleLevel(tree_more, tree_sampler, uvs[k], lod);
      t += (ts[k] + (m.r * 2.0 - 1.0) / across[k]) * weights[k];
      more += m.gba * weights[k];
    }
  }
  out.found = true;
  out.t = t / cover;
  out.n = normalize(n);
  more /= cover;
  // (From close by the leaves' own light and shade tells, not the picture's, which is blurred there.)
  let baked = select(more.x, mix(more.x, 0.2 + 0.6 * more.x, 0.7 * close), leaved);
  out.sky = clamp(baked * (1.0 + 0.7 * boughs - select(1.5, 1.5 + 1.1 * close, leaved) * needles), 0.0, 1.0);
  out.bark = more.y;
  out.tint = more.z;
  return out;
}

// The kinds of tree in the pictures, as trees.ts has them:
// 0 oak, 1 lime, 2 maple, 3 ash, 4 old oak, 5 spruce, 6 pine, 7 poplar, 8 birch, 9 beech,
// 10 an orchard's fruit tree, 11 larch.
const TREE_OLD_OAK = 4;
const TREE_SPRUCE = 5;
const TREE_PINE = 6;
const TREE_BIRCH = 8;
const TREE_BEECH = 9;
const TREE_FRUIT = 10; // in the orchards only
const TREE_LARCH = 11; // in the mountains only
// How common each is among the fields.
const TREE_SHARE = array<f32, 10>(0.14, 0.11, 0.1, 0.09, 0.05, 0.1, 0.07, 0.11, 0.1, 0.13);
// How big each stands, the old oaks and the tall poplars and pines the biggest.
const TREE_SIZE = array<f32, 10>(1.2, 1.05, 0.9, 1.0, 1.35, 1.15, 1.15, 1.65, 0.9, 1.25);
// Each one's leaves, against the trees' usual green: the spruce's dark and
// bluish, the pine's greyer, the birch's and maple's light and yellower.
const TREE_LEAVES = array<vec3f, 12>(
  vec3f(1.0), vec3f(1.04, 1.08, 0.92), vec3f(1.1, 1.1, 0.82), vec3f(0.98, 1.04, 1.0), vec3f(0.92, 0.95, 0.85),
  vec3f(0.49, 0.57, 0.47), vec3f(0.7, 0.8, 0.74), vec3f(1.0, 1.1, 0.92), vec3f(1.22, 1.26, 0.8), vec3f(0.95, 1.02, 0.85),
  vec3f(0.95, 1.02, 0.85), vec3f(1.12, 0.98, 1.05),
);

const BY_LAKE = 16; // added to the kind of a tree that stands for a willow or an alder

// The kind of the lone tree in plot `cell`.
fn lone_tree_kind(cell: vec2f) -> i32 {
  var pick = ihash(cell, 77u);
  for (var k = 0; k < 9; k++) {
    pick -= TREE_SHARE[k];
    if (pick < 0.0) {
      return k;
    }
  }
  return 9;
}

// How a tree stands: where its foot is, how big (its picture's sphere's
// radius), how much taller and broader than its picture (`wide` below 0, the
// picture's mirror image), which way it is turned, and how it leans.
struct Standing {
  foot: vec3f,
  big: f32,
  tall: f32,
  wide: f32,
  turn: f32,
  lean: f32,
}

// The ray's meeting with a tree from the pictures, if nearer than `best`.
fn take_tree(best: ptr<function, ReliefHit>, o: vec3f, d: vec3f, s: Standing, kind: i32, id: vec2f) {
  let into = vec3f(1.0 / s.wide, 1.0 / s.tall, 1.0 / abs(s.wide)) / s.big;
  let cs = vec2f(cos(s.turn), sin(s.turn));
  let off = o - s.foot;
  // A leaning tree is an upright one, seen by a ray that leans the other way.
  let rel = (vec3f(off.x - s.lean * off.y, off.y, off.z)) * into - vec3f(0.0, select(TREE_HALF, SHRUB_HALF, kind >= TREE_SHRUBS), 0.0);
  let dl = vec3f(d.x - s.lean * d.y, d.y, d.z) * into;
  let ol = vec3f(rel.x * cs.x - rel.z * cs.y, rel.y, rel.x * cs.y + rel.z * cs.x);
  let dt = vec3f(dl.x * cs.x - dl.z * cs.y, dl.y, dl.x * cs.y + dl.z * cs.x);
  let texels = PIXEL_ANGLE * length(off) * tree_tile() * TREE_MARGIN / (2.0 * s.big);
  let seen = tree_seen(ol, dt, kind, texels);
  if (seen.found && seen.t > 0.0 && seen.t < (*best).t) {
    if (seen.t < 1.1 * s.big && seen.bark < 0.5) {
      // Leaves close before the eye, as when it is inside the crown, are a blur
      // of a few of the picture's pixels: they give way, in sprays, to what is behind.
      let q = (ol + dt * seen.t) * 14.0;
      if (seen.t < s.big * (0.35 + 0.75 * noise(q.xz + q.y * vec2f(0.7, -0.6)))) {
        return;
      }
    }
    (*best).found = true;
    (*best).t = seen.t;
    let n = seen.n;
    let back = vec3f(n.x * cs.x + n.z * cs.y, n.y, -n.x * cs.y + n.z * cs.x);
    // The leaves' tint rides in the fraction of the id.
    (*best).g = Ground(o.y + d.y * seen.t, select(M_CROWN, M_TRUNK, seen.bark > 0.5), id + vec2f(0.0, seen.tint * 0.98), seen.sky, kind);
    (*best).n = normalize(back * into);
  }
}

// So with the shrubs round about `p`, but for those about `seen`, looked at
// already. Four kinds of picture, each with how tall and how far out it is
// there: hawthorn, hazel, dwarf pine, and a ragged one for the rest.
const TREE_SHRUBS = 12;
const TREE_DWARF_PINE = 14;
const HEDGE_SUNK = 0.55;
const SHRUB_SHAPE = array<vec2f, 4>(vec2f(1.1, 0.69), vec2f(1.12, 0.67), vec2f(1.06, 0.76), vec2f(1.06, 0.83));
fn shrubs_hit(best: ptr<function, ReliefHit>, o: vec3f, d: vec3f, p: vec2f, seen: vec2f) -> vec2f {
  let c0 = floor(shrub_among(p) - 0.5);
  if (all(c0 == seen)) {
    return c0;
  }
  for (var k = 0; k < 4; k++) {
    let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
    if (all(abs(c - seen - 0.5) < vec2f(1.0))) {
      continue;
    }
    let s = shrub(c);
    if (s.y <= 0.0) {
      continue;
    }
    let within = vec2f((floor(s.w) + 0.5) / 32.0, fract(s.w));
    let at = shrub_at(c + within);
    // (Most are passed by, beside or above: that is found out first, as it costs least.)
    let off = at - o.xz;
    let flat2 = max(dot(d.xz, d.xz), 1e-6);
    let past = off.x * d.z - off.y * d.x;
    if (past * past > SHRUB_GRID * SHRUB_GRID * flat2 || o.y + d.y * dot(off, d.xz) / flat2 - SHRUB_GRID * abs(d.y) / sqrt(flat2) > s.x + 1.15 * s.y) {
      continue;
    }
    let grown = farm_fade(at);
    if (grown <= 0.02) {
      continue;
    }
    let sort = i32(s.z);
    let which = fract(s.z);
    var kind = select(select(0, 1, which > 0.6), 3, which < 0.3);
    if (sort > 0) {
      kind = select(select(1, 3, which < 0.5), select(2, 3, which > 0.5), sort == 2);
    }
    let chance = ihash(c, 5u);
    let shape = SHRUB_SHAPE[kind];
    // A hedge's grow into one another down to the ground: only the upper part of
    // the picture shows, or they stand side by side like cushions.
    let sunk = select(0.05, HEDGE_SUNK, sort == 0);
    let big = s.y * select(1.0, 1.0 + sunk, sort == 0) / shape.x;
    // (No further out than the four squares looked at reach, or it is cut off straight.)
    let room = 0.5 + min(min(within.x, within.y), 1.0 - max(within.x, within.y));
    let reach = SHRUB_GRID * min(select(0.66, 0.78, sort == 0) + 0.3 * ihash(c, 13u), room);
    let wide = clamp(reach / (big * shape.y), 0.5, 1.5) * select(1.0, -1.0, chance < 0.5);
    let was = (*best).t;
    take_tree(best, o, d, Standing(vec3f(at.x, s.x - sunk * s.y * grown, at.y), big, grown, wide, 6.2831853 * fract(chance * 17.0), 0.0), TREE_SHRUBS + kind, vec2f(0.0));
    if ((*best).t < was) {
      // (Its tint, or that it is wood, rides in the fraction of the id.)
      let tint = select(0.8 * fract((*best).g.id.y), 0.9, (*best).g.mat == M_TRUNK);
      if (sort == 0 && (*best).g.mat != M_TRUNK) {
        // (From above a hedge is one top, uneven, not a row of cushions each with a light and a dark side.)
        let above = 0.65 * smoothstep(0.1, 0.45, -d.y);
        (*best).n = normalize(mix((*best).n, vec3f(0.0, 1.0, 0.0), above));
        (*best).g.up = mix((*best).g.up, 0.35 + 0.55 * (*best).g.up, above);
      }
      (*best).g.mat = M_BUSH;
      (*best).g.id = vec2f(select(select(2500.0, 2000.0, sort == 1), 3000.0, sort == 2) + tint, which);
    }
  }
  return c0;
}

fn orchard_standing(tree: FruitTree, fade: f32) -> Standing {
  let turned = fract(tree.chance * 17.0);
  let wide = (0.95 + 0.25 * fract(tree.chance * 5.0)) * select(1.0, -1.0, turned < 0.5);
  let tall = max(fade, 0.05) * (0.9 + 0.25 * fract(tree.chance * 11.0));
  return Standing(vec3f(tree.at.x, land_height(tree.at, true), tree.at.y), 0.052 * tree.size, tall, wide, 6.2831853 * turned, 0.2 * (fract(tree.chance * 23.0) - 0.5));
}

// How much of the sun an orchard's trees leave to the ground at `at`: the
// picture of the tree as the sun sees it, with the gaps in its crown, blurred
// a little, as the sun is no point. Of the one tree toward the sun and the one
// in whose place `at` lies.
// (`others`, only the tree toward the sun: for a point of a tree itself.)
fn orchard_sun(at: vec3f, fp: f32, others: bool) -> f32 {
  let f = field_among(at.xz, swells_here);
  if (!is_orchard(hash2(f.cell + 61.0))) {
    return 1.0;
  }
  if (others) {
    // (The tree of the point stands, and so does the next, but at the field's edge.)
    let rows = field_rows(f);
    let c = orchard_place(at.xz + toward_sun() * shadow_reach(0.045), rows);
    if (all(c == orchard_place(at.xz, rows))) {
      return 1.0;
    }
    let lit = picture_sun(at, orchard_tree_at(c, rows), fp);
    if (lit > 0.98 || (f.border < 0.25 && orchard_tree_in(c, rows, f, field_sure(at.xz, f)).size <= 0.0)) {
      return 1.0;
    }
    return lit;
  }
  let level = lake_level(true);
  let b = basin(at.xz);
  if (b < level + 0.047 || lake_bank(at.xz, b - level, true).x > 0.5 || wood_stands(at.xz) > 0.575) {
    return 1.0;
  }
  let sure = field_sure(at.xz, f);
  var lit = 1.0;
  var near = vec2f(0.0);
  for (var k = 0; k < 2; k++) {
    let tree = orchard_tree(at.xz + toward_sun() * select(0.0, shadow_reach(0.045), k == 1), f, sure);
    if (k == 0 || any(tree.at != near)) {
      lit *= picture_sun(at, tree, fp);
    }
    near = tree.at;
  }
  return lit;
}
fn picture_sun(at: vec3f, tree: FruitTree, fp: f32) -> f32 {
  if (tree.size <= 0.0) {
    return 1.0;
  }
  let s = orchard_standing(tree, 1.0);
  let into = vec3f(1.0 / s.wide, 1.0 / s.tall, 1.0 / abs(s.wide)) / s.big;
  let cs = vec2f(cos(s.turn), sin(s.turn));
  let off = at - s.foot;
  let sun = look.sun.xyz;
  let rel = vec3f(off.x - s.lean * off.y, off.y, off.z) * into - vec3f(0.0, TREE_HALF, 0.0);
  let dl = vec3f(sun.x - s.lean * sun.y, sun.y, sun.z) * into;
  let o = vec3f(rel.x * cs.x - rel.z * cs.y, rel.y, rel.x * cs.y + rel.z * cs.x);
  let d = vec3f(dl.x * cs.x - dl.z * cs.y, dl.y, dl.x * cs.y + dl.z * cs.x);
  let way = d / (abs(d.x) + max(d.y, 0.0) + abs(d.z));
  let v = clamp(vec2i(round((vec2f(way.x + way.z, way.x - way.z) * 0.5 + 0.5) * f32(TREE_VIEWS - 1))), vec2i(0), vec2i(TREE_VIEWS - 1));
  let to = tree_view_way(v);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), to + vec3f(1e-5, 0.0, 0.0)));
  let up = cross(to, right);
  let q = o - d * (dot(o, to) / dot(d, to));
  let local = vec2f(dot(q, right), dot(q, up));
  if (max(abs(local.x), abs(local.y)) >= 1.0) {
    return 1.0;
  }
  let corner = vec2f(f32(TREE_FRUIT % TREE_ACROSS), f32(TREE_FRUIT / TREE_ACROSS)) * f32(TREE_VIEWS);
  let uv = (corner + vec2f(v) + 0.5 + local * vec2f(0.5, -0.5) * TREE_MARGIN) * TREE_SHARE_OF_ATLAS;
  let blur = tree_blur(max(fp, SUN_BLUR) * tree_tile() * TREE_MARGIN / (2.0 * s.big));
  return 1.0 - smoothstep(0.1, 0.75, textureSampleLevel(tree_look, tree_sampler, uv, blur).a);
}
const SUN_BLUR = 0.002; // how far the edge of a tree's shadow is blurred, about

// So with a tree of an orchard of that `sort`, or, below 0, of a grove by a lake.
fn fruit_tree_hit(best: ptr<function, ReliefHit>, o: vec3f, d: vec3f, tree: FruitTree, sort: f32) {
  let fade = farm_fade(tree.at);
  if (fade <= 0.02) {
    return;
  }
  let grove = sort < 0.0;
  var s = orchard_standing(tree, fade);
  var kind = TREE_FRUIT;
  var id = vec2f(sort, floor(tree.chance * 256.0));
  if (grove) {
    s.big = 0.105 * tree.size;
    s.tall *= smoothstep(0.0, 0.3, fade) / max(fade, 0.05);
    s.lean = 0.0;
    kind = grove_kind(fract(tree.chance));
    id = floor(tree.at * 50.0);
  }
  let nearest = (*best).t;
  take_tree(best, o, d, s, kind % BY_LAKE, id);
  if (grove && (*best).t < nearest) {
    (*best).g.kind = kind;
  }
}

// A tree that stands where the ray may meet it, for take_tree: `s.big` 0, none does.
// (Which one is worked out apart for the hills and the mountains, but take_tree
// is called for either in one place: every call is a copy of it in the compiled
// shader, with all it calls.)
struct TreeThere {
  s: Standing,
  kind: i32,
  id: vec2f,
  by_lake: bool,
}

// The lone tree of the mountain meadows (see lone_fir) in the plot `cell`.
// `side`, the way of the ray across the ground.
fn lone_fir_there(cell: vec2f, o: vec3f, d: vec3f, side: vec2f) -> TreeThere {
  var tree: TreeThere;
  let across = max(length(d.xz), 1e-4);
  // (Not the ones the ray passes beside: a crown and its lean reach 0.12 at most.)
  let off = lone_fir_place(cell) - o.xz;
  // Nor those it goes over.
  if (abs(off.x * side.y - off.y * side.x) >= 0.12 || o.y + d.y * dot(off, side) / across - 0.12 * abs(d.y) / across >= land_near(off + o.xz, false) + LAND_OFF + 0.3) {
    return tree;
  }
  let f = lone_fir(cell);
  let fade = tree_stands(length(off));
  if (f.rad <= 0.0 || fade <= 0.02) {
    return tree;
  }
  let foot = vec3f(f.at.x, lone_plot(cell, false).x, f.at.y);
  let wide = (0.95 + 0.3 * hash2(cell + 29.0)) * select(1.0, -1.0, hash2(cell + 31.0) < 0.5);
  tree.s = Standing(foot, f.tall / (2.0 * TREE_HALF), max(fade, 0.05), wide, 6.2831853 * ihash(cell, 5u), f.lean);
  tree.kind = f.kind;
  tree.id = cell;
  return tree;
}

// The lone tree among the fields (farmland) in the plot `cell`, where the painting
// has it (tree_dot): one of the trees in the pictures, turned its own way.
const LONE_TREES = 0.049; // the share of the plots with one
fn lone_tree_there(cell: vec2f, o: vec3f, side: vec2f) -> TreeThere {
  var tree: TreeThere;
  let pick = hash2(cell + 41.0);
  if (pick >= max(LONE_TREES, BANK_TREES)) {
    return tree;
  }
  let by_lake = pick >= LONE_TREES;
  let size = (0.13 + 0.1 * hash2(cell + 5.0)) / 2.5;
  let at = (cell + 0.5 + (vec2f(hash2(cell), hash2(cell + 17.0)) - 0.5) * 0.5) / 2.5;
  let off = at - o.xz;
  let fade = mix(farm_fade(at), tree_stands(length(off)), winter());
  // (But for those the ray passes by.)
  if (fade <= 0.02 || abs(off.x * side.y - off.y * side.x) >= 0.31) {
    return tree;
  }
  // On the banks of the lakes, or else on open ground.
  let plot = lone_plot(cell, true);
  if (select(min(plot.y, plot.z), plot.w, by_lake) <= 0.5) {
    return tree;
  }
  // By the lakes willow and alder, for which maple and lime stand in.
  let kind = select(lone_tree_kind(cell), select(1, 2, ihash(cell, 78u) < 0.55), by_lake);
  let big = (0.04 + 2.4 * size * 0.85) / (2.0 * TREE_HALF) * TREE_SIZE[kind]; // its sphere's radius
  // No two alike: each taller or shorter, broader or slimmer than the
  // picture, and some the picture's mirror image.
  let tall = 0.8 + 0.45 * hash2(cell + 23.0);
  let wide = (0.85 + 0.25 * hash2(cell + 29.0)) * select(1.0, -1.0, hash2(cell + 31.0) < 0.5);
  // Sinking into the flat painting with distance, but only at the very
  // last: a crown pressed flat looks like a cushion.
  let squash = max(smoothstep(0.0, 0.3, fade), 0.05) * tall;
  tree.s = Standing(vec3f(at.x, plot.x, at.y), big, squash, wide, 6.2831853 * ihash(cell, 5u), 0.0);
  tree.kind = kind;
  tree.id = cell;
  tree.by_lake = by_lake;
  return tree;
}

// The lone trees, from the pictures. Walks the grid of their plots under the
// ray from `t0`, up to `t1`.
fn lone_trees_hit(o: vec3f, d: vec3f, farm: bool, t0: f32, t1: f32) -> ReliefHit {
  var best = ReliefHit(false, t1, Ground(0.0, M_CROWN, vec2f(0.0), 0.0, 0), vec3f(0.0, 1.0, 0.0));
  let start = (o.xz + d.xz * t0) * 2.5;
  var cell = floor(start);
  let side = d.xz / max(length(d.xz), 1e-4);
  let way = select(vec2f(-1.0), vec2f(1.0), d.xz >= vec2f(0.0));
  let delta = 1.0 / max(abs(d.xz), vec2f(1e-6)) / 2.5;
  var next = t0 + select(fract(start), 1.0 - fract(start), way > vec2f(0.0)) * delta;
  for (var k = 0; k < select(38, 100, farm && winter() > 0.5); k++) {
    var tree: TreeThere;
    if (farm) {
      tree = lone_tree_there(cell, o, side);
    } else {
      tree = lone_fir_there(cell, o, d, side);
    }
    if (tree.s.big > 0.0) {
      let nearest = best.t;
      take_tree(&best, o, d, tree.s, tree.kind, tree.id);
      if (tree.by_lake && best.t < nearest) {
        best.g.kind = tree.kind + BY_LAKE;
      }
    }
    let t = min(next.x, next.y);
    if (t > best.t || t > t1) {
      break;
    }
    if (next.x < next.y) {
      next.x += delta.x;
      cell.x += way.x;
    } else {
      next.y += delta.y;
      cell.y += way.y;
    }
  }
  return best;
}

// The tree of the mountains' stands at the place `c` of their grid.
// `side`, the way of the ray across the ground, and `across`, how far it goes
// that way for each 1 of its length.
fn stand_tree_there(c: vec2f, o: vec3f, d: vec3f, side: vec2f, across: f32) -> TreeThere {
  var there: TreeThere;
  let at = stand_place(c) * STAND_GRID;
  let off = at - o.xz;
  let size = ihash(c, 29u);
  // Past it by more than its crown reaches.
  if (abs(off.x * side.y - off.y * side.x) > 0.055 + 0.04 * size) {
    return there;
  }
  let grown = tree_stands(length(off));
  if (grown <= 0.02) {
    return there;
  }
  // Over it, or in the ground before it gets there.
  let beside = dot(off, side);
  let reach = 0.06 + 0.045 * size;
  let nearer = o.y + d.y * (beside - reach) / across;
  let further = o.y + d.y * (beside + reach) / across;
  let tree = stand_tree(c);
  if (tree.y == 0.0 || min(nearer, further) > tree.x + 0.11 + 0.095 * size || max(nearer, further) < tree.x - 0.03) {
    return there;
  }
  let wide = (0.78 + 0.5 * ihash(c, 47u)) * select(1.0, -1.0, ihash(c, 59u) < 0.5);
  there.s = Standing(vec3f(at.x, tree.x, at.y), tree.y * grown / (2.0 * TREE_HALF), 1.0, wide, 6.2831853 * ihash(c, 5u), tree.w);
  there.kind = i32(tree.z);
  there.id = c;
  return there;
}

// So the tree of the hills' woods.
const IN_WOOD = 4096.0; // added to the id of a tree in the hills' woods
fn wood_tree_there(c: vec2f, o: vec3f, d: vec3f, side: vec2f, across: f32) -> TreeThere {
  var there: TreeThere;
  let at = stand_place(c) * WOOD_GRID;
  let off = at - o.xz;
  if (abs(off.x * side.y - off.y * side.x) > 0.17) {
    return there;
  }
  let tree = wood_tree(c);
  let grown = farm_fade(at);
  if (tree.y == 0.0 || grown <= 0.02) {
    return there;
  }
  let beside = dot(off, side);
  let nearer = o.y + d.y * (beside - 0.17) / across;
  let further = o.y + d.y * (beside + 0.17) / across;
  if (min(nearer, further) > tree.x + tree.y * 1.15 || max(nearer, further) < tree.x - 0.03) {
    return there;
  }
  let wide = (0.92 + 0.55 * ihash(c, 47u)) * select(1.0, -1.0, ihash(c, 59u) < 0.5);
  there.s = Standing(vec3f(at.x, tree.x, at.y), tree.y / (2.0 * TREE_HALF), max(grown, 0.05), wide, 6.2831853 * ihash(c, 5u), 0.0);
  // (In winter some of the oaks are bare, as wood_leaves has it.)
  there.kind = i32(tree.z);
  if (there.kind == 0 && winter() > 0.5 && ihash(c, 91u) < 0.4) {
    there.kind = TREE_OLD_OAK;
  }
  there.id = c + vec2f(IN_WOOD, 0.0);
  return there;
}

// The nearest tree of the mountains' stands or the hills' woods, from the
// pictures, that the ray meets within `reach_to` eye heights, or `known` if that
// is nearer. Walks the rows of their grid that the ray crosses, looking at the
// four places nearest to it in each: a crown reaches over into the next place.
fn tree_rows_hit(o: vec3f, d: vec3f, farm: bool, t0: f32, reach_to: f32, known: ReliefHit) -> ReliefHit {
  var best = known;
  let across = max(length(d.xz), 1e-4);
  let end = min(best.t, reach_to / across);
  if (t0 >= end) {
    return best;
  }
  let along_x = abs(d.x) > abs(d.z);
  let grid = select(STAND_GRID, WOOD_GRID, farm);
  let origin = o.xz / grid;
  let step = d.xz / grid;
  let a0 = select(origin.y, origin.x, along_x);
  let b0 = select(origin.x, origin.y, along_x);
  let da = select(step.y, step.x, along_x);
  let db = select(step.x, step.y, along_x);
  let way = select(-1.0, 1.0, da >= 0.0);
  let per_row = 1.0 / max(abs(da), 1e-4);
  var row = floor(a0 + da * t0) - way; // the row before: its crowns reach over too
  let side = d.xz / across;
  // How fast ray and ground can close in on each other, from row to row; and
  // how high over the ground the ray is sure to clear a row's trees, which
  // stand up to 0.18 (in the hills 0.32) from where it crosses the row.
  let closing = max(land_steep(farm) * across - d.y, 0.05) * per_row;
  let clear = select(0.2 + 0.18 * land_steep(false) + 0.28 * abs(d.y) / across, 0.24 + 0.32 * land_steep(true) + 0.4 * abs(d.y) / across, farm)
    + select(LAND_OFF, HILLS_OFF, farm);
  for (var k = 0; k < select(110, 84, farm); k++) {
    let mid = (row + 0.5 - a0) * way * per_row; // t at the row's middle
    if (mid - per_row > min(best.t, end)) {
      break;
    }
    // Over the trees by far: on to where it could first meet one.
    let spare = o.y + d.y * mid - land_near(o.xz + d.xz * mid, farm) - clear;
    if (spare > 0.0) {
      row += way * (1.0 + floor(spare / closing));
      continue;
    }
    let lane = floor(b0 + db * mid + 0.5);
    let place = select(vec2f(lane, row), vec2f(row, lane), along_x);
    var none = 0.0;
    if (farm) {
      none = wood_tree(place).w;
    } else {
      let here = stand_tree(place);
      none = select(0.0, here.w, here.y == 0.0);
    }
    if (none >= 4.0) {
      row += way * (none - 3.0); // no stand for a while
      continue;
    }
    for (var j = -2; j <= 1; j++) {
      let c = select(vec2f(lane + f32(j), row), vec2f(row, lane + f32(j)), along_x);
      var tree: TreeThere;
      if (farm) {
        tree = wood_tree_there(c, o, d, side, across);
      } else {
        tree = stand_tree_there(c, o, d, side, across);
      }
      if (tree.s.big > 0.0) {
        take_tree(&best, o, d, tree.s, tree.kind, tree.id);
      }
    }
    row += way;
  }
  return best;
}

// From where to where along the ray from `o` along `d` it is between the
// lowest ground and `top`; y below x, nowhere.
fn between_heights(o: vec3f, d: vec3f, top: f32) -> vec2f {
  if (d.y < -1e-4) {
    return vec2f(max((top - o.y) / d.y, 0.0), (RELIEF_LOW - o.y) / d.y);
  }
  if (o.y >= top) {
    return vec2f(0.0, -1.0);
  }
  return vec2f(0.0, (top - o.y) / max(d.y, 1e-4));
}

// Where the ray from `o` along `d` meets the bare ground, its hills and
// valleys, after `t0`; -1, nowhere before they level out.
fn land_hit(o: vec3f, d: vec3f, farm: bool, t0: f32) -> f32 {
  let across = max(length(d.xz), 1e-4);
  let span = between_heights(o, d, land_top(farm));
  // Where it leaves the round of the hills.
  let along = dot(o.xz, d.xz) / across;
  let out = (-along + sqrt(max(along * along + HILLS_END.y * HILLS_END.y - dot(o.xz, o.xz), 0.0))) / across;
  let end = min(span.y, out);
  var t = max(span.x, t0);
  if (t >= end) {
    return -1.0;
  }
  var before = t;
  var over = 0.0;
  for (var i = 0; i < 56; i++) {
    let gap = o.y + d.y * t - land_height(o.xz + d.xz * t, farm);
    if (gap < 0.0) {
      var a = before;
      var b = t;
      var under = -gap;
      for (var k = 0; k < 4; k++) {
        let m = mix(a, b, clamp(over / max(over + under, 1e-6), 0.05, 0.95));
        let left = o.y + d.y * m - land_height(o.xz + d.xz * m, farm);
        if (left < 0.0) {
          b = m;
          under = -left;
          over *= 0.5;
        } else {
          a = m;
          over = left;
          under *= 0.5;
        }
      }
      return b;
    }
    before = t;
    over = gap;
    t += max(gap / max(land_steep(farm) * across - d.y, 0.05), 0.01 + 0.012 * t);
    if (t > end) {
      if (before >= end) {
        return -1.0;
      }
      t = end; // (which may lie under water already)
    }
  }
  return t;
}

// Where the ray from the eye along `d` meets the land: `found`, on its hills
// and valleys; else on the level ground beyond them, or nowhere. `hit`, on
// what stands in relief there.
struct LandRay {
  found: bool,
  t: f32,
  hit: ReliefHit,
}

fn land_eye() -> vec3f {
  return vec3f(look.eye_sea.x, eye_height(), look.eye_sea.y);
}

fn land_ray(d: vec3f, farm: bool) -> LandRay {
  var ray = LandRay(false, 0.0, ReliefHit(false, 0.0, Ground(0.0, M_GROUND, vec2f(0.0), 0.0, 0), vec3f(0.0)));
  if (!RELIEF) {
    return ray;
  }
  let o = land_eye();
  let across = max(length(d.xz), 1e-4);
  var t0 = 0.0;
  // First through the ground in relief, then on beyond it, to where the ray meets the
  // land: the mountains' trees there, or the hills' lone ones. (Gone round twice, as the
  // trees are so looked for in one place: every call is a copy in the compiled shader.)
  var part = 1;
  //<relief>
  part = select(1, 0, relief_reach() > 0.05);
  //</relief>
  for (; part < 2; part++) {
    let beyond = part == 1;
    if (beyond) {
      ray.t = land_hit(o, d, farm, t0);
      ray.found = ray.t >= 0.0;
    }
    //<trees>
    if (beyond && !(far_trees(farm) || on_paint() > 0.0)) {
      break;
    }
    let span = between_heights(o, d, select(relief_top(farm), land_top(farm) + TREES_TALL, beyond));
    var start = span.x;
    var end = min(span.y, relief_reach() / across);
    var reach = relief_reach();
    var near = end;
    if (beyond) {
      start = max(t0, span.x);
      end = min(select(1e6, ray.t, ray.found), trees_reach() / across);
      reach = select(trees_reach(), farm_reach(), farm);
      near = min(end, reach / across);
    }
    if (start >= end) {
      continue;
    }
    var tree = lone_trees_hit(o, d, farm, start, select(end, near, farm && winter() <= 0.5));
    let painted = beyond && farm; // (there only on the painted ground: see on_paint)
    if (!painted || (on_paint() > 0.0 && start < near)) {
      tree = tree_rows_hit(o, d, farm, start, reach, tree);
      if (painted) {
        tree = fields_hit(o, d, start, near, tree);
      }
    }
    //<relief>
    if (!beyond) {
      tree = relief_hit(o, d, farm, start, end, tree);
      ray.hit = tree;
      t0 = tree.t;
    }
    //</relief>
    if (tree.found) {
      ray.hit = tree;
      ray.t = tree.t;
      ray.found = true;
      break;
    }
    //</trees>
  }
  return ray;
}

// The tree of a grove (`k` 0 or 1) or of the orchard `f` (2 or 3), left or right of the
// ray at `p`, but for those whose places are in `tried`, looked at already.
fn fruit_tree_near(best: ptr<function, ReliefHit>, tried: ptr<function, array<vec2f, 4>>, k: i32, o: vec3f, d: vec3f, p: vec2f, rows: vec2f, f: Field, sure: vec3f) {
  let orchard = k >= 2;
  var c: vec2f;
  if (orchard) {
    c = orchard_place(p, rows);
  } else {
    c = grove_place(p);
  }
  if (all(c == (*tried)[k & 2]) || all(c == (*tried)[(k & 2) + 1])) {
    return;
  }
  (*tried)[k] = c;
  var grown: FruitTree;
  var sort = -1.0;
  if (orchard) {
    if (!meets_fruit_tree(o, d, max(length(d.xz), 1e-4), orchard_tree_at(c, rows))) {
      return;
    }
    grown = orchard_tree_in(c, rows, f, sure);
    sort = hash2(f.cell + 71.0);
  } else {
    grown = grove_tree_in(c);
  }
  if (grown.size > 0.0) {
    fruit_tree_hit(best, o, d, grown, sort);
  }
}

// What else grows among the fields where the ground is only painted (see
// farm_reach): the orchards' trees, the lakes', the hedges and the scrub, from
// the pictures, between `t0` and `t1`, if nearer than `known`.
const ORCHARDS_TALL = 0.14;
fn fields_hit(o: vec3f, d: vec3f, t0: f32, t1: f32, known: ReliefHit) -> ReliefHit {
  var best = known;
  let across = max(length(d.xz), 1e-4);
  let closing = max(land_steep(true) * across - d.y, 0.05);
  let beside = vec2f(-d.z, d.x) / across * 0.055;
  let level = lake_level(true);
  var seen = vec2f(1e6);
  var tried = array<vec2f, 4>(vec2f(1e6), vec2f(1e6), vec2f(1e6), vec2f(1e6)); // as in relief_hit
  var t = t0;
  var before = -1.0;
  var no_orchard = 0.0; // up to where along the ray there is none
  var no_grove = 0.0;
  // The orchard the ray is in, and up to where along the ray it surely still is.
  var f: Field;
  var rows = vec2f(0.0);
  var same = -1.0;
  var sure = vec2f(0.0); // where it was looked up
  for (var i = 0; i < 44; i++) {
    let stop = min(best.t, t1);
    if (t > stop) {
      if (before >= stop) {
        break;
      }
      t = stop;
    }
    before = t;
    let p = o.xz + d.xz * t;
    let h = o.y + d.y * t;
    // (Its height from the table: the true one costs several times as much, and is only
    // needed where a field is looked up.)
    let above = h - land_near(p, true) - HILLS_OFF;
    let over = above - GROVES_TALL;
    if (over > 0.0) {
      t += over / closing + 0.01;
      continue;
    }
    // (Longer strides once it has gone a long way close over the ground.)
    let stride = (1.0 + 0.06 * f32(max(i - 20, 0))) / across;
    var on = max(0.8 * SHRUB_GRID * stride, (above - HEDGES_TALL) / closing);
    if (above < HEDGES_TALL + 0.03) {
      seen = shrubs_hit(&best, o, d, p, seen);
    }
    // (Open land is 0.5 over the water: the belt must end below that, or its trees
    // are looked for everywhere. A basin's side climbs by 0.5 at the most up there.)
    var away = 1e3;
    if (t >= no_grove) {
      away = basin(p) - level;
      no_grove = select(t, t + 0.1 / across, away >= 0.49);
    }
    let grove = away < BELT_WIDEST + 0.07;
    if (grove) {
      on = min(on, 0.09 * stride);
    }
    var orchard = false;
    if (above < ORCHARDS_TALL) {
      if (t >= no_orchard) {
        orchard = t < same;
        if (!orchard) {
          f = field_among(p, swells(p, true));
          orchard = is_orchard(hash2(f.cell + 61.0));
          rows = field_rows(f);
          same = t + 0.8 * f.border / across;
          sure = p;
        }
        if (orchard) {
          on = min(on, 0.06 * stride);
        } else {
          no_orchard = t + max(f.border, 0.04) / across;
        }
      }
      on = min(on, max(no_orchard - t, 0.04 * stride));
    } else {
      on = min(on, max((above - ORCHARDS_TALL) / closing, 0.04 * stride));
    }
    for (var k = select(2, 0, grove); k < select(2, 4, orchard); k++) {
      fruit_tree_near(&best, &tried, k, o, d, p + select(-beside, beside, (k & 1) == 1), rows, f, vec3f(sure, 0.8 * f.border));
    }
    t += on;
  }
  return best;
}

// The grass standing up at `t` along the ray, as the ground it stands on.
fn in_grass(o: vec3f, d: vec3f, t: f32) -> ReliefHit {
  ray_height = -1.0;
  return ReliefHit(true, t, Ground(o.y + d.y * t, M_GROUND, vec2f(0.0), 0.0, 0), vec3f(0.0));
}

// Where the ray from `o` along `d` meets the ground in relief between `t_start` and
// `t_end`, or what stands on it, if it does; if not, how far along it that is sure
// (t). `trees`, the nearest of the lone trees and the woods' that it meets.
fn relief_hit(o: vec3f, d: vec3f, farm: bool, t_start: f32, t_end: f32, trees: ReliefHit) -> ReliefHit {
  var out = ReliefHit(false, 0.0, Ground(0.0, M_GROUND, vec2f(0.0), 0.0, 0), vec3f(0.0));
  let down = -d.y;
  let across = length(d.xz);
  let high = high_detail(); // more, shorter steps, through the ground's every bump
  var tree = trees;
  var t_stop = tree.t;
  if (farm) {
    orchard_pictured = true;
  } else {
    pictured = true;
  }
  shrubs_pictured = true;
  var shrubs_seen = vec2f(1e6);
  var t = t_start;
  var before = t;
  var gap_before = 0.0;
  // How far along the ray was last asked, and how high over grassy ground; and the same where
  // it came lowest over it before it rose clear again, past a rise (see grass_before).
  // (Whatever more is kept from step to step costs: three such took 1 ms of a picture.)
  var last = vec2f(0.0, 1.0);
  var low = last;
  let grassy = winter() < 0.95;
  // The groves' places last looked at, left and right of the ray, and the orchard's.
  var tried = array<vec2f, 4>(vec2f(1e6), vec2f(1e6), vec2f(1e6), vec2f(1e6));
  let beside = vec2f(-d.z, d.x) / max(across, 1e-4) * 0.055;
  let steps = select(32, 64, high);
  let least = select(select(vec2f(0.005, 0.014), vec2f(0.004, 0.012), high), vec2f(0.006, 0.017), !farm);
  let slope = select(1.3, 2.0, farm); // steeper than this, a step can pass through a tree's tip
  // Once a step ends under the ground, the tries that close in on where the ray crossed it,
  // between `before` and `t`: in the mountains by a straight line between how far above and
  // below it was (`gap_before`, `under`), which takes fewer tries. (In the same loop, so
  // that the ground is asked for in one place: see land_ray.)
  let tries = select(select(2, 3, high), select(4, 6, high), farm);
  var k = -1;
  var under = 0.0;
  var lod = 0.0;
  for (var i = 0; i < steps || k >= 0; i++) {
    // (The last try, what the ground is there.)
    let done = k == tries;
    var at = t;
    if (k >= 0) {
      if (!done) {
        at = mix(before, t, select(clamp(gap_before / max(gap_before + under, 1e-6), 0.1, 0.9), 0.5, farm));
      }
      ray_height = select(o.y + d.y * at, -1.0, done);
    } else {
      lod = PIXEL_ANGLE * t;
      ray_height = o.y + d.y * t;
      // Well over all that grows: on to where it could first meet any of it.
      let over_all = ray_height - land_near(o.xz + d.xz * t, farm) - select(LAND_OFF, HILLS_OFF, farm) - GROVES_TALL;
      if (over_all > 0.0) {
        before = t;
        gap_before = over_all + GROVES_TALL;
        t += max(over_all / max(down + land_steep(farm) * across, 0.05), (over_all + GROVES_TALL) / max(down + slope * across, 0.05));
        if (t > t_stop) {
          if (before >= t_stop) {
            break;
          }
          t = t_stop;
        }
        continue;
      }
      ray_spare = vec2f(0.0);
      orchard_about = false;
      grove_about = false;
    }
    let g = ground_at(o.xz + d.xz * at, farm, lod, high || done);
    if (done) {
      out.g = g;
      out.found = true;
      out.t = t;
      break;
    }
    let gap = o.y + d.y * at - g.h;
    if (k >= 0) {
      if (gap < 0.0) {
        t = at;
        under = -gap;
        gap_before *= 0.5; // (so that neither end stays put)
      } else {
        before = at;
        gap_before = gap;
        under *= 0.5;
      }
      k++;
      continue;
    }
    if (gap > last.y && last.y < low.y) {
      low = last;
    }
    last = vec2f(t, select(1.0, gap, g.mat == M_GROUND));
    if (grove_about || orchard_about) {
      // The crowns reach out over the places next to their own, so those a
      // little to either side of the ray are looked at.
      let rows = field_rows(orchard_field);
      for (var j = select(2, 0, grove_about); j < select(2, 4, orchard_about); j++) {
        if (j == 2 && tree.t <= t) {
          break;
        }
        fruit_tree_near(&tree, &tried, j, o, d, o.xz + d.xz * t + select(-beside, beside, (j & 1) == 1), rows, orchard_field, orchard_known.xyz);
      }
      t_stop = tree.t;
      if (t_stop <= t) {
        break;
      }
    }
    // (None reaches so high over the ground that a ray well above it need ask.)
    var over_shrubs = gap;
    if (gap < 0.2) {
      over_shrubs = ray_height - shrubs_reach(o.xz + d.xz * t);
    }
    if (over_shrubs < 0.0) {
      shrubs_seen = shrubs_hit(&tree, o, d, o.xz + d.xz * t, shrubs_seen);
      t_stop = tree.t;
      if (t_stop <= t) {
        break;
      }
    }
    if (gap < 0.0) {
      k = 0;
      under = -gap;
      continue;
    }
    before = t;
    gap_before = gap;
    let stride = min(ray_spare.x / max(down + land_steep(farm) * across, 0.05), ray_spare.y / max(across, 1e-4));
    // (Longer toward the last of them: a ray that skims a rise ran out before the foot of the trees
    // beyond, whose tops alone were drawn.)
    let late = select(smoothstep(0.4, 0.9, f32(i) / f32(steps)), 0.0, high);
    let shortest = (least.x + least.y * t) * (1.0 + 2.5 * late);
    var stretch = max(max(gap / max(down + slope * across, 0.05), shortest), stride);
    if (orchard_about && gap > 0.05) {
      stretch = min(stretch, (0.06 + 0.05 * late) / max(across, 1e-4)); // (among the tops of an orchard's trees, on to the next)
    }
    if (over_shrubs < 0.0) {
      stretch = min(stretch, select(0.8, 0.55, farm) * SHRUB_GRID / max(across, 1e-4)); // (among shrubs, on to the next)
    } else if (over_shrubs < 1.0) {
      stretch = min(stretch, max(over_shrubs / max(down + slope * across, 0.05), least.x + least.y * t));
    }
    t += stretch;
    if (t > t_stop) {
      if (before >= t_stop) {
        break;
      }
      t = t_stop; // (which may lie under water already)
    }
  }
  // (Asked here, once, and not at each rise: twice in the shader it took 1 ms of a picture.)
  if (grassy) {
    if (!out.found) {
      // Before the foot of a trunk or a bush, between the last two steps; or it skimmed the
      // grass until its steps ran out.
      if (tree.found && gap_before < 0.03 && last.y < 0.03) {
        let part = clamp((tree.t - before) / max(last.x - before, 1e-5), 0.0, 1.0);
        last = vec2f(tree.t, max(mix(gap_before, last.y, part), 0.0));
      }
      if (last.y < low.y) {
        low = last;
      }
    }
    if (low.y < RAPE_TALL * SWARD_TALL && low.y > 0.0 && low.x > 0.04 && PIXEL_ANGLE * low.x < 0.6 * SWARD_TALL
      && grass_before(o.xz + d.xz * low.x, d, low.y, PIXEL_ANGLE * low.x, o.y + d.y * low.x - low.y, farm)) {
      return in_grass(o, d, low.x);
    }
  }
  if (out.found) {
    return out;
  }
  ray_height = -1.0;
  if (!tree.found) {
    tree.t = before; // (the next step may lie inside a bank already)
  }
  return tree;
}

// The ground's slope at `p`, as a normal.
fn relief_normal(p: vec2f, farm: bool, lod: f32, h: f32) -> vec3f {
  let e = max(0.003, lod * 0.7);
  var beside = vec2f(0.0);
  for (var i = 0; i < 2; i++) {
    beside[i] = ground_at(p + select(vec2f(e, 0.0), vec2f(0.0, e), i == 1), farm, lod, true).h;
  }
  return normalize(vec3f(h - beside.x, e, h - beside.y));
}

// Dead leaves lying on the floor of a wood at `p`, seen from near by: how light
// each is, about 1 on average, and dark between them.
fn dead_leaves(p: vec2f, fp: f32) -> f32 {
  let near = smoothstep(0.0011, 0.0004, fp);
  if (near <= 0.0) {
    return 1.0;
  }
  var light = 0.6;
  for (var k = 0; k < 3; k++) {
    // (Three layers, each on a grid turned and set off against the others'.)
    let turn = 0.4 + 1.1 * f32(k);
    let cs = vec2f(cos(turn), sin(turn));
    let q = vec2f(p.x * cs.x - p.y * cs.y, p.x * cs.y + p.y * cs.x) * (430.0 + 110.0 * f32(k)) + f32(k) * 17.3;
    let c = floor(q);
    let own = ihash(c, 211u);
    let lies = 6.2831853 * fract(own * 41.0);
    let off = q - c - 0.5 - (vec2f(fract(own * 7.3), fract(own * 19.7)) - 0.5) * 0.3;
    let along = off.x * cos(lies) + off.y * sin(lies);
    let across = off.y * cos(lies) - off.x * sin(lies);
    // Pointed at both ends, with a rib down the middle.
    let on = smoothstep(0.03, -0.03, abs(across) - 0.24 * (1.0 - along * along * 5.0));
    light = mix(light, (0.7 + 0.75 * own) * (1.0 - 0.25 * smoothstep(0.04, 0.0, abs(across))), on);
  }
  return mix(1.0, light, near);
}
// The furrows in the bark of a trunk at `at`, whose surface faces `n`, running up it.
fn bark(at: vec3f, n: vec3f, fp: f32) -> f32 {
  let near = smoothstep(0.0012, 0.0004, fp);
  if (near <= 0.0) {
    return 1.0;
  }
  let round = atan2(n.z, n.x);
  let deep = noise(vec2f(round * 5.0 + 30.0, at.y * 75.0));
  let small = noise(vec2f(round * 11.0 + 60.0, at.y * 260.0));
  return mix(1.0, 0.5 + 0.7 * smoothstep(0.25, 0.6, deep) + 0.3 * small, near);
}

// How far the eye is down in a wood, 0 to 1. It gets used to the shade there, as
// a camera is set for it: what stands in the wood is seen lighter.
var<private> used_to_wood: f32 = 0.0; // eye_in_wood, worked out once a picture (see vs_seen)
fn eye_in_wood(farm: bool) -> f32 {
  let e = look.eye_sea.xy;
  let low = smoothstep(0.2, 0.11, eye_height() - land_height(e, farm));
  if (low <= 0.0) {
    return 0.0;
  }
  if (farm) {
    return low * smoothstep(0.575, 0.625, wood_stands(e));
  }
  let h = land_height(e, farm);
  return low * smoothstep(0.48, 0.545, fir_stands_about(e, alp(e, h), basin(e) - lake_level(farm)));
}

// How dark the ground is at `p` under the nearest tree, 0 to 1: most at its foot.
fn at_foot(p: vec2f, farm: bool, in_wood: bool) -> f32 {
  var dark = 0.0;
  // (On snow narrow and frayed, or it is a round.)
  var wide = 0.38;
  if (winter() > 0.0) {
    wide *= mix(1.0, 0.3 + 0.6 * noise(p * 71.0), winter());
  }
  if (!farm || in_wood) {
    let grid = select(STAND_GRID, WOOD_GRID, farm);
    let q = p / grid;
    let c0 = floor(q - 0.5);
    for (var k = 0; k < 4; k++) {
      let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
      var tall = 0.0;
      if (farm) {
        tall = wood_tree(c).y;
      } else {
        tall = stand_tree(c).y;
      }
      if (tall > 0.0) {
        dark = max(dark, smoothstep(wide * tall, 0.0, length(q - stand_place(c)) * grid));
      }
    }
  }
  let plot = floor(p * 2.5);
  let off = length(p - lone_fir_place(plot));
  if (!farm && off < 0.08) {
    dark = max(dark, smoothstep(wide, 0.0, off / max(lone_fir(plot).tall, 0.001)));
  }
  return dark;
}

// What the shrubs from the pictures (see shrubs_hit) leave to the ground at
// `at`: x, of the sun, y, of the light of the sky. Each is taken for a round
// crown, there where it is drawn.
fn shrubs_shade(at: vec3f) -> vec2f {
  var left = vec2f(1.0);
  let sun = look.sun.xyz;
  let along = length(sun.xz) / max(sun.y, 0.05);
  let way = sun.xz / max(length(sun.xz), 1e-4);
  var seen = vec2f(1e6);
  // On toward the sun as far as one could stand whose shade falls here.
  for (var i = 0; i < 4; i++) {
    let off = f32(i) * SHRUB_GRID;
    if (i > 0 && (off > 0.066 * along + 0.5 * SHRUB_GRID || sun.y <= 0.0)) {
      break;
    }
    let c0 = floor(shrub_among(at.xz + way * off) - 0.5);
    if (all(c0 == seen)) {
      continue;
    }
    for (var k = 0; k < 4; k++) {
      let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
      if (all(abs(c - seen - 0.5) < vec2f(1.0))) {
        continue;
      }
      let s = shrub(c);
      if (s.y <= 0.0) {
        continue;
      }
      let within = vec2f((floor(s.w) + 0.5) / 32.0, fract(s.w));
      let foot = shrub_at(c + within);
      let grown = farm_fade(foot);
      if (grown <= 0.02) {
        continue;
      }
      let room = 0.5 + min(min(within.x, within.y), 1.0 - max(within.x, within.y));
      // (As wide as shrubs_hit draws it: a small one is no wider than half as much again as it is made.)
      let made = 0.7 * s.y;
      let reach = clamp(SHRUB_GRID * min(0.66 + 0.3 * ihash(c, 13u), room), 0.5 * made, 1.5 * made);
      let half_tall = 0.5 * s.y * grown;
      let to = vec3f(foot.x, s.x + half_tall, foot.y) - at;
      left.y = min(left.y, 1.0 - 0.6 * grown * smoothstep(1.4, 0.35, length(to.xz) / reach));
      if (sun.y > 0.0) {
        let into = vec3f(1.0 / reach, 1.0 / half_tall, 1.0 / reach);
        let m = to * into;
        let d = sun * into;
        left.x = min(left.x, smoothstep(0.7, 1.15, length(m - d * max(dot(m, d) / dot(d, d), 0.0))));
      }
    }
    seen = c0;
  }
  return left;
}

// How much sun reaches `at`, 0 to 1: a ray toward it, marched through the
// ground in relief, softly shadowed by what it passes close over.
fn relief_sun(at: vec3f, farm: bool) -> f32 {
  let sun = look.sun.xyz;
  if (sun.y <= 0.0) {
    return 1.0;
  }
  var lit = 1.0;
  var t = 0.008;
  let high = high_detail(); // longer, sharper shadows
  let reach = select(vec2f(0.02, 0.2), vec2f(select(0.016, 0.01, farm), 0.25), high);
  // Whether the ray climbs faster than the land can, and by enough to get no shade from it.
  let climbs = sun.y - land_steep(farm) * length(sun.xz) > 0.1;
  for (var i = 0; i < select(5, select(8, 12, farm), high); i++) {
    let q = at + sun * t;
    if (q.y > relief_top(farm)) {
      break;
    }
    // Well over all that grows, so in no shade here.
    if (q.y - land_near(q.xz, farm) - select(LAND_OFF, HILLS_OFF, farm) > GROVES_TALL) {
      if (climbs) {
        break;
      }
      t += reach.y;
      continue;
    }
    ray_height = q.y;
    ray_spare = vec2f(0.0);
    let gap = q.y - ground_at(q.xz, farm, 0.02, high).h;
    ray_height = -1.0;
    if (climbs && ray_spare.x > 0.0 && ray_spare.y > 1e2 && gap > 0.1 * t) {
      break; // (over all that grows, and nothing on the way rises to it)
    }
    lit = min(lit, clamp(select(10.0, 16.0, high) * gap / t, 0.0, 1.0));
    if (lit <= 0.0) {
      break;
    }
    t += clamp(gap * 2.0, reach.x, reach.y);
  }
  return lit;
}

// The mountains' ground's colour in the flat painting at `p` (rgb), and how much
// sun reaches it (a); `trees`, how much of the painted trees to draw (the rest
// stand in relief). (The hills': farmland.)
fn floor_colour(p: vec2f, fp: f32, foot: f32, away: f32, trees: f32) -> vec4f {
  let a = alp(p, land_height(p, false));
  let shore = smoothstep(0.016, 0.0, away); // a narrow rim, washed bare
  let stands = fir_stands_at(p, fp, a, away);
  let blur = min(fp * 0.06, 0.08);
  // (The woods stand out from the meadow far off too, most of all from snow: their
  // edges are ragged there, with clumps and single trees before them.)
  var grain = 0.5;
  var ragged = 0.0;
  var soft = blur;
  if (winter() > 0.0 || (fp > 0.012 && (abs(stands + foot * 0.45 - 0.52) < 0.19 + soft || (trees > 0.0 && stands + foot * 0.45 > 0.5)))) { // (only where it can tell)
    grain = wood_grain(p, fp);
    soft += 0.05 * smoothstep(0.012, 0.045, fp) * winter();
    ragged = mix(0.5, 0.25, smoothstep(0.3, 1.5, fp)) * (grain - 0.5) * smoothstep(0.012, 0.045, fp) * mix(0.6, 1.0, winter());
  }
  var wooded = smoothstep(0.5 - soft, 0.54 + soft, stands + foot * 0.45 + ragged);
  wooded = mix(wooded, 0.45 + 0.4 * foot, smoothstep(0.3, 1.0, fp / mix(2.0, 6.0, winter())));
  wooded *= stand_density(a) / 0.9; // the meadow between trees that stand apart
  if (wooded > 0.97 && trees <= 0.0 && winter() <= 0.0) {
    // Within a stand whose trees stand up from the pictures: only its floor.
    let moss = smoothstep(0.25, 0.5, noise(p * 14.0 + vec2f(3.0, 6.0)));
    return vec4f(mix(FOREST_FLOOR, vec3f(0.12, 0.17, 0.06), moss), 1.0 - 0.45 * (1.0 - relief_fade(p)));
  }
  // Meadow: grass in sunlit swathes and darker hollows, paler at the shore.
  let fields = fine(noise(p * 0.18 + vec2f(4.4, 8.8)), 5.0, fp);
  let swathe = fine(noise(p * 0.8 + vec2f(1.9, 0.0)), 1.2, fp);
  let tuft = fine(tufts(p * 6.0), 0.17, fp);
  var meadow = meadow_green(smoothstep(0.15, 0.6, a)) * (0.72 + 0.27 * fields + 0.32 * swathe + 0.14 * tuft);
  meadow = mix(meadow, vec3f(0.46, 0.44, 0.22), smoothstep(0.6, 0.8, fields) * (0.5 - 0.4 * spring())); // drier, yellower grass
    // Greener, lusher hollows.
  let patchy = fine(tufts(p * 7.0 + vec2f(9.0, 3.0)), 0.15, fp);
  meadow *= mix(vec3f(1.0), mix(vec3f(0.8, 0.95, 0.75), vec3f(0.85, 0.85, 0.75), autumn()), 0.7 * smoothstep(0.4, 0.7, patchy)) * (0.92 + 0.16 * patchy);
  if (winter() < 1.0) {
    meadow *= mix(patchwork(p, fp), vec3f(1.0), winter());
  }
  meadow = wild_flowers(meadow, p, fp, smoothstep(0.7, 0.55, a) * (1.0 - shore));
  meadow = high_ground(meadow, p, fp, a);
  // Snow, all over; on high, where the wind sweeps it, the rocks stand out of it.
  if (winter() > 0.0) {
    let bare = smoothstep(0.66, 0.9, a) * smoothstep(0.5, 0.75, 0.7 * noise(p * 3.1) + 0.3 * fine(noise(p * 11.0 + vec2f(5.5, 1.2)), 0.09, fp));
    meadow = lay_snow(meadow, p, fp, 0.97 - 0.6 * bare);
  }
  let bank = lake_bank(p, away, false);
  if (bank.x > 0.0) {
    meadow = mix(meadow, rough_grass(p, fp, away) * 0.9, bank.x);
  }
  meadow = strand(meadow, p, fp, away, false, bank.z);
  let dwarf = dwarf_pines(p, a) * (1.0 - shore);
  let leafy = leaves_lit();
  // The bushes above the tree line, dark patches from further off.
  meadow = mix(meadow, mix(vec3f(0.09, 0.14, 0.065), LYING_SNOW, 0.88 * winter()) * mix(leafy, 1.0, 0.8 * winter()), 0.6 * dwarf * trees);
  meadow = bank_plants(meadow, p, fp, bank, trees);
  // Forest: the trees from above, and lone ones, as they stand in relief.
  var ground = meadow;
  if (wooded * trees > 0.0) {
    ground = mix(meadow, stands_from_above(p, fp, a, grain) * leafy, wooded * trees);
  }
  // Between trees that stand up from the pictures, the floor of the wood, in deep shade.
  let under = wooded * (1.0 - trees) * (1.0 - relief_fade(p)) * (1.0 - winter());
  ground = mix(ground, FOREST_FLOOR, 0.9 * under);
  if (trees <= 0.0) {
    return vec4f(ground, (1.0 - 0.6 * stand_shade(p, fp, wooded) * winter()) * (1.0 - 0.45 * under));
  }
  let lone = lone_fir_dot(p);
  let far = smoothstep(0.04, 0.15, fp);
  let lit = 0.75 + 0.45 * clamp(0.5 + 0.5 * dot(lone.yz, toward_sun()), 0.0, 1.0);
  let crown = alpine_leaves(floor(p * 2.5), i32(lone.w));
  ground = mix(ground, mix(crown, LYING_SNOW, snow_on_crown(i32(lone.w)) * 0.7) * lit * leafy, mix(lone.x, 0.008, far) * trees);
  let shadow = mix(lone_fir_dot(p + toward_sun() * shadow_reach(0.1)).x * (1.0 - lone.x), 0.01, far);
  return vec4f(ground, (1.0 - 0.45 * shadow * trees) * (1.0 - 0.6 * stand_shade(p, fp, wooded * (1.0 - trees)) * winter()) * (1.0 - 0.45 * under));
}

// The shadows on the snow of a stand's trees beyond the relief, where the wood
// is `wooded` thick at `p`: 0 to 1.
fn stand_shade(p: vec2f, fp: f32, wooded: f32) -> f32 {
  let deep = wooded * (1.0 - relief_fade(p));
  if (deep <= 0.0 || winter() <= 0.0 || look.sun.y <= 0.0) {
    return 0.0;
  }
  let far = smoothstep(0.03, 0.09, fp);
  var shade = 0.0;
  if (far < 1.0) {
    // Each a streak from the foot away from the sun, looked up from its middle.
    let along = toward_sun() * min(shadow_reach(0.14), 0.16) / STAND_GRID;
    let q = p / STAND_GRID;
    let c0 = floor(q + 0.5 * along - 0.5);
    var frayed = 1.0;
    if (fp < 0.024) {
      frayed = 0.6 + 0.8 * fine(noise(p * 42.0), 0.024, fp);
    }
    for (var k = 0; k < 4; k++) {
      let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
      let tree = stand_tree(c);
      if (tree.y > 0.0) {
        let off = q - stand_place(c);
        let out = clamp(-dot(off, along) / max(dot(along, along), 1e-4), 0.0, 1.0);
        // (Narrow at the foot, or that is a round; and its edge frayed.)
        let wide = (0.36 + 0.14 * ihash(c, 29u)) * (1.0 - 0.75 * out) * (0.4 + 0.6 * smoothstep(0.0, 0.3, out)) * frayed;
        shade = max(shade, smoothstep(wide + 0.12, wide - 0.12, length(off + along * out)) * smoothstep(0.02, 0.2, wide));
      }
    }
  }
  return deep * mix(shade, 0.45, far);
}

// How much of a tree's crown is white in winter, of `kind`, seen from above:
// a conifer's boughs hold the snow, bare twigs hardly any.
fn snow_on_crown(kind: i32) -> f32 {
  let clear = select(0.16, select(0.6, 0.45, kind == TREE_PINE), kind == TREE_SPRUCE || kind == TREE_PINE);
  return mix(max(clear, 0.75 * hoarfrost()), select(0.7, 0.88, kind == TREE_SPRUCE || kind == TREE_PINE), laden()) * winter();
}

// The leaves of the low shrubs, each its own (`pick`, 0 to 1).
fn shrub_leaves(pick: f32) -> vec3f {
  return mix(mix(mix(TREES, vec3f(0.2, 0.26, 0.1), pick), mix(vec3f(0.2, 0.33, 0.09), vec3f(0.3, 0.38, 0.12), pick), 0.9 * spring()), mix(vec3f(0.27, 0.19, 0.08), vec3f(0.36, 0.29, 0.1), pick), 0.92 * autumn()) * (1.0 - winter()) + mix(vec3f(0.18, 0.14, 0.11), vec3f(0.26, 0.2, 0.14), pick) * winter();
}

// The mountain meadow `meadow` at `p` as its height `a` (see alp) makes it:
// above the forest the grass shorter and drier, with flowers in patches and
// scree; at the top rock, with lichen on it, and patches of old snow.
fn high_ground(meadow: vec3f, p: vec2f, fp: f32, a: f32) -> vec3f {
  let high = smoothstep(0.54, 0.7, a) * smoothstep(0.35, 0.1, fp); // (too thin a streak far off)
  if (high <= 0.0) {
    return meadow;
  }
  if (winter() >= 1.0 && smoothstep(0.6, 0.66, a) <= 0.0) {
    return meadow; // under the snow
  }
  let short_grass = mix(mix(vec3f(0.31, 0.31, 0.15), vec3f(0.36, 0.35, 0.21), 0.8 * spring()), vec3f(0.42, 0.33, 0.2), 0.8 * autumn());
  var c = mix(meadow, short_grass * (0.55 + 1.2 * meadow.g), high * 0.65);
  // Flowers: each patch mostly of one colour.
  let patches = smoothstep(0.52, 0.72, noise(p * 1.2 + vec2f(6.4, 2.2))) * high * smoothstep(0.4, 0.0, autumn() + winter());
  if (patches > 0.0) {
    let q = p / FLOWERS + 2.6 * spring() * vec2f(noise(p * 23.0), noise(p * 23.0 + vec2f(4.7, 8.8)));
    let id = floor(q);
    let pick = noise(p * 0.6 + vec2f(9.1, 0.7)) + 0.25 * (ihash(id, 157u) - 0.5);
    var petals = vec3f(0.78, 0.66, 0.12); // arnica, yellow
    petals = select(petals, vec3f(0.8, 0.8, 0.74), pick > 0.42); // daisies, white
    petals = select(petals, vec3f(0.62, 0.26, 0.42), pick > 0.52); // clover, pink
    petals = select(petals, vec3f(0.22, 0.26, 0.62), pick > 0.64); // gentian, blue
    // In spring crocuses, where the snow has just gone, most of them purple.
    petals = select(petals, select(vec3f(0.52, 0.44, 0.72), vec3f(0.82, 0.81, 0.84), fract(pick * 13.7) < 0.35), spring() > 0.5);
    let spot = step(ihash(id, 163u), (0.25 + 0.15 * spring()) * patches * mix(1.0, 1.6 * smoothstep(0.3, 0.7, noise(p * 9.0)), spring())) * smoothstep(1.0, 0.7, length(q - id - 0.5 - (vec2f(ihash(id, 179u), ihash(id, 181u)) - 0.5) * 0.6) / (0.1 + 0.26 * ihash(id, 167u) * ihash(id, 167u))) * (0.45 + 0.55 * ihash(id, 173u));
    c = mix(c, petals, mix(spot, (0.13 - 0.05 * spring()) * patches, smoothstep(0.0011, 0.0035, fp)) * 0.85);
  }
  if (a <= 0.62) {
    return c;
  }
  let coarse = noise(p * 0.8 + vec2f(2.6, 8.3)) * 0.6 + fine(noise(p * 3.1), 0.32, fp) * 0.4;
  let blocks = fine(noise(p * 11.0 + vec2f(5.5, 1.2)), 0.09, fp);
  // Loose stones, and higher up the rock itself, split by its joints: how
  // each stands out, how pale it is and how it turns to the sun.
  let lies = 0.6 * rock_at(p / 0.13, STONES, fp / 0.13) + 0.75 * rock_at(vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) / 0.46, STONES, fp / 0.46);
  let grit = clamp(0.5 + lies.w, 0.0, 1.0);
  let low_sun = look.sun.xz / max(look.sun.y, 0.35);
  let scree = smoothstep(0.52, 0.62, coarse + 1.1 * (a - 0.78)) * smoothstep(0.62, 0.76, a) * high;
  c = mix(c, vec3f(0.42, 0.395, 0.35) * (0.66 + 1.1 * lies.w + 0.3 * blocks) * clamp(1.0 + 2.2 * lies.z - 0.75 * dot(lies.xy, low_sun), 0.2, 1.8), smoothstep(0.15, 0.55, (scree + 0.35 * lies.z + 1.3 * lies.w) * smoothstep(0.0, 0.2, scree)) * 0.92);
  let rock = smoothstep(0.84, 0.92, a + 0.3 * (coarse - 0.5)) * high;
  if (rock > 0.0) {
    let lichen = smoothstep(0.55, 0.75, fine(noise(p * 19.0 + vec2f(0.8, 4.6)), 0.05, fp)) * 0.5;
    let slab = rock_at(vec2f(p.x + 0.2 * blocks, p.y) / 1.3, CLIFF, fp / 1.3);
    let shape = max(1.0 + 1.4 * slab.w + 2.2 * slab.z - 1.1 * dot(slab.xy, low_sun), 0.3);
    c = mix(c, mix(ROCK * 0.75, vec3f(0.4, 0.41, 0.2), lichen) * (0.75 + 0.35 * blocks) * shape, rock);
  }
  // Snow, left in the hollows of the highest ground; in autumn the first new snow, further down, and in spring much of the winter's.
  let snow = smoothstep(0.0, 0.03, 0.9 * (a - 1.0 + 0.08 * autumn() + 0.2 * spring()) + 0.5 * (0.44 - coarse) + 0.04 * (blocks - 0.5));
  return mix(c, SNOW * (0.56 + 0.1 * coarse + 0.05 * grit), snow * smoothstep(0.82, 0.9, a + 0.05 * autumn() + 0.14 * spring()) * high);
}

// A lone tree on the mountain meadows at `p` from above: its cover, where on it (-1 to 1), and its kind.
fn lone_fir_dot(p: vec2f) -> vec4f {
  let plot = floor(p * 2.5);
  let away = p - lone_fir_place(plot);
  if (dot(away, away) >= LONE_FIR_WIDEST * LONE_FIR_WIDEST) {
    return vec4f(0.0);
  }
  let f = lone_fir(plot);
  if (f.rad <= 0.0) {
    return vec4f(0.0);
  }
  let spot = (p - f.at) / f.rad;
  return vec4f(smoothstep(1.0, 0.75, length(spot)), spot, f32(f.kind));
}

// The grain of a wood in winter, dark crowns and the snow between them, 0 to 1
// and 0.5 on average. Its lumps are groups of trees, the larger the further
// off, always a few pixels deep, so a far wood is never one flat grey. Each
// size stays fixed to the land, and one gives way to the next by degrees.
fn wood_grain(p: vec2f, fp: f32) -> f32 {
  let level = log2(clamp(fp * 2.2, 0.12, 6.0));
  let i = floor(level);
  let f = smoothstep(0.0, 1.0, level - i);
  let size = exp2(i);
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  let n = mix(noise(q / size + i * vec2f(17.3, 9.7)), noise(q / (2.0 * size) + (i + 1.0) * vec2f(17.3, 9.7)), f) - 0.5;
  // (and finer bits, or the lumps come out as round blots)
  let bits = mix(noise(p / (0.37 * size) + i * vec2f(5.1, 13.9)), noise(p / (0.74 * size) + (i + 1.0) * vec2f(5.1, 13.9)), f) - 0.5;
  return clamp(0.5 + (0.8 * n + 0.6 * bits) / sqrt(f * f + (1.0 - f) * (1.0 - f)), 0.0, 1.0);
}

// A stand of trees from above at height `a`, the same ones as in ground_at:
// their colour, for the painting, blurring to the average far off.
fn stands_from_above(p: vec2f, fp: f32, a: f32, grain: f32) -> vec3f {
  let broad = broadleaved(p, a);
  let gold = larches(p, a); // of the conifers
  // (The spruces dark and bluish, as they are close by; the crowns all shade one another.)
  let needles = mix(FOREST * mix(vec3f(1.2, 1.1, 1.15), vec3f(0.45, 0.36, 0.62), winter()), LYING_SNOW, (0.16 + 0.35 * laden() + 0.2 * hoarfrost()) * winter());
  let larch = turned_leaves(TREES * 1.35 * TREE_LEAVES[TREE_LARCH], TREE_LARCH, 0.5) * 0.66 + LYING_SNOW * (0.1 + 0.4 * laden()) * winter();
  let leaves = mix(mix(needles, larch, gold), turned_leaves(TREES * 1.35 * TREE_LEAVES[TREE_BEECH], TREE_BEECH, 0.5) * 0.34 + turned_leaves(TREES * 1.35 * TREE_LEAVES[TREE_BIRCH], TREE_BIRCH, 0.5) * 0.29 + LYING_SNOW * (0.1 + 0.4 * laden()) * winter(), broad);
  var mean = leaves * (0.7 + 0.35 * fine(noise(p * 1.2 + vec2f(2.0, 9.0)), 0.8, fp) + 0.5 * fine(noise(p * 5.0 + vec2f(6.0, 1.0)), 0.2, fp));
  if (winter() > 0.0) {
    // The white ground shows between the dark trees, the more where they stand apart.
    let gaps = 0.6 * fine(noise(p * 6.5 + vec2f(1.3, 4.1)), 0.15, fp) + 0.4 * fine(noise(p * 1.9 + vec2f(8.2, 0.4)), 0.5, fp);
    mean = mix(mean, LYING_SNOW * 0.8, smoothstep(0.35, 0.75, gaps + 0.12 - 0.15 * stand_density(a)) * 0.6 * winter());
    // Further off the crowns hide most of it: dark, cold green, with white in the grain.
    let dark = mix(mix(FAR_NEEDLES, FOREST_BARE * 0.8, 0.7 * (broad + (1.0 - broad) * gold)), LYING_SNOW, 0.05 + 0.4 * laden() + 0.2 * hoarfrost());
    let grown = mix(dark * (0.75 + 0.5 * grain), LYING_SNOW * 0.8, mix(0.7, 0.2, smoothstep(0.15, 0.8, fp)) * smoothstep(0.55, 0.85, grain + 0.15 * (0.9 - stand_density(a))));
    mean = mix(mean, grown, smoothstep(0.01, 0.04, fp) * winter()); // (at a slant they hide it all)
  }
  // Far off, lit treetops and dark gaps in lumps as large as can be made out.
  mean *= mix(1.0, 0.4 + 1.2 * grain, smoothstep(0.012, 0.04, fp) * (1.0 - winter()));
  let far = smoothstep(0.02, 0.065, fp);
  if (far >= 1.0) {
    return mean;
  }
  let q = p / STAND_GRID;
  let c0 = floor(q - 0.5);
  var top = 0.0;
  var shade = mix(leaves * 0.6, LYING_SNOW * 0.72, winter()); // (the ground between them)
  for (var j = 0; j <= 1; j++) {
    for (var i = 0; i <= 1; i++) {
      let c = c0 + vec2f(f32(i), f32(j));
      if (ihash(c, 71u) >= 0.9) {
        continue;
      }
      let size = ihash(c, 29u);
      let off = (q - stand_place(c)) / (0.36 + 0.22 * size);
      let up = 1.0 - length(off);
      let h = (0.1 + 0.09 * size) * up;
      if (h > top) {
        top = h;
        let side = 1.0 + 0.45 * dot(normalize(off + vec2f(1e-4, 0.0)), toward_sun());
        let kind = alpine_kind(c, a);
        shade = mix(alpine_leaves(c, kind), LYING_SNOW, snow_on_crown(kind) * mix(0.3, 0.85, laden())) * (0.75 + 0.8 * up) * side;
      }
    }
  }
  return mix(mix(shade, mean, 0.45), mean, far);
}

// How brightly leaves are lit, turned every way as they are, beside level
// ground (see ground_facing): so painted trees match those in relief.
fn leaves_lit() -> f32 {
  let y = max(look.sun.y, 0.0);
  return (y + 0.2 * sqrt(max(1.0 - y * y, 0.0))) / ((y + 0.5) / 1.5);
}

// How squarely the sun meets the ground whose normal is `n`. A slope turned
// from it still catches it at a slant, and the light off the slopes round
// it: it darkens by degrees, not into shade.
fn ground_facing(n: vec3f) -> f32 {
  return max((dot(n, look.sun.xyz) + 0.5) / 1.5, 0.0);
}

// The lie of the land at `p` as a normal, for ground that is painted: its
// hills show in light and shade as far as the eye can make them out. A little
// stronger further off, where nothing else gives them away.
fn lie_normal(p: vec2f, fp: f32, farm: bool) -> vec3f {
  let e = max(0.08, fp * 0.5);
  let h = land_height(p, farm);
  let slope = vec2f(land_height(p + vec2f(e, 0.0), farm) - h, land_height(p + vec2f(0.0, e), farm) - h) / e;
  let k = mix(1.0, 1.3, smoothstep(2.0, 9.0, length(p - look.eye_sea.xy))) * (1.0 - smoothstep(0.8, 4.0, fp));
  return normalize(vec3f(-slope.x * k, 1.0, -slope.y * k));
}

// Where `at`, on a surface facing `n`, lies on a pattern that stands upright: x
// along the surface, y up it. It is fixed to the land, not to the eye, so that
// it does not swim as the camera moves.
fn upright_at(at: vec3f, n: vec3f) -> vec2f {
  let turned = abs(n.x) > abs(n.z);
  return vec2f(select(at.x, at.z, turned), at.y + 0.5 * select(at.z, at.x, turned));
}

// How light the bare twigs of a wood, a hedge or a bush are at `at`, whose
// surface faces `n`: thin and upright, light ones before the dark between
// them, about 1 on average.
fn upright_twigs(at: vec3f, n: vec3f, fp: f32) -> f32 {
  let near = smoothstep(0.012, 0.004, fp);
  if (near <= 0.0) {
    return 1.0;
  }
  let q = upright_at(at, n);
  let coarse = noise(q * vec2f(110.0, 24.0));
  let thin = noise(q * vec2f(290.0, 66.0) + vec2f(4.0 * coarse, 0.0));
  return mix(1.0, 0.45 + 1.1 * smoothstep(0.2, 0.8, 0.5 * coarse + 0.5 * thin), near);
}

// The bare crowns in the mountains' woods: grey-brown `twigs`, and further off,
// where they run together in a pixel, the snow behind showing through them.
fn far_twigs(twigs: vec3f, fp: f32) -> vec3f {
  let grey = dot(twigs, vec3f(0.3, 0.5, 0.2));
  let muted = mix(twigs, grey * mix(vec3f(0.98, 1.0, 0.93), vec3f(0.97, 1.0, 1.07), hoarfrost()), 0.88);
  return mix(muted, LYING_SNOW * 0.75, 0.34 * smoothstep(0.001, 0.006, fp));
}

// The colour of what a ray met in relief at `at`, lit (by day). `flat`,
// the painting there, which it fades into with distance.
fn relief_colour(h: ReliefHit, at: vec3f, d: vec3f, farm: bool, flat_col: vec4f, fp: f32, lie: vec3f) -> vec3f {
  let g = h.g;
  let p = at.xz;
  let swells_at = swells_here; // (the rays toward the sun and the sky leave those of other places)
  var fade = select(relief_fade(p), farm_fade(p), farm && from_pictures(g));
  // How much a tree is shaded as those far off are: from its height alone.
  var by_height = 0.0;
  if (stands_on(g, farm)) {
    by_height = 1.0 - fade;
    fade = 1.0; // (see tree_stands)
  } else if (farm && (g.mat == M_CROWN || g.mat == M_TRUNK)) {
    fade = smoothstep(0.0, 0.3, fade); // (it keeps its colour as long as its height: see lone_tree_hit)
  }
  var n = h.n;
  if (dot(n, n) == 0.0) {
    n = relief_normal(p, farm, fp, g.h);
  }
  pictured = false; // the trees cast their shadows
  shrubs_pictured = false;
  let shrub_seen = g.mat == M_BUSH && g.kind >= TREE_SHRUBS;
  orchard_pictured = false;
  // Leaves in clumps, and tufts of grass: the surface's own small bumps.
  // How much of it is an orchard's blossom: thin white petals, which pass the
  // light on to one another, so that a crown of them is hardly darker within.
  // Whether it is in the hills' woods near the eye: a tree there, or what grows under it.
  let tree_in_wood = farm && (g.mat == M_CROWN || g.mat == M_TRUNK) && g.id.x > 0.75 * IN_WOOD;
  let in_wood = tree_in_wood || (farm && g.mat == M_WOOD && wood_sunk(p) >= 1.0);
  let petals = select(0.0, 0.95 * spring(), g.mat == M_CROWN && g.kind == TREE_FRUIT);
  let leafy = g.mat == M_WOOD || g.mat == M_BUSH || g.mat == M_CROWN || g.mat == M_VINE || g.mat == M_FIR || g.mat == M_REED;
  // (Where a hedge is steep, its leaves are laid round it, or they run down it in streaks.)
  let farm_bush = farm && g.mat == M_BUSH;
  // A pixel's width there, across the view.
  let across = PIXEL_ANGLE * distance(at, look.eye_sea.xzy);
  let bump_scale = select(select(40.0, 22.0, leafy), 48.0, farm_bush);
  var round = p;
  if ((farm_bush || g.mat == M_VINE) && n.y < 0.62) {
    round = vec2f(select(at.x, at.z, abs(n.x) > abs(n.z)), at.y);
  }
  // (Turned and bent, or on open ground they show as a weave.)
  var bumps = vec2f(0.8 * round.x - 0.6 * round.y, 0.6 * round.x + 0.8 * round.y) * bump_scale;
  bumps += 0.8 * sin(bumps.yx * 0.9 + vec2f(0.4, 2.2)) + g.id * 3.7;
  let bump = vec2f(noise(bumps), noise(bumps + vec2f(5.2, 1.3))) - 0.5;
  // (The lone trees' pictures have their own.)
  var bumpy = select(select(0.35, 1.1, leafy), 0.2, g.mat == M_CROWN || g.mat == M_TRUNK || shrub_seen) * (1.0 - smoothstep(0.3, 1.0, fp * bump_scale));
  if (farm && g.mat == M_GROUND) {
    let lane = lane_at(p);
    bumpy *= 0.12 + 0.88 * smoothstep(0.0, 0.01, lane.off - lane.half); // (a road is smooth)
  }
  if (g.mat == M_GROUND) {
    bumpy *= 1.0 - 0.75 * winter(); // (and so is snow)
  }
  n = normalize(n + vec3f(bump.x, 0.0, bump.y) * bumpy);

  var albedo = flat_col.rgb;
  var ao = 1.0;
  var contact = 1.0; // how much light gets to the foot of a tree there
  switch (g.mat) {
    case M_WOOD: {
      // As the painting's woods: some crowns turning gold and rust.
      let season = smoothstep(0.55, 0.8, noise(p * 0.25 + vec2f(8.0, 1.0)));
      let turned = step(ihash(g.id, 53u), 0.025 + 0.1 * season);
      let rust = step(0.65, ihash(g.id, 67u));
      albedo = mix(TREES, vec3f(0.36, 0.33, 0.09), turned * (1.0 - rust) * 0.6);
      albedo = mix(albedo, vec3f(0.34, 0.18, 0.07), turned * rust * 0.6);
      if (autumn() + spring() + winter() > 0.0) {
        albedo = wood_leaves(ihash(g.id, 53u), ihash(g.id, 67u), p, 0.0);
      }
      // Leaves and the gaps between them.
      let leaf = noise(p * 118.0 + vec2f(at.y * 90.0, 0.0));
      albedo *= (0.72 + 0.56 * ihash(g.id, 41u)) * mix(0.5 + 1.0 * leaf, 1.0, smoothstep(0.004, 0.011, fp));
      ao = mix(mix(0.2, 0.75, winter()), 1.1, g.up); // (the light goes through bare crowns)
      if (in_wood && winter() < 1.0) {
        // The floor: last year's leaves, and in patches ivy, ferns and grass.
        let herbs = smoothstep(0.32, 0.54, 0.65 * noise(p * 8.0 + vec2f(4.1, 1.7)) + 0.35 * noise(p * 29.0));
        // (Not by the height, as the crowns' leaves: on a slope those lie in streaks.)
        let blots = 0.55 + 0.9 * fine(noise(p.yx * 118.0), 0.0085, fp);
        var blades = 1.0;
        if (fp < 0.002) {
          blades = 0.6 + 0.8 * fine(noise(p * vec2f(610.0, 380.0)), 0.002, fp);
        }
        let floor_col = mix(vec3f(0.165, 0.135, 0.08) * dead_leaves(p, fp), mix(vec3f(0.14, 0.19, 0.065), vec3f(0.24, 0.17, 0.08), 0.6 * autumn()) * blades, herbs) * blots;
        albedo = mix(floor_col, albedo, winter());
        ao = mix(0.6, ao, winter());
      }
      if (winter() > 0.0) {
        // Bare: fine boughs standing up, dark at the foot and paler at the tips, not a smooth dome.
        albedo *= mix(1.0, upright_twigs(at, n, fp) * mix(0.75, 1.25, g.up), winter());
        n = normalize(mix(n, vec3f(0.0, 1.0, 0.0), 0.75 * winter()));
      }
    }
    case M_BUSH: {
      var leaves = 1.0;
      albedo = shrub_leaves(ihash(g.id, 7u)) * select(1.2, 1.1, farm);
      if (farm) {
        // Among the hawthorn, dark blackthorn and lighter, yellower hazel.
        let kind = ihash(g.id, 11u);
        albedo = mix(albedo, mix(vec3f(0.11, 0.15, 0.07), vec3f(0.2, 0.15, 0.08), autumn()), step(0.7, kind) * 0.8);
        albedo = mix(albedo, BLOSSOM, 0.8 * spring() * step(0.7, kind) * blossom_specks(p, fp));
        albedo = mix(albedo, mix(vec3f(0.36, 0.42, 0.14), vec3f(0.47, 0.39, 0.12), autumn()), step(kind, 0.2) * 0.7);
        albedo = mix(albedo, mix(vec3f(0.135, 0.122, 0.114), vec3f(0.24, 0.205, 0.155), kind), winter());
      }
      if (!farm || g.id.x >= 2000.0) {
        // Leaves and shade between them.
        leaves = (0.8 + 0.4 * noise(p * 9.0)) * mix(0.55 + 0.9 * noise(round * 130.0), 1.0, smoothstep(0.003, 0.008, fp));
      }
      if (floor(g.id.x) == 2500.0) {
        // Hawthorn and blackthorn, and lighter, yellower hazel.
        albedo = mix(vec3f(0.14, 0.2, 0.08), vec3f(0.26, 0.33, 0.12), g.id.y);
        if (spring() > 0.0) {
          albedo = mix(albedo, mix(vec3f(0.2, 0.33, 0.09), vec3f(0.33, 0.42, 0.14), g.id.y), 0.95 * spring());
          albedo = mix(albedo, BLOSSOM, 0.85 * hedge_blossom(p) * (1.0 - 0.8 * g.id.y) * blossom_specks(p, fp));
        }
        albedo = mix(albedo, mix(vec3f(0.26, 0.17, 0.08), vec3f(0.42, 0.34, 0.11), g.id.y), 0.92 * autumn());
        albedo = mix(albedo, mix(vec3f(0.142, 0.128, 0.118), vec3f(0.215, 0.19, 0.152), g.id.y), winter());
      } else if (floor(g.id.x) == 2000.0) {
        albedo = mix(alder(), willow(), g.id.y) * select(1.0, 1.25, farm);
      } else if (!farm && floor(g.id.x) == 3000.0) {
        // Dwarf pine, dark; among it alpenrose, in flower on top.
        let rose = g.id.y;
        albedo = mix(vec3f(0.075, 0.125, 0.06), vec3f(0.1, 0.16, 0.065), rose);
        let bloom = smoothstep(0.52, 0.7, noise(p * 210.0)) * smoothstep(0.35, 0.65, noise(p * 26.0 + vec2f(4.0, 1.0))) * smoothstep(0.4, 0.8, g.up);
        let flowers = rose * mix(bloom, 0.1, smoothstep(0.002, 0.006, fp)) * 0.7 * smoothstep(0.3, 0.0, autumn() + spring() + winter());
        albedo = mix(albedo, vec3f(0.55, 0.13, 0.22), flowers);
        leaves = mix(leaves, 1.0, flowers);
      }
      let shrub_col = albedo;
      if (winter() > 0.0 && !shrub_seen && (farm || g.id.x != 3000.0)) {
        // (Among the fields finer, as the bushes are smaller; and bare twigs let
        // the light through, so that their shape shows less than leaves' does.)
        albedo = mix(albedo, mix(albedo * 1.2, RIME, 0.7 * hoarfrost()) * upright_twigs(at * select(1.0, 1.9, farm_bush), n, fp), winter());
        n = normalize(mix(n, vec3f(0.0, 1.0, 0.0), select(0.6, 0.85, farm_bush) * winter()));
        leaves = mix(leaves, 1.0, winter());
      }
      // Sprays and the dark between them, so that it is no smooth lump.
      let sprays = noise(select(p * 47.0 + vec2f(at.y * 40.0, 2.0), round * 61.0, farm_bush));
      if (farm && fp < 0.0035) {
        let leaf = 0.5 * noise(round.yx * 235.0) + 0.5 * noise(round * 410.0);
        leaves *= mix(0.45 + 1.1 * leaf, 1.0, max(smoothstep(0.0015, 0.0035, fp), winter()));
      }
      albedo *= leaves * mix(1.0, mix(0.55 + 0.9 * sprays, 1.0, smoothstep(0.012, 0.03, fp)), 1.0 - 0.8 * winter());
      ao = mix(mix(select(0.55, 0.38, farm), 0.8, winter()), select(1.0, 1.08, farm), g.up);
      if (shrub_seen) {
        // From the pictures, which have the leaves and the shade among them.
        let tint = fract(g.id.x);
        albedo = shrub_col * mix(0.8 + 0.5 * tint, 1.0, winter());
        if (tint > 0.85 && winter() < 0.5) {
          albedo = vec3f(0.15, 0.12, 0.09); // a stem
        }
        ao = mix(1.25 * pow(g.up, 1.7), 1.0, 0.5 * winter());
      }
    }
    case M_VINE: {
      albedo = mix(mix(vec3f(0.2, 0.3, 0.09), vec3f(0.3, 0.34, 0.13), spring()), vec3f(0.44, 0.33, 0.09), autumn());
      albedo = mix(albedo, vec3f(0.23, 0.17, 0.12), winter());
      // Leaves as broad as a hand, and the dark between them.
      let leaf_at = vec2f(0.8 * round.x - 0.6 * round.y, 0.6 * round.x + 0.8 * round.y);
      let clusters = smoothstep(0.25, 0.75, 0.5 * noise(leaf_at * 150.0 + vec2f(9.1, 0.6)) + 0.5 * noise(leaf_at * 340.0));
      let whole = albedo;
      let leaf = noise(leaf_at.yx * 620.0 + vec2f(2.3, 4.6));
      albedo *= mix(0.4 + 1.2 * mix(clusters, clusters * 0.45 + 0.55 * leaf, smoothstep(0.0016, 0.0005, across)), 1.0, smoothstep(0.0015, 0.006, across));
      if (across < 0.0006) {
        albedo = mix(albedo, whole * (0.12 + 1.35 * leaves_standing(at, d)), smoothstep(0.0006, 0.0003, across) * (1.0 - winter()));
      }
      ao = mix(0.5, 1.0, g.up);
    }
    case M_REED: {
      // Green stalks, brown plumes on top.
      albedo = mix(reed(), REED_PLUMES, smoothstep(0.6, 1.0, g.up) * 0.8) * (0.8 + 0.4 * noise(p * 5.0));
      ao = mix(0.5, 1.0, g.up);
      let near = smoothstep(0.0022, 0.0011, across);
      if (near > 0.0) {
        // Stalk by stalk, dark between them, the plumes at their tips.
        let stalk = blades(p, vec3f(d.x, min(d.y, -0.12), d.z), 0.02, blade_width(p, across, 0.0005), 0.004, 7, 0.0);
        let plume = stalk.w * smoothstep(0.7, 0.85, stalk.y) * step(0.35, stalk.z) * g.up;
        let col = mix(reed() * mix(vec3f(0.85, 0.95, 0.85), vec3f(1.25, 1.12, 1.0), stalk.z), REED_PLUMES, plume);
        albedo = mix(albedo, col * select(0.3, 0.55 + 0.65 * stalk.x, stalk.w > 0.0), near);
      }
    }
    case M_CROWN: {
      // Each tree its own green, its leaves a little yellower here and there;
      // `up`, how much sky reaches them (as baked).
      albedo = select(alpine_leaves(floor(g.id), g.kind % BY_LAKE), turned_leaves(TREES * 1.35 * TREE_LEAVES[g.kind % BY_LAKE], g.kind % BY_LAKE, ihash(floor(g.id), 83u)) * (0.76 + 0.48 * ihash(floor(g.id), 9u)) * own_tint(floor(g.id)) * winter_needles(g.kind % BY_LAKE), farm);
      if (g.kind >= BY_LAKE) {
        albedo = select(alder(), willow() * 1.1, g.kind == BY_LAKE + 2) * (0.9 + 0.2 * ihash(floor(g.id), 9u));
      }
      if (g.kind == TREE_FRUIT) {
        // `g.id`: the orchard's sort, and the tree's own chance. The clumps of
        // blossom are uneven, with leaves and twigs between them.
        let clumps = 0.6 * fract(g.id.y) + 0.4 * noise(p * 110.0 + vec2f(at.y * 90.0, 0.0));
        albedo = orchard_leaves(g.id.x, floor(g.id.y) / 256.0, smoothstep(0.4, 0.75, clumps)) * mix(1.0, 0.75 + 0.5 * noise(p * 260.0 + vec2f(at.y * 210.0)), smoothstep(0.0003, 0.001, fp));
      }
      albedo = mix(albedo, albedo * vec3f(1.25, 1.1, 0.75), fract(g.id.y) * 0.6 * (1.0 - winter()) * (1.0 - spring() * step(f32(TREE_FRUIT) - 0.5, f32(g.kind)) * step(f32(g.kind), f32(TREE_FRUIT) + 0.5)));
      if (!farm && winter() > 0.5 && g.kind != TREE_SPRUCE && g.kind != TREE_PINE) {
        albedo = far_twigs(albedo, fp);
      }
      ao = mix(g.up, 1.0, max(0.5 * winter(), petals));
      if (tree_in_wood || (!farm && by_height < 1.0 && stands_on(g, farm))) {
        // Down between its neighbours less light comes in from the sides.
        let height = (at.y - land_near(p, farm)) / select(0.13, 0.17, farm);
        ao *= mix(1.0, 0.4 + 0.7 * smoothstep(0.1, 0.8, height), (1.0 - by_height) * (1.0 - 0.6 * winter()));
      }
    }
    case M_TRUNK: {
      // `fract(g.id.y)`, how far up the tree.
      let kind = g.kind % BY_LAKE;
      let up = fract(g.id.y);
      albedo = vec3f(0.16, 0.12, 0.09);
      if (kind == TREE_PINE) {
        // Grey-brown below, flaking orange above; duller in winter, or it glows against the snow.
        albedo = mix(vec3f(0.2, 0.15, 0.11), mix(vec3f(0.43, 0.25, 0.14), vec3f(0.255, 0.168, 0.112), winter()), smoothstep(0.3, 0.55, up));
      } else if (kind == TREE_BIRCH) {
        // White, ringed with dark marks, dark and rough at its foot.
        let mark = step(0.72, hash2(vec2f(floor(at.y * 700.0), g.id.x)));
        albedo = mix(vec3f(0.7, 0.68, 0.62), vec3f(0.12, 0.11, 0.1), max(mark * 0.8, 1.0 - smoothstep(0.06, 0.16, up)));
      } else if (kind == TREE_BEECH) {
        albedo = vec3f(0.36, 0.36, 0.34);
      } else if (kind == TREE_OLD_OAK) {
        albedo = vec3f(0.13, 0.105, 0.08);
      } else if (kind == TREE_SPRUCE || kind == TREE_LARCH) {
        albedo = vec3f(0.2, 0.14, 0.1);
      }
      if (winter() > 0.0 && kind != TREE_PINE && kind != TREE_SPRUCE) {
        if (g.kind < BY_LAKE) {
          albedo = mix(albedo, frosted(BARE[min(kind, TREE_LARCH)] * (0.88 + 0.24 * ihash(floor(g.id), 83u))), winter() * smoothstep(0.35, 0.7, up));
        } else {
          albedo = mix(albedo, select(alder(), willow() * 1.1, g.kind == BY_LAKE + 2), winter() * smoothstep(0.35, 0.7, up));
        }
      }
      albedo *= mix(1.0, bark(at, n, fp), select(1.0, 0.3, kind == TREE_BIRCH || kind == TREE_BEECH)); // (theirs is smooth)
      albedo *= 1.0 + 0.4 * winter(); // (dry bark, dusted with snow)
      if (!farm && kind != TREE_PINE && kind != TREE_SPRUCE) {
        albedo = mix(albedo, far_twigs(albedo, fp), winter() * smoothstep(0.35, 0.7, up));
      }
      ao = mix(g.up, 1.0, 0.5 * winter());
    }
    case M_FIR: {
      albedo = alpine_leaves(g.id, g.kind) * (0.85 + 0.35 * g.up);
      ao = mix(0.45, 1.0, g.up);
    }
    case M_LITTER: {
      // Needles and moss, a fern here and there.
      let moss = noise(p * 14.0 + vec2f(3.0, 6.0));
      // (Moss and bilberry, and pale dead needles.)
      let bare = smoothstep(0.45, 0.7, noise(p * 6.1 + vec2f(1.9, 4.7)));
      var floor_col = mix(mix(FOREST_FLOOR, vec3f(0.155, 0.135, 0.08), bare), mix(vec3f(0.12, 0.17, 0.06), vec3f(0.17, 0.22, 0.08), bare), smoothstep(0.25, 0.5, moss));
      if (fp < 0.014 && winter() < 1.0) { // (all this lies under the snow)
        floor_col *= 0.7 + 0.6 * fine(noise(p * 70.0 + vec2f(5.2, 0.8)), 0.014, fp);
        // Cushions of moss, and needles and twigs lying every way.
        let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
        if (fp < 0.0038) {
          floor_col *= 0.65 + 0.7 * fine(noise(q * 260.0), 0.0038, fp);
        }
        if (fp < 0.0011) {
          floor_col *= 0.7 + 0.6 * fine(max(noise(q * vec2f(1300.0, 210.0)), noise(q.yx * vec2f(1100.0, 190.0) + 7.7)), 0.0011, fp);
        }
      }
      if (autumn() + spring() > 0.0) {
        // Under the beeches and birches, fallen leaves, which lie till after spring.
        let fallen = smoothstep(0.3, 0.6, noise(p * 9.0) + 0.3 * (moss - 0.5)) * broadleaved(p, alp(p, land_height(p, farm))) / 0.7;
        floor_col = mix(floor_col, vec3f(0.3, 0.19, 0.08) * (0.7 + 0.6 * noise(p * 120.0)) * dead_leaves(p, fp), 0.85 * fallen * max(autumn(), 0.8 * spring()));
      }
      floor_col = mix(floor_col, vec3f(0.13, 0.13, 0.145), 0.85 * winter());
      albedo = mix(albedo, floor_col, smoothstep(0.1, 0.6, g.up));
      ao = mix(1.0, mix(0.75, 0.85, winter()), g.up);
    }
    case M_ROCK: {
      let split = rock_at(vec2f(p.x - 0.6 * p.y, at.y + 0.5 * p.y) / 0.16 + g.id * 0.37, CLIFF, fp / 0.16);
      albedo = ROCK * (0.45 + 0.25 * ihash(g.id, 23u)) * max(1.0 + 1.2 * split.w + 1.8 * split.z, 0.3);
      n = normalize(n - 0.9 * vec3f(split.x, 0.0, split.x) - vec3f(0.0, 0.9 * split.y, 0.0));
    }
    default: {
      // Grass and crops: in tussocks and patches, a little darker where the ground turns from the sky.
      let tussock = fine(tufts(p * 34.0 + vec2f(2.0, 7.0)), 0.03, fp);
      let patchy = tufts(p * 7.0 + vec2f(9.0, 3.0));
      // (Not on rock, scree or snow.)
      let grass = select(smoothstep(0.05, 0.13, albedo.g - albedo.b), 1.0 - 0.75 * winter(), farm) * (1.0 - soil.x);
      let crop = farm && g.mat == M_GROUND && cropped.x + cropped.y > 0.5;
      albedo *= mix(1.0, select(0.78, 0.88, farm) + select(0.4, 0.22, farm) * tussock, grass * (1.0 - 0.7 * winter()) * select(1.0 - 0.8 * past_sward(fp), 0.3, crop)) * select(1.0, mix(0.94 + 0.12 * patchy, 1.0, 0.8 * winter()), farm);
      ao = (0.6 + 0.4 * n.y) * (0.85 + 0.15 * tussock);
      if (crop) {
        if (fp < 0.08) {
          albedo *= 1.0 + 0.2 * (gusts(p) - 0.5) * smoothstep(0.08, 0.03, fp);
        }
        albedo *= crop_tint(p, d, fp, across);
      } else if (g.mat == M_GROUND && soil.x > 0.5) {
        if (fp < 0.2) {
          albedo *= mix(vec3f(1.0), soil_tint(p, d, fp, across), soil.x);
        }
      } else if (g.mat == M_GROUND && across < TURF_SEEN && winter() < 0.95) {
        // What stands on it: not on ploughed land, rock or scree.
        let grows = grass * smoothstep(1.36, 1.2, albedo.r / max(albedo.g, 0.01)) * (1.0 - winter());
        // (Not on a road. And where there are blades, not over them.)
        let turf = past_sward(fp) * (1.0 - smoothstep(BLADES_SEEN, 0.45 * BLADES_SEEN, across)) * max(grows, stubbly) * smoothstep(0.03, 0.08, albedo.g - albedo.b);
        if (turf > 0.0) {
          albedo *= mix(vec3f(1.0), turf_tint(p, d, fp, across), turf);
        }
        if (grows > 0.05) {
          // In grass, long patches, gone to seed, and short ones, grazed or trodden.
          let green = smoothstep(1.02, 0.88, albedo.r / max(albedo.g, 0.01));
          let patches = growing.y * green;
          let left = smoothstep(0.36, 0.64, 0.65 * noise(p * 2.9 + vec2f(6.1, 2.4)) + 0.35 * patchy);
          let long = growing.x * mix(1.0, 0.45 + 0.75 * left, patches);
          // Bent over in a gust it is lighter: waves run over a meadow.
          if (long * grows > 0.2 && fp < 0.08) {
            albedo *= 1.0 + 0.32 * (gusts(p) - 0.5) * long * grows * smoothstep(0.08, 0.03, fp);
          }
          albedo *= mix(vec3f(1.0), mix(vec3f(0.9, 0.98, 0.88), vec3f(1.1, 1.03, 1.02), left), patches * grows);
          // Yarrow and daisies, hawkbit and buttercups, in drifts.
          let drift = patches * smoothstep(0.5, 0.72, noise(p * 1.7 + vec2f(1.3, 9.2))) * (1.0 - autumn()) * (1.0 - spring());
          var headed = false;
          var petal = 1.0;
          let near = smoothstep(BLADES_SEEN, 0.45 * BLADES_SEEN, across);
          if (near > 0.0) {
            // Blade by blade, darker down among them.
            let blade = blades(p, d, SWARD_TALL * (0.3 + 0.7 * long), blade_width(p, across, BLADE), blade_width(p, 0.5 * fp, 0.0009), select(5, 7, high_detail()), 0.35 * drift * smoothstep(0.0003, 0.00015, across));
            headed = blade.w > 1.0;
            petal = select(1.0, blade.y * (0.85 + 0.3 * blade.z), headed);
            let light = select(0.3 + 0.35 * blade.x, (0.5 + 0.75 * blade.x) * (0.85 + 0.3 * blade.z), blade.w > 0.0);
            albedo *= mix(vec3f(1.0), light * mix(vec3f(0.94, 1.0, 0.9), vec3f(1.1, 1.03, 1.0), blade.y), grows * near);
            // Heads of grass gone to seed, ears of corn.
            albedo = mix(albedo, vec3f(0.46, 0.44, 0.24), 0.45 * near * grows * long * patches * blade.w * step(0.6, blade.z) * smoothstep(0.75, 0.9, blade.y));
          }
          if (fp < SWARD_SEEN) {
            var stems = vec2f(1.0, 0.0);
            if (near < 1.0 && fp < SWARD_ENDS) {
              stems = sward(p, d, long, fp);
              stems = mix(stems, vec2f(1.0, 0.0), near);
            }
            albedo *= mix(1.0, stems.x, grows * (0.55 + 0.45 * long));
            // Seed heads, straw-coloured, on the long.
            albedo = mix(albedo, vec3f(0.46, 0.44, 0.24), 0.3 * stems.y * long * patches * grows);
            if (drift > 0.0) {
              // (Close by they stand among the blades: see there. Never larger than some 10 cm.)
              let spot = p * 480.0;
              let bloom = floor(spot);
              let lies = step(ihash(bloom, 199u), 0.3 * drift) * smoothstep(0.45, 0.25, length(spot - bloom - 0.5 - 0.3 * (vec2f(ihash(bloom, 211u), ihash(bloom, 223u)) - 0.5)));
              let some = select(0.85 * lies * smoothstep(SWARD_SEEN, 0.5 * SWARD_SEEN, fp) * smoothstep(0.00015, 0.0003, across), 0.95, headed);
              albedo = mix(albedo, select(vec3f(0.74, 0.74, 0.66), vec3f(0.74, 0.6, 0.08), noise(p * 0.9 + vec2f(4.4, 0.6)) > 0.5) * petal, some * grows);
            }
          }
        }
      }
    }
  }
  if (winter() > 0.0 && g.mat != M_GROUND) {
    // Snow lies on whatever turns up to the sky, the most on the conifers'
    // boughs, a little along bare ones.
    let kind = g.kind % BY_LAKE;
    var holds = snow_on_crown(kind) * 1.7;
    switch (g.mat) {
      case M_WOOD: { holds = select(0.08, 0.3 + 0.35 * noise(p * vec2f(31.0, 27.0)), in_wood); }
      case M_BUSH: {
        holds = select(0.6, 0.93, floor(g.id.x) == 3000.0);
        if (farm) {
          // (Snow behind and among the twigs, seen through them in specks.)
          holds = 0.08 + 0.3 * mix(smoothstep(0.35, 0.95, noise(round * vec2f(330.0, 260.0) + vec2f(2.7, 6.1))), 0.35, smoothstep(0.0015, 0.004, fp));
        }
      }
      case M_VINE, M_REED: { holds = 0.25; }
      case M_TRUNK: { holds = select(0.2, 0.45, kind == TREE_SPRUCE || kind == TREE_PINE); } // (sun and wind clear bare twigs)
      case M_LITTER: { holds = 0.7; }
      case M_ROCK: { holds = 0.9; }
      default: {}
    }
    holds = mix(holds, max(holds, 0.88), laden());
    var faces = smoothstep(mix(0.35, -0.35, laden()), mix(0.8, 0.35, laden()), n.y + 0.5 * (mix(noise(p * 83.0 + vec2f(at.y * 61.0, 0.0)), 0.5, smoothstep(0.005, 0.014, fp)) - 0.5));
    if ((g.mat == M_FIR || g.mat == M_CROWN) && (kind == TREE_SPRUCE || kind == TREE_PINE)) {
      // On conifers it lies in clumps on the boughs, from the top to the
      // ground, with dark needles under each.
      let q = upright_at(at, n);
      let clumps = 0.6 * noise(q * vec2f(75.0, 150.0) + g.id * 3.1) + 0.4 * noise(q * vec2f(190.0, 330.0));
      // (Further off in larger clumps, or the trees turn to smooth cones.)
      let large = 0.6 * noise(q * vec2f(38.0, 75.0) + g.id * 2.3) + 0.4 * noise(q * vec2f(75.0, 150.0) + g.id * 3.1);
      let far_top = mix(smoothstep(0.42, 0.62, large + 0.1 * laden()), mix(0.36, 0.55, laden()), smoothstep(0.014, 0.035, fp));
      let on_top = mix(smoothstep(0.4, 0.62, clumps + 0.12 * n.y), select(mix(0.36, 0.55, laden()), far_top, !farm), smoothstep(0.004, 0.012, fp)) * select(1.0, 0.75, kind == TREE_PINE);
      faces = min(faces * mix(0.4, select(0.15, 0.4, farm), smoothstep(0.003, 0.01, fp)) + faces * 0.5 * on_top + 0.7 * on_top, 1.0);
    }
    if (g.mat == M_LITTER) {
      faces = 1.0; // (however steep the slope)
    }
    albedo = mix(albedo, LYING_SNOW, min(holds, 0.95) * faces * winter());
  }
  // (Not in the mountains' stands: there the height of a crown and the way to the nearest foot tell it.)
  let in_stand = g.mat == M_LITTER || (!farm && stands_on(g, farm));
  // (What the shrubs keep off is asked of those drawn, not of the domes that stand for them in the ground.)
  var under_shrubs = vec2f(1.0);
  if (fade > 0.0 && (g.mat == M_GROUND || g.mat == M_LITTER)) {
    under_shrubs = shrubs_shade(at);
    ao *= under_shrubs.y;
  }
  shrubs_pictured = g.mat == M_GROUND;
  if (high_detail() && fade > 0.0 && !in_wood && !in_stand) {
    // The sky hidden by what stands round about: dark at the foot of a wood,
    // under a hedge, between crowns.
    var hidden = 0.0;
    ray_height = g.h; // (what is lower hides nothing)
    for (var k = 0; k < 3; k++) {
      let a = f32(k) * 2.0943951 + ihash(floor(p * 40.0), 151u) * 1.0471976;
      let r = 0.05 + 0.03 * f32(k);
      let rise = ground_at(p + vec2f(cos(a), sin(a)) * r, farm, fp, false).h - g.h;
      hidden += clamp(rise / r, 0.0, 1.0);
    }
    ray_height = -1.0;
    ao *= 1.0 - mix(0.6, 0.35, winter()) * (1.0 - by_height) * hidden / 3.0; // (less so over snow)
    // Blades of grass, and the light caught between them.
    if (g.mat == M_GROUND && winter() > 0.0) {
      let blades = fine(noise(p * vec2f(150.0, 140.0) + vec2f(1.3, 8.1)), 0.007, fp);
      albedo *= mix(1.0, 0.955 + 0.09 * blades, winter());
    }
  }
  shrubs_pictured = false;
  if ((g.mat == M_GROUND || g.mat == M_LITTER || (in_wood && !tree_in_wood)) && fade > 0.0) {
    // (High has looked above for all that hides the sky.)
    contact = 1.0 - mix(select(0.7, 0.6, high_detail() && !in_stand), 0.3, winter()) * at_foot(p, farm, in_wood);
    ao *= contact;
  }
  albedo = mix(flat_col.rgb, albedo, fade);
  let day = full_day();
  let ambient = ground_ambient() * (0.6 + 0.4 * n.y) * sky_side(normalize(mix(lie, n, fade)), day);
  var sun_in = flat_col.a;
  if (in_wood) {
    ao = mix(ao, 1.0, 0.3); // (light comes in from the sides, and down through the leaves)
    // The trees shade one another: their tops stand in the sun, little reaches the ground.
    let flecks = mix(0.6, 0.6, winter()) * smoothstep(0.45, 0.7, 0.6 * noise(p * 13.0 + vec2f(2.8, 6.3)) + 0.4 * noise(p * 41.0)) * contact;
    sun_in = mix(sun_in, min(sun_in, select(mix(0.3 + flecks, 1.0, g.up), mix(0.42, 1.0, smoothstep(0.15, 0.55, g.up)), tree_in_wood)), fade);
  } else if (fade > 0.0 && look.sun.y > 0.0) {
    // A tree from the pictures doesn't fill the cone that casts its shadow:
    // the ray starts outside that.
    let clear_of = look.sun.xyz * select(select(0.0, 0.05, !farm && (g.mat == M_CROWN || g.mat == M_TRUNK)), 0.03, shrub_seen);
    // Some sun gets round and through what casts the shadow.
    var lets = 1.0;
    if (by_height < 1.0 && !(farm && relief_reach() < 0.05)) { // (at Low there is no relief to shade it)
      let on_floor = g.mat == M_GROUND || g.mat == M_LITTER;
      let fruit = !on_floor && farm && g.kind == TREE_FRUIT;
      if (!fruit) {
        // (Called once for all: see countryside.)
        shrubs_pictured = on_floor;
        lets = relief_sun(at + n * 0.003 + select(clear_of, vec3f(0.0), on_floor), farm);
        shrubs_pictured = false;
      }
      if (on_floor) {
        lets = min(lets, under_shrubs.x);
        if (lets < 1.0) {
          // Under leaves the shade is dappled; too finely to see further off,
          // where it is only soft. Bare hedges and thickets let more through.
          let near = smoothstep(0.012, 0.003, fp);
          let bare = select(0.0, winter(), farm);
          var flecks = 0.0;
          if (near > 0.0) {
            let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
            flecks = (0.5 * noise(q * 38.0) + 0.5 * noise(q * 97.0) - 0.5) * near;
          }
          lets = smoothstep(0.05, 0.95, lets + min(2.0 - 2.0 * lets, 1.0) * ((1.4 + 2.2 * bare) * flecks + 0.3 * bare));
        }
      }
      if (fruit || (on_floor && farm && lets > 0.0)) {
        swells_here = swells_at;
        let through = orchard_sun(select(vec3f(p.x, g.h, p.y), at, fruit), fp, fruit);
        // (The trees have the shade of their own crowns in their pictures.)
        lets = select(min(lets, through), mix(1.0, through, 0.8), fruit);
      }
    }
    if (by_height > 0.0) {
      // The tops of a wood stand in the sun, and shade one another further down.
      let height = (at.y - land_near(p, farm)) / 0.15;
      lets = mix(lets, smoothstep(0.1, 0.75, height), by_height);
      ao *= mix(1.0, 0.45 + 0.65 * smoothstep(0.0, 0.8, height), by_height * (1.0 - 0.6 * winter()));
    }
    sun_in = mix(sun_in, min(sun_in, mix(select(mix(0.36, select(0.5, 0.72, farm), winter()), 0.72, g.mat == M_LITTER), 1.0, lets) * mix(1.0, contact, 0.5)), fade);
  }
  let slant = select(ground_facing(n), max(dot(n, look.sun.xyz), 0.0), leafy);
  let facing = mix(ground_facing(lie), slant, fade);
  // Leaves let some light through, so a crown's shaded side is not black.
  // (More through bare twigs.) Looking toward the sun, those out at the crown's
  // edge glow, and most where it is behind them.
  let toward = max(dot(d, look.sun.xyz), 0.0);
  let glow = (0.5 * toward * toward + 0.35 * max(-dot(n, look.sun.xyz), 0.0)) * smoothstep(0.2, 0.9, g.up) * (1.0 - winter());
  var used = 0.0; // how far the eye is used to a wood's shade
  if (in_wood || in_stand || g.mat == M_BUSH) {
    used = fade * used_to_wood;
  }
  // (From within a wood its leaves are seen against the light.)
  let through = select(0.0, (mix(0.25, 0.5, max(winter(), petals)) + 0.12 * used) * max(look.sun.y, 0.0) + glow, leafy);
  let sun_here = sun_through(p, fp) * hill_sun(p, at.y);
  var lit = land_light(day) * 1.1 * (facing + through * fade) * sun_in * sun_here + ambient * mix(1.0, ao, fade);
  if (g.mat != M_GROUND && g.mat != M_LITTER) {
    lit += snow_light(n, day, sun_here) * mix(0.6, 1.0, ao) * fade;
    let kind = g.kind % BY_LAKE;
    if (farm && (g.mat == M_CROWN || g.mat == M_TRUNK) && kind != TREE_SPRUCE && kind != TREE_PINE) {
      // In photographs of sunlit snow bare crowns are a dark grey-brown, about
      // an eighth as bright as it. Not quite so dark here, as the pictures'
      // twigs are thicker than real ones, with less snow showing between them.
      albedo = mix(albedo, albedo * 0.95, winter() * fade);
    }
  }
  lit *= 1.0 + 0.45 * used;
  // (Nor blue in their own shade.)
  lit *= mix(vec3f(1.0), vec3f(1.2, 1.1, 0.98), petals);
  return albedo * lit + snow_glare(albedo, normalize(mix(lie, n, 0.5 * fade)), d, p, fp, sun_in, sun_here);
}

//<painted>
// The colour of a tree of the winter mountains, or a lone one of the hills, where a line of sight along `d`
// meets it at `at`, for a shader made without the relief: what relief_colour
// gives, but for the shadows the trees cast on one another.
fn plain_tree(h: ReliefHit, at: vec3f, d: vec3f, fp: f32, farm: bool) -> vec3f {
  let kind = h.g.kind % BY_LAKE;
  let conifer = kind == TREE_SPRUCE || kind == TREE_PINE;
  let up = fract(h.g.id.y);
  var albedo = alpine_leaves(floor(h.g.id), kind);
  if (farm) {
    albedo = turned_leaves(TREES * 1.35 * TREE_LEAVES[kind], kind, ihash(floor(h.g.id), 83u)) * winter_needles(kind);
    if (h.g.kind >= BY_LAKE) {
      albedo = select(alder(), willow() * 1.1, h.g.kind == BY_LAKE + 2);
    }
  }
  let faces = smoothstep(mix(0.35, -0.35, laden()), mix(0.8, 0.35, laden()), h.n.y);
  var snow = select(1.7 * snow_on_crown(kind), 0.45, h.g.mat == M_TRUNK) * faces;
  if (h.g.mat == M_TRUNK) {
    let bark = select(vec3f(0.22, 0.16, 0.12), select(vec3f(0.42, 0.42, 0.4), vec3f(0.7, 0.68, 0.62), kind == TREE_BIRCH), !conifer && kind != TREE_LARCH);
    // (As light with hoarfrost as in relief_colour.)
    albedo = select(mix(bark, select(far_twigs(albedo, fp), albedo, farm) * (1.0 + 0.4 * hoarfrost()), smoothstep(0.35, 0.7, up)), bark, conifer);
  } else if (conifer) {
    // In clumps on the boughs, with dark needles between.
    let q = upright_at(at, h.n);
    let coarse = mix(2.0, 1.0, smoothstep(0.004, 0.012, fp)); // (finer close by)
    let clumps = 0.6 * noise(q * vec2f(38.0, 75.0) * coarse + h.g.id * 2.3) + 0.4 * noise(q * vec2f(75.0, 150.0) * coarse + h.g.id * 3.1);
    let on_top = mix(smoothstep(0.42, 0.62, clumps + 0.1 * laden()), mix(0.36, 0.55, laden()), smoothstep(0.014, 0.035, fp));
    snow = min(0.25 * faces + (0.5 * faces + 0.7) * on_top, 0.95);
  } else if (!farm) {
    albedo = far_twigs(albedo, fp);
  }
  albedo = mix(albedo, LYING_SNOW, min(snow, 0.95));
  let day = full_day();
  let sun_here = sun_through(at.xz, fp);
  let ao = mix(h.g.up, 1.0, 0.5);
  let slant = max(dot(h.n, look.sun.xyz), 0.0) + 0.5 * max(look.sun.y, 0.0); // (some light comes through)
  let lit = land_light(day) * 1.1 * slant * 0.85 * sun_here + ground_ambient() * (0.6 + 0.4 * h.n.y) * sky_side(h.n, day) * ao
    + snow_light(h.n, day, sun_here) * mix(0.6, 1.0, ao);
  return albedo * lit + snow_glare(albedo, h.n, d, at.xz, fp, 1.0, sun_here);
}
//</painted>

const LAKE_BED = vec3f(0.26, 0.25, 0.18); // a lake's bottom where it shallows: mud and silt

// Where winter leaves a mountain lake's water open, at `p`, `deep_in` its shore:
// above 0 it is open, and the ice's edge runs along 0.
fn ice_open(p: vec2f, deep_in: f32) -> f32 {
  let winding = 0.7 * noise(p * 0.55 + vec2f(3.3, 7.9)) + 0.3 * noise(p * 1.9 + vec2f(6.1, 0.8));
  return min(winding - 0.56, 1.5 * (deep_in - 0.1)) - 0.6 * laden();
}

// The land and the water by day as a camera takes them: a little lighter than
// they are lit (hardly so in winter, the snow being bright enough), their colours
// a little calmer, and the brightest eased toward white, as film does, not cut off
// at it: a field of rape or a slope of snow keeps its colour and its shapes.
fn as_filmed(c: vec3f, day: f32) -> vec3f {
  return on_film(mix(vec3f(dot(c, vec3f(0.3, 0.59, 0.11))), c, 1.0 - 0.14 * day) * exposure(day), 0.0);
}

// How much lighter it takes the land and the water than they are lit.
fn exposure(day: f32) -> f32 {
  return 1.0 + mix(0.28, 0.04, winter()) * day;
}

// The land `c` through the air along `d`, `thick` of it lost in the haze
// `mist`: colour goes before light and dark do. Toward the sun the haze is lit
// through, brighter, thicker and of the sunlight's colour.
fn through_air(c: vec3f, mist: vec3f, thick: f32, d: vec3f) -> vec3f {
  let toward = max(dot(d, look.sun.xyz), 0.0);
  let glow = toward * toward * toward * look.light.w * smoothstep(-0.05, 0.12, look.sun.y) * (1.0 - 0.8 * sky_cover()) * select(1.0, 0.0, look.ray_x.w > 0.5);
  let lost = min(thick * (1.0 + 0.5 * glow), 0.92);
  let paled = mix(c, vec3f(dot(c, vec3f(0.3, 0.59, 0.11))), 0.6 * lost);
  return mix(paled, mist * (1.0 + 0.3 * glow * look.light.rgb), lost);
}

// Whether the ground `ray` meets lies this side of where, seen from the
// landing page's viewpoint, the nearest ridge begins.
fn home_land(ray: LandRay, d: vec3f, az: f32) -> bool {
  return ray.found && length(d.xz) * ray.t < -1.0 / valley_edge(-0.06, az);
}

// How light the ground of colour `c` is at `p` where it is only painted, close to the
// eye: tussocks, clumps and stems, or crumbs where it is not green; 1 on snow.
fn close_ground(c: vec3f, p: vec2f, d: vec3f, fp: f32, across: f32) -> vec3f {
  let bare = 1.0 - winter();
  if (bare <= 0.0) {
    return vec3f(1.0);
  }
  if (cropped.x + cropped.y > 0.5) {
    return crop_tint(p, d, fp, across);
  }
  if (soil.x > 0.5) {
    return mix(vec3f(1.0), soil_tint(p, d, fp, across), soil.x);
  }
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
  let wide = fine(noise(q * 38.0 + 0.8 * noise(p * 21.0)), 0.026, fp) - 0.5;
  let small = fine(noise(p * 118.0 + vec2f(4.3, 9.1)), 0.0085, fp) - 0.5;
  let green = max(smoothstep(1.15, 1.04, c.r / max(c.g, 0.01)) * smoothstep(0.03, 0.09, c.g - c.b), grassy); // (not corn, soil or rock)
  let turf = past_sward(fp) * max(green, stubbly * smoothstep(0.03, 0.08, c.g - c.b));
  var light = 1.0 + (0.3 * wide + 0.42 * small) * mix(0.6, 1.0, green) * (1.0 - turf);
  // (Blade by blade right before the eye: `across`, a pixel's width there.)
  let near = smoothstep(BLADES_SEEN, 0.45 * BLADES_SEEN, across) * green;
  if (near > 0.0) {
    let blade = blades(p, d, SWARD_TALL * (0.3 + 0.7 * growing.x), blade_width(p, across, BLADE), blade_width(p, 0.5 * fp, 0.0009), 5, 0.0);
    light *= mix(1.0, select(0.35 + 0.35 * blade.x, (0.5 + 0.75 * blade.x) * (0.85 + 0.3 * blade.z), blade.w > 0.0), near);
  }
  if (fp < SWARD_ENDS && near < 1.0) {
    light *= mix(1.0, sward(p, d, growing.x, fp).x, mix(0.35, 0.85, green) * (1.0 - near));
  }
  var tint = vec3f(light);
  if (turf * (1.0 - near) > 0.0) {
    tint *= mix(vec3f(1.0), turf_tint(p, d, fp, across), turf * (1.0 - near));
  }
  return mix(vec3f(1.0), tint, bare);
}

// The ground in front of the nearest ridge, seen from above: with `farm`,
// fields, hedges and woods and the odd pond; else alpine meadows, stands of
// conifers and lakes. `edge`, the elevation it starts below. `ray`, where the
// line of sight meets its hills; near the eye what grows there stands in
// relief (see ground_at). `open`, it runs on to the
// horizon (see open_country), and its woods and lakes stay as they are
// wherever the eye is.
//
// First where it is met, and what is to be painted there; then, its fields
// painted (see countryside), valley_floor draws it.
struct FloorSpot {
  cover: f32, // how far it hides what is behind
  p: vec2f, // where on the ground, in eye heights
  dist: f32,
  fp: f32, // a pixel's footprint there
  lie: vec3f,
  on_hills: bool,
  foot: f32,
  level: f32, // the lakes'
  lake_n: f32,
  lake: f32,
  fade: f32, // how far what stands there is in relief
  stands_up: bool,
  hidden: bool, // under open water
  fields: FieldSpot,
}

fn floor_spot(d: vec3f, elevation: f32, az: f32, edge_at: f32, farm: bool, ray: LandRay, open: bool) -> FloorSpot {
  var out: FloorSpot;
  if (!RELIEF) {
    out.cover = smoothstep(PIXEL_ANGLE, -PIXEL_ANGLE, elevation); // (see over_range)
    return out;
  }
  let painted_edge = valley_edge(edge_at, az);
  let edge = painted_edge + lift(VALLEY_DIST);
  let on_hills = ray.found && (open || home_land(ray, d, az));
  out.cover = select(smoothstep(edge + VALLEY_EDGE, edge - VALLEY_EDGE, elevation), 1.0, open || on_hills);
  if (out.cover <= 0.0) {
    return out;
  }
  let h = eye_height();
  let below = max(-d.y, 0.001);
  let rel = d.xz / below;
  let o = land_eye();
  var p = o.xz + rel * h; // where on the ground, in eye heights
  var dist = length(rel) * h;
  var fp = PIXEL_ANGLE * h * (1.0 + dot(rel, rel)); // a pixel's footprint there
  var hit = ray.hit;
  hit.found = hit.found && on_hills;
  var lie = vec3f(0.0, 1.0, 0.0);
  if (on_hills) {
    p = o.xz + d.xz * ray.t;
    dist = length(d.xz) * ray.t;
    // A slope that faces the eye is seen sharper than level ground.
    let near = PIXEL_ANGLE * ray.t;
    lie = lie_normal(p, near, farm);
    fp = near / clamp(-dot(d, lie), 0.03, 1.0);
  }

  // Toward the hills the trees close in; water lies out in the open.
  let foot = select(smoothstep(painted_edge - 0.035, painted_edge, -atan(1.0 / max(dist, 1e-3))), 0.0, open);
  let lake_n = basin(p);
  let level = lake_level(farm) - 0.4 * foot;
  // Its edge as sharp as a pixel (a basin's side climbs by 0.1 to 0.4 an eye height).
  let soft = clamp(fp * 0.2, 0.002, 0.1);
  var lake = smoothstep(level + soft, level - soft, lake_n);

  let grown = select(relief_fade(p), farm_fade(p), farm);
  var fade = select(0.0, select(relief_fade(p), grown, from_pictures(hit.g)), hit.found);
  if (hit.found && stands_on(hit.g, farm)) {
    fade = 1.0;
    fp = PIXEL_ANGLE * hit.t; // (it stands up: no slant spreads the pixel over it)
  }
  lake *= 1.0 - lake_bank(p, lake_n - level, farm).z * (1.0 - fade); // reeds, painted
  // (Under open water nothing of the land shows, and behind a tree or a bush
  // close by nothing of the painting: neither is worked out there.)
  let stands_up = hit.found && hit.g.mat != M_WATER && hit.g.mat != M_GROUND;
  let hidden = lake >= 1.0 && !(stands_up && fade > 0.0);
  let behind_it = stands_up && fade >= 1.0 && hit.g.mat != M_LITTER;
  out.p = p;
  out.dist = dist;
  out.fp = fp;
  out.lie = lie;
  out.on_hills = on_hills;
  out.foot = foot;
  out.level = level;
  out.lake_n = lake_n;
  out.lake = lake;
  out.fade = fade;
  out.stands_up = stands_up;
  out.hidden = hidden;
  out.fields = FieldSpot(p, fp, 0.15 + 0.5 * foot, 1.0 - select(fade, grown, on_paint() > 0.0), lake_n - level, farm && !behind_it && !hidden);
  return out;
}

// `at`, where it is met; `painted`, its fields there.
fn valley_floor(c: vec3f, land: vec3f, mist: vec3f, d: vec3f, day: f32, farm: bool, ray: LandRay, open: bool, at: FloorSpot, painted: vec4f) -> vec3f {
  if (!RELIEF) {
    return mix(c, land, at.cover);
  }
  if (at.cover <= 0.0) {
    return c;
  }
  let o = land_eye();
  let p = at.p;
  let dist = at.dist;
  let fp = at.fp;
  let lie = at.lie;
  let on_hills = at.on_hills;
  let level = at.level;
  let lake_n = at.lake_n;
  let fade = at.fade;
  let stands_up = at.stands_up;
  let hidden = at.hidden;
  var lake = at.lake;
  var hit = ray.hit;
  hit.found = hit.found && on_hills;
  let ambient = ground_ambient();
  var flat_col = painted;
  if (stands_up && fade >= 1.0 && hit.g.mat != M_LITTER) {
    if (farm) {
      flat_col.a = lone_shade(p, fp, 0.15 + 0.5 * at.foot, lake_n - level);
    }
  } else if (!hidden && !farm) {
    flat_col = floor_colour(p, fp, at.foot, lake_n - level, 1.0 - tree_stands(length(p - o.xz)));
  }
  var daylit = vec3f(0.0);
  if (hidden) {
    // (Only the water is seen.)
  } else if (hit.found) {
    //<relief>
    if (stands_up) {
      lake *= 1.0 - fade; // a tree or a hedge, in front of the water
    }
    daylit = relief_colour(hit, o + d * hit.t, d, farm, flat_col, fp, lie);
    //</relief>
    //<painted>
    if (stands_up) {
      lake *= 1.0 - fade;
      daylit = plain_tree(hit, o + d * hit.t, d, fp, farm);
    }
    //</painted>
  } else {
    let sun_here = sun_through(p, fp) * select(1.0, hill_sun(p, o.y + d.y * ray.t), on_hills);
    if (on_hills && (fp < 0.03 || PIXEL_ANGLE * ray.t < TURF_SEEN)) {
      flat_col = vec4f(flat_col.rgb * close_ground(flat_col.rgb, p, d, fp, PIXEL_ANGLE * ray.t), flat_col.a);
    }
    daylit = flat_col.rgb * (land_light(day) * 1.1 * ground_facing(lie) * flat_col.a * sun_here + ambient * sky_side(lie, day)) + snow_glare(flat_col.rgb, lie, d, p, fp, flat_col.a, sun_here);
  }
  var here = mix(land, as_filmed(daylit, day), land_shows(day));

  // In winter the lakes are frozen: a smooth sheet of snow lies on the ice,
  // here and there blown thin, so the grey ice shows softly. Out in the middle
  // of the mountains' larger ones a stretch of water stays open, dark, its edge
  // sharp, with a rim of wet ice (see ice_open).
  var water_shows = lake;
  if (lake > 0.0 && winter() > 0.5) {
    let deep_in = level - lake_n;
    let open_here = select(ice_open(p, deep_in), -1.0, farm);
    let edge_soft = clamp(fp * 0.8, 0.004, 0.2);
    water_shows = lake * smoothstep(-edge_soft, edge_soft, open_here);
    let blown = 0.6 * noise(p * vec2f(0.4, 0.9) + vec2f(8.1, 2.4)) + 0.25 * noise(p * 2.3 + vec2f(1.7, 6.2)) + 0.15 * fine(noise(p * vec2f(5.1, 9.7)), 0.12, fp);
    let thin = smoothstep(0.55, 0.78, blown) * smoothstep(0.02, 0.12, deep_in) * (1.0 - 0.9 * laden());
    let wet = smoothstep(-0.04, 0.0, open_here);
    let ice = mix(mix(LYING_SNOW, vec3f(0.5, 0.56, 0.62), 0.6 * thin), vec3f(0.42, 0.52, 0.58), 0.55 * wet);
    let up = vec3f(0.0, 1.0, 0.0);
    let sun_here = sun_through(p, fp);
    let light = land_light(day) * 1.1 * ground_facing(up) * sun_here + ambient;
    here = mix(here, mix(land, as_filmed(ice * light + snow_glare(ice, up, d, p, fp, 1.0, sun_here), day), land_shows(day)), lake);
  }

  // The water: the sky mirrored, more so at a glancing angle, over dark water;
  // a faint ripple breaks the reflection up. (Only where there is water: the
  // mirrored clouds cost as much as the land.)
  if (water_shows > 0.0) {
    let waves = lake_ripples(p, fp, dist);
    let tilted = normalize(vec3f(-waves.x, 1.0, -waves.y));
    var mirror = reflect(d, tilted);
    mirror = normalize(vec3f(mirror.x, max(mirror.y, 0.004), mirror.z));
    // (As light as the sky itself is filmed, which gets none of the land's exposure.)
    var mirrored = with_clouds(open_sky(mirror, false), mirror) / exposure(day);
    let fresnel = 0.03 + 0.97 * pow(1.0 - clamp(-dot(d, tilted), 0.0, 1.0), 6.0);
    // Looking down into it, the light the water scatters back up, as the
    // sea's (in sea()): a deep green-blue lit by the sky and the sun, less
    // under a cloud's shadow and at night; toward the shore the bottom shows.
    let sunshine = sun_through(p, fp) * select(1.0, hill_sun(p, o.y + d.y * ray.t), on_hills);
    // (Turquoise in the mountains, where glaciers feed it, with the rock they
    // grind to flour. All the lakes there lie in one valley and share its water,
    // so they are of one colour.)
    var deep = mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.3) * select(vec3f(0.16, 0.25, 0.235), mix(vec3f(0.42, 0.79, 0.52), vec3f(0.12, 0.27, 0.25), winter()), !farm) * mix(0.7, 1.15, sunshine * look.light.w);
    // The bottom: mud and silt, lit as the land is (not the field painted
    // where the water lies, which would show through).
    let lit = look.light.rgb * 1.1 * max(look.sun.y, 0.0) * sunshine + ambient;
    // How deep it is there: over the first stones the bed shows through, then
    // the water is pale and greenish, and out in the middle dark.
    let deep_in = max(level - lake_n, 0.0);
    let bed_shows = exp(-deep_in * select(48.0, 38.0, farm));
    var bottom = land;
    if (bed_shows > 0.03) {
      bottom = mix(land, mix(LAKE_BED, shingle(p, fp, 1.0), exp(-deep_in * 90.0)) * lit * mix(vec3f(0.62, 0.95, 0.85), vec3f(1.0), bed_shows), day);
    }
    let sunk = 1.0 - exp(-deep_in * 9.0);
    let drift = 0.08 * (noise(p * 0.45 + vec2f(6.1, 3.3)) - 0.5); // (silt borne along in swathes)
    deep *= mix(select(vec3f(1.12, 1.08, 0.92), vec3f(1.25, 1.35, 1.05), farm), select(vec3f(0.5, 0.7, 0.83), vec3f(0.72, 0.78, 0.84), farm), sunk) * (1.0 + drift);
    // The far bank and its trees, upside down, dark on the water.
    if (on_hills) {
      let flat_way = length(mirror.xz);
      let bank = shore_mirrored(p + waves.xy * 0.5, mirror.xz / max(flat_way, 1e-3), mirror.y / max(flat_way, 1e-3), farm);
      let image = mix(vec3f(0.11, 0.16, 0.05), FOREST * 0.5, bank.y) * lit;
      mirrored = mix(mirrored, mix(land, image, day), bank.x);
      deep *= 1.0 - bank.x * mix(0.2, 0.6, bank.y);
    }
    var water = rained_on(mix(mix(deep, bottom, 0.85 * bed_shows), mirrored, fresnel * 0.9), p, fp);
    water += lake_glints(d, waves, sunshine);
    here = mix(here, as_filmed(water, day), water_shows);
  }

  // The air between, thicker far off.
  var thick = 0.04 * smoothstep(0.0, 20.0, dist);
  if (open) {
    // As much as over the ranges that stand as far off.
    thick = select(min(0.042 * sqrt(dist), 0.66), 0.86 * (1.0 - exp(-0.0135 * dist)), farm);
  }
  thick *= 1.0 + 0.4 * autumn();
  return mix(c, through_air(here, mist, thick, d), at.cover);
}

// The trees along the crest of hill `n`, `dist` eye heights away, over what is
// behind them, `c`: woods, their trees crowded and of every size, thinning out
// at their ends, and between them a lone tree now and then. They are the
// trees of the lone trees' pictures, seen level. `up`, how far above the crest
// (radians); `base` is what the land shows at night, `sunshine` and `ambient`
// what lights them by day.
const CREST_SPACING = 0.15; // eye heights between trees
const CREST_TREE = 0.17; // a usual tree's picture's radius, eye heights
fn crest_trees(c: vec3f, up: f32, az: f32, n: i32, dist: f32, base: vec3f, mist: vec3f, haze: f32, sunshine: vec3f, ambient: vec3f, day: f32) -> vec3f {
  let k = f32(n);
  let height = up * dist; // eye heights
  if (height > 0.6 || up < -2.0 * RIDGE_EDGE) {
    return c;
  }
  let count = round(6.2831853 * dist / CREST_SPACING); // whole, so the row closes up
  let w = 6.2831853 / count;
  let at = (az + 3.14159265) / w;
  let toward = vec3f(sin(az), 0.0, cos(az));
  let aside = vec3f(cos(az), 0.0, -sin(az));
  let texels = 0.8 * PIXEL_ANGLE * dist * tree_tile() * TREE_MARGIN / (2.0 * CREST_TREE);
  let lod = tree_blur(texels);
  let p = toward.xz * dist;
  var out = c;
  // Behind them the rest of the wood, dark between the trunks.
  let wooded = crest_wood(p, k);
  if (wooded > 0.0) {
    let deep = wooded * (0.05 + 0.13 * noise(vec2f(at * 0.7, k * 9.0)) + 0.05 * noise(vec2f(at * 2.3, k * 5.0)));
    let soft = max(0.02, 0.6 * PIXEL_ANGLE * dist);
    let inner = wood_leaves(0.5, 0.5, p, 1.0) * 0.55 * (sunshine * 0.4 + ambient * 0.7);
    out = mix(out, through_air(mix(base, as_filmed(inner, day), land_shows(day)), mist, haze, toward), smoothstep(deep + soft, deep - soft, height));
  }
  for (var o = -2; o <= 2; o++) {
    let t = floor(at) + f32(o);
    let id = vec2f(t - count * floor(t / count), 700.0 + k * 31.0);
    let off = (at - t - 0.5 - (ihash(id, 211u) - 0.5) * 0.9) * w * dist; // eye heights to the side
    if (abs(off) > 0.45) {
      continue;
    }
    // Whether it stands: thick in a wood, a few at its ragged ends, hardly any between.
    let centre = az - off / dist;
    let here = crest_wood(vec2f(sin(centre), cos(centre)) * dist, k);
    let pick = ihash(id, 223u);
    if (pick > 0.035 + 0.87 * here) {
      continue;
    }
    let lone = pick <= 0.035;
    var kind = lone_tree_kind(id);
    if (!lone && kind == 7) {
      kind = TREE_BEECH; // poplars stand by themselves
    }
    // Many of middling size, a few that stand out above them.
    let size = ihash(id, 227u);
    let big = CREST_TREE * TREE_SIZE[kind] * (0.6 + 0.35 * size + 0.3 * size * size * size) * select(mix(0.75, 1.0, here), 1.0, lone);
    let flip = select(1.0, -1.0, ihash(id, 229u) < 0.5);
    let wide = big * (0.95 + 0.3 * ihash(id, 233u));
    // (In a wood it stands some way back, so its foot is hidden.)
    let sunk = big * select(0.15 + 0.5 * ihash(id, 239u), 0.03, lone);
    let local = vec2f(-flip * off / wide, (height + sunk) / big - TREE_HALF);
    if (max(abs(local.x), abs(local.y)) >= 1.0) {
      continue;
    }
    // One of the views from level with it, round the grid's edge.
    let turn = i32(ihash(id, 241u) * 19.99);
    let step_on = turn % 5;
    var v = vec2i(step_on, 0);
    switch (turn / 5) {
      case 1: { v = vec2i(5, step_on); }
      case 2: { v = vec2i(5 - step_on, 5); }
      case 3: { v = vec2i(0, 5 - step_on); }
      default: {}
    }
    let corner = vec2f(f32(kind % TREE_ACROSS), f32(kind / TREE_ACROSS)) * f32(TREE_VIEWS);
    let uv = (corner + vec2f(v) + 0.5 + local * vec2f(0.5, -0.5) * TREE_MARGIN) * TREE_SHARE_OF_ATLAS;
    let look_at = textureSampleLevel(tree_look, tree_sampler, uv, lod);
    let cover = smoothstep(0.15, 0.7, look_at.a);
    if (cover <= 0.0) {
      continue;
    }
    // Which way it faces there, turned from the picture's frame to ours.
    let f = tree_view_way(v);
    let q = look_at.rgb * 2.0 - 1.0;
    let normal = normalize(-aside * dot(q, normalize(cross(vec3f(0.0, 1.0, 0.0), f))) * flip + vec3f(0.0, q.y, 0.0) - toward * dot(q, f) + vec3f(0.0, 1e-3, 0.0));
    let chance = ihash(id, 83u);
    let leaves = turned_leaves(TREES * 1.35 * TREE_LEAVES[kind], kind, chance) * (0.85 + 0.3 * ihash(id, 251u));
    let open_to = mix(0.45, 1.0, smoothstep(-0.7, 0.5, local.y)); // darker low in the crown
    let sun_on = max((dot(normal, look.sun.xyz) + 0.25) / 1.25, 0.0);
    let lit = leaves * open_to * (sunshine * sun_on + ambient * (0.6 + 0.4 * normal.y) + snow_light(normal, day, 0.8));
    out = mix(out, through_air(mix(base, as_filmed(lit, day), land_shows(day)), mist, haze, toward), cover);
  }
  return out;
}

// How far a wood stands at `p` on the crest of hill `k`, 0 to 1.
fn crest_wood(p: vec2f, k: f32) -> f32 {
  return smoothstep(0.47, 0.6, noise(p * 0.34 + vec2f(k * 7.0, 0.0)));
}

// Rolling hills, ridge behind ridge, `dist` eye heights away: fields over
// their faces, hedges and woods, trees along the crests (see crest_trees),
// the further off the paler and bluer. Silhouettes at dusk. In two, as the
// ground is (see FloorSpot): where hill `n` is met, over `c`, then its drawing.
struct HillSpot {
  behind: vec3f, // what shows over its crest, its trees drawn
  cover: f32, // how far it hides that
  depth_in: f32, // how far below its crest (radians)
  on_ground: vec2f,
  normal: vec3f,
  sunlit: f32,
  fields: FieldSpot,
}

fn hill_spot(c: vec3f, land: vec3f, mist: vec3f, elevation: f32, az: f32, n: i32, base: f32, rise: f32, haze: f32, dist: f32, day: f32) -> HillSpot {
  var out: HillSpot;
  let k = f32(n);
  let ground_top = base + rise * ridge(az, n);
  let way = vec2f(sin(az), cos(az));
  let cover = smoothstep(ground_top + RIDGE_EDGE, ground_top - RIDGE_EDGE, elevation);
  var behind = c;
  let up = elevation - ground_top;
  if (RELIEF && cover < 1.0 && up * dist < 0.6) {
    let sunshine = land_light(day) * 1.25 * sun_through(way * dist, PIXEL_ANGLE * dist * 3.0);
    behind = crest_trees(c, up, az, n, dist, land, mist, haze, sunshine, ground_ambient(), day);
  }
  out.behind = behind;
  out.cover = cover;
  if (cover <= 0.0 || !RELIEF) {
    return out;
  }
  let depth_in = ground_top - elevation;
  // Its face laid out as if on the ground, `dist` away and nearer further
  // down, so the fields run on unbroken all the way round.
  let on_ground = way * dist * (1.0 - 5.0 * depth_in);
  let p = on_ground + vec2f(0.0, k * 37.0);
  let fp = PIXEL_ANGLE * dist * 3.0;

  // The lie of the land: the crest's slope, and swells across the face.
  let e = 0.01;
  let steep = (ridge(az + e, n) - ridge(az - e, n)) / (2.0 * e) * rise;
  let near_top = 1.0 - smoothstep(0.0, rise * 0.8, depth_in);
  let swell = p * 0.05;
  let u0 = noise(swell);
  let ux = noise(swell + vec2f(0.3, 0.0)) - u0;
  let uy = noise(swell + vec2f(0.0, 0.3)) - u0;
  let toward = vec3f(sin(az), 0.0, cos(az));
  let aside = vec3f(cos(az), 0.0, -sin(az));
  let normal = normalize(-toward * (0.8 + uy * 7.0) - aside * (steep * 10.0 * near_top + ux * 7.0) + vec3f(0.0, 1.0, 0.0));
  // The swells are gentle: a face turned from the sun still catches it at a
  // slant, so it darkens by degrees rather than dropping into shade.
  let sunlit = max((dot(normal, look.sun.xyz) + 0.35) / 1.35, 0.0);

  let woods = 0.1 + 0.6 * near_top * hash1(k * 3.0 + 1.0);
  out.depth_in = depth_in;
  out.on_ground = on_ground;
  out.normal = normal;
  out.sunlit = sunlit;
  out.fields = FieldSpot(p, fp, woods, 1.0, 1.0, true);
  return out;
}

// `at`, where it is met; `f`, its fields there.
fn over_hills(land: vec3f, mist: vec3f, elevation: f32, az: f32, n: i32, haze: f32, day: f32, at: HillSpot, f: vec4f) -> vec3f {
  if (at.cover <= 0.0) {
    return at.behind;
  }
  if (!RELIEF) {
    return mix(at.behind, land, at.cover); // (see over_range)
  }
  let k = f32(n);
  let way = vec2f(sin(az), cos(az));
  let fp = at.fields.fp;
  let depth_in = at.depth_in;
  let on_ground = at.on_ground;
  let normal = at.normal;
  let sunlit = at.sunlit;
  let ambient = ground_ambient() * (0.45 + 0.55 * normal.y) * sky_side(normal, day);
  let daylit = f.rgb * (land_light(day) * 1.25 * sunlit * f.a * sun_through(on_ground, fp) + ambient);
  let depth = 1.0 - 0.25 * k * smoothstep(0.0, 0.4, depth_in);
  let here = mix(land * depth, as_filmed(daylit, day), land_shows(day));
  let d = vec3f(way.x, elevation, way.y); // (near enough the line of sight)
  // (These slopes are gentle, so none faces the low winter sun squarely.)
  let glare = far_glare(f.rgb, normal, d, min(sunlit * 1.8, 1.0) * f.a, sun_through(on_ground, fp), haze);
  return mix(at.behind, through_air(here, mist, haze, d) + glare, at.cover);
}

// A city, as European cities are: an old town of pitched roofs under church
// spires, towers and domes all along the skyline, and off to one side a
// cluster of modern towers, their windows lighting up as the day fades.
const CITY_FACING = 0.6 + 3.14159265; // the azimuth the camera first looks along
const CITY_SPAN = 1.4; // radians of horizon the old town's landmarks cover
const MODERN_AT = CITY_FACING + 0.3; // where the modern towers stand
const MODERN_SPAN = 0.45;
const BLOCKS = 420.0; // tower plots round the whole horizon

// How dark it is, for lit windows and street lamps (at night look.sun is the moon).
fn city_dark() -> f32 {
  return select(1.0 - smoothstep(-0.05, 0.25, look.sun.y), 1.0, look.ray_x.w > 0.5);
}

// Angle from `centre` round to `az`, either way.
fn off_from(az: f32, centre: f32) -> f32 {
  return abs(atan2(sin(az - centre), cos(az - centre)));
}

// The modern towers: glass, concrete and brick, one side of each in the sun.
fn over_city(c: vec3f, land: vec3f, air: vec3f, elevation: f32, az: f32, n: i32, haze: f32, day: f32) -> vec3f {
  let edge = smoothstep(MODERN_SPAN * 0.5, MODERN_SPAN * 0.15, off_from(az, MODERN_AT));
  let plot = floor(az / 6.2831853 * BLOCKS);
  let r = hash1(plot + f32(n) * 17.0);
  let tall = select(1.0, 2.2, r > 0.85) * (0.3 + 0.7 * hash1(plot * 1.31));
  let top = 0.004 + 0.0375 * tall * edge * step(0.25, hash1(plot * 0.71)) * (0.6 + 0.4 * hash1(floor(plot / 9.0)));
  let cover = smoothstep(top + RIDGE_EDGE * 0.5, top - RIDGE_EDGE * 0.5, elevation) * step(0.0004, top - 0.004);
  if (cover <= 0.0) {
    return c;
  }
  // Windows: a grid on each tower, some lit, more of them as it grows dark.
  let across = fract(az / 6.2831853 * BLOCKS) * 4.0;
  let up = elevation / 0.0022;
  let pane = step(0.35, fract(across)) * step(0.4, fract(up)) * step(0.004, elevation);
  let dark = city_dark();
  let lit = step(1.0 - 0.45 * dark, hash1(floor(across) + 7.0 * floor(up) + plot * 3.7));
  let glow = vec3f(1.0, 0.8, 0.5) * pane * lit * dark * 0.9;
  let tone = hash1(plot * 2.17 + 5.0);
  var wall = select(vec3f(0.6, 0.57, 0.52), vec3f(0.58, 0.42, 0.33), tone > 0.75);
  let glass = tone < 0.45;
  wall = select(wall, air * 0.85 + vec3f(0.03, 0.05, 0.07), glass);
  let toward = vec3f(sin(az), 0.0, cos(az));
  let aside = vec3f(cos(az), 0.0, -sin(az));
  let left = across < 1.0 + 2.0 * hash1(plot * 0.77);
  let normal = normalize(-toward + aside * select(0.9, -0.9, left));
  let sunlit = max(dot(normal, look.sun.xyz), 0.0);
  let rows = step(0.45, fract(up)) * 0.18 * select(1.0, 0.5, glass);
  let daylit = wall * (0.4 + 0.9 * sunlit) * (1.0 - rows) * mix(vec3f(1.0), look.light.rgb, 0.4);
  let face = mix(land * 0.8, daylit, day) + glow;
  return mix(c, mix(face, air, haze * (1.0 - 0.6 * pane * lit * dark)), cover);
}

// The old town's skyline: houses of four or five storeys, gables and long
// roofs, pastel fronts and tiled or slate roofs, with churches above them:
// towers with spires, domes, twin towers. Floodlit at night.
const HOUSES = 520.0; // houses round the whole horizon
const OLDTOWN_SCALE = 1.25; // how much nearer the old town is than its plan was drawn
const LANDMARKS = 30.0; // places for a church round the whole horizon
const FRONTS: array<vec3f, 5> = array<vec3f, 5>(
  vec3f(0.86, 0.79, 0.62), // cream
  vec3f(0.82, 0.63, 0.38), // ochre
  vec3f(0.82, 0.62, 0.56), // pink
  vec3f(0.87, 0.86, 0.82), // white
  vec3f(0.62, 0.66, 0.68), // grey
);
fn over_oldtown(c: vec3f, land: vec3f, air: vec3f, seen: f32, az: f32, day: f32) -> vec3f {
  let elevation = seen / OLDTOWN_SCALE;
  let off = off_from(az, CITY_FACING);
  let town = smoothstep(CITY_SPAN * 0.75, CITY_SPAN * 0.35, off); // fading into suburbs
  let g = az / 6.2831853 * HOUSES;
  let plot = floor(g);
  let x = fract(g);
  let w = 6.2831853 / HOUSES / OLDTOWN_SCALE; // a house's width, in heights as drawn
  let eaves = (0.009 + 0.006 * hash1(plot * 1.7)) * mix(0.35, 1.0, town);
  let gable = hash1(plot * 3.3) > 0.6;
  let roof_rise = w * (0.5 + 0.4 * hash1(plot * 5.1));
  let roof = select(roof_rise * 0.75, roof_rise * (1.0 - abs(2.0 * x - 1.0)), gable);
  let chimney = step(0.7, hash1(plot * 9.1)) * step(abs(x - 0.3), 0.06) * w * 0.4;
  var top = eaves + max(roof, roof_rise * 0.5 + chimney);

  // A church, now and then: a tower with a spire, a dome on a drum, or twin towers.
  let lg = az / 6.2831853 * LANDMARKS;
  let lc = floor(lg);
  let lx = fract(lg) * 2.0 - 1.0;
  let lw = 6.2831853 / LANDMARKS * 0.5 / OLDTOWN_SCALE; // radians from a landmark's middle to its plot's edge
  let church = step(hash1(lc * 7.7 + 1.0), 0.3 + 0.5 * smoothstep(CITY_SPAN * 0.5, CITY_SPAN * 0.2, off));
  let kind = hash1(lc * 2.9);
  let offset = (hash1(lc * 4.3) - 0.5) * 0.6;
  let cx = lx - offset;
  let body = 0.018 + 0.01 * hash1(lc * 6.1);
  var mark = 0.0;
  if (kind < 0.5) {
    // tower and spire
    let tw = 0.07;
    let th = body + 0.008;
    mark = select(0.0, th + 0.04 * max(1.0 - abs(cx) / tw, 0.0) + 0.004 * step(abs(cx), 0.012), abs(cx) < tw);
  } else if (kind < 0.8) {
    // nave and dome
    let dr = 0.3;
    let drum = body + 0.008;
    let dome = sqrt(max(1.0 - (cx / dr) * (cx / dr), 0.0)) * dr * lw;
    mark = select(0.0, drum + dome, abs(cx) < dr);
    mark = max(mark, select(0.0, drum + dr * lw + 0.006 * (1.0 - abs(cx) / 0.025), abs(cx) < 0.025)); // lantern
    mark = max(mark, select(0.0, body, abs(cx) < 0.45));
  } else {
    // twin towers with spires
    let tx = abs(abs(cx) - 0.16);
    mark = select(0.0, body + 0.016 + 0.028 * max(1.0 - tx / 0.07, 0.0), tx < 0.07);
    mark = max(mark, select(0.0, body + 0.004, abs(cx) < 0.16));
  }
  mark *= church;
  let is_mark = mark > top;
  top = max(top, mark);
  let cover = smoothstep(top + RIDGE_EDGE * 0.2, top - RIDGE_EDGE * 0.2, elevation);
  if (cover <= 0.0) {
    return c;
  }

  let toward = vec3f(sin(az), 0.0, cos(az));
  let front_lit = max(dot(-toward, look.sun.xyz), 0.0);
  let roof_lit = max(dot(normalize(-toward * 0.7 + vec3f(0.0, 1.0, 0.0)), look.sun.xyz), 0.0);
  let light = mix(vec3f(1.0), look.light.rgb, 0.5);
  let ambient = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5) * 0.45;
  var colour: vec3f;
  let dark = city_dark();
  var glow = vec3f(0.0);
  if (is_mark) {
    // stone below, verdigris or slate above where it narrows
    let stone = vec3f(0.74, 0.7, 0.62) * (0.9 + 0.2 * hash1(lc));
    let copper = select(vec3f(0.3, 0.32, 0.35), vec3f(0.4, 0.6, 0.52), hash1(lc * 3.7) > 0.4);
    let high = elevation > body + 0.008 + select(0.0, -0.004, kind >= 0.5 && kind < 0.8);
    let courses = 1.0 - 0.18 * step(0.9, fract(elevation / 0.006)) - 0.3 * step(0.6, fract(cx * 12.0)) * step(0.5, fract(elevation / 0.012));
    colour = select(stone * courses * (front_lit * 1.1 + ambient * 1.4), copper * (roof_lit * 1.1 + ambient * 1.4), high) * light;
    glow = vec3f(1.0, 0.75, 0.45) * 0.35 * dark; // floodlit
  } else if (elevation > eaves) {
    let tile = select(vec3f(0.62, 0.31, 0.2), vec3f(0.33, 0.34, 0.37), hash1(plot * 8.3) > 0.7);
    colour = mix(tile * (0.85 + 0.3 * hash1(plot * 2.2)), LYING_SNOW, 0.8 * winter()) * (roof_lit * 1.1 + ambient * 1.4) * light;
  } else {
    var front = FRONTS[min(i32(hash1(plot * 4.7) * 5.0), 4)];
    // windows in rows, a storey apart
    let storey = elevation / 0.0024;
    let pane = step(0.35, fract(x * 5.0)) * step(0.35, fract(storey));
    front = mix(front, vec3f(0.12, 0.13, 0.15), pane * 0.8);
    colour = front * (front_lit * 1.0 + ambient * 1.4) * light;
    let lit = step(1.0 - 0.4 * dark, hash1(floor(x * 5.0) + 7.0 * floor(storey) + plot * 3.7));
    glow = vec3f(1.0, 0.78, 0.45) * pane * lit * dark * 0.7;
  }
  let face = mix(land * 0.85, colour, day) + glow;
  let low = smoothstep(0.004, -0.02, seen); // lower down, more streets and air between
  return mix(c, mix(face * (1.0 - 0.25 * low), air, (0.22 + 0.25 * low) * (1.0 - min(length(glow), 1.0) * 0.5)), cover);
}

// The city below the skyline, seen from above. The old town: houses round
// courtyards under tiled roofs, crooked streets, squares with a church in the
// middle; newer districts: slabs and towers standing in plazas. A river winds
// through with bridges across, there are parks and avenues of trees, and the
// buildings throw their shadows into the streets. Far off it all blurs into
// an even tone; by night the streets are lit.
const BLOCK = 0.45; // a city block, eye heights across
const STREET = 0.035; // half a street's width
const U_STREET = 0;
const U_HOUSE = 1;
const U_YARD = 2;
const U_PARK = 3;
const U_SQUARE = 4;
const U_TREE = 5;

struct Urban {
  kind: i32,
  id: vec2f,     // which block, and which house in it
  pitch: vec2f,  // the way its roof slopes down, along the ground; 0 if flat
  face: vec2f,   // the way its nearest wall faces
  tall: f32,     // eye heights
  modern: f32,   // 1 in the newer districts
}

// How far from the river's middle, in eye heights; it is 0.6 eye heights wide.
fn river_at(p: vec2f) -> f32 {
  let y = -6.0 + 3.0 * sin(p.x * 0.07 + 1.0) + 1.5 * sin(p.x * 0.19 + 2.0);
  return abs(p.y - y) / sqrt(1.0 + pow(0.21 * cos(p.x * 0.07 + 1.0) + 0.285 * cos(p.x * 0.19 + 2.0), 2.0));
}
const RIVER = 0.3;
// The heights a ray is tested at, coming down among the buildings.
const CITY_LEVELS: array<f32, 11> = array<f32, 11>(0.26, 0.2, 0.15, 0.11, 0.08, 0.06, 0.045, 0.036, 0.028, 0.015, 0.0);

fn urban_at(p: vec2f) -> Urban {
  let modern = smoothstep(0.55, 0.65, noise(p * 0.05 + vec2f(2.0, 6.0)));
  let none = vec2f(0.0);
  // Embankments along the river, with a row of trees.
  let r = river_at(p);
  if (r < RIVER + 0.14) {
    let row = abs(r - RIVER - 0.09) < 0.035 && fract(p.x * 9.0) < 0.7;
    return Urban(select(U_STREET, U_TREE, row), none, none, none, 0.0, modern);
  }
  // Streets crook in the old town, run straight in the new.
  let q = p + (vec2f(noise(p * 0.35), noise(p * 0.35 + vec2f(4.0, 0.0))) - 0.5) * mix(0.6, 0.08, modern);
  let g = q / BLOCK;
  let cell = floor(g);
  let u = fract(g);
  let side = vec4f(u.x, 1.0 - u.x, u.y, 1.0 - u.y) * BLOCK;
  let to_edge = min(min(side.x, side.y), min(side.z, side.w));
  // Every fourth street an avenue, wider, with trees down both sides.
  let avenue = cell.x - 4.0 * floor(cell.x / 4.0) == 0.0;
  let street = STREET + select(0.0, 0.04, avenue && side.x < STREET + 0.04);
  if (to_edge < street) {
    let tree = avenue && side.x < street && abs(side.x - STREET - 0.012) < 0.017 && fract(q.y * 16.0) < 0.75;
    return Urban(select(U_STREET, U_TREE, tree), cell, none, none, 0.0, modern);
  }
  let inside = to_edge - street;
  let h = hash2(cell + 11.0);
  if (h < 0.07) {
    return Urban(U_PARK, cell, none, none, 0.0, modern);
  }
  if (modern > 0.5) {
    // A slab or a tower standing in its plaza.
    let half = vec2f(0.15 + 0.2 * hash2(cell + 3.0), 0.12 + 0.25 * hash2(cell + 4.0));
    let du = (u - 0.5) / half;
    if (all(abs(du) < vec2f(1.0))) {
      let face = select(vec2f(0.0, sign(du.y)), vec2f(sign(du.x), 0.0), abs(du.x) > abs(du.y));
      return Urban(U_HOUSE, cell, none, face, 0.06 + 0.2 * hash2(cell + 5.0), modern);
    }
    return Urban(select(U_SQUARE, U_PARK, hash2(cell + 6.0) < 0.25), cell, none, none, 0.0, modern);
  }
  // The way out to the nearest street.
  var out = vec2f(-1.0, 0.0);
  var along = u.y;
  if (side.y == to_edge) { out = vec2f(1.0, 0.0); }
  if (side.z == to_edge) { out = vec2f(0.0, -1.0); along = u.x; }
  if (side.w == to_edge) { out = vec2f(0.0, 1.0); along = u.x; }
  if (h < 0.12) {
    // A square with its church.
    let ch = abs(u - 0.5);
    let du = ch / vec2f(0.12, 0.26);
    if (du.x < 1.0 && du.y < 1.0) {
      let face = select(vec2f(0.0, sign(u.y - 0.5)), vec2f(sign(u.x - 0.5), 0.0), du.x > du.y);
      return Urban(U_HOUSE, cell + vec2f(0.0, 0.5), vec2f(sign(u.x - 0.5), 0.0), face, 0.09, modern);
    }
    return Urban(U_SQUARE, cell, none, none, 0.0, modern);
  }
  // Houses round a courtyard, roofs pitched from a ridge along the middle.
  let deep = 0.07 + 0.035 * hash2(cell + 8.0);
  if (inside < deep) {
    let house = floor(along * BLOCK / 0.055);
    let pitch = select(-out, out, inside < deep * 0.5);
    let id = cell * 13.0 + vec2f(house, out.x + 3.0 * out.y);
    let face = select(-out, out, inside < deep * 0.5);
    return Urban(U_HOUSE, id, pitch, face, 0.028 + 0.016 * hash2(id + 0.5), modern);
  }
  let yard_tree = noise(q * 22.0) > 0.62;
  return Urban(select(U_YARD, U_TREE, yard_tree), cell, none, none, 0.0, modern);
}

fn city_ground(c: vec3f, land: vec3f, air: vec3f, d: vec3f, elevation: f32, day: f32) -> vec3f {
  if (!RELIEF) {
    return mix(c, land, smoothstep(PIXEL_ANGLE, -PIXEL_ANGLE, elevation)); // (see over_range)
  }
  // The old town's skyline stands on the near city's far edge, hiding the blur of what lies between.
  let cover = smoothstep(-0.025, -0.0375, elevation);
  if (cover <= 0.0) {
    return c;
  }
  let below = max(-d.y, 0.0005);
  let p = d.xz / below;
  let dist = length(p);
  let fp = PIXEL_ANGLE * (1.0 + dist * dist);
  let ambient = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5) * mix(0.45, 0.45 + 0.75 * smoothstep(0.6, 1.0, sky_cover()) + 0.3 * laden(), winter());
  let light = look.light.rgb * 1.15 * sun_through(p, fp);
  let sun = look.sun.xyz;

  // Looking down between the buildings: step down the ray from rooftop
  // height; the first building it is inside hides the rest, and it went in
  // through the roof if the roof lies below the step before, else a wall.
  var here = urban_at(p);
  var at = p;
  var wall = false;
  var wall_z = 0.0;
  if (fp < 0.12) {
    var prev = 0.4;
    for (var i = 0; i < 11; i++) {
      let z = CITY_LEVELS[i];
      let u = urban_at(p * (1.0 - z));
      if (u.kind == U_HOUSE && u.tall >= z) {
        // Narrow it down between the step outside and the step inside.
        var out_z = prev;
        var in_z = z;
        var hit = u;
        for (var j = 0; j < 5; j++) {
          let m = 0.5 * (out_z + in_z);
          let v = urban_at(p * (1.0 - m));
          if (v.kind == U_HOUSE && v.tall >= m) {
            in_z = m;
            hit = v;
          } else {
            out_z = m;
          }
        }
        here = hit;
        wall = hit.tall > out_z + 0.002;
        wall_z = select(hit.tall, in_z, wall);
        at = p * (1.0 - wall_z);
        break;
      }
      prev = z;
    }
  }
  let tone = hash2(here.id + 2.0);
  var albedo: vec3f;
  var normal = vec3f(0.0, 1.0, 0.0);
  var mid: vec3f; // the block's colour on average, for further off
  if (wall) {
    // A wall: pastel fronts with rows of windows in the old town, glass or
    // concrete in the new; stone for a church.
    var face = here.face;
    if (dot(face, p) > 0.0) {
      face = -face;
    }
    normal = vec3f(face.x, 0.0, face.y);
    let across = dot(at, vec2f(-face.y, face.x));
    let storey = wall_z / 0.0075;
    let pane = step(0.4, fract(across * 90.0)) * step(0.35, fract(storey));
    if (here.modern > 0.5) {
      albedo = select(vec3f(0.62, 0.6, 0.56) * (1.0 - 0.5 * step(0.55, fract(storey))), mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5) * 0.5 + vec3f(0.04), tone < 0.5);
    } else if (here.tall > 0.08) {
      albedo = vec3f(0.74, 0.7, 0.62) * (1.0 - 0.6 * pane * step(0.6, fract(storey * 0.25)));
    } else {
      albedo = FRONTS[min(i32(hash2(here.id + 9.0) * 5.0), 4)] * (1.0 - 0.75 * pane);
    }
  } else if (here.kind == U_HOUSE) {
    if (here.modern > 0.5) {
      albedo = select(vec3f(0.6, 0.6, 0.58), vec3f(0.36, 0.37, 0.39), tone > 0.6);
      let plant = fract(at * 40.0);
      albedo *= 1.0 - 0.15 * step(0.8, plant.x) * step(0.8, plant.y); // rooftop plant
    } else if (here.tall > 0.1) {
      albedo = select(vec3f(0.32, 0.33, 0.36), vec3f(0.4, 0.58, 0.5), tone > 0.5); // church roof
    } else {
      albedo = mix(vec3f(0.64, 0.32, 0.2), vec3f(0.52, 0.34, 0.25), tone);
      albedo = select(albedo, vec3f(0.34, 0.35, 0.38), tone > 0.88);
      albedo *= 0.88 + 0.24 * hash2(here.id * 1.7);
    }
    normal = normalize(vec3f(here.pitch.x * 0.8, 1.0, here.pitch.y * 0.8));
  } else if (here.kind == U_STREET) {
    albedo = select(vec3f(0.44, 0.41, 0.37), vec3f(0.3, 0.3, 0.31), here.modern > 0.5);
  } else if (here.kind == U_SQUARE) {
    albedo = vec3f(0.62, 0.58, 0.52) * (0.92 + 0.08 * step(0.5, fract((p.x + p.y) * 30.0)));
  } else if (here.kind == U_PARK) {
    let crowns = fine(noise(p * 9.0), 0.11, fp);
    let path = step(abs(fract(dot(p, vec2f(0.7, 0.7)) * 3.0) - 0.5), 0.03);
    albedo = mix(vec3f(0.3, 0.46, 0.15), wood_leaves(noise(p * 9.0 + 3.0), noise(p * 7.0), p, 0.0) * (0.7 + 0.8 * crowns), smoothstep(0.45, 0.55, crowns));
    albedo = mix(albedo, spring_flowers(albedo, p * 3.0, fp * 3.0, 0.4, 0.6), smoothstep(0.55, 0.45, crowns));
    albedo = mix(albedo, vec3f(0.6, 0.56, 0.48), path);
  } else if (here.kind == U_TREE) {
    albedo = turned_leaves(TREES * 1.4, select(1, 2, hash2(floor(p * 4.0)) > 0.5), hash2(floor(p * 4.0) + 5.0)); // limes and maples
  } else {
    albedo = vec3f(0.3, 0.31, 0.27); // courtyard
  }
  if (winter() > 0.0 && !wall) {
    // Snow on the roofs, slid off a few of them, in the parks and yards; the streets are cleared to slush.
    var deep = array<f32, 6>(0.3, 0.86, 0.85, 0.95, 0.7, 0.3)[here.kind];
    if (here.kind == U_HOUSE) {
      deep = select(deep, 0.35, here.modern <= 0.5 && tone < 0.15) - 0.25 * smoothstep(0.5, 0.8, noise(at * 23.0));
    }
    albedo = mix(albedo, LYING_SNOW, mix(deep, max(deep, select(0.97, 0.6, here.kind == U_STREET)), laden()) * winter());
  }
  // Shadows: is there a building toward the sun tall enough to hide it?
  var shadow = 0.0;
  if (here.kind != U_HOUSE || wall) {
    // from the foot of a wall, or the ground
    let way = toward_sun();
    let base = at + way * shadow_reach(wall_z);
    let low = urban_at(base + way * shadow_reach(0.025));
    let high = urban_at(base + way * shadow_reach(0.1));
    shadow = max(select(0.0, 1.0, low.kind == U_HOUSE && low.tall >= 0.025 + wall_z), select(0.0, 1.0, high.kind == U_HOUSE && high.tall >= 0.1 + wall_z));
  }
  let detail = albedo * (light * max(dot(normal, sun), 0.0) * (1.0 - 0.8 * shadow) + ambient);
  // Further off, the parts of each block blur into its own tone, then into the town's.
  mid = select(select(vec3f(0.5, 0.33, 0.26), vec3f(0.5, 0.5, 0.49), here.modern > 0.5), vec3f(0.22, 0.34, 0.13), here.kind == U_PARK);
  mid = mix(mid, LYING_SNOW, (0.62 + 0.25 * laden()) * winter());
  mid *= select(0.8 + 0.4 * tone, 0.45, here.kind == U_STREET); // streets in the shade of their houses
  // far off: old roofs, grey new districts, the green of parks, in patches
  let patches = noise(p * 0.12 + vec2f(9.0, 3.0));
  var tone_far = mix(vec3f(0.42, 0.31, 0.26), vec3f(0.43, 0.43, 0.43), smoothstep(0.45, 0.65, patches + 0.3 * here.modern));
  tone_far = mix(tone_far, vec3f(0.22, 0.32, 0.14), 0.6 * smoothstep(0.62, 0.72, noise(p * 0.2 + vec2f(1.0, 7.0))));
  tone_far = mix(tone_far, LYING_SNOW, (0.55 + 0.25 * laden()) * winter());
  tone_far *= 0.85 + 0.3 * fine(noise(p * 2.0), 0.5, fp);
  let flat = light * max(sun.y, 0.0) * 0.8 + ambient;
  var ground = mix(detail, mid * flat, smoothstep(0.06, 0.12, fp));
  ground = mix(ground, tone_far * flat, smoothstep(0.1, 0.25, fp));
  var colour = mix(land * 0.8, ground, day);

  // The river: the sky mirrored, over dark water, with bridges across.
  let r = river_at(p);
  let bridge = step(abs(fract(p.x / 4.0) - 0.5) * 4.0, 0.06);
  let soft = max(0.01, fp);
  var water = smoothstep(RIVER + soft, RIVER - soft, r) * (1.0 - bridge);
  let ripple = (fine(noise(p * vec2f(1.5, 8.0) + look.ray_y.w * vec2f(0.0, 0.5)), 0.12, fp) - 0.5) * 0.05;
  let mirror = normalize(vec3f(d.x, below + ripple, d.z));
  let mirrored = with_clouds(open_sky(mirror, false), mirror);
  let fresnel = 0.03 + 0.97 * pow(1.0 - below, 6.0);
  let river = mix(vec3f(0.1, 0.16, 0.17) * (ambient * 2.0 + light * max(sun.y, 0.0) * 0.3), mirrored, 0.25 + 0.6 * fresnel);
  colour = mix(colour, rained_on(river, p, fp), water);

  // Street lamps, more of them as it gets dark, and their light on the water.
  let dark = city_dark();
  if (wall) {
    let across = dot(at, vec2f(-here.face.y, here.face.x));
    let storey = wall_z / 0.0075;
    let pane = step(0.4, fract(across * 90.0)) * step(0.35, fract(storey));
    colour += vec3f(1.0, 0.78, 0.45) * pane * step(1.0 - 0.4 * dark, hash2(floor(vec2f(across * 90.0, storey)) + here.id)) * dark * 0.8;
  }
  // each lamp a point, with a pool of light round it on the street
  let lamp_cell = p * 14.0;
  let to_lamp = length(fract(lamp_cell) - 0.5) / 14.0;
  let on_street = select(0.0, 1.0, here.kind == U_STREET && !wall) * (1.0 - water);
  let point = smoothstep(0.004 + fp, 0.0, to_lamp) * step(0.3, hash2(floor(lamp_cell)));
  let pool = 0.25 * smoothstep(0.03, 0.0, to_lamp);
  let lamps = mix(on_street * (point * 2.0 + pool + 0.08), 0.18, smoothstep(0.02, 0.1, fp));
  colour += vec3f(1.0, 0.72, 0.4) * lamps * dark * 0.7;
  colour += vec3f(1.0, 0.72, 0.4) * water * dark * 0.12 * fine(noise(p * vec2f(3.0, 20.0)), 0.05, fp);
  // Haze toward the horizon.
  let haze = exp(-below * 30.0) * 0.7;
  return mix(c, mix(colour, air, haze), cover);
}

// The sea: waves reflecting the sky and the sun. Each wave's slope tilts the
// reflection; low sun on them makes the path of light, narrow far off and
// broader near, broken into streaks along the crests. Waves too fine to see
// at a distance blur into a rougher, wider sheen instead.
// Per wave: direction (radians), wavenumber (per eye height), slope, phase.
const SEA_WAVES: array<vec4f, 12> = array<vec4f, 12>(
  vec4f(0.3, 1.7, 0.05, 0.0),
  vec4f(1.1, 2.6, 0.05, 1.7),
  vec4f(-0.5, 3.9, 0.06, 4.1),
  vec4f(2.3, 5.3, 0.06, 2.3),
  vec4f(-1.2, 7.7, 0.07, 5.2),
  vec4f(0.7, 10.6, 0.07, 0.9),
  vec4f(-2.4, 14.9, 0.07, 3.3),
  vec4f(1.7, 20.3, 0.07, 1.1),
  vec4f(-0.1, 28.1, 0.08, 4.7),
  vec4f(2.9, 38.7, 0.1, 2.6),
  vec4f(-1.9, 53.0, 0.12, 0.4),
  vec4f(0.9, 73.0, 0.13, 3.8),
);
const PIXEL_ANGLE = 0.0012; // radians a pixel spans, roughly
const GLINT_SUN = 0.4; // the sun's brightness × its size in the sky, for its glints
const SPARKLES = 4.0; // how bright a sun sparkle is
const SEA_SCALE = 4.0; // how much finer the waves are than the table says
// The swell: long, low waves from a storm far off, all from nearly the same
// way, with long straight crests. Too gentle to see as shapes from up here,
// they show in the light: broad bands across the water, and bars across the
// path of the sun. Close in direction and length, they beat into sets.
// As SEA_WAVES, but wavenumbers as they are (not times SEA_SCALE).
const SEA_SWELL: array<vec4f, 3> = array<vec4f, 3>(
  vec4f(0.6, 1.05, 0.018, 0.0),
  vec4f(0.68, 1.3, 0.014, 2.4),
  vec4f(0.5, 1.62, 0.01, 4.5),
);
// Whitecaps: foam where the wind waves' crests pile up highest, more of it
// on the crests of the swell and in the gustier patches of sea.
const FOAM_FROM = 1.9; // how many deviations above level a crest breaks at
const FOAM_FAR = 0.02; // the share of the sea foam covers, far off where it blurs

// 1 with the sun well up, 0 toward sunset.
fn day_sun() -> f32 {
  return select(smoothstep(0.15, 0.5, look.sun.y), 0.0, look.ray_x.w > 0.5);
}

fn sea(c: vec3f, d: vec3f, elevation: f32, air: vec3f) -> vec3f {
  if (!RELIEF) {
    return mix(c, c * 0.5, smoothstep(PIXEL_ANGLE, -PIXEL_ANGLE, elevation)); // (see over_range)
  }
  if (elevation > 0.0005) {
    return c;
  }
  let down = max(-d.y, 0.0005);
  let rel = d.xz / down; // from below the eye to where the ray meets the sea, in heights of the eye
  let height = max(look.eye_sea.z, 1e-3);
  let at = look.eye_sea.xy + rel * height; // where that is on the sea, in heights of the eye as first seen
  let t = look.ray_y.w;
  // A pixel's footprint on the water (in eye heights): far off, a long thin
  // sliver, stretched along the view and narrow across it. A wave too fine to
  // see along the view can still show across it, so each wave is kept or
  // blurred by how fast it changes from one pixel to the next, either way:
  // that is what streaks the far sea sideways, as it looks.
  let reach = length(rel);
  let footprint = PIXEL_ANGLE * (1.0 + reach * reach) * height; // along the view
  let across = PIXEL_ANGLE * sqrt(1.0 + reach * reach) * height;
  let away = rel / max(reach, 1e-4);
  let aside = vec2f(-away.y, away.x);
  var slope = vec2f(0.0);
  var unseen = 0.0; // the slope variance of waves finer than a pixel
  // The swell first: how high it stands here, -1 in its troughs to 1 on its crests.
  var lift = 0.0;
  for (var i = 0; i < 3; i++) {
    let w = SEA_SWELL[i];
    let dir = vec2f(cos(w.x), sin(w.x));
    let shows = smoothstep(3.0, 1.0, w.y * length(vec2f(dot(dir, away) * footprint, dot(dir, aside) * across)));
    let phase = dot(dir, at) * w.y + 1.4 * sqrt(w.y) * t + w.w;
    slope += dir * w.z * cos(phase) * shows;
    lift += sin(phase) * w.z / 0.042;
  }
  // The wind waves' crests: how high they pile up, the bigger waves counting most, and
  // how much of that we can see here against how much there is in total.
  var crest = 0.0;
  var seen = 0.0;
  var total = 0.0;
  // The table twice, the second time turned and a little finer, so waves
  // come from every way and some always run across the view; on High three
  // times, on Low once (look.detail.x, the Detail setting).
  let tables = select(select(24, 36, look.detail.x > 2.5), 12, look.detail.x < 1.5);
  for (var j = 0; j < tables; j++) {
    let i = j % 12;
    let turn = f32(j / 12);
    let w = SEA_WAVES[i] * vec4f(1.0, 1.0 + 0.13 * turn, 0.8, 1.0) + vec4f(1.37, 0.0, 0.0, 2.7) * turn;
    let dir = vec2f(cos(w.x), sin(w.x));
    let k = w.y * SEA_SCALE;
    let shows = smoothstep(3.0, 1.0, k * length(vec2f(dot(dir, away) * footprint, dot(dir, aside) * across)));
    let phase = dot(dir, at) * k + 1.4 * sqrt(k) * t + w.w;
    // Short crests: each wave swells and fades along its length and in time,
    // so the pattern breaks up and keeps changing.
    let along = vec2f(-dir.y, dir.x);
    let swell = 0.1 + 0.9 * smoothstep(0.25, 0.75, noise(vec2f(dot(along, at) * k * 0.11 + 7.3 * f32(j), dot(dir, at) * k * 0.05 + t * 0.15 + 3.7 * f32(j))));
    slope += dir * w.z * cos(phase) * shows * swell * 1.25;
    unseen += 0.5 * w.z * w.z * (1.0 - shows);
    let high = w.z / sqrt(w.y); // between its slope and its height: the big waves break, not the ripples
    crest += high * sin(phase) * swell * shows;
    seen += 0.2 * high * high * shows; // (0.2: half of sin², times the mean of swell²)
    total += 0.2 * high * high;
  }
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let view = normalize(vec3f(d.x, -down, d.z));
  var r = reflect(view, n);
  r = normalize(vec3f(r.x, max(r.y, 0.002), r.z));
  let fresnel = 0.02 + 0.98 * pow(1.0 - clamp(-dot(view, n), 0.0, 1.0), 5.0);
  // Under a cloud's shadow the water is darker (less sun lights it from
  // within) and the sun's glints are gone: dark patches on the path of light.
  let sunshine = sun_through(at, footprint);
  let deep = mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.3) * mix(vec3f(0.22, 0.34, 0.38), vec3f(0.18, 0.45, 0.5), day_sun()) * mix(0.7, 1.15, sunshine * look.light.w);
  var water = mix(deep, with_clouds(open_sky(r, false), r) * 0.6, fresnel);
  // Whitecaps. Patches of sea where the wind blows harder break more.
  let gust = smoothstep(0.3, 0.75, noise(at * 0.12 + vec2f(t * 0.015, 3.0)));
  let rise = crest / sqrt(total) + 0.7 * lift;
  var foam = smoothstep(FOAM_FROM, FOAM_FROM + 0.6, rise + 0.5 * gust);
  // Torn into streaks and blotches near by; far off, where a pixel spans
  // many crests, an even pale sheen in their place.
  let near = smoothstep(0.03, 0.008, footprint);
  let torn = smoothstep(0.35, 0.7, noise(at * SEA_SCALE * vec2f(14.0, 9.0) + vec2f(0.0, t * 0.3)));
  foam *= mix(0.5, torn, near);
  foam += FOAM_FAR * (0.5 + gust) * (1.0 - seen / total);
  foam = clamp(foam, 0.0, 1.0);
  // White, lit by the sun where it is out and by the sky everywhere.
  let lit = look.light.rgb * look.light.w * max(look.sun.y, 0.0) * mix(0.3, 1.0, sunshine);
  let white = lit * 0.85 + mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.5) * 0.55;
  water = mix(water, white, foam * 0.9);
  water = rained_on(water, at, footprint);
  // A haze where it meets the sky, thickest along the horizon.
  var haze = exp(-down * 25.0) * 0.9;
  // The sun on it: the waves that face halfway between the sun and the eye
  // send it into the eye. How many of them do, out of the slopes we see plus
  // the spread of those too fine to see, makes the glints near and the
  // smoother path far off; it brightens toward the horizon, where you see more
  // sea in a pixel.
  let between = normalize(look.sun.xyz - view);
  let needed = vec2f(-between.x, -between.z) / max(between.y, 0.05);
  let spread = 0.0004 + 0.2 * unseen; // (less than all of it: streakier far off)
  let miss = needed - slope;
  // Plus the chop: a few steep little facets everywhere, which let even a
  // high sun glint off it, as a faint sheen toward the sun.
  let chop = 0.12;
  let tilt = pow(max(between.y, 0.05), 4.0);
  // where the chop's facets happen to face right, flickering
  let grid = at * SEA_SCALE * 9.0;
  let cell = floor(grid);
  let id = cell.x * 3.1 + cell.y * 17.7 + floor(t * 5.0 + hash1(cell.x + cell.y * 1.3) * 7.0);
  // a point of light at a random spot in the cell, now and then
  let spot = vec2f(hash1(id * 1.7), hash1(id * 2.3)) * 0.6 + 0.2;
  let point = smoothstep(0.16, 0.04, length(fract(grid) - spot));
  let flicker = point * step(0.9, hash1(id));
  // Far off, too small to see one by one, they add up to a sheen.
  let sparkle = mix(0.012, flicker, smoothstep(0.03, 0.008, footprint));
  // Far off, the path is no smooth column but a crowd of glints, each a
  // wave face too thin to see except when it flashes: short dashes, wide
  // across the view and a pixel high, twinkling. Laid out by bearing and
  // angle below the horizon, so each is about the same few pixels wherever it
  // is, and they stay put on the water as the view turns. They share out the
  // same light the smooth path would give, only gathered into the dashes.
  let dashes = glint_dashes(rel, down, t);
  // The moon's path, close by the horizon, runs together into one bright
  // patch; nearer it breaks up into glints.
  let moon = look.ray_x.w > 0.5;
  let by_horizon = select(0.0, exp(-down * 40.0), moon);
  let crowd = mix(1.0, dashes, 0.9 * (1.0 - 0.75 * by_horizon) * smoothstep(0.006, 0.04, footprint));
  let facing = (exp(-dot(miss, miss) / (2.0 * spread)) / spread * 0.85 * crowd
    + exp(-dot(miss, miss) / (2.0 * chop)) / chop * 0.15) / (6.2831853 * tilt);
  let catches = 0.02 + 0.98 * pow(1.0 - clamp(dot(between, -view), 0.0, 1.0), 5.0);
  // The chop's sparkles: the sun is far brighter than the sky, so even the
  // little a high sun leaves in them dazzles.
  let sparkles = SPARKLES * sparkle * exp(-dot(miss, miss) / (2.0 * 0.15));
  var glint = min(GLINT_SUN * facing * catches / (4.0 * max(down, 0.02)) + sparkles, 4.0);
  // Nearer, the moon's glints stay apart, with dark water between, rather
  // than burning out white.
  if (moon) {
    let most = mix(2.0, 4.0, by_horizon);
    glint = most * (1.0 - exp(-glint / most));
  }
  // The moon is far fainter than the sun, but eyes and film adjust to the
  // night, so against the dark sea its path shines out bright.
  let up = smoothstep(-0.05, 0.02, look.sun.y) * select(1.0, 1.4, moon);
  // Saturated toward gold where it is brightest, as film and eyes see it;
  // the moon's toward a cold silver-white.
  let hot = select(look.light.rgb * look.light.rgb * vec3f(1.1, 0.85, 0.5) * 1.6, vec3f(0.85, 0.93, 1.0) * 1.3, moon);
  let gold = mix(look.light.rgb, hot, smoothstep(0.3, 2.5, glint) * (1.0 - day_sun()));
  // Overcast, the sun is hidden: no glitter path.
  let hidden = smoothstep(0.6, 1.0, sky_cover());
  let glints = gold * look.light.w * glint * up * (1.0 - hidden) * mix(0.1, 1.0, sunshine) * (1.0 - foam);
  // (They shine through the haze.)
  haze *= 1.0 - 0.5 * min(luminance(glints), 1.0);
  water = sea_in_air(as_filmed(water + glints, full_day()), air, haze);
  return mix(c, water, smoothstep(0.0005, -0.0005, elevation));
}

// A bird's `colour`, faded into what lies behind it as far as it is fogged: the
// sky and the land are drawn before the birds, and show through by its alpha
// (see FADING in flock.ts). Working them out again here took a shader as large as the
// sky's own for each kind of bird, and most of the time to load.
fn fogged(colour: vec3f, in: VOut) -> vec4f {
  return vec4f(colour, 1.0 - clamp(in.fog, 0.0, 1.0));
}

// How far off the land is that dry_sky_seen last found, in eye heights; 0, the sky or beyond all measure.
var<private> seen_at: f32 = 0.0;

// `t` as the alpha of a colour of 8 bits a channel, for steady.wgsl, in steps
// of 5%, strewn by `at` so that their mean is finer; 0 stays 0. The last, 255,
// is kept for snow that glitters (see snow_shines), as far off as the sky.
fn far_code(t: f32, at: vec2f) -> f32 {
  if (snow_shines > 0.4) {
    return 1.0;
  }
  if (t <= 0.0) {
    return 0.0;
  }
  let strewn = dither(at) * 255.0;
  return round(1.0 + clamp((log2(t) + 7.0) / 17.0 * 254.0 + strewn, 0.0, 253.0)) / 255.0;
}

struct SeenOut {
  @builtin(position) pos: vec4f,
  @location(0) height: f32,
  @location(1) ndc: vec2f,
  @location(2) in_wood: f32, // the same all over the picture
}

@vertex
fn vs_seen(@builtin(vertex_index) v: u32) -> SeenOut {
  let xy = vec2f(f32((v << 1u) & 2u), f32(v & 2u)) * 2.0 - 1.0; // (as vs_sky)
  var out = SeenOut(vec4f(xy, 0.0, 1.0), xy.y * 0.5 + 0.5, xy, 0.0);
  let kind = horizon();
  if (RELIEF && look.sun.w > 0.5 && (kind == HILLS || kind == MOUNTAINS)) {
    out.in_wood = eye_in_wood(kind != MOUNTAINS);
  }
  return out;
}

@fragment
fn fs_sky(in: SeenOut) -> @location(0) vec4f {
  if (horizon() == FLAT) {
    return vec4f(sky_at(in.height) + dither(in.pos.xy), 1.0);
  }
  var c: vec3f;
  if (look.sun.w > 0.5) {
    used_to_wood = in.in_wood;
    let ndc = in.ndc + look.aside.xy;
    c = sky_toward(normalize(look.ray_x.xyz * ndc.x + look.ray_y.xyz * ndc.y + look.ahead.xyz));
    if (look.aside.z > 0.5) {
      return vec4f(c + dither(in.pos.xy), far_code(seen_at, in.pos.xy + look.aside.xy * 9000.0));
    }
  } else {
    c = sky_at(in.height);
  }
  return vec4f(c + dither(in.pos.xy), 1.0);
}

// While the eye flies low (following a bird of prey, or in Falcon 3D), the
// ground near it stands in relief and costs much more to draw: the 3D sky is
// then drawn smaller than the canvas (40% of its size across and down, on
// High 70%), into sky_low, and spread over it here. So is the land seen from
// the landing page's own viewpoint, on a large or sharp screen. (Hills and
// Mountains at Medium and High are enlarged by steady.wgsl instead.)
@group(0) @binding(7) var sky_low: texture_2d<f32>;
@group(0) @binding(8) var sky_low_sampler: sampler;

@fragment
fn fs_sky_low(in: SkyOut) -> @location(0) vec4f {
  let uv = vec2f(in.ndc.x * 0.5 + 0.5, 0.5 - in.ndc.y * 0.5);
  return vec4f(sky_smoothed(uv) + dither(in.pos.xy), 1.0);
}

fn sky_low_at(uv: vec2f) -> vec3f {
  return textureSampleLevel(sky_low, sky_low_sampler, uv, 0.0).rgb;
}

// sky_low at `uv`, the steps along its edges smoothed: a crest before a paler
// range would show each pixel of the smaller picture as a stair. Where the
// brightness changes, it is averaged along the edge, not across it (as FXAA
// does), so the edge stays sharp.
fn sky_smoothed(uv: vec2f) -> vec3f {
  let px = 1.0 / vec2f(textureDimensions(sky_low));
  let c = sky_low_at(uv);
  let m = luminance(c);
  let q = 0.5 * px; // (further out, the tips of trees would fork)
  let nw = luminance(sky_low_at(uv + vec2f(-q.x, -q.y)));
  let ne = luminance(sky_low_at(uv + vec2f(q.x, -q.y)));
  let sw = luminance(sky_low_at(uv + vec2f(-q.x, q.y)));
  let se = luminance(sky_low_at(uv + q));
  let least = min(m, min(min(nw, ne), min(sw, se)));
  let most = max(m, max(max(nw, ne), max(sw, se)));
  if (most - least < max(0.02, 0.1 * most)) {
    return c;
  }
  // Along the edge, the further the more nearly it runs level or upright.
  var along = vec2f(sw + se - nw - ne, nw + sw - ne - se);
  let spare = max((nw + ne + sw + se) * 0.03, 0.008);
  along = clamp(along / (min(abs(along.x), abs(along.y)) + spare), vec2f(-4.0), vec2f(4.0)) * px;
  let near = 0.5 * (sky_low_at(uv - along / 6.0) + sky_low_at(uv + along / 6.0));
  let wide = 0.5 * near + 0.25 * (sky_low_at(uv - along * 0.5) + sky_low_at(uv + along * 0.5));
  let l = luminance(wide);
  return select(wide, near, l < least || l > most); // (it reached past the edge's end)
}

// --- Land (2D, Herding): scenery along the bottom of the sky, drawn with it.
// The page paints it as masks, one layer to a channel: red the far hills,
// green what stands nearer, blue the roost. Each takes its colour from the
// sky behind it, darker the nearer it is, so it darkens with dusk and night.

@group(0) @binding(4) var land_mask: texture_2d<f32>;
@group(0) @binding(5) var land_sampler: sampler;

const LAND_FAR = 0.62; // of the sky's brightness, through the haze
const LAND_NEAR = 0.32;
const LAND_ROOST = 0.26;

@fragment
fn fs_land(in: SkyOut) -> @location(0) vec4f {
  let sky = sky_at(in.height);
  let uv = vec2f(in.ndc.x * 0.5 + 0.5, 0.5 - in.ndc.y * 0.5);
  var m = textureSample(land_mask, land_sampler, uv);
  // Migration: the scenery scrolls, the far hills slower than what is near.
  let far_m = textureSample(land_mask, land_sampler, uv + vec2f(p.lift.z, 0.0));
  let near_m = textureSample(land_mask, land_sampler, uv + vec2f(p.lift.w, 0.0));
  if (running()) {
    m = vec4f(far_m.r, near_m.g, near_m.b, 1.0);
  }
  // The hills take the low sky's colour, a little bluer with distance.
  let low = sky_at(0.0);
  let far = mix(low, look.sky_top.rgb, 0.35) * LAND_FAR;
  let near = mix(low, look.sky_top.rgb, 0.15) * LAND_NEAR;
  let roost = mix(low, look.sky_top.rgb, 0.1) * LAND_ROOST;
  var c = mix(sky, look.sky_top.rgb + 0.35, wind_streaks(in.ndc) * 0.6);
  c = mix(c, far, m.r);
  c = mix(c, near, m.g + in_the_sky(in.ndc) * (1.0 - m.g));
  c = mix(c, roost, m.b);
  return vec4f(c + dither(in.pos.xy), 1.0);
}

// How much of this point the things that move in the sky cover, drawn here
// where they are now (the land mask has what stands still): the turning blades
// of the wind turbines, exactly where they strike birds, with a hub over their
// roots (their masts are in the mask), and hot-air balloons, which drift.
const HUB = 0.09; // of the blade length
fn in_the_sky(ndc: vec2f) -> f32 {
  let at = vec2f(ndc.x * p.extent.x, ndc.y);
  let px = max(fwidth(at.y), 1e-5); // a pixel, in world units
  var cover = 0.0;
  for (var k = 0u; k < MAX_OBSTACLES; k++) {
    let o = p.obstacles[k];
    if (o.w > 0.5 && o.w < 1.5) {
      cover = max(cover, balloon(at - o.xy, o.z, px));
      continue;
    }
    if (running() && o.w > 1.5 && !is_turbine(o)) {
      // Migration: towers move with the scenery, so they are drawn here, not in the mask.
      let core = from_obstacle(at, o);
      cover = max(cover, 1.0 - smoothstep(core.z - px, core.z + px, length(core.xy)));
      continue;
    }
    if (!is_turbine(o)) {
      continue;
    }
    let blade = nearest_blade(at, o);
    cover = max(cover, 1.0 - smoothstep(blade.w - px, blade.w + px, length(blade.xy)));
    cover = max(cover, 1.0 - smoothstep(HUB * o.z - px, HUB * o.z + px, distance(at, o.xy)));
  }
  return cover;
}

// Faint streaks across the sky, carried along with the air, showing which way
// the wind blows and how hard: more and longer streaks, the stronger it is.
const STREAK_CELL = vec2f(0.5, 0.06); // world units, along the wind and across it
const STREAK_FULL = 0.15; // a wind this strong (world units a second) shows them all
fn wind_streaks(ndc: vec2f) -> f32 {
  let speed = length(p.wind.xy);
  if (speed < 1e-3) {
    return 0.0;
  }
  let at = vec2f(ndc.x * p.extent.x, ndc.y);
  let px = max(fwidth(at.y), 1e-5);
  let along = p.wind.xy / speed;
  let across = vec2f(-along.y, along.x);
  // In the frame of the moving air.
  let air = at - p.wind.zw;
  let w = vec2f(dot(air, along), dot(air, across));
  let row = floor(w.y / STREAK_CELL.y);
  // Each row of cells slides along by its own amount, so the streaks don't line up.
  let shift = fract(sin(row * 12.9898) * 43758.5453) * STREAK_CELL.x;
  let cell = floor((w.x + shift) / STREAK_CELL.x);
  let seed = fract(sin(dot(vec2f(cell, row), vec2f(127.1, 311.7))) * 43758.5453);
  let strength = clamp(speed / STREAK_FULL, 0.0, 1.0);
  if (seed > 0.35 * strength) {
    return 0.0;
  }
  // A thin line, part of the way along its cell, fading at both ends.
  let u = fract((w.x + shift) / STREAK_CELL.x);
  let len = mix(0.3, 0.8, strength);
  let t = u / len;
  if (t > 1.0) {
    return 0.0;
  }
  let v = abs(fract(w.y / STREAK_CELL.y) - 0.5) * STREAK_CELL.y;
  let line = 1.0 - smoothstep(px * 0.6, px * 1.8, v);
  return line * sin(3.14159 * t) * mix(0.5, 1.0, strength);
}

// A hot-air balloon at `at` from its middle, `r` its envelope's radius (all
// birds find solid): the envelope, narrowing under it to the burner, two
// ropes, and the basket hung below.
fn balloon(at: vec2f, r: f32, px: f32) -> f32 {
  let x = abs(at.x);
  let down = -at.y / r; // radii below the middle
  // The envelope, and its narrowing skirt, from where it leaves the circle down to the burner.
  var edge = length(at) - r;
  if (down > 0.59 && down < 1.35) {
    let t = (down - 0.59) / 0.76;
    edge = min(edge, x - r * (0.81 - 0.59 * t * t));
  }
  // The ropes, from the burner down to the basket.
  if (down > 1.3 && down < 1.65) {
    let t = (down - 1.35) / 0.27;
    edge = min(edge, abs(x - r * mix(0.2, 0.14, t)) - max(r * 0.02, px * 0.5));
  }
  // The basket.
  let box = abs(vec2f(x, (down - 1.72) * r)) - vec2f(r * 0.17, r * 0.12);
  edge = min(edge, max(box.x, box.y));
  return 1.0 - smoothstep(-px, px, edge);
}

// --- Glare: looking into the sun, as a camera lens sees it, added over
// everything: a starburst and a halo round the sun, and coloured ghosts of it
// along the line from the sun through the middle of the screen. ---

const GLARE = 0.9;
// Ghosts: where along the line (1 is the sun, 0 the middle), size (radians), colour.
const GHOSTS: array<vec4f, 5> = array<vec4f, 5>(
  vec4f(0.55, 0.025, 0.0, 0.0),
  vec4f(-0.25, 0.05, 1.0, 0.0),
  vec4f(-0.6, 0.08, 2.0, 0.0),
  vec4f(-0.85, 0.035, 0.0, 0.0),
  vec4f(-1.2, 0.11, 1.0, 0.0),
);
const GHOST_TINTS: array<vec3f, 3> = array<vec3f, 3>(
  vec3f(1.0, 0.45, 0.2),
  vec3f(1.0, 0.25, 0.12),
  vec3f(0.9, 0.6, 0.25),
);

fn luminance(c: vec3f) -> f32 {
  return dot(c, vec3f(0.3, 0.59, 0.11));
}

// The glare's one triangle, carrying how clear the way to the sun is: the
// same for every pixel, so worked out at its three corners, not at each pixel
// (the land toward the sun can be the mountains in full).
struct GlareOut {
  @builtin(position) pos: vec4f,
  @location(0) ndc: vec2f,
  @location(1) @interpolate(flat) clear: f32,
}

@vertex
fn vs_glare(@builtin(vertex_index) v: u32) -> GlareOut {
  let xy = vec2f(f32((v << 1u) & 2u), f32(v & 2u)) * 2.0 - 1.0;
  var out: GlareOut;
  out.pos = vec4f(xy, 0.0, 1.0);
  out.ndc = xy;
  out.clear = 0.0;
  if (look.sun.w > 0.5 && look.ray_x.w < 0.5 && look.light.w * GLARE >= 0.002) {
    let sun = look.sun.xyz;
    out.clear = smoothstep(0.6, 0.95, luminance(sky_toward(sun)) / max(luminance(eased(open_sky(sun, true))), 1e-4));
  }
  return out;
}

@fragment
fn fs_glare(in: GlareOut) -> @location(0) vec4f {
  let sun = look.sun.xyz;
  let rx = look.ray_x.xyz;
  let ry = look.ray_y.xyz;
  let fwd = look.ahead.xyz;
  let depth = dot(sun, fwd) / dot(fwd, fwd);
  if (look.sun.w < 0.5 || look.ray_x.w > 0.5 || depth < 0.05) {
    return vec4f(0.0);
  }
  // Where the sun is on the screen, and from it to this pixel in radians.
  let at = vec2f(dot(sun, rx) / dot(rx, rx), dot(sun, ry) / dot(ry, ry)) / depth;
  let scale = vec2f(length(rx), length(ry)) / length(fwd);
  let q = (in.ndc - at) * scale;
  let r = length(q);
  // How much of it you see: in the frame, and not set behind the land.
  let framed = smoothstep(1.25, 0.95, max(abs(at.x), abs(at.y)));
  if (look.light.w * framed * GLARE < 0.002) {
    return vec4f(0.0);
  }
  let clear = in.clear;
  let power = look.light.w * framed * clear * GLARE;
  if (power < 0.002) {
    return vec4f(0.0);
  }
  // The starburst: six long rays and six short ones between, and a halo.
  let a = atan2(q.y, q.x) + 0.3;
  let rays = pow(abs(cos(a * 3.0)), 80.0) * exp(-r * 5.0) + 0.5 * pow(abs(cos(a * 3.0 + 0.5236)), 160.0) * exp(-r * 9.0);
  let halo = exp(-r * 30.0) * 0.6 + exp(-r * 6.0) * 0.12;
  var c = look.light.rgb * (rays * 0.7 + halo);
  // The ghosts: soft discs, brighter at the rim.
  for (var i = 0; i < 5; i++) {
    let g = GHOSTS[i];
    let d = length((in.ndc - at * g.x) * scale) / g.y;
    let disc = smoothstep(1.0, 0.8, d) * (0.3 + 0.7 * d * d);
    c += GHOST_TINTS[i32(g.z)] * look.light.rgb * disc * 0.14;
  }
  return vec4f(c * power, 0.0);
}

// --- Rain (3D): streaks falling past the eye, slanted by the wind, drawn
// over everything in one pass. They hang on cylinders round the eye, along
// the way the rain falls (see fs_rain), one to a layer, the nearer layers' streaks bigger, fewer and faster; so turning
// the view turns them with the world. Each cylinder is RAIN_COLUMNS[k] cells
// round, so its cells meet where the way round starts again. ---

const RAIN_COLUMNS = array<f32, 3>(1500.0, 800.0, 360.0);
const RAIN_ROWS = array<f32, 3>(7.0, 8.0, 9.0); // a cell's height, in its widths
const RAIN_FALL = array<f32, 3>(30.0, 34.0, 38.0); // cells a second
const RAIN_WIDTH = array<f32, 3>(0.7, 1.0, 1.5); // pixels

@fragment
fn fs_rain(in: SkyOut) -> @location(0) vec4f {
  let rain = sky_rain();
  if (rain <= 0.0 || look.sun.w < 0.5) {
    return vec4f(0.0);
  }
  let d = normalize(look.ray_x.xyz * in.ndc.x + look.ray_y.xyz * in.ndc.y + look.ahead.xyz);
  // The rain falls along parallel lines, which seen in perspective all run
  // out of one point, where it comes from (up, and upwind as the wind blows
  // it), and into its opposite: looking into the wind the streaks spread out
  // from ahead and above; with the wind behind, they draw together below
  // ahead. Without wind the point is straight up. The streaks are drawn on a
  // cylinder round the line through it: lines along it are those lines.
  let lean = look.rain_lean.xy;
  let source = normalize(vec3f(-lean.x, 1.0, -lean.y));
  let round_z = normalize(vec3f(0.0, 0.0, 1.0) - source * source.z); // x and z, turned to lie across it
  let round_x = cross(source, round_z);
  let h = dot(d, source);
  let flat_len = max(sqrt(max(1.0 - h * h, 0.0)), 1e-4);
  // A pixel, in radians round the cylinder (worked out here, where every pixel still runs).
  let pixel = length(fwidth(d)) / flat_len;
  // Toward the point or away from it, the streaks would run together: they fade out.
  let upright = 1.0 - smoothstep(0.75, 0.92, abs(h));
  if (upright <= 0.0) {
    return vec4f(0.0);
  }
  let az = atan2(dot(d, round_x), dot(d, round_z));
  let rise = h / flat_len; // along the cylinder, in its radii
  let t = look.ray_y.w;
  var cover = 0.0;
  for (var k = 0; k < 3; k++) {
    let n = RAIN_COLUMNS[k];
    let per = n / 6.2831853; // cells to a radian
    let u = az * per;
    let v = rise * per / RAIN_ROWS[k] + t * RAIN_FALL[k] / RAIN_ROWS[k];
    let px = max(pixel * per, 1e-4); // a pixel, in cells across
    let col = floor(u);
    let row = floor(v);
    let wrapped = col - n * floor(col / n);
    let seed = hash2(vec2f(wrapped + f32(k) * 7919.0, row));
    if (seed > 0.5 * rain) {
      continue;
    }
    // A streak part of the way down its cell, fading at both ends.
    let x0 = 0.2 + 0.6 * hash1(seed * 91.7);
    let y0 = 0.6 * hash1(seed * 13.3);
    let y = (fract(v) - y0) / 0.4;
    if (y < 0.0 || y > 1.0) {
      continue;
    }
    let off = abs(fract(u) - x0) / px;
    let line = 1.0 - smoothstep(RAIN_WIDTH[k] * 0.5, RAIN_WIDTH[k] * 0.5 + 1.0, off);
    cover = max(cover, line * sin(3.14159 * y) * mix(0.5, 1.0, f32(k) / 2.0));
  }
  // Pale against the grey, as rain is, dimmer at night.
  let tone = mix(look.sky_horizon.rgb, vec3f(0.85, 0.88, 0.92), 0.35) * mix(0.55, 1.15, luminance(look.sky_horizon.rgb) * 1.6);
  return vec4f(tone, cover * 0.35 * mix(0.6, 1.0, rain) * upright);
}

// --- Snow (3D, in winter, in place of the rain): flakes that are really
// there, each at its own spot in a cube of air SNOW_BOX wide that repeats all
// through the world. So the near ones pass quicker than the far as the eye
// moves or turns. Each falls at its own speed and tumbles, and all are carried
// off by the wind (look.snow_drift, see Flock) and rolled about in its eddies.
// A flake is smeared along its way past the eye, so a gale drives streaks. ---

const SNOW_BOX = 1.6; // as in flock.ts
const SNOW_EXPOSURE = 0.012; // seconds a flake is smeared over

struct FlakeOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec2f, // across and along the flake, in its radii
  @location(1) @interpolate(flat) long: f32, // how far it is smeared, in its radii
  @location(2) @interpolate(flat) alpha: f32,
}

@vertex
fn vs_flake(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> FlakeOut {
  var out: FlakeOut;
  out.pos = vec4f(0.0, 0.0, 2.0, 1.0); // (not drawn)
  let n = f32(i);
  let a = hash1(n * 0.1031 + 0.17);
  let b = hash1(n * 0.0973 + 3.7);
  let c = hash1(n * 0.1193 + 8.3);
  let chance = hash1(n * 0.0877 + 5.1);
  let t = look.ray_y.w;
  // (A whole number of cubes every 1000 s, when t starts again.)
  let fall = SNOW_BOX * floor(45.0 + 70.0 * chance) / 1000.0;
  var q = vec3f(a, b, c) * SNOW_BOX + vec3f(look.snow_drift.x, -fall * t, look.snow_drift.y);
  // Eddies, which neighbours share, and each flake's own flutter.
  let k = 6.2831853 / SNOW_BOX;
  let gusty = look.snow_drift.z; // 0 still air to 1 a gale
  q += (0.02 + 0.07 * gusty) * sin(k * 2.0 * q.yzx + t * vec3f(1.3, 0.9, 1.1));
  q += 0.012 * sin(t * (2.0 + 3.0 * vec3f(b, c, a)) + 6.2831853 * vec3f(c, a, b));
  // The copy of it nearest the eye.
  let rel = (fract((q - p.eye) / SNOW_BOX + 0.5) - 0.5) * SNOW_BOX;
  let far = length(rel);
  let head = p.view_proj * vec4f(p.eye + rel, 1.0);
  if (head.w < 0.03 || far > 0.5 * SNOW_BOX) {
    return out;
  }
  let velocity = look.snow_blow.xyz + vec3f(0.0, -fall, 0.0);
  let tail = p.view_proj * vec4f(p.eye + rel - velocity * SNOW_EXPOSURE, 1.0);
  if (tail.w < 0.03) {
    return out;
  }
  let half_screen = 0.5 * vec2f(look.detail.z * p.view_proj[1][1] / max(length(vec3f(p.view_proj[0][0], p.view_proj[1][0], p.view_proj[2][0])), 1e-4), look.detail.z);
  let start = head.xy / head.w * half_screen; // pixels
  var way = tail.xy / tail.w * half_screen - start;
  let length_px = min(length(way), 0.04 * look.detail.z);
  way = select(vec2f(0.0, 1.0), normalize(way), length_px > 0.01);
  // Its radius, in pixels; one too small to see is drawn fainter instead.
  let radius = (0.0012 + 0.002 * b * b) * p.view_proj[1][1] / head.w * half_screen.y;
  let drawn = clamp(radius, 1.0, 0.007 * look.detail.z);
  let long = length_px / drawn;
  let corner = vec2f(select(-1.0, 1.0, (v & 1u) == 1u), select(-1.0, 1.0, v == 2u || v == 4u || v == 5u));
  let along = select(-1.0, long + 1.0, corner.y > 0.0);
  let px = start + drawn * (way * along + vec2f(-way.y, way.x) * corner.x);
  out.pos = vec4f(px / half_screen, 0.0, 1.0);
  out.at = vec2f(corner.x, along);
  out.long = long;
  // Fading where it leaves the cube and right at the eye; thinner the more it is smeared.
  out.alpha = smoothstep(0.5 * SNOW_BOX, 0.3 * SNOW_BOX, far) * smoothstep(0.04, 0.12, head.w)
    * min(radius, 1.0) * mix(0.6, 0.95, c) / sqrt(1.0 + 0.35 * long);
  return out;
}

@fragment
fn fs_flake(in: FlakeOut) -> @location(0) vec4f {
  let off = length(vec2f(in.at.x, in.at.y - clamp(in.at.y, 0.0, in.long)));
  let white = mix(look.sky_horizon.rgb, vec3f(0.95, 0.96, 1.0), 0.6) * mix(0.45, 1.15, min(luminance(look.sky_horizon.rgb) * 1.6, 1.0));
  return vec4f(white, smoothstep(1.0, 0.0, off) * in.alpha);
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
  // A bird of prey (see hawk_vertex): where on it, in its own units, for its
  // feathers: x, y and z, and where on its part (HawkVertex.at); which part.
  @location(7) local: vec4f,
  @location(8) @interpolate(flat) part: u32,
  @location(9) @interpolate(flat) drake: f32, // 1 for an eider drake (see vs_species)
}

const BIRD_VERTICES = 150u + 51u; // seen from above, then its body from the side

// The plain bird (see bird-shape.ts): first seen from above, (x, y, shade), then
// its body from the side, (x, z, shade).
@group(0) @binding(40) var<uniform> bird_shape: array<vec4f, BIRD_VERTICES>;
const FROM_ABOVE = 150u; // how many vertices are of the bird from above

const WING_ROOT = 0.10; // wings turn about the line this far either side of the body

// A bird of prey as a solid (see raptor-mesh.ts), in the same units as bird_shape,
// with each point's outward normal: a hawk, its long broad wings ending in five
// splayed fingers, a heavy body and a broad fanned tail; a falcon, slimmer,
// its long wings narrowing to a point; a goshawk, its wings short and its tail
// long; a hobby, a small slim falcon with a swift's narrow wings; or a merlin,
// the smallest, compact, its wings short and pointed. Feathered in fs_predator.
struct HawkVertex {
  pos: vec3f,
  at: f32, // where on its part: across a wing (0 at its leading edge), along a finger or the tail
  normal: vec3f,
  part: f32, // HAWK_BODY, HAWK_WING, HAWK_FINGER, HAWK_TAIL or HAWK_LEG, plus RAPTOR_PARTS times its kind
}
const HAWK_BODY = 0u;
const HAWK_WING = 1u;
const HAWK_FINGER = 2u;
const HAWK_TAIL = 3u;
const HAWK_LEG = 4u; // built reaching straight down from its hip (see legs in raptor-mesh.ts)
@group(0) @binding(6) var<storage, read> hawk: array<HawkVertex>; // each kind's shape, one after another (Raptor.first)
const RAPTOR_PARTS = 5u; // parts to a kind of bird: part / RAPTOR_PARTS is its kind
// Striking, it brakes: its body pitches up STRIKE_PITCH radians, its wings,
// unfolded, are thrown up to STRIKE_RAISE and forward, cupped; its tail fans
// STRIKE_FAN wider and bends down by STRIKE_TAIL_DIP; its legs reach out
// before its chest.
const STRIKE_RAISE = 0.85;
const STRIKE_FAN = 0.3;
const STRIKE_TAIL_DIP = 0.35;
const STRIKE_SECONDS = 0.3; // how long before it hits it begins
// Its wings folded to stoop (see hawk_vertex): swung back about FOLD_PIVOT
// (x, the middle of the wing where it meets the body) by FOLD_SWING radians,
// past square so their tips meet behind its tail, easing in from the root,
// FOLD_SHORTEN shorter and FOLD_NARROW narrower; its tail Raptor.tail_close narrower
// at its end, its feathers stacked to a point, but only TAIL_CLOSE_ROOT where
// it leaves the body.
const FOLD_PIVOT = 0.08;
const FOLD_SWING = 1.64;
const FOLD_SHORTEN = 0.12;
const FOLD_NARROW = 0.65;
const TAIL_CLOSE_ROOT = 0.15;
// A hawk's wings as they bear it: arched, rising from the shoulder by
// Raptor.wing_arch at the wrist and level over the hand (its fingers bend up from
// there, see raptor-mesh.ts). ARCH_SPAN is how far out the arch comes down.
const ARCH_SPAN = 1.25;

// A bird taken is dead: gripped by the middle, it goes limp, 0 to 1, its wings
// hanging half open below it, one further than the other, its head and tail
// lolling down, and swings a little as it is carried. Told to bird_vertex and
// species_vertex as a wing beat's strength (see wing_beat) below 0.
fn limp(alarm: f32) -> f32 {
  return smoothstep(0.0, 0.25, (1.0 - alarm) * CARRY) * 0.999 + 0.001;
}
const LIMP_FOLD = 0.55; // how far its wings are folded, of a dive's
const LIMP_WING = 1.2; // radians they hang below level
const LIMP_HEAD = 1.25; // radians its head lolls down
const LIMP_TAIL = 0.7; // and its tail
const LIMP_PITCH = 0.3; // radians it lies head down
const LIMP_ROLL = 0.4; // and over to one side
fn limp_wing(left: f32, out: f32) -> f32 {
  return -(LIMP_WING + 0.2 * left + 0.25 * out + 0.08 * sin(p.time * 9.0 + left));
}
// Its body's bend at `x` along it, radians nose down (tail down behind).
fn limp_bend(x: f32) -> f32 {
  return LIMP_HEAD * smoothstep(0.1, 0.38, x) - LIMP_TAIL * smoothstep(0.08, 0.4, -x);
}
// A point of its body bent so, about where the bend begins.
fn limp_body(q: vec3f, by: f32) -> vec3f {
  let a = limp_bend(q.x) * by;
  let bend = clamp(q.x, -0.08, 0.1);
  let x = q.x - bend;
  return vec3f(bend + x * cos(a) + q.z * sin(a), q.y, q.z * cos(a) - x * sin(a));
}
// And the whole of it as it lies in the claws.
fn limp_lie(q: vec3f, by: f32) -> vec3f {
  let a = (LIMP_PITCH + 0.07 * sin(p.time * 6.0)) * by;
  let r = (LIMP_ROLL + 0.1 * sin(p.time * 4.3)) * by;
  let t = vec3f(q.x * cos(a) + q.z * sin(a), q.y, q.z * cos(a) - q.x * sin(a));
  return vec3f(t.x, t.y * cos(r) - t.z * sin(r), t.y * sin(r) + t.z * cos(r));
}

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VOut {
  let b = bird_at(i);
  var w = wing_beat(b.vel, b.phase, i, p.time, p.extent.z > 0.0);
  if (is_taken(b.phase)) {
    w.z = -limp(b.alarm);
  } else if (is_landed(b.phase)) {
    w.z = 0.0; // on the ground its wings are still
  }
  let leader = running() && p.run.x > 1.5 && p.run.x < 2.5 && i == 0u;
  var size = p.size * tag_size(b.phase, b.alarm) * land_size(b.pos, b.phase);
  if (leader) {
    size = p.size * LEADER_SIZE;
  }
  var out: VOut;
  let s = bird_shape[v].xyz;
  if (v < FROM_ABOVE) {
    out = bird_vertex(s, 0.0, false, WING_ROOT, b.pos, b.vel, w, size);
  } else {
    out = bird_vertex(vec3f(s.x, 0.0, s.z), s.y, true, WING_ROOT, b.pos, b.vel, w, size);
  }
  out.alarm = shown_alarm(b.phase, b.alarm);
  if (leader) {
    out.alarm = -2.0;
  }
  // (One on the ground is not painted pale: see vs_species.)
  if (p.extent.z > 0.0 && is_landed(b.phase)) {
    out.view.y = 0.0;
  }
  return out;
}

// Birds of prey, in their own shape. Those not hunting are not drawn.
@vertex
fn vs_predator(@builtin(vertex_index) v: u32, @builtin(instance_index) k: u32) -> VOut {
  // Its kind's shape; past the end of it, a vertex is not drawn.
  let bird = raptor_of(predator_at(min(k, MAX_PREDATORS - 1u)).kind);
  if (v >= bird.vertices || k >= p.predators || (k == 0u && (u32(look.eye_sea.w) & 1u) != 0u) || (u32(look.eye_sea.w) >> 2u) == k + 1u) {
    var out: VOut;
    out.pos = vec4f(2.0, 2.0, 2.0, 1.0); // off screen, and every vertex the same
    return out;
  }
  let h = predator_at(k);
  let size = p.predator_size * bird.size;
  var w = wing_beat(h.vel, h.phase, k + 7919u, p.time, p.extent.z > 0.0);
  w.z = raptor_flapping(h, k);
  // How far it has thrown its feet forward to strike, 0 to 1: it stoops with
  // its wings folded until a split second before it hits (as in flock.wgsl,
  // at 1.5 of its lengths), then flings them open and its feet forward.
  var strike = 0.0;
  let since = p.time - h.caught;
  let holding = h.caught > 0.0 && since >= 0.0 && since < CARRY;
  var carries = false;
  if (k == 0u && p.player.x > 0.0) {
    var told = bitcast<f32>(h.prey); // the player's, as falcon3d.ts has it
    carries = told > 15.0; // a fish (20 more)
    told -= select(0.0, 20.0, carries);
    strike = clamp(select(told, told - 10.0, told > 5.0), 0.0, 1.0);
  } else if (holding) {
    strike = holds_out(1.0 - since / CARRY); // the bird in them
  } else if (h.state == ATTACKING && p.count > 0u) {
    let gap = distance(bird_at(h.prey % p.count).pos, h.pos) - 1.5 * size;
    let seconds = gap / max(length(h.vel), 1e-6); // till it hits
    strike = smoothstep(STRIKE_SECONDS, 0.05, seconds);
  }
  let flung = strike * select(1.0, wings_up(since), holding);
  let stroke = raptor_beat(bird, raptor_work(h, k)).xy;
  // At a hare the player's bird beats right through its strike, before the catch and after.
  let through = k == 0u && p.player.x > 0.0 && p.quarry > 0.0;
  return hawk_vertex(hawk_at(bird.first + v), bird, h.pos, h.vel, w, stroke, size, h.bank, h.fold, strike, flung, select(select(0.0, grips(since), holding), 1.0, carries), through);
}

// A bird's frame flying along `vel`: forward, its left and its up. A bird's
// left is level with the ground. Flying straight up or down it has none, so
// near vertical it eases over to a fixed sideways axis rather than spinning
// about as the level one swings round.
fn bird_frame(vel: vec3f) -> mat3x3f {
  let dir = normalize(vel);
  let level = cross(p.up, dir);
  let fallback = normalize(cross(vec3f(0.0, 0.0, 1.0), dir) + vec3f(0.0, 0.0, 1e-4));
  let side = normalize(mix(fallback, normalize(level + vec3f(1e-6)), smoothstep(0.05, 0.3, length(level))));
  return mat3x3f(dir, side, cross(dir, side));
}

// How far a beating wing is raised at `out` from the bird's middle, as the angle
// at its root, in radians: at its tip, between those of `stroke`. The arm swings
// less than the hand, which follows a little behind it, so the wing bends down at
// the bottom of the beat and trails on the way up, as in photographs.
const WING_ARM = 0.65; // the arm's share of the tip's swing
const WING_LAG = 0.45; // how far behind the root the tip is, radians of the beat
const WING_BENDS = vec2f(0.2, 1.4); // it bends from here to here, out from the bird's middle
const WRIST = 0.4; // from its root
const WRIST_BACK = 0.35; // how far back its hand goes on the way up, of its length
const WRIST_IN = 0.2; // and how far in
const TAIL_GLIDES = 0.2; // gliding, its tail is as closed as with its wings folded this far
fn wing_raised(out: f32, w: vec3f, stroke: vec2f) -> f32 {
  let along = smoothstep(WING_BENDS.x, WING_BENDS.y, out);
  let lag = WING_LAG * along;
  let beat = w.x * cos(lag) - w.y * sin(lag);
  return mix(stroke.y, stroke.x, 0.5 + 0.5 * beat) * mix(WING_ARM, 1.0, along);
}

// A point `m` of a bird of prey of kind `bird` at `pos` flying along `vel`, its wings at `w`
// (see wing_beat), `size` long. Its wings beat between the angles of `stroke`,
// top and bottom (see raptor_beat), bending along their length (see
// wing_raised), their thickness and their normals with them.
fn hawk_vertex(shape: HawkVertex, bird: Raptor, pos: vec3f, vel: vec3f, w: vec3f, stroke: vec2f, size: f32, bank: f32, fold: f32, strike: f32, flung: f32, grip: f32, through: bool) -> VOut {
  var m = shape;
  let piece_of = u32(m.part + 0.5) % RAPTOR_PARTS;
  if (piece_of == HAWK_LEG) {
    // Its legs swing about its hip, from back under its tail to forward and
    // down, growing out of its belly feathers as they come: tucked away, they
    // shrink into its hip, inside its body, and are not seen. Carrying a
    // bird, they hang down with their feet together on it.
    let hip = bird.hip;
    let out = leg_out(strike, grip);
    let a = leg_angle(strike, grip);
    let ca = cos(a);
    let sa = sin(a);
    let l = m.pos * out;
    if (m.at < 0.0) {
      // Its feet as they lie tucked up (see tuckedFeet in raptor-mesh.ts):
      // drawn into its belly as its legs come out.
      m.pos = mix(m.pos, vec3f(hip.x, m.pos.y, hip.y + 0.03), out);
    } else {
      m.pos = vec3f(hip.x + l.x * ca - l.z * sa, m.pos.y * (1.0 - 0.65 * grip * smoothstep(0.0, 0.3, -m.pos.z)), hip.y + l.x * sa + l.z * ca);
      m.normal = vec3f(m.normal.x * ca - m.normal.z * sa, m.normal.y, m.normal.x * sa + m.normal.z * ca);
    }
  }
  // Banked into a turn: rolled about its line of flight (see bank_into).
  let level = bird_frame(vel);
  let frame = mat3x3f(level[0], level[1] * cos(bank) - level[2] * sin(bank), level[2] * cos(bank) + level[1] * sin(bank));
  let is3d = p.extent.z > 0.0;
  // Its wings fold back as steep dives do, and in an attack dive (see fold),
  // and open again to brake as it strikes.
  let tuck = max(dive(vel, is3d), fold) * (1.0 - strike);
  // Soaring, its wings and tail are spread as wide as they are built; gliding
  // or beating its wings, its tail is partly closed. In 2D they stay spread.
  let spread = select(1.0, clamp(-fold, 0.0, 1.0), is3d);
  let brake = smoothstep(0.0, 0.6, flung); // its wings let go before its feet do
  let part = u32(m.part + 0.5);
  let piece = part % RAPTOR_PARTS;
  let left = select(-1.0, 1.0, m.pos.y >= 0.0);
  // Gathering speed, its tail soon closes from a fan to a narrow wedge.
  let closing = mix(TAIL_CLOSE_ROOT, bird.tail_close, smoothstep(0.0, 0.8, m.at)) * (1.0 - pow(1.0 - max(tuck, TAIL_GLIDES * (1.0 - spread) * (1.0 - brake)), 2.5));
  let out_from = abs(m.pos.y) * select(1.0, (1.0 - closing) * (1.0 + STRIKE_FAN * brake), piece == HAWK_TAIL);
  let root = bird.wing_root;
  let beats = select(0.0, 1.0, piece == HAWK_WING || piece == HAWK_FINGER);
  let from_root = max(out_from - root, 0.0) * beats;
  // Stooping, it folds its wings in close along its sides, their tips back
  // past its tail, a dart: each wing swings back about its shoulder,
  // shortening as its hand folds and narrowing as its feathers stack.
  let swing = FOLD_SWING * tuck * beats * smoothstep(0.0, 0.2, from_root);
  let span = from_root * (1.0 - FOLD_SHORTEN * tuck);
  let chord = (m.pos.x - FOLD_PIVOT) * (1.0 - FOLD_NARROW * tuck * beats);
  let folded_x = FOLD_PIVOT + chord * cos(swing) - span * sin(swing);
  let reach = chord * sin(swing) + span * cos(swing); // out from its root, now
  let flap = wing_raised(out_from, w, stroke);
  let raised = select(brake, 0.0, through); // how far its wings are held up, braking
  let beating = w.z * (1.0 - raised);
  // Its thickness turns with the wing, eased in past the root so the wing
  // does not crease where it meets the body. Folded, its wings lie close to
  // its sides and do not beat.
  // Gliding or soaring, held as its kind holds them; folded, raised a little in a
  // shallow V; braking, thrown up high, the hand cupped higher still.
  let angle = mix(mix(mix(mix(bird.glide, bird.soar, spread), 0.18, tuck), flap, beating * (1.0 - tuck)), STRIKE_RAISE * (0.85 + 0.25 * smoothstep(0.4, 1.2, out_from)), raised);
  // The arch of a hawk's wing, gliding, soaring or beating, and its slope there; folded
  // or braking, none.
  let arched = 4.0 * mix(mix(bird.wing_arch, bird.soar_arch, spread), bird.wing_arch, beating) * beats * (1.0 - tuck) * (1.0 - brake);
  let at_span = from_root / ARCH_SPAN;
  let arch = arched * at_span * (1.0 - at_span);
  let slope = arched * (1.0 - 2.0 * at_span) / ARCH_SPAN;
  // Bending, it slopes more than the line to it from its root does.
  let bend = (wing_raised(out_from + 0.02, w, stroke) - flap) / 0.02 * beating * (1.0 - tuck);
  let turn = (angle + atan(reach * bend) + atan(slope)) * smoothstep(0.0, 0.08, from_root);
  let c = cos(turn);
  let s = sin(turn);
  // A little forward on the way down; braking, swept well forward. On the way
  // up it bends its wrist, drawing its hand in and back; and gliding, less.
  let bent = mix(bird.drawn * (1.0 - spread) * (1.0 - brake), max(w.y, 0.0), beating);
  let hand = max(from_root - WRIST, 0.0) * bent * (1.0 - tuck);
  let sweep = -from_root * 0.1 * w.y * beating * (1.0 - tuck) + from_root * 0.3 * brake - hand * WRIST_BACK;
  let drawn = reach - hand * WRIST_IN;
  // Out to its root as built, and from there turned; its body and tail, which
  // do not turn, as built all the way.
  let along = select(out_from, min(out_from, root), beats > 0.0) + drawn * cos(angle) - m.pos.z * s;
  let height = drawn * sin(angle) + arch + m.pos.z * c;
  var local = vec3f(select(m.pos.x, folded_x, beats > 0.0) + sweep, left * along, height);
  // Braking, its tail bends down behind it, and the coverts over its base, at
  // the end of its body, with it.
  if (piece == HAWK_TAIL || piece == HAWK_BODY) {
    let behind = max(-(m.pos.x + 0.2), 0.0);
    local.z -= behind * STRIKE_TAIL_DIP * brake;
  }
  // Its normal turns with it: swung back, then outward along the span, and up.
  let n_x = m.normal.x * cos(swing) - left * m.normal.y * sin(swing);
  let n_out = m.normal.x * sin(swing) + left * m.normal.y * cos(swing);
  var normal = vec3f(n_x, left * (n_out * c - m.normal.z * s), n_out * s + m.normal.z * c);
  // Braking, its body pitches up, head high, about its middle.
  let pitch = STRIKE_PITCH * brake;
  let cp = cos(pitch);
  let sp = sin(pitch);
  local = vec3f(local.x * cp - local.z * sp, local.y, local.x * sp + local.z * cp) * size;
  normal = vec3f(normal.x * cp - normal.z * sp, normal.y, normal.x * sp + normal.z * cp);
  var scale = 1.0;
  if (!is3d) {
    scale = 1.0 + 0.12 * w.x * w.z; // as bird_vertex
  }
  let world = pos + frame * local * scale;

  var out: VOut;
  out.pos = p.view_proj * vec4f(world, 1.0);
  out.height = out.pos.y / out.pos.w * 0.5 + 0.5;
  out.shade = 1.0;
  out.fog = p.fog * smoothstep(p.fog_start, p.fog_end, distance(world, p.eye));
  out.alarm = 0.0;
  out.local = vec4f(m.pos, m.at);
  out.part = part;
  if (is3d) {
    // Its back is dark and its belly paler (see fs_predator); the side of it
    // turned to the sun is lit, and with the sun behind, light shines through
    // its wings.
    out.shade = smoothstep(-0.5, 0.4, normal.z);
    let n = normalize(frame * normal);
    let to_eye = normalize(p.eye - world);
    let sun = look.sun.xyz;
    let strength = look.light.w;
    out.view = world - p.eye;
    out.lit = max(dot(n, sun), 0.0) * strength;
    let behind = max(-dot(to_eye, sun), 0.0);
    out.through = pow(behind, 4.0) * max(-dot(n, sun), 0.0) * strength * select(0.0, 1.0, from_root > 0.0);
  }
  return out;
}

const PLAIN_STROKE = vec2f(0.66, -1.01); // the plain bird's: a starling's, 38 degrees up and 58 down
// The top and bottom of a flock bird's wing beat as drawn: further in 2D (see
// p.flap), but never past straight down.
fn beat_stroke(stroke: vec2f) -> vec2f {
  return clamp(stroke * p.flap, vec2f(-1.45), vec2f(1.45));
}

// A vertex of a bird at `pos` flying along `vel`, its wings at `w` (see
// wing_beat), `size` long. `shape` is the vertex seen from above (x forward, y
// to its left, z its shade); its wings turn about lines `root` either side of
// its middle, beating as a starling's do. `height` raises it above the wings'
// plane, for its body seen from the side (`profile`).
fn bird_vertex(shape: vec3f, height: f32, profile: bool, root: f32, pos: vec3f, vel: vec3f, wings: vec3f, size: f32) -> VOut {
  let w = vec3f(wings.xy, max(wings.z, 0.0));
  let frame = bird_frame(vel);
  let dir = frame[0];
  let side = frame[1];
  let up = frame[2];
  let is3d = p.extent.z > 0.0;

  // Wing beats: each wing turns about its root, the outer wing further, and
  // further below level than above it, as real birds' do. Seen from below (2D)
  // the lowered wings fold almost out of sight, so the span snaps between full
  // and narrow; in 3D the wings rise and fall. A
  // gliding bird holds them out, slightly raised; a diving one tucks them in,
  // swept back along its body.
  let dead = max(-wings.z, 0.0);
  let tuck = select(dive(vel, is3d), LIMP_FOLD, dead > 0.0);
  let reach = max(abs(shape.y) - root, 0.0) * (1.0 - 0.6 * tuck);
  let flap = wing_raised(abs(shape.y) * 1.25, w, beat_stroke(PLAIN_STROKE));
  let angle = mix(mix(mix(0.12, 0.3, tuck), flap, w.z), limp_wing(sign(shape.y), abs(shape.y)), dead);
  let sweep = -reach * (0.1 * w.y * w.z + 0.9 * tuck); // a little forward on the way down; back in a dive
  let span = sign(shape.y) * (min(abs(shape.y), root) + reach * cos(angle));
  var local = vec3f(shape.x + sweep, span, reach * sin(angle) + height);
  if (dead > 0.0) {
    if (reach == 0.0) {
      local = limp_body(local, dead);
    }
    local = limp_lie(local, dead);
  }
  local *= size;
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

const BACK = vec3f(0.2, 0.17, 0.145); // a dark bird's back in daylight
// How far a bird seen below the horizon is painted pale in Falcon 3D, 0 to 1 (see fs). Pale stands out from dark
// water, woods and fields, but is lost against sunlit sandstone: over the canyon, birds keep their own
// dark colours by day, and pale only as the sun goes down and the rock darkens.
fn paled(view: vec3f) -> f32 {
  if ((u32(look.eye_sea.w) & 2u) == 0u) {
    return 0.0;
  }
  // (Over quickly, and only when the sun is low: half way they are as grey as the rock.)
  let sunny = horizon() == NOTHING && look.ray_x.w < 0.5;
  let bright = select(0.0, smoothstep(0.15, 0.22, look.sun.y), sunny);
  return smoothstep(0.0, -0.06, normalize(view).y) * (1.0 - bright);
}

const TAG_GOLD = vec3f(1.0, 0.8, 0.3);
const LEADER_COLOUR = vec3f(1.0, 0.35, 0.2); // Migration's lead bird
const LEADER_SIZE = 2.2; // times a bird

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // The head is the bird colour; the tail fades a little toward the sky, and
  // distant birds (in 3D) fade into the sky behind them.
  let tail = mix(look.bird.rgb, look.sky_horizon.rgb, 0.25);
  var colour = mix(tail, look.bird.rgb, in.shade);
  // Alarmed, a bird banks and shows its darker side: a wave of panic runs
  // dark through the flock.
  colour = sunlit(colour, max(look.bird.rgb * 2.2, look.bird.rgb + 0.08), in);
  // From above, by day, its back is a dark grey-brown lit by the whole sky and the
  // sun; from below, against the sky, it stays dark.
  if (look.sun.w > 0.5 && look.ray_x.w < 0.5) {
    let above = smoothstep(0.02, -0.25, normalize(in.view).y) * day_sun();
    let back = BACK * (vec3f(dot(mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.4), vec3f(0.33))) + look.light.rgb * 1.1 * in.lit);
    colour = mix(colour, back * mix(1.25, 1.0, in.shade), 0.85 * above);
  }
  // Falcon 3D looks down on the flock, whose backs, dark at sunset, would be
  // lost against the dark sea: seen below the horizon, a bird's back catches
  // the pale light of the sky, as a gull's does, and stands out from the water (but see paled).
  let below = paled(in.view);
  if (below > 0.0) {
    let pale = max(look.sky_horizon.rgb * 1.15, vec3f(0.62, 0.58, 0.55));
    colour = mix(colour, pale * mix(0.7, 1.0, in.shade), 0.8 * below);
  }
  colour *= 1.0 - 0.45 * smoothstep(0.0, 0.6, in.alarm);
  // Caught by the falcon (Falcon): marked out in gold.
  if (in.alarm < -1.5) {
    colour = LEADER_COLOUR * mix(0.75, 1.0, in.shade);
  } else if (in.alarm < -0.5) {
    colour = TAG_GOLD * mix(0.8, 1.0, in.shade);
  }
  return fogged(colour, in);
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

// The birds of prey, each painted from photographs of real ones. Their feathers
// are drawn from where on it a point is (in.local), so they stay put as it
// beats its wings, and fade to their mean colour when too small to see,
// rather than shimmer. At night, when the flock is pale in the moonlight, it
// is lit a little too, or it would be lost in the dark sky. In 3D its belly
// shows as it banks (in.shade, 0 underneath, 1 on top); in 2D its back.
//
// The hawk is a red-shouldered hawk (Buteo lineatus), an adult, its colours
// sampled from the photographs: above, its flight feathers and tail are black,
// checked and banded white, its shoulders rusty red, its back brown with paler
// edges; beneath, it is rusty orange, finely streaked on its breast and barred
// buff down its belly, its wing linings rusty too, and its flight feathers
// grey, closely checked, with a broad black edge, and a pale window across the
// base of its fingers.
const HAWK_BLACK = vec3f(0.15, 0.14, 0.13); // its flight feathers and tail above
const HAWK_WHITE = vec3f(0.92, 0.9, 0.87); // the marks on them
const HAWK_RUFOUS = vec3f(0.5, 0.27, 0.16); // its shoulders
const HAWK_BACK = vec3f(0.4, 0.31, 0.245); // its back
const HAWK_BREAST = vec3f(0.68, 0.42, 0.235); // beneath
const HAWK_BUFF = vec3f(0.87, 0.75, 0.6); // the pale bars of its belly
const HAWK_STREAK = vec3f(0.19, 0.12, 0.08); // the shafts on its breast, and the streaks of its head
const HAWK_LINING = vec3f(0.6, 0.37, 0.2); // beneath its wings, in front
const HAWK_LINING_BAR = vec3f(0.34, 0.19, 0.11);
const HAWK_GREY = vec3f(0.66, 0.63, 0.6); // its flight feathers beneath
const HAWK_CHECK = vec3f(0.29, 0.27, 0.26); // and their bars
const HAWK_TAWNY = vec3f(0.72, 0.52, 0.36); // its head
const HAWK_BEAK = vec3f(0.15, 0.15, 0.17);
const HAWK_CERE = vec3f(0.78, 0.62, 0.2); // the bare yellow skin at its beak, and its legs

fn hawk_hash(c: vec2f) -> f32 {
  return fract(sin(dot(c, vec2f(127.1, 311.7))) * 43758.5453);
}

// Rows of small overlapping feathers, like scales: `along` rises one row at a
// time toward its tail, `across` one feather at a time. Gives the dark edge
// between feathers, a spot near a feather's tip (on some feathers, at random,
// as many as `spots`, 0 to 1), and how near its shaft.
fn scales(along: f32, across: f32, spots: f32) -> vec3f {
  let row = floor(along);
  let shifted = across + 0.5 * row;
  let fa = fract(along);
  let fb = fract(shifted) * 2.0 - 1.0;
  let tip = fa + 0.45 * fb * fb;
  let edge = smoothstep(0.86, 0.98, tip);
  let has = step(hawk_hash(vec2f(row, floor(shifted))), spots);
  let spot = has * (1.0 - smoothstep(0.16, 0.26, length(vec2f((fa - 0.62) * 1.6, fb * 0.9))));
  let shaft = (1.0 - smoothstep(0.0, 0.16, abs(fb))) * (1.0 - fa);
  return vec3f(edge, spot, shaft);
}

// Dark drops scattered over pale feathers, as beneath a hawk: one to each
// cell, `along` rising toward its tail and `across` round it, `cover` of
// the cells with one, each a teardrop pointed forward, jittered and
// varied in size about `big` (1 fills about half its cell's width). Far off, where `detail` is 0, their mean cover instead.
fn drops(along_in: f32, across_in: f32, cover: f32, big: f32, detail: f32) -> f32 {
  // Its rows wander, so they do not line up.
  let along = along_in + 0.35 * sin(across_in * 1.3 + 2.1 * sin(along_in * 0.37));
  let across = across_in + 0.3 * sin(along_in * 1.1 + 1.7 * sin(across_in * 0.53));
  let row = floor(along);
  let shifted = across + 0.5 * row + 0.37 * hawk_hash(vec2f(row, 1.9));
  let cell = vec2f(row, floor(shifted));
  // Patches more thickly spotted than others.
  let clump = sin(along_in * 0.71 + 1.3) * sin(across_in * 0.63 + 0.4) * 0.5 + 0.5;
  let has = step(hawk_hash(cell), cover * mix(0.65, 1.25, clump));
  let jitter = vec2f(hawk_hash(cell + 7.3), hawk_hash(cell + 13.1)) - 0.5;
  var u = fract(along) - 0.5 - 0.5 * jitter.x; // toward its tail
  var v = fract(shifted) - 0.5 - 0.5 * jitter.y;
  let tilt = (hawk_hash(cell + 5.9) - 0.5) * 0.9;
  let ut = u * cos(tilt) - v * sin(tilt);
  v = u * sin(tilt) + v * cos(tilt);
  u = ut;
  let size = (0.16 + 0.26 * hawk_hash(cell + 3.7)) * big;
  let length_of = size * (1.0 + 0.9 * hawk_hash(cell + 9.4)); // some drops, some streaks
  let width = size * mix(0.2, 0.62, smoothstep(-length_of, 0.5 * length_of, u)); // pointed forward, round behind
  let d = length(vec2f(u / length_of, v / width));
  let spot = has * (1.0 - smoothstep(0.8, 1.0, d));
  return mix(0.3 * cover * big * big, spot, detail);
}

// Long feathers side by side, `f` one feather apart: 1 in the dark gap
// between two, how near the shaft of one, and which feather.
fn quills(f: f32) -> vec3f {
  let fb = abs(fract(f) * 2.0 - 1.0);
  return vec3f(smoothstep(0.75, 0.97, fb), 1.0 - smoothstep(0.0, 0.12, fb), floor(f));
}

// Bars across a long feather, `n` to each unit of `t`, the feather's own `phase`
// apart from its neighbours': 1 on a bar, `width` of each, 0 to 1.
fn bars(t: f32, n: f32, phase: f32, width: f32) -> f32 {
  let b = abs(fract(t * n + phase) * 2.0 - 1.0);
  return smoothstep(1.0 - width - 0.12, 1.0 - width + 0.12, b);
}

// A bird of prey's colour at a point, seen from above and from beneath.
struct Plumage {
  above: vec3f,
  below: vec3f,
}

// Where the middle of the eye is on each (x and z), and the size of the head,
// as `face` in raptor-mesh.ts: the head is painted from the side, by how far
// forward (X) and up (Z) of its eye a point is, in that size.
const HAWK_FACE = vec3f(0.415, 0.03, 0.165);
const FALCON_FACE = vec3f(0.45, 0.03, 0.165);
const GOSHAWK_FACE = vec3f(0.333, 0.005, 0.165);
const HOBBY_FACE = vec3f(0.46, 0.02, 0.153);
const MERLIN_FACE = vec3f(0.45, 0.015, 0.172);
const SPARROWHAWK_FACE = vec3f(0.327, 0.025, 0.155);
const EAGLE_FACE = vec3f(0.365, 0.012, 0.137);
const OSPREY_FACE = vec3f(0.32, 0.015, 0.128);
const HARRIER_FACE = vec3f(0.402, 0.025, 0.12);
const SEA_EAGLE_FACE = vec3f(0.444, 0.012, 0.127);
const BALD_FACE = vec3f(0.4, 0.012, 0.133);
const LANNER_FACE = vec3f(0.45, 0.03, 0.158); // the gyrfalcon's and the saker's are the falcon's
const FACE_YELLOW = vec3f(0.86, 0.62, 0.07); // the cere, gape and lids

// Pointed feathers lying over one another like tiles, rows `u` apart, tips
// toward greater u, `v` across: how far along its feather a point is (0 at
// its root, 1 at its tip), how near its edge (1 on it), and which feather.
fn hackles(u: f32, v: f32) -> vec3f {
  let row = floor(u);
  let t = u - row;
  let shifted = v + 0.5 * (row % 2.0) + 0.15 * sin(row * 2.7);
  let a = abs(fract(shifted) - 0.5) * 2.0;
  let width = 1.0 - 0.9 * t * t;
  if (a < width) {
    return vec3f(0.35 + 0.65 * t, smoothstep(0.55, 1.0, a / width), hawk_hash(vec2f(row, floor(shifted))));
  }
  // Past its edge, the root of a feather of the next row, in its shadow.
  let next = v + 0.5 * ((row + 1.0) % 2.0) + 0.15 * sin((row + 1.0) * 2.7);
  return vec3f(0.35 * smoothstep(0.0, 0.5, a - width), 0.0, hawk_hash(vec2f(row + 1.0, floor(next))));
}

// 1 where `d` is under 0, softened over a pixel, `fine` wide.
fn within(d: f32, fine: f32) -> f32 {
  return 1.0 - smoothstep(-fine, fine, d);
}

// Soft blotches, 0 to 1, about 1 across.
fn blotch(at: vec2f) -> f32 {
  let i = floor(at);
  let f = smoothstep(vec2f(0.0), vec2f(1.0), at - i);
  return mix(mix(hawk_hash(i), hawk_hash(i + vec2f(1.0, 0.0)), f.x),
    mix(hawk_hash(i + vec2f(0.0, 1.0)), hawk_hash(i + vec2f(1.0, 1.0)), f.x), f.y);
}

// The yellow skin of its cere, waxy and uneven.
fn waxy(X: f32, Z: f32) -> vec3f {
  let b = blotch(vec2f(X, Z) * 13.0 + 7.0) * 0.6 + blotch(vec2f(X, Z) * 34.0) * 0.4;
  return mix(vec3f(0.74, 0.47, 0.05), vec3f(0.92, 0.73, 0.2), b);
}

// The eyeball, `t` from its middle to its lids, X and Z on it: a black pupil
// `pupil` wide in its iris, dark at its rim and shaded by its brow, with the
// sky's glint.
fn eyeball(t: f32, X: f32, Z: f32, iris: vec3f, pupil: f32, r: f32, fine: f32) -> vec3f {
  let soft = max(fine / r, 0.05);
  var c = iris * (1.0 - 0.75 * smoothstep(-0.1, 0.65, Z / r)) * (0.95 + 0.07 * sin(atan2(Z, X) * 31.0) + 0.25 * smoothstep(0.75, 0.45, t));
  c = mix(c, vec3f(0.02), smoothstep(0.82, 1.0, t));
  c = mix(c, vec3f(0.012), within(t - pupil, soft));
  let sky = within(length(vec2f(X - 0.22 * r, Z - 0.22 * r) / vec2f(0.42, 0.24) / r) - 1.0, max(soft, 0.35));
  c = mix(c, vec3f(0.3, 0.37, 0.46), 0.55 * sky);
  return mix(c, vec3f(1.0), within(length(vec2f(X - 0.32 * r, Z - 0.2 * r)) / r - 0.13, soft));
}

// A hawk's head: tawny, with long dark streaks lying back along its crown and
// down its nape, its cheek paler; a dark line behind its dark brown eye; grey
// bristles before it; a whitish chin between dark-streaked sides; a yellow cere
// and gape, and a small beak, blue-grey at its root and black at its hook.
fn hawk_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - HAWK_FACE.x) / HAWK_FACE.z;
  let Z = (q.z - HAWK_FACE.y) / HAWK_FACE.z;
  let fine = max(pixel / HAWK_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(vec3f(0.27, 0.235, 0.17), vec3f(0.06, 0.05, 0.045), smoothstep(-0.12, 0.0, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.3, 0.21, 0.165), 0.52, 0.128, fine);
  }
  let form = mix(0.7, 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 31.7, q.y > 0.0); // its two sides are not alike
  // Its feathers lie back along its head, and down toward its throat: `flow`
  // is across them, the same all along one.
  // The turn is slow, or the two would cancel out on its neck and a streak swell there.
  let flow = 0.45 * ang - 0.2 * max(X, -1.0) * smoothstep(0.6, -1.2, ang);
  let strand = blotch(vec2f(X * 5.0 + own_side, flow * 52.0)) - 0.5;
  let hair = blotch(vec2f(X * 13.0 + 3.0, flow * 150.0)) - 0.5;
  let h = hackles(15.0 * log(1.0 + 1.0 * back), ang * 17.0);
  let feather = mix(1.0, (0.92 + 0.11 * h.x) * (0.94 + 0.12 * h.z), detail);

  // Tawny, warmer over its eye, paler on its cheek.
  let cheek = 1.0 - smoothstep(0.5, 1.15, length(vec2f((X + 0.02) / 0.34, (Z + 0.24) / 0.15)) + 0.5 * strand);
  let warm = smoothstep(0.1, 0.3, Z) * smoothstep(0.35, -0.3, X);
  var ground = mix(HAWK_TAWNY, vec3f(0.74, 0.49, 0.3), 0.6 * warm);
  ground = mix(ground, vec3f(0.8, 0.68, 0.55), 0.75 * cheek);
  // Its forehead and the top of its crown greyer.
  ground = mix(ground, vec3f(0.47, 0.39, 0.33), 0.7 * smoothstep(0.3, 0.5, Z + 0.12 * strand + 0.12 * X) * smoothstep(-0.9, -0.1, X));
  ground *= feather * (1.0 + 0.3 * hair * detail);
  // Its streaks: short and close on its forehead, long and broad behind.
  let longer = smoothstep(0.2, -0.5, X);
  let at = flow * mix(46.0, 38.0, longer) + own_side + 0.6 * strand;
  let streaks = drops(back * mix(8.5, 5.5, longer), at, 0.97, mix(1.25, 1.4, longer), detail);
  let run = smoothstep(-0.02, 0.2, strand + 0.35 * hair) * detail; // and where they run together
  let crown = smoothstep(0.2, 0.42, Z + 0.1 * strand);
  let sides = smoothstep(-0.05, -0.4, X);
  let heavy = mix(mix(0.4, 0.88, crown), 0.88, sides) * (1.0 - 0.85 * cheek);
  var c = mix(ground, HAWK_STREAK * 1.15 * (1.0 + 0.5 * hair * detail), heavy * max(0.8 * streaks, 0.9 * run));
  // A dark line back from its eye, fraying as it goes.
  let line = Z + 0.03 + 0.13 * smoothstep(-0.1, -0.8, X) + 0.09 * strand;
  let behind = (1.0 - smoothstep(0.03, 0.09, abs(line))) * smoothstep(-0.05, -0.14, X) * smoothstep(-0.85, -0.25, X);
  c = mix(c, HAWK_STREAK * 1.2, 0.6 * behind * step(q.w, 5.5));
  // Its chin whitish, darker streaks down either side of it.
  let under = smoothstep(-0.2, -0.3, Z + 0.06 * strand);
  let chin = under * smoothstep(-0.05, 0.25, X + 0.2 * strand);
  c = mix(c, vec3f(0.95, 0.92, 0.87) * (1.0 + 0.8 * strand * detail), 0.9 * chin);
  let throat = under * smoothstep(0.28, 0.05, X) * smoothstep(-0.7, -0.3, X);
  c = mix(c, vec3f(0.3, 0.21, 0.155), throat * mix(0.5, smoothstep(-0.2, 0.2, strand + 0.4 * hair), detail) * 0.75);

  // Before its eye, fine grey bristles sweep forward to its cere, darker against the eye.
  let sweep = (Z + 0.16) / (0.3 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let lores = (1.0 - smoothstep(0.7, 1.1, length(vec2f((X - 0.31) / 0.25, (Z + 0.04) / 0.19)) + 0.45 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.55, 0.55, 0.55) * (1.0 + 1.0 * bristle * detail), 0.9 * lores);
  let smudge = 1.0 - smoothstep(0.35, 1.0, length(vec2f((X - 0.16) / 0.09, (Z + 0.04) / 0.12)) + 0.5 * bristle);
  c = mix(c, vec3f(0.17, 0.155, 0.15), 0.7 * smudge * step(q.w, 5.5));

  // Its cere, its bristles growing in over its back edge.
  let mouth = -0.16 - 0.27 * max(0.44 - X, 0.0) - 0.2 * max(X - 0.52, 0.0);
  let rear = 0.465 + 0.25 * max(Z, 0.0);
  let front = 0.625 - 0.95 * max(-Z - 0.02, 0.0) - 0.25 * max(Z, 0.0) + 0.025 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
  let bare = step(0.5, q.w) * step(q.w, 2.5);
  let topmost = max(bare, smoothstep(0.15, 0.12, Z + 0.06 * bristle));
  let cere = smoothstep(-0.025, 0.02, X - rear + 0.07 * bristle) * step(mouth, Z) * topmost;
  c = mix(c, waxy(X, Z) * vec3f(0.97, 0.94, 1.1), cere);
  if ((q.w > 0.5 && q.w < 2.5) || X > 0.4) {
    let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front) * max(cere, step(0.5, q.w) * step(q.w, 2.5));
    let dark = smoothstep(0.05, 0.24, length(vec2f(X - 0.58, 0.8 * (Z + 0.1))) + 0.03 * (blotch(vec2f(X, Z) * 17.0) - 0.5));
    // Its lower half darker, in the shadow of the hook.
    let low = bare * smoothstep(mouth - 0.005, mouth - 0.03, Z) * step(X, 0.66);
    c = mix(c, mix(vec3f(0.5, 0.54, 0.6), vec3f(0.07, 0.07, 0.085), max(dark, 0.75 * low)), max(horn, low));
    // Its nostril, a slanted oval in the cere.
    let hole = vec2f(X - 0.55, Z - 0.005);
    let slant = vec2f(0.8 * hole.x + 0.6 * hole.y, 0.8 * hole.y - 0.6 * hole.x);
    c = mix(c, vec3f(0.07, 0.05, 0.02), within((length(slant / vec2f(0.036, 0.022)) - 1.0) * 0.025, fine));
  }
  // The yellow corner of its mouth, a thin fold back to beneath its eye.
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let fold = 0.021 * smoothstep(0.1, 0.22, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.1, X) * (1.0 - smoothstep(0.44, 0.52, X));
  c = mix(c, waxy(X, Z) * vec3f(0.94, 0.94, 1.1), gape);
  c = mix(c, vec3f(0.06, 0.045, 0.035), 0.75 * within(abs(Z - mouth + 0.012) - 0.004, fine) * smoothstep(0.14, 0.24, X) * step(q.w, 0.5) * step(X, 0.52));
  return c * form;
}

// A peregrine's head: a slate-black hood, down over its cheek in a broad ragged
// moustache; a cream throat, and a pale patch behind the moustache, flecked dark
// along its top; brown bristles over its beak; a big dark eye in a yellow ring,
// a drop of bare yellow skin before it; a yellow cere with a round nostril, and
// a beak pale blue-grey at its root and nearly black at its hook.
fn falcon_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - FALCON_FACE.x) / FALCON_FACE.z;
  let Z = (q.z - FALCON_FACE.y) / FALCON_FACE.z;
  let fine = max(pixel / FALCON_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(FACE_YELLOW * vec3f(0.94, 0.98, 1.6), vec3f(0.07, 0.06, 0.05), 0.92 * smoothstep(0.03, 0.09, Z + 0.25 * min(X, 0.0) + 0.02));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.1, 0.06, 0.045), 0.62, 0.119, fine);
  }
  let form = mix(mix(0.74, 1.0, smoothstep(0.1, -0.9, X)), 1.0, shade); // its breast is not shaded so
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 23.9, q.y > 0.0); // its two sides are not alike
  // Its feathers lie back along its head, and down toward its throat: `flow`
  // is across them, the same all along one.
  let flow = 0.45 * ang - 0.22 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 6.0 + own_side, flow * 56.0)) - 0.5;
  let hair = blotch(vec2f(X * 14.0 + 3.0, flow * 150.0)) - 0.5;
  let h = hackles(16.0 * log(1.0 + back), ang * 13.0);
  let feather = mix(1.0, (0.78 + 0.32 * h.x) * (0.88 + 0.24 * h.z), detail);
  let ragged = (0.09 * strand + 0.05 * hair) * mix(0.4, 1.0, detail);

  // Dark above, and down its cheek in its moustache; pale below and behind.
  let top = -0.21 - 0.24 * smoothstep(-0.55, -0.9, X) + 0.14 * smoothstep(-0.95, -1.3, X);
  let hood = smoothstep(-0.035, 0.035, Z - top + 1.3 * ragged);
  let front = 0.2 + 0.6 * (Z + 0.226);
  let rear = -0.23 - 0.09 * smoothstep(-0.2, -0.38, Z);
  let tash = smoothstep(-0.035, 0.035, front - X + ragged) * smoothstep(-0.045, 0.045, X - rear + 1.2 * ragged)
    * smoothstep(-0.86, -0.72, Z + 1.8 * ragged) * smoothstep(-1.22, -1.05, ang + ragged);
  // Before its moustache the pale throat reaches up to its mouth.
  let chin = smoothstep(-0.02, 0.03, X - front + ragged) * smoothstep(-0.2, -0.235, Z + 0.4 * ragged);
  let dark = max(hood * (1.0 - chin), tash);
  let cheek = smoothstep(-0.2, -0.35, X);
  // Dark flecks along the top of its cheek patch, where the hood breaks up.
  let flecks = drops(back * 8.0, flow * 38.0 + own_side, 0.75, 1.1, detail) * smoothstep(-0.42, -0.24, Z + 0.4 * strand) * smoothstep(-0.38, -0.55, X);
  var pale = mix(vec3f(0.86, 0.79, 0.71), vec3f(0.87, 0.76, 0.66), cheek) * mix(1.0, 0.9 + 0.12 * h.x, detail);
  pale *= 1.0 + (0.14 * strand + 0.16 * hair) * detail;
  var slate = FALCON_HOOD * (0.4 + 0.65 * feather) * (1.0 + (0.6 * hair + 0.4 * strand) * detail);
  // A little greyer and browner on its crown, and worn paler here and there.
  let crown = smoothstep(0.08, 0.24, Z);
  slate = mix(slate, vec3f(0.2, 0.19, 0.195) * feather, crown * (0.35 + 0.5 * smoothstep(0.0, 0.35, strand + 0.3 * hair) * detail));
  var c = mix(pale, slate, max(dark, 0.8 * flecks));

  // Brown and buff bristles over its beak, and before its eye, where they sweep forward.
  let sweep = (Z + 0.16) / (0.3 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let brow = smoothstep(0.24, 0.42, X + 0.25 * strand) * smoothstep(0.0, 0.05, Z);
  c = mix(c, vec3f(0.36, 0.28, 0.215) * (1.0 + 1.3 * bristle * detail), 0.75 * brow);
  let lores = (1.0 - smoothstep(0.65, 1.1, length(vec2f((X - 0.31) / 0.15, (Z + 0.08) / 0.12)) + 0.45 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.44, 0.34, 0.2) * (1.0 + 1.3 * bristle * detail), 0.85 * lores);

  // Bare yellow skin: a narrow ring round its eye, and a drop before it.
  let ring = length(vec2f(X, Z / 0.9)) - 0.143;
  let along = clamp((X - 0.08) / 0.13, 0.0, 1.0);
  let drop = length(vec2f(X - 0.08 - 0.13 * along, Z + 0.045 - 0.03 * along)) - mix(0.088, 0.042, along);
  let bare = min(ring + 0.04 * ragged, drop + 0.22 * ragged);
  let skin = (1.0 - smoothstep(-0.01, 0.01 + fine, bare)) * (1.0 - smoothstep(0.1, 0.135, Z)) * step(q.w, 5.5);
  let creases = 1.0 + detail * (0.16 * (blotch(vec2f(X + 0.4 * Z, Z - 0.3 * X) * 95.0) - 0.5) + 0.07 * (blotch(vec2f(X - 0.5 * Z, Z + 0.5 * X) * 34.0) - 0.5));
  c = mix(c, vec3f(0.82, 0.68, 0.27) * creases * (1.0 - 0.25 * smoothstep(-0.02, 0.0, bare)), skin);

  // Its cere, fullest round its nostril, drawn down and back to the corner of
  // its mouth, its bristles growing in over its back edge.
  let mouth = -0.219 - 0.07 * max(0.3 - X, 0.0) - 0.85 * max(X - 0.565, 0.0);
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let rear_edge = 0.43 - 0.17 * smoothstep(-0.03, -0.2, Z);
  let cere = smoothstep(-0.025, 0.02, X - rear_edge + 0.08 * bristle) * step(mouth, Z);
  c = mix(c, waxy(X, Z) * vec3f(0.96, 0.98, 1.25), cere);
  let fold = 0.022 * smoothstep(0.12, 0.22, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.12, X) * (1.0 - smoothstep(0.44, 0.52, X));
  c = mix(c, waxy(X, Z) * vec3f(0.96, 0.98, 1.2), gape);
  if ((q.w > 0.5 && q.w < 2.5) || X > 0.41) {
    let on_beak = step(0.5, q.w) * step(q.w, 2.5);
    let uneven = 0.022 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
    let edge = max(0.587 - 1.18 * max(-Z - 0.055, 0.0), 0.51 - 0.33 * max(-Z - 0.12, 0.0)) - 0.5 * max(Z + 0.055, 0.0) + uneven;
    let hook = step(0.69, X); // past its lower half, down to its point
    let upper = smoothstep(-0.012 - fine, 0.012 + fine, X - edge) * max(step(mouth, Z), hook);
    let lower = on_beak * smoothstep(mouth + 0.004, mouth - 0.01, Z) * (1.0 - hook);
    let tip = smoothstep(0.03, 0.27, length(vec2f(X - 0.55, 0.85 * (Z + 0.13))) + 0.05 * (blotch(vec2f(X, Z) * 15.0) - 0.5));
    let horn = mix(vec3f(0.52, 0.55, 0.58), vec3f(0.07, 0.075, 0.09), tip);
    c = mix(c, horn * (0.96 + 0.08 * blotch(vec2f(X * 40.0, Z * 12.0))), upper);
    // Its lower half yellow at its root, then blue-grey, darker at its end.
    let under = mix(vec3f(0.72, 0.62, 0.32), mix(vec3f(0.5, 0.52, 0.52), vec3f(0.2, 0.21, 0.23), smoothstep(0.55, 0.68, X)), smoothstep(0.38, 0.5, X + 0.1 * lump));
    c = mix(c, under, lower);
    // Its nostril, round, with the small cone inside it.
    let hole = vec2f(X - 0.467, Z + 0.074);
    c = mix(c, vec3f(0.07, 0.045, 0.02), within(length(hole) - 0.036 - 0.004 * sin(3.0 * atan2(hole.y, hole.x)), fine));
    c = mix(c, vec3f(0.42, 0.3, 0.1), within(length(hole - vec2f(0.004, 0.006)) - 0.011, fine));
  }
  c = mix(c, vec3f(0.12, 0.07, 0.06), step(q.w, 0.5) * step(0.52, X) * step(Z, mouth)); // inside its mouth
  c = mix(c, vec3f(0.06, 0.045, 0.035), 0.8 * within(abs(Z - mouth) - 0.005, fine) * smoothstep(0.15, 0.25, X) * (1.0 - smoothstep(0.64, 0.69, X)));
  return c * form;
}

// White crescents down a dark feather, as above a red-shouldered hawk's wing:
// `t` a unit to a mark along it, toward its tip, `v` from its one edge, 0, to
// its other, 1. Each is broad at the one edge and hooks away to nothing before
// the other. `wide` is how much of its length is white.
fn crescents(t: f32, v: f32, wide: f32) -> f32 {
  let u = fract(t + 0.5 * (v - 0.25) * (v - 0.25) - 0.1 * v);
  let thick = wide * smoothstep(0.95, 0.3, v);
  return smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(thick, thick + 0.08, u)) * smoothstep(0.02, 0.1, thick);
}

// The long outer feathers of a hawk's hand, from where they leave its coverts
// to the ends of its fingers, each barred out of step with the next: broadly
// white across their bases, where the light comes through, then black.
fn hawk_finger(q: vec4f, detail: f32) -> Plumage {
  let side = abs(q.y);
  let beyond = max(side - 1.1, 0.0);
  let which = (q.x + 0.28 * beyond + 0.135) / 0.094;
  let f = quills(which);
  let v = fract(which) - 0.5;
  let own = hawk_hash(vec2f(f.z, 14.0));
  let along = side / 0.06 + 1.7 * own + (0.5 * own - 0.6) * v + 0.45 * (blotch(vec2f(q.x * 45.0, side * 26.0)) - 0.5);
  let width = 0.28 + 0.24 * hawk_hash(vec2f(f.z, floor(along)));
  let barred = mix(width, bars(along, 1.0, 0.0, width), detail);
  let gap = f.x * detail * (1.0 - smoothstep(1.14, 1.2, side));
  // How strongly its bars show: they fail toward the ends of its fingers.
  let place = side + 0.05 * (own - 0.5);
  let window = smoothstep(1.06, 1.1, place) * (1.0 - smoothstep(1.13, 1.17, place)) * mix(0.6, smoothstep(0.2, 0.55, blotch(vec2f(q.x * 38.0, side * 16.0))), detail);
  let failing = 1.0 - smoothstep(1.16, 1.4, place);
  let above = mix(HAWK_BLACK, mix(HAWK_GREY * 0.8, HAWK_WHITE, max(window, 0.4)), barred * failing);
  let dim = mix(HAWK_CHECK, HAWK_BLACK, smoothstep(0.95, 1.2, place));
  let below = mix(dim, mix(HAWK_GREY * 0.9, HAWK_WHITE, window), barred * mix(0.35 * failing, 1.0, 1.0 - smoothstep(1.12, 1.22, place)));
  return Plumage(mix(above, HAWK_BLACK * 0.7, 0.6 * gap), mix(below, HAWK_BLACK, 0.45 * gap));
}

// A hawk's feathers at `q` (VOut.local), on `part` of it; `detail` 1 where
// they are large enough to see, fading to 0. `shade` is 1 on its
// upper side to 0 beneath, `pixel` how much of it a pixel covers.
fn hawk_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let close = 1.0 - smoothstep(0.005, 0.014, pixel); // its bars are fine, and fade sooner
  var above = HAWK_BACK;
  var below = HAWK_BREAST;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      // One feather to each notch of its trailing edge, slanting out toward
      // its tip as the teeth do, and wavering, so they are not ruled strips.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let f = (side - 0.2 + slant) / 0.0715;
      let qu = quills(f);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let ruffled_too = blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5;
      let outer = hawk_finger(q, detail);
      let out_here = smoothstep(0.98, 1.1, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));

      // Above: its flight feathers black, a row of white crescents down each,
      // each feather's a little out of step, and broad white tips.
      let step_out = 0.3 * own + 0.12 * sin(side * 6.0 + 1.1);
      let t = c * 7.0 + step_out;
      let wide = 0.27 + 0.16 * hawk_hash(vec2f(qu.z, floor(t)));
      let marks = mix(0.17, crescents(t, fract(f), wide), detail) * (1.0 - smoothstep(0.88, 0.92, c));
      let tip = smoothstep(0.935, 0.955, c + 0.02 * (own - 0.5) + 0.03 * qu.x);
      var quill_above = mix(HAWK_BLACK * (0.9 + 0.25 * own), HAWK_WHITE, 0.92 * marks);
      quill_above = mix(quill_above, HAWK_BLACK * 0.6, 0.6 * gap) + 0.03 * qu.y * detail;
      quill_above = mix(quill_above, HAWK_WHITE, 0.9 * tip);
      quill_above = mix(quill_above, outer.above, out_here);
      // Its coverts dark, each with a pale crescent at its end, smaller toward
      // the front, where they give way to its rusty shoulder.
      let row = c * 11.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.45 * ruffled;
      let place = side / 0.045 + 0.4 * sin(c * 10.0 + side * 6.0) + 0.5 * ruffled_too;
      let which = vec2f(floor(row), floor(place + 0.5 * floor(row)));
      let tone = mix(0.5, hawk_hash(which), detail);
      let sc = scales(row, place, 0.0) * detail;
      let flecked = mix(0.2, crescents(row + 0.35, fract(place + 0.5 * floor(row)), 0.2 + 0.22 * tone), detail);
      let brown = smoothstep(0.42, 0.2, c + 0.15 * ruffled) * smoothstep(1.0, 0.6, side);
      var covert_above = mix(HAWK_BLACK * 1.25, HAWK_BACK, 0.75 * brown) * (0.85 + 0.3 * tone);
      covert_above = mix(covert_above, HAWK_WHITE * 0.95, (0.85 - 0.4 * brown) * flecked);
      covert_above = mix(covert_above, HAWK_BLACK * 0.7, 0.45 * sc.x);
      // The red shoulder it is named for, from its body out to its wrist.
      let red = smoothstep(0.42, 0.24, c + 0.18 * ruffled + 0.1 * ruffled_too + 0.22 * smoothstep(0.4, 0.75, side)) * smoothstep(0.78, 0.6, side + 0.15 * ruffled);
      let grain = 0.6 * blotch(vec2f(side * 75.0 + c * 9.0, c * 22.0)) + 0.4 * blotch(vec2f(side * 170.0, c * 60.0)); // small dark flecks
      let shoulder = HAWK_RUFOUS * (0.88 + 0.24 * tone) * (1.0 - 0.25 * sc.x) * mix(1.0, 0.7 + 0.42 * smoothstep(0.2, 0.62, grain), detail);
      covert_above = mix(covert_above, shoulder, 0.92 * red);
      let coverts = 1.0 - smoothstep(0.47, 0.53, c + 0.45 * smoothstep(0.8, 1.14, side) + 0.05 * ruffled);
      above = mix(quill_above, covert_above, coverts);

      // Beneath: rusty linings, finely barred darker, broad at its body and
      // narrowing to nothing past its wrist; behind them its flight feathers,
      // grey, closely checked, then a broad black edge with white tips.
      let phase = 0.75 * own + 0.16 * sin(side * 6.0 + 1.1) + 0.05 * sin(side * 21.0);
      let v = fract(f) - 0.5;
      let bowed = c + 0.1 * v * v - 0.03 * v + 0.022 * (blotch(vec2f(side * 48.0, c * 22.0)) - 0.5);
      let rung = floor(c * 10.5 + phase);
      let thick = 0.42 + 0.2 * hawk_hash(vec2f(qu.z, rung));
      let barred = mix(0.5, bars(bowed, 10.5, phase, thick), detail);
      let hand = smoothstep(0.7, 1.15, side);
      var quill_below = mix(HAWK_GREY, HAWK_CHECK, (0.8 + 0.1 * hand) * barred);
      quill_below = mix(quill_below, HAWK_CHECK, 0.6 * gap) * (0.9 + 0.2 * own);
      let edge = smoothstep(0.835, 0.875, c + 0.05 * (own - 0.5) - 0.3 * v * v);
      quill_below = mix(quill_below, HAWK_BLACK * 1.1, 0.93 * edge);
      quill_below = mix(quill_below, HAWK_WHITE, 0.9 * smoothstep(0.955, 0.975, c + 0.02 * (own - 0.5) + 0.02 * qu.x));
      quill_below = mix(quill_below, outer.below, out_here);
      let lining = wavebars(c * 27.0, side / 0.045, 0.34, close);
      var covert_below = mix(HAWK_LINING * (0.92 + 0.16 * blotch(vec2f(side * 30.0, c * 14.0))), HAWK_LINING_BAR, 0.62 * lining);
      covert_below = mix(covert_below, HAWK_BUFF, 0.55 * smoothstep(0.05, 0.0, c)); // pale along its front
      let reach = min(0.6 - 0.95 * (side - 0.3), 0.6);
      let linings = smoothstep(0.03, -0.03, c - reach + 0.13 * ruffled + 0.05 * (own - 0.5));
      below = mix(quill_below, covert_below, linings);
    }
    case 2u: { // a finger, black, its very end white
      let t = q.w; // 0 at its root, 1 at its tip
      let barred = hawk_finger(q, detail);
      let end = smoothstep(0.95, 0.985, t);
      above = mix(barred.above, HAWK_WHITE * 0.9, 0.85 * end);
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, mix(barred.below, HAWK_WHITE * 0.9, 0.7 * end), smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: black, with narrow white bands, farther apart toward its white tip
      let u = q.w; // 0 at the body, 1 at its end
      let ray = atan2(q.y, 0.085 - q.x);
      let fq = quills(ray / 0.045 + 0.1 * sin(u * 7.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      // They waver, and sit a little out of step from feather to feather.
      let at = u + 0.022 * own + 0.008 * sin(ray * 47.0 + 0.7) + 0.02 * (blotch(vec2f(ray * 50.0, u * 14.0)) - 0.5);
      let near = min(min(abs(at - 0.2), abs(at - 0.355)), min(abs(at - 0.525), abs(at - 0.7)));
      let half = 0.023 + 0.014 * hawk_hash(vec2f(fq.z, floor(at * 6.0)));
      let bands = mix(1.0 - smoothstep(half - 0.006, half + 0.006, near), 0.3 * smoothstep(0.85, 0.7, u), 1.0 - detail);
      // Its end is scalloped, and its outer feathers end sooner.
      let last = 1.0 - 0.055 * pow(min(side / 0.26, 1.0), 2.0);
      let tip = smoothstep(-0.055, -0.04, u - last + 0.012 * own + 0.02 * fq.x);
      let white = max(bands, tip);
      above = mix(HAWK_BLACK * (1.0 + 0.3 * own), HAWK_WHITE, 0.9 * white);
      above = mix(above, HAWK_BLACK * 0.6, 0.5 * fan * (1.0 - tip));
      below = mix(HAWK_CHECK * 0.85, HAWK_WHITE * 0.9, 0.85 * white);
      below = mix(below, HAWK_BLACK, 0.4 * fan * (1.0 - tip));
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: brown feathers, dark in their middles, edged rusty near its
      // neck and pale lower down, where some end in a white crescent.
      let across = q.y * 29.0;
      let row = -q.x * 23.0 + 0.3 * sin(across * 0.7 + 0.6) + 1.1 * (blotch(vec2f(across * 0.8, q.x * 17.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 0.9 * (blotch(vec2f(across * 0.5 + 30.0, q.x * 20.0)) - 0.5);
      let which = vec2f(floor(row), floor(place + 0.5 * floor(row)));
      let tone = mix(0.5, hawk_hash(which), detail);
      let sc = scales(row, place, 0.0);
      let lower = smoothstep(0.02, -0.22, q.x);
      let rim = mix(mix(vec3f(0.56, 0.38, 0.26), vec3f(0.62, 0.52, 0.43), lower), HAWK_RUFOUS, 0.35 * tone);
      above = mix(mix(HAWK_BACK, HAWK_BLACK * 1.5, 0.35 + 0.45 * lower) * (0.85 + 0.3 * tone), rim, mix(0.3, (0.3 + 0.4 * tone) * smoothstep(0.1, 0.9, sc.x + 0.25 * fract(row)), detail));
      let flecked = crescents(row + 0.35, fract(place + 0.5 * floor(row)), 0.3) * step(0.35, tone) * lower;
      above = mix(above, HAWK_WHITE, 0.8 * flecked * detail);
      // Beneath: rusty orange, a thin dark shaft down many a feather of its
      // breast; pale bars, few at first, closer and stronger down its belly;
      // buff, hardly barred, under its tail.
      let loose = 0.9 + 0.2 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      let breast = smoothstep(-0.02, 0.16, q.x);
      let weight = mix(0.42, 0.1, breast);
      let pale = wavebars(-q.x * 44.0, round * 3.4, weight, close) * mix(0.8, 0.0, breast);
      below = mix(HAWK_BREAST * loose, HAWK_BUFF, pale);
      let shafts = drops(-q.x * 10.0, round * 9.0, 1.0, 1.3, detail) * smoothstep(-0.14, 0.02, q.x);
      let thin = 1.0 - smoothstep(0.08, 0.22, abs(fract(round * 9.0 + 0.4 * sin(q.x * 31.0)) - 0.5));
      below = mix(below, HAWK_STREAK, 0.8 * shafts * mix(1.0, thin, detail));
      let plain = smoothstep(-0.36, -0.46, q.x + 0.05 * (blotch(vec2f(q.x * 60.0, ang * 5.0)) - 0.5));
      let sparse = wavebars(-q.x * 26.0, round * 2.2, 0.26, close);
      below = mix(below, mix(HAWK_BUFF * loose, HAWK_BREAST * 0.85, 0.6 * sparse), plain);
      // Its head and neck, giving way to its back and its breast.
      if (q.x > 0.22) {
        let head = hawk_head(q, ang, shade, detail, pixel);
        let mingled = 0.04 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.24, 0.32, q.x + mingled));
        below = mix(below, head, smoothstep(0.26, 0.34, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The falcon, a peregrine (Falco peregrinus), an adult, its colours sampled from
// photographs of real ones: above, blue-grey slate, each feather with a thin
// pale edge and a darker middle, barred paler toward its rump; its hand
// darker and browner, with small buff notches; a black hood and a broad
// moustache on a pale cheek. Beneath, its breast plain cream, then small dark
// ticks in loose rows, that lengthen into fine bars on its belly and flanks; its
// wing linings white, with fine wavering black bars; its long feathers grey,
// with rows of pale ovals; its tail dark, barred, darkest before its thin
// white tip.
const FALCON_SLATE = vec3f(0.3, 0.32, 0.36); // its back
const FALCON_EDGE = vec3f(0.55, 0.54, 0.55); // round each feather above
const FALCON_DARK = vec3f(0.17, 0.175, 0.2); // the middle of each, and its bars
const FALCON_HOOD = vec3f(0.115, 0.115, 0.13);
const FALCON_RUMP = vec3f(0.5, 0.53, 0.59); // its rump and the coverts of its tail
const FALCON_HAND = vec3f(0.225, 0.21, 0.225); // its long outer feathers above
const FALCON_NOTCH = vec3f(0.7, 0.59, 0.5); // and the notches on them
const FALCON_WHITE = vec3f(0.87, 0.86, 0.84); // beneath
const FALCON_CREAM = vec3f(0.88, 0.8, 0.72); // its breast
const FALCON_BAR = vec3f(0.14, 0.135, 0.145); // the bars beneath
const FALCON_QUILL = vec3f(0.4, 0.39, 0.42); // its long feathers beneath
const FALCON_OVAL = vec3f(0.74, 0.73, 0.75); // and the ovals on them

// Round-ended feathers lying over one another in rows, each with a thin fringe:
// `along` a unit to a row, rising toward their ends, `across` a unit to a
// feather. How near its fringe a point is (1 on it), how deep in the shadow of
// the feather over it, and which feather.
fn fringed(along: f32, across: f32) -> vec3f {
  let row = floor(along);
  let t = along - row;
  let shifted = across + 0.5 * row + 0.3 * (hawk_hash(vec2f(row, 1.7)) - 0.5);
  let v = (fract(shifted) - 0.5) * 2.0;
  let own = hawk_hash(vec2f(row, floor(shifted)));
  let end = 0.98 - 0.12 * own - 0.55 * v * v * mix(1.0, abs(v), 0.4); // where it ends, here
  if (t < end) {
    return vec3f(smoothstep(end - 0.16, end - 0.05, t), 0.0, own);
  }
  // Past its end, a feather of the next row, in its shadow.
  let next = across + 0.5 * (row + 1.0) + 0.3 * (hawk_hash(vec2f(row + 1.0, 1.7)) - 0.5);
  return vec3f(0.0, 1.0 - smoothstep(0.0, 0.3, t - end), hawk_hash(vec2f(row + 1.0, floor(next))));
}

// Pale ovals down the inner half of a dark feather, `t` a unit to each along
// it, `v` across it from its one edge, 0, to its other, 1. Each has its own
// size and place; `wide` is about how much of its length is pale.
fn ovals(t: f32, v: f32, own: f32, wide: f32) -> f32 {
  let which = vec2f(floor(t), own * 91.0);
  let at = vec2f(fract(t) - 0.5 - 0.16 * (hawk_hash(which) - 0.5) + 0.25 * (v - 0.6), v - 0.62 - 0.1 * (hawk_hash(which + 3.3) - 0.5));
  let size = vec2f(wide * (0.75 + 0.5 * hawk_hash(which + 7.1)), 0.42 + 0.12 * hawk_hash(which + 1.9));
  return 1.0 - smoothstep(0.55, 1.2, length(at / size));
}

// The long outer feathers of a falcon's hand, from where they leave its
// coverts to the ends of its point.
fn falcon_finger(q: vec4f, detail: f32) -> Plumage {
  let side = abs(q.y);
  let beyond = side - 1.22;
  // They spread from its wrist, and draw together again toward its point.
  let f = (0.17 - 0.25 * beyond - q.x) / (0.0575 + 0.05 * min(beyond, 0.0) - 0.06 * max(beyond, 0.0)) + 0.5;
  let qu = quills(f);
  let own = hawk_hash(vec2f(qu.z, 14.0));
  let along = side * 25.0 - q.x * 8.0 + 0.7 * own + 0.25 * sin(q.x * 31.0 + side * 9.0);
  let ends = 1.0 - smoothstep(1.24, 1.42, side + 0.1 * (own - 0.5)); // their ends plain
  let first = max(smoothstep(0.75, 1.15, f), 1.0 - smoothstep(1.0, 1.25, side)); // and the front edge of the first
  let spots = ovals(along, fract(f), own, 0.31) * ends * first;
  let gap = qu.x * detail * (1.0 - smoothstep(1.2, 1.26, side));
  let notch = ovals(along, fract(f) - 0.16, own, 0.13) * ends * first;
  let grey = FALCON_HAND * (0.92 + 0.16 * own) + 0.05 * qu.y * detail;
  return Plumage(
    mix(mix(grey, FALCON_NOTCH, mix(0.06, 0.5 * notch, detail)), FALCON_DARK * 0.7, 0.55 * gap),
    mix(mix(mix(FALCON_BAR * 1.4, FALCON_QUILL, ends * first), FALCON_OVAL, mix(0.3 * ends, 0.85 * spots, detail)), FALCON_BAR, 0.45 * gap));
}

// A falcon's feathers, as hawk_plumage.
fn falcon_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let close = 1.0 - smoothstep(0.004, 0.012, pixel); // its bars are fine, and fade sooner
  var above = FALCON_SLATE;
  var below = FALCON_WHITE;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let edge_of = 0.05 * (blotch(vec2f(side * 21.0, 4.0)) - 0.5) + 0.07 * (blotch(vec2f(side * 60.0, c * 30.0)) - 0.5);
      let coverts = 1.0 - smoothstep(0.49, 0.58, c + 0.62 * smoothstep(0.72, 1.15, side) + edge_of);
      // Above, they reach further back.
      let over = 1.0 - smoothstep(0.64, 0.68, c + 0.75 * smoothstep(0.72, 1.15, side) + edge_of);
      let hand = smoothstep(0.62, 1.05, side);
      // One feather to each notch of its trailing edge.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let f = (side - 0.2 + slant) / 0.08;
      let qu = quills(f);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      // Above: slate coverts in scales, each with its thin pale edge, darker in
      // the middle and faintly barred, no two quite one grey.
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let row = 11.0 * (c - 0.35 * c * c) + 0.25 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.5 * ruffled; // longer behind
      let place = side / 0.052 + 0.3 * sin(c * 10.0 + side * 6.0) + 0.8 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let worn = 0.35 + 0.65 * blotch(vec2f(side * 24.0, c * 11.0 + 9.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.84 + 0.32 * sc.z, detail);
      let faint = wavebars(c * 24.0, side / 0.055, 0.32, close);
      var covert_above = mix(mix(FALCON_SLATE, FALCON_HAND, 0.55 * hand) * tone, FALCON_DARK, 0.3 * faint + 0.5 * sc.y * detail);
      covert_above = mix(covert_above, FALCON_EDGE, mix(0.12, 0.75 * sc.x * worn, detail));
      // Its flight feathers darker, their bars hardly showing, their ends pale.
      let phase = 0.25 * own + 0.16 * sin(side * 6.0 + 1.1) + 0.05 * sin(side * 61.0 + c * 14.0);
      let spacing = 1.0 + 0.1 * (hawk_hash(vec2f(qu.z, 8.0)) - 0.5);
      let rung = floor(c * 13.0 * spacing + phase);
      let barred = bars(c, 13.0 * spacing, phase, 0.34 + 0.24 * hawk_hash(vec2f(qu.z, rung))) * detail;
      var quill_above = mix(FALCON_SLATE * 0.88, FALCON_HAND, 0.35 + 0.65 * hand) * (0.92 + 0.16 * own);
      quill_above = mix(quill_above, FALCON_DARK * 0.8, 0.4 * barred * (1.0 - 0.7 * hand) + 0.6 * gap) + 0.03 * qu.y * detail;
      quill_above = mix(quill_above, FALCON_EDGE, 0.5 * smoothstep(0.965, 0.995, c));
      let outer = falcon_finger(q, detail);
      let out_here = smoothstep(0.98, 1.12, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));
      above = mix(mix(quill_above, outer.above, out_here), covert_above, over);
      // Beneath: white linings, only specked at the leading edge, their bars
      // heavier behind; flight feathers grey, each with its row of pale ovals,
      // blurring into bars nearer its body, their ends pale.
      let heavier = smoothstep(0.03, 0.4, c);
      let lining = wavebars(c * 27.0, side / 0.052, mix(0.17, 0.4, heavier), close) * smoothstep(0.0, 0.06, c);
      let covert_below = mix(FALCON_WHITE, FALCON_BAR, 0.88 * lining);
      let v = fract(f);
      let bowed = c * 12.0 * spacing + phase + 0.9 * (v - 0.5) * (v - 0.5) + 0.35 * (v - 0.5) + 0.3 * (blotch(vec2f(side * 70.0, c * 16.0)) - 0.5);
      let blurred = smoothstep(0.75, 0.3, abs(fract(bowed) - 0.5) * 2.0 + 0.35 * (hawk_hash(vec2f(qu.z, floor(bowed))) - 0.5));
      let spots = mix(blurred, ovals(c * 13.0 * spacing + phase, v, own, 0.31), smoothstep(0.75, 1.0, side));
      let ends = smoothstep(0.9, 0.98, c + 0.03 * (own - 0.5));
      var quill_below = mix(mix(FALCON_QUILL * 1.3, FALCON_QUILL, hand), mix(FALCON_WHITE, FALCON_OVAL, hand), mix(0.42, mix(0.72, 0.85, hand) * spots, detail));
      quill_below = mix(quill_below, FALCON_BAR, 0.4 * gap);
      quill_below = mix(quill_below, FALCON_WHITE * 0.95, 0.5 * ends * (1.0 - 0.6 * qu.x) * (1.0 - 0.7 * hand));
      below = mix(mix(quill_below, outer.below, out_here), covert_below, coverts);
    }
    case 2u: { // a finger, its end plain and dark
      let t = q.w; // 0 at its root, 1 at its tip
      let feather = falcon_finger(q, detail);
      above = mix(feather.above, FALCON_DARK * 0.9, 0.4 * smoothstep(0.6, 0.95, t));
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, feather.below, smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: twelve feathers, barred, a broad dark band before its white tip
      let u = q.w; // 0 at the body, 1 at its end
      let ray = atan2(q.y, 0.15 - q.x);
      let fq = quills(ray / 0.0375 + 0.1 * sin(u * 6.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let shift = 0.35 * own + 0.12 * sin(ray * 31.0 + 0.7) + 0.3 * (blotch(vec2f(ray * 75.0, u * 14.0)) - 0.5);
      let warped = u * 9.0 + shift;
      let pale = bars(warped, 1.0, 0.45, 0.32 + 0.2 * hawk_hash(vec2f(fq.z, floor(warped + 0.45)))) * smoothstep(0.08, 0.2, u);
      let band = smoothstep(0.76, 0.86, u + 0.05 * own);
      // Its end is rounded off, so its outer feathers end sooner.
      let last = 1.0 - 0.17 * pow(min(side / 0.2, 1.0), 2.4);
      let tip = smoothstep(-0.032, -0.012, u - last + 0.014 * own + 0.01 * sin(q.y * 170.0));
      above = mix(FALCON_SLATE * 0.8, mix(FALCON_RUMP, FALCON_SLATE * 1.2, smoothstep(0.1, 0.6, u)), mix(0.45, 0.8 * pale, detail) * (1.0 - 0.8 * band));
      above = mix(mix(above, FALCON_DARK * 0.8, 0.45 * fan + 0.35 * band) + 0.03 * fq.y * detail, FALCON_WHITE * 0.94, 0.85 * tip);
      below = mix(FALCON_BAR * 1.35, FALCON_OVAL * 0.82, mix(0.35, 0.72 * pale, detail) * (1.0 - 0.92 * band));
      below = mix(mix(below, FALCON_BAR, 0.3 * fan), FALCON_WHITE, 0.9 * tip);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: slate feathers edged paler, barred; its rump paler and bluer.
      let across = q.y * 24.0;
      let row = -q.x * 18.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let worn = 0.25 + 0.75 * blotch(vec2f(across, q.x * 26.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.86 + 0.28 * sc.z, detail);
      let rump = smoothstep(0.02, -0.22, q.x + 0.08 * (blotch(vec2f(across * 0.7, q.x * 20.0)) - 0.5));
      let crossed = wavebars(-q.x * 40.0, q.y * 22.0 + 3.0, 0.34, close);
      above = mix(mix(FALCON_SLATE, FALCON_RUMP, rump) * tone, FALCON_DARK, mix(0.3, 0.6, rump) * crossed + 0.4 * sc.y * detail);
      above = mix(above, FALCON_EDGE, mix(0.1, 0.65 * sc.x * worn, detail) * (1.0 - 0.5 * rump));
      above = mix(above, FALCON_HOOD * 1.4, 0.65 * smoothstep(0.08, 0.27, q.x));
      // Beneath: its breast plain; ticks from its lower edge, first few and
      // small, then fine bars over its belly and flanks, thin and sparse
      // under its tail.
      let low = -q.x + 0.1 * smoothstep(-0.9, 0.0, ang) + 0.09 * (blotch(vec2f(q.x * 15.0, round * 3.0)) - 0.5);
      let ticks = drops(-q.x * 25.0, round * 6.4 + 40.0, mix(0.45, 0.95, smoothstep(-0.1, 0.03, low)), mix(0.55, 0.85, smoothstep(-0.08, 0.1, low)), detail)
        * smoothstep(-0.17, -0.08, low) * smoothstep(0.2, 0.08, low);
      let under_tail = smoothstep(-0.32, -0.42, q.x);
      let barring = mix(wavebars(-q.x * 42.0, round * 3.1, 0.29, close), wavebars(-q.x * 34.0, q.y * 24.0, 0.21, close), under_tail)
        * smoothstep(0.05, 0.17, low);
      let loose = 0.93 + 0.12 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      let ground = mix(FALCON_WHITE, FALCON_CREAM, smoothstep(-0.16, 0.08, q.x)) * mix(1.0, loose, detail);
      below = mix(ground, FALCON_BAR, max(0.8 * barring, 0.8 * ticks));
      if (q.x > 0.23) {
        let head = falcon_head(q, ang, shade, detail, pixel);
        let mingled = 0.03 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.25, 0.32, q.x + mingled));
        below = mix(below, head, smoothstep(0.25, 0.32, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The goshawk (Astur gentilis), an adult, its colours sampled from photographs
// of real ones: above, slate grey, washed brown on its flight feathers and
// tail, a black crown and ear patch with a broad white eyebrow between;
// beneath, white, crossed all over by fine wavering dark bars, but for the
// white coverts under its tail; its flight feathers barred, their ends pale.
const GOSHAWK_SLATE = vec3f(0.32, 0.335, 0.345); // its back
const GOSHAWK_EDGE = vec3f(0.16, 0.165, 0.17); // round each feather above
const GOSHAWK_CROWN = vec3f(0.12, 0.125, 0.14); // its crown and ear patch
const GOSHAWK_BROWN = vec3f(0.29, 0.265, 0.24); // its flight feathers and tail above
const GOSHAWK_WHITE = vec3f(0.84, 0.85, 0.83); // beneath
const GOSHAWK_BAR = vec3f(0.2, 0.195, 0.185); // the fine bars beneath
const GOSHAWK_QUILL = vec3f(0.68, 0.65, 0.59); // its flight feathers beneath
const GOSHAWK_RUNG = vec3f(0.34, 0.31, 0.27); // and their bars

// Fine dark bars waving across pale feathers, as beneath a goshawk: `along` a
// unit to a bar, `across` a unit to a feather. Each feather carries two or
// three, bowed toward its tip, a little out of step with its neighbours' and
// tilted its own way, so the lines run on across the bird but waver, swell,
// thin and break where feathers meet. `weight` is how much of it is dark, and
// what is left when they are too fine to see, where `detail` is 0.
fn wavebars(along_in: f32, across_in: f32, weight: f32, detail: f32) -> f32 {
  let along = along_in + 2.2 * (blotch(vec2f(along_in * 0.16, across_in * 0.4)) - 0.5) + 0.3 * sin(across_in * 1.7 + along_in * 0.23);
  let row = floor(along / 2.6);
  let f = across_in + 0.5 * row + 0.6 * hawk_hash(vec2f(row, 6.7)) + 0.12 * sin(along * 1.3);
  let cell = vec2f(row, floor(f));
  let v = fract(f) - 0.5;
  let u = along + 0.45 * (hawk_hash(cell + 2.9) - 0.5) + 0.9 * v * v + 1.1 * (hawk_hash(cell + 5.1) - 0.5) * v;
  let middle = abs(fract(u) - 0.5) * 2.0; // 0 in the middle of a bar
  let swell = 0.55 + 0.9 * blotch(vec2f(u * 0.8, across_in * 3.3 + 11.0 * hawk_hash(cell)));
  let thick = weight * swell * (1.0 - 0.6 * smoothstep(0.36, 0.5, abs(v)));
  let bar = 1.0 - smoothstep(thick - 0.14, thick + 0.14, middle);
  let shaft = 0.45 * (1.0 - smoothstep(0.015, 0.06, abs(v))) * step(0.35, hawk_hash(cell + 9.2));
  return mix(weight * 0.95, max(bar, shaft), detail);
}

// A goshawk's head: a black crown finely flecked, and a black patch behind its
// eye; between them a broad white eyebrow, thin over its beak and widening to
// its nape, where it breaks up; bristled grey before its eye; its cheeks and
// throat white, finely streaked; an orange eye; a yellow-green cere, and a
// beak pale blue at its root and black at its ridge and hook.
fn goshawk_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - GOSHAWK_FACE.x) / GOSHAWK_FACE.z;
  let Z = (q.z - GOSHAWK_FACE.y) / GOSHAWK_FACE.z;
  let fine = max(pixel / GOSHAWK_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(vec3f(0.3, 0.29, 0.24), vec3f(0.05), smoothstep(-0.08, 0.05, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.95, 0.49, 0.11), 0.49, 0.122, fine);
  }
  let form = mix(0.68, 1.0, shade);
  let back = max(0.62 - X, 0.0);
  // Its feathers lie back along its head, and down toward its throat: `flow`
  // is across them, the same all along one.
  let flow = 0.45 * ang - 0.2 * X * smoothstep(0.3, -0.3, ang);
  let strand = blotch(vec2f(X * 6.0, flow * 60.0)) - 0.5;
  let hair = blotch(vec2f(X * 14.0 + 3.0, flow * 150.0)) - 0.5;
  let ragged = (0.075 * strand + 0.045 * hair) * mix(0.4, 1.0, detail);
  let h = hackles(17.0 * log(1.0 + 1.0 * back), ang * 9.0);
  let feather = mix(1.0, (0.7 + 0.42 * h.x) * (0.86 + 0.28 * h.z), detail);

  // White, with a fine dark streak down the shaft of most feathers.
  let streak = drops(back * 7.0, flow * 40.0 + select(0.0, 31.7, q.y > 0.0), 0.95, 1.3, detail);
  let throat = smoothstep(-0.75, -1.2, ang); // sparser under its chin
  var c = mix(GOSHAWK_WHITE * (0.94 + 0.14 * strand * detail), GOSHAWK_BAR, streak * mix(0.88, 0.6, throat));
  // Its eyebrow's middle and half width, from its beak back.
  let run = clamp((0.3 - X) / 0.65, 0.0, 1.0);
  let brow = 0.05 + 0.165 * (1.0 - (1.0 - run) * (1.0 - run)) - 0.04 * smoothstep(-0.5, -1.0, X);
  let half = mix(0.012, 0.055, smoothstep(0.28, -0.4, X));
  let over = Z - brow - half + ragged; // above it
  let under = brow - half - Z + ragged; // beneath it
  let black = GOSHAWK_CROWN * (0.45 + 0.65 * feather) * (1.0 + 0.5 * hair * detail);
  // Its ear patch, from behind its eye down the side of its neck.
  let foot = 0.07 - 0.36 * smoothstep(-0.12, -0.75, X); // its lower edge
  let ear = smoothstep(-0.03, 0.05, under) * smoothstep(-0.07, 0.05, Z - foot + 1.6 * ragged) * smoothstep(-0.06, -0.16, X + ragged);
  c = mix(c, black, 0.93 * ear);
  // Its eyebrow, white with thin dark shafts, breaking into flecks behind.
  let fleck = smoothstep(0.42, 0.66, blotch(vec2f(X * 9.0, flow * 22.0)));
  let broken = mix(1.0, fleck, smoothstep(-0.45, -0.95, X));
  let shafts = smoothstep(0.12, 0.4, -strand) * detail;
  let eyebrow = (1.0 - smoothstep(-0.02, 0.03, over)) * (1.0 - smoothstep(-0.02, 0.03, under)) * smoothstep(0.34, 0.2, X);
  c = mix(c, mix(black, mix(GOSHAWK_WHITE, GOSHAWK_BAR, 0.6 * shafts), broken), eyebrow);
  // Its crown, dark, with short pale flecks along its brow and over its beak
  // and hardly any on top; its two sides not alike.
  let own_side = select(0.0, 17.3, q.y > 0.0);
  let sparse = smoothstep(0.3, 0.62, blotch(vec2f(X * 5.0 + own_side, flow * 9.0)));
  let nearby = mix(0.12, 1.0, (1.0 - smoothstep(0.02, 0.16, over)) * smoothstep(-0.5, 0.1, X));
  let pale = smoothstep(0.6, 0.85, blotch(vec2f(X * 15.0 + 5.0 + own_side, flow * 62.0))) * nearby * sparse * 0.75 * detail;
  c = mix(c, mix(black, GOSHAWK_WHITE * 0.8, pale), smoothstep(-0.02, 0.03, over));

  // Before its eye, grey bristles sweep forward and up to its cere, with a dark
  // smudge against the eye itself.
  let sweep = (Z + 0.16) / (0.3 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let lores = (1.0 - smoothstep(0.7, 1.05, length(vec2f((X - 0.33) / 0.26, (Z + 0.1) / 0.17)) + 0.4 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.56, 0.6, 0.6) * (1.0 + 1.1 * bristle * detail), 0.92 * lores);
  let smudge = 1.0 - smoothstep(0.35, 1.0, length(vec2f((X - 0.14) / 0.07, (Z + 0.02) / 0.12)) + 0.5 * bristle);
  c = mix(c, vec3f(0.1), 0.7 * smudge * step(q.w, 5.5));

  // Its cere, its feathers growing in over its back edge.
  let mouth = -0.29 - 0.35 * X * X;
  let rear = 0.538 - 0.6 * max(-Z - 0.035, 0.0);
  let front = 0.605 - 0.8 * max(-Z - 0.14, 0.0) - 2.5 * max(-Z - 0.235, 0.0) + 0.025 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
  let cere = smoothstep(-0.025, 0.02, X - rear + 0.07 * bristle) * step(mouth, Z);
  let skin = mix(waxy(X, Z), vec3f(0.66, 0.68, 0.38), 0.7);
  c = mix(c, skin, cere);
  if ((q.w > 0.5 && q.w < 2.5) || X > 0.4) {
    let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front) * max(cere, step(0.5, q.w) * step(q.w, 2.5));
    let dark = smoothstep(0.05, 0.19, length(vec2f(X - 0.46, 0.9 * (Z + 0.31))) + 0.03 * (blotch(vec2f(X, Z) * 17.0) - 0.5));
    c = mix(c, mix(vec3f(0.56, 0.65, 0.71), vec3f(0.06, 0.068, 0.085), dark), horn);
    // Its nostril, a slanted oval in the cere.
    let hole = vec2f(X - 0.478, Z + 0.2);
    let slant = vec2f(0.8 * hole.x - 0.6 * hole.y, 0.6 * hole.x + 0.8 * hole.y);
    c = mix(c, vec3f(0.045, 0.04, 0.03), within((length(slant / vec2f(0.038, 0.021)) - 1.0) * 0.025, fine));
  }
  // The yellow corner of its mouth, a thin fold back to beneath its eye.
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let fold = 0.02 * smoothstep(0.06, 0.16, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.06, X) * (1.0 - smoothstep(0.38, 0.46, X));
  c = mix(c, waxy(X, Z), gape);
  c = mix(c, vec3f(0.05, 0.04, 0.03), 0.85 * within(abs(Z - mouth) - 0.007, fine) * step(0.12, X) * (1.0 - step(0.58, X)));
  return c * form;
}

// The long outer feathers of a goshawk's hand, from where they leave its
// coverts to the ends of its fingers: each barred across, out of step with the
// next.
fn goshawk_finger(q: vec4f, detail: f32) -> Plumage {
  let side = abs(q.y);
  let beyond = max(side - 1.1, 0.0);
  let f = quills(((q.x + 0.08 * beyond) / (1.0 + beyond) + 0.155) / 0.0635); // they spread as they go
  let along = side * 15.0 + 0.9 * hawk_hash(vec2f(f.z, 14.0)) + 0.12 * sin(q.x * 190.0 + side * 40.0) + 0.1 * sin(q.x * 83.0);
  let barred = bars(along, 1.0, 0.0, 0.34 + 0.2 * hawk_hash(vec2f(f.z, floor(along)))) * detail;
  let gap = f.x * detail * (1.0 - smoothstep(1.14, 1.2, side));
  return Plumage(
    mix(GOSHAWK_BROWN * 0.88, GOSHAWK_EDGE, 0.42 * barred + 0.5 * gap),
    mix(GOSHAWK_QUILL, GOSHAWK_RUNG, 0.8 * barred + 0.4 * gap));
}

// A goshawk's feathers, as hawk_plumage.
fn goshawk_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let close = 1.0 - smoothstep(0.004, 0.012, pixel); // its bars are finer than other birds', and fade sooner
  var above = GOSHAWK_SLATE;
  var below = GOSHAWK_WHITE;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      // Its coverts give way sooner over the hand, whose feathers run out into its fingers.
      let coverts = 1.0 - smoothstep(0.46, 0.55, c + 0.5 * smoothstep(0.8, 1.14, side) + 0.03 * sin(side * 31.0 + 2.0 * sin(side * 9.0)));
      let hand = smoothstep(0.75, 1.2, side);
      // One feather to each notch of its trailing edge.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let qu = quills((side - 0.2 + slant) / 0.0575);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      // Above: slate coverts, plain, each edged darker, no two quite one grey.
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let row = c * 9.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.9 * ruffled;
      let place = side / 0.046 + 0.4 * sin(c * 10.0 + side * 6.0) + 1.3 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let worn = 0.35 + 0.65 * blotch(vec2f(side * 24.0, c * 11.0 + 9.0));
      let sc = scales(row, place, 0.0) * detail;
      let tone = 0.9 + 0.2 * mix(0.5, hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row)))), detail);
      let covert_above = mix(GOSHAWK_SLATE * tone, GOSHAWK_EDGE, (0.42 * sc.x + 0.15 * sc.z) * worn);
      // Its flight feathers browner, their bars hardly showing.
      let phase = 0.2 * own + 0.16 * sin(side * 6.0 + 1.1) + 0.05 * sin(side * 21.0);
      let spacing = 1.0 + 0.1 * (hawk_hash(vec2f(qu.z, 8.0)) - 0.5);
      let rung = floor(c * 11.0 * spacing + phase);
      let width = 0.3 + 0.22 * hawk_hash(vec2f(qu.z, rung));
      let wavy = phase + 0.05 * sin(side * 97.0 + c * 14.0) + 0.05 * sin(side * 61.0);
      let barred = bars(c, 11.0 * spacing, wavy, width) * detail; // under its coverts, not seen
      var quill_above = mix(GOSHAWK_BROWN, GOSHAWK_SLATE, 0.45 * (1.0 - hand)) * (0.93 + 0.14 * own);
      quill_above = mix(quill_above, GOSHAWK_EDGE, 0.34 * barred + 0.6 * gap);
      quill_above = mix(quill_above + 0.03 * qu.y * detail, GOSHAWK_QUILL * 0.8, 0.3 * smoothstep(0.965, 0.995, c));
      let outer = goshawk_finger(q, detail);
      let out_here = smoothstep(1.0, 1.12, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));
      above = mix(mix(quill_above, outer.above, out_here), covert_above, coverts);
      // Beneath: white linings, closely and finely barred; flight feathers with
      // a ladder of broader bars each, that fail toward their pale ends, where
      // the light comes through.
      let lining = wavebars(c * 31.0, side / 0.05, 0.3, close) * smoothstep(0.0, 0.05, c);
      let covert_below = mix(GOSHAWK_WHITE * 0.95, GOSHAWK_BAR, 0.72 * lining);
      let ends = smoothstep(0.84, 0.97, c + 0.04 * (own - 0.5));
      var quill_below = mix(GOSHAWK_QUILL, GOSHAWK_RUNG, 0.75 * barred * (1.0 - 0.8 * ends) + 0.35 * gap);
      quill_below = mix(quill_below, GOSHAWK_WHITE, 0.55 * ends * (1.0 - 0.6 * qu.x));
      below = mix(mix(quill_below, outer.below, out_here), covert_below, coverts);
    }
    case 2u: { // a finger, its end darker
      let t = q.w; // 0 at its root, 1 at its tip
      let barred = goshawk_finger(q, detail);
      let end = smoothstep(0.65, 0.95, t);
      above = mix(barred.above, GOSHAWK_EDGE * 0.8, 0.7 * end);
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, mix(barred.below, GOSHAWK_RUNG * 0.8, 0.6 * end), smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: held nearly closed, with four broad blotched bands and a white tip
      let u = q.w; // 0 at the body, 1 at its end
      let fq = quills(q.y / 0.026 + 0.5 + 0.12 * sin(u * 7.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let shift = 0.16 * own + 0.07 * sin(q.y * 47.0 + 0.7) + 0.12 * (blotch(vec2f(q.y * 60.0, u * 14.0)) - 0.5);
      let warped = u * 4.6 + shift;
      let bands = bars(warped, 1.0, 0.45, 0.42 + 0.16 * hawk_hash(vec2f(fq.z, floor(warped + 0.45)))) * smoothstep(0.08, 0.2, u) * detail;
      // Its end is round, so its outer feathers end sooner.
      let last = 1.0 - 0.13 * pow(min(side / 0.15, 1.0), 2.2);
      let tip = smoothstep(-0.05, -0.02, u - last + 0.012 * own + 0.012 * sin(q.y * 170.0));
      above = mix(GOSHAWK_BROWN, GOSHAWK_EDGE, 0.55 * bands + 0.4 * fan);
      above = mix(above + 0.03 * fq.y * detail, GOSHAWK_WHITE * 0.94, 0.9 * tip);
      below = mix(GOSHAWK_QUILL * 0.88, GOSHAWK_RUNG * 0.72, 0.85 * bands + 0.2 * fan);
      below = mix(below, GOSHAWK_WHITE, tip);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: slate feathers edged darker, its neck darker into its crown.
      // Told by how far out they are, not which side, its two sides would mirror.
      let across = q.y * 26.0;
      let row = -q.x * 19.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let worn = 0.35 + 0.65 * blotch(vec2f(across, q.x * 26.0));
      let sc = scales(row, place, 0.0) * detail;
      let tone = 0.88 + 0.24 * mix(0.5, hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row)))), detail);
      above = mix(GOSHAWK_SLATE * tone, GOSHAWK_EDGE, (0.42 * sc.x + 0.15 * sc.z) * worn);
      above = mix(above, GOSHAWK_CROWN * 1.3, 0.6 * smoothstep(0.05, 0.22, q.x));
      // Beneath: finely barred all over, a little closer on its breast, giving
      // way to the plain white coverts under its tail.
      let plain = smoothstep(-0.33, -0.41, q.x + 0.05 * (blotch(vec2f(q.x * 60.0, ang * 5.0)) - 0.5));
      let barring = wavebars(-q.x * (52.0 + 10.0 * q.x), round * 2.9, 0.33, close) * (1.0 - plain);
      let loose = 0.93 + 0.12 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      below = mix(GOSHAWK_WHITE * mix(1.0, loose, detail), GOSHAWK_BAR, 0.78 * barring);
      if (q.x > 0.17) {
        let head = goshawk_head(q, ang, shade, detail, pixel);
        let mingled = 0.03 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.19, 0.26, q.x + mingled));
        below = mix(below, head, smoothstep(0.19, 0.26, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The hobby (Falco subbuteo), an adult, its colours sampled from photographs of
// real ones: above, plain dark slate, each feather with a hair-thin pale edge,
// its hand nearly black; a dark hood with a blunt moustache on a white cheek,
// and a white crescent up the side of its nape. Beneath, its breast cream with
// bold dark streaks down it; its rear belly, trousers and the coverts under its
// tail plain rusty orange; its wing linings dark, closely spotted with cream,
// its flight feathers grey-brown with rows of buff ovals, plain toward their
// ends; its tail grey, barred beneath, plain above but for its outer feathers.
const HOBBY_SLATE = vec3f(0.335, 0.335, 0.35); // its back
const HOBBY_EDGE = vec3f(0.52, 0.5, 0.48); // round each feather above
const HOBBY_HAND = vec3f(0.155, 0.15, 0.155); // its long outer feathers above
const HOBBY_HOOD = vec3f(0.115, 0.112, 0.112);
const HOBBY_WHITE = vec3f(0.9, 0.87, 0.8); // its cheek and throat
const HOBBY_CREAM = vec3f(0.87, 0.8, 0.68); // its breast
const HOBBY_STREAK = vec3f(0.12, 0.1, 0.085); // the streaks on it
const HOBBY_RUST = vec3f(0.67, 0.42, 0.23); // its trousers and beneath its tail
const HOBBY_LINING = vec3f(0.23, 0.19, 0.155); // its wing linings
const HOBBY_SPOT = vec3f(0.78, 0.69, 0.54); // the spots on them
const HOBBY_QUILL = vec3f(0.33, 0.3, 0.27); // its long feathers beneath
const HOBBY_OVAL = vec3f(0.68, 0.55, 0.43); // and the ovals on them

// A hobby's head, painted as a falcon's: its hood reaches less far down its
// cheek, its moustache is shorter and blunter, its cheek and throat are white,
// and white runs up behind its cheek in a crescent. A thin buff line over its
// eye; its forehead streaked with buff; the bare skin round its eye broad
// toward its beak.
fn hobby_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - HOBBY_FACE.x) / HOBBY_FACE.z;
  let Z = (q.z - HOBBY_FACE.y) / HOBBY_FACE.z;
  let fine = max(pixel / HOBBY_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(FACE_YELLOW * vec3f(1.0, 1.02, 1.3), vec3f(0.07, 0.06, 0.05), 0.92 * smoothstep(0.09, 0.13, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.085, 0.055, 0.042), 0.62, 0.122, fine);
  }
  let form = mix(mix(0.76, 1.0, smoothstep(0.1, -0.9, X)), 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 17.3, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.22 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 6.0 + own_side, flow * 56.0)) - 0.5;
  let hair = blotch(vec2f(X * 14.0 + 3.0, flow * 150.0)) - 0.5;
  let h = hackles(16.0 * log(1.0 + back), ang * 13.0);
  let feather = mix(1.0, (0.8 + 0.28 * h.x) * (0.9 + 0.2 * h.z), detail);
  let ragged = (0.09 * strand + 0.05 * hair) * mix(0.4, 1.0, detail);

  // Dark above, its lower edge level behind its moustache, dipping to a short
  // point in the middle of its cheek.
  let dip = 0.07 * smoothstep(0.1, 0.0, abs(X + 0.36));
  let hood = smoothstep(-0.035, 0.035, Z + 0.21 + dip + 1.3 * ragged);
  // The crescent, narrowing as it climbs, leaning forward at its top.
  let climb = clamp((Z + 0.25) / 0.46, 0.0, 1.0);
  let lean = -0.74 + 0.13 * climb;
  let crescent = smoothstep(0.035, -0.035, abs(X - lean) - mix(0.17, 0.045, climb) + 0.9 * ragged) * smoothstep(0.24, 0.17, Z + ragged);
  // Behind it, its nape and shoulder dark again, down its side.
  let nape = smoothstep(-0.9, -0.99, X + ragged) * smoothstep(-0.32, -0.12, Z + 2.0 * ragged);
  let front = 0.14 + 0.36 * (Z + 0.3);
  let rear = -0.165;
  let tash = smoothstep(-0.03, 0.03, front - X + ragged) * smoothstep(-0.035, 0.035, X - rear + ragged)
    * smoothstep(-0.74, -0.62, Z + 1.6 * ragged) * smoothstep(-1.25, -1.08, ang + ragged);
  // Before its moustache the white throat reaches up to its mouth.
  let chin = smoothstep(-0.02, 0.03, X - front + ragged) * smoothstep(-0.27, -0.305, Z + 0.4 * ragged);
  let dark = max(max(hood * (1.0 - chin) * (1.0 - crescent), tash), nape);
  // Its cheek faintly buff beside its moustache.
  let buff = smoothstep(-0.45, -0.18, X) * smoothstep(0.1, -0.1, X) * smoothstep(-0.5, -0.25, Z);
  var pale = mix(HOBBY_WHITE, vec3f(0.87, 0.77, 0.6), 0.5 * buff) * mix(1.0, 0.92 + 0.1 * h.x, detail);
  pale *= 1.0 + (0.12 * strand + 0.14 * hair) * detail;
  var slate = HOBBY_HOOD * (0.45 + 0.6 * feather) * (1.0 + (0.5 * hair + 0.4 * strand) * detail);
  // Its crown greyer, finely streaked darker.
  let crown = smoothstep(0.1, 0.24, Z + 0.3 * ragged);
  slate = mix(slate, mix(HOBBY_SLATE * 0.95, vec3f(0.3, 0.275, 0.25), 0.6) * feather * (1.0 + 0.9 * strand * detail), 0.8 * crown);
  slate = mix(slate, HOBBY_SLATE * 0.85 * feather, nape);
  var c = mix(pale, slate, dark);

  // Buff bristles streaked over its forehead and before its eye, sweeping forward.
  let sweep = (Z + 0.16) / (0.3 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let forehead = smoothstep(0.16, 0.36, X + 0.25 * strand) * smoothstep(-0.08, 0.02, Z);
  c = mix(c, vec3f(0.5, 0.435, 0.35) * (1.0 + 1.5 * bristle * detail), 0.8 * forehead);
  let lores = (1.0 - smoothstep(0.65, 1.1, length(vec2f((X - 0.33) / 0.11, (Z + 0.03) / 0.14)) + 0.45 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.4, 0.34, 0.26) * (1.0 + 1.5 * bristle * detail), 0.85 * lores);
  // The thin buff line over its eye.
  let over = abs(Z - (0.182 - 0.3 * max(X + 0.02, 0.0))) - 0.02 * smoothstep(-0.13, 0.02, X) * smoothstep(0.32, 0.16, X);
  c = mix(c, vec3f(0.84, 0.72, 0.55), 0.85 * within(over + 0.35 * ragged, max(fine, 0.012)) * smoothstep(-0.13, -0.03, X) * smoothstep(0.32, 0.2, X));

  // Bare yellow skin round its eye, broad and creased toward its beak.
  let ring = length(vec2f(X, Z / 0.94)) - 0.16;
  let along = clamp((X - 0.05) / 0.1, 0.0, 1.0);
  let drop = length(vec2f(X - 0.05 - 0.1 * along, Z + 0.015 - 0.02 * along)) - mix(0.13, 0.095, along);
  let bare = min(ring + 0.04 * ragged, drop + 0.15 * ragged);
  let skin = (1.0 - smoothstep(-0.01, 0.01 + fine, bare)) * (1.0 - smoothstep(0.115, 0.15, Z)) * step(q.w, 5.5);
  let creases = 1.0 + detail * (0.16 * (blotch(vec2f(X + 0.4 * Z, Z - 0.3 * X) * 95.0) - 0.5) + 0.1 * (blotch(vec2f(X - 0.5 * Z, Z + 0.5 * X) * 34.0) - 0.5));
  c = mix(c, vec3f(0.87, 0.69, 0.11) * creases * (1.0 - 0.25 * smoothstep(-0.02, 0.0, bare)), skin);

  // Its cere, from its nostril down and back to the corner of its mouth.
  let mouth = -0.28 - 0.33 * max(X - 0.3, 0.0) - 1.2 * max(X - 0.525, 0.0);
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let beak_part = step(0.5, q.w) * step(q.w, 2.5);
  let rear_edge = 0.385 - 0.2 * smoothstep(-0.14, -0.25, Z) + 0.3 * max(Z + 0.07, 0.0);
  let cere = smoothstep(-0.025, 0.02, X - rear_edge + 0.08 * bristle) * step(mouth, Z) * max(beak_part, smoothstep(-0.02, -0.05, Z + 0.06 * bristle));
  c = mix(c, waxy(X, Z), cere);
  let fold = 0.02 * smoothstep(0.12, 0.2, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.12, X) * (1.0 - smoothstep(0.36, 0.46, X));
  c = mix(c, waxy(X, Z), gape);
  if (beak_part > 0.5 || X > 0.3) {
    let uneven = 0.022 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
    let edge = 0.564 - 1.92 * max(-Z - 0.127, 0.0) + uneven;
    let hook = step(0.555, X); // past its lower half, down to its point
    let upper = smoothstep(-0.012 - fine, 0.012 + fine, X - edge) * max(step(mouth, Z), hook) * max(cere, beak_part);
    let lower = beak_part * smoothstep(mouth + 0.004, mouth - 0.01, Z) * (1.0 - hook);
    let tip = smoothstep(0.06, 0.27, length(vec2f(X - 0.48, 0.9 * (Z + 0.25))) + 0.05 * (blotch(vec2f(X, Z) * 15.0) - 0.5));
    let horn = mix(vec3f(0.5, 0.53, 0.54), vec3f(0.08, 0.08, 0.085), tip);
    c = mix(c, horn * (0.96 + 0.08 * blotch(vec2f(X * 40.0, Z * 12.0))), upper);
    // Its lower half yellow at its root, then blue-grey, darker at its end.
    let under = mix(vec3f(0.74, 0.67, 0.36), mix(vec3f(0.47, 0.49, 0.48), vec3f(0.2, 0.2, 0.21), smoothstep(0.46, 0.55, X)), smoothstep(0.34, 0.42, X + 0.1 * lump));
    c = mix(c, under, lower);
    // Its nostril, round, with the small cone inside it.
    let hole = vec2f(X - 0.437, Z + 0.132);
    c = mix(c, vec3f(0.09, 0.045, 0.03), within(length(hole) - 0.035 - 0.004 * sin(3.0 * atan2(hole.y, hole.x)), fine));
    c = mix(c, vec3f(0.42, 0.25, 0.1), within(length(hole - vec2f(0.004, 0.006)) - 0.011, fine));
  }
  c = mix(c, vec3f(0.06, 0.045, 0.035), 0.8 * within(abs(Z - mouth) - 0.005, fine) * smoothstep(0.2, 0.3, X) * (1.0 - smoothstep(0.52, 0.555, X)));
  return c * form;
}

// Round pale spots in staggered rows, a unit apart, each a little off its
// place: as on a hobby's wing linings. `big` is about half of one's width.
fn spotted(row_in: f32, across_in: f32, big: f32, detail: f32) -> f32 {
  let row = row_in + 0.9 * (blotch(vec2f(across_in * 0.4, row_in * 0.3)) - 0.5);
  let across = across_in + 0.5 * floor(row) + 0.4 * (hawk_hash(vec2f(floor(row), 4.1)) - 0.5);
  let cell = vec2f(floor(row), floor(across));
  let jitter = 0.34 * (vec2f(hawk_hash(cell + 2.3), hawk_hash(cell + 8.7)) - 0.5);
  let at = vec2f(fract(row), fract(across)) - 0.5 - jitter;
  let size = big * (0.6 + 0.65 * hawk_hash(cell + 5.5));
  return mix(3.0 * big * big, 1.0 - smoothstep(0.75, 1.15, length(at / vec2f(0.85, 1.1)) / size), detail);
}

// The long outer feathers of a hobby's hand, from where they leave its
// coverts to the ends of its point.
fn hobby_finger(q: vec4f, detail: f32) -> Plumage {
  let side = abs(q.y);
  let beyond = side - 1.22;
  let f = (0.181 - 0.46 * beyond - q.x) / (0.058 + 0.05 * min(beyond, 0.0) - 0.03 * max(beyond, 0.0)) + 0.5;
  let qu = quills(f);
  let own = hawk_hash(vec2f(qu.z, 14.0));
  let along = side * 22.0 - q.x * 9.0 + 0.7 * own + 0.2 * sin(q.x * 31.0 + side * 9.0);
  let ends = 1.0 - smoothstep(1.16, 1.36, side + 0.1 * (own - 0.5)); // their ends plain
  let first = max(smoothstep(0.75, 1.15, f), 1.0 - smoothstep(1.0, 1.25, side)); // and the front edge of the first
  let spots = ovals(along, fract(f), own, 0.27) * ends * first;
  let gap = qu.x * detail * (1.0 - smoothstep(1.2, 1.3, side));
  let grey = HOBBY_HAND * (0.92 + 0.16 * own) + 0.035 * qu.y * detail;
  let rim = qu.x * detail * smoothstep(1.2, 1.3, side); // the thin pale rims of their ends
  return Plumage(
    mix(mix(grey, HOBBY_HAND * 0.55, 0.55 * gap), HOBBY_EDGE, 0.12 * rim),
    mix(mix(mix(mix(HOBBY_LINING, HOBBY_QUILL, ends * first), HOBBY_OVAL, mix(0.28 * ends, 0.85 * spots, detail)), HOBBY_STREAK, 0.5 * gap), HOBBY_SPOT, 0.2 * rim));
}

// A hobby's feathers, as hawk_plumage.
fn hobby_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  var above = HOBBY_SLATE;
  var below = HOBBY_CREAM;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let edge_of = 0.05 * (blotch(vec2f(side * 21.0, 4.0)) - 0.5) + 0.07 * (blotch(vec2f(side * 60.0, c * 30.0)) - 0.5);
      let coverts = 1.0 - smoothstep(0.5, 0.57, c + 0.6 * smoothstep(0.72, 1.15, side) + edge_of);
      let over = 1.0 - smoothstep(0.62, 0.66, c + 0.72 * smoothstep(0.72, 1.15, side) + edge_of);
      let hand = smoothstep(0.6, 1.05, side);
      // One feather to each notch of its trailing edge.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let f = (side - 0.2 + slant) / 0.074;
      let qu = quills(f);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      // Above: plain slate coverts in scales, each with a hair of a pale edge.
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let row = 15.0 * (c - 0.35 * c * c) + 0.25 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.5 * ruffled; // longer behind
      let place = side / 0.037 + 0.3 * sin(c * 10.0 + side * 6.0) + 0.8 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let worn = 0.3 + 0.7 * blotch(vec2f(side * 24.0, c * 11.0 + 9.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.86 + 0.28 * sc.z, detail);
      var covert_above = mix(mix(HOBBY_SLATE, HOBBY_HAND, 0.6 * hand) * tone, HOBBY_HOOD, 0.5 * sc.y * detail);
      covert_above = mix(covert_above, HOBBY_EDGE, mix(0.06, 0.45 * sc.x * worn, detail));
      // Its flight feathers plain, darker toward its hand, their ends narrowly pale.
      var quill_above = mix(HOBBY_SLATE * 0.85, HOBBY_HAND, 0.2 + 0.8 * hand) * (0.92 + 0.16 * own);
      quill_above = mix(quill_above, HOBBY_HAND * 0.6, 0.6 * gap) + 0.025 * qu.y * detail;
      quill_above = mix(quill_above, HOBBY_EDGE, 0.55 * smoothstep(0.965, 0.995, c) * (1.0 - 0.6 * hand));
      let outer = hobby_finger(q, detail);
      let out_here = smoothstep(0.98, 1.12, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));
      above = mix(mix(quill_above, outer.above, out_here), covert_above, over);
      // Beneath: dark linings, spotted cream in rows, small and close at the
      // leading edge, which is buff, larger behind.
      let rows = 30.0 * c - 19.0 * c * c;
      let spot = spotted(rows, side / 0.034, 0.41, detail);
      let sooty = blotch(vec2f(side * 17.0, c * 6.0 + 2.0)); // some paler than others
      var covert_below = mix(HOBBY_LINING * (0.85 + 0.3 * sooty), mix(HOBBY_OVAL * 0.85, HOBBY_SPOT, 0.15 + 0.5 * sooty), 0.66 * spot);
      covert_below = mix(covert_below, HOBBY_SPOT * vec3f(0.95, 0.9, 0.8), 0.6 * smoothstep(0.07, 0.01, c));
      // Behind them its flight feathers, a row of buff ovals down each, their
      // last quarter plain and dark, their ends with a thin pale rim.
      let phase = 0.25 * own + 0.16 * sin(side * 6.0 + 1.1);
      let plain = smoothstep(0.8, 0.86, c + 0.04 * (own - 0.5));
      let spots = ovals(c * 13.0 + phase, fract(f), own, 0.27) * (1.0 - plain);
      var quill_below = mix(HOBBY_QUILL * (0.92 + 0.16 * own), HOBBY_OVAL, mix(0.3 * (1.0 - plain), 0.9 * spots, detail));
      quill_below = mix(quill_below, HOBBY_LINING, 0.4 * plain);
      quill_below = mix(quill_below, HOBBY_STREAK, 0.5 * gap);
      quill_below = mix(quill_below, HOBBY_SPOT, 0.4 * smoothstep(0.97, 0.995, c));
      below = mix(mix(quill_below, outer.below, out_here), covert_below, coverts);
    }
    case 2u: { // a finger, its end plain and dark
      let t = q.w; // 0 at its root, 1 at its tip
      let feather = hobby_finger(q, detail);
      above = mix(feather.above, HOBBY_HAND * 0.65, 0.6 * smoothstep(0.5, 0.95, t));
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, feather.below, smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: twelve feathers, the middle two plain, the rest barred
      let u = q.w; // 0 at the body, 1 at its end
      let ray = atan2(q.y, 0.15 - q.x);
      let fq = quills(ray / 0.0315 + 0.1 * sin(u * 6.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let shift = 0.3 * own + 0.12 * sin(ray * 31.0 + 0.7) + 0.25 * (blotch(vec2f(ray * 75.0, u * 14.0)) - 0.5);
      let warped = u * 11.0 + shift;
      let pale = bars(warped, 1.0, 0.45, 0.36 + 0.16 * hawk_hash(vec2f(fq.z, floor(warped + 0.45)))) * smoothstep(0.88, 0.8, u + 0.05 * own);
      let outside = smoothstep(0.028, 0.036, abs(ray));
      let last = 1.0 - 0.14 * pow(min(side / 0.15, 1.0), 2.4);
      let tip = smoothstep(-0.026, -0.01, u - last + 0.014 * own + 0.01 * sin(q.y * 210.0));
      above = mix(HOBBY_SLATE * (1.0 + 0.2 * own), HOBBY_OVAL * 0.8, mix(0.05, 0.13 * pale, detail) * outside);
      above = mix(mix(above, HOBBY_HAND * 0.8, 0.45 * fan) + 0.03 * fq.y * detail, HOBBY_EDGE, 0.45 * tip);
      below = mix(HOBBY_QUILL * 0.95, mix(HOBBY_OVAL, vec3f(0.62, 0.59, 0.53), 0.6), mix(0.35, 0.75 * pale, detail));
      below = mix(mix(below, HOBBY_STREAK, 0.4 * fan), HOBBY_SPOT, 0.6 * tip);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: slate feathers thinly edged, plain, a little bluer on its rump.
      let across = q.y * 28.0;
      let row = -q.x * 20.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let worn = 0.25 + 0.75 * blotch(vec2f(across, q.x * 26.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.88 + 0.24 * sc.z, detail);
      let rump = smoothstep(0.02, -0.22, q.x);
      above = mix(mix(HOBBY_SLATE, vec3f(0.33, 0.345, 0.38), rump) * tone, HOBBY_HOOD, 0.4 * sc.y * detail);
      above = mix(above, HOBBY_EDGE, mix(0.06, 0.42 * sc.x * worn, detail));
      // Beneath: cream, with bold streaks that run on from feather to feather,
      // closest at its sides; then, from its rear belly, plain rust.
      let loose = 0.93 + 0.14 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      let line = round * 4.6 + 1.1 * (blotch(vec2f(q.x * 13.0, round * 2.3)) - 0.5) + 0.3 * (blotch(vec2f(q.x * 38.0, round * 5.0 + 9.0)) - 0.5);
      let which = floor(line);
      // Each feather's streak a drop, broadest near its end: they run on from
      // one to the next, or break off.
      let down = -q.x * 11.0 + 5.0 * hawk_hash(vec2f(which, 6.1));
      let drop = fract(down);
      let run = smoothstep(0.0, 0.6, drop) * smoothstep(1.0, 0.82, drop) * (0.55 + 0.6 * hawk_hash(vec2f(which, floor(down))));
      let sides = smoothstep(-1.45, -0.5, ang);
      let thick = (0.1 + 0.62 * run) * mix(0.75, 1.2, sides);
      let streaks = mix(0.4 * mix(0.75, 1.2, sides), 1.0 - smoothstep(thick - 0.1, thick + 0.1, abs(fract(line) - 0.5) * 2.0 + 0.2 * (blotch(vec2f(q.x * 90.0, line * 6.0)) - 0.5)), detail)
        * smoothstep(0.31, 0.24, q.x + 0.03 * (hawk_hash(vec2f(which, 2.7)) - 0.5));
      let breast = mix(HOBBY_CREAM * loose, HOBBY_STREAK, 0.92 * streaks);
      let fine_shafts = drops(-q.x * 14.0, q.y * 34.0, 0.16, 0.5, detail);
      let rust = mix(HOBBY_RUST * loose, HOBBY_STREAK, 0.12 * fine_shafts);
      below = mix(breast, rust, smoothstep(-0.03, -0.17, q.x + 0.1 * (blotch(vec2f(q.x * 14.0, round * 6.0)) - 0.5)));
      if (q.x > 0.23) {
        let head = hobby_head(q, ang, shade, detail, pixel);
        let mingled = 0.03 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.25, 0.31, q.x + mingled));
        below = mix(below, head, smoothstep(0.26, 0.32, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The merlin (Falco columbarius), an adult male, its colours sampled from
// photographs of real ones, its breast after a painting, as no photograph of a
// European male's was found: above, blue-grey, each feather with a thin black
// line down its shaft and a hair-thin pale edge, its hand nearly black; its
// tail blue-grey, with a broad black band before its narrow white end; its
// crown grey, finely streaked, a thin white line over its eye, hardly a
// moustache, and a broken rusty collar round its nape. Beneath, rusty buff with
// narrow dark drops down it, its throat white; its wings dark beneath, in close
// rows of buff ovals, its tail dark with narrow pale bars.
const MERLIN_BLUE = vec3f(0.37, 0.425, 0.515); // its back
const MERLIN_EDGE = vec3f(0.6, 0.62, 0.65); // round each feather above
const MERLIN_SHAFT = vec3f(0.085, 0.085, 0.1); // the line down it
const MERLIN_HAND = vec3f(0.16, 0.16, 0.18); // its long outer feathers above
const MERLIN_WHITE = vec3f(0.9, 0.88, 0.82); // its throat
const MERLIN_BUFF = vec3f(0.83, 0.68, 0.5); // its breast
const MERLIN_RUST = vec3f(0.7, 0.465, 0.265); // the sides of it, its collar and trousers
const MERLIN_STREAK = vec3f(0.24, 0.155, 0.11); // the drops down it
const MERLIN_LINING = vec3f(0.24, 0.175, 0.14); // its wing linings
const MERLIN_QUILL = vec3f(0.22, 0.185, 0.165); // its long feathers beneath
const MERLIN_OVAL = vec3f(0.6, 0.49, 0.37); // the ovals on them
const MERLIN_SPOT = vec3f(0.74, 0.64, 0.5); // the spots on its linings

// A merlin's head, painted as a hobby's, but without its hood.
fn merlin_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - MERLIN_FACE.x) / MERLIN_FACE.z;
  let Z = (q.z - MERLIN_FACE.y) / MERLIN_FACE.z;
  let fine = max(pixel / MERLIN_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(FACE_YELLOW * vec3f(1.0, 1.02, 1.3), vec3f(0.07, 0.06, 0.05), 0.92 * smoothstep(0.09, 0.13, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.095, 0.06, 0.045), 0.62, 0.125, fine);
  }
  let form = mix(mix(0.76, 1.0, smoothstep(0.1, -0.9, X)), 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 11.9, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.22 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 6.0 + own_side, flow * 56.0)) - 0.5;
  let hair = blotch(vec2f(X * 14.0 + 3.0, flow * 150.0)) - 0.5;
  let h = hackles(16.0 * log(1.0 + back), ang * 13.0);
  let feather = mix(1.0, (0.86 + 0.2 * h.x) * (0.92 + 0.16 * h.z), detail);
  let ragged = (0.09 * strand + 0.05 * hair) * mix(0.4, 1.0, detail);

  // Its cheek pale buff, finely streaked down its feathers; its throat white.
  let run = smoothstep(-0.06, 0.2, strand + 0.6 * hair);
  let throat = smoothstep(-0.3, -0.42, Z + 0.6 * ragged) * smoothstep(-0.85, -1.05, ang + 0.5 * ragged);
  var c = mix(mix(MERLIN_WHITE, MERLIN_BUFF, 0.55), MERLIN_WHITE, throat) * feather;
  let cheek = smoothstep(-0.05, -0.2, X) * smoothstep(-0.75, -0.5, X) * smoothstep(0.02, -0.12, Z) * smoothstep(-0.62, -0.4, Z);
  c = mix(c, vec3f(0.31, 0.27, 0.245), mix(0.45, 0.2 + 0.7 * run, detail) * mix(0.75, 1.0, cheek) * (1.0 - throat));
  // Its moustache no more than a smudge of closer streaks beneath its eye.
  let tash = smoothstep(0.13, 0.02, abs(X - 0.03 - 0.3 * (Z + 0.4)) + ragged) * smoothstep(-0.19, -0.25, Z) * smoothstep(-0.68, -0.5, Z + ragged);
  c = mix(c, vec3f(0.23, 0.205, 0.195), tash * mix(0.45, 0.35 + 0.5 * run, detail));
  // A dark line back from its eye, fraying as it goes, round behind its cheek.
  let line = Z - 0.03 + 0.16 * smoothstep(-0.1, -0.7, X);
  let behind = smoothstep(0.1, 0.05, abs(line) + 0.7 * ragged) * smoothstep(-0.08, -0.15, X) * smoothstep(-0.72, -0.5, X);
  c = mix(c, vec3f(0.17, 0.15, 0.15), 0.9 * behind * (1.0 + 0.6 * hair * detail));
  // Its crown blue-grey, a black line down each narrow feather.
  let top = 0.19 - 0.09 * smoothstep(0.0, -0.6, X) - 0.45 * smoothstep(-0.55, -0.95, X);
  // Between its eyes the crown runs down to its cere.
  let middle = smoothstep(0.24, 0.13, abs(q.y) / MERLIN_FACE.z + ragged) * smoothstep(0.12, 0.24, X) * smoothstep(0.49, 0.4, X + 0.5 * ragged) * smoothstep(-0.06, 0.04, Z);
  let crown = max(smoothstep(-0.03, 0.03, Z - top + ragged), 0.85 * middle);
  let lines = drops(back * 7.0, flow * 40.0 + own_side, 0.92, 0.85, detail);
  let grey = mix(MERLIN_BLUE * vec3f(0.92, 0.86, 0.82) * feather * (1.0 + 0.5 * hair * detail), MERLIN_SHAFT, max(0.85 * lines, 0.6 * detail * smoothstep(0.02, 0.2, strand)));
  c = mix(c, grey, crown);
  // Its collar, rusty, broken by dark streaks, across its nape and up its sides.
  let nape = smoothstep(-0.62, -0.74, X + ragged) * smoothstep(-1.16, -1.02, X + 0.8 * ragged) * smoothstep(-0.75, -0.45, Z + ragged);
  let broken = mix(0.35, max(lines, smoothstep(-0.02, 0.18, strand + 0.4 * hair)), detail);
  c = mix(c, mix(MERLIN_RUST * vec3f(0.95, 0.98, 1.1) * feather, MERLIN_HAND * 1.4, 0.8 * broken), 0.8 * nape);
  let shoulder = smoothstep(-1.04, -1.14, X + 0.8 * ragged) * smoothstep(-0.35, -0.15, Z + ragged);
  c = mix(c, grey, shoulder);
  // Its forehead and the line over its eye whitish, the line thin, frayed behind.
  let sweep = (Z + 0.16) / (0.3 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let forehead = smoothstep(0.33, 0.47, X + 0.25 * strand) * smoothstep(-0.08, 0.02, Z) * (1.0 - 0.8 * middle);
  c = mix(c, vec3f(0.76, 0.72, 0.64) * (1.0 + 1.0 * bristle * detail), 0.8 * forehead);
  let lores = (1.0 - smoothstep(0.65, 1.1, length(vec2f((X - 0.32) / 0.13, (Z + 0.05) / 0.15)) + 0.45 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.62, 0.57, 0.49) * (1.0 + 1.3 * bristle * detail), 0.85 * lores);
  let over = abs(Z - 0.175 + 0.12 * max(X, 0.0) + 0.09 * smoothstep(0.0, -0.6, X)) - 0.036 * smoothstep(-0.7, -0.3, X);
  c = mix(c, MERLIN_WHITE * (1.0 + 0.5 * hair * detail), 0.85 * within(over + 0.6 * ragged, max(fine, 0.015)) * smoothstep(-0.68, -0.45, X) * smoothstep(0.4, 0.3, X) * (1.0 - middle));

  // Bare yellow skin round its eye, a little broader toward its beak.
  let ring = length(vec2f(X, Z / 0.94)) - 0.155;
  let along = clamp((X - 0.05) / 0.08, 0.0, 1.0);
  let drop = length(vec2f(X - 0.05 - 0.08 * along, Z + 0.02 - 0.01 * along)) - mix(0.125, 0.07, along);
  let bare = min(ring + 0.04 * ragged, drop + 0.15 * ragged);
  let skin = (1.0 - smoothstep(-0.01, 0.01 + fine, bare)) * (1.0 - smoothstep(0.115, 0.15, Z)) * step(q.w, 5.5);
  let creases = 1.0 + detail * (0.16 * (blotch(vec2f(X + 0.4 * Z, Z - 0.3 * X) * 95.0) - 0.5) + 0.1 * (blotch(vec2f(X - 0.5 * Z, Z + 0.5 * X) * 34.0) - 0.5));
  c = mix(c, vec3f(0.86, 0.7, 0.2) * creases * (1.0 - 0.25 * smoothstep(-0.02, 0.0, bare)), skin);

  // Its cere, from its nostril down and back to the corner of its mouth.
  let mouth = -0.229 - 0.29 * max(X - 0.317, 0.0) - 0.45 * max(X - 0.53, 0.0);
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let beak_part = step(0.5, q.w) * step(q.w, 2.5);
  let rear_edge = 0.385 - 0.17 * smoothstep(-0.1, -0.21, Z) + 0.3 * max(Z + 0.07, 0.0);
  let cere = smoothstep(-0.025, 0.02, X - rear_edge + 0.08 * bristle) * step(mouth, Z) * max(beak_part, smoothstep(-0.02, -0.05, Z + 0.06 * bristle));
  c = mix(c, waxy(X, Z), cere);
  let fold = 0.02 * smoothstep(0.12, 0.2, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.12, X) * (1.0 - smoothstep(0.36, 0.46, X));
  c = mix(c, waxy(X, Z), gape);
  if (beak_part > 0.5 || X > 0.3) {
    let uneven = 0.022 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
    let edge = 0.564 - 1.6 * max(-Z - 0.127, 0.0) + uneven;
    let hook = step(0.6, X); // past its lower half, down to its point
    let upper = smoothstep(-0.012 - fine, 0.012 + fine, X - edge) * max(step(mouth, Z), hook) * max(cere, beak_part);
    let lower = beak_part * smoothstep(mouth + 0.004, mouth - 0.01, Z) * (1.0 - hook);
    let tip = smoothstep(0.06, 0.25, length(vec2f(X - 0.48, 0.9 * (Z + 0.2))) + 0.05 * (blotch(vec2f(X, Z) * 15.0) - 0.5));
    let horn = mix(vec3f(0.5, 0.54, 0.6), vec3f(0.08, 0.08, 0.09), tip);
    c = mix(c, horn * (0.96 + 0.08 * blotch(vec2f(X * 40.0, Z * 12.0))), upper);
    // Its lower half yellow at its root, then blue-grey, darker at its end.
    let under = mix(vec3f(0.74, 0.67, 0.36), mix(vec3f(0.47, 0.49, 0.5), vec3f(0.2, 0.2, 0.22), smoothstep(0.48, 0.59, X)), smoothstep(0.34, 0.42, X + 0.1 * lump));
    c = mix(c, under, lower);
    // Its nostril, round, with the small cone inside it.
    let hole = vec2f(X - 0.428, Z + 0.127);
    c = mix(c, vec3f(0.09, 0.045, 0.03), within(length(hole) - 0.033 - 0.004 * sin(3.0 * atan2(hole.y, hole.x)), fine));
    c = mix(c, vec3f(0.42, 0.25, 0.1), within(length(hole - vec2f(0.004, 0.006)) - 0.011, fine));
  }
  c = mix(c, vec3f(0.06, 0.045, 0.035), 0.8 * within(abs(Z - mouth) - 0.005, fine) * smoothstep(0.2, 0.3, X) * (1.0 - smoothstep(0.56, 0.6, X)));
  return c * form;
}

// The long outer feathers of a merlin's hand, as hobby_finger.
fn merlin_finger(q: vec4f, detail: f32) -> Plumage {
  let side = abs(q.y);
  let beyond = side - 1.08;
  let f = (0.149 - 0.07 * beyond - q.x) / (0.06 + 0.05 * min(beyond, 0.0) - 0.02 * max(beyond, 0.0)) + 0.5;
  let qu = quills(f);
  let own = hawk_hash(vec2f(qu.z, 14.0));
  let along = side * 19.0 - q.x * 8.0 + 0.7 * own + 0.2 * sin(q.x * 31.0 + side * 9.0);
  let ends = 1.0 - smoothstep(1.17, 1.3, side + 0.1 * (own - 0.5)); // their ends plain
  let spots = ovals(along, fract(f), own, 0.33) * ends;
  let gap = qu.x * detail * (1.0 - smoothstep(1.06, 1.16, side));
  let grey = MERLIN_HAND * (0.92 + 0.16 * own) + 0.035 * qu.y * detail;
  let rim = qu.x * detail * smoothstep(1.06, 1.16, side); // the thin pale rims of their ends
  return Plumage(
    mix(mix(grey, MERLIN_HAND * 0.55, 0.55 * gap), MERLIN_EDGE, 0.2 * rim),
    mix(mix(mix(MERLIN_QUILL * 0.9, MERLIN_OVAL, mix(0.35 * ends, 0.9 * spots, detail)), MERLIN_SHAFT, 0.5 * gap), MERLIN_SPOT, 0.12 * rim));
}

// A merlin's feathers, as hawk_plumage.
fn merlin_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  var above = MERLIN_BLUE;
  var below = MERLIN_BUFF;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let edge_of = 0.05 * (blotch(vec2f(side * 21.0, 4.0)) - 0.5) + 0.07 * (blotch(vec2f(side * 60.0, c * 30.0)) - 0.5);
      let coverts = 1.0 - smoothstep(0.5, 0.57, c + 0.6 * smoothstep(0.6, 1.02, side) + edge_of);
      let over = 1.0 - smoothstep(0.62, 0.66, c + 0.72 * smoothstep(0.6, 1.02, side) + edge_of);
      let hand = smoothstep(0.55, 0.9, side + 0.25 * (c - 0.5));
      // One feather to each notch of its trailing edge.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let f = (side - 0.2 + slant) / 0.072;
      let qu = quills(f);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      // Above: blue-grey coverts in scales, a thin black line down most of them.
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let row = 14.0 * (c - 0.35 * c * c) + 0.25 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.5 * ruffled; // longer behind
      let place = side / 0.042 + 0.3 * sin(c * 10.0 + side * 6.0) + 0.8 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let worn = 0.3 + 0.7 * blotch(vec2f(side * 24.0, c * 11.0 + 9.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.88 + 0.24 * sc.z, detail);
      let shafts = drops(row, place * 2.4, 0.42, 0.95, detail);
      var covert_above = mix(mix(MERLIN_BLUE, MERLIN_HAND, 0.75 * hand) * tone, MERLIN_SHAFT, 0.3 * sc.y * detail);
      covert_above = mix(covert_above, MERLIN_EDGE, mix(0.05, 0.35 * sc.x * worn, detail));
      covert_above = mix(covert_above, MERLIN_SHAFT, 0.75 * shafts);
      // Its flight feathers blue-grey by its body, blackish in its hand.
      var quill_above = mix(MERLIN_BLUE * 0.88, MERLIN_HAND, 0.1 + 0.9 * hand) * (0.92 + 0.16 * own);
      quill_above = mix(quill_above, MERLIN_HAND * 0.6, 0.6 * gap) + 0.025 * qu.y * detail;
      quill_above = mix(quill_above, MERLIN_EDGE, 0.6 * smoothstep(0.965, 0.995, c));
      let outer = merlin_finger(q, detail);
      let out_here = smoothstep(0.85, 0.98, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));
      above = mix(mix(quill_above, outer.above, out_here), covert_above, over);
      // Beneath: brown linings, closely spotted.
      let rows = 28.0 * c - 18.0 * c * c;
      let spot = spotted(rows, side / 0.036, 0.38, detail);
      let sooty = blotch(vec2f(side * 17.0, c * 6.0 + 2.0)); // some paler than others
      var covert_below = mix(MERLIN_LINING * (0.85 + 0.3 * sooty), mix(MERLIN_OVAL, MERLIN_SPOT, 0.2 + 0.6 * sooty), 0.62 * spot);
      covert_below = mix(covert_below, MERLIN_SPOT * vec3f(0.95, 0.88, 0.78), 0.5 * smoothstep(0.06, 0.01, c));
      // Behind them its flight feathers, a row of ovals down each to near its end.
      let phase = 0.25 * own + 0.16 * sin(side * 6.0 + 1.1);
      let plain = smoothstep(0.89, 0.94, c + 0.04 * (own - 0.5));
      let spots = ovals(c * 13.0 + phase, fract(f), own, 0.33) * (1.0 - plain);
      var quill_below = mix(MERLIN_QUILL * (0.92 + 0.16 * own), MERLIN_OVAL, mix(0.38 * (1.0 - plain), 0.9 * spots, detail));
      quill_below = mix(quill_below, MERLIN_SHAFT, 0.45 * gap);
      quill_below = mix(quill_below, MERLIN_SPOT, 0.45 * smoothstep(0.97, 0.995, c));
      below = mix(mix(quill_below, outer.below, out_here), covert_below, coverts);
    }
    case 2u: { // a finger, its end plain and dark
      let t = q.w; // 0 at its root, 1 at its tip
      let feather = merlin_finger(q, detail);
      above = mix(feather.above, MERLIN_HAND * 0.65, 0.6 * smoothstep(0.5, 0.95, t));
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, feather.below, smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: a broad dark band before its white end
      let u = q.w; // 0 at the body, 1 at its end
      let ray = atan2(q.y, 0.15 - q.x);
      let fq = quills(ray / 0.0305 + 0.1 * sin(u * 6.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let shift = 0.3 * own + 0.12 * sin(ray * 31.0 + 0.7) + 0.25 * (blotch(vec2f(ray * 75.0, u * 14.0)) - 0.5);
      let last = 1.0 - 0.13 * pow(min(side / 0.15, 1.0), 2.4);
      let near = u - last; // 0 at each feather's end
      let tip = smoothstep(-0.043, -0.03, near + 0.014 * own + 0.008 * sin(q.y * 210.0));
      let band = smoothstep(-0.225, -0.2, near + 0.02 * own + 0.012 * shift);
      let warped = u * 7.0 + shift;
      // Above, only broken dark bars before the band; beneath, pale ones on dark.
      let faint = bars(warped, 1.0, 0.2, 0.3) * (0.35 + 0.65 * hawk_hash(vec2f(fq.z, floor(warped + 0.2)))) * (1.0 - band);
      above = mix(MERLIN_BLUE * vec3f(1.06, 1.06, 1.04) * (1.0 + 0.16 * own), MERLIN_SHAFT, mix(0.12, 0.5 * faint, detail) * (1.0 - band));
      above = mix(above, MERLIN_SHAFT, 0.92 * band);
      above = mix(mix(above, MERLIN_HAND * 0.6, 0.4 * fan) + 0.03 * fq.y * detail, MERLIN_WHITE, 0.88 * tip);
      let pale = bars(warped, 1.0, 0.7, 0.34) * (1.0 - band);
      below = mix(vec3f(0.17, 0.13, 0.115), vec3f(0.62, 0.53, 0.42), mix(0.28 * (1.0 - band), 0.85 * pale, detail));
      below = mix(mix(below, MERLIN_SHAFT, 0.4 * fan), MERLIN_WHITE, 0.85 * tip);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: blue-grey scales, each with a black line down it, plainer and
      // bluer on its rump.
      let across = q.y * 25.0;
      let row = -q.x * 17.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let worn = 0.25 + 0.75 * blotch(vec2f(across, q.x * 26.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.9 + 0.2 * sc.z, detail);
      let rump = smoothstep(0.02, -0.22, q.x);
      above = mix(mix(MERLIN_BLUE, vec3f(0.42, 0.485, 0.58), rump) * tone, MERLIN_SHAFT, 0.28 * sc.y * detail);
      above = mix(above, MERLIN_EDGE, mix(0.05, 0.32 * sc.x * worn, detail));
      above = mix(above, MERLIN_SHAFT, 0.85 * drops(row, place * 2.4, 0.42, 0.95, detail) * (1.0 - 0.5 * rump));
      // Beneath: buff, rustier at its sides, with narrow drops down it, closest
      // on its flanks, thin and few behind.
      let loose = 0.93 + 0.14 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      let sides = smoothstep(-1.35, -0.35, ang + 0.3 * (blotch(vec2f(q.x * 12.0, round * 5.0)) - 0.5));
      let rear = smoothstep(0.0, -0.22, q.x);
      let ground = mix(MERLIN_BUFF * mix(vec3f(1.0), vec3f(1.05, 1.1, 1.18), rear), MERLIN_RUST, 0.05 + 0.6 * sides) * loose;
      let lane = round * 5.2 + 0.8 * (blotch(vec2f(q.x * 13.0, round * 2.3)) - 0.5);
      let streaks = max(
        drops(-q.x * 9.0, lane * 1.35, mix(0.95, 0.5, rear), mix(0.95, 0.4, rear) * mix(0.85, 1.2, sides), detail),
        drops(-q.x * 10.0 + 4.3, lane * 1.35 + 7.4, mix(0.7, 0.3, rear), mix(0.8, 0.35, rear), detail));
      below = mix(ground, MERLIN_STREAK, 0.88 * streaks * smoothstep(0.34, 0.26, q.x));
      if (q.x > 0.21) {
        let head = merlin_head(q, ang, shade, detail, pixel);
        let mingled = 0.03 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.23, 0.29, q.x + mingled));
        below = mix(below, head, smoothstep(0.24, 0.31, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The sparrowhawk (Accipiter nisus), an adult male, its colours sampled from
// photographs of real ones: above, slate blue, nearly plain, its tail with
// faint dark bands; its cheeks and flanks rust; beneath, white crossed by fine
// rusty bars, but for the white coverts under its tail; its flight feathers and
// tail pale beneath with a few broad dark bars.
const SPARROWHAWK_SLATE = vec3f(0.33, 0.375, 0.43); // its back
const SPARROWHAWK_EDGE = vec3f(0.19, 0.215, 0.25); // round each feather above
const SPARROWHAWK_CROWN = vec3f(0.27, 0.305, 0.355);
const SPARROWHAWK_BROWN = vec3f(0.29, 0.305, 0.33); // its flight feathers and tail above
const SPARROWHAWK_WHITE = vec3f(0.87, 0.84, 0.79); // beneath
const SPARROWHAWK_RUST = vec3f(0.69, 0.42, 0.26); // its cheeks and flanks
const SPARROWHAWK_BAR = vec3f(0.55, 0.32, 0.2); // the fine bars beneath
const SPARROWHAWK_QUILL = vec3f(0.7, 0.67, 0.62); // its flight feathers beneath
const SPARROWHAWK_RUNG = vec3f(0.3, 0.26, 0.23); // and their bars

// A sparrowhawk's head: a slate-blue crown, with no white eyebrow but a thin
// rusty one, and a small white spot at its nape, which its feathers half hide;
// its cheek plain rust, running round behind; its chin and throat pale, finely
// streaked; a very large orange-yellow eye in a yellow ring; a greenish yellow
// cere, and a beak blue-grey at its root and black at its ridge and hook.
fn sparrowhawk_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - SPARROWHAWK_FACE.x) / SPARROWHAWK_FACE.z;
  let Z = (q.z - SPARROWHAWK_FACE.y) / SPARROWHAWK_FACE.z;
  let fine = max(pixel / SPARROWHAWK_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(FACE_YELLOW * vec3f(1.0, 1.02, 1.6), vec3f(0.08, 0.075, 0.07), 0.85 * smoothstep(0.1, 0.15, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.96, 0.56, 0.09), 0.57, 0.145, fine);
  }
  let form = mix(0.7, 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 23.1, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.2 * X * smoothstep(0.3, -0.3, ang);
  let strand = blotch(vec2f(X * 6.0 + own_side, flow * 56.0)) - 0.5;
  let hair = blotch(vec2f(X * 14.0 + 3.0, flow * 150.0)) - 0.5;
  let ragged = (0.08 * strand + 0.045 * hair) * mix(0.4, 1.0, detail);
  let h = hackles(16.0 * log(1.0 + back), ang * 10.0);
  let feather = mix(1.0, (0.8 + 0.28 * h.x) * (0.9 + 0.2 * h.z), detail);

  // Its cheek rust, paling to its throat, which has fine dark streaks.
  let throat = smoothstep(-0.55, -1.15, ang + 1.2 * ragged);
  let streak = drops(back * 7.0, flow * 38.0 + own_side, 0.7, 0.75, detail);
  let rust = SPARROWHAWK_RUST * feather * (1.0 + 0.3 * hair * detail);
  var c = mix(rust, mix(mix(SPARROWHAWK_WHITE, SPARROWHAWK_RUST, 0.32) * mix(1.0, feather, 0.6), SPARROWHAWK_BAR, 0.6 * streak), 0.8 * throat);
  // Paler under its eye and along its mouth.
  c = mix(c, mix(SPARROWHAWK_WHITE, SPARROWHAWK_RUST, 0.4) * feather, 0.6 * (1.0 - smoothstep(0.5, 1.0, length(vec2f((X - 0.22) / 0.3, (Z + 0.25) / 0.13)) + strand)));
  // Its crown and the back of its ear, slate; between them rust breaks through.
  let run = clamp((0.35 - X) / 0.75, 0.0, 1.0);
  let border = 0.03 + 0.09 * run - 0.2 * smoothstep(-0.3, -0.95, X);
  let slate = SPARROWHAWK_CROWN * mix(1.0, feather, 0.8) * (1.0 + 0.4 * hair * detail);
  let over = Z - border + 1.4 * ragged;
  let brow = (1.0 - smoothstep(0.0, 0.035, abs(over - 0.03) - 0.012)) * smoothstep(0.42, 0.25, X) * smoothstep(-0.7, -0.25, X);
  c = mix(c, slate, 0.95 * smoothstep(-0.03, 0.05, over));
  c = mix(c, rust * 1.05, 0.5 * brow);
  let ear = 1.0 - smoothstep(0.4, 1.05, length(vec2f((X + 0.42) / 0.3, (Z + 0.06) / 0.15)) + 1.5 * strand);
  c = mix(c, slate, 0.55 * ear);
  // The white spot at its nape, patchy.
  let spot = 1.0 - smoothstep(0.45, 1.0, length(vec2f((X + 0.72) / 0.13, (abs(q.y) / SPARROWHAWK_FACE.z - 0.1) / 0.2)) + 1.8 * strand);
  c = mix(c, SPARROWHAWK_WHITE * 0.95, 0.5 * spot * smoothstep(0.02, 0.12, Z));

  // Before its eye, pale bristles sweep up to its cere.
  let sweep = (Z + 0.14) / (0.28 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let lores = (1.0 - smoothstep(0.65, 1.05, length(vec2f((X - 0.33) / 0.2, (Z + 0.07) / 0.13)) + 0.4 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.5, 0.47, 0.43) * (1.0 + 1.1 * bristle * detail), 0.85 * lores);

  // Its cere, its feathers growing in over its back edge.
  let mouth = -0.205 - 0.24 * X * X;
  let rear = 0.462 - 0.45 * max(-Z - 0.03, 0.0);
  let front = 0.552 - 0.5 * max(-Z - 0.1, 0.0) + 0.02 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
  let cere = smoothstep(-0.025, 0.02, X - rear + 0.07 * bristle) * step(mouth, Z);
  let skin = mix(waxy(X, Z), vec3f(0.74, 0.7, 0.3), 0.6);
  c = mix(c, skin, cere);
  if ((q.w > 0.5 && q.w < 2.5) || X > 0.38) {
    let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front) * max(cere, step(0.5, q.w) * step(q.w, 2.5));
    let dark = smoothstep(0.05, 0.16, length(vec2f(X - 0.5, 0.9 * (Z + 0.23))) + 0.03 * (blotch(vec2f(X, Z) * 17.0) - 0.5));
    c = mix(c, mix(vec3f(0.5, 0.57, 0.63), vec3f(0.06, 0.066, 0.08), dark), horn);
    // Its nostril, an oval in the cere.
    let hole = vec2f(X - 0.482, Z + 0.115);
    let slant = vec2f(0.8 * hole.x - 0.6 * hole.y, 0.6 * hole.x + 0.8 * hole.y);
    c = mix(c, vec3f(0.045, 0.04, 0.03), within((length(slant / vec2f(0.034, 0.02)) - 1.0) * 0.025, fine));
  }
  // The yellow corner of its mouth, back to beneath its eye.
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let fold = 0.015 * smoothstep(0.1, 0.2, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.1, X) * (1.0 - smoothstep(0.36, 0.44, X));
  c = mix(c, waxy(X, Z), gape);
  c = mix(c, vec3f(0.05, 0.04, 0.03), 0.85 * within(abs(Z - mouth) - 0.006, fine) * step(0.14, X) * (1.0 - step(0.54, X)));
  return c * form;
}

// The long outer feathers of a sparrowhawk's hand, from where they leave its
// coverts to the ends of its fingers: each barred across, out of step with the
// next.
fn sparrowhawk_finger(q: vec4f, detail: f32) -> Plumage {
  let side = abs(q.y);
  let beyond = max(side - 1.0, 0.0);
  let f = quills(((q.x + 0.08 * beyond) / (1.0 + beyond) + 0.184) / 0.0787); // they spread as they go
  let along = side * 13.0 + 0.9 * hawk_hash(vec2f(f.z, 14.0)) + 0.12 * sin(q.x * 190.0 + side * 40.0) + 0.1 * sin(q.x * 83.0);
  let barred = bars(along, 1.0, 0.0, 0.34 + 0.2 * hawk_hash(vec2f(f.z, floor(along)))) * detail;
  let gap = f.x * detail * (1.0 - smoothstep(1.04, 1.1, side));
  return Plumage(
    mix(SPARROWHAWK_BROWN * 0.88, SPARROWHAWK_EDGE, 0.42 * barred + 0.5 * gap),
    mix(SPARROWHAWK_QUILL, SPARROWHAWK_RUNG, 0.8 * barred + 0.4 * gap));
}

// A sparrowhawk's feathers, as hawk_plumage.
fn sparrowhawk_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let close = 1.0 - smoothstep(0.004, 0.012, pixel); // its bars are finer than other birds', and fade sooner
  var above = SPARROWHAWK_SLATE;
  var below = SPARROWHAWK_WHITE;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      // Its coverts give way sooner over the hand, whose feathers run out into its fingers.
      let coverts = 1.0 - smoothstep(0.46, 0.55, c + 0.5 * smoothstep(0.75, 1.06, side) + 0.03 * sin(side * 31.0 + 2.0 * sin(side * 9.0)));
      let hand = smoothstep(0.65, 1.1, side);
      // One feather to each notch of its trailing edge.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let qu = quills((side - 0.2 + slant) / 0.06);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      // Above: slate coverts, plain, each edged darker, no two quite one grey.
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let row = c * 9.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.9 * ruffled;
      let place = side / 0.046 + 0.4 * sin(c * 10.0 + side * 6.0) + 1.3 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let worn = 0.35 + 0.65 * blotch(vec2f(side * 24.0, c * 11.0 + 9.0));
      let sc = scales(row, place, 0.0) * detail;
      let tone = 0.9 + 0.2 * mix(0.5, hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row)))), detail);
      let covert_above = mix(SPARROWHAWK_SLATE * tone, SPARROWHAWK_EDGE, (0.42 * sc.x + 0.15 * sc.z) * worn);
      // Its flight feathers browner, their bars hardly showing.
      let phase = 0.2 * own + 0.16 * sin(side * 6.0 + 1.1) + 0.05 * sin(side * 21.0);
      let spacing = 1.0 + 0.1 * (hawk_hash(vec2f(qu.z, 8.0)) - 0.5);
      let rung = floor(c * 10.0 * spacing + phase);
      let width = 0.3 + 0.22 * hawk_hash(vec2f(qu.z, rung));
      let wavy = phase + 0.05 * sin(side * 97.0 + c * 14.0) + 0.05 * sin(side * 61.0);
      let barred = bars(c, 10.0 * spacing, wavy, width) * detail; // under its coverts, not seen
      var quill_above = mix(SPARROWHAWK_BROWN, SPARROWHAWK_SLATE, 0.45 * (1.0 - hand)) * (0.93 + 0.14 * own);
      quill_above = mix(quill_above, SPARROWHAWK_EDGE, 0.34 * barred + 0.6 * gap);
      quill_above = mix(quill_above + 0.03 * qu.y * detail, SPARROWHAWK_QUILL * 0.8, 0.3 * smoothstep(0.965, 0.995, c));
      let outer = sparrowhawk_finger(q, detail);
      let out_here = smoothstep(0.92, 1.03, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));
      above = mix(mix(quill_above, outer.above, out_here), covert_above, coverts);
      // Beneath: white linings, closely and finely barred; flight feathers with
      // a ladder of broader bars each, that fail toward their pale ends, where
      // the light comes through.
      let lining = wavebars(c * 25.0, side / 0.052, 0.42, close) * smoothstep(0.0, 0.05, c);
      let covert_below = mix(mix(SPARROWHAWK_WHITE, SPARROWHAWK_RUST, 0.2) * 0.86, mix(SPARROWHAWK_BAR, SPARROWHAWK_RUNG, 0.6), 0.85 * lining);
      let ends = smoothstep(0.84, 0.97, c + 0.04 * (own - 0.5));
      var quill_below = mix(SPARROWHAWK_QUILL, SPARROWHAWK_RUNG, 0.75 * barred * (1.0 - 0.8 * ends) + 0.35 * gap);
      quill_below = mix(quill_below, SPARROWHAWK_WHITE, 0.55 * ends * (1.0 - 0.6 * qu.x));
      below = mix(mix(quill_below, outer.below, out_here), covert_below, coverts);
    }
    case 2u: { // a finger, its end darker
      let t = q.w; // 0 at its root, 1 at its tip
      let barred = sparrowhawk_finger(q, detail);
      let end = smoothstep(0.65, 0.95, t);
      above = mix(barred.above, SPARROWHAWK_EDGE * 0.8, 0.7 * end);
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, mix(barred.below, SPARROWHAWK_RUNG * 0.8, 0.6 * end), smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: held nearly closed, square, with five broad bands, plain beneath, faint above, and a narrow pale tip
      let u = q.w; // 0 at the body, 1 at its end
      let fq = quills(q.y / 0.026 + 0.5 + 0.12 * sin(u * 7.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let shift = 0.16 * own + 0.07 * sin(q.y * 47.0 + 0.7) + 0.12 * (blotch(vec2f(q.y * 60.0, u * 14.0)) - 0.5);
      let warped = u * 5.3 + 0.6 * shift;
      let bands = bars(warped, 1.0, 0.25, 0.36 + 0.12 * hawk_hash(vec2f(fq.z, floor(warped + 0.25)))) * smoothstep(0.08, 0.2, u) * detail;
      let last = 1.0 - 0.03 * pow(min(side / 0.15, 1.0), 6.0);
      let tip = smoothstep(-0.026, -0.01, u - last + 0.012 * own + 0.012 * sin(q.y * 170.0));
      above = mix(SPARROWHAWK_BROWN, SPARROWHAWK_EDGE, 0.5 * bands + 0.4 * fan);
      above = mix(above + 0.03 * fq.y * detail, SPARROWHAWK_WHITE * 0.85, 0.7 * tip);
      below = mix(SPARROWHAWK_QUILL * 0.88, SPARROWHAWK_RUNG * 0.72, 0.85 * bands + 0.2 * fan);
      below = mix(below, SPARROWHAWK_WHITE, tip);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: slate feathers edged darker, its neck darker into its crown.
      // Told by how far out they are, not which side, its two sides would mirror.
      let across = q.y * 26.0;
      let row = -q.x * 19.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let worn = 0.35 + 0.65 * blotch(vec2f(across, q.x * 26.0));
      let sc = scales(row, place, 0.0) * detail;
      let tone = 0.88 + 0.24 * mix(0.5, hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row)))), detail);
      above = mix(SPARROWHAWK_SLATE * tone, SPARROWHAWK_EDGE, (0.42 * sc.x + 0.15 * sc.z) * worn);
      above = mix(above, SPARROWHAWK_CROWN, 0.6 * smoothstep(0.05, 0.22, q.x));
      // Beneath: fine wavering bars, rufous on its breast and browner toward its
      // legs, running together into plain rust down its flanks; the long
      // coverts under its tail plain white.
      let plain = smoothstep(-0.27, -0.36, q.x + 0.05 * (blotch(vec2f(q.x * 60.0, ang * 5.0)) - 0.5));
      let barring = wavebars(-q.x * (37.0 + 8.0 * q.x), round * 2.3, 0.4, close) * (1.0 - plain);
      let loose = 0.93 + 0.12 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      let flank = smoothstep(0.85, 1.4, abs(round) + 0.35 * (blotch(vec2f(q.x * 14.0, round * 4.0)) - 0.5)) * (1.0 - plain) * smoothstep(-0.3, -0.1, q.x);
      let ground = mix(SPARROWHAWK_WHITE, SPARROWHAWK_RUST, 0.8 * flank + 0.1 * (1.0 - plain));
      let ink = mix(SPARROWHAWK_BAR, SPARROWHAWK_RUNG, 0.25 + 0.5 * smoothstep(0.05, -0.2, q.x));
      below = mix(ground * mix(1.0, loose, detail), ink, 0.85 * barring * (1.0 - 0.45 * flank));
      if (q.x > 0.17) {
        let head = sparrowhawk_head(q, ang, shade, detail, pixel);
        let mingled = 0.03 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.19, 0.26, q.x + mingled));
        below = mix(below, head, smoothstep(0.19, 0.26, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The golden eagle (Aquila chrysaetos), an adult, its colours sampled from
// photographs of real ones: dark brown, its nape and the back of its neck
// golden; above, a pale band of worn coverts along each wing; beneath, brown
// linings before grey flight feathers, marbled whitish toward their roots, with
// a dark band behind; its long fingers nearly black; its tail grey and marbled
// at its base, with a broad dark end.
const EAGLE_BROWN = vec3f(0.21, 0.158, 0.122); // its back and linings
const EAGLE_DARK = vec3f(0.12, 0.09, 0.075); // its breast, and round each feather
const EAGLE_TAWNY = vec3f(0.42, 0.315, 0.22); // the edges of many feathers
const EAGLE_WORN = vec3f(0.74, 0.62, 0.47); // the band along its wing
const EAGLE_GOLD = vec3f(0.55, 0.37, 0.21); // its nape
const EAGLE_BLACK = vec3f(0.085, 0.078, 0.08); // its fingers
const EAGLE_QUILL = vec3f(0.25, 0.215, 0.195); // its flight feathers above
const EAGLE_GREY = vec3f(0.46, 0.44, 0.425); // and beneath
const EAGLE_WHITE = vec3f(0.8, 0.77, 0.72); // their marbling

// A golden eagle's head: its forehead and crown dark, golden behind, in long
// pointed feathers down its nape; pale grey bristles before its eye, which is
// yellow brown under a hard brow; its cheek and throat dark brown; a yellow
// cere, the yellow corner of its mouth reaching back to beneath its eye; its
// big beak blue-grey at its root and black at its hook.
fn eagle_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - EAGLE_FACE.x) / EAGLE_FACE.z;
  let Z = (q.z - EAGLE_FACE.y) / EAGLE_FACE.z;
  let fine = max(pixel / EAGLE_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(vec3f(0.55, 0.44, 0.2), vec3f(0.05, 0.04, 0.035), smoothstep(-0.02, 0.05, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.78, 0.56, 0.2), 0.45, 0.093, fine);
  }
  let form = mix(0.72, 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 19.3, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.2 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 5.0 + own_side, flow * 52.0)) - 0.5;
  let hair = blotch(vec2f(X * 13.0 + 3.0, flow * 150.0)) - 0.5;
  let ragged = (0.1 * strand + 0.05 * hair) * mix(0.4, 1.0, detail);
  // Its feathers narrow and pointed, longer toward its nape.
  let h = hackles(13.0 * log(1.0 + back), ang * 12.0);
  let feather = mix(1.0, (0.62 + 0.5 * h.x) * (0.82 + 0.36 * h.z), detail);

  // Brown, darker on its throat and forehead, golden behind.
  let gold = smoothstep(-0.05, -0.65, X + 0.55 * max(-Z - 0.05, 0.0) - 0.25 * smoothstep(0.25, 0.4, Z) + 1.6 * ragged) * smoothstep(-0.95, -0.25, ang + ragged);
  var ground = mix(EAGLE_BROWN * 1.35, EAGLE_TAWNY * 0.72, smoothstep(0.35, -0.3, X) * smoothstep(-0.35, 0.0, Z));
  ground = mix(ground, mix(EAGLE_GOLD * 1.1, EAGLE_WORN, 0.6 * h.x * h.x * detail), gold);
  let forehead = smoothstep(-0.1, 0.2, X + ragged) * smoothstep(0.1, 0.2, Z + 0.1 * X + ragged);
  ground = mix(ground, EAGLE_DARK * 1.15, 0.8 * forehead);
  let throat = smoothstep(-0.16, -0.3, Z + 1.3 * ragged);
  ground = mix(ground, EAGLE_DARK * 1.2, 0.75 * throat * (1.0 - 0.8 * gold));
  var c = 1.2 * ground * feather * (1.0 + 0.45 * hair * detail);
  // A thin dark shaft down some of the golden ones.
  let shaft = drops(back * 6.0, flow * 30.0 + own_side, 0.55, 0.55, detail);
  c = mix(c, EAGLE_BROWN * 0.8, 0.5 * gold * shaft);
  // Dark behind its eye, under the end of its brow.
  let behind = 1.0 - smoothstep(0.3, 1.0, length(vec2f((X + 0.16) / 0.15, (Z - 0.015) / 0.045)) + strand);
  c = mix(c, EAGLE_DARK, 0.7 * behind * step(q.w, 5.5));

  // Before its eye, pale bristles sweep forward and up to its cere, dark skin between.
  let sweep = (Z + 0.16) / (0.3 + max(0.5 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let lores = (1.0 - smoothstep(0.7, 1.05, length(vec2f((X - 0.25) / 0.19, (Z - 0.03) / 0.14)) + 0.4 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.6, 0.57, 0.51) * (1.0 + 1.3 * bristle * detail), 0.88 * lores);
  let corner = 1.0 - smoothstep(0.4, 1.0, length(vec2f((X - 0.115) / 0.045, (Z - 0.015) / 0.045)) + 0.5 * bristle);
  c = mix(c, waxy(X, Z) * 0.75, 0.7 * corner * step(q.w, 0.5));

  // Its cere, its bristles growing in over its back edge.
  let mouth = -0.094 - 0.3 * max(0.3 - X, 0.0) - 0.22 * max(X - 0.42, 0.0);
  let rear = 0.36 + 0.04 * smoothstep(0.0, -0.1, Z);
  let front = 0.487 - 0.55 * max(-Z, 0.0) - 0.15 * max(Z, 0.0) + 0.02 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
  let cere = smoothstep(-0.025, 0.02, X - rear + 0.07 * bristle) * step(mouth, Z);
  c = mix(c, mix(waxy(X, Z), vec3f(0.8, 0.74, 0.36), 0.55), cere);
  if ((q.w > 0.5 && q.w < 2.5) || X > 0.38) {
    let bare = step(0.5, q.w) * step(q.w, 2.5);
    let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front) * max(cere, bare);
    // Blue-grey, darkening to black well before its hook.
    let dark = smoothstep(0.07, 0.2, length(vec2f(X - 0.46, 0.8 * (Z - 0.02))) + 0.035 * (blotch(vec2f(X, Z) * 17.0) - 0.5));
    let low = bare * smoothstep(mouth - 0.004, mouth - 0.02, Z) * step(X, 0.6);
    let grey = mix(vec3f(0.5, 0.55, 0.59), vec3f(0.05, 0.053, 0.065), dark);
    c = mix(c, mix(grey, mix(waxy(X, Z), vec3f(0.42, 0.46, 0.5), smoothstep(0.38, 0.46, X)), low), max(horn, low));
    // Its nostril, a slanted slit in the cere.
    let hole = vec2f(X - 0.425, Z - 0.035);
    let slant = vec2f(0.75 * hole.x + 0.66 * hole.y, 0.75 * hole.y - 0.66 * hole.x);
    c = mix(c, vec3f(0.05, 0.04, 0.02), within((length(slant / vec2f(0.036, 0.015)) - 1.0) * 0.022, fine));
  }
  // The yellow corner of its mouth, a thick fold back to beneath its eye.
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let fold = 0.03 * smoothstep(0.08, 0.17, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.08, X) * (1.0 - smoothstep(0.4, 0.48, X));
  c = mix(c, waxy(X, Z), gape);
  c = mix(c, vec3f(0.05, 0.04, 0.03), 0.85 * within(abs(Z - mouth) - 0.005, fine) * step(0.13, X) * (1.0 - step(0.58, X)));
  return c * form;
}

// A golden eagle's feathers, as hawk_plumage.
fn eagle_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let own_side = select(0.0, 13.7, q.y > 0.0); // its two wings are not alike
  var above = EAGLE_BROWN;
  var below = EAGLE_DARK;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let hand = smoothstep(0.7, 1.1, side);
      // One feather to each notch of its trailing edge.
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let qu = quills((side - 0.2 + slant) / 0.057);
      let own = hawk_hash(vec2f(qu.z + own_side, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      let edge = 0.03 * sin(side * 31.0 + 2.0 * sin(side * 9.0));
      let coverts = 1.0 - smoothstep(0.5, 0.56, c + 0.42 * smoothstep(0.8, 1.14, side) + edge);
      // Its coverts, in rows, no two feathers quite one brown.
      let ruffled = blotch(vec2f(side * 13.0 + own_side, c * 5.0)) - 0.5;
      let row = c * 19.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.9 * ruffled;
      let place = side / 0.029 + 0.4 * sin(c * 10.0 + side * 6.0) + 1.3 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row) + own_side, floor(place + 0.5 * floor(row))));
      let tone = 0.86 + 0.28 * mix(0.5, feather, detail);
      // Above: many edged tawny, and along the middle of the arm worn pale.
      let band = (1.0 - smoothstep(0.06, 0.17, abs(c - 0.36 + 0.06 * sin(side * 5.0)) + 0.05 * ruffled)) * smoothstep(0.14, 0.3, side) * smoothstep(0.98, 0.7, side);
      let frayed = blotch(vec2f(side * 60.0 + own_side, c * 16.0)) - 0.5;
      let bleached = band * mix(0.5, smoothstep(0.2, 0.95, 0.55 * feather + 0.3 + 0.9 * ruffled + 0.9 * frayed), detail);
      var covert_above = mix(EAGLE_BROWN * tone, EAGLE_TAWNY, 0.55 * sc.x * (0.3 + 0.7 * feather));
      covert_above = mix(covert_above, EAGLE_WORN * (0.85 + 0.3 * feather), 0.85 * bleached);
      covert_above = mix(covert_above, EAGLE_DARK, 0.45 * sc.z);
      covert_above = mix(covert_above, EAGLE_BLACK * 1.5, 0.55 * hand);
      // Its flight feathers: marbled toward their roots, plain dark at their ends.
      let grain = blotch(vec2f((side + 0.07 * c) * 95.0 + own_side, c * 26.0)) * 0.6 + blotch(vec2f(side * 40.0, c * 60.0 + own_side)) * 0.4;
      let steps_in = bars(c, 9.0, 0.35 * own + 0.1 * sin(side * 97.0), 0.42);
      let marble = mix(0.45, smoothstep(0.32, 0.62, grain + 0.35 * (steps_in - 0.5)), detail);
      let ends = smoothstep(0.75, 0.83, c + 0.03 * (own - 0.5)); // the band along its trailing edge
      var quill_above = mix(EAGLE_QUILL, EAGLE_GREY * 0.8, 0.4 * marble * (1.0 - ends) * (0.3 + 0.7 * own)) * (0.85 + 0.3 * own);
      quill_above = mix(quill_above, EAGLE_BLACK, 0.4 * ends + 0.55 * gap);
      let black = smoothstep(0.98, 1.12, side + 0.1 * (0.5 - c) + 0.03 * (own - 0.5));
      above = mix(mix(quill_above, EAGLE_BLACK * (1.0 + 0.6 * qu.y * detail), max(black, 0.6 * hand)), covert_above, coverts);
      // Beneath: linings brown, flecked tawny, darker toward their back; a row
      // of long grey coverts; then the flight feathers.
      let fleck = drops(c * 13.0, side / 0.03 + own_side, 0.5, 0.9, detail);
      let deep = smoothstep(0.28, 0.42, c + 0.03 * ruffled);
      var covert_below = mix(mix(EAGLE_BROWN, EAGLE_TAWNY, 0.12 + 0.3 * smoothstep(0.35, 0.75, blotch(vec2f(side * 22.0 + own_side, c * 9.0)))), EAGLE_DARK * 1.15, 0.75 * deep) * tone;
      covert_below = mix(covert_below, EAGLE_TAWNY * 1.1, 0.5 * fleck * (0.4 + 0.6 * feather));
      let long_ones = smoothstep(0.4, 0.45, c + 0.3 * smoothstep(0.8, 1.14, side) + edge);
      covert_below = mix(covert_below, mix(EAGLE_GREY * 0.92, EAGLE_DARK * 1.6, 0.6 * gap + 0.35 * sc.x), long_ones);
      let pale = marble * (0.35 + 0.65 * blotch(vec2f(side * 7.0 + own_side, 2.0))) * smoothstep(0.85, 0.55, c);
      var quill_below = mix(EAGLE_GREY * (0.85 + 0.3 * own), EAGLE_WHITE, 0.75 * pale);
      quill_below = mix(quill_below, EAGLE_DARK * 1.7, (1.0 - marble) * 0.4 * detail * smoothstep(0.85, 0.6, c));
      quill_below = mix(quill_below, EAGLE_DARK * 1.5, 0.82 * ends);
      quill_below = mix(quill_below, EAGLE_DARK, 0.45 * gap);
      let outer = mix(EAGLE_GREY * 0.8, EAGLE_BLACK * 1.3, smoothstep(1.02, 1.12, side));
      below = mix(mix(quill_below, outer * (1.0 - 0.35 * gap), smoothstep(0.95, 1.06, side + 0.1 * (0.5 - c))), covert_below, coverts);
    }
    case 2u: { // a finger: nearly black, greyer beneath toward its root
      let t = q.w; // 0 at its root, 1 at its tip
      let sheen = 0.9 + 0.35 * blotch(vec2f(t * 6.0, q.x * 70.0 + own_side));
      above = EAGLE_BLACK * sheen;
      // Inside the hand it is dark all round: there an edge of it can show through.
      below = mix(above, mix(EAGLE_GREY * 0.8, EAGLE_BLACK * 1.35, smoothstep(0.25, 0.6, t)) * sheen, smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: marbled grey and white at its base, its end a broad dark band
      let u = q.w; // 0 at the body, 1 at its end
      let way = q.y / max(-0.1 - q.x, 0.05); // which way out from where it fans
      let fq = quills(way / 0.072 + 0.5);
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let grain = blotch(vec2f(way * 85.0, u * 26.0)) * 0.6 + blotch(vec2f(way * 40.0 + 9.0, u * 55.0)) * 0.4;
      let steps_in = bars(u, 7.0, 0.4 * own, 0.42);
      let marble = mix(0.5, smoothstep(0.32, 0.6, grain + 0.4 * (steps_in - 0.5)), detail);
      let end = smoothstep(0.55, 0.62, u + 0.06 * own + 0.05 * (grain - 0.5));
      above = mix(mix(EAGLE_TAWNY * 0.8, EAGLE_GREY * 0.75, smoothstep(0.1, 0.4, u)), EAGLE_WORN * 0.95, 0.45 * marble);
      above = mix(above, EAGLE_QUILL * 0.85, 0.9 * end);
      above = mix(above, EAGLE_DARK, 0.5 * fan);
      below = mix(EAGLE_DARK * 2.1, EAGLE_WHITE, 0.2 + 0.75 * marble);
      below = mix(below, EAGLE_DARK * 1.35 * (1.0 + 0.3 * own), 0.94 * end);
      below = mix(below, EAGLE_DARK, 0.45 * fan);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      // Above: brown feathers edged tawny, no two alike.
      let across = q.y * 26.0;
      let row = -q.x * 21.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row))));
      above = mix(EAGLE_BROWN * (0.7 + 0.6 * mix(0.5, feather, detail)), EAGLE_TAWNY, 0.5 * sc.x * feather);
      above = mix(above, EAGLE_DARK, 0.4 * sc.z);
      above = mix(above, EAGLE_TAWNY * 1.05, 0.6 * smoothstep(-0.3, -0.42, q.x + 0.05 * (feather - 0.5))); // over its tail
      // Beneath: dark brown, some feathers tipped rusty; tawny under its tail.
      let low = -q.x * 24.0 + 1.1 * (blotch(vec2f(round * 3.0, q.x * 9.0)) - 0.5);
      let over = round * 4.2 + 1.2 * (blotch(vec2f(round * 2.0 + 30.0, q.x * 12.0)) - 0.5);
      let tile = scales(low, over, 0.0) * detail;
      let one = hawk_hash(vec2f(floor(low), floor(over + 0.5 * floor(low))));
      below = mix(EAGLE_DARK * 1.25 * (0.75 + 0.5 * mix(0.5, one, detail)), EAGLE_TAWNY, 0.42 * tile.x * one);
      below = mix(below, EAGLE_DARK * 0.8, 0.4 * tile.z);
      let vent = smoothstep(-0.33, -0.42, q.x + 0.05 * (one - 0.5));
      below = mix(below, mix(EAGLE_TAWNY, EAGLE_WORN, 0.45 * one) * (0.85 + 0.3 * tile.x), 0.85 * vent);
      if (q.x > 0.15) {
        let head = eagle_head(q, ang, shade, detail, pixel);
        let mingled = 0.05 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        // The gold runs down the back of its neck.
        above = mix(above, head, smoothstep(0.17, 0.25, q.x + mingled));
        below = mix(below, head, smoothstep(0.2, 0.28, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

// The two sea eagles, adults, their colours sampled from photographs of real ones.
// The white-tailed eagle (Haliaeetus albicilla): mid brown, its head and neck pale
// greyish buff, fading into its body; its coverts above worn pale at their edges;
// its flight feathers dark, above and beneath; its tail white. The bald eagle
// (Haliaeetus leucocephalus): blackish brown all over, but for its white head,
// ending in a ragged edge on its neck, and its white tail with the coverts over it.
const SEA_BROWN = vec3f(0.3, 0.235, 0.18);
const SEA_WORN = vec3f(0.6, 0.51, 0.4); // the edges of its coverts
const SEA_DARK = vec3f(0.125, 0.1, 0.085); // its flight feathers
const SEA_BUFF = vec3f(0.68, 0.6, 0.485); // its head
const BALD_BROWN = vec3f(0.135, 0.102, 0.082);
const BALD_WORN = vec3f(0.33, 0.26, 0.2);
const BALD_DARK = vec3f(0.078, 0.064, 0.058);
const SEA_WHITE = vec3f(0.9, 0.885, 0.85);

// Their heads: a yellow eye, paler than its cere, under a hard brow; the bare skin
// before it yellow in a white-tailed eagle, shaded grey in a bald one; the beak
// yellow all over, huge and deep, its nostril an upright slit; the corner of its
// mouth yellow, back to beneath its eye.
fn sea_eagle_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32, bald: bool) -> vec3f {
  let face = select(SEA_EAGLE_FACE, BALD_FACE, bald);
  let X = (q.x - face.x) / face.z;
  let Z = (q.z - face.y) / face.z;
  let fine = max(pixel / face.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(vec3f(0.72, 0.54, 0.16), vec3f(0.1, 0.08, 0.06), smoothstep(-0.02, 0.05, Z));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, select(vec3f(0.86, 0.68, 0.27), vec3f(0.92, 0.82, 0.48), bald), 0.42, 0.09, fine);
  }
  let form = mix(0.74, 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 19.3, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.2 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 5.0 + own_side, flow * 52.0)) - 0.5;
  let hair = blotch(vec2f(X * 13.0 + 3.0, flow * 150.0)) - 0.5;
  // Its feathers narrow and pointed, longer toward its nape.
  let h = hackles(13.0 * log(1.0 + back), ang * 12.0);
  var c: vec3f;
  if (bald) {
    c = SEA_WHITE * mix(1.0, (0.86 + 0.16 * h.x) * (0.95 + 0.1 * h.z), detail) * (1.0 + 0.12 * hair * detail);
  } else {
    let deep = smoothstep(-0.3, -1.6, X + 0.4 * strand); // browner down its neck
    c = mix(SEA_BUFF, mix(SEA_BROWN, SEA_BUFF, 0.55), deep);
    c *= mix(1.0, (0.66 + 0.42 * h.x) * (0.86 + 0.28 * h.z), detail) * (1.0 + 0.4 * hair * detail);
    let shaft = drops(back * 6.0, flow * 30.0 + own_side, 0.5, 0.55, detail);
    c = mix(c, SEA_BROWN * 0.9, 0.45 * shaft * smoothstep(0.2, -0.3, X));
    c = mix(c, SEA_BROWN, 0.22 * smoothstep(-0.05, -0.3, Z) * smoothstep(-1.0, 0.2, X)); // its cheek
  }
  // The skin before its eye, thinly bristled.
  let sweep = (Z + 0.16) / (0.3 + max(0.5 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let lores = (1.0 - smoothstep(0.6, 1.05, length(vec2f((X - 0.25) / 0.2, (Z - 0.01) / 0.12)) + 0.4 * strand)) * step(q.w, 5.5);
  let skin = select(vec3f(0.7, 0.62, 0.4), vec3f(0.56, 0.55, 0.5), bald);
  c = mix(c, skin * (1.0 + 0.9 * bristle * detail), 0.75 * lores);
  // A shadow under its brow, before and behind its eye.
  let under = 1.0 - smoothstep(0.35, 1.0, length(vec2f((X - 0.01) / 0.2, (Z - 0.02) / 0.075)) + 0.5 * strand);
  c = mix(c, select(SEA_BROWN * 0.8, vec3f(0.3, 0.28, 0.25), bald), 0.6 * under * step(q.w, 0.5));

  // Its cere and beak.
  let mouth = select(-0.112 - 0.24 * max(0.45 - X, 0.0) - 0.1 * max(X - 0.7, 0.0), -0.15 - 0.2 * max(0.45 - X, 0.0) - 0.1 * max(X - 0.7, 0.0), bald);
  let rear = 0.385 + 0.05 * smoothstep(0.0, -0.12, Z) - 0.03 * smoothstep(0.1, 0.2, Z);
  let bare = step(0.5, q.w) * step(q.w, 2.5);
  let cere = max(smoothstep(-0.025, 0.02, X - rear + 0.05 * bristle) * step(mouth, Z), bare);
  let front = 0.565 - 0.3 * max(-Z, 0.0) + 0.02 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
  let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front);
  let uneven = blotch(vec2f(X * 9.0, Z * 17.0 + 3.0)) * 0.6 + blotch(vec2f(X * 31.0, Z * 44.0)) * 0.4;
  let soft = select(vec3f(0.86, 0.71, 0.24), vec3f(0.87, 0.61, 0.09), bald) * (0.86 + 0.25 * uneven);
  var hard = select(vec3f(0.82, 0.72, 0.36), vec3f(0.9, 0.64, 0.12), bald) * (0.88 + 0.2 * uneven);
  hard = mix(hard, hard * vec3f(0.78, 0.76, 0.8), smoothstep(-0.12, -0.27, Z)); // horn at its hook
  c = mix(c, mix(soft, hard, horn), cere);
  c = mix(c, soft * 0.85, 0.35 * cere * within(abs(X - front) - 0.005, 3.0 * fine)); // the step from one to the other
  let hole = vec2f(X - 0.51, Z - select(0.075, 0.045, bald));
  let slant = vec2f(0.94 * hole.x + 0.34 * hole.y, 0.94 * hole.y - 0.34 * hole.x);
  c = mix(c, vec3f(0.09, 0.06, 0.02), cere * within((length(slant / vec2f(0.014, 0.04)) - 1.0) * 0.022, fine));
  // The corner of its mouth, a thick yellow fold back to beneath its eye.
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let reach = select(0.06, -0.02, bald);
  let fold = 0.03 * smoothstep(reach, reach + 0.1, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(reach, X) * (1.0 - smoothstep(0.4, 0.48, X));
  c = mix(c, soft, gape);
  c = mix(c, vec3f(0.12, 0.08, 0.03), 0.8 * within(abs(Z - mouth) - 0.005, fine) * step(reach + 0.05, X) * (1.0 - step(0.86, X)));
  return c * form;
}

// A sea eagle's feathers, as hawk_plumage.
fn sea_eagle_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32, bald: bool) -> Plumage {
  let side = abs(q.y);
  let own_side = select(0.0, 13.7, q.y > 0.0); // its two wings are not alike
  let brown = select(SEA_BROWN, BALD_BROWN, bald);
  let worn = select(SEA_WORN, BALD_WORN, bald);
  let dark = select(SEA_DARK, BALD_DARK, bald);
  var above = brown;
  var below = brown;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let hand = smoothstep(0.75, 1.1, side);
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let qu = quills((side - 0.2 + slant) / 0.057);
      let own = hawk_hash(vec2f(qu.z + own_side, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      let edge = 0.03 * sin(side * 31.0 + 2.0 * sin(side * 9.0));
      let coverts = 1.0 - smoothstep(0.5, 0.56, c + 0.42 * smoothstep(0.8, 1.14, side) + edge);
      // Its coverts, in rows, no two feathers quite one brown.
      let ruffled = blotch(vec2f(side * 13.0 + own_side, c * 5.0)) - 0.5;
      let row = c * 17.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.9 * ruffled;
      let place = side / 0.032 + 0.4 * sin(c * 10.0 + side * 6.0) + 1.3 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row) + own_side, floor(place + 0.5 * floor(row))));
      let tone = 0.82 + 0.36 * mix(0.5, feather, detail);
      // Above: the small ones in front worn palest.
      let faded = smoothstep(0.42, 0.12, c + 0.12 * ruffled) * (1.0 - hand);
      var covert_above = mix(brown * tone, worn, (0.2 + 0.55 * sc.x) * (0.3 + 0.7 * feather));
      covert_above = mix(covert_above, worn, 0.4 * faded * mix(0.5, feather, detail));
      covert_above = mix(covert_above, dark, 0.45 * sc.z + 0.4 * hand);
      var quill_above = mix(dark * (0.9 + 0.45 * own), dark * 0.55, 0.6 * gap);
      quill_above = mix(quill_above, brown, 0.25 * (1.0 - hand) * smoothstep(0.8, 0.55, c));
      above = mix(quill_above, covert_above, coverts);
      // Beneath: brown linings, flecked pale; the flight feathers plain and dark,
      // a little greyer where the light comes through.
      let fleck = drops(c * 13.0, side / 0.03 + own_side, 0.5, 0.9, detail);
      var covert_below = mix(brown * 0.82 * tone, worn, 0.12 + 0.3 * fleck * feather);
      covert_below = mix(covert_below, dark, 0.35 * smoothstep(0.3, 0.45, c));
      let grey = select(vec3f(0.235, 0.21, 0.195), vec3f(0.185, 0.165, 0.155), bald);
      var quill_below = grey * (0.85 + 0.3 * own) * (1.0 + 0.12 * (blotch(vec2f(side * 40.0, c * 9.0)) - 0.5));
      quill_below = mix(quill_below, dark, 0.35 * smoothstep(0.75, 0.95, c) + 0.5 * gap);
      below = mix(quill_below, covert_below, coverts);
    }
    case 2u: { // a finger: dark all along
      let t = q.w; // 0 at its root, 1 at its tip
      let sheen = 0.9 + 0.35 * blotch(vec2f(t * 6.0, q.x * 70.0 + own_side));
      above = dark * 0.8 * sheen;
      below = mix(above, dark * 1.35 * sheen, smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail: white, a little brown at its root and here and there
      let u = q.w; // 0 at the body, 1 at its end
      let way = q.y / max(-0.1 - q.x, 0.05); // which way out from where it fans
      let fq = quills(way / 0.072 + 0.5);
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let grain = blotch(vec2f(way * 60.0, u * 12.0));
      let white = SEA_WHITE * (0.95 + 0.08 * own);
      let root = select(smoothstep(0.34, 0.12, u + 0.14 * (grain - 0.5)), 0.0, bald);
      above = mix(mix(white, brown, 0.8 * root), vec3f(0.5, 0.47, 0.43), 0.5 * fan);
      below = mix(mix(white * 0.94, brown, 0.9 * root), vec3f(0.45, 0.42, 0.38), 0.5 * fan);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z); // and all the way round, 0 beneath, so its two sides differ
      let across = q.y * 26.0;
      let row = -q.x * 21.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row))));
      above = mix(brown * (0.75 + 0.5 * mix(0.5, feather, detail)), worn, (0.1 + 0.55 * sc.x) * feather);
      above = mix(above, dark, 0.4 * sc.z);
      let low = -q.x * 24.0 + 1.1 * (blotch(vec2f(round * 3.0, q.x * 9.0)) - 0.5);
      let over = round * 4.2 + 1.2 * (blotch(vec2f(round * 2.0 + 30.0, q.x * 12.0)) - 0.5);
      let tile = scales(low, over, 0.0) * detail;
      let one = hawk_hash(vec2f(floor(low), floor(over + 0.5 * floor(low))));
      below = mix(brown * 0.85 * (0.75 + 0.5 * mix(0.5, one, detail)), worn, 0.4 * tile.x * one);
      below = mix(below, dark, 0.4 * tile.z);
      let rump = smoothstep(-0.31, -0.37, q.x + 0.05 * (one - 0.5));
      if (bald) { // the coverts over and under its tail white
        above = mix(above, SEA_WHITE * (0.93 + 0.07 * sc.x), rump);
        below = mix(below, SEA_WHITE * (0.93 + 0.07 * tile.x), rump);
      } else {
        above = mix(above, dark * 1.3, 0.5 * rump);
        below = mix(below, dark * 1.2, 0.7 * rump);
      }
      if (q.x > 0.1) {
        let head = sea_eagle_head(q, ang, shade, detail, pixel, bald);
        let lock = blotch(vec2f(q.x * 14.0, round * 7.0 + 40.0)) - 0.5;
        if (bald) {
          let white = smoothstep(0.212, 0.224, q.x + 0.055 * lock + 0.015 * (one - 0.5));
          above = mix(above, head, white);
          below = mix(below, head, white);
        } else { // fading over its neck and breast
          let paler = smoothstep(0.1, 0.33, q.x + 0.09 * lock);
          above = mix(above, head, paler);
          below = mix(below, head, paler);
        }
      }
    }
  }
  return Plumage(above, below);
}

// The osprey, an adult, its colours judged from photographs of real ones: dark
// brown above; white beneath, a band of brown streaks across its breast; its wing
// linings white, a dark patch at each wrist and a dark band along the middle of
// the wing; its flight feathers and tail barred; its head white, streaked on the
// crown, a broad dark stripe through its eye and down the side of its neck.
const OSPREY_BROWN = vec3f(0.205, 0.148, 0.108);
const OSPREY_WORN = vec3f(0.36, 0.28, 0.205);
const OSPREY_DARK = vec3f(0.11, 0.084, 0.07);
const OSPREY_WHITE = vec3f(0.91, 0.895, 0.855);
const OSPREY_BARRED = vec3f(0.66, 0.59, 0.5); // the pale bars of its flight feathers
const OSPREY_SKIN = vec3f(0.6, 0.64, 0.65); // its cere and its feet, pale blue-grey

// Its head: a bright yellow eye, a pale blue-grey cere, a dark beak.
fn osprey_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - OSPREY_FACE.x) / OSPREY_FACE.z;
  let Z = (q.z - OSPREY_FACE.y) / OSPREY_FACE.z;
  let fine = max(pixel / OSPREY_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return vec3f(0.13, 0.11, 0.1);
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.95, 0.76, 0.1), 0.42, 0.095, fine);
  }
  let form = mix(0.76, 1.0, shade);
  let own_side = select(0.0, 17.1, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.2 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 5.0 + own_side, flow * 50.0)) - 0.5;
  let hair = blotch(vec2f(X * 13.0 + 3.0, flow * 140.0)) - 0.5;
  var c = OSPREY_WHITE * (1.0 + 0.1 * hair * detail);
  // Its crown streaked, more thickly toward the nape.
  let streak = drops(max(0.6 - X, 0.0) * 7.0, flow * 34.0 + own_side, 0.55, 0.6, detail);
  let crown = smoothstep(0.15, 0.3, Z + 0.05 * strand) * smoothstep(0.35, 0.0, X);
  c = mix(c, OSPREY_DARK, crown * (0.75 * streak + 0.35 * smoothstep(-0.4, -1.2, X)));
  // The stripe: from before its eye, back and down, broadening.
  let back = max(-X, 0.0);
  let middle = -0.005 - 0.1 * back - 0.05 * back * back;
  let half = 0.1 + 0.07 * min(back, 1.5) + 0.07 * strand;
  let stripe = (1.0 - smoothstep(half - 0.035, half + 0.035, abs(Z - middle))) * smoothstep(0.36, 0.2, X);
  c = mix(c, OSPREY_DARK * (1.0 + 0.6 * hair * detail), stripe);

  // Its cere and beak.
  let mouth = -0.145 - 0.33 * max(0.45 - X, 0.0) - 0.3 * max(X - 0.7, 0.0);
  let rear = 0.39 + 0.05 * smoothstep(0.0, -0.12, Z);
  let bare = step(0.5, q.w) * step(q.w, 2.5);
  let cere = max(smoothstep(-0.025, 0.02, X - rear + 0.04 * strand) * step(mouth, Z), bare);
  let front = 0.575 - 0.22 * max(-Z, 0.0);
  let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front);
  let uneven = blotch(vec2f(X * 11.0, Z * 19.0 + 3.0));
  let soft = OSPREY_SKIN * (0.82 + 0.22 * uneven);
  let hard = vec3f(0.11, 0.115, 0.13) * (0.75 + 0.6 * uneven);
  c = mix(c, mix(soft, hard, horn), cere);
  let hole = vec2f(X - 0.49, Z - 0.035);
  let slant = vec2f(0.82 * hole.x + 0.57 * hole.y, 0.82 * hole.y - 0.57 * hole.x);
  c = mix(c, vec3f(0.07, 0.07, 0.08), cere * within((length(slant / vec2f(0.022, 0.045)) - 1.0) * 0.022, fine));
  // The line of its mouth, back to beneath its eye.
  c = mix(c, vec3f(0.1, 0.09, 0.08), 0.8 * within(abs(Z - mouth) - 0.008, fine) * step(0.12, X) * (1.0 - step(0.7, X)));
  return c * form;
}

// An osprey's feathers, as hawk_plumage.
fn osprey_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let own_side = select(0.0, 13.7, q.y > 0.0); // its two wings are not alike
  var above = OSPREY_BROWN;
  var below = OSPREY_WHITE;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let hand = smoothstep(0.72, 0.95, side);
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let qu = quills((side - 0.18 + slant) / 0.055);
      let own = hawk_hash(vec2f(qu.z + own_side, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      let edge = 0.03 * sin(side * 31.0 + 2.0 * sin(side * 9.0));
      let coverts = 1.0 - smoothstep(0.54, 0.6, c + edge);
      let ruffled = blotch(vec2f(side * 13.0 + own_side, c * 5.0)) - 0.5;
      let row = c * 17.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.9 * ruffled;
      let place = side / 0.032 + 0.4 * sin(c * 10.0 + side * 6.0) + 1.3 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row) + own_side, floor(place + 0.5 * floor(row))));
      // Above: all dark brown, the coverts worn paler at their edges.
      var covert_above = mix(OSPREY_BROWN * (0.84 + 0.32 * mix(0.5, feather, detail)), OSPREY_WORN, 0.5 * sc.x * feather);
      covert_above = mix(covert_above, OSPREY_DARK, 0.45 * sc.z);
      let quill_above = mix(OSPREY_DARK * (0.95 + 0.4 * own), OSPREY_DARK * 0.55, 0.6 * gap);
      above = mix(quill_above, covert_above, coverts);
      // Beneath: the flight feathers barred, dark at their ends.
      let bars = smoothstep(-0.25, 0.25, sin(c * 58.0 + 1.2 * sin(qu.z * 2.3) + 5.0 * own * 0.2));
      var quill_below = mix(OSPREY_DARK * 1.9, OSPREY_BARRED * (0.86 + 0.26 * own), mix(0.55, bars, detail));
      quill_below = mix(quill_below, OSPREY_DARK * 1.3, 0.85 * smoothstep(0.86, 0.96, c));
      quill_below = mix(quill_below, OSPREY_DARK, 0.5 * gap);
      // The linings: white, spotted; a dark band along the middle of the wing
      // and a dark patch at the wrist; mottled out along the hand.
      var lining = OSPREY_WHITE * (0.93 + 0.07 * sc.x);
      let spot = drops(c * 14.0, side / 0.028 + own_side, 0.5, 0.75, detail);
      let ragged = ruffled * 0.14;
      // The band begins further back by the body, and runs forward into the wrist.
      let begins = mix(0.38, 0.24, smoothstep(0.2, 0.6, side));
      let band = smoothstep(begins - 0.05, begins + 0.03, c + 0.6 * ragged) * smoothstep(0.1, 0.2, side);
      lining = mix(lining, OSPREY_DARK * 1.25, band * (0.8 + 0.2 * mix(0.6, step(0.3, feather), detail)));
      lining = mix(lining, OSPREY_DARK, 0.9 * spot * smoothstep(0.1, 0.2, c) * smoothstep(0.2, 0.4, side));
      // The wrist's patch, long from front to back and aslant.
      let wrist = 1.0 - smoothstep(0.8, 1.15, length(vec2f((side - 0.65 + 0.12 * (c - 0.3)) / 0.11, (c - 0.3) / 0.34)) + 1.8 * ragged);
      lining = mix(lining, OSPREY_DARK * (0.9 + 0.5 * feather), wrist);
      lining = mix(lining, mix(OSPREY_DARK * 1.4, OSPREY_BARRED, 0.55 * sc.x + 0.25 * feather), 0.85 * smoothstep(0.68, 0.82, side) * (1.0 - wrist) * smoothstep(0.05, 0.2, c));
      // Its leading edge finely streaked.
      lining = mix(lining, OSPREY_BROWN, 0.6 * (1.0 - smoothstep(0.03, 0.09, c)) * mix(0.6, step(0.45, feather), detail));
      below = mix(quill_below, lining, coverts);
      above = mix(above, OSPREY_DARK, 0.35 * hand);
    }
    case 2u: { // a finger: dark, barred near its root
      let t = q.w; // 0 at its root, 1 at its tip
      let sheen = 0.9 + 0.3 * blotch(vec2f(t * 6.0, q.x * 70.0 + own_side));
      above = OSPREY_DARK * 0.85 * sheen;
      let bars = smoothstep(-0.2, 0.2, sin(t * 26.0));
      below = mix(OSPREY_DARK * 1.3 * sheen, OSPREY_BARRED * 0.8, mix(0.5, bars, detail) * (1.0 - smoothstep(0.3, 0.6, t)));
    }
    case 3u: { // the tail: barred, the last bar the broadest, its very tip pale
      let u = q.w; // 0 at the body, 1 at its end
      let way = q.y / max(-0.12 - q.x, 0.05);
      let fq = quills(way / 0.085 + 0.5);
      let fan = fq.x * detail;
      let grain = blotch(vec2f(way * 60.0, u * 12.0)) - 0.5;
      let v = u + 0.025 * grain;
      let bars = smoothstep(-0.2, 0.2, sin(v * 38.0 - 1.0)) * (1.0 - smoothstep(0.72, 0.76, v));
      let last = smoothstep(0.76, 0.8, v) * (1.0 - smoothstep(0.93, 0.95, v));
      let tip = smoothstep(0.94, 0.96, v);
      let dark = max(mix(0.45, bars, detail), last);
      above = mix(mix(OSPREY_BROWN * 1.3, OSPREY_DARK, 0.7 * dark), OSPREY_WORN, 0.6 * tip);
      below = mix(mix(OSPREY_WHITE * 0.86, OSPREY_DARK * 1.6, dark), OSPREY_WHITE * 0.85, tip);
      above = mix(above, OSPREY_DARK, 0.5 * fan);
      below = mix(below, OSPREY_DARK * 1.6, 0.45 * fan);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z);
      let across = q.y * 28.0;
      let row = -q.x * 23.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row))));
      above = mix(OSPREY_BROWN * (0.82 + 0.36 * mix(0.5, feather, detail)), OSPREY_WORN, 0.45 * sc.x * feather);
      above = mix(above, OSPREY_DARK, 0.4 * sc.z);
      let white = OSPREY_WHITE * (0.94 + 0.06 * sc.x);
      // White up its sides to where the back begins.
      let back = smoothstep(0.02, 0.3, ang + 0.16 * (blotch(vec2f(q.x * 17.0, side * 30.0)) - 0.5));
      // The band across its breast, of short brown streaks.
      let breast = smoothstep(0.07, 0.13, q.x) * (1.0 - smoothstep(0.19, 0.25, q.x));
      let streak = drops(-q.x * 28.0, round * 9.0, 0.6, 0.8, detail);
      below = mix(white, OSPREY_BROWN * 1.25, breast * (0.4 + 0.55 * streak));
      above = mix(below, above, back);
      below = mix(below, above, 0.6 * back);
      if (q.x > 0.17) {
        let head = osprey_head(q, ang, shade, detail, pixel);
        let lock = blotch(vec2f(q.x * 16.0, round * 7.0 + 40.0)) - 0.5;
        let on = smoothstep(0.19, 0.235, q.x + 0.05 * lock);
        above = mix(above, head, on);
        below = mix(below, head, on);
      }
    }
  }
  return Plumage(above, below);
}

// The marsh harrier, an adult male, its colours judged from photographs of real
// ones. Above: brown, its feathers edged tawny, the front of its inner wing
// cream; its flight feathers and the coverts of its hand silver-grey, all but
// the outer ones, which are black; a grey tail. Beneath: buff, streaked, down to
// a chestnut belly; pale wings with a dusky hind edge and black ends.
const HARRIER_BROWN = vec3f(0.235, 0.158, 0.1);
const HARRIER_TAWNY = vec3f(0.52, 0.36, 0.2);
const HARRIER_CREAM = vec3f(0.82, 0.72, 0.55);
const HARRIER_GREY = vec3f(0.585, 0.585, 0.58);
const HARRIER_BLACK = vec3f(0.07, 0.063, 0.062);
const HARRIER_CHESTNUT = vec3f(0.3, 0.155, 0.08);
const HARRIER_PALE = vec3f(0.8, 0.755, 0.675); // its flight feathers from beneath

// Its head: buff, streaked dark, dark about its yellow eye and before it; a
// ruff of short black and white feathers behind its cheek, as an owl's; a yellow
// cere, a slate-black beak.
fn harrier_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32) -> vec3f {
  let X = (q.x - HARRIER_FACE.x) / HARRIER_FACE.z;
  let Z = (q.z - HARRIER_FACE.y) / HARRIER_FACE.z;
  let fine = max(pixel / HARRIER_FACE.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return vec3f(0.09, 0.07, 0.06);
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.93, 0.79, 0.1), 0.42, 0.1, fine);
  }
  let form = mix(0.76, 1.0, shade);
  let own_side = select(0.0, 17.1, q.y > 0.0); // its two sides are not alike
  let flow = 0.45 * ang - 0.2 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 5.0 + own_side, flow * 50.0)) - 0.5;
  let hair = blotch(vec2f(X * 13.0 + 3.0, flow * 140.0)) - 0.5;
  var c = mix(HARRIER_CREAM, HARRIER_TAWNY, 0.3 + 0.45 * strand) * (1.0 + 0.25 * hair * detail);
  // Streaked: finely on its crown, broader down its nape, faintly on its cheek and throat.
  let crown = smoothstep(0.05, 0.22, Z + 0.06 * strand);
  let streak = drops(max(0.7 - X, 0.0) * 6.0, flow * 38.0 + own_side, 0.8, 0.75, detail);
  c = mix(c, HARRIER_BROWN * 0.7, streak * mix(0.4, 0.8, max(crown, smoothstep(-0.5, -0.8, X))));
  // Dark about its eye, before it to its cere, and trailing off behind.
  let around = length(vec2f((X - 0.06) / 0.27, (Z + 0.01) / 0.17)) + 0.5 * strand;
  let lore = length(vec2f((X - 0.3) / 0.2, (Z + 0.08) / 0.13)) + 0.6 * strand;
  let trail = length(vec2f((X + 0.27) / 0.3, (Z + 0.02) / 0.1)) + 0.7 * strand;
  c = mix(c, HARRIER_BLACK * 1.6, 0.85 * (1.0 - smoothstep(0.62, 1.05, around)));
  c = mix(c, HARRIER_BLACK * (2.2 + 2.6 * hair), 0.7 * (1.0 - smoothstep(0.5, 1.2, lore)));
  c = mix(c, HARRIER_BROWN * 0.8, 0.6 * (1.0 - smoothstep(0.6, 1.2, trail)));
  // A pale line under its eye.
  c = mix(c, HARRIER_CREAM * 1.08, 0.6 * within(abs(Z + 0.19 - 0.12 * X) - 0.03, 0.03) * smoothstep(-0.25, 0.0, X) * smoothstep(0.45, 0.3, X));
  // Its ruff, curving down behind the cheek.
  let ruff_at = -0.68 + 0.3 * (Z + 0.22) * (Z + 0.22) + 0.1 * strand;
  let ruff = (1.0 - smoothstep(0.03, 0.13, abs(X - ruff_at) + 0.05 * hair)) * smoothstep(0.24, 0.0, Z) * smoothstep(-0.8, -0.45, Z);
  let speck = smoothstep(0.35, 0.65, blotch(vec2f(X * 11.0 + own_side + 3.0 * Z, Z * 26.0 - 6.0 * X)));
  c = mix(c, mix(HARRIER_BLACK * 1.4, vec3f(0.84, 0.8, 0.73), mix(0.45, speck, detail)), 0.7 * ruff);

  // Its cere and beak.
  let mouth = -0.225 - 0.115 * X - 0.42 * max(X - 0.5, 0.0);
  let rear = 0.465 + 0.05 * smoothstep(0.0, -0.2, Z);
  let bare = step(0.5, q.w) * step(q.w, 2.5);
  let cere = max(smoothstep(-0.025, 0.02, X - rear + 0.04 * strand) * step(mouth, Z), bare);
  let front = 0.655 + 0.45 * min(Z, 0.0);
  let horn = smoothstep(-0.015 - fine, 0.015 + fine, X - front);
  let uneven = blotch(vec2f(X * 11.0, Z * 19.0 + 3.0));
  let hard = mix(vec3f(0.2, 0.21, 0.24), vec3f(0.055, 0.057, 0.065), smoothstep(0.6, 0.74, X)) * (0.75 + 0.5 * uneven);
  // The lower beak's root and the edge of the gape are yellow too.
  c = mix(c, mix(waxy(X, Z), hard, max(horn, smoothstep(0.36, 0.44, X) * step(Z, mouth))), cere);
  let hole = vec2f(X - 0.548, Z + 0.14);
  let slant = vec2f(0.95 * hole.x - 0.31 * hole.y, 0.95 * hole.y + 0.31 * hole.x);
  c = mix(c, vec3f(0.05, 0.04, 0.035), cere * within((length(slant / vec2f(0.045, 0.024)) - 1.0) * 0.024, fine));
  // Black bristles over the back of its cere.
  let bristle = smoothstep(0.55, 0.8, blotch(vec2f((X + 0.5 * Z) * 6.0, (Z - 0.5 * X) * 60.0 + own_side)));
  c = mix(c, HARRIER_BLACK, 0.65 * detail * bristle * smoothstep(0.4, 0.45, X) * smoothstep(0.55, 0.5, X) * step(mouth, Z));
  // The line of its mouth, back to beneath its eye, edged yellow.
  let gape = step(0.08, X) * (1.0 - step(0.66, X));
  c = mix(c, vec3f(0.74, 0.6, 0.25), 0.7 * within(abs(Z - mouth - 0.018) - 0.013, fine) * gape * (1.0 - horn));
  c = mix(c, vec3f(0.08, 0.06, 0.05), 0.85 * within(abs(Z - mouth) - 0.007, fine) * gape);
  return c * form;
}

// A marsh harrier's feathers, as hawk_plumage.
fn harrier_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32) -> Plumage {
  let side = abs(q.y);
  let own_side = select(0.0, 13.7, q.y > 0.0); // its two wings are not alike
  var above = HARRIER_BROWN;
  var below = HARRIER_PALE;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w; // 0 at its leading edge, 1 at its trailing edge
      let slant = 0.07 * (1.0 - c) + 0.003 * sin(c * 9.0 + side * 13.0);
      let qu = quills((side - 0.18 + slant) / 0.07);
      let own = hawk_hash(vec2f(qu.z + own_side, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      let edge = 0.03 * sin(side * 31.0 + 2.0 * sin(side * 9.0));
      let ruffled = blotch(vec2f(side * 13.0 + own_side, c * 5.0)) - 0.5;
      let row = c * 15.0 + 0.4 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.9 * ruffled;
      let place = side / 0.036 + 0.4 * sin(c * 10.0 + side * 6.0) + 1.3 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row) + own_side, floor(place + 0.5 * floor(row))));
      // The outer feathers of its hand are black, from further in toward their ends.
      let black = smoothstep(0.89, 0.95, side + 0.06 * max(c - 0.3, 0.0) + 0.06 * (own - 0.5) + 0.05 * ruffled);
      // Above: brown coverts reach half way back along its arm, and give way
      // to the grey ones of its hand past the wrist.
      let reach = mix(0.6, 0.12, smoothstep(0.3, 0.72, side)) + 0.1 * ruffled;
      let brown = (1.0 - smoothstep(reach - 0.02, reach + 0.03, c + edge)) * (1.0 - smoothstep(0.64, 0.76, side + 0.12 * ruffled));
      var covert_above = mix(HARRIER_BROWN * (0.78 + 0.44 * mix(0.5, feather, detail)), HARRIER_TAWNY, 0.85 * max(sc.x, 0.25) * (0.45 + 0.55 * feather));
      covert_above = mix(covert_above, HARRIER_BROWN * 0.6, 0.45 * sc.z);
      let front_edge = (1.0 - smoothstep(0.06, 0.13, c + 0.12 * ruffled)) * smoothstep(0.7, 0.5, side);
      covert_above = mix(covert_above, HARRIER_CREAM * (0.9 + 0.15 * feather), 0.85 * front_edge);
      var grey = HARRIER_GREY * (0.93 + 0.14 * own);
      grey = mix(grey, HARRIER_GREY * 0.55, 0.55 * gap);
      grey = mix(grey, HARRIER_GREY * 0.5, 0.6 * qu.y * detail);
      grey = mix(grey, HARRIER_GREY * 0.68, 0.5 * smoothstep(0.86, 0.97, c));
      // The feathers next to its body are brown to their ends.
      let tertial = mix(HARRIER_BROWN * (0.75 + 0.4 * own), HARRIER_TAWNY, 0.5 * gap);
      grey = mix(grey, tertial, smoothstep(0.31, 0.2, side + 0.06 * (own - 0.5) - 0.1 * (0.8 - c)));
      let dark = HARRIER_BLACK * (0.85 + 0.45 * own) * (1.0 + 0.4 * qu.y * detail);
      above = mix(mix(grey, dark, black), covert_above, brown);
      // Beneath: pale flight feathers, dusky at their ends, darkest nearest its body.
      var quill_below = HARRIER_PALE * (0.93 + 0.12 * own);
      quill_below = mix(quill_below, HARRIER_GREY * 0.62, 0.4 * gap);
      quill_below = mix(quill_below, HARRIER_GREY * 0.7, 0.3 * qu.y * detail);
      let dusky = smoothstep(0.76, 0.93, c + 0.05 * (own - 0.5)) * mix(0.85, 0.45, smoothstep(0.3, 0.9, side));
      quill_below = mix(quill_below, vec3f(0.27, 0.245, 0.225), dusky);
      quill_below = mix(quill_below, dark, black);
      // Its linings buff, with rusty streaks, more of them toward the front and its body.
      let coverts = 1.0 - smoothstep(0.46, 0.53, c + edge);
      var lining = mix(HARRIER_CREAM, HARRIER_PALE, 0.35 + 0.3 * sc.x) * (0.94 + 0.1 * feather);
      let spot = drops(c * 13.0, side / 0.03 + own_side, 0.6, 0.6, detail);
      lining = mix(lining, HARRIER_CHESTNUT * 1.5, 0.75 * spot * mix(0.3, 1.0, smoothstep(0.4, 0.1, c)) * smoothstep(0.95, 0.5, side));
      lining = mix(lining, HARRIER_TAWNY, 0.4 * (1.0 - smoothstep(0.03, 0.1, c)));
      below = mix(quill_below, lining, coverts * (1.0 - black));
    }
    case 2u: { // a finger: black
      let t = q.w; // 0 at its root, 1 at its tip
      let sheen = 0.85 + 0.35 * blotch(vec2f(t * 6.0, q.x * 70.0 + own_side));
      above = HARRIER_BLACK * sheen;
      below = HARRIER_BLACK * 1.35 * sheen;
    }
    case 3u: { // the tail: plain grey, white and rufous where it begins
      let u = q.w; // 0 at the body, 1 at its end
      let way = q.y / max(-0.1 - q.x, 0.05);
      let fq = quills(way / 0.062 + 0.5);
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 9.0));
      let grain = blotch(vec2f(way * 60.0, u * 12.0)) - 0.5;
      let tip = smoothstep(0.93, 0.98, u + 0.02 * grain);
      above = mix(vec3f(0.56, 0.54, 0.505) * (0.93 + 0.14 * own + 0.06 * grain), HARRIER_CREAM, 0.45 * tip);
      above = mix(above, HARRIER_GREY * 0.58, 0.5 * fan + 0.3 * fq.y * detail);
      let root = 1.0 - smoothstep(0.13, 0.24, u + 0.1 * grain);
      above = mix(above, mix(HARRIER_CREAM * 1.08, HARRIER_TAWNY * 0.9, smoothstep(0.35, 0.7, blotch(vec2f(way * 30.0, u * 26.0)))), root);
      below = mix(vec3f(0.69, 0.655, 0.6) * (0.95 + 0.1 * own), HARRIER_GREY * 0.7, 0.4 * fan);
      below = mix(below, HARRIER_CREAM * 0.95, 0.6 * root);
    }
    default: { // the body
      let ang = atan2(q.z, side); // -pi/2 beneath, 0 at its side, pi/2 on top
      let round = atan2(q.y, -q.z);
      let across = q.y * 28.0;
      let row = -q.x * 21.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let sc = scales(row, place, 0.0) * detail;
      let feather = hawk_hash(vec2f(floor(row), floor(place + 0.5 * floor(row))));
      above = mix(HARRIER_BROWN * (0.78 + 0.44 * mix(0.5, feather, detail)), HARRIER_TAWNY, 0.6 * max(sc.x, 0.2) * feather);
      above = mix(above, HARRIER_BROWN * 0.6, 0.4 * sc.z);
      // Its rump: white and rufous over the root of the tail.
      let rump = smoothstep(-0.3, -0.37, q.x + 0.04 * (feather - 0.5));
      above = mix(above, mix(HARRIER_CREAM * 1.05, HARRIER_TAWNY, 0.7 * feather), rump);
      // Its breast buff with dark brown streaks, thickening into the chestnut of its belly.
      let ragged = blotch(vec2f(q.x * 17.0, round * 5.0)) - 0.5;
      let belly = smoothstep(0.1, -0.1, q.x + 0.09 * ragged);
      let vent = smoothstep(-0.33, -0.42, q.x + 0.05 * ragged);
      let streak = max(drops(-q.x * 17.0, round * 10.0, 0.9, 1.0, detail), drops(-q.x * 23.0 + 5.0, round * 15.0 + 3.0, 0.7, 0.9, detail));
      let buff = mix(HARRIER_CREAM, HARRIER_TAWNY, 0.3 + 0.12 * feather + 0.25 * ragged);
      let chestnut = mix(HARRIER_CHESTNUT, HARRIER_TAWNY, 0.4 * sc.x * feather) * (0.82 + 0.36 * mix(0.5, feather, detail));
      below = mix(mix(buff, mix(HARRIER_BROWN, HARRIER_CHESTNUT, 0.6) * 0.9, 0.85 * streak), mix(chestnut, HARRIER_BROWN * 0.6, 0.5 * streak), belly);
      below = mix(below, HARRIER_CREAM * 0.85, vent);
      let back = smoothstep(-0.05, 0.3, ang + 0.2 * (blotch(vec2f(q.x * 17.0, side * 30.0)) - 0.5));
      above = mix(below, above, back);
      below = mix(below, above, 0.6 * back);
      if (q.x > 0.22) {
        let head = harrier_head(q, ang, shade, detail, pixel);
        let lock = blotch(vec2f(q.x * 16.0, round * 7.0 + 40.0)) - 0.5;
        let on = smoothstep(0.25, 0.31, q.x + 0.05 * lock);
        above = mix(above, head, on);
        below = mix(below, head, on);
      }
    }
  }
  return Plumage(above, below);
}

// The three large falcons, adults, their colours judged from photographs of real
// ones. `kind` is one of their kinds' numbers.
// The gyrfalcon, of the white form: white, its back and wings barred dark grey,
// its flanks and wing linings only specked, the ends of its hands dark.
// The saker: brown above, each feather edged buff; its head pale, streaked, with
// a thin faint moustache; beneath, off-white, spotted dark, its linings dark
// before pale translucent flight feathers.
// The lanner: brownish slate above, its crown rufous behind a black band; a
// thin black moustache; beneath, cream, with few small spots.
struct Large {
  back: vec3f, // above
  edge: vec3f, // round each feather above
  mark: vec3f, // its bars and spots
  ground: vec3f, // beneath
  quill: vec3f, // its long feathers beneath, between their pale bars
  hand: vec3f, // and above
  barred: f32, // how much of its back is barred across
  spots: f32, // how thickly it is spotted beneath
  lining: f32, // and its wing linings
}

fn large_falcon(kind: u32) -> Large {
  if (kind == GYRFALCON_KIND) {
    return Large(vec3f(0.9, 0.89, 0.86), vec3f(0.93, 0.92, 0.89), vec3f(0.16, 0.14, 0.13), vec3f(0.89, 0.88, 0.85), vec3f(0.66, 0.64, 0.61), vec3f(0.62, 0.6, 0.57), 0.5, 0.42, 0.3);
  }
  if (kind == SAKER_KIND) {
    return Large(vec3f(0.31, 0.235, 0.18), vec3f(0.62, 0.49, 0.36), vec3f(0.17, 0.12, 0.095), vec3f(0.85, 0.8, 0.72), vec3f(0.55, 0.49, 0.42), vec3f(0.21, 0.165, 0.135), 0.0, 0.85, 0.8);
  }
  return Large(vec3f(0.31, 0.285, 0.27), vec3f(0.55, 0.49, 0.44), vec3f(0.15, 0.125, 0.12), vec3f(0.88, 0.81, 0.72), vec3f(0.48, 0.44, 0.41), vec3f(0.215, 0.19, 0.18), 0.2, 0.34, 0.3);
}

fn large_falcon_head(q: vec4f, ang: f32, shade: f32, detail: f32, pixel: f32, kind: u32) -> vec3f {
  let gyr = kind == GYRFALCON_KIND;
  let lanner = kind == LANNER_KIND;
  let face = select(FALCON_FACE, LANNER_FACE, lanner);
  let hue = large_falcon(kind);
  let X = (q.x - face.x) / face.z;
  let Z = (q.z - face.y) / face.z;
  let fine = max(pixel / face.z, 0.008);
  if (q.w > 4.5 && q.w < 5.5) { // its lids
    return mix(FACE_YELLOW * vec3f(0.9, 0.96, 1.8), vec3f(0.07, 0.06, 0.05), 0.92 * smoothstep(0.03, 0.09, Z + 0.25 * min(X, 0.0) + 0.02));
  }
  if (q.w > 2.5 && q.w < 4.5) {
    return eyeball(q.w - 3.0, X, Z, vec3f(0.1, 0.06, 0.045), 0.62, select(0.119, 0.108, gyr), fine);
  }
  let form = mix(mix(0.78, 1.0, smoothstep(0.1, -0.9, X)), 1.0, shade);
  let back = max(0.62 - X, 0.0);
  let own_side = select(0.0, 23.9, q.y > 0.0);
  let flow = 0.45 * ang - 0.22 * max(X, -1.0) * smoothstep(0.5, -0.8, ang);
  let strand = blotch(vec2f(X * 6.0 + own_side, flow * 56.0)) - 0.5;
  let hair = blotch(vec2f(X * 14.0 + 3.0, flow * 150.0)) - 0.5;
  let h = hackles(16.0 * log(1.0 + back), ang * 13.0);
  let ragged = (0.09 * strand + 0.05 * hair) * mix(0.4, 1.0, detail);

  // Pale all over at first, its throat whitest, its feathers fine.
  var c = mix(vec3f(0.88, 0.85, 0.8), vec3f(0.84, 0.76, 0.66), select(smoothstep(-0.2, -0.7, X), 0.0, gyr));
  c *= mix(1.0, 0.9 + 0.13 * h.x, detail) * (1.0 + (0.16 * strand + 0.18 * hair) * detail);

  // Its crown: buff and dark in streaks, denser toward its nape; the lanner's
  // rufous, behind a black band over its white brow.
  let crown = smoothstep(0.1, 0.2, Z + ragged) * smoothstep(0.36, 0.2, X + ragged);
  let nape = smoothstep(-0.35, -1.0, X) * smoothstep(-0.45, -0.1, Z + ragged);
  let streaks = drops(back * 7.0, flow * 30.0 + own_side, 0.95, select(1.45, 1.1, gyr), detail);
  if (lanner) {
    let rufous = vec3f(0.47, 0.25, 0.15) * (0.8 + 0.3 * h.x) * (1.0 + 0.6 * hair * detail);
    c = mix(c, rufous, 0.92 * max(crown, nape * smoothstep(-0.2, 0.1, Z)));
    let band = within(abs(X - 0.14 + 0.5 * (Z - 0.16)) - 0.13 + ragged, 0.04) * smoothstep(0.1, 0.17, Z);
    c = mix(c, hue.mark * (0.8 + 0.5 * h.x), 0.9 * band);
  } else {
    let dense = select(mix(0.75, 0.95, smoothstep(0.1, -0.9, X)), mix(0.4, 0.7, smoothstep(0.1, -0.9, X)), gyr);
    c = mix(c, select(vec3f(0.62, 0.48, 0.34), c, gyr), 0.75 * max(crown, nape));
    c = mix(c, hue.mark, dense * mix(0.6, streaks, detail) * max(crown, nape));
  }

  // A dark line back from its eye, down over its nape at its sides.
  let line = -0.02 - 0.16 * smoothstep(-0.2, -0.9, X);
  let stripe = within(abs(Z - line) - mix(0.045, 0.13, smoothstep(-0.12, -0.8, X)) + 1.2 * ragged, 0.035) * smoothstep(-0.05, -0.16, X);
  c = mix(c, hue.mark * (0.8 + 0.5 * h.x), stripe * select(select(0.62, 0.3, gyr), 0.94, lanner));
  // Its moustache, thin, from before its eye down and back.
  let down = (-0.14 - Z) / 0.42; // 0 at its top, 1 at its foot
  let middle = 0.17 - 0.24 * down;
  let wide = select(0.07, 0.085, lanner) * smoothstep(-0.1, 0.25, down);
  let tash = within(abs(X - middle) - wide + 1.1 * ragged, 0.03) * smoothstep(-0.05, 0.08, down + ragged) * smoothstep(1.05, 0.7, down + 2.0 * ragged);
  c = mix(c, hue.mark * (0.85 + 0.4 * h.x), tash * select(select(0.6, 0.12, gyr), 0.95, lanner));
  // Streaks on its cheek; the lanner's washed rufous behind.
  let cheek = smoothstep(0.05, -0.25, X) * smoothstep(0.0, -0.12, Z) * smoothstep(-0.75, -0.4, Z);
  c = mix(c, hue.mark, cheek * drops(back * 7.0, flow * 30.0 + own_side, 0.8, 1.05, detail) * detail * select(select(0.6, 0.35, gyr), 0.12, lanner));
  if (lanner) {
    c = mix(c, vec3f(0.62, 0.42, 0.29), 0.5 * cheek * smoothstep(-0.3, -0.7, X));
  }
  // Bristles before its eye.
  let sweep = (Z + 0.16) / (0.3 + max(0.55 - X, 0.0));
  let bristle = blotch(vec2f(X * 6.0, sweep * 48.0)) * 0.6 + blotch(vec2f(X * 11.0, sweep * 110.0)) * 0.4 - 0.5;
  let lores = (1.0 - smoothstep(0.65, 1.1, length(vec2f((X - 0.29) / 0.13, (Z + 0.06) / 0.1)) + 0.45 * strand)) * step(q.w, 5.5);
  c = mix(c, vec3f(0.5, 0.44, 0.36) * (1.0 + 1.3 * bristle * detail), 0.6 * lores);

  // Bare skin round its eye, and a drop before it: bright yellow on the lanner.
  let yellow = select(vec3f(0.7, 0.64, 0.36), vec3f(0.86, 0.72, 0.16), lanner);
  let ring = length(vec2f(X, Z / 0.9)) - select(0.143, 0.152, lanner);
  let along = clamp((X - 0.08) / 0.13, 0.0, 1.0);
  let drop = length(vec2f(X - 0.08 - 0.13 * along, Z + 0.045 - 0.03 * along)) - mix(0.088, 0.036, along);
  let bare = min(ring + 0.04 * ragged, drop + 0.22 * ragged);
  let skin = (1.0 - smoothstep(-0.01, 0.01 + fine, bare)) * (1.0 - smoothstep(0.1, 0.135, Z)) * step(q.w, 5.5);
  let creases = 1.0 + detail * 0.16 * (blotch(vec2f(X + 0.4 * Z, Z - 0.3 * X) * 95.0) - 0.5);
  c = mix(c, yellow * creases * (1.0 - 0.25 * smoothstep(-0.02, 0.0, bare)), skin);

  // Its cere, its mouth and its beak, as the falcon's (falcon_head).
  let wax = waxy(X, Z) * select(vec3f(0.92, 1.02, 2.2), vec3f(1.0, 0.98, 1.0), lanner);
  let mouth = -0.219 - 0.07 * max(0.3 - X, 0.0) - 0.85 * max(X - 0.565, 0.0);
  let lump = blotch(vec2f(X * 9.0, 3.0)) - 0.5;
  let rear_edge = 0.43 - 0.17 * smoothstep(-0.03, -0.2, Z);
  let cere = smoothstep(-0.025, 0.02, X - rear_edge + 0.08 * bristle) * step(mouth, Z);
  c = mix(c, wax, cere);
  let fold = 0.02 * smoothstep(0.12, 0.22, X) * (0.85 + 0.6 * lump);
  let gape = within(abs(Z - mouth - 0.01 * lump) - fold, fine) * step(0.12, X) * (1.0 - smoothstep(0.44, 0.52, X));
  c = mix(c, wax, gape);
  if ((q.w > 0.5 && q.w < 2.5) || X > 0.41) {
    let on_beak = step(0.5, q.w) * step(q.w, 2.5);
    let uneven = 0.022 * (blotch(vec2f(Z * 16.0, 1.0)) - 0.5);
    let edge = max(0.587 - 1.18 * max(-Z - 0.055, 0.0), 0.51 - 0.33 * max(-Z - 0.12, 0.0)) - 0.5 * max(Z + 0.055, 0.0) + uneven;
    let hook = step(0.69, X);
    let upper = smoothstep(-0.012 - fine, 0.012 + fine, X - edge) * max(step(mouth, Z), hook);
    let lower = on_beak * smoothstep(mouth + 0.004, mouth - 0.01, Z) * (1.0 - hook);
    // Pale blue-grey nearly to its point, where it darkens.
    let tip = smoothstep(select(0.1, 0.0, gyr), select(0.3, 0.24, gyr), length(vec2f(X - 0.55, 0.85 * (Z + 0.13))) + 0.05 * (blotch(vec2f(X, Z) * 15.0) - 0.5));
    let horn = mix(vec3f(0.55, 0.6, 0.65), vec3f(0.1, 0.105, 0.12), tip);
    c = mix(c, horn * (0.96 + 0.08 * blotch(vec2f(X * 40.0, Z * 12.0))), upper);
    let under = mix(mix(wax, vec3f(0.62, 0.62, 0.56), 0.5), vec3f(0.42, 0.45, 0.48), smoothstep(0.42, 0.62, X + 0.1 * lump));
    c = mix(c, under, lower);
    let hole = vec2f(X - 0.467, Z + 0.074);
    c = mix(c, vec3f(0.07, 0.045, 0.02), within(length(hole) - 0.036 - 0.004 * sin(3.0 * atan2(hole.y, hole.x)), fine));
    c = mix(c, vec3f(0.42, 0.3, 0.1), within(length(hole - vec2f(0.004, 0.006)) - 0.011, fine));
  }
  c = mix(c, vec3f(0.12, 0.07, 0.06), step(q.w, 0.5) * step(0.52, X) * step(Z, mouth)); // inside its mouth
  c = mix(c, vec3f(0.06, 0.045, 0.035), 0.8 * within(abs(Z - mouth) - 0.005, fine) * smoothstep(0.15, 0.25, X) * (1.0 - smoothstep(0.64, 0.69, X)));
  return c * form;
}

// The long outer feathers of a large falcon's hand, laid out as falcon_finger's.
fn large_falcon_finger(q: vec4f, detail: f32, kind: u32) -> Plumage {
  let hue = large_falcon(kind);
  let gyr = kind == GYRFALCON_KIND;
  let side = abs(q.y);
  let beyond = side - 1.22;
  let f = (0.17 - 0.25 * beyond - q.x) / (0.0575 + 0.05 * min(beyond, 0.0) - 0.06 * max(beyond, 0.0)) + 0.5;
  let qu = quills(f);
  let own = hawk_hash(vec2f(qu.z, 14.0));
  let along = side * 23.0 - q.x * 8.0 + 0.7 * own + 0.25 * sin(q.x * 31.0 + side * 9.0);
  let ends = 1.0 - smoothstep(1.2, 1.42, side + 0.1 * (own - 0.5));
  let first = max(smoothstep(0.75, 1.15, f), 1.0 - smoothstep(1.0, 1.25, side));
  let spots = ovals(along, fract(f), own, 0.33) * first;
  let gap = qu.x * detail * (1.0 - smoothstep(1.2, 1.26, side));
  let tip = mix(hue.mark * 1.5, hue.hand, ends);
  // Above the gyrfalcon's are white, barred; the others' dark, notched buff.
  let over = select(mix(hue.hand * (0.92 + 0.16 * own), hue.edge, mix(0.06, 0.5 * ovals(along, fract(f) - 0.16, own, 0.13), detail) * ends * first),
    mix(tip, hue.back, mix(0.45, spots, detail) * ends), gyr);
  // Beneath the light comes through them, but for their ends.
  let under = mix(mix(hue.mark * 1.9, hue.quill, ends), hue.ground, mix(0.45, 0.85 * spots + 0.15, detail) * ends);
  return Plumage(mix(over, hue.mark, 0.5 * gap) + 0.03 * qu.y * detail, mix(under, hue.mark * 1.6, 0.4 * gap));
}

fn large_falcon_plumage(q: vec4f, part: u32, detail: f32, shade: f32, pixel: f32, kind: u32) -> Plumage {
  let hue = large_falcon(kind);
  let gyr = kind == GYRFALCON_KIND;
  let saker = kind == SAKER_KIND;
  let side = abs(q.y);
  let close = 1.0 - smoothstep(0.005, 0.015, pixel);
  var above = hue.back;
  var below = hue.ground;

  switch part {
    case 1u: { // a wing: coverts in front, flight feathers behind
      let c = q.w;
      let edge_of = 0.05 * (blotch(vec2f(side * 21.0, 4.0)) - 0.5) + 0.07 * (blotch(vec2f(side * 60.0, c * 30.0)) - 0.5);
      let coverts = 1.0 - smoothstep(0.47, 0.56, c + 0.62 * smoothstep(0.72, 1.15, side) + edge_of);
      let over = 1.0 - smoothstep(0.62, 0.66, c + 0.75 * smoothstep(0.72, 1.15, side) + edge_of);
      let hand = smoothstep(0.62, 1.05, side);
      let slant = 0.07 * (1.0 - c) + 0.012 * sin(c * 9.0 + side * 13.0);
      let f = (side - 0.2 + slant) / 0.08;
      let qu = quills(f);
      let own = hawk_hash(vec2f(qu.z, 3.0));
      let gap = qu.x * detail * (0.5 + 0.5 * hawk_hash(vec2f(qu.z, 5.0)));
      // Above, coverts in scales, each edged paler, the gyrfalcon's white with
      // a dark bar across each.
      let ruffled = blotch(vec2f(side * 13.0, c * 5.0)) - 0.5;
      let row = 11.0 * (c - 0.35 * c * c) + 0.25 * sin(side * 15.0 + 2.0 * sin(c * 6.0)) + 0.5 * ruffled;
      let place = side / 0.052 + 0.3 * sin(c * 10.0 + side * 6.0) + 0.8 * (blotch(vec2f(side * 9.0 + 40.0, c * 7.0)) - 0.5);
      let worn = 0.35 + 0.65 * blotch(vec2f(side * 24.0, c * 11.0 + 9.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.84 + 0.32 * sc.z, detail);
      let crossed = wavebars(c * select(24.0, 17.0, gyr), side / 0.07, select(0.32, 0.38, gyr), close);
      var covert_above = mix(mix(hue.back, hue.hand, select(0.5 * hand, 0.0, gyr)) * tone, hue.mark, hue.barred * select(1.0, 1.6, gyr) * crossed + 0.4 * sc.y * detail * select(1.0, 0.3, gyr));
      covert_above = mix(covert_above, hue.edge, mix(0.12, select(0.8, 0.5, gyr) * sc.x * worn, detail));
      // Its flight feathers above, barred.
      let phase = 0.25 * own + 0.16 * sin(side * 6.0 + 1.1) + 0.05 * sin(side * 61.0 + c * 14.0);
      let spacing = 1.0 + 0.1 * (hawk_hash(vec2f(qu.z, 8.0)) - 0.5);
      let barred = bars(c, 12.0 * spacing, phase, 0.36) * detail;
      var quill_above = mix(hue.back, hue.hand, 0.35 + 0.65 * hand) * (0.92 + 0.16 * own);
      quill_above = mix(quill_above, hue.mark, select(0.3, 0.75, gyr) * mix(select(0.0, 0.4, gyr), barred, detail) + 0.45 * gap) + 0.03 * qu.y * detail;
      quill_above = mix(quill_above, hue.edge, 0.6 * smoothstep(0.965, 0.995, c));
      let outer = large_falcon_finger(q, detail, kind);
      let out_here = smoothstep(0.98, 1.12, side + 0.05 * (own - 0.5) + 0.1 * (0.5 - c));
      above = mix(mix(quill_above, outer.above, out_here), covert_above, over);
      // Beneath: linings pale at the front edge and spotted behind, the
      // saker's longest nearly all dark; flight feathers pale, faintly barred.
      let behind = smoothstep(0.08, 0.42, c);
      let spotted = drops(c * 13.0, side / 0.042, mix(0.4, 0.95, behind) * (0.35 + 0.65 * hue.lining), mix(0.75, 1.3, behind * hue.lining), detail);
      let covert_below = mix(hue.ground, hue.mark, min(spotted * 0.85 + select(0.0, 0.45 * behind * smoothstep(0.1, 0.3, side), saker), 0.9) * smoothstep(0.0, 0.06, c) * mix(0.45 + 0.4 * hue.lining, 1.0, detail));
      let bowed = fract(c * 12.0 * spacing + phase);
      let v = fract(f);
      let rung = smoothstep(0.62, 0.3, abs(bowed - 0.5) * 2.0) * smoothstep(0.02, 0.3, v);
      var quill_below = mix(mix(hue.quill * 1.12, hue.quill, hand), hue.ground, mix(0.5, 0.35 + 0.55 * rung, detail));
      quill_below = mix(quill_below, hue.mark * 1.6, 0.35 * gap);
      quill_below = mix(quill_below, hue.quill * 0.72, 0.6 * smoothstep(0.8, 0.95, c) * (1.0 - smoothstep(0.96, 0.99, c)));
      below = mix(mix(quill_below, outer.below, out_here), covert_below, coverts);
    }
    case 2u: { // a finger, its end dark
      let t = q.w;
      let feather = large_falcon_finger(q, detail, kind);
      above = mix(feather.above, hue.mark * 1.3, 0.45 * smoothstep(0.55, 0.95, t));
      below = mix(above, feather.below, smoothstep(0.12, 0.3, t));
    }
    case 3u: { // the tail, barred to its pale tip
      let u = q.w;
      let ray = atan2(q.y, 0.15 - q.x);
      let fq = quills(ray / 0.0375 + 0.1 * sin(u * 6.0));
      let fan = fq.x * detail;
      let own = hawk_hash(vec2f(fq.z, 21.0)) - 0.5;
      let warped = u * 10.0 + 0.3 * own + 0.12 * sin(ray * 31.0 + 0.7) + 0.25 * (blotch(vec2f(ray * 75.0, u * 14.0)) - 0.5);
      let pale = bars(warped, 1.0, 0.45, select(0.4, 0.62, gyr)) * smoothstep(0.05, 0.16, u);
      // The saker's bars stop short of each feather's edges, as spots; its
      // middle feathers are nearly plain.
      let within_feather = mix(1.0, 1.0 - fq.x, detail) * mix(0.35, 1.0, smoothstep(0.03, 0.07, abs(ray)));
      let last = 1.0 - 0.17 * pow(min(side / 0.2, 1.0), 2.4);
      let tip = smoothstep(-0.05, -0.02, u - last + 0.014 * own + 0.01 * sin(q.y * 170.0));
      let light = select(mix(hue.edge, hue.ground, 0.35), hue.back, gyr);
      above = mix(select(hue.back * 0.95, hue.mark * 1.7, gyr), light, mix(0.42, 0.85 * pale * select(1.0, within_feather, saker), detail));
      above = mix(mix(above, hue.mark, select(0.4, 0.2, gyr) * fan) + 0.03 * fq.y * detail, hue.ground, 0.85 * tip);
      below = mix(select(hue.quill * 0.72, hue.quill * 1.05, gyr), hue.ground, mix(0.45, 0.85 * pale, detail));
      below = mix(mix(below, hue.mark, 0.25 * fan), hue.ground, 0.9 * tip);
    }
    default: { // the body
      let ang = atan2(q.z, side);
      let round = atan2(q.y, -q.z);
      let across = q.y * 24.0;
      let row = -q.x * 18.0 + 0.3 * sin(across * 0.9 + 0.6) + 1.0 * (blotch(vec2f(across * 0.45, q.x * 9.0)) - 0.5);
      let place = across + 0.3 * sin(q.x * 23.0) + 1.3 * (blotch(vec2f(across * 0.4 + 30.0, q.x * 12.0)) - 0.5);
      let worn = 0.25 + 0.75 * blotch(vec2f(across, q.x * 26.0));
      let sc = fringed(row, place);
      let tone = mix(1.0, 0.86 + 0.28 * sc.z, detail);
      let crossed = wavebars(-q.x * select(40.0, 25.0, gyr), q.y * 18.0 + 3.0, select(0.34, 0.38, gyr), close);
      above = mix(hue.back * tone, hue.mark, hue.barred * select(1.4, 1.6, gyr) * crossed + 0.35 * sc.y * detail * select(1.0, 0.3, gyr));
      above = mix(above, hue.edge, mix(0.1, 0.7 * sc.x * worn, detail));
      // Beneath: drops, from its breast to its flanks, where they are largest
      // and most; none under its tail. The lanner's breast is plain.
      let flank = smoothstep(-1.1, -0.15, ang);
      let low = smoothstep(select(0.05, 0.28, saker), select(-0.12, 0.05, saker), q.x);
      let many = hue.spots * mix(0.35, 1.0, max(flank, 0.5 * low)) * smoothstep(-0.42, -0.26, q.x) * select(low, 1.0, saker);
      let ticks = drops(-q.x * 15.0, round * 5.0 + 40.0, min(many * 1.35, 0.97), mix(0.75, 1.3, clamp(flank * hue.spots + 0.45 * f32(saker), 0.0, 1.0)), detail);
      let loose = 0.93 + 0.12 * blotch(vec2f(q.x * 22.0, ang * 14.0));
      below = mix(hue.ground * mix(1.0, loose, detail), hue.mark, 0.85 * ticks * step(0.02, many));
      if (q.x > 0.23) {
        let head = large_falcon_head(q, ang, shade, detail, pixel, kind);
        let mingled = 0.03 * (blotch(vec2f(q.x * 50.0, ang * 9.0)) - 0.5);
        above = mix(above, head, smoothstep(0.25, 0.32, q.x + mingled));
        below = mix(below, head, smoothstep(0.25, 0.32, q.x + mingled));
      }
    }
  }
  return Plumage(above, below);
}

@fragment
fn fs_predator(in: VOut) -> @location(0) vec4f {
  let q = in.local;
  // How much of a feather a pixel covers: past a few, its pattern fades.
  let pixel = length(fwidth(q.xyz));
  let detail = 1.0 - smoothstep(0.006, 0.025, pixel);
  let piece = in.part % RAPTOR_PARTS;
  var look_of: Plumage;
  if (piece == HAWK_LEG) {
    // Its legs: feathered at the top, its "trousers", barred as its belly
    // is, an eagle's feathered to its toes; then bare yellow skin, scaled, down to its toes; its claws dark,
    // paling at their bases.
    let t = q.w;
    let falcon = in.part / RAPTOR_PARTS == FALCON_KIND;
    let goshawk = in.part / RAPTOR_PARTS == GOSHAWK_KIND;
    let hobby = in.part / RAPTOR_PARTS == HOBBY_KIND;
    let merlin = in.part / RAPTOR_PARTS == MERLIN_KIND;
    let sparrowhawk = in.part / RAPTOR_PARTS == SPARROWHAWK_KIND;
    let eagle = in.part / RAPTOR_PARTS == EAGLE_KIND;
    let bald = in.part / RAPTOR_PARTS == BALD_KIND;
    let sea_eagle = bald || in.part / RAPTOR_PARTS == SEAEAGLE_KIND;
    let osprey = in.part / RAPTOR_PARTS == OSPREY_KIND;
    let harrier = in.part / RAPTOR_PARTS == HARRIER_KIND;
    let large = in.part / RAPTOR_PARTS == GYRFALCON_KIND || in.part / RAPTOR_PARTS == SAKER_KIND || in.part / RAPTOR_PARTS == LANNER_KIND;
    let bars = 0.5 + 0.5 * sin(q.z * 140.0 + 3.0 * sin(q.x * 60.0));
    var trousers = mix(HAWK_BREAST, HAWK_BUFF, 0.3 + 0.45 * bars);
    if (goshawk || falcon) {
      trousers = mix(select(GOSHAWK_WHITE, FALCON_WHITE, falcon), GOSHAWK_BAR, 0.65 * wavebars(select(q.z, -q.x, t < 0.0) * 60.0, q.y * 30.0 + select(q.x, q.z, t < 0.0) * 13.0, 0.28, 1.0 - smoothstep(0.004, 0.012, pixel)));
    }
    if (sparrowhawk) {
      trousers = mix(mix(SPARROWHAWK_WHITE, SPARROWHAWK_RUST, 0.3), SPARROWHAWK_BAR, 0.65 * wavebars(select(q.z, -q.x, t < 0.0) * 55.0, q.y * 30.0 + select(q.x, q.z, t < 0.0) * 13.0, 0.3, 1.0 - smoothstep(0.004, 0.012, pixel)));
    }
    if (hobby || merlin) { // plain, but for a thin dark shaft here and there
      let down = select(q.z, -q.x, t < 0.0);
      trousers = mix(select(HOBBY_RUST, MERLIN_RUST, merlin) * (0.86 + 0.28 * blotch(vec2f(down * 30.0, q.y * 60.0))), HOBBY_STREAK, 0.35 * drops(down * 16.0, q.y * 40.0, 0.3, 0.6, detail));
    }
    if (eagle) { // dark brown, tipped tawny here and there
      trousers = mix(EAGLE_BROWN, EAGLE_TAWNY, 0.7 * blotch(vec2f(select(q.z, -q.x, t < 0.0) * 40.0, q.y * 70.0)) - 0.1);
    }
    if (sea_eagle) {
      trousers = mix(select(SEA_BROWN, BALD_BROWN, bald) * 0.85, select(SEA_WORN, BALD_WORN, bald), 0.4 * blotch(vec2f(select(q.z, -q.x, t < 0.0) * 40.0, q.y * 70.0)));
    }
    if (large) { // pale, spotted as its belly is
      let hue = large_falcon(in.part / RAPTOR_PARTS);
      trousers = mix(hue.ground, hue.mark, 0.8 * drops(select(q.z, -q.x, t < 0.0) * 22.0, q.y * 45.0, 0.7 * hue.spots, 0.8, detail));
    }
    if (osprey) { // short and white
      trousers = OSPREY_WHITE * (0.9 + 0.1 * blotch(vec2f(select(q.z, -q.x, t < 0.0) * 40.0, q.y * 70.0)));
    }
    if (harrier) { // chestnut, as its belly
      trousers = HARRIER_CHESTNUT * (0.8 + 0.4 * blotch(vec2f(select(q.z, -q.x, t < 0.0) * 40.0, q.y * 70.0)));
    }
    let scales = 0.9 + 0.1 * sin(t * 47.0 + q.y * 30.0);
    let bare_skin = select(HAWK_CERE, OSPREY_SKIN, osprey);
    let skin = bare_skin * scales;
    let talon = mix(HAWK_BEAK, vec3f(0.05, 0.05, 0.06), smoothstep(2.0, 2.4, t));
    var c = mix(mix(trousers, skin, select(smoothstep(0.3, 0.38, t), smoothstep(0.96, 1.08, t), eagle)), talon, smoothstep(1.97, 2.05, t));
    if (t < 0.0) {
      // Tucked up in flight: its shin feathered as its belly, its closed toes
      // in the shade of its tail, their claws dark.
      var belly = mix(mix(HAWK_BREAST, HAWK_BUFF, 0.6), HAWK_BREAST, 0.8 * wavebars(-q.x * 30.0, q.y * 24.0, 0.3, detail));
      if (goshawk || falcon || hobby || merlin || sparrowhawk || eagle || sea_eagle || large || osprey || harrier) {
        belly = trousers;
      }
      c = mix(mix(belly, bare_skin * 0.8, step(t, -0.75)), HAWK_BEAK, smoothstep(-1.72, -1.8, t));
    }
    look_of = Plumage(c, c);
  } else if (in.part / RAPTOR_PARTS == FALCON_KIND) {
    look_of = falcon_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == GOSHAWK_KIND) {
    look_of = goshawk_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == HOBBY_KIND) {
    look_of = hobby_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == MERLIN_KIND) {
    look_of = merlin_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == SPARROWHAWK_KIND) {
    look_of = sparrowhawk_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == EAGLE_KIND) {
    look_of = eagle_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == SEAEAGLE_KIND) {
    look_of = sea_eagle_plumage(q, piece, detail, in.shade, pixel, false);
  } else if (in.part / RAPTOR_PARTS == OSPREY_KIND) {
    look_of = osprey_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == HARRIER_KIND) {
    look_of = harrier_plumage(q, piece, detail, in.shade, pixel);
  } else if (in.part / RAPTOR_PARTS == BALD_KIND) {
    look_of = sea_eagle_plumage(q, piece, detail, in.shade, pixel, true);
  } else if (in.part / RAPTOR_PARTS == GYRFALCON_KIND || in.part / RAPTOR_PARTS == SAKER_KIND || in.part / RAPTOR_PARTS == LANNER_KIND) {
    look_of = large_falcon_plumage(q, piece, detail, in.shade, pixel, in.part / RAPTOR_PARTS);
  } else {
    look_of = hawk_plumage(q, piece, detail, in.shade, pixel);
  }
  let above = look_of.above;
  let below = look_of.below;

  let lum = dot(look.bird.rgb, vec3f(0.3, 0.59, 0.11));
  let lit = mix(1.0, 1.9, smoothstep(0.25, 0.5, lum));
  let base = mix(below, above, in.shade);
  let colour = sunlit(base * lit, base * 2.0, in);
  return fogged(colour, in);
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
