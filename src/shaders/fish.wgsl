// What shows on the lake to a fish hunter (fish.ts), after common.wgsl: flat
// shapes on the water, over the picture of the land and under the birds.

// The start of Look (birds.wgsl): all that is read here.
struct FishLook {
  sky_top: vec4f,
  sky_horizon: vec4f,
  bird: vec4f,
  sun: vec4f,
  light: vec4f,
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(2) var<uniform> look: FishLook;

struct FishOut {
  @builtin(position) pos: vec4f,
  @location(0) at: vec3f,
  @location(1) uv: vec2f,
  @location(2) more: vec3f, // which shape, how plain, and where its tail is
}

@vertex
fn vs_fish(@location(0) at: vec3f, @location(1) uv: vec2f, @location(2) more: vec3f) -> FishOut {
  var out: FishOut;
  out.pos = p.view_proj * vec4f(at, 1.0);
  out.at = at;
  out.uv = uv;
  out.more = more;
  return out;
}

// The fish, their shapes and colours taken from photographs of roach and pike
// (and drawn a little broader than they are). They are measured in the fish's
// own lengths: `t` from its snout, 0, to the end of its tail, 1, and `y` out
// from its middle line (from above) or up from it (from the side).

fn oval(at: vec2f, centre: vec2f, radii: vec2f, slant: f32, soft: f32) -> f32 {
  let d = at - centre;
  let c = cos(slant);
  let s = sin(slant);
  let q = vec2f(d.x * c + d.y * s, d.y * c - d.x * s) / radii;
  let edge = soft / min(radii.x, radii.y);
  return 1.0 - smoothstep(1.0 - edge, 1.0 + edge, length(q));
}

fn filled(half: f32, off: f32, soft: f32) -> f32 {
  return 1.0 - smoothstep(half - soft, half + soft, off);
}

// The forked tail: from the wrist of it out to its two points.
fn tail_fin(t: f32, off: f32, begins: f32, wrist: f32, spread: f32, soft: f32) -> f32 {
  let k = clamp((t - begins) / (1.0 - begins), 0.0, 1.0);
  let outer = mix(wrist, spread, k);
  let inner = spread * 0.85 * smoothstep(0.35, 1.0, k);
  return filled(outer, off, soft) * smoothstep(inner - soft, inner + soft, off + 0.001) * step(begins, t) * step(t, 1.0);
}

struct Painted {
  colour: vec3f,
  much: f32,
}

// Seen from above: a roach a slim dark spindle, its fins hardly showing; a
// pike long and narrow, its snout like a duck's bill, its eyes standing out on
// top, its paired fins held out, olive with pale wavy bars.
fn fish_above(t: f32, across: f32, pike: bool, swing: f32, soft: f32) -> Painted {
  // Swimming, its hinder part sweeps from side to side.
  let y = across - select(0.05, 0.015, pike) * sin(swing + t * 4.0) * t * t;
  let off = abs(y);
  var half: f32;
  if (pike) {
    half = 0.065 * smoothstep(-0.05, 0.36, t) * (1.0 - 0.72 * smoothstep(0.58, 0.9, t));
    half = max(half, 0.022 * filled(0.12, abs(t - 0.1), 0.04)); // its flat snout
  } else {
    half = 0.085 * pow(max(sin(3.14159 * clamp(t * 0.93 + 0.035, 0.0, 1.0)), 0.0), 0.75) * (1.0 - 0.7 * smoothstep(0.55, 0.82, t));
  }
  half *= sqrt(clamp(t / 0.05, 0.0, 1.0)); // a rounded snout
  let body = filled(half, off, soft) * smoothstep(-soft, soft, t) * step(t, 0.9);
  let side = vec2f(t, off);
  var fins: f32;
  if (pike) {
    fins = max(oval(side, vec2f(0.31, 0.078), vec2f(0.055, 0.02), 0.6, soft), oval(side, vec2f(0.59, 0.066), vec2f(0.05, 0.018), 0.55, soft));
    fins = max(fins, oval(side, vec2f(0.79, 0.038), vec2f(0.06, 0.02), 0.3, soft));
  } else {
    fins = 0.6 * oval(side, vec2f(0.3, 0.09), vec2f(0.05, 0.014), 0.55, soft);
  }
  let tail = tail_fin(t, off, 0.84, select(0.018, 0.022, pike), select(0.07, 0.085, pike), soft);
  var colour = vec3f(0.085, 0.1, 0.075);
  if (pike) {
    let wave = sin(t * 62.0 + 1.6 * sin(y * 90.0) + y * 30.0);
    colour = mix(vec3f(0.13, 0.16, 0.055), vec3f(0.42, 0.43, 0.2), smoothstep(0.35, 0.85, wave) * smoothstep(0.2, 0.3, t) * smoothstep(0.012, 0.03, off));
    // The eyes, bulging at the sides of its head.
    colour = mix(colour, vec3f(0.5, 0.42, 0.14), oval(side, vec2f(0.15, 0.033), vec2f(0.017, 0.015), 0.0, soft));
    colour = mix(colour, vec3f(0.01), oval(side, vec2f(0.15, 0.036), vec2f(0.008, 0.008), 0.0, soft));
  } else {
    // A ridge of darker back, the flanks just showing paler.
    colour = mix(colour, vec3f(0.19, 0.21, 0.19), smoothstep(0.45, 1.0, off / max(half, 1e-4)));
  }
  let thin = max(fins, tail);
  colour = mix(colour, select(vec3f(0.11, 0.1, 0.07), vec3f(0.3, 0.2, 0.07), pike), (1.0 - body) * thin);
  return Painted(colour, max(body, 0.7 * thin));
}

// From the side, as it hangs from the hunter's feet: a roach deep and silver,
// its back dark, its eye and lower fins red; a pike long, dark olive above with
// rows of pale bean-shaped spots, creamy beneath, its back fin far back.
fn fish_side(t: f32, up: f32, pike: bool, swing: f32, soft: f32) -> Painted {
  let y = up - 0.025 * sin(swing + t * 3.0) * t * t;
  var top: f32;
  var bottom: f32;
  if (pike) {
    let swell = smoothstep(-0.1, 0.34, t) * (1.0 - 0.66 * smoothstep(0.66, 0.9, t));
    top = 0.075 * swell;
    bottom = 0.085 * swell;
  } else {
    let swell = pow(max(sin(3.14159 * clamp(t * 0.95 + 0.025, 0.0, 1.0)), 0.0), 0.7) * (1.0 - 0.6 * smoothstep(0.6, 0.83, t));
    top = 0.14 * swell;
    bottom = 0.13 * swell;
  }
  let half = select(bottom, top, y > 0.0) * sqrt(clamp(t / 0.05, 0.0, 1.0));
  let body = filled(half, abs(y), soft) * smoothstep(-soft, soft, t) * step(t, 0.9);
  let at = vec2f(t, y);
  let tail = tail_fin(t, abs(y), 0.82, 0.03, select(0.13, 0.11, pike), soft);
  var back_fin: f32;
  var low_fins: f32;
  if (pike) {
    back_fin = oval(at, vec2f(0.77, 0.062), vec2f(0.075, 0.042), -0.25, soft);
    low_fins = max(oval(at, vec2f(0.78, -0.066), vec2f(0.065, 0.038), 0.25, soft), oval(at, vec2f(0.57, -0.092), vec2f(0.05, 0.022), 0.45, soft));
    low_fins = max(low_fins, oval(at, vec2f(0.31, -0.088), vec2f(0.05, 0.02), 0.45, soft));
  } else {
    back_fin = oval(at, vec2f(0.5, 0.145), vec2f(0.075, 0.05), -0.45, soft);
    low_fins = max(oval(at, vec2f(0.48, -0.14), vec2f(0.055, 0.034), 0.5, soft), oval(at, vec2f(0.68, -0.098), vec2f(0.065, 0.038), 0.35, soft));
  }
  let level = y / max(half, 1e-4); // -1 its belly, 1 its back
  var colour: vec3f;
  var fin: vec3f;
  if (pike) {
    colour = mix(vec3f(0.78, 0.74, 0.55), vec3f(0.24, 0.29, 0.11), smoothstep(-0.65, -0.2, level));
    colour = mix(colour, vec3f(0.08, 0.11, 0.045), smoothstep(0.2, 0.8, level));
    let cell = vec2f(t * 24.0 + 0.5 * floor(y * 42.0), y * 42.0);
    let spot = 1.0 - smoothstep(0.25, 0.42, length((fract(cell) - 0.5) * vec2f(0.8, 1.2)));
    colour = mix(colour, vec3f(0.66, 0.68, 0.38), spot * step(0.22, t) * step(-0.45, level) * step(level, 0.75));
    fin = mix(vec3f(0.42, 0.3, 0.1), vec3f(0.09, 0.07, 0.04), smoothstep(0.3, 0.8, sin(t * 210.0 + y * 90.0)));
  } else {
    colour = mix(vec3f(0.6, 0.62, 0.62), vec3f(0.12, 0.17, 0.15), smoothstep(0.25, 0.75, level));
    colour *= 0.96 + 0.04 * sin(t * 190.0) * sin(y * 190.0);
    fin = vec3f(0.3, 0.2, 0.14);
  }
  let low = select(vec3f(0.85, 0.22, 0.06), fin, pike);
  var paint = fin;
  paint = mix(paint, low, low_fins);
  colour = mix(paint, colour, body);
  // Its gill cover and eye.
  colour *= 1.0 - 0.35 * body * filled(0.006, abs(t - 0.23 + 1.4 * y * y), soft);
  let eye = vec2f(select(0.09, 0.13, pike), select(0.02, 0.032, pike));
  colour = mix(colour, select(vec3f(0.8, 0.2, 0.05), vec3f(0.8, 0.66, 0.15), pike), oval(at, eye, vec2f(0.022, 0.022), 0.0, soft));
  colour = mix(colour, vec3f(0.01), oval(at, eye, vec2f(0.011, 0.011), 0.0, soft));
  return Painted(colour, max(body, max(tail, max(back_fin, low_fins))));
}

fn speck(cell: vec2f) -> f32 {
  let q = fract(cell * vec2f(0.1031, 0.1137));
  let w = q + dot(q, q.yx + 33.33);
  return fract((w.x + w.y) * w.x * 7.13);
}

fn mottle(at: vec2f) -> f32 {
  let cell = floor(at);
  let f = fract(at);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(speck(cell), speck(cell + vec2f(1.0, 0.0)), w.x), mix(speck(cell + vec2f(0.0, 1.0)), speck(cell + 1.0), w.x), w.y);
}

// What still water shows, its surface leaning by `lean`: the sky, more of it the lower one looks, over the dark below.
fn still_water(v: vec3f, lean: vec2f, light: vec3f) -> vec3f {
  let n = normalize(vec3f(-lean.x, 1.0, -lean.y));
  let facing = clamp(dot(n, v), 0.0, 1.0);
  let to = reflect(-v, n);
  let mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
  let seen = mix(look.sky_horizon.rgb, look.sky_top.rgb, smoothstep(0.0, 0.7, to.y));
  let sun = pow(max(dot(to, normalize(look.sun.xyz)), 0.0), 180.0) * look.light.w;
  return mix(vec3f(0.02, 0.05, 0.045) * light, seen, mirror) + look.light.rgb * sun * 0.8;
}

// Waves on deep water from a splash `size` metres wide, `age` seconds ago: the
// long ones run ahead of the short, so there are ever more of them, closer
// together inward. They show by how they lean: the far side of each takes the
// low bright sky, the near side the dark of the water.
fn waves_out(at: vec2f, size: f32, age: f32, v: vec3f, sky: vec3f, light: vec3f, haze: f32) -> vec4f {
  let r = max(length(at), 0.02);
  // (Bent a little by what other waves there are.)
  let bent = r * (1.0 + 0.05 * (mottle(at * 1.3 / sqrt(size) + 7.0) - 0.5));
  let k = 2.45 * age * age / (bent * bent);
  let ks = k * size;
  let fine = 1.0 - smoothstep(0.8, 2.2, k * max(fwidth(r), 1e-4)); // (too fine for the picture)
  let lasts = 3.0 + 4.0 * sqrt(size);
  let much = ks * ks * exp(2.0 - ks) * 0.25 * pow(size / (size + r), 0.6) * fine;
  let fades = smoothstep(0.0, 0.15, age) * pow(clamp(1.0 - age / lasts, 0.0, 1.0), 1.3);
  let uneven = 0.55 + 0.9 * mottle(at / (size + 0.25 * r) + 3.0);
  let lean = 0.42 * much * fades * uneven * cos(k * bent);
  let change = 1.5 * (still_water(v, at / r * lean, light) - still_water(v, vec2f(0.0), light));
  let more = dot(change, vec3f(0.3, 0.5, 0.2));
  let bright = max(dot(sky, vec3f(0.3, 0.5, 0.2)), 0.05);
  let rim = 1.0 - haze;
  if (more > 0.0) {
    return vec4f(mix(sky, light, 0.4), clamp(more / bright, 0.0, 0.75) * rim);
  }
  return vec4f(vec3f(0.02, 0.05, 0.045) * light, clamp(-1.1 * more / bright, 0.0, 0.4) * rim);
}

// Foam: closed at first, then torn into a net that thins till it is gone. `gone` from 0 to 1.
fn foam_left(at: vec2f, size: f32, gone: f32) -> f32 {
  let r = length(at) / (size * (0.55 + 0.75 * sqrt(gone)));
  // Bubbles of a few centimetres, bunched, however wide the whole.
  let warp = vec2f(mottle(at * 7.0), mottle(at * 7.0 + 31.0)) - 0.5;
  let q = at * 17.0 + 3.0 * warp;
  let turned = vec2f(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y);
  let net = 1.0 - abs(2.0 * mottle(q) - 1.0); // thin lines about its cells
  let finer = 1.0 - abs(2.0 * mottle(turned * 2.3 + 5.0) - 1.0);
  let grain = 0.38 * net + 0.3 * finer + 0.2 * mottle(turned * 5.0) + 0.12 * mottle(at * 4.0 / sqrt(size) + 19.0);
  let edge = 1.0 - smoothstep(0.35, 1.1, r + 0.7 * (mottle(at * 3.0 + 11.0) - 0.5));
  let least = mix(0.3, 0.78, smoothstep(0.0, 0.8, gone));
  return smoothstep(least, least + 0.3, grain * (0.55 + 0.45 * edge)) * edge * 0.85 * pow(1.0 - gone, 0.7);
}

@fragment
fn fs_fish(in: FishOut) -> @location(0) vec4f {
  let kind = i32(in.more.x + 0.5);
  let t = 0.5 - 0.5 * in.uv.x; // along a fish, from its snout
  let along = max(0.5 * fwidth(in.uv.x), 0.004); // and a pixel, in its lengths
  let r = length(in.uv);
  let round_soft = max(fwidth(r), 0.02);
  let sky = mix(look.sky_horizon.rgb, look.sky_top.rgb, 0.6);
  let light = sky * 0.55 + look.light.rgb * 0.6 * look.light.w;
  // Low to the water, and toward the sun's glint, the surface hides what is in it.
  let v = normalize(p.eye - in.at);
  let mirrored = vec3f(-v.x, v.y, -v.z);
  let glint = pow(max(dot(mirrored, normalize(look.sun.xyz)), 0.0), 30.0);
  let fresnel = pow(1.0 - clamp(v.y, 0.0, 1.0), 4.0);
  let through = 1.0 - clamp(1.1 * fresnel + glint, 0.0, 0.92);
  let haze = p.fog * smoothstep(p.fog_start, p.fog_end, distance(in.at, p.eye));
  var colour = vec3f(0.015, 0.045, 0.04);
  var much = 0.0;
  switch kind {
    case 0, 1: { // a roach seen in the water, a pike
      let fish = fish_above(t, in.uv.y * 0.25, kind == 1, in.more.z, along);
      colour = fish.colour * light;
      much = fish.much * through;
    }
    case 2: { // the flash of a silver flank as it turns
      colour = light * 1.25;
      much = smoothstep(1.0, 0.0, length(in.uv * vec2f(1.0, 2.2))) * (1.0 - 0.6 * fresnel);
    }
    case 3: { // the waves running out from a splash
      return waves_out(in.uv, in.more.y, in.more.z, v, sky, light, haze);
    }
    case 4: { // the white water it leaves
      colour = light * 1.15;
      much = foam_left(in.uv, in.more.y, in.more.z);
      return vec4f(colour, much * (1.0 - haze));
    }
    case 5: { // the hunter's shadow: body and spread wings
      let wing = smoothstep(1.0, 0.7, length(vec2f((in.uv.x - 0.05 + 0.25 * in.uv.y * in.uv.y) / 0.24, in.uv.y)));
      let body = smoothstep(1.0, 0.7, length(in.uv / vec2f(0.55, 0.14)));
      much = max(wing, body) * 0.75;
    }
    case 6: { // where the plunge is headed
      colour = vec3f(1.0, 0.85, 0.3);
      much = (1.0 - smoothstep(0.03, 0.08 + 1.5 * round_soft, abs(r - 0.85))) * 0.8;
    }
    case 7, 8: { // the fish in its feet, from the side
      let fish = fish_side(t, in.uv.y * 0.275, kind == 8, in.more.z, along);
      colour = fish.colour * light * 1.3;
      much = fish.much;
    }
    default: { // and from above and below
      let fish = fish_above(t, in.uv.y * 0.25, kind == 12, in.more.z, along);
      colour = fish.colour * light * 1.3;
      much = fish.much;
    }
  }
  return vec4f(colour, clamp(much * in.more.y * (1.0 - haze), 0.0, 1.0));
}
