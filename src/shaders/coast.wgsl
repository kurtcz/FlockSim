// The chalk coast (see coast.ts): cliffs, the downs on top of them and the pebble
// beaches at their foot, met by a ray for each pixel and drawn with the sky as one
// full-screen triangle, before the sea's mesh comes over it. It writes how far off the land
// is, by the mesh's own measure, so that the waves stand before it and behind it as they should.
// It comes after birds.wgsl, whose sky, noise and light it uses. Lengths are in eye heights.

@group(0) @binding(56) var coast_map: texture_2d<f32>; // x: how far inland; y: the downs' height; z: how far out the shingle comes; w: how far off a hedge or gorse may be (see coast-map.ts)
@group(0) @binding(57) var<uniform> coast: Coast;
@group(0) @binding(58) var coast_sampler: sampler;
@group(0) @binding(59) var coast_plants: texture_2d<f32>; // the trees and the clumps of gorse (see coastPlants in coast-map.ts)
@group(0) @binding(60) var coast_shrubs: texture_2d<u32>; // the hedges' shrubs and the gorse (see coastShrubs)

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
const CHALK = vec3f(0.735, 0.71, 0.665); // weathered: well short of snow, which throws back most of the light
const TURF = vec3f(0.19, 0.25, 0.085);
const TURF_DRY = vec3f(0.27, 0.28, 0.125);
const SOIL = vec3f(0.27, 0.19, 0.11);
const SHINGLE = vec3f(0.42, 0.395, 0.355); // the mean of its stones (see pebble_colour)

fn coast_at(p: vec2f) -> vec4f {
  // (Past the map the coast runs straight on, the way it is laid out: the slant is the tangent of YAW in coast-map.ts.)
  let past = p.y - clamp(p.y, -COAST_REACH, COAST_REACH);
  return textureSampleLevel(coast_map, coast_sampler, (p - vec2f(0.6841, 1.0) * past) / COAST_REACH * 0.5 + 0.5, 0.0);
}

// The fields on the downs, behind a strip of short turf along the cliffs: large and mostly
// green, with thick hedges round most of them. As the hills' (see field_among), but
// straight-edged and with no roads; the map tells how far off their hedges are, as hedgeOff()
// in coast-map.ts lays them out just the same.
const DOWNS_WIDE = 2.9; // about how far across one is
const HEDGED = 0.8; // of their borders
const HEDGE_TOP = 0.088; // no hedge is higher
const HEDGE_REACH = 0.15; // nor reaches further from its middle
const HEDGE_OFF = 0.24; // and the map tells of one from so near, at least
const HEDGE_FINE = 0.018; // a pixel's width there, up to which their shrubs stand
const HEDGE_PAINTED = 0.028; // and from which they are only painted

fn turf_strip(p: vec2f) -> f32 {
  return 0.75 + 0.18 * sin(p.x * 1.1 + 0.4) + 0.12 * sin(p.y * 1.7);
}

fn downs_field(p: vec2f, inland: f32) -> Field {
  let q = p / DOWNS_WIDE + vec2f(3.7, 8.1);
  let c0 = floor(q) - 1.0;
  var offs: array<vec2f, 9>;
  var near = 0;
  var least = 1e3;
  for (var k = 0; k < 9; k++) {
    offs[k] = field_middle(c0 + vec2f(f32(k % 3), f32(k / 3))) - q;
    let r = dot(offs[k], offs[k]);
    if (r < least) {
      least = r;
      near = k;
    }
  }
  let mine = c0 + vec2f(f32(near % 3), f32(near / 3));
  var border = 1e3;
  var edge = 1e3;
  var inward = vec2f(1.0, 0.0);
  for (var k = 0; k < 9; k++) {
    if (k == near) {
      continue;
    }
    let apart = offs[k] - offs[near];
    let side = (dot(offs[k], offs[k]) - least) / (2.0 * length(apart)) * DOWNS_WIDE;
    if (side < border) {
      border = side;
      inward = -apart;
    }
    if (side < edge && ihash(mine + c0 + vec2f(f32(k % 3), f32(k / 3)), 23u) < HEDGED) {
      edge = side;
    }
  }
  // Along the strip of turf a hedge in stretches, a fence between them.
  let strip = inland - turf_strip(p);
  if (noise(p * 0.45 + vec2f(5.3, 2.9)) > 0.45) {
    edge = min(edge, abs(strip));
  }
  if (strip < 0.0) {
    edge = -strip;
  }
  return Field(mine, mine, 0.6, edge, min(border, max(strip, 0.0)), inward, Lane(1e3, 0.0, 0.0, 0.0));
}

// How thick a hedge grows at `p`, 0 to 1, whose middle is `edge` away.
fn downs_hedge(p: vec2f, edge: f32) -> f32 {
  let wide = min(1.25 * hedge_wide(p), HEDGE_REACH);
  return sqrt(smoothstep(wide, wide * 0.35, edge)) * hedge_stands(p);
}

// How thick gorse grows at `p`, 0 to 1: in clumps, ragged at their edges, closed in the middle.
const GORSE_GRID = 0.6;
fn gorse_thick(p: vec2f) -> f32 {
  let q = p / GORSE_GRID + 100.0;
  let c0 = vec2i(floor(q - 0.5));
  var thick = 0.0;
  for (var k = 0; k < 4; k++) {
    let c = c0 + vec2i(k & 1, k >> 1);
    if (any(c < vec2i(0)) || any(c >= vec2i(200))) {
      continue;
    }
    let one = textureLoad(coast_plants, c + vec2i(0, PLANTS_SIDE), 0);
    if (one.z > 0.0) {
      let off = length(q - vec2f(c) - one.xy) * GORSE_GRID / one.z;
      thick = max(thick, 1.0 - off);
    }
  }
  if (thick <= 0.0) {
    return 0.0;
  }
  return smoothstep(0.12, 0.4, thick + 0.9 * (noise(p * 9.0) - 0.5) + 0.3 * (noise(p * 31.0) - 0.5));
}

// How far a ledge stands out at height `y`: the rock under it comes out bit by bit and falls back at its top, wide enough
// for a bird to sit on. They wander up and down and run out, and only some are there. (No noise: arithmetic costs next
// to nothing in the rays. As in perches.ts, which sits the birds on them.)
// `rough`, -0.5 to 0.5, is a noise the caller has anyway: by it their lips are chipped and bitten into.
fn shelf(y: f32, along: f32, rough: f32) -> f32 {
  let b = (y + 0.045 * sin(along * 1.9) + 0.02 * sin(along * 5.3 + 1.0) + 0.035 * sin(y * 9.0 + along * 0.6) + 0.05 * rough) / 0.23;
  let n = floor(b);
  let f = b - n;
  let here = smoothstep(0.2, 0.75, sin(along * 2.1 + n * 2.4) + 0.6 * sin(along * 5.7 + n * 4.1) + 0.9 * rough);
  return 0.065 * here * f * f * (1.0 - smoothstep(0.9, 1.0, f));
}

// How far the face stands out (above 0) or is cut back at `p`: buttresses between
// gullies, on them smaller ones, and flutes. They run from top to foot, as rain cuts them,
// but not straight: they wander, and blocks have broken out along the beds and joints.
fn ribs(q: vec3f, fp: f32) -> f32 {
  let p = q.xz + 0.05 * vec2f(noise(vec2f(q.y * 7.0, 0.5 + q.z)) - 0.5, noise(vec2f(q.y * 7.0, 9.5 + q.x)) - 0.5);
  var out = 0.15 * (noise(p * 2.1 + 7.3) - 0.5);
  // The gullies are sharp, the buttresses broad. Each gully has its own depth and reach: some
  // end part of the way up or down, where they narrow and run out. (By how far it is along the coast,
  // which runs by the slant in coast_at: across that, all would open and close at one height.)
  let along = 0.68 * q.x + q.z;
  // (No more noises than these: every step of every ray pays for them.)
  let strong = smoothstep(0.4, 0.75, noise(vec2f(along * 3.1, q.y * 1.2 + 4.0)));
  if (strong > 0.0) {
    let wander = 0.03 * sin(q.y * 2.3 + along * 1.7);
    let cut = 1.0 - smoothstep(0.0, 0.12 + 0.4 * strong, abs(2.0 * noise((p + wander) * 4.3 + 1.9) - 1.0));
    out -= 0.075 * cut * strong;
  }
  var rough = 0.0;
  if (fp < 0.06) {
    rough = noise(p * 16.0) - 0.5;
    out += 0.026 * rough;
    out += 0.025 * (0.5 * (noise(vec2f(q.x * 9.0 + 3.1, q.y * 11.0)) + noise(vec2f(q.z * 9.0, q.y * 11.0 + 5.7))) - 0.5);
  }
  out += shelf(q.y, along, rough);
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
      for (var k = 0; k < 9; k++) { // (fewer leave a comb on rock seen from close by)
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
    let least = max(close, select(0.0, 0.008 * t, g.x < -0.5)); // (a ray that skims the downs would else run out of steps)
    let to_shingle = g.z / (falls + SHELVES * flat_d);
    before = t;
    t += max(min(max(to_face, to_downs), to_shingle), least);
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

// Turf that is grazed short: olive, drier in patches (`dry`, 0 to 1), as the seasons have it.
fn downs_turf(p: vec2f, fp: f32, dry: f32) -> vec3f {
  let patches = 0.6 * fine(noise(p * 1.7), 0.6, fp) + 0.4 * fine(noise(p * 7.0 + 4.0), 0.14, fp);
  var turf = mix(TURF, TURF_DRY, smoothstep(0.35, 0.75, patches + dry));
  turf = mix(turf, turf * vec3f(0.95, 1.22, 0.85), spring());
  turf = mix(turf, turf * vec3f(1.2, 1.0, 1.0), max(autumn(), winter()));
  return turf * (0.85 + 0.3 * fine(noise(p * 60.0), 0.017, fp));
}

// The land on top at `p`, seen along `d` from `t` away, `inland` from the cliffs' edge and `steep`
// (its slope): the strip of turf, then meadows, pastures and fields; on the valleys' steep
// sides rough grass and gorse. Under the hedges, too.
fn downs_colour(p: vec2f, d: vec3f, t: f32, fp: f32, f: Field, inland: f32, steep: f32) -> vec3f {
  let across = PIXEL_ANGLE * t;
  let wild = tufted(smoothstep(0.34, 0.5, steep + 0.12 * (noise(p * 1.9 + 3.3) - 0.5)), p, fp);
  let farmed = tufted(smoothstep(-0.02, 0.03, inland - turf_strip(p)), p, fp) * (1.0 - wild);
  cropped = vec2f(0.0);
  soil = vec3f(0.0);
  stubbly = 0.0;
  growing = vec2f(0.35, 0.5);
  grassy = 1.0;
  var c = downs_turf(p, fp, 0.25 * exp(-max(inland, 0.0) * 5.0));
  if (wild > 0.0) {
    c = mix(c, mix(rough_grass(p, fp, 1.0), c, 0.45), wild);
    // Gorse and thorn, in dark thickets.
    let scrub = tufted(smoothstep(0.5, 0.62, scrub_patches(p)), p, fp) * wild;
    if (scrub > 0.0) {
      let bush = bush_crowns(p, fp);
      var leaves = mix(vec3f(0.13, 0.17, 0.07), vec3f(0.19, 0.22, 0.09), bush.z) * (0.55 + 0.6 * bush.x);
      leaves = mix(leaves, vec3f(0.62, 0.5, 0.05), 0.5 * spring() * step(0.6, bush.z) * blossom_specks(p, fp));
      c = mix(c, mix(leaves, leaves * vec3f(1.25, 0.95, 0.9), autumn()), 0.9 * scrub);
    }
  }
  c = lay_snow(c, p, fp, 0.93);
  if (farmed <= 0.0) {
    return c * close_ground(c, p, d, fp, across);
  }

  // By chance, as in farmland(), but more of it meadow and pasture.
  let pick = ihash(f.cell, 61u);
  let i = select(select(select(select(select(0, 1, pick >= 0.16), 2, pick >= 0.48), 3, pick >= 0.8), 4, pick >= 0.91), 5, pick >= 0.95);
  let cut = smoothstep(0.0, 0.6, max(autumn(), winter()));
  let sprung = SPRING_CROPS[i];
  var crop = mix(mix(CROPS[i], sprung, spring()), AUTUMN_CROPS[i], cut) * (0.85 + 0.3 * hash2(f.cell + 7.0));
  cropped = vec2f(select(0.0, 1.0, i == 4), select(0.0, 1.0 - spring(), i == 3)) * (1.0 - cut);
  let even = 1.0 - 0.65 * max(cropped.x, cropped.y);
  crop *= mix(vec3f(1.0), mix(vec3f(0.84, 0.88, 0.86), vec3f(1.17, 1.12, 1.08), fine(noise(p * 0.7 + vec2f(2.0, 0.0)), 1.4, fp)), even);
  let patches = patchwork(p, fp);
  crop *= mix(vec3f(1.0), select(patches, vec3f(patches.y), i == 5), select(0.5, 1.0, i == 1 || i == 2) * (1.0 - winter()) * even * even);
  crop *= field_work(p, f, i, fp, select(i == 3 && autumn() > 0.5, i == 5, spring() > 0.5));
  growing = select(select(select(vec2f(select(0.6, 0.75, i == 3), 0.0), vec2f(0.95, 0.0), i == 4), vec2f(0.3, 0.2), i == 2), vec2f(0.55, 0.9), i == 1);
  growing = mix(growing, vec2f(0.12, 0.0), select(0.0, cut, i == 2)); // (stubble)
  crop = lay_snow(crop, p, fp, 0.97 - select(0.13, 0.0, i == 1) * smoothstep(0.2, 0.65, noise(p * 0.6 + vec2f(8.3, 1.7))));
  if (i == 1 || i == 2) {
    let kinds = hash2(f.cell + 83.0);
    crop = spring_flowers(crop, p, fp, 0.85 * kinds, 0.35 + 0.65 * fract(kinds * 5.3));
  }
  // Rough grass along the borders, at the hedges' feet and under the trees.
  let under = p + 0.05 * (vec2f(noise(p * 11.0), noise(p * 11.0 + 5.0)) - 0.5);
  let tree = textureLoad(coast_plants, clamp(vec2i(floor((under + COAST_REACH) / PLANT_GRID)), vec2i(0), vec2i(PLANTS_SIDE - 1)), 0);
  let shaded = select(0.0, 1.0, tree.w >= 0.0 && (tree.z < 0.0 || length(fract((under + COAST_REACH) / PLANT_GRID) - tree.xy) * PLANT_GRID < 0.045));
  let foot = smoothstep(0.2, 0.09, f.edge) * smoothstep(0.38, 0.5, scrub_patches(p) + 0.15);
  let verge = tufted(max(max(foot, shaded), smoothstep(0.045, 0.012, f.border)) * smoothstep(0.25, 0.05, fp), p, fp);
  if (verge > 0.0) {
    crop = mix(crop, rough_grass(p, fp, 1.0), 0.85 * verge);
    growing = mix(growing, vec2f(0.95, 0.7), verge);
    cropped *= 1.0 - verge;
    soil.x *= 1.0 - verge;
  }
  crop_side = 1.0;
  c = mix(c, crop, farmed);
  cropped *= farmed;
  soil.x *= farmed;
  grassy = 1.0 - soil.x;
  return c * close_ground(c, p, d, fp, across);
}

// The hedges' leaves at `q`, whose surface faces `n`, `high` up them (0 to 1): hawthorn and
// blackthorn, and lighter, yellower hazel, as M_BUSH in the hills. a: how much sky they see.
fn hedge_leaves(q: vec3f, n: vec3f, high: f32, fp: f32, gorse: f32) -> vec4f {
  let p = q.xz;
  ray_height = -1.0;
  let bush = hedge_bushes(p, fp, true);
  var c = mix(vec3f(0.14, 0.2, 0.08), vec3f(0.26, 0.33, 0.12), bush.z);
  if (spring() > 0.0) {
    c = mix(c, mix(vec3f(0.2, 0.33, 0.09), vec3f(0.33, 0.42, 0.14), bush.z), 0.95 * spring());
    c = mix(c, BLOSSOM, 0.85 * hedge_blossom(p) * (1.0 - 0.8 * bush.z) * blossom_specks(p, fp));
  }
  c = mix(c, mix(vec3f(0.26, 0.17, 0.08), vec3f(0.42, 0.34, 0.11), bush.z), 0.92 * autumn());
  c = mix(c, mix(vec3f(0.142, 0.128, 0.118), vec3f(0.215, 0.19, 0.152), bush.z), winter());
  if (gorse > 0.0) {
    // Gorse: green all year, browner with its dead spines, yellow with flowers in spring and never without a few.
    var spines = mix(vec3f(0.1, 0.145, 0.05), vec3f(0.165, 0.18, 0.07), bush.z);
    let in_flower = smoothstep(0.35, 0.7, noise(p * 9.0 + 4.0)) * mix(0.12, 0.75, spring());
    spines = mix(spines, vec3f(0.66, 0.5, 0.04), in_flower * (0.35 + 0.65 * high) * blossom_specks(p, fp));
    c = mix(c, spines, gorse);
  }
  // (Laid round it where it is steep, or they run down it in streaks.)
  let round = select(p, vec2f(select(q.x, q.z, abs(n.x) > abs(n.z)), q.y), n.y < 0.62);
  if (winter() > 0.0) {
    let twigs = c * vec3f(1.55, 1.35, 1.2) * (0.7 + 0.6 * fine(noise(vec2f(round.x * 90.0, round.y * 22.0)), 0.011, fp));
    c = mix(c, mix(twigs, RIME, 0.7 * hoarfrost()) * upright_twigs(q * 1.9, n, fp), winter() * (1.0 - gorse));
    // (Snow has caught in them, more toward their tops.)
    c = mix(c, LYING_SNOW, winter() * 0.38 * smoothstep(0.45, 0.85, 0.45 * high + 0.55 * fine(noise(p * 85.0), 0.012, fp)));
  }
  let calm = 1.0 - 0.8 * winter();
  c *= mix(1.0, (0.55 + 0.9 * fine(noise(round * 61.0), 0.016, fp)) * (0.6 + 0.8 * fine(noise(round * 130.0), 0.0077, fp)), calm);
  if (fp < 0.0035) {
    // (Clumps of leaves, lit ones before the dark between them.)
    let clumps = smoothstep(0.32, 0.62, noise(round.yx * 210.0 + 3.0 * noise(round * 70.0)));
    let leaf = smoothstep(0.3, 0.7, noise(round * 520.0 + 7.0));
    c *= mix(1.0, mix((0.5 + 0.7 * clumps) * (0.65 + 0.65 * leaf), 1.0, smoothstep(0.0015, 0.0035, fp)), calm);
  }
  return vec4f(c, mix(mix(0.38, 0.8, winter()), 1.08, clamp(0.5 * bush.y + 0.5 * high, 0.0, 1.0)));
}

// The trees on the downs: the hills' own pictures of them (see trees.ts), each where the
// planting map has it.
const PLANT_GRID = 0.2; // as in coast-map.ts
const PLANTS_SIDE = 600;
const PLANTS_TOP = 0.14; // none is taller
const PLANTS_FAR = 42.0; // and further off none shows
const THORN = 10; // a hawthorn bent by the wind, which stands here in the orchard tree's place (see COAST_KINDS in trees.ts)
const WIND_FOOT = 0.42; // how far to windward of its picture's middle its foot is, as there
const WIND_BENDS = vec2f(-0.8253, 0.5646); // inland (by YAW in coast-map.ts)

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

// The first tree the ray meets before `to_t`; `steps`, the most squares it goes through.
fn plants_ray(o: vec3f, d: vec3f, to_t: f32, steps: i32) -> Plant {
  var out = Plant(false, to_t, vec3f(0.0, 1.0, 0.0), 1.0, 0.0, 0.0, 0, 0.0, 0.0);
  coastal = true;
  var t = 0.0;
  var end = min(to_t, PLANTS_FAR);
  let over = COAST_TOP + PLANTS_TOP;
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
  let slow = max(abs(d.xz), vec2f(1e-6)) / PLANT_GRID; // squares crossed in one t
  for (var i = 0; i < steps && t < end; i++) {
    let q = (o.xz + d.xz * t + COAST_REACH) / PLANT_GRID;
    let c = vec2i(floor(q));
    if (any(c < vec2i(0)) || any(c >= vec2i(PLANTS_SIDE))) {
      break;
    }
    let one = textureLoad(coast_plants, c, 0);
    // On to the edge of the square, or of the empty ones round about.
    let clear = select(0.0, one.x - 1.0, one.w < 0.0);
    let edge = select(q - vec2f(c) + clear, vec2f(c) + 1.0 + clear - q, ahead > vec2f(0.0)) / slow;
    let here = t;
    t += max(min(edge.x, edge.y), 0.0) + 0.0004;
    if (one.w < 0.0) {
      continue;
    }
    let foot = (vec2f(c) + one.xy) * PLANT_GRID - COAST_REACH;
    let tall = abs(one.z) * smoothstep(PLANTS_FAR, PLANTS_FAR * 0.7, here);
    let off = o.xz - foot;
    let kind = i32(one.w);
    let chance = fract(one.w) / 0.96;
    // The thorns have grown bent from the wind; the others lean from it, hardly.
    let thorn = kind == THORN;
    let bent = select(0.06, 0.0, thorn);
    // (Passed by, beside or above: found out about the middle of the crown, which leans off the foot.)
    let crown = off - WIND_BENDS * tall * select(0.033, 0.44, thorn);
    let reaches = tall;
    if (abs(crown.x * w.y - crown.y * w.x) > reaches) {
      continue;
    }
    let ground = coast_at(foot).y;
    let beside = max(-dot(crown, w) / flat_d, 0.0);
    let reach = reaches / flat_d;
    let y0 = o.y + d.y * (beside - reach) - ground;
    let y1 = o.y + d.y * (beside + reach) - ground;
    if (min(y0, y1) > tall * 1.3 || max(y0, y1) < -0.02) {
      continue;
    }
    let big = tall / select(1.75, 0.95, thorn);
    let wide = big * select(select(1.4, 1.0, one.z > 0.0), 1.0, thorn) * (0.92 + 0.16 * fract(chance * 7.0));
    let turned = fract(chance * 17.0);
    let turn = select(6.2831853 * turned, 0.7 * (turned - 0.5) - 2.5416, thorn);
    let cs = vec2f(cos(turn), sin(turn));
    let side = select(1.0, -1.0, thorn && fract(chance * 5.0) < 0.5); // (some the picture's mirror image)
    let rel = vec3f(off.x, o.y - ground, off.y);
    let a = (rel.xz - WIND_BENDS * bent * rel.y) / wide;
    let b = (d.xz - WIND_BENDS * bent * d.y) / wide;
    let oh = rel.y / big - TREE_HALF;
    let dh = d.y / big;
    let texels = PIXEL_ANGLE * length(rel) * tree_tile() * TREE_MARGIN / (2.0 * big);
    let seen = tree_seen(vec3f(a.x * cs.x - a.y * cs.y - select(0.0, WIND_FOOT, thorn), oh, side * (a.x * cs.y + a.y * cs.x)), vec3f(b.x * cs.x - b.y * cs.y, dh, side * (b.x * cs.y + b.y * cs.x)), kind, texels);
    if (!seen.found || seen.t <= 0.0 || seen.t >= out.t) {
      continue;
    }
    if (seen.t < 1.1 * big && seen.bark < 0.5) {
      // (Leaves right before the eye give way, in sprays, as in take_tree.)
      let near = (o + d * seen.t) * 190.0;
      if (seen.t < big * (0.35 + 0.75 * noise(near.xz + near.y * vec2f(0.7, -0.6)))) {
        continue;
      }
    }
    let nz = side * seen.n.z;
    let m = vec3f(seen.n.x * cs.x + nz * cs.y, seen.n.y, -seen.n.x * cs.y + nz * cs.x);
    let flat_n = m.xz / wide;
    let n = normalize(vec3f(flat_n.x, m.y / big - bent * dot(WIND_BENDS, m.xz) / wide, flat_n.y));
    out = Plant(true, seen.t, n, seen.sky, seen.bark, seen.tint, kind, chance, clamp((rel.y + d.y * seen.t) / tall, 0.0, 1.0));
    break; // (each keeps to its own square)
  }
  return out;
}

// The hedges' shrubs and the gorse: the hills' own pictures of shrubs, grown by the L-system,
// that show what is behind them through their gaps (see shrubs_hit), where the planting
// map has them. The first that the ray meets before `to_t`, in `steps` steps at most. Further off
// than `far` they are only painted (see hedge_leaves).
const COAST_SHRUB_GRID = 0.06; // as SHRUB_GRID in coast-map.ts
const COAST_SHRUBS_SIDE = 2000;
const GORSE = 2;
fn shrubs_ray(o: vec3f, d: vec3f, to_t: f32, steps: i32, wide: f32) -> Plant {
  var out = Plant(false, to_t, vec3f(0.0, 1.0, 0.0), 1.0, 0.0, 0.0, 0, 0.0, 0.0);
  let far = HEDGE_PAINTED / PIXEL_ANGLE;
  var best = ReliefHit(false, to_t, Ground(0.0, 0, vec2f(0.0), 0.0, 0), vec3f(0.0));
  let flat_d = max(length(d.xz), 1e-4);
  let falls = max(-d.y, 0.0);
  var t = max((COAST_TOP + HEDGE_TOP - o.y) / min(d.y, -1e-4), 0.0) * step(d.y, 0.0);
  let ahead = select(vec2f(-1.0), vec2f(1.0), d.xz >= vec2f(0.0));
  let slow = max(abs(d.xz), vec2f(1e-6)) / COAST_SHRUB_GRID;
  var seen = vec2i(-9);
  coastal = true;
  for (var i = 0; i < steps && t < min(best.t, far); i++) {
    let p = o.xz + d.xz * t;
    let m = coast_at(p);
    let over = o.y + d.y * t - m.y - HEDGE_TOP;
    if (d.y > 0.0 && over > 0.0 && o.y + d.y * t > COAST_TOP + HEDGE_TOP) {
      break;
    }
    // Down to their tops, or on to where some may be.
    let jump = max(over / (falls + 0.45 * flat_d), (m.w - HEDGE_OFF) / flat_d);
    if (jump > 0.02) {
      t += jump;
      continue;
    }
    let q = (p + COAST_REACH) / COAST_SHRUB_GRID - 0.5;
    let c0 = vec2i(floor(q));
    let edge = select(q - vec2f(c0), vec2f(c0) + 1.0 - q, ahead > vec2f(0.0)) / slow;
    t += max(min(edge.x, edge.y), 0.0) + 0.0004;
    for (var k = 0; k < 4; k++) {
      let c = c0 + vec2i(k & 1, k >> 1);
      if (all(abs(vec2f(c - seen) - 0.5) < vec2f(1.0)) || any(c < vec2i(0)) || any(c >= vec2i(COAST_SHRUBS_SIDE))) {
        continue;
      }
      let one = textureLoad(coast_shrubs, c, 0);
      if (one.y == 0u) {
        continue;
      }
      let foot = (vec2f(c) + (vec2f(f32(one.x >> 4u), f32(one.x & 15u)) + 0.5) / 16.0) * COAST_SHRUB_GRID - COAST_REACH;
      let tall = f32(one.y) * 0.0005;
      let reach = f32(one.w) * 0.0005;
      let kind = i32(one.z >> 6u);
      let which = f32(one.z & 63u) / 64.0;
      let off = foot - o.xz;
      let past = (off.x * d.z - off.y * d.x) / flat_d;
      let beside = dot(off, d.xz) / (flat_d * flat_d);
      if (abs(past) > COAST_SHRUB_GRID || o.y + d.y * beside - COAST_SHRUB_GRID * abs(d.y) / flat_d > m.y + 1.2 * tall + 0.03) {
        continue;
      }
      let grown = smoothstep(HEDGE_PAINTED, HEDGE_FINE, beside * wide);
      if (grown < 0.03) {
        continue;
      }
      // Those of a hedge grow into one another: only the upper part of the picture shows.
      let chance = ihash(vec2f(c), 5u);
      let shape = SHRUB_SHAPE[kind];
      let sunk = select(HEDGE_SUNK, 0.12, kind == GORSE);
      let big = tall * (1.0 + sunk) / shape.x;
      let broad = clamp(reach / (big * shape.y), 0.5, 1.5) * select(1.0, -1.0, chance < 0.5);
      let was = best.t;
      take_tree(&best, o, d, Standing(vec3f(foot.x, coast_at(foot).y - sunk * tall * grown, foot.y), big, grown, broad, 6.2831853 * fract(chance * 17.0), 0.0), TREE_SHRUBS + kind, vec2f(0.0));
      if (best.t < was) {
        let up = clamp((best.g.h - coast_at(foot).y) / tall, 0.0, 1.0);
        out = Plant(true, best.t, best.n, best.g.up, select(0.0, 1.0, best.g.mat == M_TRUNK), fract(best.g.id.y), TREE_SHRUBS + kind, which, up);
      }
    }
    seen = c0;
  }
  if (out.found && out.kind != TREE_SHRUBS + GORSE) {
    // (From above a hedge is one top, uneven, not a row of cushions each with a light and a dark side.)
    let above = 0.65 * smoothstep(0.1, 0.45, -d.y);
    out.n = normalize(mix(out.n, vec3f(0.0, 1.0, 0.0), above));
    out.sky = mix(out.sky, 0.35 + 0.55 * out.sky, above);
  }
  return out;
}

// How far the ground at `p` lies under shrubs, 0 to 1 at their stems (see shrubs_shade in the hills).
fn under_coast_shrubs(p: vec2f) -> f32 {
  let c0 = vec2i(floor((p + COAST_REACH) / COAST_SHRUB_GRID - 0.5));
  var open = 1.0;
  for (var k = 0; k < 4; k++) {
    let c = c0 + vec2i(k & 1, k >> 1);
    if (any(c < vec2i(0)) || any(c >= vec2i(COAST_SHRUBS_SIDE))) {
      continue;
    }
    let one = textureLoad(coast_shrubs, c, 0);
    if (one.y > 0u) {
      let foot = (vec2f(c) + (vec2f(f32(one.x >> 4u), f32(one.x & 15u)) + 0.5) / 16.0) * COAST_SHRUB_GRID - COAST_REACH;
      open *= 1.0 - 0.8 * smoothstep(1.15, 0.25, length(p - foot) / max(f32(one.w) * 0.0005, 0.004));
    }
  }
  return 1.0 - open;
}

// A shrub's own colour: hawthorn, blackthorn and hazel, bare in winter, as M_BUSH in the hills; or gorse.
fn shrub_colour(h: Plant, at: vec3f, fp: f32) -> vec3f {
  let p = at.xz;
  let wood = h.bark > 0.5;
  if (h.kind == TREE_SHRUBS + GORSE) {
    // Green all year, its older spines brown, yellow at the shoots' tips in spring and never without a few.
    var c = mix(vec3f(0.2, 0.17, 0.085), mix(vec3f(0.15, 0.205, 0.07), vec3f(0.22, 0.26, 0.1), h.chance), smoothstep(0.05, 0.4, h.tint));
    let much = mix(0.14, 0.7, spring()) * (0.5 + 0.5 * h.chance);
    let bloom = smoothstep(0.62, 0.8, h.tint) * smoothstep(1.0 - much, 1.12 - much, mix(noise(p * 60.0 + at.y * 45.0), noise((p + at.y * vec2f(0.7, -0.6)) * 330.0), 0.5 * smoothstep(0.004, 0.001, fp)));
    c = mix(c, vec3f(0.72, 0.53, 0.035), bloom);
    return select(c, vec3f(0.16, 0.13, 0.095), wood);
  }
  var c = mix(vec3f(0.14, 0.2, 0.08), vec3f(0.26, 0.33, 0.12), h.chance);
  if (spring() > 0.0) {
    c = mix(c, mix(vec3f(0.2, 0.33, 0.09), vec3f(0.33, 0.42, 0.14), h.chance), 0.95 * spring());
    c = mix(c, BLOSSOM, 0.85 * hedge_blossom(p) * (1.0 - 0.8 * h.chance) * blossom_specks(p + at.y * vec2f(0.7, -0.6), fp));
  }
  c = mix(c, mix(vec3f(0.26, 0.17, 0.08), vec3f(0.42, 0.34, 0.11), h.chance), 0.92 * autumn());
  let twigs = mix(vec3f(0.142, 0.128, 0.118), vec3f(0.215, 0.19, 0.152), h.chance);
  c = mix(c * mix(0.8 + 0.5 * h.tint, 1.0, winter()), twigs, winter());
  return mix(select(c, vec3f(0.15, 0.12, 0.09), wood), twigs, select(0.0, winter(), wood));
}

// The colour of the tree `h` met at `at` along `d`: as plain_tree() has the hills', in the open.
fn plant_colour(h: Plant, at: vec3f, d: vec3f, fp: f32) -> vec3f {
  let shrub = h.kind >= TREE_SHRUBS;
  var albedo: vec3f;
  if (shrub) {
    albedo = shrub_colour(h, at, fp);
  } else {
    albedo = turned_leaves(TREES * 1.35 * TREE_LEAVES[h.kind], h.kind, h.chance) * (0.8 + 0.4 * h.tint);
  }
  if (h.kind == THORN) {
    // Hawthorn, white with may in spring, its bare crown dark and dense.
    let may = smoothstep(0.25, 0.6, h.chance) * spring() * (1.0 - winter());
    albedo = mix(albedo * vec3f(0.92, 0.92, 0.95), BLOSSOM, 0.75 * may * blossom_specks(at.xz + at.y * vec2f(0.7, -0.6), fp));
  }
  let wood = h.bark > 0.5;
  if (wood && !shrub) {
    let bark = select(vec3f(0.36, 0.34, 0.3), vec3f(0.24, 0.21, 0.18), h.kind == THORN);
    albedo = mix(bark, albedo, 0.7 * winter() * smoothstep(0.3, 0.7, h.up));
  }
  let caught = select(select(1.7 * snow_on_crown(h.kind), 0.45 * winter(), wood), (0.1 + 0.25 * h.up) * winter() * smoothstep(0.25, 0.7, h.sky), shrub);
  let white = caught * smoothstep(0.35, 0.8, h.n.y);
  albedo = mix(albedo, LYING_SNOW, min(white, 0.95));
  let day = full_day();
  let sun = look.sun.xyz;
  let sun_here = sun_through(at.xz, fp);
  var open = 1.0;
  if (sun.y > -0.02 && coast_ray(at + sun * 0.02, normalize(vec3f(sun.x, max(sun.y, 0.01), sun.z)), 0.01, 20.0, 20, 0.02) > 0.0) {
    open = 0.0;
  }
  let toward = max(dot(d, sun), 0.0);
  let slant = max(dot(h.n, sun), 0.0) + 0.45 * max(sun.y, 0.0) + select(0.3 * toward * toward, 0.0, wood);
  let ao = select(mix(h.sky, 1.0, 0.35), mix(1.25 * pow(h.sky, 1.7), 1.0, 0.5 * winter()), shrub);
  let lit = land_light(day) * slant * (0.45 + 0.55 * h.sky) * open * sun_here
    + ground_ambient() * (0.6 + 0.4 * h.n.y) * sky_side(h.n, day) * ao + snow_light(h.n, day, sun_here) * ao;
  let c = albedo * lit;
  return mix(c, as_filmed(c, day), winter() * land_shows(day));
}

// The chalk as a camera takes it: the brightest eased off short of white, so that its
// beds and ribs still show in full sun (as in the photographs).
fn chalk_filmed(c: vec3f) -> vec3f {
  // (Its white balance takes some of the sun's own colour away by day.)
  let taken = mix(c, luminance(c) * vec3f(1.03, 1.0, 0.945), 0.6 * full_day());
  let top = max(max(taken.r, taken.g), taken.b);
  if (top <= 0.72) {
    return taken;
  }
  return taken * (0.72 + 0.22 * (1.0 - exp((0.72 - top) * 4.5))) / top;
}

// The chalk's own relief close up, in metres, at `m` (metres), `ways` along
// a face that looks along z (x, which counts for `w`) and one that looks along x (y, for the rest): broken ledges, longer than high, with shaded cracks
// between them, here and there a long line between two beds, and rough down to a hand's
// breadth. x, how far it stands out; y, how deep in a crack it is, 0 to 1. `fp` is a pixel's
// width there. (No cells with an edge all round: those look like a wall of bricks.)
fn chalk_relief(m: vec3f, ways: vec2f, w: f32, fp: f32) -> vec2f {
  // (The beds dip and waver a little, and are not equally thick.)
  let y = m.y + 1.6 * noise(m.xz * 0.021) + 0.3 * noise(m.xz * 0.45 + 3.7);
  let b = y * 0.62 + 1.6 * noise(vec2f(y * 0.31, 21.5));
  let bed = round(b);
  var out = 0.0;
  var deep = 0.0;
  for (var side = 0; side < 2; side++) {
    let share = select(1.0 - w, w, side == 0);
    if (share < 0.02) {
      continue;
    }
    // (Leaning, and bent by a coarser noise, so that no crack follows the noise's own grid.)
    let s = select(vec2f(ways.y + 57.0, y), vec2f(ways.x, y), side == 0);
    let bent = s + 0.9 * vec2f(noise(s * 0.7 + 11.0) - 0.5, 0.45 * (noise(s * 0.8 + 31.0) - 0.5));
    let p = vec2f(bent.x + 0.31 * bent.y, bent.y - 0.07 * bent.x);
    let big = noise(p * vec2f(0.31, 0.62));
    let mid = noise(p * vec2f(0.83, 2.1) + 5.0);
    let small = noise(p * vec2f(2.3, 5.3) + 9.0);
    // (Some of the face has broken off smooth, some is all crags.)
    let craggy = 0.4 + 1.1 * smoothstep(0.25, 0.75, 0.65 * noise(s * vec2f(0.05, 0.08) + 90.0) + 0.35 * noise(s * vec2f(0.21, 0.3) + 13.0));
    let rough = craggy * (0.5 * (fine(big, 2.0, fp) - 0.5) + 0.26 * (fine(mid, 0.6, fp) - 0.5) + 0.12 * (fine(small, 0.25, fp) - 0.5)
      + 0.08 * (fine(noise(p * vec2f(6.1, 9.0)), 0.11, fp) - 0.5) + 0.045 * (fine(noise(p * vec2f(17.0, 21.0)), 0.05, fp) - 0.5)
      + 0.02 * (fine(noise(p * 43.0), 0.023, fp) - 0.5));
    // Cracks where a noise passes its middle, in some places wide open, in most closed.
    let broken = smoothstep(0.42, 0.75, noise(s * vec2f(0.17, 0.23) + 70.0));
    // (Far longer than high, or they close into loops.)
    let ledge = (1.0 - smoothstep(0.02, 0.2 + 0.4 * fp, abs(2.0 * noise(p * vec2f(0.21, 1.9) + 27.0) - 1.0))) * smoothstep(0.35, 0.7, small) * (0.25 + 0.75 * broken);
    // Lines between beds, each in stretches of its own.
    let runs = smoothstep(0.5, 0.68, noise(vec2f(s.x * 0.07, bed * 3.0 + 0.5))) * smoothstep(0.25, 0.5, noise(vec2f(s.x * 0.9, bed + 0.5)));
    let line = (1.0 - smoothstep(0.015, 0.06 + 0.5 * fp, abs(b - bed + 0.12 * (small - 0.5)))) * runs;
    let cut = max(ledge, 0.85 * line);
    out += share * (rough - 0.09 * cut);
    deep += share * cut;
  }
  return vec2f(out, deep);
}

// Stones lying `size` metres apart at `p` (metres): how high the topmost stands there, 0 to 1
// (x); which way it slopes (yz); and a number of its own (w). In `share` of the places.
fn pebble_layer(p: vec2f, size: f32, share: f32, salt: u32) -> vec4f {
  // (Turned and bent a little, so that no rows show.)
  let q = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) / size + 0.7 * vec2f(noise(p * 0.31 / size), noise(p * 0.31 / size + 23.0));
  let c0 = floor(q - 0.5);
  var best = vec4f(0.0);
  for (var j = 0; j <= 1; j++) {
    for (var i = 0; i <= 1; i++) {
      let c = c0 + vec2f(f32(i), f32(j));
      let id = ihash(c, salt);
      if (ihash(c, salt + 1u) > share) {
        continue;
      }
      let off = q - c - 0.5 - 0.5 * (vec2f(ihash(c, salt + 2u), ihash(c, salt + 3u)) - 0.5);
      // Longer than wide, each lying its own way.
      let turn = 6.2831853 * id;
      let way = vec2f(cos(turn), sin(turn));
      let big = 0.44 + 0.24 * ihash(c, salt + 4u);
      let long = 1.0 + 0.45 * ihash(c, salt + 5u);
      let r = vec2f(dot(off, way) / (big * long), dot(off, vec2f(-way.y, way.x)) / big);
      let up = big * 1.45 * sqrt(max(1.0 - dot(r, r), 0.0));
      if (up > best.x) {
        best = vec4f(up, way * r.x + vec2f(-way.y, way.x) * r.y, id);
      }
    }
  }
  return best;
}

// The colours of flints from the chalk, washed round: blue-grey and warm grey, some
// ochre, some with their white rind and some nearly black (by photographs of Étretat's beach).
fn pebble_colour(id: f32) -> vec3f {
  let k = fract(id * 57.31);
  let tone = 0.72 + 0.56 * fract(id * 191.7);
  if (k < 0.36) {
    return vec3f(0.37, 0.385, 0.4) * tone;
  }
  if (k < 0.7) {
    return vec3f(0.46, 0.42, 0.36) * tone;
  }
  if (k < 0.8) {
    return vec3f(0.48, 0.37, 0.24) * tone;
  }
  if (k < 0.91) {
    return vec3f(0.7, 0.68, 0.63) * (0.6 + 0.4 * tone);
  }
  return vec3f(0.17, 0.17, 0.18) * tone;
}

struct Beach {
  colour: vec3f,
  slope: vec2f, // how the stones' sides lean
  wet: f32,
}
// The shingle at `p` (metres), `out` metres from its edge at the water and `high` over the sea.
// `fp` is a pixel's width there. Stones too small for it leave their mean and a grain, not a blur.
fn beach_at(p: vec2f, out: f32, high: f32, fp: f32) -> Beach {
  var b: Beach;
  // The waves heap it in low ridges, here one and there three, and sort it: coarse stones and fine in stretches.
  let bent = out + 5.0 * noise(p * 0.045) + 1.6 * noise(p * 0.21);
  let ridge = noise(vec2f(bent * 0.23, dot(p, vec2f(0.017, 0.013)) + 4.0));
  let coarse = smoothstep(0.3, 0.7, 0.6 * ridge + 0.4 * noise(p * 0.13 + 9.0));
  var c = SHINGLE * (0.8 + 0.3 * ridge);
  // The grain that shows from further off: patches of paler and darker stones, as they happen to lie.
  let turned = vec2f(0.6 * p.x + 0.8 * p.y, 0.8 * p.x - 0.6 * p.y);
  let grain = 0.45 * (noise(p * 0.37 + 5.0) - 0.5) + 0.6 * (fine(noise(turned * 1.1), 1.4, fp) - 0.5) + 0.9 * (fine(noise(p * 2.9 + 3.0), 0.6, fp) - 0.5) + 1.0 * (fine(noise(turned * 7.7), 0.25, fp) - 0.5);
  c *= 1.0 + 0.75 * grain;
  c = mix(c, c * vec3f(1.1, 0.99, 0.84), smoothstep(0.4, 0.7, noise(turned * 0.8 + 70.0))); // (warmer here, bluer there)
  let speck = fine(noise(p * 4.3 + 40.0), 0.45, fp);
  c = mix(c, vec3f(0.66, 0.64, 0.59), 0.55 * smoothstep(0.7, 0.86, speck));
  c = mix(c, vec3f(0.2, 0.2, 0.205), 0.6 * smoothstep(0.31, 0.15, speck));
  // The stones: fist-sized ones all over, then larger ones among them, and a few lumps.
  let sizes = array<f32, 3>(0.11, 0.24, 0.5);
  let shares = array<f32, 3>(1.0, 0.2 + 0.5 * coarse, 0.02 + 0.05 * coarse);
  for (var k = 0; k < 3; k++) {
    let size = sizes[k];
    let seen = 1.0 - smoothstep(0.3, 0.8, fp / size);
    if (seen <= 0.0) {
      continue;
    }
    let s = pebble_layer(p, size, shares[k], 211u + 10u * u32(k));
    let edge = smoothstep(0.0, 0.22, s.x);
    let own = pebble_colour(s.w) * (0.88 + 0.24 * fine(noise(p * 6.0 / size), 0.17 * size, fp));
    if (k == 0) {
      // (Between them it is dark.)
      c = mix(c, own * mix(0.3, 1.0, smoothstep(0.1, 0.5, s.x)), seen);
      b.slope = s.yz * edge * seen;
    } else {
      // (A larger one throws a little shade on those about it.)
      c = mix(c, own * mix(0.45, 1.0, smoothstep(0.0, 0.35, s.x)), edge * seen);
      b.slope = mix(b.slope, s.yz, edge * seen);
    }
  }
  // Wet as far as the last waves ran, in tongues; above that a torn line of weed they left.
  let reach = high + 0.55 * (noise(p * 0.085) - 0.5) + 0.3 * (noise(p * 0.33) - 0.5) + 0.14 * (noise(p * 1.7) - 0.5);
  b.wet = smoothstep(0.95, 0.6, reach);
  let line = smoothstep(0.16, 0.03, abs(reach - 1.45)) * smoothstep(0.42, 0.7, 0.6 * noise(p * 0.19 + 60.0) + 0.4 * fine(noise(p * 2.1), 0.47, fp));
  c = mix(c, vec3f(0.12, 0.1, 0.065) * (0.6 + 0.8 * fine(noise(p * 13.0), 0.077, fp)), 0.65 * line);
  b.colour = c * mix(vec3f(1.0), vec3f(0.73, 0.69, 0.64), b.wet);
  return b;
}

fn coast_colour(q: vec3f, d: vec3f, t: f32) -> vec3f {
  let fp = t * PIXEL_ANGLE;
  let e = max(0.004, fp * 0.8);
  let k = vec2f(1.0, -1.0);
  var n = normalize(k.xyy * coast_gap(q + k.xyy * e, fp) + k.yyx * coast_gap(q + k.yyx * e, fp)
    + k.yxy * coast_gap(q + k.yxy * e, fp) + k.xxx * coast_gap(q + k.xxx * e, fp));
  let g = coast_gaps(q, fp);
  let m = coast_at(q.xz);
  let on_beach = g.z < 0.012 + fp && g.x > -0.02;
  let face = !on_beach && g.x > g.y && g.x < g.z + 0.02 && g.w < 0.999;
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

  let plain = n; // (without the finest relief, for the shadows' rays)
  let metres = fp * COAST_METRES;
  let near = 1.0 - smoothstep(0.35, 0.8, metres);
  if (face && near > 0.0) {
    let at = q * COAST_METRES;
    // Which way it looks is the coast's, not each gully's own: by that, faces halfway between
    // x and z would change over from pixel to pixel. How far in it is counts as way
    // along it too, or the gullies' sides would be smeared.
    let inland = normalize(vec2f(coast_at(q.xz + vec2f(0.12, 0.0)).x - coast_at(q.xz - vec2f(0.12, 0.0)).x,
      coast_at(q.xz + vec2f(0.0, 0.12)).x - coast_at(q.xz - vec2f(0.0, 0.12)).x) + vec2f(1e-6, 0.0));
    let w = smoothstep(0.47, 0.53, inland.y * inland.y);
    let ways = at.xz + 0.7 * m.x * COAST_METRES;
    let e_m = max(0.01, metres * 0.8);
    let here = chalk_relief(at, ways, w, metres);
    let along = normalize(vec3f(-n.z, 0.0, n.x) + vec3f(1e-5, 0.0, 0.0));
    let rise = (along * (chalk_relief(at + along * e_m, ways + (along.xz + 0.7 * dot(along.xz, inland)) * e_m, w, metres).x - here.x)
      + vec3f(0.0, chalk_relief(at + vec3f(0.0, e_m, 0.0), ways, w, metres).x - here.x, 0.0)) / e_m;
    let across = rise - n * dot(rise, n);
    n = normalize(n - near * across * min(1.0, 1.4 / max(length(across), 1e-4)));
    // Here and there ochre has run down, or a green film grows where water seeps.
    let run = vec2f(select(ways.y, ways.x, w > 0.5) + 0.7 * noise(vec2f(at.y * 0.4, 3.0)), at.y);
    let seeps = smoothstep(0.55, 0.85, noise(run * vec2f(0.28, 0.035) + 8.0)) * (0.5 + 0.5 * noise(run * vec2f(1.9, 0.22)));
    chalk = mix(chalk, chalk * mix(vec3f(0.92, 0.83, 0.67), vec3f(0.8, 0.82, 0.68), smoothstep(0.45, 0.7, noise(run * 0.06 + 40.0))), 0.6 * near * seeps);
    let grain = vec2f(select(ways.y, ways.x, w > 0.5), at.y);
    chalk *= 1.0 - near * (0.42 * here.y - 0.22 * here.x);
    chalk *= 1.0 + near * 0.24 * (fine(noise(grain * 11.0), 0.09, metres) + fine(noise(grain * 37.0), 0.03, metres) - 1.0);
    // Flints, dark lumps as big as a fist or a loaf, in rows along some of the beds.
    let row = smoothstep(0.7, 0.85, noise(vec2f(q.y * COAST_METRES * 0.9 + noise(q.xz * 40.0), 61.5)));
    let lump = smoothstep(0.72, 0.8, noise(vec2f(grain.x + 0.6 * grain.y, grain.y - 0.4 * grain.x) * vec2f(5.3, 7.1) + 17.0));
    chalk = mix(chalk, vec3f(0.17, 0.165, 0.165), near * 0.6 * row * lump * (1.0 - smoothstep(0.05, 0.25, metres)));
  }

  // On top: turf, fields and the hedges between them.
  var turf = vec3f(0.0);
  var leafy = 0.0; // how far it is a hedge
  var sky_seen = 1.0;
  if (!face && !on_beach) {
    let slope = vec2f(coast_at(q.xz + vec2f(0.25, 0.0)).y - coast_at(q.xz - vec2f(0.25, 0.0)).y,
      coast_at(q.xz + vec2f(0.0, 0.25)).y - coast_at(q.xz - vec2f(0.0, 0.25)).y) * 2.0;
    let f = downs_field(q.xz, m.x);
    // (Wider than it is high where it is seen aslant.)
    let lie = normalize(vec3f(-slope.x, 1.0, -slope.y));
    let wide = fp / clamp(-dot(d, lie), 0.03, 1.0);
    turf = downs_colour(q.xz, d, t, wide, f, m.x, length(slope));
    let hedge = downs_hedge(q.xz, f.edge) * step(0.3, m.x);
    let gorse = gorse_thick(q.xz) * step(0.1, m.x);
    let flat_hedge = max(hedge, gorse);
    leafy = smoothstep(0.2, 0.7, flat_hedge) * smoothstep(HEDGE_FINE, HEDGE_PAINTED, fp);
    // (Under the shrubs it is dim, and littered with their leaves and twigs.)
    var under = 0.0;
    if (leafy < 1.0 && m.w < HEDGE_OFF + 0.1) {
      under = under_coast_shrubs(q.xz) * (1.0 - leafy);
    }
    sky_seen = 1.0 - mix(0.55, 0.3, winter()) * under;
    turf = mix(turf, vec3f(0.15, 0.125, 0.075) * (0.7 + 0.6 * fine(noise(q.xz * 140.0), 0.007, fp)), 0.6 * under * (1.0 - 0.6 * winter()));
    // (The open ground's own lie, without the map's facets, which glittering snow would show.)
    n = normalize(mix(n, lie, (1.0 - leafy) * smoothstep(0.05, 0.2, m.x)));
    if (leafy > 0.0) {
      let leaves = hedge_leaves(q, n, 0.6, fp, smoothstep(-0.1, 0.1, gorse - hedge));
      turf = mix(turf, leaves.rgb, leafy);
      sky_seen = mix(sky_seen, leaves.a, leafy);
      n = normalize(mix(n, vec3f(0.0, 1.0, 0.0), 0.7 * winter() * leafy)); // (bare twigs are lit all through)
    }
  }

  var c = select(turf, chalk, face);
  var wet = 0.0;
  if (on_beach) {
    // (Seen aslant a pixel is longer than wide: halfway between keeps the stones without a flicker.)
    let b = beach_at(q.xz * COAST_METRES, (m.x + m.z) * COAST_METRES, q.y * COAST_METRES, metres / sqrt(clamp(-d.y, 0.06, 1.0)));
    c = b.colour;
    wet = b.wet;
    n = normalize(n + vec3f(b.slope.x, 0.0, b.slope.y) * 0.75);
  }
  let shade = select(1.0, mix(1.0, 0.72, set_back), face);

  // Lit by the sun, where nothing stands before it, and by the sky; the chalk throws light on itself.
  let day = full_day();
  let sun = look.sun.xyz;
  var open = smoothstep(-0.02, 0.08, dot(n, sun));
  if (open > 0.0 && sun.y > -0.02) {
    let from_q = q + plain * (0.012 + fp);
    if (coast_ray(from_q, normalize(vec3f(sun.x, max(sun.y, 0.01), sun.z)), 0.01, 24.0, 28, 0.003) > 0.0) {
      open = 0.0;
    } else if (!face && m.x > 0.1) {
      // (Some light comes through the crowns, more of it through bare ones.)
      let to_sun = normalize(vec3f(sun.x, max(sun.y, 0.04), sun.z));
      var shaded = plants_ray(from_q, to_sun, 3.0, 14).found;
      if (!shaded && m.w < HEDGE_OFF + 0.4 && fp < HEDGE_PAINTED) {
        shaded = shrubs_ray(from_q, to_sun, 0.8, 14, 0.0).found;
      }
      open *= select(1.0, mix(0.2, 0.5, winter()), shaded);
    }
  }
  let sun_here = sun_through(q.xz, fp);
  var direct = max(dot(n, sun), 0.0) * 0.55 + 0.45 * ground_facing(n);
  if (!face) {
    direct = mix(direct, 1.1 * ground_facing(n), winter()); // (snow, as the hills')
  }
  var around = ground_ambient();
  if (face) {
    // (mostly from the pale sea and the chalk itself, not the blue overhead)
    around = mix(around, luminance(around) * vec3f(1.03, 1.0, 0.94), 0.7) * 1.3;
  }
  var light = land_light(day) * direct * open * sun_here
    + around * sky_side(n, day) * (0.8 + 0.2 * n.y) * shade * sky_seen * select(1.0, 1.15, face);
  if (leafy > 0.0) {
    // (Light comes through the leaves, and up from the snow.)
    let toward = max(dot(d, sun), 0.0);
    light += leafy * (land_light(day) * sun_here * (0.25 * max(sun.y, 0.0) + 0.3 * toward * toward * open) + snow_light(n, day, sun_here));
  }
  var lit = c * light * mix(1.0, shade, 0.5);
  if (wet > 0.0) {
    // (Wet stones shine: they mirror the sky faintly, and the sun on their shoulders.)
    let between = max(dot(n, normalize(sun - d)), 0.0);
    lit += wet * (0.035 + 0.3 * pow(1.0 - clamp(-dot(n, d), 0.0, 1.0), 5.0)) * mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.5)
      + wet * land_light(day) * open * sun_here * 0.35 * pow(between, 50.0);
  }
  if (face) {
    return chalk_filmed(lit);
  }
  if (winter() > 0.0 && !face) {
    lit += snow_glare(c, n, d, q.xz, fp, open, sun_here);
    lit = mix(lit, as_filmed(lit, day), winter() * land_shows(day));
  }
  return lit;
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
  var t = coast_ray(eye, d, 0.002, 75.0, i32(coast.steps), PIXEL_ANGLE);
  var tree = plants_ray(eye, d, select(PLANTS_FAR, t, t > 0.0), 80);
  let shrub = shrubs_ray(eye, d, tree.t, 110, PIXEL_ANGLE);
  if (shrub.found) {
    tree = shrub;
  }
  let low = normalize(vec3f(d.x, 0.003, d.z));
  var c: vec3f;
  if (tree.found) {
    t = tree.t;
  }
  if (t > 0.0) {
    if (tree.found) {
      c = plant_colour(tree, eye + d * t, d, t * PIXEL_ANGLE);
    } else {
      c = coast_colour(eye + d * t, d, t);
    }
    let deep = dot(d, look.ahead.xyz) * t * COAST_METRES;
    out.depth = clamp((deep * 1.000004 - coast.near) / max(deep, 1e-3), 0.0, 0.9999999);
    c = mix(c, eased(open_sky(low, false)), 1.0 - exp(-t * COAST_METRES / coast.haze));
  } else if (coast.waves > 0.5 && d.y < 0.0) {
    c = eased(open_sky(low, false)); // (the waves cover it, all but a sliver along the horizon)
  } else {
    c = eased(with_cumuli(clouds_over(open_sky(d, true), d), d));
    if (coast.waves < 0.5) {
      c = sea(c, d, asin(clamp(d.y, -1.0, 1.0)), eased(open_sky(low, false)));
      if (d.y < -0.0005) {
        // Milky by the shore, as in sea.wgsl.
        let far = eye.y / -d.y;
        let m = coast_at(eye.xz + d.xz * far);
        let out_m = max(-(m.x + m.z), 0.0) * COAST_METRES;
        let grey = luminance(mix(look.sky_top.rgb, look.sky_horizon.rgb, 0.3));
        let near = (0.45 * exp(-out_m / 420.0) + 0.35 * exp(-out_m / 40.0)) * exp(-far * COAST_METRES / coast.haze) * (1.0 - pow(1.0 + d.y, 5.0));
        c = mix(c, as_filmed(grey * mix(vec3f(0.17, 0.72, 0.7), vec3f(0.62, 0.98, 0.88), exp(-out_m / 40.0)), full_day()), near);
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
