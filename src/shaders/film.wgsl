// The water left on the camera's glass as the plunge comes up: one sheet over
// the whole view, bending what is behind it. As on an oiled pane it does not
// cling: holes open in it and widen, the water gathers into thick rims at
// their edges, the sheet breaks into torn shreds, and they dry off.

struct Film {
  time: f32, // seconds since it came out
  seed: f32,
  aspect: f32,
  pad: f32,
}

@group(0) @binding(0) var<uniform> film: Film;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var smoothly: sampler;

const HOLES = 34;

@vertex
fn vs(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  return vec4f(f32((v << 1u) & 2u) * 2.0 - 1.0, f32(v & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

fn hash(n: f32) -> vec4f {
  return fract(sin(vec4f(n, n + 1.7, n + 3.1, n + 5.3) * vec4f(12.9898, 78.233, 39.425, 93.989)) * 43758.5453);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let n = i.x + i.y * 57.0;
  return mix(
    mix(hash(n).x, hash(n + 1.0).x, s.x),
    mix(hash(n + 57.0).x, hash(n + 58.0).x, s.x),
    s.y);
}

// How thick the water is at p (in screen heights), 0 where the glass is bare.
fn thickness(p: vec2f) -> f32 {
  let t = film.time;
  // The sheet slides down the glass, and its edges are uneven.
  let slid = p - vec2f(0.0, 0.05 * t * t);
  let bent = slid + 0.07 * (vec2f(noise(slid * 5.0 + film.seed), noise(slid * 5.0 + film.seed + 19.0)) - 0.5)
    + 0.018 * (vec2f(noise(slid * 19.0), noise(slid * 19.0 + 7.0)) - 0.5);
  // How far into the water from the nearest hole.
  var far = 10.0;
  for (var i = 0; i < HOLES; i++) {
    let h = hash(film.seed + f32(i) * 11.0);
    let at = vec2f(h.x * film.aspect, h.y * 1.15 - 0.15);
    let age = t - 0.12 - 1.3 * h.z * h.z;
    if (age <= 0.0) { continue; }
    let d = length(bent - at) - (0.035 + 0.15 * h.w * h.w) * pow(age, 0.85) - 0.012 * min(age * 8.0, 1.0);
    // Holes that meet run together with no sharp corner between.
    let k = 0.05;
    let m = clamp(0.5 + 0.5 * (d - far) / k, 0.0, 1.0);
    far = mix(d, far, m) - k * m * (1.0 - m);
  }
  var water = 0.0;
  if (far > 0.0) {
    let ripple = noise(vec2f(p.x * 7.0, (p.y - 0.35 * t) * 3.5) + film.seed) * 0.65
      + noise(vec2f(p.x * 17.0, (p.y - 0.55 * t) * 9.0)) * 0.35;
    let body = 0.25 + 0.75 * ripple;
    let rim = 0.9 * exp(-far / 0.022);
    water = smoothstep(0.0, 0.014, far) * (body + rim) * (1.0 - smoothstep(2.4, 3.6, t));
  }
  // Shreds left where the sheet has drawn back: torn, lopsided pieces, drawn
  // out the way the water slid, shrinking as they dry.
  if (far < 0.0) {
    let q = bent + 0.03 * (vec2f(noise(bent * 27.0 + 3.0), noise(bent * 27.0 + 31.0)) - 0.5);
    let v = noise(q * vec2f(46.0, 25.0) + film.seed) * 0.68 + noise(q * vec2f(103.0, 71.0)) * 0.32;
    let where_ = smoothstep(0.35, 0.75, noise(q * 4.5 + film.seed + 41.0));
    let dry = 0.8 - 0.08 * where_ + 0.05 * t;
    water = max(water, 1.1 * smoothstep(dry, dry + 0.09, v) * (1.0 - smoothstep(3.8, 5.0, t)));
  }
  return water;
}

@fragment
fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture));
  let uv = at.xy / size;
  let p = uv * vec2f(film.aspect, 1.0);
  let e = 0.0035;
  let here = thickness(p);
  let slope = vec2f(thickness(p + vec2f(e, 0.0)) - here, thickness(p + vec2f(0.0, e)) - here) / e;
  let steep = length(slope);
  let lean = slope / (1.0 + 0.035 * steep);
  // Bent through the water, and softened where there is some.
  let seenAt = uv - lean * vec2f(1.0 / film.aspect, 1.0) * 0.0024;
  let soft = min(here, 1.0) * 0.004;
  var seen = textureSampleLevel(picture, smoothly, seenAt, 0.0).rgb * 0.4;
  seen += textureSampleLevel(picture, smoothly, seenAt + vec2f(soft, soft), 0.0).rgb * 0.15;
  seen += textureSampleLevel(picture, smoothly, seenAt + vec2f(-soft, soft), 0.0).rgb * 0.15;
  seen += textureSampleLevel(picture, smoothly, seenAt + vec2f(soft, -soft), 0.0).rgb * 0.15;
  seen += textureSampleLevel(picture, smoothly, seenAt + vec2f(-soft, -soft), 0.0).rgb * 0.15;
  // Its edges are clear and pale: bent sharply there, something dark would be
  // brought in as a heavy outline, so little of that darkening is let through.
  let straight = textureSampleLevel(picture, smoothly, uv, 0.0).rgb;
  let edge = smoothstep(8.0, 50.0, steep);
  seen = mix(seen, max(seen, straight), 0.8 * edge);
  seen = mix(seen, vec3f(0.82, 0.9, 0.94), 0.09 * edge);
  let face = normalize(vec3f(-slope * 0.045, 1.0));
  let glint = pow(max(dot(face, normalize(vec3f(0.45, -0.6, 0.66))), 0.0), 24.0) * min(steep * 0.06, 1.0);
  seen += vec3f(0.85, 0.92, 1.0) * glint * 0.55;
  return vec4f(seen, 1.0);
}
