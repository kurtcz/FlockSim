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

// The horizon colour stays near the bottom; the top colour fills the rest.
fn sky_at(height: f32) -> vec3f {
  let below = 1.0 - clamp(height, 0.0, 1.0);
  let t = 1.0 - below * below;
  return mix(look.sky_horizon.rgb, look.sky_top.rgb, t);
}

@fragment
fn fs_sky(in: SkyOut) -> @location(0) vec4f {
  return vec4f(sky_at(in.height) + dither(in.pos.xy), 1.0);
}

// --- Birds: two wing triangles per bird, pointing along its velocity. ---
// Seen from straight below (2D) they make one arrowhead; in 3D the wings beat.

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) shade: f32, // 1 at the head, 0 at the tail and wing tips
  @location(1) fog: f32,
  @location(2) height: f32, // on screen, as for the sky
}

// The bird's own frame: x forward, y to its left, z up.
const HEAD = vec3f(1.0, 0.0, 0.0);
const TAIL = vec3f(-0.5, 0.0, 0.0);
const TIP = vec3f(-0.6, 0.5, 0.0);

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VOut {
  let b = birds[i];
  let dir = normalize(b.vel);
  // A bird flying straight up or down has no left: fall back to any sideways axis.
  var side = cross(p.up, dir);
  if (dot(side, side) < 1e-6) {
    side = cross(vec3f(1.0, 0.0, 0.0), dir);
  }
  side = normalize(side);
  let up = cross(dir, side);

  // Vertices 0-2: the left wing, 3-5: the right wing.
  let wing = select(-1.0, 1.0, v < 3u);
  var local = HEAD;
  switch (v % 3u) {
    case 1u: {
      local = TAIL;
    }
    case 2u: {
      // Each bird beats its wings at its own phase.
      let phase = f32(i % 997u) * 2.39996;
      let beat = sin(p.time * 14.0 + phase) * p.flap;
      local = vec3f(TIP.x, TIP.y * wing, beat);
    }
    default: {}
  }
  local *= p.size;
  let world = b.pos + dir * local.x + side * local.y + up * local.z;

  var out: VOut;
  out.pos = p.view_proj * vec4f(world, 1.0);
  out.height = out.pos.y / out.pos.w * 0.5 + 0.5;
  out.shade = select(0.0, 1.0, v % 3u == 0u);
  out.fog = p.fog * smoothstep(p.fog_start, p.fog_end, distance(world, p.eye));
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // The head is the bird colour; the tail fades a little toward the sky, and
  // distant birds (in 3D) fade into the sky behind them.
  let tail = mix(look.bird.rgb, look.sky_horizon.rgb, 0.25);
  let colour = mix(tail, look.bird.rgb, in.shade);
  return vec4f(mix(colour, sky_at(in.height), in.fog), 1.0);
}

// --- Box: the 12 edges of the 3D world, as lines, shown while the camera
// turns or zooms. ---

@vertex
fn vs_box(@builtin(vertex_index) v: u32) -> @builtin(position) vec4f {
  // Edge e runs along `axis`; its other two coordinates come from the bits of k.
  let e = v / 2u;
  let axis = e / 4u;
  let k = e % 4u;
  var corner = vec3f(0.0);
  var bit = 0u;
  for (var a = 0u; a < 3u; a++) {
    if (a == axis) {
      corner[a] = select(-1.0, 1.0, v % 2u == 1u);
    } else {
      corner[a] = select(-1.0, 1.0, ((k >> bit) & 1u) == 1u);
      bit++;
    }
  }
  return p.view_proj * vec4f(corner * p.extent, 1.0);
}

@fragment
fn fs_box() -> @location(0) vec4f {
  return vec4f(look.bird.rgb, 0.55 * p.box_alpha);
}
