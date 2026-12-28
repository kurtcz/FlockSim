// The open sea with waves that stand up (see sea.ts), drawn as a mesh over the
// sky's picture. It comes after birds.wgsl, whose sky, clouds and rain it uses, and
// after `Waves` of waves.wgsl. Lengths here are in metres.

@group(0) @binding(50) var<uniform> u: Waves;
@group(0) @binding(51) var moved: texture_2d_array<f32>;
@group(0) @binding(52) var slopes: texture_2d_array<f32>;
@group(0) @binding(53) var round_again: sampler;
@group(0) @binding(54) var dome: texture_2d<f32>;
@group(0) @binding(55) var smoothly: sampler;
@group(0) @binding(56) var shore: texture_2d<f32>; // the coast's map (see coast-map.ts), or nothing

const EYE_HEIGHT = 95.0; // metres to an eye height (as in sea.ts)

// The whole sky with its clouds, small, once a frame, for the waves to mirror:
// straight up is in the middle and the horizon runs round the edge. Working out
// the clouds for each pixel of the sea would cost more than all the rest of it.
@fragment
fn fs_dome(in: SkyOut) -> @location(0) vec4f {
  let p = in.ndc * vec2f(1.02, -1.02);
  let q = min(dot(p, p), 1.0);
  let flat_p = p * min(1.0, 1.0 / max(length(p), 1e-4));
  let d = normalize(vec3f(2.0 * flat_p.x, max(1.0 - q, 0.004), 2.0 * flat_p.y));
  return vec4f(with_clouds(open_sky(d, false), d), 1.0);
}

fn mirrored(d: vec3f) -> vec3f {
  return textureSampleLevel(dome, smoothly, d.xz / (1.0 + d.y) / 1.02 * 0.5 + 0.5, 0.0).rgb;
}

// How far from the waterline the sea is at `at`, metres, below 0 on land; and
// (y) whether a cliff stands there with its foot in the water, 0 to 1, not a beach.
const SHORE_REACH = 60.0; // eye heights, as COAST_HALF in coast-map.ts
fn shore_at(at: vec2f) -> vec2f {
  let p = at / EYE_HEIGHT;
  let past = p.y - clamp(p.y, -SHORE_REACH, SHORE_REACH); // (as coast_at in coast.wgsl)
  let m = textureSampleLevel(shore, smoothly, (p - vec2f(0.6841, 1.0) * past) / SHORE_REACH * 0.5 + 0.5, 0.0);
  let rocky = smoothstep(0.03, -0.03, m.z);
  return vec2f(-(m.x + m.z) * EYE_HEIGHT - 12.0 * (1.0 - rocky), rocky); // (the mesh lies 1.5 m low, and the shingle slopes; see SINK_COAST)
}
// Which way the sea lies from there, and how fast shore_at grows that way.
fn seaward(at: vec2f) -> vec2f {
  let e = 9.0;
  return vec2f(shore_at(at + vec2f(e, 0.0)).x - shore_at(at - vec2f(e, 0.0)).x, shore_at(at + vec2f(0.0, e)).x - shore_at(at - vec2f(0.0, e)).x) / (2.0 * e);
}

// The breakers. A wave runs the slower the shallower the water, so toward the
// shore the crests turn to lie along it and crowd together; they rise, and where
// one is about as high as the water is deep it tips over and rolls in as a white
// front, ever lower. As each stretch of each crest has a height of its own, one
// breaks here and holds there. The waves of the open sea die down meanwhile.
const EVERY = 8.0; // seconds from one crest to the next; goes into PERIOD
const CRESTS = 125.0; // in PERIOD
const BED = 0.03; // the slope of the sea's bed
const BREAKERS_FROM = 420.0; // metres from the shore
const SHINGLE_SLOPE = 0.12; // (SHELVES in coast.wgsl)
struct Surf {
  high: f32, // metres
  lean: f32, // how far the crest tips toward the shore, metres
  roll: f32, // the white front, 0 to 1
  lace: f32, // the foam it leaves
  since: f32, // seconds since the last crest came by
  last: f32, // and how high that one was, metres, before it broke
  broken: f32, // whether it had broken, 0 to 1
}
fn breakers_high() -> f32 {
  return 0.35 + 0.42 * min(u.wind.w, 6.4);
}
fn crest_high(at: vec2f, crest: f32) -> f32 {
  let id = crest - CRESTS * floor(crest / CRESTS);
  let long = noise(at * 0.012 + vec2f(id * 7.3, id * 3.1));
  let short = noise(at * 0.041 + vec2f(id * 3.7, id * 8.9));
  return breakers_high() * (0.2 + 1.0 * smoothstep(0.25, 0.72, 0.6 * long + 0.4 * short));
}
// Which crest is where: whole numbers midway between two, a half at each.
fn surf_phase(at: vec2f, off: f32) -> f32 {
  let near = exp(-max(off, 0.0) / 45.0);
  var p = u.clock.x / EVERY + 2.0 * sqrt((max(off, 0.0) + 4.0) / (9.81 * BED)) / EVERY + 1.7 * noise(at * 0.006) + 0.75 * noise(at * 0.021) + 0.22 * near * noise(at * 0.075);
  // They do not come evenly: some follow close on another, some keep us waiting. (Whole turns in PERIOD.)
  let turn = 6.2831853 * p / CRESTS;
  p += 0.12 * sin(37.0 * turn) + 0.1 * sin(53.0 * turn + 2.0);
  // And each has bends of its own, or one after another would come in bent just the same.
  let whole = floor(p);
  let q = p - whole - 0.5;
  let id = whole - CRESTS * floor(whole / CRESTS);
  let own = 0.6 * noise(at * 0.017 + vec2f(id * 5.3, id * 2.9)) + 0.4 * noise(at * 0.055 + vec2f(id * 2.3, id * 6.1)) - 0.5;
  return whole + 0.5 + q + 0.75 * own * (1.0 - 4.0 * q * q) * 0.6;
}
// `cell`: how far apart the mesh's points are there, metres. A front steeper than that would
// fall between them, and the crest's edge come out as a row of even teeth.
fn surf_at(at: vec2f, off: f32, rocky: f32, cell: f32) -> Surf {
  var s: Surf;
  let phase = surf_phase(at, off);
  let q = fract(phase) - 0.5; // below 0 before the crest, toward the shore
  let whole = crest_high(at, floor(phase));
  s.last = crest_high(at, floor(phase - 0.5));
  s.since = fract(q) * EVERY;
  let deep = BED * max(off, 0.0) + 1.6 * rocky;
  let near = 0.8 * deep / whole; // 1 where it breaks
  let steep = smoothstep(2.6, 1.0, near);
  let apart = EVERY * sqrt(9.81 * BED * (max(off, 0.0) + 4.0)); // from crest to crest, metres
  let front = clamp(1.6 * cell / apart, mix(0.14, 0.045, steep), 0.14);
  let e = 1.0 / cosh(q / select(0.13, front, q < 0.0));
  let shape = e * e;
  let far_off = smoothstep(BREAKERS_FROM, 220.0, off);
  s.high = min(whole * mix(0.35, 1.0, smoothstep(4.0, 1.2, near)), 0.8 * deep) * (shape - 0.12) * far_off;
  s.lean = max(s.high, 0.0) * shape * steep * 1.1;
  let breaks = smoothstep(1.2, 0.85, near) * far_off * max(smoothstep(1.0, 9.0, off), rocky); // (at the waterline the front has run out into the sheet)
  s.roll = breaks * smoothstep(-2.4 * front, -0.9 * front, q) * smoothstep(0.11, 0.0, q);
  s.broken = smoothstep(1.25, 0.8, 0.8 * deep / s.last) * far_off;
  s.lace = s.broken * exp(-s.since / 4.5);
  return s;
}
// How far up the shingle the last wave has run by now, metres: up fast, and slowly back.
// (z: which wave it was. It runs up in lobes, far here and hardly at all there, each wave's its own;
// while it does, the one before still slides back.)
fn run_up(at: vec2f) -> vec3f {
  let phase = surf_phase(at, 0.0) - 0.5;
  let x = fract(phase);
  let crest = floor(phase);
  let last = lobes(at, crest) * smoothstep(0.0, 0.28, x) * (1.0 - smoothstep(0.32, 1.35, x));
  let before = lobes(at, crest - 1.0) * (1.0 - smoothstep(0.32, 1.35, x + 1.0));
  let id = crest - CRESTS * floor(crest / CRESTS);
  return select(vec3f(before, 1.0, id - 1.0), vec3f(last, x, id), last >= before);
}
fn lobes(at: vec2f, crest: f32) -> f32 {
  let id = crest - CRESTS * floor(crest / CRESTS);
  let bent = at + 5.0 * vec2f(noise(at * 0.11 + id), noise(at * 0.11 + 31.0 + id));
  let far = 0.55 * noise(bent * 0.052 + vec2f(id * 4.1, id * 9.7)) + 0.3 * noise(bent * 0.15 + vec2f(id * 6.7, id * 1.9)) + 0.15 * noise(bent * 0.43 + id);
  return (2.0 + 2.6 * crest_high(at, crest)) * (0.25 + 1.6 * smoothstep(0.25, 0.8, far));
}

// How far a crest of the open sea tips over downwind, being `high` metres high (x),
// and how much more for each metre more (y): in a strong wind its front stands steep.
fn tipping(high: f32) -> vec2f {
  let up = max(high / max(u.wind.w, 0.3) - 0.35, 0.0);
  let strong = 1.5 * smoothstep(7.0, 16.0, u.wind.x);
  return vec2f(strong * up * up * u.wind.w, 2.0 * strong * up);
}

struct SeaOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec2f, // the point's place before the waves move it
  @location(1) world: vec3f, // and after
  @location(2) air: vec3f, // the sky just over the horizon behind it
}

// The mesh: rings round a point a little behind the eye, each a strip, wider
// apart the further off, so that they look about as fine everywhere.
@vertex
fn vs_waves(@builtin(vertex_index) v: u32, @builtin(instance_index) row: u32) -> SeaOut {
  let ring = row + (v & 1u);
  let first = u.far.x;
  let growth = log(u.far.y / first) / u.grid.z;
  let away = select(first * exp(growth * f32(ring)), 0.0, ring == 0u);
  let ahead = normalize(look.ahead.xz + vec2f(0.0, 1e-5));
  let turn = (f32(v >> 1u) / u.grid.w * 2.0 - 1.0) * u.grid.x;
  let side = vec2f(cos(turn), sin(turn));
  let way = vec2f(ahead.x * side.x + ahead.y * side.y, ahead.y * side.x - ahead.x * side.y);
  let at = u.eye.xz + way * away - ahead * u.grid.y;
  // As fine as the mesh is here, and no finer, or far waves would flicker.
  let cell = max(away * 2.0 * u.grid.x / u.grid.w, away * growth * 0.5);
  let texels = vec3f(cell * f32(textureDimensions(moved).x)) / u.sizes.xyz;
  let level = log2(max(texels, vec3f(1.0)));
  var shift = textureSampleLevel(moved, round_again, at / u.sizes.x, 0, level.x).xyz;
  shift += textureSampleLevel(moved, round_again, at / u.sizes.y, 1, level.y).xyz;
  if (u.sizes.w > 2.5 && cell < 0.5) {
    shift += textureSampleLevel(moved, round_again, at / u.sizes.z, 2, level.z).xyz;
  }
  let tips = u.wind.yz * tipping(shift.y).x;
  shift += vec3f(tips.x, 0.0, tips.y);
  if (u.far.w > 0.5) {
    let off = shore_at(at);
    shift *= mix(0.12, 1.0, smoothstep(0.0, 150.0, off.x)); // (the shallows still the waves)
    if (off.x > 0.0 && off.x < BREAKERS_FROM) {
      let s = surf_at(at, off.x, off.y, max(cell, away * growth));
      let fine_enough = smoothstep(9.0, 3.0, cell);
      let sea = seaward(at);
      shift += vec3f(-sea.x * s.lean, s.high, -sea.y * s.lean) * fine_enough;
    }
    // Where it is shallower than the waves are deep, and up the shingle, the water lies
    // on the bottom: a trough lays no stones bare, and the last wave's sheet has its slope.
    let from_line = off.x + 12.0 * (1.0 - off.y); // the sea's own level meets the stones where this is 0
    if (from_line > -25.0) {
      let bottom = 1.5 - SHINGLE_SLOPE * from_line + 0.08 + 0.1 * cell;
      let over = shift.y - bottom;
      shift.y = bottom + 0.5 * (over + sqrt(over * over + 0.04));
      let runs = smoothstep(-1.0, 8.0, off.x);
      shift = vec3f(shift.x * runs, shift.y, shift.z * runs);
    }
  }
  var out: SeaOut;
  out.at = at;
  out.world = vec3f(at.x + shift.x, shift.y, at.y + shift.z);
  let r = out.world - u.eye.xyz;
  let deep = dot(r, u.ahead.xyz);
  out.pos = vec4f(dot(r, u.ray_x.xyz), dot(r, u.ray_y.xyz), deep * 1.000004 - u.ahead.w, deep);
  let level_way = normalize(vec3f(r.x, 0.0, r.z) + vec3f(1e-5, 0.0, 0.0));
  let low = normalize(vec3f(level_way.x, 0.003, level_way.z));
  out.air = eased(open_sky(low, false));
  if (sky_rain() > 0.0) {
    out.air = in_rain(out.air, low, sky_rain());
  }
  return out;
}

// Old foam, torn into a web of threads with holes in it.
fn foam_web(p: vec2f) -> f32 {
  let bent = p * 0.45 + noise(p * 1.1) * 0.8;
  return (1.0 - abs(2.0 * noise(bent) - 1.0)) * 0.4 + (1.0 - abs(2.0 * noise(p * 1.6 + 3.0) - 1.0)) * 0.35 + noise(p * 6.1) * 0.25;
}

@fragment
fn fs_waves(in: SeaOut) -> @location(0) vec4f {
  let dx = dpdx(in.at);
  let dy = dpdy(in.at);
  var g = vec4f(0.0);
  var foam = 0.0;
  var fresh = 0.0;
  let squares = i32(u.sizes.w + 0.5);
  for (var c = 0; c < squares; c++) {
    let side = u.sizes[c];
    g += textureSampleGrad(slopes, round_again, in.at / side, c, dx / side, dy / side);
    let white = textureSampleGrad(moved, round_again, in.at / side, c, dx / side, dy / side).w;
    foam += min(white, 1.0) * vec3f(1.0, 0.75, 0.35)[c];
    fresh = max(fresh, (white - 1.0) * vec3f(1.0, 0.8, 0.3)[c]);
  }
  foam *= u.clock.w;
  fresh *= u.clock.w;
  var slope = g.xy / max(vec2f(1.0) + g.zw, vec2f(0.35));
  // (A crest that tips over stands steeper before it, and lies flatter behind.)
  slope /= max(1.0 + tipping(in.world.y).y * dot(slope, u.wind.yz), 0.4);
  var off = vec2f(1e6, 0.0);
  var surf: Surf;
  if (u.far.w > 0.5) {
    off = shore_at(in.at);
    let still = mix(0.12, 1.0, smoothstep(0.0, 150.0, off.x));
    slope *= still;
    foam *= still;
    fresh *= still;
    if (off.x < BREAKERS_FROM) {
      // (The front is ragged, here a metre or two ahead and there behind.)
      let out = off.x + (3.0 * (noise(in.at * 0.23) - 0.5) + 1.6 * (noise(in.at * 0.8) - 0.5) + 0.8 * (noise(in.at * 2.6) - 0.5)) * smoothstep(3.0, 15.0, off.x);
      surf = surf_at(in.at, out, off.y, 0.0);
      // (Nor does it break all along at once: here it has already spilled, there it still stands clear.)
      surf.roll *= smoothstep(0.3, 0.55, 0.55 * noise(in.at * 0.06 + vec2f(0.0, u.clock.x * 0.05)) + 0.45 * noise(in.at * 0.19 + 5.0) + 0.25 * surf.roll);
      let step = 0.4 + 0.5 * length(dx);
      let rises = (surf_at(in.at, out + step, off.y, 0.0).high - surf.high) / step;
      slope += seaward(in.at) * clamp(rises, -1.6, 1.6);
    }
  }
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let from_eye = in.world - u.eye.xyz;
  let far = length(from_eye);
  let view = from_eye / far;
  let down = max(-view.y, 0.0005);

  // The slopes of waves too small for a pixel: how much they vary in all (measured
  // from the sun's glitter by Cox and Munk), times the share of it a pixel misses.
  let across = min(length(dx), length(dy));
  let along = max(length(dx), length(dy));
  let foot = max(across, along * 0.125);
  let longest = max(u.wind.x * u.wind.x * 0.5, 2.0);
  let unseen = (0.003 + 0.00512 * u.wind.x) * clamp(log(max(foot * 2.0, 0.02) / 0.02) / log(longest / 0.02), 0.04, 1.0);
  let rough = sqrt(unseen);

  // How much the water mirrors, less where it is rough (after Bruneton).
  let facing_eye = clamp(-dot(view, n), 0.0, 1.0);
  let fresnel = 0.02 + 0.98 * pow(1.0 - facing_eye, 5.0 * exp(-2.69 * rough)) / (1.0 + 22.7 * pow(rough, 1.5));
  var r = reflect(view, n);
  r = normalize(vec3f(r.x, abs(r.y) + 0.01 + 0.7 * rough, r.z));
  let at = in.world.xz / EYE_HEIGHT;
  let wide = along / EYE_HEIGHT;
  let sunshine = sun_through(at, wide);
  let high = in.world.y / max(u.wind.w, 0.3);
  let grey = mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.3);
  let deep = grey * mix(vec3f(0.2, 0.27, 0.28), vec3f(0.18, 0.45, 0.5), day_sun() * (1.0 - 0.8 * sky_cover())) * mix(0.7, 1.15, sunshine * look.light.w) * DEEP;
  // Light comes through a crest, which is thin at the top.
  let through = grey * vec3f(0.12, 0.36, 0.34) * smoothstep(0.1, 0.9, high) * (0.35 + 0.65 * (1.0 - facing_eye)) * smoothstep(3.0, 12.0, u.wind.x) * (1.0 - 0.7 * sky_cover());
  // By the shore the bottom shows, and the chalk that the waves wash off makes the water milky.
  var body = deep + through;
  var wash = 0.0;
  var covers = 1.0;
  var thin = 0.0;
  if (u.far.w > 0.5) {
    let out = off.x;
    let ragged = out + 26.0 * (noise(in.at * 0.021) - 0.5) + 9.0 * (noise(in.at * 0.09) - 0.5);
    let lit_here = mix(grey, vec3f(luminance(grey)), 0.75) * mix(0.75, 1.2, sunshine * look.light.w);
    body = mix(body, lit_here * vec3f(0.17, 0.72, 0.7), 0.85 * exp(-max(ragged, 0.0) / 420.0));
    body = mix(body, lit_here * vec3f(0.62, 0.98, 0.88), 0.85 * exp(-max(ragged, 0.0) / 55.0));
    // What the breakers leave: lace that thins out until the next comes, thick about the rocks.
    let torn_web = 0.65 * foam_web(in.at) + 0.35 * noise(in.at * 0.4 + vec2f(0.0, u.clock.x * 0.12));
    let foot_foam = off.y * smoothstep(9.0, 0.0, out + 14.0 * (noise(in.at * 0.05 + 3.0) - 0.4) + 7.0 * (noise(in.at * 0.17) - 0.5)) * (0.45 + 0.55 * exp(-surf.since / 2.5));
    let laced = max(surf.lace * 0.9, foot_foam);
    wash = smoothstep(0.78 - 0.45 * laced, 0.98 - 0.45 * laced, mix(torn_web, 0.3 + 0.65 * (0.5 * noise(in.at * 0.31) + 0.5 * noise(in.at * 0.12 + 7.0)), smoothstep(0.8, 4.0, along)) + 0.12) * min(laced * 5.0, 1.0);
    // The wash: each wave runs up the shingle as a thin sheet with a white edge, and slides back.
    if (off.y < 0.5) {
      let up = run_up(in.at);
      let own = in.at + vec2f(up.z * 17.3, up.z * 5.9); // (so that no two sheets are torn alike)
      let inside = up.x + out + 1.5 * (noise(own * 0.31) - 0.5) + 0.8 * (noise(own * 0.9) - 0.5) + 0.45 * (noise(own * 2.7) - 0.5); // metres from its edge
      thin = smoothstep(2.5, -1.0, out);
      // The white edge: a heap here, a thread there, and gone in between.
      let thick = smoothstep(0.32, 0.72, 0.6 * noise(own * 0.13 + 8.0) + 0.4 * noise(own * 0.47));
      let fringe = smoothstep(0.0, 0.12, inside) * smoothstep(0.25 + 2.9 * thick * thick, 0.1, inside) * (0.25 + 0.75 * smoothstep(0.05, 0.4, thick)) * smoothstep(1.0, 0.5, up.y);
      let trailing = smoothstep(0.55, 0.8, torn_web + 0.25 * exp(-inside * 0.35)) * smoothstep(1.0, 0.2, up.y);
      let sheet_foam = max(fringe * smoothstep(0.3, 0.55, 0.6 * torn_web + 0.4 * noise(own * 2.3) + 0.35 * thick), trailing * 0.8) * smoothstep(0.0, 0.2, inside);
      wash = mix(wash, sheet_foam, thin);
      covers = mix(1.0, smoothstep(0.0, 0.3, inside) * max(0.26, sheet_foam), thin);
    }
  }
  var water = mix(body, mirrored(r) * MIRROR, fresnel);
  water = mix(water, mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.4) * 0.5, thin * 0.3);

  // Foam: thick where a crest has just broken, then a web, then streaks along the wind
  // (not close by, where they look like shafts of light).
  let lit = look.light.rgb * look.light.w * max(look.sun.y, 0.0) * mix(0.3, 1.0, sunshine);
  let foam_bumps = noise_slope(in.at * 2.3 + 2.0 * noise(in.at * 0.9)).yz * 0.5 + noise_slope(in.at * 7.1).yz * 0.3;
  let relief = 1.0 + 0.45 * dot(foam_bumps, normalize(look.sun.xz + vec2f(1e-3, 0.0))) * (1.0 - smoothstep(0.1, 1.0, foot));
  let white = (lit * 0.8 + mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.5) * mix(0.55, 0.85, sky_cover())) * (0.6 + 0.4 * n.y) * relief;
  let blur = smoothstep(0.4, 3.0, foot);
  // (Even fresh foam is no sheet: it lies thickest where the smaller waves crowd, too.)
  let some = min(foam * 8.0, 1.0);
  let laid = pow(min(foam, 1.0), 0.7);
  let crowded = -0.3 * clamp(g.z + g.w, -0.7, 0.7);
  let web = foam_web(in.at) + 0.3;
  // (From afar, where the web is too fine to see, in tufts: white where it is thick, gone where it is thin.)
  let tufts = 0.55 * noise(in.at * 0.31) + 0.45 * noise(in.at * 0.83);
  let torn = mix(smoothstep(1.3 - 0.75 * laid, 1.5 - 0.75 * laid, web + crowded), smoothstep(0.85 - 0.72 * laid, 1.15 - 0.72 * laid, tufts + crowded), blur) * some;
  let downwind = dot(in.at, u.wind.yz);
  let sideways = dot(in.at, vec2f(-u.wind.z, u.wind.y)) + 3.0 * noise(in.at * 0.06);
  let streaks = smoothstep(0.55, 0.8, noise(vec2f(downwind * 0.15, sideways * 2.3)) * 0.5 + noise(vec2f(downwind * 0.7, sideways * 7.0)) * 0.5)
    * noise(in.at * 0.03) * smoothstep(0.45, 0.8, web) * smoothstep(9.0, 20.0, u.wind.x) * 0.3 * (1.0 - 0.7 * blur) * smoothstep(40.0, 160.0, far);
  let whitened = clamp(max(torn * mix(mix(0.35, 0.95, smoothstep(0.3, 0.75, noise(in.at * 1.3 + 7.0) * 0.6 + noise(in.at * 4.7) * 0.4)), 0.7, blur) + streaks, wash * 0.9), 0.0, 0.95);
  water = mix(water, white, whitened);
  // Fresh from breaking it is thick, lit through and lumpy, and hangs down the front in tongues.
  let thrown = max(fresh * 1.15, surf.roll);
  if (thrown > 0.02) {
    var tongues = 0.5;
    if (surf.roll > fresh) {
      // (The shore turns, and coordinates turned with it would be torn to a weave so far from
      // where they start: so noise is smeared down the front instead.)
      let falls = normalize(seaward(in.at) + vec2f(1e-4, 0.0));
      tongues = 0.0;
      for (var i = -1; i < 2; i++) {
        let p = in.at + falls * f32(i);
        tongues += (0.5 * noise(p * 0.8) + 0.3 * noise(p * 1.9 + 4.0) + 0.2 * noise(p * 5.3)) / 3.0;
      }
      tongues = clamp(0.5 + 1.4 * (tongues - 0.5), 0.0, 1.0); // (smeared, it has lost contrast)
    } else {
      let q = vec2f(dot(in.at, u.wind.yz) * 0.35, dot(in.at, vec2f(-u.wind.z, u.wind.y)));
      tongues = 0.5 * noise(q * 0.9) + 0.3 * noise(q * 2.6 + 4.0) + 0.2 * noise(q * 7.0);
    }
    let bumps = noise_slope(in.at * 1.9 + 3.0 * noise(in.at * 0.8)).yz * 0.5 + noise_slope(in.at * 6.3).yz * 0.35;
    let bumpy = normalize(vec3f(-slope.x, 1.0, -slope.y) + vec3f(-bumps.x, 0.0, -bumps.y) * (1.0 - blur));
    let above = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.5 + 0.5 * bumpy.y);
    let sky_light = mix(above, vec3f(luminance(above)), 0.55); // (light goes to and fro in foam, which takes the blue off it)
    let bright = lit * (0.2 + 0.68 * max(dot(bumpy, look.sun.xyz), 0.0) / max(look.sun.y, 0.2)) + sky_light * (0.45 + 0.5 * bumpy.y);
    let hollow = mix(vec3f(0.74, 0.86, 0.89), vec3f(1.0), smoothstep(0.25, 0.62, mix(tongues, 0.5, 0.6 * blur) + 0.35 * thrown - 0.1));
    water = mix(water, bright * hollow, smoothstep(0.0, 0.22, thrown - mix(0.75 * tongues, 0.38, blur)) * 0.96);
  }
  water = rained_on(water, at, wide);

  // The sun on it, much as on the flat sea (see sea in birds.wgsl): the waves in
  // sight are as they are, and those too small spread its light.
  let between = normalize(look.sun.xyz - view);
  let miss = vec2f(-between.x, -between.z) / max(between.y, 0.05) - slope;
  let tilt = pow(max(between.y, 0.05), 4.0);
  let moon = look.ray_x.w > 0.5;
  let by_horizon = select(0.0, exp(-down * 40.0), moon);
  let rel = vec2f(from_eye.x, from_eye.z) / max(-from_eye.y, 0.0005 * far);
  let crowd = mix(1.0, glint_dashes(rel, down, look.ray_y.w), 0.9 * (1.0 - 0.75 * by_horizon) * smoothstep(0.006, 0.04, wide));
  let spread = 0.0008 + unseen;
  let facing = exp(-dot(miss, miss) / (2.0 * spread)) / spread * crowd / (6.2831853 * tilt);
  let catches = 0.02 + 0.98 * pow(1.0 - clamp(dot(between, -view), 0.0, 1.0), 5.0);
  var glint = min(0.4 * facing * catches / (4.0 * max(facing_eye, 0.05)), 4.0);
  if (moon) {
    let most = mix(2.0, 4.0, by_horizon);
    glint = most * (1.0 - exp(-glint / most));
  }
  let up = smoothstep(-0.05, 0.02, look.sun.y) * select(1.0, 1.4, moon);
  let hot = select(look.light.rgb * look.light.rgb * vec3f(1.1, 0.85, 0.5) * 1.6, vec3f(0.85, 0.93, 1.0) * 1.3, moon);
  let gold = mix(look.light.rgb, hot, smoothstep(0.3, 2.5, glint) * (1.0 - day_sun()));
  let hidden = smoothstep(0.6, 1.0, sky_cover());

  let haze = sea_haze(far);
  water += gold * look.light.w * glint * up * (1.0 - hidden) * mix(0.1, 1.0, sunshine) * (1.0 - whitened);
  return vec4f(sea_in_air(as_filmed(water, full_day()), in.air, haze) + dither(in.pos.xy), u.eye.w * covers);
}

const DEEP = 0.8; // how light the water itself is, against the flat sea's
const MIRROR = 0.8; // and how much of the sky's light it gives back

// Spray: puffs of it over the crests that have just broken, blown off downwind; on
// the coast over the breakers too, and thrown up where one hits the foot of a cliff.
// Each stays at one place on the water, and shows while a wave breaks there. In a
// gale, wide faint sheets of it run low over the sea besides.
struct SprayOut {
  @builtin(position) pos: vec4f,
  @location(0) quad: vec2f,
  @location(1) @interpolate(flat) seed: vec4f, // xy; z: metres across; w: how much of it is drops
  @location(2) @interpolate(flat) colour: vec4f,
  @location(3) @interpolate(flat) half_size: vec2f, // metres
  @location(4) above: f32, // the water under it, in puffs' sizes
}
const FRESH_FADES = 0.8; // (as in waves.wgsl)

@vertex
fn vs_spray(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> SprayOut {
  var out: SprayOut;
  out.pos = vec4f(0.0, 0.0, 2.0, 1.0); // (nowhere)
  let k = f32(i);
  let r = vec4f(hash2(vec2f(k, 1.0)), hash2(vec2f(k, 2.0)), hash2(vec2f(k, 3.0)), hash2(vec2f(k, 4.0)));
  let kind = i % 8u;
  let coast = u.far.w > 0.5;
  let shoreward = coast && (kind == 2u || kind == 3u || kind == 5u || kind == 7u);
  let sheet = kind == 7u && !coast;
  // Small ones close by, larger ones further off.
  var reach = select(select(90.0, 320.0, kind >= 4u), 1100.0, kind == 6u);
  var size = select(select(0.5, 1.7, kind >= 4u), 5.0, kind == 6u) * (1.0 + r.z);
  if (sheet) {
    reach = 700.0;
    size = 9.0 + 9.0 * r.z;
  } else if (shoreward) {
    reach = select(260.0, 900.0, kind == 7u || kind == 5u);
    size = select(0.9, 2.2, kind == 7u || kind == 5u) * (0.7 + r.z);
  }
  let wind = vec3f(u.wind.y, 0.0, u.wind.z);
  var place = r.xy * reach;
  if (sheet) {
    place += round(wind.xz * 14.0 * 1000.0 / reach) * reach / 1000.0 * u.clock.x; // (whole reaches in PERIOD)
  }
  let middle = u.eye.xz + look.ahead.xz * 0.4 * reach;
  let rel = fract((place - middle) / reach + 0.5) - 0.5;
  var at = middle + rel * reach;
  var strength = smoothstep(0.5, 0.4, max(abs(rel.x), abs(rel.y)));
  let blows = smoothstep(8.0, 20.0, u.wind.x);
  var c = vec3f(0.0);
  var level_there = 0.0; // of the water, metres
  var drops = 0.5;
  if (shoreward) {
    // (None in a light wind; some from Beaufort's force 5, 8 m/s; heavy in a gale, from 17.)
    strength *= 0.45 * smoothstep(8.0, 13.0, u.wind.x) + 0.55 * smoothstep(13.0, 20.0, u.wind.x);
    if (strength <= 0.0) {
      return out;
    }
    // To the shore, or to the water before it where the waves break.
    let rock = r.w < 0.5;
    let target_off = select(4.0 + 130.0 * r.z * r.z, 1.5, rock);
    for (var step = 0; step < 3; step++) {
      let g = seaward(at);
      at -= g / max(dot(g, g), 0.2) * (shore_at(at).x - target_off);
    }
    let here = shore_at(at);
    if (abs(here.x - target_off) > 5.0 || (rock && here.y < 0.5)) {
      return out;
    }
    let s = surf_at(at, here.x, here.y, 0.0);
    let sea = normalize(seaward(at) + vec2f(1e-4, 0.0));
    let random = hash2(vec2f(k, floor(surf_phase(at, here.x) - 0.5)));
    if (rock) {
      let top = (0.4 + 1.9 * s.last) * (0.25 + 0.75 * random * random);
      let up = sqrt(2.0 * 9.81 * top);
      let age = s.since - 0.25 * r.z;
      let high = up * age - 4.9 * age * age;
      if (age < 0.0 || high < -0.5) {
        return out;
      }
      let out_way = sea * (0.6 + 1.5 * r.x) + vec2f(-sea.y, sea.x) * (r.y - 0.5) * 2.5;
      c = vec3f(at.x, high + 0.3, at.y) + vec3f(out_way.x, 0.0, out_way.y) * age + wind * 0.12 * u.wind.x * age;
      size *= 0.6 + 0.5 * age;
      strength *= 0.75 * smoothstep(0.35, 1.4, s.last) * smoothstep(0.0, 0.12, age) * smoothstep(-0.5, 0.35 * top, high + 0.1);
      drops = 1.0;
    } else {
      let age = s.since;
      let lasts = 0.7 + 1.6 * blows;
      if (age > lasts) {
        return out;
      }
      let fall = min(s.last, 0.8 * BED * here.x + 0.3);
      // (With the crest as it runs in, and with the wind.)
      let runs = -sea * sqrt(9.81 * BED * here.x) * 0.8 * age;
      c = vec3f(at.x + runs.x, fall * 0.9 + (0.3 + 1.1 * random) * fall * 0.6 * sqrt(age), at.y + runs.y) + wind * 0.3 * u.wind.x * age * blows;
      size *= 0.6 + 0.6 * age;
      strength *= 0.6 * s.broken * smoothstep(0.5, 1.5, s.last) * (1.0 - age / lasts) * smoothstep(0.0, 0.15, age) * smoothstep(0.4, 0.8, random);
    }
  } else {
    if (coast && shore_at(at).x < 110.0) {
      return out;
    }
    let texels = size * 0.5 * f32(textureDimensions(moved).x) / u.sizes.xy;
    let level = log2(max(texels, vec2f(1.0)));
    let here = textureSampleLevel(moved, round_again, at / u.sizes.x, 0, level.x) + textureSampleLevel(moved, round_again, at / u.sizes.y, 1, level.y) * vec4f(1.0, 1.0, 1.0, 0.0);
    var drift = vec2f(0.0);
    var rise = 0.8;
    if (sheet) {
      let life = fract(u.clock.x * (90.0 + floor(80.0 * r.w)) / 1000.0 + r.z);
      strength *= 0.16 * smoothstep(16.0, 22.0, u.wind.x) * sin(3.14159 * life);
      drops = 0.0;
    } else {
      let fresh = here.w - 1.0;
      if (fresh < 0.06 || blows <= 0.0) {
        return out;
      }
      let age = -log(min(fresh, 1.0)) / FRESH_FADES;
      drift = wind.xz * u.wind.x * 0.6 * age;
      rise = 0.3 * size + (0.3 + r.w) * sqrt(age) * u.wind.x * 0.07;
      size *= 0.6 + 0.5 * age;
      strength *= blows * smoothstep(0.06, 0.3, fresh) * (0.25 + 0.5 * r.w);
    }
    // (Over the water where it has been blown to, which is the crest's again: that runs about as fast.)
    let to = at + drift;
    let water = textureSampleLevel(moved, round_again, to / u.sizes.x, 0, level.x).xyz + textureSampleLevel(moved, round_again, to / u.sizes.y, 1, level.y).xyz;
    level_there = water.y;
    c = vec3f(to.x + water.x, water.y + rise, to.y + water.z) + wind * tipping(water.y).x;
  }
  let from_eye = c - u.eye.xyz;
  let far = length(from_eye);
  strength *= smoothstep(2.0, 8.0, far / size) * u.eye.w;
  if (strength < 0.01) {
    return out;
  }
  // It faces the eye, drawn out along the wind.
  let view = from_eye / far;
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), view) + vec3f(1e-5, 0.0, 0.0));
  let blown = wind - view * dot(wind, view);
  let upright = drops > 0.9 || sheet; // (a sheet lies along the water, whichever way it runs)
  let length_of = select(length(blown) * blows, select(0.0, 1.0, sheet), upright);
  let a = normalize(blown * select(1.0, 0.0, upright) + right * select(0.3, 1.0, upright) * select(-1.0, 1.0, dot(blown, right) > 0.0));
  let b = cross(view, a) * select(-1.0, 1.0, cross(view, a).y > 0.0);
  out.quad = vec2f(f32(v & 1u), f32(v >> 1u)) * 2.0 - 1.0;
  out.half_size = size * vec2f(1.0 + select(0.9, 2.5, sheet) * length_of, select(0.8, 0.22, sheet));
  let p = from_eye + a * out.quad.x * out.half_size.x + b * out.quad.y * out.half_size.y;
  out.above = (p.y + u.eye.y - level_there) / size;
  let deep = dot(p, u.ahead.xyz);
  out.pos = vec4f(dot(p, u.ray_x.xyz), dot(p, u.ray_y.xyz), deep * 1.000004 - u.ahead.w, deep);
  out.seed = vec4f(r.xy * 60.0, size, drops * smoothstep(120.0, 20.0, far));
  let sky = mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.6);
  let white = look.light.rgb * look.light.w * max(look.sun.y, 0.0) * 0.75 + sky * 1.05;
  let low = normalize(vec3f(view.x, 0.003, view.z));
  out.colour = vec4f(sea_in_air(as_filmed(white, full_day()), eased(open_sky(low, false)), sea_haze(far)), strength);
  return out;
}

@fragment
fn fs_spray(in: SprayOut) -> @location(0) vec4f {
  let q = in.quad;
  let p = q * in.half_size * vec2f(1.6, 2.2) / in.seed.z + in.seed.xy;
  // (Its outline is as torn as the rest of it, never round.)
  let bent = q + 0.9 * (vec2f(noise(p * 1.3), noise(p * 1.3 + 17.0)) - 0.5) * (1.0 - dot(q, q) * 0.5);
  let soft = (1.0 - smoothstep(0.1, 0.95, length(bent))) * smoothstep(1.0, 0.8, max(abs(q.x), abs(q.y)));
  let torn = 0.4 * noise(p + vec2f(0.0, 1.3 * noise(p * 0.7 + 9.0))) + 0.3 * noise(p * 2.7 + 5.0) + 0.18 * noise(p * 6.5) + 0.12 * noise(p * 15.0);
  let mist = smoothstep(0.45, 0.9, torn + 0.4 * soft - 0.1) * soft;
  // Drops, scattered: of one noise alone they would stand in rows, as in a weave. Too small to see, they are mist.
  let d = q * in.half_size;
  let e = d + 0.16 * vec2f(noise(d * 5.0 + in.seed.xy), noise(d * 5.0 + 23.0 + in.seed.yx));
  let drop = 0.55 * noise(e * 14.0 + in.seed.yx) + 0.45 * noise(vec2f(0.6 * e.x + 0.8 * e.y, 0.8 * e.x - 0.6 * e.y) * 23.0 + in.seed.xy);
  let seen = 1.0 - smoothstep(0.02, 0.05, length(fwidth(d)));
  let beads = mix(0.2, smoothstep(0.62, 0.76, drop), seen) * smoothstep(0.1, 0.5, soft);
  // (It thins out toward the water, which would cut it off along a line.)
  return vec4f(in.colour.rgb, in.colour.a * smoothstep(-0.25, 0.45, in.above) * mix(mist, 0.6 * mist + 0.7 * beads, in.seed.w));
}

// The haze by how far off it is, not by how near the horizon: from low down, a
// near crest stands as high as the horizon does. In a gale the air just over the
// water is full of spray, which hides more the lower one looks through it.
fn sea_haze(far: f32) -> f32 {
  let through = far * min(12.0 / max(u.eye.y, 12.0), 1.0);
  let blown = smoothstep(14.0, 22.0, u.wind.x) * 0.55 * (1.0 - exp(-through / 900.0));
  return max(1.0 - exp(-far / u.far.z) * (1.0 - blown), smoothstep(0.35, 0.95, far / u.far.y));
}
