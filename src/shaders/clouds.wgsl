// The clouds in the round (3D; from Medium up, see clouds.ts). Lengths are in km, against the eye heights of
// birds.wgsl. There are two kinds: heaps with the sun or moon on them (dense), and the closed deck of a grey sky,
// rain and storm, seen from below by the light that comes down through it (deck).
//  1. noise_*, weather_cs: repeating noise, worked out once.
//  2. shade_cs: how much sun comes through the clouds to the ground, seen from above.
//  3. march_fs: rays through the layer of cloud, drawn small. rgb: the clouds' light, a: how much shows through.
//  4. join_fs: joined to what the frames before showed, at half size.
//  5. bake_fs: the clouds of the whole sky in a small map, a strip of it each frame, for water to mirror.
// birds.wgsl then lays them over its sky, before it draws the land (see volume_over).

struct View {
  x: vec4f, // the way through a point on the screen: ahead + x * ndc.x + y * ndc.y; w: how far the deck is closed
  y: vec4f, // w: how stormy it is
  ahead: vec4f, // w: 1 if there is a frame before
  eye: vec4f, // x, height, z; w: frame number
  was_x: vec4f, // w: how bright the day is, 1 at noon
  was_y: vec4f, // w: how much of the sun or moon reaches the clouds
  was_ahead: vec4f, // w: 1 if the land's last picture tells where it hides the sky
  was_eye: vec4f, // w: how much of the sky's glow they get, less once the sun is down
  sun: vec4f, // w: its strength
  sun_colour: vec4f, // w: how much of the sky is covered
  top: vec4f, // w: the most steps along a ray
  horizon: vec4f, // w: steps toward the sun
  wind: vec4f, // xy: how far it has blown; zw: the small picture's look to one side, in ndc
  small: vec4f, // xy: the small picture's size; zw: the middle of the shade on the ground
}
@group(0) @binding(0) var<uniform> v: View;
@group(0) @binding(1) var again: sampler; // repeats
@group(0) @binding(2) var shape_tex: texture_3d<f32>;
@group(0) @binding(3) var detail_tex: texture_3d<f32>;
@group(0) @binding(4) var weather_tex: texture_2d<f32>;

const BASE = 1.0;
const TOP = 2.7;
const EARTH = 6360.0;
const FAR = 45.0;
const WEATHER_WIDE = 26.0;
const SHAPE_WIDE = 3.4;
const DETAIL_WIDE = 0.62;
const THICK = 34.0; // how fast light is lost in full cloud, per km
const SHADE_WIDE = 24.0; // as in birds.wgsl

// --- The noise ---

fn hash3(p: vec3i) -> vec3f {
  var q = vec3u(p + vec3i(1000)) * vec3u(1597334673u, 3812015801u, 2798796415u);
  var n = (q.x ^ q.y ^ q.z) * vec3u(1597334673u, 3812015801u, 2798796415u);
  n = (n ^ (n >> vec3u(15u))) * 2246822519u;
  n = n ^ (n >> vec3u(13u));
  return vec3f(n) / 4294967295.0;
}
fn wrap(p: vec3i, n: i32) -> vec3i {
  return ((p % n) + n) % n;
}
// 1 at a cell's point, falling to 0 between them: round heads.
fn worley(p: vec3f, n: i32) -> f32 {
  let q = p * f32(n);
  let cell = vec3i(floor(q));
  let f = fract(q);
  var least = 1.0;
  for (var k = -1; k <= 1; k++) {
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let o = vec3i(i, j, k);
        let r = vec3f(o) + hash3(wrap(cell + o, n) + vec3i(n * 7)) - f;
        least = min(least, dot(r, r));
      }
    }
  }
  return 1.0 - sqrt(least);
}
fn slope(cell: vec3i, n: i32, d: vec3f) -> f32 {
  return dot(normalize(hash3(wrap(cell, n) + vec3i(n * 3)) - 0.5), d);
}
fn perlin(p: vec3f, n: i32) -> f32 {
  let q = p * f32(n);
  let c = vec3i(floor(q));
  let f = fract(q);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var r: array<f32, 8>;
  for (var i = 0; i < 8; i++) {
    let o = vec3i(i & 1, (i >> 1) & 1, i >> 2);
    r[i] = slope(c + o, n, f - vec3f(o));
  }
  let a = mix(vec4f(r[0], r[2], r[4], r[6]), vec4f(r[1], r[3], r[5], r[7]), u.x);
  let b = mix(a.xz, a.yw, u.y);
  return mix(b.x, b.y, u.z);
}
fn perlin_sum(p: vec3f, n: i32, octaves: i32) -> f32 {
  var s = 0.0;
  var a = 1.0;
  var m = n;
  for (var i = 0; i < octaves; i++) {
    s += a * perlin(p, m);
    a *= 0.5;
    m *= 2;
  }
  return clamp(0.5 + 0.75 * s, 0.0, 1.0);
}
fn worley_sum(p: vec3f, n: i32) -> f32 {
  return clamp(0.6 * worley(p, n) + 0.27 * worley(p, n * 2) + 0.13 * worley(p, n * 4), 0.0, 1.0);
}
fn remap(x: f32, a: f32, b: f32, c: f32, d: f32) -> f32 {
  return c + (x - a) / (b - a) * (d - c);
}

@group(1) @binding(0) var shape_out: texture_storage_3d<rgba8unorm, write>;
@group(1) @binding(1) var weather_out: texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(4, 4, 4)
fn noise_shape_cs(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + 0.5) / vec3f(textureDimensions(shape_out));
  let w = worley_sum(p, 4);
  // Wisps of the one, heads of the other.
  let both = clamp(remap(perlin_sum(p, 3, 4), 0.0, 1.0, w * 0.75, 1.0), 0.0, 1.0);
  textureStore(shape_out, id, vec4f(both, w, worley_sum(p, 8), perlin_sum(p, 5, 3)));
}
@compute @workgroup_size(4, 4, 4)
fn noise_detail_cs(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + 0.5) / vec3f(textureDimensions(shape_out));
  textureStore(shape_out, id, vec4f(worley_sum(p, 3), perlin_sum(p, 4, 3), 0.0, 1.0));
}
// r: how much cloud there is over a place; g: how high it may grow.
@compute @workgroup_size(8, 8)
fn weather_cs(@builtin(global_invocation_id) id: vec3u) {
  let p = vec3f((vec2f(id.xy) + 0.5) / vec2f(textureDimensions(weather_out)), 0.37);
  let broad = perlin_sum(p, 4, 2);
  let heads = 0.62 * worley(p, 9) + 0.38 * worley(p + vec3f(0.0, 0.0, 0.2), 19);
  let r = clamp(0.5 * broad + 0.5 * heads + 0.25 * (perlin_sum(p, 24, 3) - 0.5), 0.0, 1.0);
  textureStore(weather_out, id.xy, vec4f(r, perlin_sum(p + vec3f(0.3), 7, 2), 0.0, 1.0));
}

// --- The clouds ---

// Cloud over the place: x how much, 0 to 1; y how high it grows, 0 to 1.
fn mass(at: vec2f) -> vec2f {
  let w = textureSampleLevel(weather_tex, again, (at + v.wind.xy) / WEATHER_WIDE, 0.0).rg;
  let m = clamp((w.r - (0.86 - 0.62 * v.sun_colour.w)) / 0.2, 0.0, 1.0);
  return vec2f(m, (0.18 + 0.82 * m) * (0.45 + 0.75 * w.g));
}

// How thick the cloud is at `p` (y: its height above the ground), 0 to 1.
fn dense(p: vec3f, m: vec2f, fine: f32) -> f32 {
  let h = (p.y - BASE) / (TOP - BASE);
  if (h <= 0.0 || h >= m.y) {
    return 0.0;
  }
  let q = p + vec3f(v.wind.x, 0.0, v.wind.y);
  let s = textureSampleLevel(shape_tex, again, q / SHAPE_WIDE, 0.0);
  // Flat below, rounded above, narrower the higher.
  let up = h / m.y;
  let stands = smoothstep(0.0, 0.07, h) * (1.0 - up * up * up);
  let n = 0.62 * s.r + 0.38 * s.b;
  var d = n - (1.0 - 0.72 * sqrt(m.x) * stands) + 0.02;
  if (d <= 0.0) {
    return 0.0;
  }
  if (fine > 0.0) {
    // Eaten away at the edges: into wisps low down, between small round heads higher up.
    let r = q + vec3f(0.0, -0.15 * v.wind.x, 0.0);
    let e = textureSampleLevel(detail_tex, again, r / DETAIL_WIDE, 0.0);
    let heads = smoothstep(0.15, 0.6, up);
    var eaten = mix(e.g, 1.0 - e.r, heads);
    if (fine > 0.6) {
      // Near by, finer still (turned, or the two would line up).
      let f = textureSampleLevel(detail_tex, again, vec3f(0.8 * r.x - 0.6 * r.z, r.y, 0.6 * r.x + 0.8 * r.z) / (0.29 * DETAIL_WIDE), 0.0);
      eaten += 0.75 * smoothstep(0.6, 0.9, fine) * (mix(f.g, 1.0 - f.r, heads) - 0.5);
    }
    d -= 0.36 * fine * (eaten - 0.2) * (1.0 - smoothstep(0.08, 0.42, d));
  }
  // Crisp heads, thin wisps lower down.
  d = clamp(d * mix(3.2, 8.0, smoothstep(0.1, 0.55, up)), 0.0, 1.0);
  return d * mix(d, 1.0, 0.3) * mix(0.6, 1.3, up);
}

// The same for the deck of a closed sky. It has no gaps, and its underside hangs in lumps: low where there is
// much cloud over the place, higher and thinner between them; in a storm ragged, with shreds below.
fn heavy(at: vec2f) -> f32 {
  let w = textureSampleLevel(weather_tex, again, (at + v.wind.xy) / WEATHER_WIDE, 0.0).rg;
  let broad = textureSampleLevel(weather_tex, again, (at.yx + v.wind.yx) / (2.7 * WEATHER_WIDE) + 0.37, 0.0).g;
  return smoothstep(0.3, 0.7, 0.55 * w.r + 0.45 * broad + 0.05);
}
fn deck(p: vec3f, m: f32, fine: f32) -> f32 {
  let h = p.y - BASE;
  if (h <= 0.0 || h >= TOP - BASE) {
    return 0.0;
  }
  let q = p + vec3f(v.wind.x, 0.0, v.wind.y);
  let s = textureSampleLevel(shape_tex, again, q * vec3f(1.0, 1.4, 1.0) / SHAPE_WIDE, 0.0);
  var hang = 0.62 * s.r + 0.38 * s.b;
  if (fine > 0.0) {
    let e = textureSampleLevel(detail_tex, again, q / DETAIL_WIDE, 0.0);
    hang += fine * mix(0.10, 0.2, v.y.w) * (mix(1.0 - e.r, e.g, 0.5) - 0.5);
  }
  let d = h - (0.42 - 0.3 * m) - mix(0.55, 0.75, v.y.w) * (0.62 - hang);
  return clamp(d * mix(4.0, 6.0, v.y.w), 0.0, 1.0);
}

fn height_at(eye: f32, dy: f32, t: f32) -> f32 {
  return eye + t * dy + t * t * (1.0 - dy * dy) / (2.0 * EARTH);
}
// Where along a ray it is at `height`, over the round earth: the nearer and the further; -1 if nowhere.
fn meets(eye: f32, dy: f32, height: f32) -> vec2f {
  let a = max((1.0 - dy * dy) / (2.0 * EARTH), 1e-9);
  let c = eye - height;
  let disc = dy * dy - 4.0 * a * c;
  if (disc < 0.0) {
    return vec2f(-1.0);
  }
  let q = -0.5 * (dy + select(-1.0, 1.0, dy >= 0.0) * sqrt(disc));
  let r = vec2f(q / a, c / select(q, -1e-9, abs(q) < 1e-9));
  return vec2f(min(r.x, r.y), max(r.x, r.y));
}
fn ground_at(eye: f32, dy: f32) -> f32 {
  let g = meets(eye, dy, 0.0);
  return select(1e6, g.x, dy < 0.0 && g.x > 0.0);
}
fn through(eye: f32, dy: f32) -> vec2f {
  let b = meets(eye, dy, BASE);
  let t = meets(eye, dy, TOP);
  var r: vec2f;
  if (eye < BASE) {
    r = vec2f(b.y, t.y);
  } else if (eye <= TOP) {
    r = vec2f(0.0, select(t.y, b.x, dy < 0.0 && b.x > 0.0));
  } else if (dy < 0.0 && t.x > 0.0) {
    r = vec2f(t.x, select(t.y, b.x, b.x > 0.0));
  } else {
    return vec2f(0.0);
  }
  return min(r, vec2f(min(FAR, ground_at(eye, dy))));
}

fn way(ndc: vec2f) -> vec3f {
  return v.ahead.xyz + v.x.xyz * ndc.x + v.y.xyz * ndc.y;
}
fn linear(c: vec3f) -> vec3f {
  return pow(c, vec3f(2.2));
}
fn lobe(c: f32, g: f32) -> f32 {
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); // 1 all round, if g is 0
}

// How much cloud light passes from `p` to the sun.
fn toward_sun(p: vec3f, fine: f32) -> f32 {
  var gone = 0.0;
  var step = 0.045;
  var t = 0.5 * step;
  for (var i = 0; i < i32(v.horizon.w); i++) {
    let q = p + v.sun.xyz * t;
    if (q.y > TOP) {
      break;
    }
    gone += step * dense(q, mass(q.xz), select(0.0, fine, i < 2));
    t += 0.5 * step;
    step *= 1.9;
    t += 0.5 * step;
  }
  return gone * THICK;
}

struct Screen {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex
fn screen_vs(@builtin(vertex_index) i: u32) -> Screen {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Screen(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}

struct Marched {
  @location(0) light: vec4f,
  @location(1) off: vec4f, // how far off
}

// Along `d`, in at most `most` steps, the first of them `strewn` (0 to 1) on its way.
fn march(d: vec3f, most: i32, strewn: f32) -> Marched {
  let span = through(v.eye.y, d.y);
  var out = Marched(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(FAR));
  if (span.y <= span.x) {
    return out;
  }
  let c = dot(d, v.sun.xyz);
  let sun = linear(v.sun_colour.rgb) * v.was_y.w;
  // Three times over: light that has been scattered more often goes further in, and more evenly round.
  let ph = vec3f(
    0.65 * lobe(c, 0.72) + 0.35 * lobe(c, -0.2),
    0.65 * lobe(c, 0.36) + 0.35 * lobe(c, -0.1),
    1.0);
  let above = mix(linear(v.top.rgb), linear(v.horizon.rgb), 0.45);
  let below = vec3f(0.10, 0.115, 0.07) * (0.35 + v.sun.w * max(v.sun.y, 0.0)) * v.was_x.w;
  let closed = v.x.w > 0.5;
  let grey = mix(linear(v.top.rgb), linear(v.horizon.rgb), 0.3);
  let least = (span.y - span.x) / f32(most);
  var t = span.x;
  var light = vec3f(0.0);
  var clear = 1.0;
  var off = 0.0;
  var weight = 0.0;
  var step = 0.0;
  var first = true;
  for (var i = 0; i < most; i++) {
    // Finer near by; and no finer far off than a pixel can show.
    let small = max(max(0.03, 0.011 * t), min(0.45 * least, 0.028 * t));
    if (first) {
      t += strewn * small * 2.0;
      first = false;
    }
    if (t >= span.y) {
      break;
    }
    let p = vec3f(v.eye.x + d.x * t, height_at(v.eye.y, d.y, t), v.eye.z + d.z * t);
    let fine = 1.0 - smoothstep(9.0, 26.0, t);
    var here = 0.0;
    if (closed) {
      let m = heavy(p.xz);
      here = deck(p, m, fine);
      step = small * select(2.0, 1.4, here > 0.0);
      if (here > 0.0) {
        // Light comes from the whole of the deck above: less where it is thick, and least low on what hangs from it.
        let over = deck(p + vec3f(0.0, 0.2, 0.0), m, 0.0);
        let high = smoothstep(0.08, 0.72, p.y - BASE);
        let lets = mix(mix(1.7, 2.0, v.y.w), mix(0.75, 0.36, v.y.w), m) * mix(0.42, 1.9, high) * mix(1.4, 0.8, over);
        // The sun or moon behind it is a paler patch.
        let source = grey * lets + sun * (0.02 * ph.y * (1.0 - v.y.w) * (1.0 - 0.7 * m));
        let kept = exp(-here * THICK * step);
        let part = clear * (1.0 - kept);
        light += part * source;
        off += part * t;
        weight += part;
        clear *= kept;
        if (clear < 0.012) {
          clear = 0.0;
          break;
        }
      }
      t += step;
      continue;
    }
    let m = mass(p.xz);
    if (m.x > 0.0) {
      here = dense(p, m, fine);
    }
    step = select(small * select(1.5, 3.0, m.x <= 0.0), small, here > 0.0);
    if (here > 0.0) {
      let gone = toward_sun(p, fine);
      let h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
      let lit = ph.x * exp(-gone) + 0.42 * ph.y * exp(-0.32 * gone) + 0.24 * ph.z * exp(-0.09 * gone);
      let glow = above * mix(0.42, 1.0, smoothstep(0.0, 0.7, h)) + below * (1.0 - h);
      let source = sun * lit * 0.95 + glow * 0.8 * v.was_eye.w;
      let kept = exp(-here * THICK * step);
      let part = clear * (1.0 - kept);
      light += part * source;
      off += part * t;
      weight += part;
      clear *= kept;
      if (clear < 0.012) {
        clear = 0.0;
        break;
      }
    }
    t += step;
  }
  if (weight > 0.0) {
    off /= weight;
    // The air between, and all fades out before the layer ends.
    let haze = 1.0 - exp(-off / 24.0);
    let gone = smoothstep(0.6 * FAR, FAR, off);
    // (The air is of the colour of the sky behind, so it shows more of that and less of the cloud.)
    let shows = (1.0 - haze) * (1.0 - gone);
    light *= shows;
    if (closed) {
      // (Under a closed deck that is grey too: no sun, moon or stars through it.)
      let air = mix(linear(v.horizon.rgb), linear(v.top.rgb), smoothstep(0.0, 0.8, d.y));
      light += air * (1.0 - shows) * (1.0 - clear);
      clear = max(clear - 0.05, 0.0) / 0.95;
    } else {
      clear = mix(1.0, clear, shows);
    }
    out = Marched(vec4f(light, clear), vec4f(off));
  }
  return out;
}

// Each frame another start.
fn strewn_at(pos: vec2f) -> f32 {
  return hash3(vec3i(vec2i(pos), i32(v.eye.w))).x;
}

@group(1) @binding(0) var land_tex: texture_2d<f32>; // the land's last picture; alpha: 0 where it is sky

// Whether the land hides all the sky round a pixel, going by its last picture. (Round it: the land's edge may
// have moved, and join_fs reads the pixels beside each.)
fn land_hides(way_there: vec3f) -> bool {
  if (v.was_ahead.w < 0.5) {
    return false;
  }
  let size = vec2f(textureDimensions(land_tex));
  let cell = 2.5 * size / v.small.xy;
  let at = was_at_way(way_there) * size;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let q = at + vec2f(f32(i), f32(j)) * cell;
      if (any(q < vec2f(0.0)) || any(q >= size) || textureLoad(land_tex, vec2i(q), 0).a < 0.002) {
        return false;
      }
    }
  }
  return true;
}

// What stands for sky that was not looked at: join_fs has nothing to go by, and volume_seen takes the map.
const UNKNOWN = vec4f(0.0, 0.0, 0.0, 2.0);

@fragment
fn march_fs(in: Screen) -> Marched {
  let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0) + v.wind.zw;
  let w = way(ndc);
  if (land_hides(w)) {
    return Marched(UNKNOWN, vec4f(FAR));
  }
  return march(normalize(w), i32(v.top.w), strewn_at(in.pos.xy));
}

// --- All of the clouds as a small map: round the horizon, and up from it (finer low down, where water mirrors most) ---

@fragment
fn bake_fs(in: Screen) -> @location(0) vec4f {
  let round = in.uv.x * 6.2831853;
  let up = in.uv.y * in.uv.y * 1.5707963;
  let d = vec3f(sin(round) * cos(up), sin(up), -cos(round) * cos(up));
  return march(d, 48, strewn_at(in.pos.xy)).light;
}

// --- Joined to the frames before ---

@group(1) @binding(0) var small_tex: texture_2d<f32>;
@group(1) @binding(1) var small_off: texture_2d<f32>;
@group(1) @binding(2) var before: texture_2d<f32>;
@group(1) @binding(3) var plain: sampler;

fn was_at(ndc: vec2f, off: f32) -> vec2f {
  var w = way(ndc);
  if (off < FAR * 0.99) {
    w = normalize(w) * off + v.eye.xyz - v.was_eye.xyz;
  }
  return was_at_way(w);
}
// Where on the screen of the frame before the way `w` led.
fn was_at_way(w: vec3f) -> vec2f {
  let deep = dot(w, v.was_ahead.xyz);
  if (deep <= 1e-5) {
    return vec2f(-1.0);
  }
  let at = vec2f(dot(w, v.was_x.xyz) / dot(v.was_x.xyz, v.was_x.xyz), dot(w, v.was_y.xyz) / dot(v.was_y.xyz, v.was_y.xyz)) / deep;
  return vec2f(at.x * 0.5 + 0.5, 0.5 - at.y * 0.5);
}

@fragment
fn join_fs(in: Screen) -> @location(0) vec4f {
  let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
  let size = vec2f(textureDimensions(small_tex));
  let large = vec2f(textureDimensions(before));
  let at = (in.uv + vec2f(-0.5, 0.5) * v.wind.zw) * size;
  let mid = floor(at);
  let narrow = large.x / size.x;
  var sum = vec4f(0.0);
  var total = 0.0;
  var mean = vec4f(0.0);
  var square = vec4f(0.0);
  var even = 0.0;
  var off = FAR;
  var near = 9.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = mid + vec2f(f32(i), f32(j));
      let k = clamp(vec2i(cell), vec2i(0), vec2i(size) - 1);
      let s = textureLoad(small_tex, k, 0);
      if (s.a > 1.5) {
        continue;
      }
      let r = at - cell - 0.5;
      let far2 = dot(r, r);
      let w = exp(-1.1 * narrow * narrow * far2);
      sum += s * w;
      total += w;
      let e = exp(-1.6 * far2);
      mean += s * e;
      square += s * s * e;
      even += e;
      near = min(near, far2);
      off = min(off, textureLoad(small_off, k, 0).r);
    }
  }
  if (even <= 0.0) {
    return UNKNOWN;
  }
  mean /= even;
  square /= even;
  let old_uv = was_at(ndc, off);
  if (v.ahead.w < 0.5 || any(old_uv < vec2f(0.0)) || any(old_uv > vec2f(1.0))) {
    return mean;
  }
  let spread = sqrt(max(square - mean * mean, vec4f(0.0))) * 1.6 + 0.012 * v.was_x.w;
  let kept = textureSampleLevel(before, plain, old_uv, 0.0);
  if (kept.a > 1.001) { // (the land hid it)
    return mean;
  }
  let old = clamp(kept, mean - spread, mean + spread);
  // The nearer a ray came to this very pixel, the more it counts.
  let trust = exp(-0.9 * narrow * narrow * near);
  return mix(old, sum / max(total, 1e-6), 0.03 + 0.17 * trust);
}

// --- The shade on the ground ---

@group(1) @binding(0) var shade_out: texture_storage_2d<rgba8unorm, write>;
@compute @workgroup_size(8, 8)
fn shade_cs(@builtin(global_invocation_id) id: vec3u) {
  let at = ((vec2f(id.xy) + 0.5) / vec2f(textureDimensions(shade_out)) - 0.5) * SHADE_WIDE + v.small.zw;
  if (v.x.w > 0.5) {
    // Under a closed deck there are no shadows, only paler and darker places (their middle as painted_shade has it).
    textureStore(shade_out, id.xy, vec4f(mix(0.6, 0.75, v.y.w) * mix(1.14, 0.86, heavy(at)), 0.0, 0.0, 1.0));
    return;
  }
  let slant = v.sun.xz / max(v.sun.y, 0.12);
  var gone = 0.0;
  for (var i = 0; i < 10; i++) {
    let h = mix(BASE, TOP, (f32(i) + 0.5) / 10.0);
    let q = vec3f(at.x + slant.x * h, h, at.y + slant.y * h);
    gone += dense(q, mass(q.xz), 0.0) * (TOP - BASE) / 10.0 / max(v.sun.y, 0.12);
  }
  textureStore(shade_out, id.xy, vec4f(0.3 + 0.7 * exp(-gone * THICK * 0.35), 0.0, 0.0, 1.0));
}
