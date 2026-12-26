// The chalk coast (see coast.ts): cliffs, the downs on top of them and the pebble
// beaches at their foot, met by a ray for each pixel and drawn with the sky as one
// full-screen triangle, before the sea's mesh comes over it. It writes how far off the land
// is, by the mesh's own measure, so that the waves stand before it and behind it as they should.
// It comes after birds.wgsl, whose sky, noise and light it uses. Lengths are in eye heights.

@group(0) @binding(56) var coast_map: texture_2d<f32>; // x: how far inland; y: the downs' height; z: how far out the shingle comes (see Shore in coast-map.ts)
@group(0) @binding(57) var<uniform> coast: Coast;
@group(0) @binding(58) var coast_sampler: sampler;

struct Coast {
  near: f32, // where the mesh's depth begins, metres
  haze: f32, // metres until haze hides 63%
  waves: f32, // 1 while the mesh of waves covers the sea
  steps: f32, // the most a ray may take
}

const COAST_REACH = 60.0; // as COAST_HALF in coast-map.ts
const COAST_METRES = 95.0; // to an eye height
const COAST_TOP = 2.4; // no ground is higher
const SHELVES = 0.12; // the slope of the shingle, and the height it is heaped to (as in coast-map.ts)
const BERM = 0.05;
const RIBS_MOST = 0.17; // how far the ribs stand out from the line on the map, at most

// By photographs of Étretat, the Seven Sisters and Beachy Head.
const CHALK = vec3f(0.86, 0.82, 0.765);
const TURF = vec3f(0.2, 0.235, 0.085);
const TURF_DRY = vec3f(0.3, 0.275, 0.135);
const SOIL = vec3f(0.27, 0.19, 0.11);
const SHINGLE = vec3f(0.47, 0.42, 0.35);

fn coast_at(p: vec2f) -> vec3f {
  // (Past the map the coast runs straight on, the way it is laid out: the slant is the tangent of YAW in coast-map.ts.)
  let past = p.y - clamp(p.y, -COAST_REACH, COAST_REACH);
  return textureSampleLevel(coast_map, coast_sampler, (p - vec2f(0.6841, 1.0) * past) / COAST_REACH * 0.5 + 0.5, 0.0).xyz;
}

// How far the face stands out (above 0) or is cut back at `p`: buttresses between
// gullies, on them smaller ones, and flutes. They run from top to foot, as rain cuts them,
// but not straight: they wander, and blocks have broken out along the beds and joints.
fn ribs(q: vec3f, fp: f32) -> f32 {
  let p = q.xz + 0.05 * vec2f(noise(vec2f(q.y * 7.0, 0.5 + q.z)) - 0.5, noise(vec2f(q.y * 7.0, 9.5 + q.x)) - 0.5);
  var out = 0.15 * (noise(p * 2.1 + 7.3) - 0.5);
  // (the gullies are sharp, the buttresses broad, and many end part of the way up)
  let cut = 1.0 - smoothstep(0.0, 0.45, abs(2.0 * noise(p * 4.3 + 1.9) - 1.0));
  out -= 0.085 * cut * smoothstep(0.25, 0.65, noise(vec2f((q.x - q.z) * 1.3, q.y * 2.2 + 4.0)));
  if (fp < 0.06) {
    out += 0.026 * (noise(p * 16.0) - 0.5);
    out += 0.025 * (0.5 * (noise(vec2f(q.x * 9.0 + 3.1, q.y * 11.0)) + noise(vec2f(q.z * 9.0, q.y * 11.0 + 5.7))) - 0.5);
  }
  if (fp < 0.02) {
    out += 0.008 * (noise(p * 47.0) - 0.5);
    out += 0.014 * (0.5 * (noise(vec2f(q.x * 31.0, q.y * 44.0)) + noise(vec2f(q.z * 31.0 + 2.3, q.y * 44.0))) - 0.5);
  }
  return out;
}

// The land at a point: x, how far the point is from the cliff's face, level, below 0 behind it;
// y, how far above the downs; z, above the shingle; w, how high it is up the face, 0 to 1.
fn coast_gaps(q: vec3f, fp: f32) -> vec4f {
  let m = coast_at(q.xz);
  let shingle = min((m.x + m.z) * SHELVES, BERM);
  let top = m.y - 0.035 * exp(-max(m.x, 0.0) * 7.0); // (the turf rolls over a little at the edge)
  let up = clamp((q.y - shingle) / (top - shingle), 0.0, 1.0);
  var inland = m.x;
  if (abs(m.x) < 0.4) {
    inland += ribs(q, fp);
  } else if (m.x < 0.0) {
    inland += RIBS_MOST;
  }
  // The face leans back a little, more so near the foot, where what has fallen lies.
  let lean = 0.07 * up - 0.05 * exp(-up * 14.0);
  return vec4f(lean - inland, q.y - top, q.y - shingle, up);
}

fn coast_gap(q: vec3f, fp: f32) -> f32 {
  let g = coast_gaps(q, fp);
  return min(max(g.x, g.y), g.z);
}

// How far along `d` from `eye` the land is met; below 0, not at all.
fn coast_ray(eye: vec3f, d: vec3f, from_t: f32, to_t: f32, steps: i32, wide: f32) -> f32 {
  var most = to_t;
  if (d.y > 1e-4) {
    most = min(most, (COAST_TOP - eye.y) / d.y);
  } else if (d.y < -1e-4) {
    most = min(most, (eye.y + select(0.0, 0.12, coast.waves > 0.5)) / -d.y); // (under the waves' troughs the shingle runs on a little)
  }
  let flat_d = max(length(d.xz), 1e-3);
  let falls = max(-d.y, 0.0);
  var t = from_t;
  var before = t;
  for (var i = 0; i < steps; i++) {
    if (t > most) {
      break;
    }
    let q = eye + d * t;
    let g = coast_gaps(q, t * wide);
    let close = 0.0005 + t * wide * 0.5;
    let gap = min(max(g.x, g.y), g.z);
    if (gap < close * 0.2) {
      // Between the last two steps, where it goes in.
      var a = before;
      var b = t;
      for (var k = 0; k < 5; k++) {
        let mid = 0.5 * (a + b);
        if (coast_gap(eye + d * mid, t * wide) < close * 0.2) {
          b = mid;
        } else {
          a = mid;
        }
      }
      return b;
    }
    // As far as is safe: to the face straight on, down to the downs or the shingle.
    let to_face = g.x * select(0.95, 0.6, g.x < 0.35) / flat_d;
    let to_downs = g.y / (falls + 0.45 * flat_d);
    let to_shingle = g.z / (falls + SHELVES * flat_d);
    before = t;
    t += max(min(max(to_face, to_downs), to_shingle), max(close, select(0.0, 0.008 * t, g.x < -0.5))); // (a ray that skims the downs would else run out of steps)
  }
  if (t >= to_t || t < most) {
    // Out of steps, or at the end of the way: the downs run on to the horizon, where it goes down over them.
    let q = eye + d * t;
    let m = coast_at(q.xz);
    if (d.y < 0.0) {
      let down = clamp((eye.y - m.y) / -d.y, t, 600.0);
      if (coast_at((eye + d * down).xz).x > 0.0) {
        return down;
      }
      let foot = min(eye.y / -d.y, 600.0);
      if (foot > down && coast_at((eye + d * foot).xz).x > 0.0) {
        // A far cliff's face, between where it would meet the downs and the sea.
        var a = down;
        var b = foot;
        for (var k = 0; k < 8; k++) {
          let mid = 0.5 * (a + b);
          if (coast_at((eye + d * mid).xz).x > 0.0) {
            b = mid;
          } else {
            a = mid;
          }
        }
        return b;
      }
    }
    if (coast_gap(q, t * wide) < 0.05) {
      return t;
    }
  }
  return -1.0;
}

fn coast_colour(q: vec3f, d: vec3f, t: f32) -> vec3f {
  let fp = t * PIXEL_ANGLE;
  let e = max(0.004, fp * 0.8);
  let k = vec2f(1.0, -1.0);
  let n = normalize(k.xyy * coast_gap(q + k.xyy * e, fp) + k.yyx * coast_gap(q + k.yyx * e, fp)
    + k.yxy * coast_gap(q + k.yxy * e, fp) + k.xxx * coast_gap(q + k.xxx * e, fp));
  let g = coast_gaps(q, fp);
  let m = coast_at(q.xz);
  let face = g.x > g.y && g.x < g.z + 0.02 && g.w < 0.999;
  let below = -g.y; // under the turf's edge

  // The chalk: level beds, some with a line of dark flints, and stains that ran down from the soil.
  let bed = q.y + 0.012 * noise(q.xz * 3.0);
  let flints = smoothstep(0.7, 0.85, noise(vec2f(bed * 90.0, 3.5))) * smoothstep(0.25, 0.6, noise(vec2f(q.x + q.z, q.x - q.z) * 9.0 + bed * 30.0));
  let beds = noise(vec2f(bed * 17.0, 8.5));
  let streaks = noise(q.xz * 23.0) * 0.6 + noise(q.xz * 61.0 + q.y * 3.0) * 0.4;
  let set_back = clamp(0.5 - ribs(q, fp) * 5.0, 0.0, 1.0); // 1 deep in a gully
  var chalk = CHALK * (0.93 + 0.1 * fine(beds, 0.06, fp)) * (1.0 - 0.16 * flints * smoothstep(0.012, 0.003, fp));
  chalk = mix(chalk, chalk * vec3f(0.86, 0.79, 0.64), smoothstep(0.45, 0.8, fine(streaks, 0.03, fp)) * (0.25 + 0.6 * exp(-below * 5.0)));
  chalk = mix(chalk, chalk * vec3f(0.72, 0.74, 0.66), 0.7 * exp(-max(q.y, 0.0) * 14.0)); // (weed and wet where the sea reaches)
  chalk = mix(chalk, SOIL, smoothstep(0.03, 0.012, below + 0.012 * noise(q.xz * 30.0)));

  // The turf: short and olive, drier in patches and where it is thin along the edge.
  let patches = 0.6 * fine(noise(q.xz * 1.7), 0.6, fp) + 0.4 * fine(noise(q.xz * 7.0 + 4.0), 0.14, fp);
  var turf = mix(TURF, TURF_DRY, smoothstep(0.35, 0.75, patches + 0.25 * exp(-max(m.x, 0.0) * 5.0)));
  turf *= 0.85 + 0.3 * fine(noise(q.xz * 60.0), 0.017, fp);

  // The shingle, in ridges along the shore, dark where the waves have wet it.
  let out = m.x + m.z;
  let ridges = fine(noise(vec2f(out * 26.0, (q.x + q.z) * 0.8)), 0.04, fp);
  var stones = SHINGLE * (0.86 + 0.16 * ridges + 0.12 * fine(noise(q.xz * 160.0), 0.006, fp));
  stones *= mix(0.7, 1.0, smoothstep(0.0, 0.012, q.y + 0.008 * noise(q.xz * 6.0)));

  var c = select(turf, chalk, face);
  c = select(c, stones, g.z < 0.012 + fp && g.x > -0.02);
  let shade = select(1.0, mix(1.0, 0.72, set_back), face);

  // Lit by the sun, where nothing stands before it, and by the sky; the chalk throws light on itself.
  let day = full_day();
  let sun = look.sun.xyz;
  var open = smoothstep(-0.02, 0.08, dot(n, sun));
  if (open > 0.0 && sun.y > -0.02) {
    let from_q = q + n * (0.012 + fp);
    if (coast_ray(from_q, normalize(vec3f(sun.x, max(sun.y, 0.01), sun.z)), 0.01, 24.0, 28, 0.003) > 0.0) {
      open = 0.0;
    }
  }
  let sun_here = sun_through(q.xz, fp);
  let direct = max(dot(n, sun), 0.0) * 0.55 + 0.45 * ground_facing(n);
  var around = ground_ambient();
  if (face) {
    // (mostly from the pale sea and the chalk itself, not the blue overhead)
    around = mix(around, luminance(around) * vec3f(1.03, 1.0, 0.94), 0.7) * 1.3;
  }
  let light = land_light(day) * direct * open * sun_here
    + around * sky_side(n, day) * (0.8 + 0.2 * n.y) * shade * select(1.0, 1.15, face);
  return c * light * mix(1.0, shade, 0.5);
}

struct CoastOut {
  @location(0) colour: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment
fn fs_coast(in: SkyOut) -> CoastOut {
  let ndc = in.ndc;
  let through = look.ray_x.xyz * ndc.x + look.ray_y.xyz * ndc.y + look.ahead.xyz;
  let d = normalize(through);
  let eye = vec3f(look.eye_sea.x, look.eye_sea.z, look.eye_sea.y);
  var out: CoastOut;
  out.depth = 1.0;
  let t = coast_ray(eye, d, 0.002, 75.0, i32(coast.steps), PIXEL_ANGLE);
  let low = normalize(vec3f(d.x, 0.003, d.z));
  var c: vec3f;
  if (t > 0.0) {
    c = coast_colour(eye + d * t, d, t);
    let deep = dot(d, look.ahead.xyz) * t * COAST_METRES;
    out.depth = clamp((deep * 1.000004 - coast.near) / max(deep, 1e-3), 0.0, 0.9999999);
    c = mix(c, open_sky(low, false), 1.0 - exp(-t * COAST_METRES / coast.haze));
  } else if (coast.waves > 0.5 && d.y < 0.0) {
    c = open_sky(low, false); // (the waves cover it, all but a sliver along the horizon)
  } else {
    c = with_cumuli(clouds_over(open_sky(d, true), d), d);
    if (coast.waves < 0.5) {
      c = sea(c, d, asin(clamp(d.y, -1.0, 1.0)), open_sky(low, false));
      if (d.y < -0.0005) {
        // Milky by the shore, as in sea.wgsl.
        let far = eye.y / -d.y;
        let m = coast_at(eye.xz + d.xz * far);
        let out_m = max(-(m.x + m.z), 0.0) * COAST_METRES;
        let grey = luminance(mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.3));
        let near = (0.45 * exp(-out_m / 420.0) + 0.35 * exp(-out_m / 40.0)) * exp(-far * COAST_METRES / coast.haze) * (1.0 - pow(1.0 + d.y, 5.0));
        c = mix(c, grey * mix(vec3f(0.17, 0.72, 0.7), vec3f(0.62, 0.98, 0.88), exp(-out_m / 40.0)), near);
      }
    }
  }
  let rain = sky_rain();
  if (rain > 0.0) {
    c = in_rain(c, d, rain);
  }
  out.colour = vec4f(c + dither(in.pos.xy), 1.0);
  return out;
}
