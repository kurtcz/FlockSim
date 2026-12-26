// The waves of the open sea (see sea.ts), worked out afresh for every frame.
//
// A sea is the sum of thousands of plain waves, each with its own length, height
// and way. How high those of each length stand in a given wind has been measured
// at sea (JONSWAP); how fast each runs follows from its length. Adding them up one
// by one for every point would take far too long; a Fourier transform adds them
// all at once, for a square of N by N points that repeats without a seam. One
// square can't hold both a long swell and a ripple, so there are up to three, of
// different sizes, each with the waves the others leave out. Their sizes don't
// divide into one another, so the whole hardly seems to repeat.
//
// N is written in by sea.ts (as in flock.wgsl's SCAN_THREADS), a power of two up to 256.
const N = 256u;
const LOG_N = 8u; // and its power of two

// Mirrors writeWaves() in sea.ts.
struct Waves {
  ray_x: vec4f, // for drawing (see sea.wgsl)
  ray_y: vec4f,
  ahead: vec4f, // w: where the depth begins, metres
  eye: vec4f, // xyz: the eye in metres, y above the sea's mean level; w: how far the waves have faded in, 0 to 1
  clock: vec4f, // x: seconds, round every PERIOD; y: since the last frame; z: how far crests lean together; w: how foamy, 0 to 1
  wind: vec4f, // x: metres a second; yz: which way it blows; w: the waves' height, trough to crest (the highest third's mean)
  sizes: vec4f, // xyz: the squares' sides, metres; w: how many of them
  swell: vec4f, // xy: the old swell's wave vector; z: its variance; w: how far the wind's waves have run, metres
  grid: vec4f, // for drawing: x: half the mesh's angle; y: how far behind the eye it begins; z: rings; w: columns
  far: vec4f, // for drawing: x: the first ring's radius; y: the last's; z: metres until haze hides 63%; w: 1 on the coast, whose shore the map tells
}

@group(0) @binding(0) var<uniform> u: Waves;
@group(0) @binding(1) var<storage, read_write> drawn: array<vec4f>; // xy: random numbers for each wave; zw: for the one that runs against it
@group(0) @binding(2) var<storage, read_write> start: array<vec4f>; // the waves at time 0, likewise
@group(0) @binding(3) var<storage, read_write> work: array<array<vec4f, 2>>;
@group(0) @binding(4) var<storage, read_write> foam: array<f32>;
@group(0) @binding(5) var moved: texture_storage_2d_array<rgba16float, write>; // xyz: how far each point is moved; w: foam, over 1 where it is fresh
@group(0) @binding(6) var slopes: texture_storage_2d_array<rgba16float, write>; // xy: the slope; zw: how much the points crowd along x and z

const GRAVITY = 9.81;
const TURN = 6.2831853;
const PERIOD = 1000.0; // seconds (as in sea.ts): every wave comes round in it, so the clock can start again

fn times(a: vec2f, b: vec2f) -> vec2f { // as complex numbers
  return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}
fn times_i(a: vec2f) -> vec2f {
  return vec2f(-a.y, a.x);
}

// The wave vector of element `g`: so many waves across the square, either way.
fn wave_at(g: vec3u) -> vec2f {
  let n = vec2i(g.xy) - select(vec2i(0), vec2i(i32(N)), g.xy >= vec2u(N / 2u));
  return vec2f(n) * TURN / u.sizes[g.z];
}

// How high the waves of wave vector `kv` stand: the variance they add to the sea.
fn variance(kv: vec2f, side: f32) -> f32 {
  let k = length(kv);
  let step = TURN / side;
  let speed = max(u.wind.x, 0.5);
  let fetch = u.swell.w;
  let w = sqrt(GRAVITY * k);
  let peak = 22.0 * pow(GRAVITY * GRAVITY / (speed * fetch), 1.0 / 3.0);
  let level = 0.076 * pow(speed * speed / (fetch * GRAVITY), 0.22);
  let wide = select(0.09, 0.07, w <= peak);
  let off = (w - peak) / (wide * peak);
  let ratio = peak / w;
  let s = level * GRAVITY * GRAVITY / pow(w, 5.0) * exp(-1.25 * ratio * ratio * ratio * ratio) * pow(3.3, exp(-0.5 * off * off));
  // Most run with the wind; the shorter they are against the longest, the wider they fan out.
  let along = dot(kv, u.wind.yz) / k;
  let tight = mix(1.0, 2.6, exp(-0.7 * max(w / peak - 1.0, 0.0)));
  let fan = select(0.0, pow(max(along, 0.0), 2.0 * tight) * mix(0.6366, 0.95, (tight - 1.0) / 1.6), along > 0.0) * 0.93 + 0.011;
  let blown = s * fan * GRAVITY / (2.0 * w) / k;
  // And an old swell from far away, the same in any wind.
  let spread = 0.2 * length(u.swell.xy);
  let apart = (kv - u.swell.xy) / spread;
  let old = u.swell.z * exp(-0.5 * dot(apart, apart)) / (TURN * spread * spread);
  return (blown + old) * step * step;
}

// The waves at time 0, from the random numbers drawn once and for all and the
// wind: only when the wind has changed. As the numbers stay, so does each wave's
// place, and a rising wind raises the sea there is, not another one.
@compute @workgroup_size(8, 8)
fn raise(@builtin(global_invocation_id) g: vec3u) {
  let i = (g.z * N + g.y) * N + g.x;
  let kv = wave_at(g);
  let k = length(kv);
  let side = u.sizes[g.z];
  let least = select(TURN / side * 6.0, 1e-4, g.z == 0u);
  let last = g.z + 1u >= u32(u.sizes.w + 0.5);
  let most = select(TURN / u.sizes[min(g.z + 1u, 2u)] * 6.0, 1e9, last);
  if (k < least || k >= most || g.x == N / 2u || g.y == N / 2u) {
    start[i] = vec4f(0.0);
    return;
  }
  start[i] = 0.5 * drawn[i] * vec4f(vec2f(sqrt(variance(kv, side))), vec2f(sqrt(variance(-kv, side))));
}

// Each wave where it is by now. Of the sea's height, its slopes and so on, each a
// row of real numbers in the end, two go into one complex number.
@compute @workgroup_size(8, 8)
fn evolve(@builtin(global_invocation_id) g: vec3u) {
  let i = (g.z * N + g.y) * N + g.x;
  let kv = wave_at(g);
  let k = max(length(kv), 1e-5);
  let rounds = round(sqrt(GRAVITY * k) * PERIOD / TURN); // whole ones in PERIOD
  let turned = fract(rounds * (u.clock.x / PERIOD)) * TURN;
  let e = vec2f(cos(turned), -sin(turned));
  let s = start[i];
  let h = times(s.xy, e) + times(s.zw, vec2f(e.x, -e.y));
  let d = kv / k;
  let ih = times_i(h);
  let xx = -h * kv.x * d.x;
  let zz = -h * kv.y * d.y;
  let xz = -h * kv.x * d.y;
  work[i][0] = vec4f(ih * d.x + times_i(ih * d.y), h + times_i(xz));
  work[i][1] = vec4f(ih * kv.x + times_i(ih * kv.y), xx + times_i(zz));
}

// The transform, a row (or column) of a square to a workgroup.
var<workgroup> line: array<array<vec4f, 2>, N>;
override ALONG: bool = true;
@compute @workgroup_size(64)
fn transform(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) thread: u32) {
  let base = g.y * N * N + select(g.x, g.x * N, ALONG);
  let step = select(N, 1u, ALONG);
  for (var i = thread; i < N; i += 64u) {
    line[reverseBits(i) >> (32u - LOG_N)] = work[base + i * step];
  }
  for (var s = 1u; s <= LOG_N; s++) {
    workgroupBarrier();
    let half_m = 1u << (s - 1u);
    for (var b = thread; b < N / 2u; b += 64u) {
      let j = b & (half_m - 1u);
      let i0 = ((b >> (s - 1u)) << s) + j;
      let i1 = i0 + half_m;
      let a = 0.5 * TURN * f32(j) / f32(half_m);
      let t = vec2f(cos(a), sin(a));
      let p = line[i0];
      let q = line[i1];
      let q0 = vec4f(times(q[0].xy, t), times(q[0].zw, t));
      let q1 = vec4f(times(q[1].xy, t), times(q[1].zw, t));
      line[i0][0] = p[0] + q0;
      line[i0][1] = p[1] + q1;
      line[i1][0] = p[0] - q0;
      line[i1][1] = p[1] - q1;
    }
  }
  workgroupBarrier();
  for (var i = thread; i < N; i += 64u) {
    work[base + i * step] = line[i];
  }
}

// Into the textures the sea is drawn from. Where the points crowd so much that
// the surface all but folds over, a crest breaks: foam, which then fades. Where it
// breaks hard the foam is fresh, from 1 up to 2: thick white water, and spray
// over it (see vs_spray in sea.wgsl), for a second or two.
const FRESH_FADES = 0.8; // of itself a second (as in sea.wgsl)
@compute @workgroup_size(8, 8)
fn gather(@builtin(global_invocation_id) g: vec3u) {
  let i = (g.z * N + g.y) * N + g.x;
  let a = work[i][0];
  let b = work[i][1];
  let lean = u.clock.z;
  let room = (1.0 + lean * b.z) * (1.0 + lean * b.w) - lean * lean * a.w * a.w;
  let breaks = vec3f(0.87, 0.65, 0.34)[g.z] * mix(0.8, 1.0, u.clock.w);
  let fades = vec3f(0.38, 0.5, 0.9)[g.z];
  let fresh = max(max(foam[i] - 1.0, 0.0) * exp(-u.clock.y * FRESH_FADES), 1.0 - smoothstep(breaks - 0.4, breaks - 0.05, room));
  let white = max(min(foam[i], 1.0) * exp(-u.clock.y * fades), 1.0 - smoothstep(breaks - 0.35, breaks, room)) + fresh;
  foam[i] = white;
  textureStore(moved, g.xy, g.z, vec4f(lean * a.x, a.z, lean * a.y, white));
  textureStore(slopes, g.xy, g.z, vec4f(b.xy, lean * b.zw));
}
