// The reedbed (see marsh.ts): reeds, pools and channels, willow thickets, and the wood that shuts it in all
// round to the skyline, met by a ray for each pixel and drawn with the sky as one full-screen triangle. It comes
// after birds.wgsl, whose sky, noise and light it uses. Lengths are in eye heights (95 m); 0 is the water.
// Near the eye the reeds are sheets of pictures of whole stands, one behind another both ways and lying flat
// over one another (reeds_near); as those thin out with distance, the stand rises from the ground as one ragged,
// solid thing (stand_top), in the same pictures' colours. By photographs of reedbeds from the air and from a boat.

@group(0) @binding(56) var marsh_map: texture_2d<f32>; // x: how far in from the water's edge; y: how far within the reeds; z: how tall they are; w: how high the wood is, below 0 how far off (see marsh-map.ts)
@group(0) @binding(57) var<uniform> marsh: Marsh;
@group(0) @binding(58) var marsh_sampler: sampler;
@group(0) @binding(59) var marsh_plants: texture_2d<f32>; // the trees that stand apart (see marshPlants)
@group(0) @binding(60) var marsh_reeds: texture_2d_array<f32>; // the stands' pictures (see reed-baking.ts)
@group(0) @binding(61) var marsh_crowns: texture_2d<f32>; // the wood from above (see bakedCrowns)
@group(0) @binding(62) var marsh_tiled: sampler;

struct Marsh {
  near: f32, // where the depth begins, metres
  haze: f32, // metres until haze hides 63%
  sheets: f32, // the most sheets of reeds a ray goes through
  steps: f32, // the most a ray may take
}

const MARSH_HALF = 40.0; // as in marsh-map.ts
const MARSH_METRES = 95.0;
const PLANT_GRID = 1.0 / 15.0;
const PLANTS_SIDE = 1200;
const PLANTS_REACH = 40.0;
const PLANTS_TOP = 0.24;
const PLANTS_FAR = 30.0;
const WOOD_SOLID = vec2f(17.0, 23.0); // so far off the wood is trees alone; from the second on their crowns are a few pixels wide, and one surface
const WOOD_TOP = 0.27;
const REEDS_TOP = 0.047;
const PICTURE = 6.0 / 95.0; // how wide a picture of the reeds is
const PICTURE_POINTS = 1024.0 / PICTURE; // and its points to an eye height
const SHEET_GAP = 0.0068; // from one sheet of reeds to the next
const LAYER_GAP = 0.0042; // and from one lying flat to the next
const NEAR_REEDS = 0.42; // so far the reeds are sheets alone,
const FAR_REEDS = 0.85; // and from here on solid
const CROWN_TILE = 1.45; // how wide the crowns' picture is
const WIND = vec2f(0.906, 0.423); // the way it blows
const TURN = vec2f(0.848, 0.53); // the sheets stand turned so, their leaves to the lee both ways
const RANKS = vec3f(85.0, 150.0, 250.0); // wooded rises beyond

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

fn marsh_at(p: vec2f) -> vec4f {
  return textureSampleLevel(marsh_map, marsh_sampler, p / MARSH_HALF * 0.5 + 0.5, 0.0);
}
// How far within the reeds `p` is, below 0 outside them; their edge goes in tufts and bays finer than the map.
fn grows(p: vec2f, m: vec4f) -> f32 {
  let by = min(m.y, m.x + 0.016);
  if (abs(by) > 0.05) {
    return by;
  }
  return by + 0.034 * (noise(p * 13.0) - 0.5) + 0.014 * (noise(p * 47.0) - 0.5);
}
// How far in from the water's edge, with bays and points finer than the map; below 0 out on the water.
fn shore_at(p: vec2f, m: vec4f) -> f32 {
  if (abs(m.x) > 0.06) {
    return m.x;
  }
  return m.x + 0.034 * (noise(p * 9.0 + 5.0) - 0.5) + 0.015 * (noise(p * 33.0) - 0.5);
}
// Tufts and hollows in the tops, down to as fine as a pixel shows, 0 to 1.
fn tufts_at(p: vec2f, fp: f32) -> f32 {
  return 0.5 * fine(noise(p * 24.0), 0.04, fp) + 0.3 * fine(noise(p * 95.0), 0.01, fp) + 0.2 * fine(noise(p * 260.0), 0.004, fp);
}
// How tall they stand there, in tufts too.
fn reeds_tall(p: vec2f, m: vec4f) -> f32 {
  return m.z * (0.84 + 0.32 * noise(p * 21.0));
}
// Where the pools' edges are grown with reedmace instead, 0 to 1.
fn mace_at(p: vec2f, m: vec4f) -> f32 {
  let uneven = noise(p * 17.0) - 0.5;
  return smoothstep(0.085, 0.035, m.x + 0.05 * uneven) * smoothstep(0.47, 0.59, noise(p * 2.3 + 61.0) + 0.14 * uneven);
}

// ---- Light

struct Lit {
  sun: vec3f,
  sky: vec3f,
  day: f32,
}
fn marsh_light(p: vec2f, fp: f32, open: f32) -> Lit {
  let day = full_day();
  return Lit(land_light(day) * open * sun_through(p, fp), ground_ambient(), day);
}
fn filmed(c: vec3f, day: f32) -> vec3f {
  return mix(c, as_filmed(c, day), 0.8 * land_shows(day));
}

// How much of the sun comes past the wood and the thickets to `q`.
fn sun_past(q: vec3f, fp: f32) -> f32 {
  let sun = look.sun.xyz;
  if (sun.y < -0.02) {
    return 1.0;
  }
  let up = normalize(vec3f(sun.x, max(sun.y, 0.03), sun.z));
  var open = 1.0;
  var on = 0.035;
  for (var k = 0; k < 9; k++) {
    let p = q + up * on;
    if (p.y > WOOD_TOP) {
      break;
    }
    let high = marsh_at(p.xz).w * (0.85 + 0.3 * noise(p.xz * 9.0));
    open = min(open, 1.0 - smoothstep(-0.01, 0.03 + 0.06 * on, high - p.y));
    on *= 1.6;
  }
  // The trees on the way to the sun: every square that a crown reaches into has its tree.
  on = 0.0;
  let ragged = 0.5 * (noise(q.xz * 75.0) - 0.5) + 0.4 * (noise(q.xz * 210.0) - 0.5);
  for (var k = 0; k < 12; k++) {
    let p = q + up * on;
    if (p.y > PLANTS_TOP) {
      break;
    }
    let c = vec2i(floor((p.xz + PLANTS_REACH) / PLANT_GRID));
    if (any(c < vec2i(0)) || any(c >= vec2i(PLANTS_SIDE))) {
      break;
    }
    let one = textureLoad(marsh_plants, c, 0);
    if (one.w < 0.0) {
      on += max(one.x - 0.7, 0.6) * PLANT_GRID / max(length(up.xz), 0.1);
      continue;
    }
    let off = q.xz - ((vec2f(c) + one.xy) * PLANT_GRID - PLANTS_REACH);
    let wide = one.z * 0.42;
    let to = vec3f(-off.x, 0.58 * one.z - q.y, -off.y);
    let by = length(to - up * max(dot(to, up), 0.0)) / wide;
    open = min(open, smoothstep(0.75, 1.05 + 2.0 * fp / wide, by + ragged));
    on += (0.9 + 0.12 * f32(k)) * PLANT_GRID / max(length(up.xz), 0.1);
  }
  return open;
}

// ---- The reeds

// What a point of a picture shows, in colour: leaves as the season has them, straw, and plumes.
fn reed_paint(look_at: vec4f, p: vec2f, up: f32, mace: f32) -> vec3f {
  // Broad patches of older, yellower growth and of fresh green, as from the air; and a finer unevenness.
  let broad = noise(p * 0.75 + 13.0) + 0.5 * (noise(p * 2.6 + 3.0) - 0.5);
  let old = smoothstep(0.3, 0.85, broad);
  let summer = mix(vec3f(0.205, 0.3, 0.105), vec3f(0.335, 0.36, 0.145), old);
  let fresh = mix(vec3f(0.3, 0.36, 0.12), vec3f(0.44, 0.39, 0.2), 0.45 + 0.4 * old);
  var leaf = mix(mix(summer, fresh, spring()), vec3f(0.5, 0.41, 0.19), 0.85 * autumn());
  leaf = mix(leaf, vec3f(0.215, 0.32, 0.12), mace * 0.7 * (1.0 - autumn()));
  let straw = mix(vec3f(0.55, 0.45, 0.27), vec3f(0.6, 0.485, 0.29), old) * (1.0 - 0.12 * winter());
  leaf = mix(leaf, straw, winter());
  let plumes = mix(vec3f(0.33, 0.285, 0.165), vec3f(0.46, 0.385, 0.285), max(winter(), 0.6 * autumn()));
  let c = mix(mix(leaf, straw, look_at.z), select(plumes, vec3f(0.2, 0.115, 0.06), mace > 0.5), look_at.y);
  return c * (0.34 + 1.4 * look_at.x) * (0.9 + 0.2 * noise(p * 7.0));
}

// Its light: dim and brown among the stems, full at the top; toward the sun the leaves glow through.
fn reed_lit(c: vec3f, p: vec2f, d: vec3f, up: f32, flat_: f32, by: f32, light: Lit) -> vec3f {
  let sun = look.sun.xyz;
  let v = clamp(up, 0.0, 1.05);
  let toward = max(dot(d, sun), 0.0);
  // (A low sun reaches only the tops; a high one far down.)
  let from_side = 0.5 * (1.0 - dot(normalize(d.xz + 1e-5), normalize(sun.xz + 1e-5)));
  // (`by`: how far within the stand it is; at its front the light comes in from aside.)
  let front = 1.0 - smoothstep(0.0, 0.02, by);
  let deep = mix(pow(v, 1.2 + 1.6 * (1.0 - clamp(sun.y, 0.0, 1.0))), 0.5 + 0.5 * v, front * from_side);
  let slant = 0.24 + 0.62 * max(sun.y, 0.0) + 0.3 * from_side * (1.0 - flat_) + 0.5 * toward * toward * toward;
  let ao = mix(mix(0.16, 0.42, front), 1.0, smoothstep(0.0, 1.0, v));
  let through = mix(vec3f(1.0), vec3f(1.12, 1.1, 0.72), toward * toward * (1.0 - winter()));
  let snowy = mix(c, LYING_SNOW, winter() * (0.04 + 0.5 * laden() + 0.35 * hoarfrost()) * smoothstep(0.6, 1.0, v));
  return snowy * (light.sun * slant * deep * through + light.sky * ao);
}

fn picture_layer(mace: f32) -> i32 {
  return select(select(0, 1, winter() > 0.5), 2, mace > 0.5);
}

struct Near {
  c: vec3f, // times how much of it covers what is behind
  cover: f32,
  t: f32, // where that passes half; below 0 where it never does
}

// The reeds near the eye. Three families of sheets stand in the ray's way: two upright, across one another,
// and one lying flat; each fades where it is seen edge on.
fn reeds_near(o: vec3f, d: vec3f, to_t: f32, pixel: f32) -> Near {
  var out = Near(vec3f(0.0), 0.0, -1.0);
  var end = min(to_t, FAR_REEDS);
  var t = 0.0;
  if (o.y > REEDS_TOP) {
    if (d.y >= -1e-4) {
      return out;
    }
    t = (REEDS_TOP - o.y) / d.y;
  } else if (d.y > 1e-4) {
    end = min(end, (REEDS_TOP - o.y) / d.y);
  }
  if (t >= end) {
    return out;
  }
  let flat_d = max(length(d.xz), 1e-4);
  // (In the sheets' own frame.)
  let e = vec3f(TURN.x * d.x + TURN.y * d.z, d.y, TURN.x * d.z - TURN.y * d.x);
  let s = vec3f(TURN.x * o.x + TURN.y * o.z, o.y, TURN.x * o.z - TURN.y * o.x);
  let gap = vec3f(SHEET_GAP, LAYER_GAP, SHEET_GAP);
  let ways = select(vec3f(-1.0), vec3f(1.0), e >= vec3f(0.0));
  let pace = gap / max(abs(e), vec3f(1e-5));
  var next = (floor((s + e * t) / gap * ways) + 1.0 - s / gap * ways) * pace;
  let faces = smoothstep(vec3f(0.2), vec3f(0.6), abs(e));
  let blown = vec2f(TURN.x * WIND.x + TURN.y * WIND.y, TURN.x * WIND.y - TURN.y * WIND.x);
  var light = Lit(vec3f(0.0), vec3f(0.0), 0.0);
  var is_lit = false;
  let clock = look.sky_horizon.w;
  let steps = i32(marsh.sheets);
  for (var i = 0; i < steps; i++) {
    let which = select(select(2, 1, next.y < next.z), select(2, 0, next.x < next.z), next.x < next.y);
    t = next[which];
    if (t >= end) {
      break;
    }
    let row = round((s[which] + e[which] * t) / gap[which]);
    next[which] += pace[which];
    let at = o + d * t;
    let m = marsh_at(at.xz);
    let by = grows(at.xz, m);
    if (by < -0.012) {
      // Over open water or meadow: on to where reeds may stand again.
      let on = t + (-by - 0.006) / flat_d;
      let skip = max(ceil((vec3f(on) - next) / pace), vec3f(0.0));
      next += skip * pace;
      continue;
    }
    let tall = reeds_tall(at.xz, m);
    if (at.y > 1.12 * tall) {
      if (d.y > 0.0) {
        break;
      }
      let on = t + 0.6 * (at.y - 1.12 * tall) / max(-d.y, 0.05);
      next += max(ceil((vec3f(on) - next) / pace), vec3f(0.0)) * pace;
      continue;
    }
    let q = s + e * t;
    let fp = t * pixel;
    let chance = fract(row * 0.618034 + f32(which) * 0.37);
    let mace = select(0.0, 1.0, mace_at(at.xz, m) > 0.1 + 0.8 * fract(chance * 3.3));
    // The wind: it leans them over, more in a gust, and they swing in it, each stand in its own time.
    let gust = gusts(at.xz);
    let swing = tall * (0.05 + 0.32 * gust + (0.02 + 0.08 * gust) * sin(clock * 1.7 + 34.0 * (at.x + 0.7 * at.z) + 3.0 * noise(at.xz * 60.0)));
    var uv: vec2f;
    var layer: i32;
    var up = at.y / tall;
    var cover = faces[which];
    if (which == 1) {
      // (Lying flat: only what of the leaves is about at that height.)
      uv = (q.xz - blown * swing * up * up) / vec2f(PICTURE, 0.5 * PICTURE) + vec2f(chance * 7.13, chance * 3.7);
      layer = select(3, 4, winter() > 0.5);
      cover *= smoothstep(1.04, 0.9, up + 0.25 * (noise(at.xz * 90.0) - 0.5)) * smoothstep(0.05, 0.3, up) * select(1.0, 0.6, mace > 0.5);
    } else {
      let along = select(q.x, q.z, which == 0);
      // (No two sheets are as tall all along, or their tops would lie in lines.)
      let own = tall * (0.82 + 0.36 * noise(vec2f(along * 42.0, row * 3.7)));
      up = at.y / own;
      if (up > 1.0) {
        continue;
      }
      let lean = select(blown.x, blown.y, which == 0) * swing * up * up;
      uv = vec2f((along - lean) / PICTURE + chance * 7.13, up + 0.12 * (swing / tall) * up);
      uv.y = clamp(uv.y, 0.002, 0.995);
      layer = picture_layer(mace);
    }
    let lod = log2(max(fp * PICTURE_POINTS, 0.6));
    let shown = textureSampleLevel(marsh_reeds, marsh_tiled, uv, layer, max(lod, 0.0));
    var a = shown.a;
    if (lod < 0.0) {
      a = clamp((a - 0.5) * 1.6 + 0.5, 0.0, 1.0);
    }
    // (Right before the eye they give way; far out they thin as the solid stand rises; and along their edge.)
    a *= cover * smoothstep(0.0035, 0.012, t) * (1.0 - smoothstep(NEAR_REEDS, FAR_REEDS, t)) * smoothstep(-0.006, 0.003, by);
    if (a < 0.004) {
      continue;
    }
    if (!is_lit) {
      is_lit = true;
      light = marsh_light(at.xz, fp, sun_past(at, fp));
    }
    let above = smoothstep(0.12, 0.45, -d.y) * smoothstep(0.02, 0.1, t);
    let tone = mix(1.0, (0.62 + 1.0 * tufts_at(at.xz, fp)) * (1.0 + 0.3 * (gust - 0.5)), above);
    let c = tone * reed_lit(reed_paint(shown, at.xz, up, mace), at.xz, d, up, select(0.0, 1.0, which == 1), by, light);
    out.c += (1.0 - out.cover) * a * c;
    out.cover += (1.0 - out.cover) * a;
    if (out.t < 0.0 && out.cover > 0.5) {
      out.t = t;
    }
    if (out.cover > 0.985) {
      break;
    }
  }
  if (is_lit) {
    out.c = filmed(out.c, light.day);
  }
  return out;
}

// ---- The land further off

// Where on the crowns' picture `p` is, pushed about so that it never shows as one repeated.
fn crowns_uv(p: vec2f) -> vec2f {
  return (p + 0.5 * vec2f(noise(p * 0.55 + 9.0), noise(p * 0.55 + 31.0))) / CROWN_TILE;
}
fn crowns_at(p: vec2f, fp: f32) -> vec4f {
  return textureSampleLevel(marsh_crowns, marsh_tiled, crowns_uv(p), max(log2(fp / CROWN_TILE * 512.0), 0.0));
}

struct Top {
  y: f32,
  wood: bool,
}
// From above the wood is closed: between its tall trees the crowns of the lesser ones are seen, not its floor. How much so, for the eye's height.
fn wood_closed() -> f32 {
  return (smoothstep(0.6, 2.0, look.eye_sea.z)) * (1.0 - winter()); // (bare trees show the snow under them)
}

// How high the reeds or the wood reach at `p`, as seen from `t` off.
fn stand_top(p: vec2f, m: vec4f, t: f32, fp: f32) -> Top {
  var high = 0.0;
  let risen = smoothstep(NEAR_REEDS, FAR_REEDS, t);
  if (risen > 0.0 && m.y > -0.03) {
    let by = grows(p, m);
    if (by > 0.0) {
      let ragged = 0.3 * (fine(noise(p * 95.0), 0.01, fp) - 0.5) + 0.2 * (fine(noise(p * 260.0), 0.004, fp) - 0.5);
      high = risen * reeds_tall(p, m) * (0.86 + ragged) * smoothstep(0.0, 0.006 + fp, by);
    }
  }
  let solid = max(smoothstep(WOOD_SOLID.x, WOOD_SOLID.y, t), 0.66 * wood_closed());
  if (m.w > 0.0 && solid > 0.0) {
    let crown = crowns_at(p, fp).x;
    let clumps = 0.022 * (fine(noise(p * 34.0), 0.03, fp) - 0.5) + 0.012 * (fine(noise(p * 105.0), 0.0095, fp) - 0.5);
    let wood = solid * m.w * (0.62 + 0.55 * crown + 4.0 * clumps * smoothstep(0.1, 0.5, crown));
    if (wood > high) {
      return Top(wood, true);
    }
  }
  return Top(high, false);
}

// How far along the ray it meets the reeds or the wood, or the ground or water between; -1 for neither.
fn marsh_ray(o: vec3f, d: vec3f, from_t: f32, to_t: f32, steps: i32, pixel: f32) -> f32 {
  var t = from_t;
  if (o.y > WOOD_TOP) {
    if (d.y >= -1e-5) {
      return -1.0;
    }
    t = max(t, (WOOD_TOP - o.y) / d.y);
  }
  var end = to_t;
  let down = select(1e9, -o.y / d.y, d.y < 0.0);
  if (d.y > 0.0) {
    end = min(end, (WOOD_TOP - o.y) / d.y);
  }
  let flat_d = max(length(d.xz), 1e-4);
  let solid_from = select(WOOD_SOLID.x, 0.0, wood_closed() > 0.0);
  var last = t;
  for (var i = 0; i < steps; i++) {
    if (t >= end) {
      return -1.0;
    }
    // (What stands right where it would come down counts too: from high up, one step goes clean over the reeds.)
    let landed = t >= down;
    t = min(t, down);
    let p = o + d * t;
    let fp = t * pixel;
    let m = marsh_at(p.xz);
    let top = stand_top(p.xz, m, t, fp);
    let over = p.y - top.y;
    if (landed && top.y < 0.001) {
      return down;
    }
    if (over <= 0.0 || landed) {
      // Back to just where it went in.
      var a = last;
      var b = t;
      for (var k = 0; k < 5; k++) {
        let mid = 0.5 * (a + b);
        let q = o + d * mid;
        if (q.y > stand_top(q.xz, marsh_at(q.xz), mid, fp).y) {
          a = mid;
        } else {
          b = mid;
        }
      }
      return b;
    }
    last = t;
    var on = max(over / (max(-d.y, 0.0) + 0.55 * flat_d), 0.0025 + 0.007 * t);
    if (m.w < 0.0 || t < solid_from) {
      // Clear of the wood: as far as it is off, or until down among the reeds.
      var clear = max(-m.w / flat_d, solid_from - t);
      if (p.y > REEDS_TOP) {
        clear = min(clear, select(1e9, (p.y - REEDS_TOP) / -d.y, d.y < 0.0));
      } else {
        clear = min(clear, (-min(m.y, m.x + 0.016) - 0.024) / flat_d);
      }
      on = max(on, clear + 0.001);
    }
    t += on;
  }
  return select(-1.0, min(t, down), d.y < 0.0);
}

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

// The trees that stand apart: as trees_ray() in canyon.wgsl.
fn trees_ray(o: vec3f, d: vec3f, to_t: f32, steps: i32) -> Plant {
  var out = Plant(false, to_t, vec3f(0.0, 1.0, 0.0), 1.0, 0.0, 0.0, 0, 0.0, 0.0);
  var t = 0.0;
  var end = min(to_t, PLANTS_FAR);
  if (o.y > PLANTS_TOP) {
    if (d.y > -1e-4) {
      return out;
    }
    t = (PLANTS_TOP - o.y) / d.y;
  } else if (d.y > 1e-4) {
    end = min(end, (PLANTS_TOP - o.y) / d.y);
  }
  let flat_d = max(length(d.xz), 1e-4);
  let w = d.xz / flat_d;
  let ahead = select(vec2f(-1.0), vec2f(1.0), d.xz >= vec2f(0.0));
  let slow = max(abs(d.xz), vec2f(1e-6)) / PLANT_GRID;
  for (var i = 0; i < steps && t < end; i++) {
    let q = (o.xz + d.xz * t + PLANTS_REACH) / PLANT_GRID;
    let c = vec2i(floor(q));
    if (any(c < vec2i(0)) || any(c >= vec2i(PLANTS_SIDE))) {
      break;
    }
    let one = textureLoad(marsh_plants, c, 0);
    let clear = select(0.0, one.x - 1.0, one.w < 0.0);
    let edge = select(q - vec2f(c) + clear, vec2f(c) + 1.0 + clear - q, ahead > vec2f(0.0)) / slow;
    t += max(min(edge.x, edge.y), 0.0) + 0.0004;
    if (one.w < 0.0) {
      continue;
    }
    let foot = (vec2f(c) + one.xy) * PLANT_GRID - PLANTS_REACH;
    let tall = one.z;
    let off = o.xz - foot;
    let chance = fract(one.w) / 0.96;
    var kind = i32(one.w);
    if (kind == 0 && winter() > 0.5 && fract(chance * 11.0) > 0.15) {
      kind = 3; // (only the oak's picture keeps its dead leaves, and few of them do)
    }
    if (abs(off.x * w.y - off.y * w.x) > 0.7 * tall) {
      continue;
    }
    let beside = max(-dot(off, w) / flat_d, 0.0);
    if (o.y + d.y * beside > tall * (1.2 + 0.7 * abs(d.y) / flat_d)) {
      continue;
    }
    let shrub = kind >= TREE_SHRUBS;
    let big = tall / select(1.6, 1.12, shrub);
    // (Willows are as wide as they are tall.)
    let wide = big * select(select(1.12, 1.3, kind == 2), 1.0, shrub) * (0.88 + 0.3 * fract(chance * 7.0));
    var best: ReliefHit;
    best.t = out.t;
    let stands = vec3f(foot.x, -0.02 * tall, foot.y);
    take_tree(&best, o, d, Standing(stands, big, 1.0, wide / big * select(1.0, -1.0, fract(chance * 5.0) < 0.5), 6.2831853 * fract(chance * 17.0), 0.0), kind, vec2f(0.0));
    if (best.found && !gives_way(o + d * best.t, stands, tall, 0.8 * wide)) {
      out = Plant(true, best.t, best.n, best.g.up, select(0.0, 1.0, best.g.mat == M_TRUNK), fract(best.g.id.y), kind, chance, clamp((o.y + d.y * best.t) / tall, 0.0, 1.0));
      break;
    }
  }
  return out;
}

// Leaves of a tree of `kind`; of the marsh's own two as by the hills' lakes, only lighter, for they are lit apart.
fn tree_leaves(kind: i32, chance: f32) -> vec3f {
  if (kind == 1) {
    return alder() * 1.55 * (0.88 + 0.24 * chance);
  }
  if (kind == 2) {
    return mix(willow() * 1.15, vec3f(0.3, 0.345, 0.2), 0.5 * chance * (1.0 - max(autumn(), winter()))); // (some are grey willows)
  }
  return turned_leaves(TREES * 1.3 * TREE_LEAVES[kind], kind, chance);
}

fn plant_colour(h: Plant, at: vec3f, d: vec3f, fp: f32) -> vec3f {
  let wood = h.bark > 0.5;
  var c = tree_leaves(h.kind, h.chance) * (0.75 + 0.5 * h.tint);
  // (Bare, a tree is all wood: its bark is on the thick of it, and the rest are twigs.)
  let bark = select(vec3f(0.24, 0.2, 0.155), vec3f(0.6, 0.58, 0.54), h.kind == 8);
  c = select(c, mix(bark, tree_leaves(select(h.kind, 3, h.kind == 0), h.chance), winter() * smoothstep(0.35, 0.7, h.tint)), wood);
  if (!wood) {
    let p = at * MARSH_METRES;
    let m = fp * MARSH_METRES;
    let spray = 0.5 * fine(noise(vec2f(p.x - 0.8 * p.z, p.y + 0.4 * p.z) * 2.3), 0.45, m) + 0.5 * fine(noise(vec2f(p.x + 0.7 * p.z, p.y - 0.5 * p.x) * 7.0), 0.14, m);
    c *= 0.72 + 0.9 * spray;
  }
  c = mix(c, LYING_SNOW, min(0.3 * winter() * smoothstep(0.35, 0.85, h.n.y) * (0.5 + 2.0 * laden()), 0.9));
  let sun = look.sun.xyz;
  let light = marsh_light(at.xz, fp, wood_past(at));
  let toward = max(dot(d, sun), 0.0);
  let slant = max(dot(h.n, sun), 0.0) + 0.35 * max(sun.y, 0.0) + select(0.16 + 0.5 * toward * toward, 0.3 * winter() * smoothstep(0.35, 0.7, h.tint), wood); // (the sun comes through leaves, and round twigs)
  let ao = mix(h.sky, 1.0, 0.3) * mix(0.55, 1.0, smoothstep(0.0, 0.45, h.up));
  return filmed(c * (light.sun * slant * (0.35 + 0.65 * h.sky) + light.sky * (0.6 + 0.4 * h.n.y) * sky_side(h.n, light.day) * ao + snow_light(h.n, light.day, 1.0) * 0.3 * ao), light.day);
}
// (Whether the wood is in a tree's sun: the tree must not shade itself.)
fn wood_past(at: vec3f) -> f32 {
  let sun = look.sun.xyz;
  let up = normalize(vec3f(sun.x, max(sun.y, 0.03), sun.z));
  var open = 1.0;
  var on = 0.12;
  for (var k = 0; k < 6; k++) {
    let p = at + up * on;
    if (p.y > WOOD_TOP) {
      break;
    }
    open = min(open, 1.0 - smoothstep(0.0, 0.08, marsh_at(p.xz).w - p.y));
    on *= 1.7;
  }
  return mix(open, 1.0, 0.45 * winter()); // (bare trees let much of it through)
}

// The wood from above and from the side: crowns of several kinds, each with its own green, in stands.
fn wood_colour(q: vec3f, d: vec3f, high: f32, fp: f32) -> vec3f {
  let crown = crowns_at(q.xz, fp);
  let stands = noise(q.xz * 0.23 + 17.0);
  let chance = fract(crown.y * 3.0);
  let pick = clamp(crown.y + 0.9 * (stands - 0.5), 0.0, 1.0);
  let one = select(select(select(select(6, 3, winter() > 0.5), 3, pick < 0.86), 0, pick < 0.62), select(8, 1, pick < 0.3), pick < 0.4);
  // (Bare, they are much alike, a grey-brown haze of twigs: only here and there an oak still has its leaves.)
  let mean = tree_leaves(select(0, 3, winter() > 0.5), 0.5) * 0.4 + tree_leaves(1, 0.5) * 0.35 + tree_leaves(8, 0.5) * 0.25;
  let apart = 1.0 - smoothstep(0.02, 0.08, fp);
  var c = mix(mean, tree_leaves(one, chance) * (0.8 + 0.4 * chance), apart * (1.0 - winter() * select(0.65, 0.8, one == 0)));
  c *= 0.84 + 0.32 * noise(q.xz * 0.9) + 0.3 * (stands - 0.5);
  // Boughs, sprays and leaves, each with its light top and the dark between.
  let k = q.xz + q.y * vec2f(0.7, -0.6);
  let boughs = fine(noise(k * 40.0 + 7.0), 0.025, fp);
  let sprays = fine(noise(k.yx * 125.0 + q.y * vec2f(60.0, 0.0)), 0.008, fp);
  let leaves = fine(noise(k * 400.0 - q.y * vec2f(0.0, 170.0)), 0.0025, fp);
  let leafy = 0.36 * boughs + 0.36 * sprays + 0.28 * leaves;
  c *= mix(vec3f(0.94, 0.86, 1.05), vec3f(1.0), 0.5) * mix(0.3 + 1.32 * smoothstep(0.22, 0.78, leafy), 0.75 + 0.95 * smoothstep(0.25, 0.75, 0.4 * sprays + 0.6 * leaves), winter());
  let slopes = (crown.zw * 2.0 - 1.0) * (1.0 - 0.55 * winter()) + 0.9 * (vec2f(boughs, sprays) - 0.5);
  let rim = marsh_at(q.xz);
  // (At the wood's edge its side faces out.)
  let e = 0.09;
  let out = -vec2f(max(marsh_at(q.xz + vec2f(e, 0.0)).w, 0.0) - max(marsh_at(q.xz - vec2f(e, 0.0)).w, 0.0), max(marsh_at(q.xz + vec2f(0.0, e)).w, 0.0) - max(marsh_at(q.xz - vec2f(0.0, e)).w, 0.0)) / (2.0 * e);
  let n = normalize(vec3f(slopes.x + out.x, 0.75, slopes.y + out.y));
  let up = clamp(crown.x, 0.0, 1.0);
  let low = max(smoothstep(0.0, 0.12, q.y), winter()); // (dark in under its edge, unless bare)
  c = mix(c, LYING_SNOW, min(0.35 * winter() * (0.4 + 2.0 * laden()), 0.9) * up);
  let light = marsh_light(q.xz, fp, 1.0);
  let sun = look.sun.xyz;
  let toward = max(dot(d, sun), 0.0);
  let slant = mix(max(dot(n, sun), 0.0) + 0.12 + 0.2 * toward * toward, 0.35 * max(dot(n, sun), 0.0) + 0.5 * max(sun.y, 0.0) + 0.22, winter()); // (twigs are lit all the way round)
  let ao = mix(mix(0.62, 0.8, winter()), mix(mix(0.3, 0.65, winter()), mix(1.0, 0.9, winter()), smoothstep(0.1, 0.75, up)), apart) * (0.35 + 0.65 * low);
  let past = max(smoothstep(-0.02, 0.05, high - 0.62 * max(rim.w, 0.0)), winter());
  return filmed(c * (light.sun * slant * ao * mix(0.5, 1.0, past) + light.sky * ao * (0.55 + 0.45 * n.y) * sky_side(n, light.day)), light.day);
}

// The reeds where they stand as one: seen from above their tops, and at the edge of a pool the front of the stand.
fn stand_colour(q: vec3f, d: vec3f, m: vec4f, t: f32, fp: f32) -> vec3f {
  let tall = max(reeds_tall(q.xz, m), 0.01);
  let up = clamp(q.y / (tall * max(smoothstep(NEAR_REEDS, FAR_REEDS, t), 0.2)), 0.0, 1.0);
  let mace = mace_at(q.xz, m);
  let lod = max(log2(fp * PICTURE_POINTS), 0.0);
  let along = dot(q.xz, vec2f(d.z, -d.x)) / max(length(d.xz), 1e-3);
  let front = 1.0 - smoothstep(0.55, 0.85, up);
  // (What little is seen between the leaves is the next ones': only the colour counts here.)
  let side = textureSampleLevel(marsh_reeds, marsh_tiled, vec2f(along / PICTURE, clamp(up, 0.03, 0.9)), picture_layer(mace), lod);
  let above = textureSampleLevel(marsh_reeds, marsh_tiled, q.xz / vec2f(PICTURE, 0.5 * PICTURE), select(3, 4, winter() > 0.5), lod);
  var shown = mix(above, side, front);
  // From aside the plumes stand out over the tops.
  shown.y = clamp(shown.y + 0.16 * (1.0 - front) * smoothstep(0.5, 0.05, abs(d.y)), 0.0, 1.0);
  var c = reed_paint(shown, q.xz, up, mace);
  // Its tufts; and the gusts, lighter where the leaves are laid over.
  let tufts = tufts_at(q.xz, fp);
  let streaks = fine(noise(vec2f(along * 420.0, 3.0)), 0.0024, fp) - 0.5;
  c *= mix(0.55 + 0.9 * tufts, 1.0 + 0.7 * streaks, front);
  let gust = fine(gusts(q.xz), 0.19, fp) - 0.5;
  c *= 1.0 + 0.34 * gust * (1.0 - front);
  let light = marsh_light(q.xz, fp, sun_past(q + vec3f(0.0, 0.004, 0.0), fp));
  return filmed(reed_lit(c, q.xz, d, mix(0.86 + 0.1 * tufts, up, front), 1.0 - front, 1.0 - front, light), light.day);
}

// Damp meadow, with sedge in tussocks; bare peat along the water; a dark litter under the reeds.
fn ground_colour(q: vec3f, d: vec3f, m: vec4f, fp: f32) -> vec3f {
  let p = q.xz;
  let n1 = noise(p * 2.7);
  let n2 = fine(noise(p * 17.0), 0.06, fp);
  let n3 = fine(noise(p * 110.0), 0.009, fp);
  let n4 = fine(noise(p * 520.0), 0.002, fp);
  var c = mix(vec3f(0.235, 0.3, 0.105), vec3f(0.35, 0.345, 0.155), smoothstep(0.25, 0.75, 0.6 * n1 + 0.4 * n2));
  c = mix(c, mix(vec3f(0.42, 0.33, 0.15), vec3f(0.44, 0.37, 0.24), winter()), 0.8 * max(autumn(), winter()));
  c *= 0.38 + 0.3 * n2 + 0.42 * n3 + 0.5 * n4;
  var up = 1.0;
  let near = smoothstep(0.0005, 0.00025, fp);
  if (near > 0.0) {
    let blade = blades(p, d, 0.0055, 0.00016, 0.0008, 9, 0.0);
    c = mix(c, c * select(0.45, 0.6 + 0.85 * blade.y, blade.w > 0.5) * (0.8 + 0.4 * blade.z), near);
  }
  let peat = mix(vec3f(0.13, 0.105, 0.065), vec3f(0.2, 0.165, 0.1), n3);
  c = mix(peat, c, smoothstep(0.001, 0.014, shore_at(p, m) + 0.012 * (n3 - 0.5)));
  let under = smoothstep(-0.01, 0.01, grows(p, m));
  c = mix(c, mix(vec3f(0.1, 0.08, 0.045), vec3f(0.24, 0.19, 0.11), n4), under);
  // The wood's floor: old leaves and moss, ferns in drifts, flecks of sun between the crowns.
  let wooded = smoothstep(-0.07, 0.03, m.w);
  let ferns = smoothstep(0.3, 0.6, 0.6 * n2 + 0.4 * n1) * (1.0 - winter());
  c = mix(c, mix(mix(vec3f(0.15, 0.105, 0.06), vec3f(0.27, 0.19, 0.11), n4), vec3f(0.14, 0.23, 0.07) * (0.35 + 0.7 * n3 + 0.6 * n4), 0.85 * ferns), wooded);
  c = lay_snow(c, p * MARSH_METRES * 0.02, fp, 0.6 * (1.0 - under));
  up = mix(1.0, 0.2, under);
  let flecks = smoothstep(0.52, 0.72, 0.5 * noise(p * 30.0) + 0.5 * noise(p * 88.0)) * 0.55 * (1.0 - winter()) + winter() * (0.35 + 0.4 * smoothstep(0.4, 0.6, 0.5 * noise(p * 30.0) + 0.5 * noise(p * 88.0)));
  let light = marsh_light(p, fp, mix(sun_past(q, fp), flecks, wooded));
  return filmed(rained_on(c, p, fp) * (light.sun * (max(look.sun.y, 0.0) + 0.06) * up + light.sky * mix(1.0, 0.35, max(under, mix(0.8, 0.45, winter()) * wooded * (1.0 - 0.6 * smoothstep(0.3, 0.9, -d.y))))), light.day); // (from above, the bushes under the trees are seen, in more light)
}

// Leaves of water lilies: x: how much of them, y: how light, z: 1 on a flower.
fn lilies(p: vec2f, m: vec4f, fp: f32) -> vec3f {
  let much = smoothstep(-0.2, -0.05, m.x) * smoothstep(-0.004, -0.02, m.x) * smoothstep(0.52, 0.64, noise(p * 3.1 + 27.0) + 0.3 * (noise(p * 13.0) - 0.5)) * (1.0 - winter()) * (1.0 - 0.6 * spring());
  if (much <= 0.0) {
    return vec3f(0.0);
  }
  var got = vec3f(0.0);
  let grid = 0.0027;
  let near = smoothstep(0.0016, 0.0008, fp);
  if (near > 0.0) {
    let g = p / grid;
    let c0 = floor(g - 0.5);
    for (var k = 0; k < 4; k++) {
      let c = c0 + vec2f(f32(k & 1), f32(k >> 1));
      let chance = ihash(c, 311u);
      if (chance > 0.35 + 0.65 * much) {
        continue;
      }
      let a = fract(chance * 57.0);
      let b = fract(chance * 131.0);
      let off = g - c - vec2f(0.25 + 0.5 * a, 0.25 + 0.5 * b);
      let r = length(off) / (0.36 + 0.2 * fract(chance * 23.0));
      let way = atan2(off.y, off.x) / 6.2831853 + 0.5;
      let slit = abs(fract(way + a) - 0.5) * r;
      if (b < 0.035) {
        // A flower beside its leaf: petals in a star about a yellow heart.
        let to = off - vec2f(0.12, 0.05);
        let out_ = length(to);
        let round_ = atan2(to.y, to.x);
        if (out_ < 0.105 + 0.03 * cos(round_ * 9.0)) {
          got = vec3f(1.0, 0.78 + 1.6 * out_ + 0.1 * cos(round_ * 9.0), select(1.0, 2.0, out_ < 0.035));
          break;
        }
      }
      // (The slit narrows to the middle, and is a sliver.)
      if (r < 1.0 + 0.03 * cos(way * 44.0 + a * 9.0) && (slit > 0.018 * r + 0.004 || r < 0.12)) {
        got = vec3f(1.0, 0.8 + 0.4 * a + 0.1 * cos(way * 60.0) * r - 0.12 * smoothstep(0.85, 1.0, r), 0.0);
      }
    }
  }
  return mix(vec3f(0.62 * much, 0.95, 0.02), got, near);
}

fn water_colour(q: vec3f, d: vec3f, m: vec4f, fp: f32, t: f32) -> vec3f {
  let day = full_day();
  let waves = lake_ripples(q.xz, fp, t);
  // Finer ripples yet, near by; in the lee of the reeds the water lies still.
  let clock = look.ray_y.w;
  let calm = 0.2 + 0.8 * smoothstep(0.0, 0.35, -m.x);
  let shows = 1.0 - smoothstep(0.0012, 0.004, fp);
  var slope = waves.xy * calm;
  if (shows > 0.0) {
    slope += shows * calm * (noise_slope(q.xz * 85.0 - WIND * clock * 1.3).yz * 0.022 + noise_slope(q.zx * 210.0 + clock * vec2f(1.1, -1.9)).zy * 0.014);
  }
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let r = reflect(d, n);
  let back = normalize(vec3f(r.x, max(r.y, 0.012), r.z));
  var mirrored = eased(open_sky(back, false));
  let smear = 0.045 + 0.35 * length(slope) + 0.5 * sqrt(waves.z) + 0.05 * smoothstep(0.004, 0.04, fp);
  // What stands on the shore behind, upside down in it.
  var on = 0.006 + 0.3 * fp;
  let flat_d = max(length(back.xz), 0.02);
  for (var k = 0; k < 16; k++) {
    let p = q.xz + back.xz * on;
    let s = marsh_at(p);
    let by = grows(p, s);
    let tall = select(0.0, reeds_tall(p, s), by > 0.0);
    let high = max(tall, s.w * 0.95);
    if (high > 0.0) {
      let hides = smoothstep(-smear, smear, high / on - back.y);
      if (hides > 0.02) {
        let light = marsh_light(p, fp + 0.01, 1.0);
        var c: vec3f;
        if (tall >= s.w) {
          let up = clamp(on * back.y / tall, 0.0, 1.0);
          let along = dot(p, vec2f(back.z, -back.x)) / flat_d;
          let seen = textureSampleLevel(marsh_reeds, marsh_tiled, vec2f(along / PICTURE, clamp(up, 0.03, 0.9)), picture_layer(mace_at(p, s)), max(log2((fp + 0.0006) * PICTURE_POINTS), 0.0));
          c = reed_lit(reed_paint(seen, p, up, 0.0), p, back, up, 0.0, 0.0, light);
        } else {
          c = mix(tree_leaves(0, 0.5), tree_leaves(1, 0.5), noise(p * 7.0)) * (light.sun * 0.35 + light.sky * 0.6) * (0.7 + 0.5 * noise(p * 19.0 + on * back.y * 40.0));
        }
        mirrored = mix(mirrored, filmed(c, light.day), hides);
        break;
      }
    }
    on = max(on * 1.36, on + 0.7 * min(-by, max(-s.w, 0.0)) / flat_d);
    if (on * back.y > WOOD_TOP) {
      break;
    }
  }
  let tree = trees_ray(q + vec3f(0.0, 0.002, 0.0), back, min(on, 3.0), 20);
  if (tree.found) {
    let light = marsh_light(q.xz, fp + 0.01, 1.0);
    mirrored = filmed(tree_leaves(tree.kind, tree.chance) * (0.75 + 0.5 * tree.tint) * (light.sun * 0.4 * (0.4 + 0.6 * tree.sky) + light.sky * 0.75), light.day);
  }
  // The water itself is brown with peat, the bottom showing through by the shore.
  let bottom = mix(vec3f(0.17, 0.135, 0.075), vec3f(0.1, 0.095, 0.045), fine(noise(q.xz * 60.0), 0.017, fp));
  var body = mix(bottom, vec3f(0.115, 0.13, 0.095), smoothstep(-0.005, 0.11, -shore_at(q.xz, m) + 0.03 * (noise(q.xz * 22.0) - 0.5)));
  let light = marsh_light(q.xz, fp, sun_past(q, fp));
  body *= light.sun * (0.1 + 0.8 * max(look.sun.y, 0.0)) + light.sky * 0.8;
  let fresnel = 0.1 + 0.9 * pow(1.0 - clamp(-dot(n, d), 0.0, 1.0), 5.0);
  // (Seen flat from far off, waves turn their faces to the eye, and less is mirrored.)
  var c = mix(filmed(body, day), mirrored, min(fresnel, 0.86));
  c += lake_glints(d, vec3f(slope, waves.z * calm), light_open(light));
  let pads = lilies(q.xz, m, fp);
  if (pads.x > 0.0) {
    let leaf = mix(mix(vec3f(0.15, 0.24, 0.075), vec3f(0.27, 0.25, 0.09), 0.3 * noise(q.xz * 150.0) + 0.6 * autumn()), mix(vec3f(0.85, 0.83, 0.76), vec3f(0.85, 0.62, 0.12), clamp(pads.z - 1.0, 0.0, 1.0)), min(pads.z, 1.0)) * pads.y;
    let shine = 0.1 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 3.0);
    let pad = filmed(leaf * (light.sun * (max(look.sun.y, 0.0) * 0.9 + 0.08) + light.sky * 0.85), day);
    c = mix(c, mix(pad, eased(open_sky(back, false)), shine), pads.x);
  }
  return c;
}
fn light_open(light: Lit) -> f32 {
  let all = land_light(light.day);
  return clamp(dot(light.sun, vec3f(1.0)) / max(dot(all, vec3f(1.0)), 1e-4), 0.0, 1.0);
}

// ---- Beyond the map: wood without end, and wooded rises on the skyline.
fn far_wood(o: vec3f, d: vec3f) -> vec4f {
  let flat_d = max(length(d.xz), 1e-4);
  let a = atan2(d.z, d.x);
  let down = select(1e9, (0.17 - o.y) / d.y, d.y < 0.0);
  // (Round the back of the compass the noise must close up: it is read on a ring.)
  let ring = d.xz / flat_d;
  for (var k = 0; k < 3; k++) {
    let t = RANKS[k] / flat_d;
    if (down < t) {
      break;
    }
    let seed = f32(k) * 41.0;
    let broad = noise(ring * (2.6 + f32(k)) + seed + 50.0) + 0.35 * (noise(ring * 9.0 + seed + 80.0) - 0.5);
    let crowns = 0.1 * (noise(vec2f(a * RANKS[k] * 5.0, seed)) - 0.5) + 0.12 * (noise(vec2f(a * RANKS[k] * 1.7, seed + 9.0)) - 0.5);
    let tall = array<f32, 3>(0.55, 1.5, 3.2)[k] * smoothstep(0.25, 0.9, broad) + 0.24 + crowns;
    let y = o.y + d.y * t;
    if (y < tall) {
      let light = marsh_light(o.xz + d.xz * 30.0, 1.0, 1.0);
      let tone = 0.8 + 0.4 * noise(vec2f(a * RANKS[k] * 2.6, y * 7.0 + seed));
      let c = mix(tree_leaves(0, 0.5), tree_leaves(6, 0.5), 0.35) * tone * (light.sun * (0.25 + 0.5 * max(look.sun.y, 0.0)) + light.sky * 0.7);
      return vec4f(filmed(c, light.day), t);
    }
  }
  if (down < 420.0) {
    let q = o + d * down;
    return vec4f(wood_colour(vec3f(q.x, 0.2, q.z), d, 1.0, down * PIXEL_ANGLE), down);
  }
  return vec4f(0.0, 0.0, 0.0, -1.0);
}

struct MarshOut {
  @location(0) colour: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment
fn fs_marsh(in: SkyOut) -> MarshOut {
  twiggy = true;
  let ndc = in.ndc + look.aside.xy; // (each frame a little to one side, see steady.wgsl)
  let d = normalize(look.ray_x.xyz * ndc.x + look.ray_y.xyz * ndc.y + look.ahead.xyz);
  let pixel = PIXEL_ANGLE;
  let eye = vec3f(look.eye_sea.x, look.eye_sea.z, look.eye_sea.y);
  var out: MarshOut;
  out.depth = 1.0;
  let edge = (MARSH_HALF - 1.0 + select(vec2f(-1.0), vec2f(1.0), d.xz > vec2f(0.0)) * -eye.xz) / max(abs(d.xz), vec2f(1e-5));
  let rim = max(min(edge.x, edge.y), 0.0);
  var t = marsh_ray(eye, d, 0.002, rim, i32(marsh.steps), pixel);
  let plant = trees_ray(eye, d, select(rim, t, t > 0.0), 170);
  if (plant.found) {
    t = plant.t;
  }
  var beyond = vec4f(0.0, 0.0, 0.0, -1.0);
  if (t < 0.0 && d.y < 0.12) {
    beyond = far_wood(eye, d);
    t = beyond.w;
  }
  let near = reeds_near(eye, d, select(1e9, t, t > 0.0), pixel);
  let low = normalize(vec3f(d.x, 0.003, d.z));
  var c: vec3f;
  var stands = plant.found; // whether it stands up, for birds behind it
  if (t > 0.0) {
    let fp = t * pixel;
    let q = eye + d * t;
    if (near.cover > 0.98) {
      c = vec3f(0.0);
    } else if (beyond.w > 0.0) {
      c = beyond.rgb;
    } else if (plant.found) {
      c = plant_colour(plant, q, d, fp);
      // Its twigs finer than a pixel, a bare crown is a haze of them with the light through it, not solid bark.
      let hazy = winter() * smoothstep(0.0015, 0.006, fp) * select(0.78, 0.3, plant.kind == 0) * (0.75 + 0.25 * plant.up);
      if (hazy > 0.0) {
        c = mix(c, wood_colour(vec3f(q.x, 0.2, q.z), d, 1.0, fp) * (0.85 + 0.3 * plant.tint), hazy);
      }
    } else {
      let m = marsh_at(q.xz);
      if (q.y > 0.0006) {
        let top = stand_top(q.xz, m, t, fp);
        stands = top.y > 0.004;
        if (top.wood) {
          c = wood_colour(q, d, q.y, fp);
        } else {
          c = stand_colour(q, d, m, t, fp);
        }
      } else if (shore_at(q.xz, m) < 0.0) {
        c = water_colour(vec3f(q.x, 0.0, q.z), d, m, fp, t);
      } else {
        c = ground_colour(q, d, m, fp);
        // The bare wood closes up with distance, one tree behind another, until it is one surface.
        let twigs = winter() * smoothstep(-0.05, 0.1, m.w) * mix(0.45 * smoothstep(0.6, 2.0, eye.y), 1.0, smoothstep(5.0, WOOD_SOLID.x + 1.0, t));
        if (twigs > 0.0) {
          c = mix(c, wood_colour(vec3f(q.x, 0.2, q.z), d, 1.0, fp), twigs);
        }
      }
    }
    let lost = 1.0 - exp(-t * MARSH_METRES / marsh.haze);
    c = mix(c, eased(open_sky(low, false)), lost);
    if (d.y > 0.0 && lost > 0.8) {
      c = mix(c, eased(with_cumuli(clouds_over(open_sky(d, true), d), d)), smoothstep(0.8, 0.99, lost));
    }
  } else {
    c = eased(with_cumuli(clouds_over(open_sky(d, true), d), d));
  }
  c = c * (1.0 - near.cover) + near.c;
  // (The depth is only for the birds, see stands.ts: of what stands up. Water and ground would cut into those sitting on them.)
  if (near.t > 0.0) {
    t = near.t;
    stands = true;
  }
  if (t > 0.0 && stands) {
    let deep = dot(d, look.ahead.xyz) * t * MARSH_METRES;
    out.depth = clamp((deep * 1.000004 - marsh.near) / max(deep, 1e-3), 0.0, 0.9999999);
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
