// The red canyons (see canyon.ts): sheer walls of jointed sandstone, the slopes of ledges and
// fallen rock below them, and the sandy plain with its river, met by a ray for each pixel and
// drawn with the sky as one full-screen triangle. It comes after birds.wgsl, whose sky, noise and light
// it uses. Lengths are in eye heights (95 m); height 0 is the river.
// By photographs of Monument Valley, Canyonlands and Canyon de Chelly.

@group(0) @binding(56) var canyon_map: texture_2d<f32>; // x: how far in from the wall's edge; y: the top's height; z: how high the slope reaches; w: the plain's height (see canyon-map.ts)
@group(0) @binding(57) var<uniform> canyon: Canyon;
@group(0) @binding(58) var canyon_sampler: sampler;
@group(0) @binding(59) var canyon_wide: texture_2d<f32>; // x: how far off the river's bank is; y: how much of the sky is seen; z: the top's height, were none of it broken off; w: how far in from the edge, were it unbroken
@group(0) @binding(60) var canyon_plants: texture_2d<f32>; // the trees (see canyonPlants)
@group(0) @binding(61) var canyon_clear: texture_2d<f32>; // how far off any rock is, at least, in CLEAR_MOSTs

struct Canyon {
  near: f32, // where the depth begins, metres
  haze: f32, // metres until haze hides 63%
  spare: f32,
  steps: f32, // the most a ray may take
}

const CANYON_REACH = 60.0; // as in canyon-map.ts: CANYON_HALF, LEAN, TOP_MOST and SLOPE_LONG
const CLEAR_MOST = 3.0;
const LEAN = 0.05;
const CANYON_TOP = 2.85;
const SLOPE_LONG = 2.05;
const CANYON_METRES = 95.0; // to an eye height
const CANYON_FAR = 420.0; // the plain's end, for the haze has it by then
const RELIEF_MOST = 0.11; // how far the face stands out from the line on the map, at most

const RED_ROCK = vec3f(0.56, 0.315, 0.215);
const PALE_ROCK = vec3f(0.66, 0.475, 0.37); // the caprock, and beds here and there
const DARK_ROCK = vec3f(0.36, 0.17, 0.115); // the softer beds under the wall
const RED_SAND = vec3f(0.63, 0.37, 0.225);
const PALE_SAND = vec3f(0.665, 0.435, 0.28);
const VARNISH = vec3f(0.2, 0.125, 0.105);

fn canyon_at(p: vec2f) -> vec4f {
  return textureSampleLevel(canyon_map, canyon_sampler, p / CANYON_REACH * 0.5 + 0.5, 0.0) + vec4f(0.0, 1.75, 0.7, 0.0);
}
// The same worked out in full: what a sampler gives is rounded, and near by that shows as saw teeth along the ledges.
fn canyon_near(p: vec2f) -> vec4f {
  let side = vec2f(textureDimensions(canyon_map));
  let q = clamp((p / CANYON_REACH * 0.5 + 0.5) * side - 0.5, vec2f(0.0), side - 1.001);
  let i = vec2i(q);
  let f = q - floor(q);
  let a = mix(textureLoad(canyon_map, i, 0), textureLoad(canyon_map, i + vec2i(1, 0), 0), f.x);
  let b = mix(textureLoad(canyon_map, i + vec2i(0, 1), 0), textureLoad(canyon_map, i + vec2i(1, 1), 0), f.x);
  return mix(a, b, f.y) + vec4f(0.0, 1.75, 0.7, 0.0);
}
fn canyon_fit(p: vec2f, fp: f32) -> vec4f {
  if (fp < 0.004) {
    return canyon_near(p);
  }
  return canyon_at(p);
}
fn wide_at(p: vec2f) -> vec4f {
  return textureSampleLevel(canyon_wide, canyon_sampler, p / CANYON_REACH * 0.5 + 0.5, 0.0);
}
// 0 where `v` is a line's middle, 1 off it.
fn off_line(v: f32) -> f32 {
  return abs(2.0 * v - 1.0);
}

// How far `p` is from the nearest line where the noise passes its middle, in the noise's own measure.
fn line_off(p: vec2f) -> f32 {
  let v = noise_slope(p);
  return abs(v.x - 0.5) / max(length(v.yz), 0.25);
}

// How far the face stands out (above 0) or is cut back at `q`: columns and flutes between
// upright joints, sheets that have peeled off with a curved edge, and level beds, which
// show most in the thin-bedded cap and at the foot. `fp` is a pixel's width there.
// `out`: how far off the face it is asked for. Where that is well clear of it, the finer parts are left out,
// for the most they could be.
fn wall_relief(q: vec3f, m: vec4f, out: f32, fp: f32) -> f32 {
  let up = clamp((q.y - m.z) / max(m.y - m.z, 0.05), 0.0, 1.0);
  let y = q.y + 0.03 * (noise(q.xz * 0.9) - 0.5);
  // (The joints wander a little on their way down.)
  let s = q.xz + 0.009 * (vec2f(noise(vec2f(y * 6.0, 1.5)), noise(vec2f(y * 6.0, 7.5))) - 0.5);
  let broad = noise(s * 3.7 + 5.0);
  var r = 0.06 * (broad - 0.5) + 0.034 * (fine(noise(s * 9.1 + 31.0), 0.11, fp) - 0.5);
  let low = smoothstep(0.16, 0.06, up + 0.08 * (broad - 0.5));
  // Sheets that have come away.
  let sheet = noise(s * 3.0 + (y * 1.1 + 0.16 * broad) * vec2f(0.8, -0.63) + 60.0);
  let lap = 0.012 + 0.5 * fp;
  r += 0.02 * smoothstep(0.5 - lap, 0.5 + lap, sheet);
  let most = r + 0.036 + 0.03 * low;
  if (out - most > 0.015) {
    return most;
  }
  if (fp < 0.045) {
    r += 0.014 * (fine(noise(s * 23.0), 0.043, fp) - 0.5) + 0.006 * (fine(noise(s * 57.0 + 11.0), 0.0175, fp) - 0.5);
  }
  // Joints wide open in some places, closed in most.
  let opened = smoothstep(0.35, 0.62, noise(s * 1.7 + 9.0));
  r -= 0.045 * smoothstep(0.0, 0.12, opened) * (1.0 - smoothstep(0.0015, 0.001 + 0.0095 * opened + 0.7 * fp, line_off(s * 4.6 + 17.0) / 4.6)) * (1.0 - smoothstep(0.03, 0.08, fp));
  if (fp < 0.02) {
    r -= 0.012 * (1.0 - smoothstep(0.0006, 0.0035 + 0.6 * fp, line_off(s * 13.0 + 47.0) / 13.0)) * smoothstep(0.4, 0.65, noise(s * 5.5 + 3.0)) * (1.0 - smoothstep(0.008, 0.02, fp));
  }
  let small = noise(s * 8.3 + y * vec2f(-1.9, 1.6) + 21.0);
  r += 0.007 * smoothstep(0.4, 0.6, noise(s * 2.3 + y * 1.3 + 90.0)) * smoothstep(0.52 - 2.0 * lap, 0.52 + 2.0 * lap, small);
  // The beds.
  let cap = smoothstep(0.8, 0.86, up + 0.06 * (broad - 0.5));
  // (The rim itself is one thick bed, or its thin ones would stand against the sky as rags.)
  let whole = 1.0 - 0.85 * smoothstep(0.9, 0.95, up);
  let bed = noise(vec2f(y * 27.0, 3.5)) + 0.35 * (small - 0.5);
  let thin = noise(vec2f(y * 71.0, 13.5)) + 0.3 * (small - 0.5);
  r += (0.004 + 0.022 * cap * whole + 0.018 * low) * (smoothstep(0.4, 0.56, bed) - 0.5);
  r += (0.002 + 0.007 * cap * whole + 0.008 * low) * (fine(smoothstep(0.38, 0.6, thin), 0.014, fp) - 0.5);
  r += 0.03 * low + 0.008 * cap * (1.0 - whole);
  // A parting or two between the thick beds, notched where the rock is soft.
  let part = min(abs(up - 0.47 - 0.05 * (noise(q.xz * 0.6 + 3.0) - 0.5)), abs(up - 0.7));
  r -= 0.02 * (1.0 - smoothstep(0.006, 0.022, part)) * smoothstep(0.35, 0.6, noise(s * 1.2 + 77.0));
  return max(r, -0.095);
}

const SIDES = array<vec2f, 5>(vec2f(1.0, 0.0), vec2f(0.309, 0.951), vec2f(-0.809, 0.588), vec2f(-0.809, -0.588), vec2f(0.309, -0.951));
// Blocks of fallen rock at `p`, one to a square at most: how high the topmost stands (x, in squares), how its sides lean (yz) and a
// number of its own (w). In `share` of the places. Flat-sided, not round: they broke off along beds and joints.
fn blocks_at(p: vec2f, size: f32, share: f32, salt: u32) -> vec4f {
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) / size + 0.7 * vec2f(noise(p * 0.31 / size), noise(p * 0.31 / size + 23.0))
    + 0.09 * (vec2f(noise(p * 6.0 / size), noise(p * 6.0 / size + 31.0)) - 0.5);
  let c0 = floor(q - 0.5);
  var best = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
    if (ihash(c, salt + 1u) > share) {
      continue;
    }
    let id = ihash(c, salt);
    let off = q - c - 0.5 - 0.5 * (vec2f(ihash(c, salt + 2u), ihash(c, salt + 3u)) - 0.5);
    let big = 0.2 + 0.32 * fract(id * 37.0) * fract(id * 37.0) + 0.1 * fract(id * 91.0);
    if (dot(off, off) > 7.7 * big * big) {
      continue; // (beyond its furthest corner)
    }
    let turn = 6.2831853 * id;
    let way = vec2f(cos(turn), sin(turn));
    let r = vec2f(dot(off, way) / (big * (1.05 + 0.5 * fract(id * 53.0))), dot(off, vec2f(-way.y, way.x)) / big);
    // Five sides, each at its own distance, and a tilted top: angular, as broken sandstone is.
    var far = -1.0;
    var side = vec2f(0.0);
    for (var f = 0; f < 5; f++) {
      let own = fract(id * (17.0 + 29.0 * f32(f)));
      let way_f = SIDES[f] + 0.9 * (own - 0.5) * SIDES[f].yx * vec2f(-1.0, 1.0);
      let at = dot(r, way_f) * (0.72 + 0.75 * fract(own * 7.0));
      if (at > far) {
        far = at;
        side = way_f;
      }
    }
    let tilt = 0.9 * (vec2f(fract(id * 71.0), fract(id * 113.0)) - 0.5);
    let above = 0.85 * (0.6 + 0.7 * fract(id * 43.0)) * (1.0 + dot(tilt, r));
    let flank = 6.0 * (1.0 - far);
    // (An edge knocked off here and there.)
    let bevel = above + 0.75 - 1.2 * far;
    let h = big * min(min(above, flank), bevel);
    if (h > best.x) {
      var lean = -tilt * above;
      if (flank < min(above, bevel)) {
        lean = 2.2 * side;
      } else if (bevel < above) {
        lean = 0.9 * side - tilt;
      }
      best = vec4f(h, way * lean.x + vec2f(-way.y, way.x) * lean.y, id);
    }
  }
  return best;
}

// How much of the slope at `p` fallen rock covers, 0 to 1; elsewhere its own beds stand out as ledges.
fn rubble(p: vec2f) -> f32 {
  return smoothstep(0.42, 0.62, 0.65 * noise(p * 1.15 + 14.0) + 0.35 * noise(p * 4.1 + 2.0));
}

// The ground's height at `p`, off the walls: the slope at their feet, with ledges and gullies, down to the plain.
// `y`: the height it is asked for. Well clear above the ground, the blocks are left out, for the most they stand up.
const NO_BLOCKS = -9.0; // (as `y`: the ground under them)
fn canyon_ground(p: vec2f, m: vec4f, fp: f32, y: f32) -> f32 {
  let high = m.z - m.w;
  let on = 1.0 - clamp(max(-m.x - LEAN, 0.0) / (high * SLOPE_LONG), 0.0, 1.0);
  var h = m.w + high * pow(on, 1.45);
  let steep = smoothstep(0.0, 0.3, on);
  let n1 = noise(p * 2.3 + 8.0);
  let n2 = fine(noise(p * 6.1 + 40.0), 0.16, fp);
  h -= high * 0.2 * steep * (1.0 - 0.75 * on) * (1.0 - smoothstep(0.0, 0.4, off_line(0.7 * n1 + 0.3 * n2)));
  h += (0.012 + 0.03 * steep) * (n2 - 0.5);
  // The harder beds stand out: a bench, then a step up. On the plain low ones, here and there.
  let fallen = rubble(p);
  if (on > 0.03) {
    let b = (h + 0.05 * (n1 - 0.5)) / 0.105 + 0.8 * noise(vec2f(h * 5.0, 61.5));
    let up = fract(b);
    let step = smoothstep(0.68, 0.94, up);
    h += 0.105 * (step - up) * steep * (0.92 - 0.75 * fallen);
  } else {
    let b = (h + 0.022 * (n2 - 0.5)) / 0.034;
    let up = fract(b);
    h += 0.034 * (smoothstep(0.72, 0.97, up) - up) * smoothstep(0.52, 0.68, noise(p * 0.8 + 71.0)) * smoothstep(0.0, 0.03, m.w - 0.04);
  }
  if (fp < 0.03) {
    h += (0.004 + 0.012 * steep) * (fine(noise(p * 17.0), 0.06, fp) - 0.5) + (0.0012 + 0.004 * steep) * (fine(noise(p * 47.0 + 5.0), 0.021, fp) - 0.5);
  }
  if (fp < 0.01 && m.w > 0.03 && y > NO_BLOCKS) {
    if (y - h > 0.065) {
      return max(h, 0.0) + 0.05;
    }
    let share = 0.004 + 0.55 * fallen * steep + 0.12 * steep;
    h += 0.05 * blocks_at(p, 0.05, share, 511u).x * (1.0 - smoothstep(0.006, 0.01, fp));
  }
  return max(h, 0.0); // (the river lies at 0)
}

// How far `q` is out from the wall's face (x), over the top (y) and over the ground (z). Inside the rock
// both of the first are below 0.
fn canyon_gaps(q: vec3f, m: vec4f, fp: f32) -> vec3f {
  let up = clamp((q.y - m.z) / max(m.y - m.z, 0.05), 0.0, 1.0);
  var out = -m.x - LEAN * (1.0 - up);
  var over = q.y - m.y - 0.06;
  if (out > RELIEF_MOST + 0.03) {
    out -= RELIEF_MOST; // (too far off for it to matter)
  } else if (out > -RELIEF_MOST && over < 0.1) {
    out -= wall_relief(q, m, out, fp);
  }
  if (over < 0.12 && m.x > -0.2) {
    // The top: swells of bare rock, stepped where a bed ends.
    let n1 = noise(q.xz * 2.1 + 3.0);
    let b = (m.y + 0.1 * (n1 - 0.5) + 0.03 * (noise(q.xz * 7.3) - 0.5)) / 0.03;
    let up_b = fract(b);
    over = q.y - 0.03 * (b + 0.85 * (smoothstep(0.6, 0.95, up_b) - up_b)) - 0.006 * (fine(noise(q.xz * 29.0), 0.034, fp) - 0.5);
  }
  var ground = q.y - m.z - 0.2;
  if (ground < 0.12) {
    let rough = q.y - m.w - (m.z - m.w) * pow(1.0 - clamp(max(-m.x - LEAN, 0.0) / ((m.z - m.w) * SLOPE_LONG), 0.0, 1.0), 1.45);
    ground = select(rough - 0.06, q.y - canyon_ground(q.xz, m, fp, q.y), rough < 0.16);
  }
  return vec3f(out, over, ground);
}
fn canyon_gap(q: vec3f, fp: f32) -> f32 {
  let g = canyon_gaps(q, canyon_fit(q.xz, fp), fp);
  return min(max(g.x, g.y), g.z);
}

const TIP_SLOPE = 2.0; // how fast the gap may close in on a thin tip and open again
const BUSH_TOP = 0.021; // no bush is taller
const BANK_TOP = 0.04; // but the willows by the river, which grow only where the plain is lower than BANK_LOW
const BANK_LOW = 0.15;
var<private> low_from: f32 = 0.0; // where the ray last came down among the bushes
var<private> low_first: vec2f = vec2f(0.0); // and where it first did, and rose again: over a swell's crest, past the bushes on it

// Where the ray meets the land, or -1. `wide`: how much wider a pixel gets with each unit. Not `exact`: whether it does is all that is asked.
fn canyon_ray(eye: vec3f, d: vec3f, from_t: f32, to_t: f32, steps: i32, wide: f32, exact: bool) -> f32 {
  var most = to_t;
  var t = from_t;
  if (d.y > 1e-4) {
    most = min(most, (CANYON_TOP - eye.y) / d.y);
  } else if (eye.y > CANYON_TOP) {
    if (d.y > -1e-4) {
      return -1.0;
    }
    t = max(t, (CANYON_TOP - eye.y) / d.y);
  }
  let flat_d = max(length(d.xz), 1e-3);
  let falls = max(-d.y, 0.0);
  var before = t;
  var earlier = t; // the step before that
  var gap_before = 1e3;
  var gap_earlier = 1e3;
  var hit = -1.0;
  var dense_to = -1.0; // up to where it goes in short steps, and how long they are
  var dense = 0.0;
  var among = false;
  low_from = t;
  low_first = vec2f(-1.0);
  for (var i = 0; i < steps && t < most; i++) {
    let q = eye + d * t;
    let fp = t * wide;
    let m = canyon_fit(q.xz, fp);
    let g = canyon_gaps(q, m, fp);
    let close = 0.0004 + fp * 0.4;
    let gap = min(max(g.x, g.y), g.z);
    if (g.z < select(BUSH_TOP, BANK_TOP, m.w < BANK_LOW)) {
      if (!among) {
        low_from = before;
      }
      among = true;
    } else {
      if (among && low_first.y < 0.0) {
        low_first = vec2f(low_from, t);
      }
      among = false;
    }
    if (gap < close * 0.25) {
      hit = t;
      break;
    }
    if (t >= dense_to && gap_before < gap_earlier && gap_before <= gap && min(gap_earlier + gap_before - TIP_SLOPE * (before - earlier), gap_before + gap - TIP_SLOPE * (t - before)) < 0.0 && t < 6.0) {
      // It has just passed close by something: a thin tip may lie between two steps. Back, and through
      // there again in short ones. (In this same loop: one of its own would hold up the pixels beside it.)
      dense_to = t;
      dense = (t - earlier) / 6.0;
      t = earlier + dense;
      before = earlier;
      gap_before = gap_earlier;
      continue;
    }
    // (The beds jut out over a short height: a ray going steeply up or down must not leap one.)
    var to_face = g.x * select(select(0.62, 0.5, g.x < 0.2), 0.32, g.x < 0.035) / (flat_d + select(0.0, select(1.0, 2.2, g.x < 0.03) * abs(d.y), g.x < 0.07));
    var to_top = g.y / (falls + select(0.4, 1.0, g.y < 0.05) * flat_d);
    // (Pillars stand out or back, whole or broken off, each on its own: near the edge no leap past the next.)
    let clear = CLEAR_MOST * textureSampleLevel(canyon_clear, canyon_sampler, q.xz / CANYON_REACH * 0.5 + 0.5, 0.0).x;
    if (clear > 0.0) {
      // (Over a stump, how far down to its top says nothing of the pillar beside it.)
      to_face = clear / flat_d;
      to_top = min(to_top, max(q.y - wide_at(q.xz).z - 0.08, 0.0) / (falls + 0.06 * flat_d));
    } else if (m.x < 0.45 && q.y > m.z - 0.02) {
      let w = wide_at(q.xz);
      if (w.w < 0.32) {
        let next = max(0.2 * min(g.x, 0.1), min(max(0.07 * t, 0.008), 0.035 + 0.008 * max(t - 3.0, 0.0))) / flat_d;
        // (From above, no further than down to where the tallest of them stands.)
        let above = max(q.y - w.z - 0.08, 0.0) / (falls + 0.06 * flat_d);
        to_top = min(to_top, max(next, above));
        to_face = min(to_face, max(next, above));
      }
    }
    let to_ground = g.z / (falls + select(0.75, 0.35, g.x > 1.4) * flat_d);
    earlier = before;
    before = t;
    gap_earlier = gap_before;
    gap_before = gap;
    // (One that skims along a wall or a plain goes faster towards the end of its steps, or it would never get past.)
    let hurry = 1.0 + 0.02 * max(f32(i) - 0.55 * f32(steps), 0.0);
    let leap = hurry * max(min(max(to_face, to_top), to_ground), max(close, 0.0022 * t));
    t += select(leap, min(leap, dense), t < dense_to - 0.01 * dense);
  }
  if (hit > 0.0) {
    // (Here, not in the loop: there the pixels beside it would all wait for it.)
    if (!exact) {
      return hit;
    }
    var a = before;
    for (var k = 0; k < 8; k++) {
      let mid = 0.5 * (a + hit);
      if (canyon_gap(eye + d * mid, mid * wide) < (0.0004 + mid * wide * 0.4) * 0.25) {
        hit = mid;
      } else {
        a = mid;
      }
    }
    return hit;
  }
  if (t < most && t < CANYON_REACH) {
    return select(t, -1.0, d.y > 0.0 && gap_before > 4.0 * (0.0004 + t * wide * 0.4)); // (out of steps, skimming the ground; or past a wall and away)
  }
  if (t < to_t && d.y < 0.0) {
    // Out of steps, or past the map: down onto the plain.
    let m = canyon_at((eye + d * t).xz);
    let down = (eye.y - select(m.w, m.y, m.x > 0.0)) / falls;
    return select(-1.0, clamp(down, t, CANYON_FAR), down < CANYON_FAR * 3.0);
  }
  return -1.0;
}

// The trees, as the coast's (see plants_ray there): the pictures of trees.ts, each where the map has it.
const PLANT_GRID = 0.2; // as in canyon-map.ts
const PLANTS_SIDE = 600;
const PLANTS_TOP = 0.17; // none is taller
const PLANTS_FAR = 45.0; // and further off none shows
const JUNIPER = 5; // these stand in the northern conifers' places (see CANYON_KINDS in trees.ts)
const OLD_JUNIPER = 6;
const COTTONWOOD = 2;
const BOX_ELDER = 3; // and other young trees by the river
const SAGE = 14;
const RABBITBRUSH = 12;
const BUNCHGRASS = 13;
const BANK_WILLOW = 15; // and tamarisk

struct Plant {
  found: bool,
  t: f32,
  n: vec3f,
  sky: f32,
  bark: f32,
  tint: f32,
  kind: i32,
  chance: f32,
  up: f32, // how far up it, 0 to 1
}

fn plant_foot(foot: vec2f) -> f32 {
  let m = canyon_at(foot);
  if (m.x > 0.0) {
    let b = (m.y + 0.1 * (noise(foot * 2.1 + 3.0) - 0.5) + 0.03 * (noise(foot * 7.3) - 0.5)) / 0.03;
    let up = fract(b);
    return 0.03 * (b + 0.85 * (smoothstep(0.6, 0.95, up) - up)) + 0.006 * (noise(foot * 29.0) - 0.5);
  }
  return canyon_ground(foot, m, 0.004, NO_BLOCKS);
}

// Whether what was met at `at` of a plant gives way because the eye is in among its branches: the
// juniper's are so dense that what is left hanging before the eye is only scraps of leaf and bark.
// It goes in sprays as the eye comes in, until none is left.
fn gives_way(at: vec3f, foot: vec3f, tall: f32, wide: f32) -> bool {
  let eye = vec3f(look.eye_sea.x, look.eye_sea.z, look.eye_sea.y);
  let off = (eye - foot - vec3f(0.0, 0.5 * tall, 0.0)) / vec3f(wide, 0.55 * tall, wide);
  let into = 1.0 - smoothstep(0.85, 1.25, length(off));
  if (into <= 0.0) {
    return false;
  }
  let q = (at - foot) * 22.0 / tall;
  return noise(q.xz + q.y * vec2f(0.7, -0.6)) < 1.02 * into;
}

fn trees_ray(o: vec3f, d: vec3f, to_t: f32, steps: i32) -> Plant {
  var out = Plant(false, to_t, vec3f(0.0, 1.0, 0.0), 1.0, 0.0, 0.0, 0, 0.0, 0.0);
  var t = 0.0;
  var end = min(to_t, PLANTS_FAR);
  let over = CANYON_TOP - 0.3 + PLANTS_TOP;
  if (d.y < -1e-4) {
    t = max((over - o.y) / d.y, 0.0);
  } else if (o.y > over) {
    return out;
  } else if (d.y > 1e-4) {
    end = min(end, (over - o.y) / d.y);
  }
  let flat_d = max(length(d.xz), 1e-4);
  let w = d.xz / flat_d;
  let ahead = select(vec2f(-1.0), vec2f(1.0), d.xz >= vec2f(0.0));
  let slow = max(abs(d.xz), vec2f(1e-6)) / PLANT_GRID;
  for (var i = 0; i < steps && t < end; i++) {
    let q = (o.xz + d.xz * t + CANYON_REACH) / PLANT_GRID;
    let c = vec2i(floor(q));
    if (any(c < vec2i(0)) || any(c >= vec2i(PLANTS_SIDE))) {
      break;
    }
    let one = textureLoad(canyon_plants, c, 0);
    let clear = select(0.0, one.x - 1.0, one.w < 0.0);
    let edge = select(q - vec2f(c) + clear, vec2f(c) + 1.0 + clear - q, ahead > vec2f(0.0)) / slow;
    let here = t;
    t += max(min(edge.x, edge.y), 0.0) + 0.0004;
    if (one.w < 0.0) {
      continue;
    }
    let foot = (vec2f(c) + one.xy) * PLANT_GRID - CANYON_REACH;
    let tall = one.z * smoothstep(PLANTS_FAR, PLANTS_FAR * 0.75, here);
    let off = o.xz - foot;
    let kind = i32(one.w);
    let chance = fract(one.w) / 0.96;
    if (abs(off.x * w.y - off.y * w.x) > tall) {
      continue;
    }
    // (Whether the ray passes at about its height, by the map alone, before the ground is worked out in full.)
    let beside = max(-dot(off, w) / flat_d, 0.0);
    let past = o.y + d.y * beside;
    let slack = tall * (1.3 + abs(d.y) / flat_d) + 0.12;
    let m = canyon_at(foot);
    let rough = select(m.w + (m.z - m.w) * pow(1.0 - clamp(max(-m.x - LEAN, 0.0) / ((m.z - m.w) * SLOPE_LONG), 0.0, 1.0), 1.45), m.y, m.x > 0.0);
    if (abs(past - rough) > slack) {
      continue;
    }
    let ground = plant_foot(foot) - 0.03 * tall;
    let big = tall / 1.6;
    let wide = big * select(1.0, 1.25, kind == COTTONWOOD) * (0.88 + 0.3 * fract(chance * 7.0));
    var best: ReliefHit;
    best.t = out.t;
    take_tree(&best, o, d, Standing(vec3f(foot.x, ground, foot.y), big, 1.0, wide / big * select(1.0, -1.0, fract(chance * 5.0) < 0.5), 6.2831853 * fract(chance * 17.0), 0.0), kind, vec2f(0.0));
    if (best.found && !gives_way(o + d * best.t, vec3f(foot.x, ground, foot.y), tall, 0.8 * wide)) {
      out = Plant(true, best.t, best.n, best.g.up, select(0.0, 1.0, best.g.mat == M_TRUNK), fract(best.g.id.y), kind, chance, clamp((o.y + d.y * best.t - ground) / tall, 0.0, 1.0));
      break;
    }
  }
  return out;
}

// The bushes: sagebrush, rabbitbrush, blackbrush and tufts of grass, one to a square of 3 m at
// most. Near, from the pictures; further off, where one is a few pixels, a round cushion.
const BUSH_GRID = 0.032;
const BUSH_FINE = 0.0021; // a pixel's width there, up to which they are pictures
const BUSH_LAST = 0.0105; // and from which they are only a tone of the ground

struct Bush {
  foot: vec2f,
  tall: f32, // 0: none
  wide: f32, // its half width
  kind: i32,
  chance: f32,
}
// How far `p` is in the belt of willows and tamarisks that lines the river without a break, 0 to 1: from the
// mud at the water's edge to where the ground gets dry, its width uneven.
fn bank_grows(p: vec2f, m: vec4f) -> f32 {
  if (m.w > BANK_LOW || m.x > -0.02) {
    return 0.0;
  }
  let wide = 0.24 + 0.24 * noise(p * 1.1 + 27.0) + 0.07 * (noise(p * 9.0) - 0.5);
  return smoothstep(0.007, 0.013, m.w) * smoothstep(wide, 0.55 * wide, wide_at(p).x);
}
// How thickly the bushes stand in it, 0 to 1, where bank_grows is `bank`: in clumps with grass between them, closest by the water.
fn thicket_stands(p: vec2f, bank: f32) -> f32 {
  let clump = smoothstep(0.38, 0.62, 0.6 * noise(p * 7.0 + 81.0) + 0.4 * noise(p * 19.0 + 23.0));
  let by_water = smoothstep(0.13, 0.05, wide_at(p).x);
  return bank * mix(mix(0.1, 0.36, by_water), mix(0.56, 0.7, by_water), clump);
}
// How thickly they stand at `p`, 0 to 1.
fn bushes_grow(p: vec2f, m: vec4f) -> f32 {
  let patch_ = 0.6 * noise(p * 0.75 + 19.0) + 0.4 * noise(p * 3.4 + 7.0);
  let on = 1.0 - clamp(max(-m.x - LEAN, 0.0) / ((m.z - m.w) * SLOPE_LONG), 0.0, 1.0);
  let ground = select(mix(0.62, 0.3, smoothstep(0.05, 0.5, on)), 0.3 * smoothstep(0.05, 0.3, m.x), m.x > -0.02);
  return ground * smoothstep(0.24, 0.62, patch_) * smoothstep(0.022, 0.05, m.w) * smoothstep(0.02, 0.1, abs(m.x));
}
fn bush_at(c: vec2f) -> Bush {
  let own = ihash(c, 611u);
  var b = Bush((c + 0.2 + 0.6 * vec2f(ihash(c, 613u), ihash(c, 615u))) * BUSH_GRID, 0.0, 0.0, SAGE, fract(own * 193.0));
  let m = canyon_at(b.foot);
  let bank = bank_grows(b.foot, m);
  if (bank > 0.0 && own < thicket_stands(b.foot, bank)) {
    // (Anywhere in its square, and of all sizes, the tall ones in clumps: alike and near the squares' middles
    // they stand in rows, as in a vineyard.)
    b.foot = (c + 0.08 + 0.84 * vec2f(ihash(c, 613u), ihash(c, 615u))) * BUSH_GRID;
    b.kind = BANK_WILLOW;
    let own_size = ihash(c, 619u);
    let size = 0.5 * own_size * own_size + 0.5 * smoothstep(0.25, 0.75, noise(b.foot * 9.0 + 51.0));
    b.tall = (0.009 + 0.03 * size) * (0.55 + 0.45 * bank);
    b.wide = (0.011 + 0.36 * b.tall) * (0.85 + 0.35 * ihash(c, 621u));
    return b;
  }
  if (own < bushes_grow(b.foot, m)) {
    let pick = 0.7 * ihash(c, 617u) + 0.3 * noise(b.foot * 1.3 + 90.0);
    let size = ihash(c, 619u);
    if (pick < 0.36) {
      b.kind = BUNCHGRASS;
      b.tall = 0.0035 + 0.0035 * size;
      b.wide = b.tall * 0.75;
    } else if (pick < 0.62) {
      b.kind = RABBITBRUSH;
      b.tall = 0.006 + 0.007 * size;
      b.wide = b.tall * 0.72;
    } else {
      b.tall = 0.006 + 0.009 * size * size;
      b.wide = b.tall * 0.8;
    }
  }
  return b;
}
fn bush_ground(foot: vec2f, fp: f32) -> f32 {
  let m = canyon_at(foot);
  if (m.x > 0.0) {
    return plant_foot(foot);
  }
  return canyon_ground(foot, m, max(fp, 0.001), NO_BLOCKS);
}

fn bushes_ray(o: vec3f, d: vec3f, from_t: f32, to_t: f32, steps: i32, wide: f32) -> Plant {
  var out = Plant(false, to_t, vec3f(0.0, 1.0, 0.0), 1.0, 0.0, 0.0, 0, 0.0, 0.0);
  var t = max(from_t - BUSH_GRID, 0.0);
  let end = min(to_t + 0.5 * BUSH_GRID, BUSH_LAST / max(wide, 1e-6));
  let ahead = select(vec2f(-1.0), vec2f(1.0), d.xz >= vec2f(0.0));
  let slow = max(abs(d.xz), vec2f(1e-6)) / BUSH_GRID;
  for (var i = 0; i < steps && t < end; i++) {
    let q = (o.xz + d.xz * t) / BUSH_GRID;
    let c = floor(q);
    let edge = select(q - c, c + 1.0 - q, ahead > vec2f(0.0)) / slow;
    let here = t;
    t += max(min(edge.x, edge.y), 0.0) + 0.0001;
    let b = bush_at(c);
    let fp = here * wide;
    if (b.tall <= 0.0) {
      continue;
    }
    let grown = 1.0 - smoothstep(0.75 * BUSH_LAST, BUSH_LAST, fp);
    let ground = bush_ground(b.foot, fp);
    if (fp < BUSH_FINE) {
      let shape = SHRUB_SHAPE[b.kind - TREE_SHRUBS];
      let big = 1.08 * b.tall / shape.x;
      var best: ReliefHit;
      best.t = out.t;
      take_tree(&best, o, d, Standing(vec3f(b.foot.x, ground - 0.06 * b.tall, b.foot.y), big, 1.0, select(1.0, -1.0, b.chance < 0.5) * clamp(b.wide / (big * shape.y), 0.6, 1.5), 6.2831853 * fract(b.chance * 17.0), 0.0), b.kind, vec2f(0.0));
      if (best.found && !gives_way(o + d * best.t, vec3f(b.foot.x, ground, b.foot.y), b.tall, b.wide)) {
        out = Plant(true, best.t, best.n, best.g.up, select(0.0, 1.0, best.g.mat == M_TRUNK), fract(best.g.id.y), b.kind, b.chance, clamp((o.y + d.y * best.t - ground) / b.tall, 0.0, 1.0));
        break;
      }
      continue;
    }
    // A cushion: the ray's way past its middle, in its own measure.
    let into = vec3f(1.0 / b.wide, 1.9 / b.tall, 1.0 / b.wide) / max(grown, 0.05);
    let a = (o - vec3f(b.foot.x, ground + 0.4 * b.tall * grown, b.foot.y)) * into;
    let v = d * into;
    let vv = dot(v, v);
    let near = -dot(a, v) / vv;
    let off = a + v * near;
    let r2 = dot(off, off);
    var ragged = 0.8 + 0.5 * (noise(vec2f(off.x - off.z, off.y) * 2.6 + b.chance * 60.0) - 0.5);
    let shaggy = b.kind == BANK_WILLOW;
    if (shaggy) {
      ragged += 0.55 * (noise(vec2f(off.x - off.z, off.y) * 6.5 + b.chance * 40.0) - 0.5);
    }
    if (r2 > ragged) {
      continue;
    }
    let hit = near - sqrt((ragged - r2) / vv);
    if (hit <= 0.0 || hit > out.t + 0.3 * b.tall) {
      continue;
    }
    var n = a + v * hit;
    if (shaggy) {
      // Many stems, not one ball: its face is broken into sprays.
      let at = vec2f(n.x - n.z, n.y + 0.5 * n.x) * 3.6 + b.chance * 70.0;
      n += 1.1 * (vec3f(noise(at), noise(at + 17.0), noise(at + 41.0)) - 0.5);
    }
    out = Plant(true, min(hit, out.t), normalize(n * into), clamp(0.55 + 0.45 * n.y, 0.12, 1.0), 0.0, noise(vec2f(n.x + n.y, n.z - n.y) * 3.1 + b.chance * 90.0), b.kind, b.chance, clamp(0.5 + 0.5 * n.y, 0.0, 1.0));
    break;
  }
  return out;
}

// How far the bushes about `q` keep the sun (x) and the sky (y) from the ground, 0 to 1.
fn bushes_shade(q: vec3f, sun: vec3f, fp: f32) -> vec2f {
  let slant = -sun.xz / max(sun.y, 0.22);
  let mid = q.xz - slant * 0.004;
  let c0 = floor(mid / BUSH_GRID - 0.5);
  var lit = 1.0;
  var open = 1.0;
  for (var k = 0; k < 4; k++) {
    let b = bush_at(c0 + vec2f(f32(k & 1), f32(k >> 1)));
    if (b.tall <= 0.0) {
      continue;
    }
    let off = q.xz - b.foot;
    // Its shade is an oval from its foot on, away from the sun.
    let long = slant * b.tall * 0.8;
    let l = max(length(long), 1e-5);
    let along = dot(off, long) / l;
    let past = off - long / l * clamp(along, 0.0, l);
    lit = min(lit, smoothstep(0.7, 1.05 + 2.0 * fp / b.wide, length(past) / b.wide + 0.25 * (noise(q.xz * 260.0) - 0.5)));
    open *= 1.0 - 0.55 * smoothstep(1.5, 0.3, length(off) / b.wide);
  }
  return vec2f(1.0 - lit, 1.0 - open) * (1.0 - smoothstep(0.6 * BUSH_LAST, BUSH_LAST, fp));
}

// The same for the trees nearest `q`. (Their pictures are flat: with the sun high they alone would throw next to no shade.)
fn trees_shade(q: vec3f, sun: vec3f, fp: f32) -> vec2f {
  let up = normalize(vec3f(sun.x, max(sun.y, 0.06), sun.z));
  let c0 = vec2i(floor((q.xz + CANYON_REACH) / PLANT_GRID - 0.5));
  var lit = 1.0;
  var open = 1.0;
  for (var k = 0; k < 4; k++) {
    let c = c0 + vec2i(k & 1, k >> 1);
    if (any(c < vec2i(0)) || any(c >= vec2i(PLANTS_SIDE))) {
      continue;
    }
    let one = textureLoad(canyon_plants, c, 0);
    if (one.w < 0.0) {
      continue;
    }
    let foot = (vec2f(c) + one.xy) * PLANT_GRID - CANYON_REACH;
    let off = q.xz - foot;
    let wide = one.z * select(0.42, 0.52, i32(one.w) == COTTONWOOD);
    if (dot(off, off) > 9.0 * one.z * one.z) {
      continue;
    }
    // (The ground about its foot is taken as level.)
    let to = vec3f(-off.x, 0.55 * one.z, -off.y);
    let by = length(to - up * max(dot(to, up), 0.0)) / wide;
    let ragged = 0.5 * (noise(q.xz * 5.0 / wide) - 0.5) + 0.35 * (noise(q.xz * 14.0 / wide) - 0.5);
    lit = min(lit, smoothstep(0.8, 1.0 + 2.0 * fp / wide, by + ragged));
    open *= 1.0 - 0.6 * smoothstep(1.5, 0.2, length(off) / wide);
  }
  return vec2f(1.0 - lit, 1.0 - open);
}

// The mean colour of the bushes, for the ground too far off to show them apart.
fn bush_colour(kind: i32, chance: f32) -> vec3f {
  if (kind == BANK_WILLOW) {
    // Two in three are willows, the rest tamarisks, duller, and rusty in autumn.
    let tamarisk = step(0.66, fract(chance * 7.0));
    let leaf = mix(mix(vec3f(0.19, 0.245, 0.1), vec3f(0.3, 0.345, 0.15), chance), vec3f(0.27, 0.29, 0.17), tamarisk);
    let turned = mix(vec3f(0.62, 0.5, 0.13), vec3f(0.6, 0.35, 0.12), tamarisk);
    return mix(mix(mix(leaf, vec3f(0.4, 0.47, 0.17), 0.6 * spring()), turned, 0.85 * autumn()), vec3f(0.42, 0.29, 0.2), 0.9 * winter());
  }
  if (kind == BUNCHGRASS) {
    let dry = mix(vec3f(0.78, 0.62, 0.36), vec3f(0.62, 0.52, 0.28), chance);
    return mix(dry, vec3f(0.36, 0.39, 0.19), 0.7 * spring());
  }
  if (kind == RABBITBRUSH) {
    return mix(mix(vec3f(0.5, 0.46, 0.23), vec3f(0.62, 0.55, 0.29), chance), vec3f(0.5, 0.4, 0.26), 0.9 * winter());
  }
  return mix(mix(vec3f(0.56, 0.51, 0.385), vec3f(0.72, 0.655, 0.52), chance), vec3f(0.4, 0.33, 0.21), 0.45 * step(fract(chance * 9.0), 0.25)); // (one in four is blackbrush)
}

fn plant_colour(h: Plant, at: vec3f, d: vec3f, fp: f32) -> vec3f {
  var c: vec3f;
  let wood = h.bark > 0.5;
  let bushy = h.kind >= TREE_SHRUBS;
  if (bushy) {
    c = bush_colour(h.kind, h.chance) * (0.72 + 0.56 * h.tint);
    if (h.kind == RABBITBRUSH) {
      // Yellow all over with flowers in autumn.
      c = mix(c, vec3f(0.68, 0.52, 0.09), 0.75 * autumn() * smoothstep(0.55, 0.85, h.up + 0.4 * (h.tint - 0.5)));
    } else if (h.kind == SAGE) {
      c = mix(c, vec3f(0.5, 0.43, 0.27), 0.4 * smoothstep(0.8, 1.0, h.up) * step(0.4, h.chance));
    }
    // (Bare, a willow is all twigs: they keep its colour, or it turns dark where the pictures take over from the cushions.)
    c = select(c, mix(vec3f(0.25, 0.2, 0.165), c * 1.15, select(0.0, 0.9 * winter(), h.kind == BANK_WILLOW)), wood);
  } else if (h.kind == COTTONWOOD || h.kind == BOX_ELDER) {
    c = mix(mix(vec3f(0.3, 0.325, 0.155), vec3f(0.4, 0.41, 0.2), h.chance), vec3f(0.4, 0.45, 0.19), 0.6 * spring());
    c = mix(c, mix(vec3f(0.74, 0.53, 0.1), vec3f(0.66, 0.41, 0.09), h.chance), 0.92 * autumn());
    c = mix(c * (0.75 + 0.5 * h.tint), vec3f(0.4, 0.35, 0.3), winter());
    c = select(c, vec3f(0.42, 0.37, 0.31), wood);
  } else {
    c = mix(vec3f(0.3, 0.305, 0.165), vec3f(0.42, 0.405, 0.225), h.chance) * (0.7 + 0.6 * h.tint);
    c = select(c, select(vec3f(0.31, 0.25, 0.2), vec3f(0.5, 0.46, 0.41), h.kind == OLD_JUNIPER), wood);
  }
  if (!bushy && !wood) {
    // Sprays of leaves, lighter and darker, down to as fine as a pixel shows.
    let p = at * CANYON_METRES;
    let m = fp * CANYON_METRES;
    let spray = 0.5 * fine(noise(vec2f(p.x - 0.8 * p.z, p.y + 0.4 * p.z) * 2.3), 0.45, m) + 0.5 * fine(noise(vec2f(p.x + 0.7 * p.z, p.y - 0.5 * p.x) * 7.0), 0.14, m);
    c *= 0.62 + 0.76 * spray;
  }
  let caught = 0.5 * winter() * smoothstep(0.35, 0.85, h.n.y) * select(1.0, 0.5, wood || h.kind == COTTONWOOD || h.kind == BOX_ELDER || h.kind == BANK_WILLOW);
  c = mix(c, LYING_SNOW, min(caught * (0.5 + laden()), 0.9));
  let day = full_day();
  let sun = look.sun.xyz;
  let sun_here = sun_through(at.xz, fp);
  var open = 1.0;
  if (sun.y > -0.02 && canyon_ray(at + sun * 0.015 + vec3f(0.0, 0.004, 0.0), normalize(vec3f(sun.x, max(sun.y, 0.01), sun.z)), 0.01, 22.0, 26, 0.006, false) > 0.0) {
    open = 0.0;
  }
  let toward = max(dot(d, sun), 0.0);
  let slant = max(dot(h.n, sun), 0.0) + 0.4 * max(sun.y, 0.0) + select(0.3 * toward * toward, 0.0, wood);
  let ao = mix(h.sky, 1.0, 0.3);
  let lit = land_light(day) * slant * (0.4 + 0.6 * h.sky) * open * sun_here
    + (ground_ambient() * (0.6 + 0.4 * h.n.y) * sky_side(h.n, day) + bounced(h.n, day, open * sun_here)) * ao
    + snow_light(h.n, day, sun_here) * 0.4 * ao;
  let all = c * lit;
  return mix(all, as_filmed(all, day), 0.6 * land_shows(day));
}

// The light the red ground and the walls throw back.
fn bounced(n: vec3f, day: f32, sun_here: f32) -> vec3f {
  return land_light(day) * max(look.sun.y + 0.08, 0.0) * vec3f(0.27, 0.15, 0.085) * (0.75 - 0.4 * n.y) * (0.55 + 0.45 * sun_here);
}

// The rock's own relief close up, in metres, `ways` along a face that looks along z (x, which counts for `w`)
// and one that looks along x (y, for the rest): thin sheets broken off with curved edges, upright cracks, fine
// slanting layers of the old dunes, and pits. x, how far it stands out; y, how deep in a crack; z, the layers' tone.
fn rock_relief(y: f32, ways: vec2f, w: f32, bedded: f32, fp: f32) -> vec3f {
  var out = vec3f(0.0);
  for (var side = 0; side < 2; side++) {
    let share = select(1.0 - w, w, side == 0);
    if (share < 0.02) {
      continue;
    }
    let s = select(vec2f(ways.y + 57.0, y), vec2f(ways.x, y), side == 0);
    let p = s + 0.35 * vec2f(noise(s * 0.6 + 11.0) - 0.5, noise(s * 0.55 + 31.0) - 0.5);
    let big = noise(p * vec2f(0.33, 0.21));
    let mid = noise(p * vec2f(0.95, 0.6) + 5.0);
    let craggy = 0.3 + 1.2 * smoothstep(0.3, 0.7, 0.6 * noise(s * vec2f(0.07, 0.045) + 90.0) + 0.4 * noise(s * 0.21 + 13.0));
    var r = craggy * (0.4 * (fine(big, 3.0, fp) - 0.5) + 0.2 * (fine(mid, 1.2, fp) - 0.5) + 0.09 * (fine(noise(p * vec2f(2.7, 2.0) + 9.0), 0.4, fp) - 0.5)
      + 0.035 * (fine(noise(p * vec2f(7.3, 6.1)), 0.15, fp) - 0.5) + 0.014 * (fine(noise(p * 19.0), 0.053, fp) - 0.5) + 0.007 * (fine(noise(p * 47.0), 0.021, fp) - 0.5));
    // Sheets: an edge where a noise passes its middle, one side standing out.
    let sheet = noise(p * vec2f(0.23, 0.16) + 40.0);
    let lap = 0.02 + 0.12 * fp;
    r += 0.17 * smoothstep(0.5 - lap, 0.5 + lap, sheet) + 0.08 * smoothstep(0.55 - 2.0 * lap, 0.55 + 2.0 * lap, mid);
    // Chips and flakes: small steps with sharp edges, in places many and in places none.
    let chipped = smoothstep(0.38, 0.62, noise(s * vec2f(0.31, 0.24) + 25.0));
    let chip = noise(p * vec2f(1.9, 1.3) + 66.0) + 0.22 * (noise(p * 7.0 + 8.0) - 0.5);
    let flake = noise(p * vec2f(5.2, 3.1) + 86.0) + 0.2 * (noise(p * 17.0 + 8.0) - 0.5);
    r += chipped * (0.075 * smoothstep(0.5 - 1.5 * lap, 0.5 + 1.5 * lap, chip) + 0.04 * smoothstep(0.56 - 3.0 * lap, 0.56 + 3.0 * lap, flake) * (1.0 - smoothstep(0.06, 0.2, fp)));
    // Cracks: upright and nearly straight, all of a width, each ending somewhere; and where it is bedded level ones.
    let some = smoothstep(0.5, 0.66, noise(s * vec2f(0.21, 0.035) + 70.0));
    let nick = 0.05 * (noise(s * 5.3 + 3.0) - 0.5);
    let jog = s.x + 0.8 * noise(vec2f(s.y * 0.23, s.x * 0.07)) + 0.2 * noise(vec2f(s.y * 1.1, 5.5)) + nick;
    let gape = noise(s * vec2f(0.9, 0.16) + 44.0);
    let width = 0.006 + 0.03 * smoothstep(0.2, 0.8, gape) * some + 0.6 * fp;
    let crack = (1.0 - smoothstep(0.5 * width, width, line_off(vec2f(jog * 0.42 + 27.0, s.y * 0.021)) / 0.42)) * some * smoothstep(0.18, 0.4, gape);
    let ledge = s.y + 0.6 * noise(vec2f(s.x * 0.13, 9.5)) + 0.16 * noise(vec2f(s.x * 0.9, 2.5)) + nick;
    let level = (1.0 - smoothstep(0.2 * width, width, line_off(vec2f(s.x * 0.035, ledge * 0.7 + 7.0)) / 0.7)) * mix(0.15 * some, 0.75, bedded) * smoothstep(0.48, 0.66, noise(s * vec2f(0.23, 0.6) + 15.0));
    let cut = max(crack, level) * (1.0 - smoothstep(0.25, 0.8, fp));
    // The slant changes from one set of layers to the next.
    let set_ = floor(y * 0.19 + 0.8 * noise(vec2f(s.x * 0.05, 4.5)));
    let lean = 0.55 * (ihash(vec2f(set_, 3.0), 5u) - 0.4);
    let layers = fine(noise(vec2f((p.y + lean * p.x) * 4.6, set_ * 7.0 + 0.5)), 0.22, fp) * 0.6 + fine(noise(vec2f((p.y + lean * p.x) * 13.0, set_ * 5.0 + 0.5)), 0.08, fp) * 0.4;
    r += 0.03 * (layers - 0.5);
    out += share * vec3f(r - 0.12 * cut, cut, layers);
  }
  return out;
}

// The beds' colours at height `y`: broad ones, and thin ones within them.
fn beds_tone(y: f32, fp: f32) -> vec3f {
  let broad = noise(vec2f(y * 7.0, 8.5));
  let thin = fine(noise(vec2f(y * 31.0, 18.5)), 0.032, fp);
  let least = fine(noise(vec2f(y * 97.0, 28.5)), 0.01, fp);
  return vec3f(broad, thin, least);
}

struct Lay {
  c: vec3f,
  n: vec3f,
  sky: f32, // how much of the sky it sees, beside what the land hides
}

// The rock's detail close up laid on `was`, on a steep face at `q`.
fn rock_near(was: Lay, q: vec3f, bedded: f32, fp: f32) -> Lay {
  var out = was;
  let n = was.n;
  let metres = fp * CANYON_METRES;
  let near = 1.0 - smoothstep(0.6, 1.5, metres);
  if (near > 0.0) {
    let at = q * CANYON_METRES;
    let w = smoothstep(0.4, 0.6, n.z * n.z / max(n.x * n.x + n.z * n.z, 1e-4));
    let ways = at.xz;
    let e_m = max(0.012, metres * 0.8);
    let here = rock_relief(at.y, ways, w, bedded, metres);
    let along = normalize(vec3f(-n.z, 0.0, n.x) + vec3f(1e-5, 0.0, 0.0));
    let rise = (along * (rock_relief(at.y + along.y * e_m, ways + along.xz * e_m, w, bedded, metres).x - here.x)
      + vec3f(0.0, rock_relief(at.y + e_m, ways, w, bedded, metres).x - here.x, 0.0)) / e_m;
    let across = rise - n * dot(rise, n);
    out.n = normalize(n - near * across * min(1.0, 1.4 / max(length(across), 1e-4)));
    let grain = vec2f(select(ways.y, ways.x, w > 0.5), at.y);
    // (Even in the shade an edge that hangs over is dark beneath, and a ledge is light.)
    var tone = (1.0 - 0.5 * here.y + 0.3 * (here.z - 0.5) + 0.25 * here.x) * clamp(1.0 - 0.3 * rise.y, 0.55, 1.1);
    tone *= 1.0 + 0.2 * (fine(noise(grain * 9.0), 0.11, metres) + fine(noise(grain * 31.0), 0.032, metres) + fine(noise(grain * 90.0), 0.011, metres) - 1.5);
    out.c *= mix(1.0, tone, near);
    out.sky *= 1.0 - 0.4 * near * here.y;
  }
  return out;
}

// The wall at `q`, whose surface faces `n`.
fn wall_look(q: vec3f, n: vec3f, m: vec4f, fp: f32) -> Lay {
  let up = clamp((q.y - m.z) / max(m.y - m.z, 0.05), 0.0, 1.0);
  let y = q.y + 0.03 * (noise(q.xz * 0.9) - 0.5);
  let beds = beds_tone(y, fp);
  let wavy = noise(q.xz * 3.7 + 5.0);
  let cap = smoothstep(0.8, 0.86, up + 0.06 * (wavy - 0.5));
  let low = smoothstep(0.16, 0.06, up + 0.08 * (wavy - 0.5));
  var c = RED_ROCK * (0.9 + 0.2 * beds.x);
  c = mix(c, c * vec3f(1.12, 1.16, 1.18), 0.7 * smoothstep(0.5, 0.75, beds.y) * (0.35 + 0.65 * max(cap, low)));
  c = mix(c, PALE_ROCK * (0.82 + 0.36 * beds.y), 0.75 * cap * smoothstep(0.25, 0.6, beds.x + 0.3 * beds.z));
  c = mix(c, DARK_ROCK * (0.8 + 0.6 * beds.y), 0.6 * low);
  // Fresh scars, brighter and more orange, where a sheet came off; and paler, bleached stretches.
  let scar = noise(q.xz * 3.0 + q.y * 2.7 * vec2f(0.8, -0.63) + 60.0);
  c = mix(c, c * vec3f(1.16, 1.1, 1.0), 0.8 * smoothstep(0.5, 0.42, scar));
  c = mix(c, vec3f(0.63, 0.41, 0.3), 0.35 * smoothstep(0.55, 0.8, noise(q.xz * 1.3 + q.y * 0.9 + 33.0)));
  // Dark varnish, run down from the rim and from the seeps in streaks, each ending where it will.
  let run = q.xz + 0.012 * (noise(vec2f(q.y * 7.0, 1.5)) - 0.5);
  let s1 = noise(run * 7.7 + 3.0);
  let s2 = fine(noise(run * 21.0 + 13.0), 0.048, fp);
  let s3 = fine(noise(run * 63.0 + 23.0), 0.016, fp);
  let ends = 0.15 + 0.85 * noise(run * 12.0 + 51.0);
  let reach = smoothstep(ends - 0.35, ends + 0.25, up + 0.25 * noise(run * 2.1 + 8.0));
  let streak = smoothstep(0.44, 0.7, 0.42 * s1 + 0.34 * s2 + 0.24 * s3 + 0.07);
  c = mix(c, VARNISH * (0.85 + 0.5 * s3), 0.72 * streak * reach * (1.0 - 0.75 * cap));
  c = mix(c, vec3f(0.72, 0.6, 0.5), 0.35 * smoothstep(0.68, 0.8, 0.5 * s2 + 0.5 * s3) * smoothstep(0.55, 0.75, noise(run * 1.9 + 81.0)));
  var out = Lay(c, n, 1.0);
  // Deep in a joint little sky is seen.
  let relief = wall_relief(q, m, 0.0, fp);
  out.sky = clamp(0.95 + 5.0 * relief, 0.5, 1.0);

  return rock_near(out, q, max(cap, low), fp);
}

// The ground: sand, slabs of bare rock, ledges and fallen stones. `on`: how far up the slope, 0 to 1.
fn ground_look(q: vec3f, n: vec3f, m: vec4f, d: vec3f, on: f32, top: bool, fp: f32) -> Lay {
  // (Seen aslant a pixel is longer than wide: halfway between keeps the grain without a flicker.)
  let wide = fp / sqrt(clamp(-dot(d, n), 0.06, 1.0));
  let p = q.xz;
  let fallen = select(rubble(p), 0.25, top);
  let n1 = noise(p * 0.55 + 3.0);
  let n2 = noise(p * 2.2 + 50.0);
  let n3 = fine(noise(p * 8.5 + 6.0), 0.12, wide);
  let n4 = fine(noise(p * 27.0 + 16.0), 0.037, wide);
  let n5 = fine(noise(p * 83.0 + 26.0), 0.012, wide);
  // (Near by the grain and the stones below take over from the finest of these.)
  let off = smoothstep(0.0003, 0.0014, wide);
  let n6 = fine(noise(p * 251.0 + 36.0), 0.004, wide);
  let mottle = 0.3 * (n2 - 0.5) + 0.32 * (n3 - 0.5) + 0.26 * (n4 - 0.5) + mix(0.18, 0.42, off) * (n5 - 0.5) + 0.5 * off * (n6 - 0.5);
  var c = mix(RED_SAND, PALE_SAND, smoothstep(0.3, 0.75, 0.6 * n1 + 0.4 * n2 + 0.3 * (n3 - 0.5))) * (1.0 + 0.6 * mottle);
  // Washes: strings of paler, bare sand.
  let wash = 1.0 - smoothstep(0.03, 0.12, off_line(0.75 * noise(p * 0.62 + 24.0) + 0.25 * n2));
  c = mix(c, PALE_SAND * (1.03 + 0.4 * mottle), 0.6 * wash * (1.0 - smoothstep(0.0, 0.2, on)));
  // The slope's beds, red-brown and dark in turn, where nothing has fallen over them; steep steps are bare rock.
  let bare = smoothstep(0.88, 0.62, n.y);
  let beds = beds_tone(q.y + 0.02 * (n2 - 0.5), wide);
  let rock = mix(mix(DARK_ROCK, RED_ROCK, smoothstep(0.25, 0.75, beds.x)) * (0.8 + 0.5 * beds.y), PALE_ROCK, 0.45 * smoothstep(0.62, 0.8, beds.y)) * (0.9 + 0.2 * beds.z + 0.5 * mottle);
  let sloped = smoothstep(0.02, 0.3, on);
  c = mix(c, rock, max(bare, 0.5 * sloped * (1.0 - 0.6 * fallen)));
  c = mix(c, RED_ROCK * (0.92 + 0.8 * mottle), 0.45 * sloped * fallen * (1.0 - bare));
  if (top) {
    // Bare slickrock, pale, with sand gathered in its hollows.
    let slick = mix(PALE_ROCK, RED_ROCK, 0.35 + 0.4 * n1) * (0.94 + 0.7 * mottle);
    c = mix(slick, c, 0.75 * smoothstep(0.42, 0.62, 0.6 * n2 + 0.4 * n3) * smoothstep(0.7, 0.9, n.y));
  } else {
    // Slabs of it show through on the plain.
    let slab = smoothstep(0.6, 0.68, noise(p * 1.9 + 130.0) + 0.16 * (n3 - 0.5) + 0.1 * (n4 - 0.5)) * (1.0 - sloped);
    c = mix(c, mix(PALE_ROCK, RED_ROCK, 0.4) * (0.98 + 0.9 * mottle), 0.7 * slab);
  }
  // Dark living crust on old sand, in knobbly patches.
  let crust = smoothstep(0.57, 0.65, 0.34 * noise(p * 3.1 + 140.0) + 0.2 * n3 + 0.26 * n4 + 0.26 * n5) * (1.0 - wash) * (1.0 - sloped) * (1.0 - bare);
  c = mix(c, vec3f(0.3, 0.19, 0.145) * (0.8 + 1.1 * mottle + 0.25 * n5), 0.5 * crust);

  // Dry grass, small stones and their shadows, from where they no longer show one by one.
  let specks = off * (1.0 - smoothstep(0.006, 0.012, wide));
  if (specks > 0.0) {
    let strewn = 0.5 * noise(p * 190.0 + 8.0) + 0.3 * n5 + 0.2 * n4;
    c *= 1.0 - 0.38 * specks * smoothstep(0.56, 0.68, strewn);
    c = mix(c, vec3f(0.62, 0.5, 0.33), 0.5 * specks * smoothstep(0.42, 0.3, strewn) * smoothstep(0.35, 0.6, noise(p * 1.3 + 160.0)));
  }

  var out = Lay(c, n, 1.0);
  let metres = wide * CANYON_METRES;
  // (The sand ends against it unevenly.)
  let step_face = smoothstep(0.8, 0.7, n.y + 0.22 * (n4 - 0.5) + 0.16 * (n5 - 0.5) + 0.12 * (n3 - 0.5));
  var face = out;
  if (step_face > 0.0) {
    // A step's face is rock like the wall's.
    let grime = noise(p * 19.0 + 3.0) * 0.6 + 0.4 * fine(noise(p * 61.0), 0.016, fp);
    face.c = mix(select(rock, mix(rock, c, 0.5), top), VARNISH * 1.3, 0.5 * smoothstep(0.5, 0.75, grime)) * (0.9 + 0.35 * fine(noise(vec2f(q.y * 160.0, 2.0 * (p.x + p.y))), 0.006, fp));
    face = rock_near(face, q, 1.0, fp);
    if (step_face >= 1.0) {
      return face;
    }
  }
  if (metres < 2.2) {
    let at = p * CANYON_METRES;
    var lean = vec2f(0.0);
    let sun = look.sun.xyz;
    let from_sun = sun.xz / max(sun.y, 0.25);
    // Wind ripples in the loose sand, and its grain.
    let bent = at + 0.8 * vec2f(noise(at * 0.35), noise(at * 0.35 + 9.0));
    let ripple = noise_slope(vec2f(bent.x * 0.9 + bent.y * 0.35, bent.y * 7.0 - bent.x * 2.7));
    let sandy = (1.0 - bare) * (1.0 - 0.8 * sloped) * (1.0 - crust) * smoothstep(0.35, 0.6, noise(at * 0.06 + 4.0));
    lean += 0.1 * sandy * ripple.yz * (1.0 - smoothstep(0.03, 0.09, metres));
    out.c *= 1.0 + 0.1 * (fine(noise(at * 3.3), 0.3, metres) - 0.5) + 0.2 * (fine(noise(at * 11.0 + 5.0), 0.09, metres) - 0.5)
      + 0.3 * (fine(noise(at * 41.0), 0.024, metres) - 0.5) + 0.36 * (fine(noise(at * 97.0 + 7.0), 0.0103, metres) - 0.5) + 0.36 * (fine(noise(at * 211.0 + 17.0), 0.0047, metres) - 0.5);
    // Trodden and rained on: it is nowhere quite even.
    lean += 0.13 * noise_slope(at * 1.7 + 30.0).yz * (1.0 - smoothstep(0.12, 0.4, metres)) + 0.12 * noise_slope(at * 6.1 + 20.0).yz * (1.0 - smoothstep(0.03, 0.11, metres))
      + 0.12 * noise_slope(at * 23.0 + 40.0).yz * (1.0 - smoothstep(0.008, 0.03, metres));
    let knob = noise_slope(at * 5.3 + 70.0);
    lean += 0.4 * crust * knob.yz * (1.0 - smoothstep(0.05, 0.16, metres));
    // Stones of every size, each with its own shadow.
    let sizes = array<f32, 5>(0.055, 0.16, 0.42, 1.1, 2.7);
    let much = max(sloped, 0.4 * bare);
    for (var k = 0; k < 5; k++) {
      let size = sizes[k];
      let seen = 1.0 - smoothstep(0.22, 0.6, metres / size);
      if (seen <= 0.0) {
        continue;
      }
      let gathers = smoothstep(0.35, 0.7, noise(at * 0.11 + f32(k) * 13.0));
      let share = mix(array<f32, 5>(0.5, 0.34, 0.2, 0.06, 0.012)[k] * (0.08 + 1.7 * gathers * gathers), array<f32, 5>(0.9, 0.9, 0.75, 0.5, 0.32)[k] * (0.35 + 0.65 * fallen), much) * (1.0 - 0.8 * bare);
      let b = blocks_at(at, size, share, 531u + 10u * u32(k));
      let thrown = blocks_at(at + from_sun * size * 0.16, size, share, 531u + 10u * u32(k));
      let under = smoothstep(0.1, 0.2, thrown.x - b.x) * (1.0 - 0.6 * smoothstep(0.1, 0.3, b.x));
      out.c *= 1.0 - 0.5 * under * seen * smoothstep(0.0, 0.1, sun.y) * look.light.w;
      let on_it = smoothstep(0.0, 0.06, b.x) * seen;
      let tone = mix(mix(DARK_ROCK, RED_ROCK, fract(b.w * 57.0)), PALE_ROCK, 0.7 * step(0.72, fract(b.w * 23.0))) * (0.85 + 0.35 * fract(b.w * 191.0));
      out.c = mix(out.c, tone * (0.62 + 0.36 * fine(noise(at * 5.0 / size), 0.2 * size, metres) + 0.4 * fine(noise(at * 37.0 + 3.0), 0.027, metres) + 0.26 * fine(noise(at * 113.0), 0.009, metres) - 0.12 * fine(smoothstep(0.55, 0.7, noise(at * 13.0 + 80.0)), 0.08, metres)), on_it);
      lean = mix(lean, b.yz, on_it);
      out.sky *= 1.0 - 0.3 * seen * smoothstep(0.08, 0.0, b.x) * smoothstep(0.02, 0.2, thrown.x);
    }
    out.n = normalize(n + 0.8 * vec3f(lean.x, 0.0, lean.y));
  }
  if (step_face > 0.0) {
    return Lay(mix(out.c, face.c, step_face), normalize(mix(out.n, face.n, step_face)), mix(out.sky, face.sky, step_face));
  }
  return out;
}

// The river: shallow, brown with silt, its bars showing through; it mirrors the walls' light and the sky.
fn river_colour(q: vec3f, d: vec3f, deep: f32, fp: f32, sun_open: f32) -> vec3f {
  let day = full_day();
  let at = q.xz * CANYON_METRES;
  let far = smoothstep(0.02, 0.4, fp * CANYON_METRES);
  let ripple = noise_slope(at * vec2f(0.9, 1.3) + vec2f(look.ray_y.w * 0.5, 0.0)).yz * 0.05 + noise_slope(at * 3.7 + vec2f(0.0, look.ray_y.w * 0.9)).yz * 0.035 + noise_slope(at * vec2f(11.0, 9.0) - vec2f(look.ray_y.w * 1.3, 0.0)).yz * 0.022;
  let n = normalize(vec3f(ripple.x * (1.0 - far), 1.0, ripple.y * (1.0 - far)));
  let r = reflect(d, n);
  let back = normalize(vec3f(r.x, max(r.y, 0.015), r.z));
  var mirrored = eased(open_sky(back, false));
  // (Ripples too fine to be seen smear what is mirrored up and down: the walls fade into the sky.)
  let smear = mix(0.02, 0.09, far);
  let lower = normalize(vec3f(back.x, max(back.y - smear, 0.012), back.z));
  let wall = canyon_ray(q + vec3f(0.0, 0.004, 0.0), lower, 0.02, 14.0, 60, 0.012, true);
  if (wall > 0.0) {
    let h = q + lower * wall;
    let m = canyon_at(h.xz + normalize(lower.xz) * 0.05);
    let rise = (select(h.y, m.y, m.x > -LEAN) - q.y) / max(wall, 0.05);
    let rock = RED_ROCK * 0.8 * (land_light(day) * 0.4 * sun_open + ground_ambient()) * (0.75 + 0.5 * noise(vec2f(h.y * 9.0, h.x * 3.0 + h.z * 3.0)));
    mirrored = mix(mirrored, rock, smoothstep(-smear, smear, rise - back.y));
  }
  // The thickets on the bank stand before all that.
  for (var k = 1; k <= 5; k++) {
    let on = 0.07 * f32(k) * f32(k + 1) * 0.5;
    let p = q.xz + lower.xz * on;
    let grows = bank_grows(p, canyon_at(p));
    if (grows > 0.3) {
      let tops = 0.03 + 0.03 * noise(p * 24.0);
      let leaves = bush_colour(BANK_WILLOW, 0.4) * 0.6 * (land_light(day) * 0.4 * sun_open + ground_ambient());
      mirrored = mix(mirrored, leaves, 0.9 * smoothstep(-smear, smear, tops / on - back.y));
      break;
    }
  }
  let silt = mix(vec3f(0.47, 0.33, 0.215), vec3f(0.33, 0.235, 0.15), smoothstep(0.0, 0.028, deep)) * (0.85 + 0.16 * noise(at * vec2f(0.12, 0.09)) + 0.16 * fine(noise(at * 0.7 + 3.0 * noise(at * 0.23)), 1.4, fp * CANYON_METRES));
  // (The silt boils up in slow whorls, and each ripple's sunny side is lighter.)
  let whorl = noise(at * 0.35 + 2.2 * vec2f(noise(at * 0.5 + look.ray_y.w * 0.06), noise(at.yx * 0.5 - look.ray_y.w * 0.05)));
  let side = clamp(1.0 + 5.0 * dot(n.xz, look.sun.xz), 0.6, 1.5);
  let body = silt * (0.86 + 0.28 * fine(whorl, 2.5, fp * CANYON_METRES)) * (land_light(day) * sun_open * max(look.sun.y, 0.0) * 0.95 * side + ground_ambient());
  let shows = 0.03 + 0.97 * pow(1.0 - clamp(-dot(n, d), 0.0, 1.0), 5.0);
  let glint = pow(max(dot(n, normalize(look.sun.xyz - d)), 0.0), 300.0) * sun_open;
  return mix(body, mirrored, shows) + land_light(day) * 0.5 * glint;
}

fn canyon_colour(q: vec3f, d: vec3f, t: f32) -> vec3f {
  let fp = t * PIXEL_ANGLE;
  let day = full_day();
  let sun = look.sun.xyz;
  let sun_here = sun_through(q.xz, fp);
  let m = canyon_fit(q.xz, fp);
  let to_sun = normalize(vec3f(sun.x, max(sun.y, 0.01), sun.z));
  if (q.y < 0.0012 + 0.2 * fp && m.w < 0.004 && m.x < -0.2) {
    let open = select(1.0, 0.0, sun.y < -0.02 || canyon_ray(q + vec3f(0.0, 0.004, 0.0), to_sun, 0.01, 22.0, 30, 0.004, false) > 0.0);
    return river_colour(q, d, -m.w, fp, open * sun_here);
  }
  let e = max(0.0022, fp * 0.8);
  let k = vec2f(1.0, -1.0);
  let plain = normalize(k.xyy * canyon_gap(q + k.xyy * e, fp) + k.yyx * canyon_gap(q + k.yyx * e, fp)
    + k.yxy * canyon_gap(q + k.yxy * e, fp) + k.xxx * canyon_gap(q + k.xxx * e, fp) + vec3f(0.0, 1e-7, 0.0));
  let g = canyon_gaps(q, m, fp);
  let rocky = max(g.x, g.y) < g.z;
  let top = rocky && g.y > g.x;
  let on = select(1.0 - clamp(max(-m.x - LEAN, 0.0) / ((m.z - m.w) * SLOPE_LONG), 0.0, 1.0), 0.0, top);
  var look_: Lay;
  if (rocky && !top) {
    look_ = wall_look(q, plain, m, fp);
  } else {
    look_ = ground_look(q, plain, m, d, on, top, fp);
  }
  var c = look_.c;
  let n = look_.n;
  let w = wide_at(q.xz);
  var sky_seen = look_.sky * mix(0.45 + 0.55 * w.y, 1.0, select(0.0, 0.5 * smoothstep(m.z, m.y, q.y), rocky));
  var shaded = 0.0;
  if (!rocky || top) {
    // The river's banks: damp, dark sand, and green.
    let bank = w.x + 0.05 * (noise(q.xz * 9.0) - 0.5);
    let thicket = bank_grows(q.xz, m);
    let green = max(thicket, smoothstep(0.42, 0.1, bank) * smoothstep(0.03, 0.055, m.w) * smoothstep(0.3, 0.6, 0.6 * noise(q.xz * 5.0 + 9.0) + 0.4 * fine(noise(q.xz * 41.0), 0.024, fp)));
    let blades = 0.5 * fine(noise(q.xz * 1700.0 + 7.0), 0.0006, fp) + 0.5 * fine(noise(q.xz * 5600.0 + 7.0), 0.00018, fp);
    let tufts = 0.35 * fine(noise(q.xz * 130.0 + 5.0), 0.0077, fp) + 0.35 * fine(noise(q.xz * 430.0), 0.0023, fp) + 0.3 * blades;
    let grown = smoothstep(0.5, 0.62, tufts + 0.32 * (green - 0.45)) * smoothstep(0.02, 0.2, green);
    // (Among the thickets the grass is green, so that the strip is one though the bushes stand apart.)
    let grass = mix(vec3f(0.4, 0.34, 0.19), vec3f(0.27, 0.31, 0.125), 0.85 * smoothstep(0.0, 0.5, thicket));
    let reeds = mix(mix(vec3f(0.2, 0.2, 0.1), grass, fine(noise(q.xz * 110.0), 0.009, fp)), vec3f(0.47, 0.37, 0.2), max(0.8 * winter(), 0.6 * autumn()));
    c = mix(c, reeds * (0.3 + 0.7 * fine(noise(q.xz * 230.0), 0.0043, fp) + 0.7 * blades), 0.8 * grown);
    // Below the last flood's reach mud, laid in thin levels.
    let muddy = smoothstep(0.045, 0.02, q.y + 0.012 * (noise(q.xz * 13.0) - 0.5)) * step(w.x, 0.4);
    if (muddy > 0.0) {
      let level = noise(vec2f(q.y * 420.0 + 2.5 * noise(q.xz * 21.0), 6.5));
      let damp = smoothstep(0.012, 0.004, q.y);
      let grit = 0.45 * fine(noise(q.xz * 330.0), 0.003, fp) + 0.35 * fine(noise(q.xz * 1500.0 + 4.0), 0.0007, fp) + 0.2 * fine(noise(q.xz * 5200.0), 0.0002, fp);
      let pebble = fine(smoothstep(0.66, 0.74, noise(q.xz * 1100.0 + 50.0)), 0.0009, fp) - 0.5;
      let silt = mix(vec3f(0.56, 0.39, 0.265), vec3f(0.41, 0.265, 0.175), fine(level, 0.0024, fp)) * (0.35 + 1.0 * grit + 0.3 * noise(q.xz * 31.0)) * (1.0 + 0.4 * max(pebble, 0.0));
      c = mix(c, silt, 0.6 * muddy * (1.0 - 0.7 * grown));
      c *= 1.0 - 0.42 * damp * muddy;
    }
    if (!top || m.x > 0.05) {
      // Too far off to stand apart, the bushes give the ground their tone: the more the more aslant it is seen.
      let grows = bushes_grow(q.xz, m);
      let far = smoothstep(0.7 * BUSH_LAST, BUSH_LAST, fp);
      if (far > 0.0 && grows > 0.0) {
        let slant = clamp(-dot(d, plain), 0.03, 1.0);
        let cover = 1.0 - exp(-grows * (0.13 + 0.09 * sqrt(1.0 / (slant * slant) - 1.0)));
        let grain = fine(noise(q.xz * 63.0 + 13.0), 0.016, fp) * 0.4 + fine(noise(q.xz * 21.0 + 3.0), 0.048, fp) * 0.35 + fine(noise(q.xz * 7.0 + 73.0), 0.14, fp) * 0.25;
        c = mix(c, vec3f(0.3, 0.285, 0.19), min(0.75 * cover * (0.25 + 1.5 * smoothstep(0.38, 0.62, grain)), 0.8) * far);
      }
      if (far > 0.0 && thicket > 0.0) {
        // (And the river's thickets a belt of crowns, with the grass between them.)
        let crowns = 0.6 * fine(noise(q.xz * 47.0 + 13.0), 0.021, fp) + 0.4 * fine(noise(q.xz * 15.0 + 3.0), 0.066, fp);
        c = mix(c, bush_colour(BANK_WILLOW, 0.4) * (0.35 + 0.75 * crowns), 0.92 * far * smoothstep(0.0, 0.62, thicket_stands(q.xz, thicket)));
      }
      if (far < 1.0) {
        let s = bushes_shade(q, sun, fp) * smoothstep(0.5, 0.8, plain.y);
        shaded = s.x;
        sky_seen *= 1.0 - s.y;
        c = mix(c, c * vec3f(0.75, 0.74, 0.74), 0.6 * s.y); // (litter)
      }
    }
    if (fp < 0.03) {
      let s = trees_shade(q, sun, fp);
      shaded = max(shaded, s.x);
      sky_seen *= (1.0 - s.y) * (1.0 - 0.25 * s.x);
      c = mix(c, c * vec3f(0.7, 0.68, 0.68), 0.6 * s.y);
    }
  }
  if (winter() > 0.0) {
    // A thin snow, on what is level, soon gone from the sun's side.
    let lies = smoothstep(0.72, 0.95, n.y) * (0.42 + 0.35 * smoothstep(0.1, -0.35, dot(plain.xz, sun.xz)));
    c = lay_snow(c, q.xz, fp, lies);
  }

  var open = smoothstep(-0.02, 0.08, dot(plain, sun));
  if (open > 0.0 && sun.y > -0.02) {
    let from_q = q + plain * (0.006 + fp);
    if (canyon_ray(from_q, to_sun, 0.008, 24.0, 40, 0.003, false) > 0.0) {
      open = 0.0;
    } else {
      open *= 1.0 - 0.85 * shaded;
      if (fp < 0.03) {
        // (From a little before the ground: the leaves nearest a ray's start give way, see take_tree.)
        let up_there = normalize(vec3f(sun.x, max(sun.y, 0.06), sun.z));
        let crown = trees_ray(from_q - up_there * 0.13, up_there, 1.7, 12);
        if (crown.found && crown.t > 0.125) {
          open = min(open, 0.15);
        }
      }
    }
  }
  var direct = max(dot(n, sun), 0.0);
  direct = mix(direct * 0.75 + 0.25 * ground_facing(n), 1.1 * ground_facing(n), 0.6 * winter() * step(0.7, n.y));
  let light = land_light(day) * direct * open * sun_here
    + (ground_ambient() * sky_side(n, day) * (0.72 + 0.28 * n.y) + bounced(n, day, max(open, 0.5) * sun_here)) * sky_seen;
  var lit = c * light * 1.12;
  if (winter() > 0.0) {
    lit += snow_glare(c, n, d, q.xz, fp, open, sun_here);
  }
  return mix(lit, as_filmed(lit, day), land_shows(day));
}

struct CanyonOut {
  @location(0) colour: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment
fn fs_canyon(in: SkyOut) -> CanyonOut {
  let ndc = in.ndc + look.aside.xy; // (each frame a little to one side, see steady.wgsl)
  let d = normalize(look.ray_x.xyz * ndc.x + look.ray_y.xyz * ndc.y + look.ahead.xyz);
  let eye = vec3f(look.eye_sea.x, look.eye_sea.z, look.eye_sea.y);
  var out: CanyonOut;
  out.depth = 1.0;
  var t = canyon_ray(eye, d, 0.002, 75.0, i32(canyon.steps), PIXEL_ANGLE, true);
  let among = low_from;
  let first = low_first;
  desert = true;
  var plant = trees_ray(eye, d, select(PLANTS_FAR, t, t > 0.0), 90);
  var past = false;
  if (first.y > 0.0 && first.x * PIXEL_ANGLE < BUSH_LAST) {
    let bush = bushes_ray(eye, d, first.x, min(plant.t, first.y), 26, PIXEL_ANGLE);
    if (bush.found) {
      plant = bush;
      past = true;
    }
  }
  if (!past && t > 0.0 && among * PIXEL_ANGLE < BUSH_LAST) {
    let bush = bushes_ray(eye, d, among, plant.t, 26, PIXEL_ANGLE);
    if (bush.found) {
      plant = bush;
    }
  }
  if (plant.found) {
    t = plant.t;
  }
  let low = normalize(vec3f(d.x, 0.003, d.z));
  var c: vec3f;
  if (t > 0.0) {
    if (plant.found) {
      c = plant_colour(plant, eye + d * t, d, t * PIXEL_ANGLE);
    } else {
      c = canyon_colour(eye + d * t, d, t);
    }
    let deep = dot(d, look.ahead.xyz) * t * CANYON_METRES;
    out.depth = clamp((deep * 1.000004 - canyon.near) / max(deep, 1e-3), 0.0, 0.9999999);
    c = mix(c, eased(open_sky(low, false)), 1.0 - exp(-t * CANYON_METRES / canyon.haze));
  } else {
    c = eased(with_cumuli(clouds_over(open_sky(d, true), d), d));
  }
  let rain = sky_rain();
  if (rain > 0.0) {
    c = in_rain(c, d, rain);
  }
  var code = 1.0;
  if (look.aside.z > 0.5) {
    code = far_code(select(-1.0, t, t > 0.0), in.pos.xy + look.aside.xy * 9000.0);
  }
  out.colour = vec4f(c + dither(in.pos.xy), code);
  return out;
}
