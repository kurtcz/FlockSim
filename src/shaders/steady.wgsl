// The 3D land drawn small and enlarged with what earlier frames showed of it
// (see Steady in flock.ts). Each frame the small picture looks through its
// pixels a little to one side, never the same way twice in STEADY_WAYS
// frames, so that over a few of them it has seen every pixel of the large
// one. steady_fs joins the new small picture to the large one kept from the
// frame before, moved to where the land is seen now; steady_show draws that
// into the canvas. Birds, glare and rain are drawn over it, at full size, and
// so leave no trails.

struct Steady {
  // The way through a point on the screen, as in Look, and the eye (x,
  // height, z, in eye heights): now, and in the frame before.
  x: vec4f,
  y: vec4f,
  ahead: vec4f,
  eye: vec4f, // w: 1 if there is a frame before
  was_x: vec4f,
  was_y: vec4f,
  was_ahead: vec4f,
  was_eye: vec4f,
  jitter: vec4f, // xy: how far to one side the small picture looks, on a screen from -1 to 1; z: the glitter's clock, seconds; w: how much of the snow glitters, 0 to 1
}

@group(0) @binding(0) var<uniform> steady: Steady;
@group(0) @binding(1) var small: texture_2d<f32>; // a: how far off, see far_code in birds.wgsl
@group(0) @binding(2) var before: texture_2d<f32>; // a: how far it is snow that glitters, in thirds
@group(0) @binding(3) var smooth_sampler: sampler;

struct ScreenOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn steady_vs(@builtin(vertex_index) v: u32) -> ScreenOut {
  let xy = vec2f(f32((v << 1u) & 2u), f32(v & 2u));
  return ScreenOut(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}

// Brightness and two differences of colour, in which colours are compared.
fn to_ycc(c: vec3f) -> vec3f {
  return vec3f(dot(c, vec3f(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3f(-0.25, 0.5, -0.25)));
}
fn from_ycc(c: vec3f) -> vec3f {
  let t = c.x - c.z;
  return vec3f(t + c.y, c.x + c.z, t - c.y);
}

// The kept picture at `uv`, by a Catmull-Rom curve in five looks: plain
// blending would blur it a little more with every frame it moves.
fn before_at(uv: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(before));
  let at = uv * size;
  let mid = floor(at - 0.5) + 0.5;
  let f = at - mid;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let p0 = (mid - 1.0) / size;
  let p12 = (mid + w2 / w12) / size;
  let p3 = (mid + 2.0) / size;
  var c = vec4f(0.0);
  c += vec4f(textureSampleLevel(before, smooth_sampler, vec2f(p12.x, p0.y), 0.0).rgb, 1.0) * (w12.x * w0.y);
  c += vec4f(textureSampleLevel(before, smooth_sampler, vec2f(p0.x, p12.y), 0.0).rgb, 1.0) * (w0.x * w12.y);
  c += vec4f(textureSampleLevel(before, smooth_sampler, p12, 0.0).rgb, 1.0) * (w12.x * w12.y);
  c += vec4f(textureSampleLevel(before, smooth_sampler, vec2f(p3.x, p12.y), 0.0).rgb, 1.0) * (w3.x * w12.y);
  c += vec4f(textureSampleLevel(before, smooth_sampler, vec2f(p12.x, p3.y), 0.0).rgb, 1.0) * (w12.x * w3.y);
  return max(c.rgb / c.a, vec3f(0.0));
}

// Where on the screen (0 to 1) the frame before showed what is now seen at
// `ndc`, `code` far off.
fn was_at(ndc: vec2f, code: f32) -> vec2f {
  var way = steady.x.xyz * ndc.x + steady.y.xyz * ndc.y + steady.ahead.xyz;
  if (code > 0.5) {
    way = normalize(way) * exp2((code - 1.0) / 254.0 * 17.0 - 7.0) + steady.eye.xyz - steady.was_eye.xyz;
  }
  let deep = dot(way, steady.was_ahead.xyz) / dot(steady.was_ahead.xyz, steady.was_ahead.xyz);
  if (deep <= 1e-5) {
    return vec2f(-1.0);
  }
  let at = vec2f(
    dot(way, steady.was_x.xyz) / dot(steady.was_x.xyz, steady.was_x.xyz),
    dot(way, steady.was_y.xyz) / dot(steady.was_y.xyz, steady.was_y.xyz),
  ) / deep;
  return vec2f(at.x * 0.5 + 0.5, 0.5 - at.y * 0.5);
}

@fragment
fn steady_fs(in: ScreenOut) -> @location(0) vec4f {
  let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
  let size = vec2f(textureDimensions(small));
  let last = vec2i(size) - 1;
  let large = vec2f(textureDimensions(before));
  // Where in the small picture this pixel lies, and the nine about it.
  let at = (in.uv + vec2f(-0.5, 0.5) * steady.jitter.xy) * size;
  let mid = floor(at);
  let known = steady.eye.w > 0.5;
  let narrow = large / size;
  // By how near each looked to this very pixel (sum); and more evenly (mean),
  // for where nothing kept will do, without a step from one small pixel to the next.
  let k = min(1.1 * narrow.x * narrow.x, 8.0);
  var sum = vec4f(0.0);
  var mean = vec3f(0.0);
  var square = vec3f(0.0);
  var weight = 0.0;
  var codes = array<f32, 9>();
  var code = 255.0;
  var least = 9.0;
  var shines = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = mid + vec2f(f32(i), f32(j));
      let s = textureLoad(small, clamp(vec2i(cell), vec2i(0), last), 0);
      let c = to_ycc(s.rgb);
      let off = at - cell - 0.5;
      let far2 = dot(off, off);
      sum += vec4f(c, 1.0) * exp(-k * far2);
      let even = exp(-EVEN * far2);
      weight += even;
      mean += c * even;
      square += c * c * even;
      least = min(least, far2);
      let a = round(s.a * 255.0);
      shines += select(0.0, even, a > 254.5);
      codes[(j + 1) * 3 + i + 1] = select(a, 255.0, a < 0.5);
      code = min(code, codes[(j + 1) * 3 + i + 1]);
    }
  }
  mean /= weight;
  square /= weight;
  shines /= weight;
  // The nearest thing about it: edges move with what is in front. The codes'
  // steps are strewn (see far_code), so the mean of those alike is finer.
  if (code < 254.5) {
    var total = 0.0;
    var alike = 0.0;
    for (var i = 0; i < 9; i++) {
      let one = select(0.0, 1.0, codes[i] < code + 2.5);
      total += codes[i] * one;
      alike += one;
    }
    code = total / alike;
  }
  let new_c = sum.rgb / sum.a;
  let old_uv = was_at(ndc, select(code, 0.0, code > 254.5));
  if (!known || any(old_uv < vec2f(0.0)) || any(old_uv > vec2f(1.0))) {
    return vec4f(from_ycc(mean), shines);
  }
  let going = smoothstep(0.0, 1.5, length((old_uv - in.uv) * large)); // how far it has moved on the screen
  // What is kept may differ from what is seen now only as far as the nine do:
  // else something else stood there, or the light has changed.
  let spread = sqrt(max(square - mean * mean, vec3f(0.0))) * mix(STILL_SPREAD, MOVING_SPREAD, going) + 0.004;
  var old = to_ycc(before_at(old_uv));
  let away = abs((old - mean) / spread);
  let past = max(away.x, max(away.y, away.z));
  old = mean + (old - mean) / max(past, 1.0);
  let sure = exp(-1.1 * least * narrow.x * narrow.x);
  let share = mix(mix(0.01, 0.05, going), mix(0.08, 0.16, going), sure);
  return vec4f(from_ycc(mix(old, new_c, share)), shines);
}

const STILL_SPREAD = 4.0;
const MOVING_SPREAD = 1.5;
const EVEN = 1.3;

fn glint_hash(cell: vec2f, salt: u32) -> f32 {
  let c = bitcast<vec2u>(vec2i(cell));
  var h = (c.x * 1597334677u) ^ (c.y * 3812015801u) ^ (salt * 2654435769u);
  h = (h ^ (h >> 16u)) * 2246822519u;
  h = (h ^ (h >> 13u)) * 3266489917u;
  return f32(h ^ (h >> 16u)) / 4294967296.0;
}

// How brightly the snow glitters at this pixel of the screen, 0 to 1. Points
// strewn over the ranges, fixed to them, flash up now and then as their crystals
// catch the sun; each lights the pixel it lies in and, at its brightest, one or two beside it,
// however fine the screen or narrow the view.
fn glitter(uv: vec2f, pixel: vec2f) -> f32 {
  let size = vec2f(textureDimensions(before));
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let d = normalize(steady.x.xyz * ndc.x + steady.y.xyz * ndc.y + steady.ahead.xyz);
  // One point to a cell 3 to 6 pixels wide, in steps, so that they keep their
  // places as the view widens; well inside it, so its pixel never looks to the next cell.
  let wide = exp2(ceil(log2(3.0 * 2.0 * length(steady.y.xyz) / (size.y * length(steady.ahead.xyz)))));
  let cell = floor(vec2f(atan2(d.x, d.z), asin(clamp(d.y, -1.0, 1.0))) / wide);
  let turn = glint_hash(cell, 317u);
  let caught = sin(6.2831853 * (turn + steady.jitter.z * (0.15 + 0.25 * fract(turn * 57.0))));
  let flash = smoothstep(0.5, 0.65, caught);
  if (flash <= 0.0 || glint_hash(cell, 353u) > steady.jitter.w) { // (some cells have none, or they would stand in rows)
    return 0.0;
  }
  let its = pixel_of((cell + 0.25 + 0.5 * vec2f(glint_hash(cell, 331u), glint_hash(cell, 337u))) * wide, size);
  let off = floor(pixel) - its;
  if (all(off == vec2f(0.0))) {
    return flash;
  }
  // As it brightens it grows to the pixel beside, and half of them to the one
  // above or below as well (toward the middle of the cell), then shrinks back to
  // one and is gone. A single one is lost on a sharp screen; more than three
  // make a spot, and so do those that keep their size.
  let bright = glint_hash(cell, 347u);
  let inward = select(vec2f(-1.0), vec2f(1.0), pixel_of((cell + 0.5) * wide, size) >= its);
  let beside = bright < 0.85 && caught > 0.75 && all(off == vec2f(inward.x, 0.0));
  let over = bright < 0.5 && caught > 0.9 && all(off == vec2f(0.0, inward.y));
  return select(0.0, select(smoothstep(0.75, 0.85, caught), smoothstep(0.9, 0.96, caught), over), beside || over);
}

// The pixel, on a screen of `size`, in which the way `at` (radians round and up) is seen.
fn pixel_of(at: vec2f, size: vec2f) -> vec2f {
  let way = vec3f(sin(at.x) * cos(at.y), sin(at.y), cos(at.x) * cos(at.y));
  let deep = dot(way, steady.ahead.xyz) / dot(steady.ahead.xyz, steady.ahead.xyz);
  let seen = vec2f(dot(way, steady.x.xyz) / dot(steady.x.xyz, steady.x.xyz), dot(way, steady.y.xyz) / dot(steady.y.xyz, steady.y.xyz)) / deep;
  return floor(vec2f(seen.x * 0.5 + 0.5, 0.5 - seen.y * 0.5) * size);
}

@fragment
fn steady_show(in: ScreenOut) -> @location(0) vec4f {
  let at = vec2i(in.pos.xy);
  let last = vec2i(textureDimensions(before)) - 1;
  let kept = textureLoad(before, min(at, last), 0);
  let c = kept.rgb;
  let n = textureLoad(before, clamp(at + vec2i(0, -1), vec2i(0), last), 0).rgb;
  let s = textureLoad(before, clamp(at + vec2i(0, 1), vec2i(0), last), 0).rgb;
  let w = textureLoad(before, clamp(at + vec2i(-1, 0), vec2i(0), last), 0).rgb;
  let e = textureLoad(before, clamp(at + vec2i(1, 0), vec2i(0), last), 0).rgb;
  // A little sharper, but never past its neighbours.
  var sharp = clamp(c + (c - 0.25 * (n + s + w + e)) * SHARPEN, min(c, min(min(n, s), min(w, e))), max(c, max(max(n, s), max(w, e))));
  if (kept.a > 0.5) {
    // (As white as the light on it allows: warm in the evening.)
    let most = max(sharp.r, max(sharp.g, sharp.b));
    let lit = mix(sharp / max(most, 0.01), vec3f(1.0), 0.35);
    sharp = mix(sharp, lit, glitter(in.uv, in.pos.xy) * smoothstep(0.45, 0.7, most));
  }
  let grain = (fract(sin(dot(in.pos.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  return vec4f(sharp + grain, 1.0);
}

const SHARPEN = 0.5;
