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

// How far from the waterline the sea is at `at`, metres; below 0 on land.
const SHORE_REACH = 60.0; // eye heights, as COAST_HALF in coast-map.ts
fn offshore(at: vec2f) -> f32 {
  let p = at / EYE_HEIGHT;
  let past = p.y - clamp(p.y, -SHORE_REACH, SHORE_REACH); // (as coast_at in coast.wgsl)
  let m = textureSampleLevel(shore, smoothly, (p - vec2f(0.6841, 1.0) * past) / SHORE_REACH * 0.5 + 0.5, 0.0);
  return -(m.x + m.z) * EYE_HEIGHT - 12.0; // (the mesh lies 1.5 m low, and the shingle slopes; see SINK_COAST)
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
  if (u.far.w > 0.5) {
    shift *= mix(0.15, 1.0, smoothstep(0.0, 70.0, offshore(at))); // (the shallows still the waves)
  }
  var out: SeaOut;
  out.at = at;
  out.world = vec3f(at.x + shift.x, shift.y, at.y + shift.z);
  let r = out.world - u.eye.xyz;
  let deep = dot(r, u.ahead.xyz);
  out.pos = vec4f(dot(r, u.ray_x.xyz), dot(r, u.ray_y.xyz), deep * 1.000004 - u.ahead.w, deep);
  let level_way = normalize(vec3f(r.x, 0.0, r.z) + vec3f(1e-5, 0.0, 0.0));
  let low = normalize(vec3f(level_way.x, 0.003, level_way.z));
  out.air = open_sky(low, false);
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
  let squares = i32(u.sizes.w + 0.5);
  for (var c = 0; c < squares; c++) {
    let side = u.sizes[c];
    g += textureSampleGrad(slopes, round_again, in.at / side, c, dx / side, dy / side);
    foam += textureSampleGrad(moved, round_again, in.at / side, c, dx / side, dy / side).w * vec3f(1.0, 0.75, 0.35)[c];
  }
  foam *= u.clock.w;
  let slope = g.xy / max(vec2f(1.0) + g.zw, vec2f(0.35));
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
  if (u.far.w > 0.5) {
    let out = offshore(in.at);
    let ragged = out + 26.0 * (noise(in.at * 0.021) - 0.5) + 9.0 * (noise(in.at * 0.09) - 0.5);
    let lit_here = mix(grey, vec3f(luminance(grey)), 0.75) * mix(0.75, 1.2, sunshine * look.light.w);
    body = mix(body, lit_here * vec3f(0.17, 0.72, 0.7), 0.85 * exp(-max(ragged, 0.0) / 420.0));
    body = mix(body, lit_here * vec3f(0.62, 0.98, 0.88), 0.85 * exp(-max(ragged, 0.0) / 55.0));
    // The wash: it runs up and draws back, and leaves a ragged line of foam.
    let runs = out + 3.0 * sin(u.clock.x * 0.7 + 5.0 * noise(in.at * 0.013)) + 6.0 * (noise(in.at * 0.12) - 0.5);
    wash = smoothstep(9.0, 1.0, runs) * smoothstep(0.25, 0.6, foam_web(in.at) + 0.35 * smoothstep(5.0, 0.0, runs));
  }
  var water = mix(body, mirrored(r) * MIRROR, fresnel);

  // Foam: thick where a crest has just broken, then a web, then streaks along the wind
  // (not close by, where they look like shafts of light).
  let lit = look.light.rgb * look.light.w * max(look.sun.y, 0.0) * mix(0.3, 1.0, sunshine);
  let white = (lit * 0.85 + mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.5) * 0.55) * (0.6 + 0.4 * n.y);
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
  let whitened = clamp(max(torn * 0.92 + streaks, wash * 0.8), 0.0, 0.95);
  water = mix(water, white, whitened);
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

  // The haze by how far off it is, not by how near the horizon: from low down, a
  // near crest stands as high as the horizon does.
  let haze = max(1.0 - exp(-far / u.far.z), smoothstep(0.35, 0.95, far / u.far.y));
  water += gold * look.light.w * glint * up * (1.0 - hidden) * mix(0.1, 1.0, sunshine) * (1.0 - whitened);
  return vec4f(mix(water, in.air, haze) + dither(in.pos.xy), u.eye.w);
}

const DEEP = 0.8; // how light the water itself is, against the flat sea's
const MIRROR = 0.8; // and how much of the sky's light it gives back
