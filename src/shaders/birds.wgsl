// Mirrors writeLook() in flock.ts.
struct Look {
  sky_top: vec4f,
  sky_horizon: vec4f,
  bird: vec4f,
}

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> birds: array<Bird>;
@group(0) @binding(2) var<uniform> look: Look;

// --- Sky: one full-screen triangle with a vertical gradient. ---

struct SkyOut {
  @builtin(position) pos: vec4f,
  @location(0) height: f32, // 0 at the bottom of the screen, 1 at the top
}

@vertex
fn vs_sky(@builtin(vertex_index) v: u32) -> SkyOut {
  let xy = vec2f(f32((v << 1u) & 2u), f32(v & 2u)) * 2.0 - 1.0;
  var out: SkyOut;
  out.pos = vec4f(xy, 0.0, 1.0);
  out.height = xy.y * 0.5 + 0.5;
  return out;
}

// A tiny per-pixel offset that hides banding in the smooth gradient.
fn dither(frag: vec2f) -> f32 {
  return (fract(sin(dot(frag, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}

@fragment
fn fs_sky(in: SkyOut) -> @location(0) vec4f {
  // The horizon colour stays near the bottom; the top colour fills the rest.
  let below = 1.0 - clamp(in.height, 0.0, 1.0);
  let t = 1.0 - below * below;
  let colour = mix(look.sky_horizon.rgb, look.sky_top.rgb, t);
  return vec4f(colour + dither(in.pos.xy), 1.0);
}

// --- Birds: one triangle per bird, pointing along its velocity. ---

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) shade: f32,
}

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VOut {
  var shape = array(vec2f(1.0, 0.0), vec2f(-0.6, 0.5), vec2f(-0.6, -0.5));
  let b = birds[i];
  let dir = normalize(b.vel);
  let side = vec2f(-dir.y, dir.x);
  let local = shape[v] * p.size;
  let world = b.pos + dir * local.x + side * local.y;
  var out: VOut;
  out.pos = vec4f(world.x / p.aspect, world.y, 0.0, 1.0);
  out.shade = select(0.0, 1.0, v == 0u);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // The head is the bird colour; the tail fades a little toward the sky.
  let tail = mix(look.bird.rgb, look.sky_horizon.rgb, 0.25);
  return vec4f(mix(tail, look.bird.rgb, in.shade), 1.0);
}
