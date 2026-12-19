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

// --- Birds: a bird outline pointing along its velocity, its wings beating. ---

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) shade: f32, // 1 on the body, less toward the wing tips and tail
  @location(1) fog: f32,
  @location(2) height: f32, // on screen, as for the sky
}

const BIRD_VERTICES = 36u;

// The bird seen from above, as 12 triangles: x forward, y to its left, in
// units of its size; z is the shade (1 on the body, less toward the wing tips
// and tail). Head and body, a notched tail, and wings bent at the wrist with
// swept-back tips.
var<private> SHAPE: array<vec3f, 36> = array<vec3f, 36>(
  vec3f(0.80, 0.00, 1.00),
  vec3f(0.48, 0.07, 1.00),
  vec3f(0.48, -0.07, 1.00),
  vec3f(0.48, 0.07, 1.00),
  vec3f(-0.22, 0.06, 1.00),
  vec3f(0.48, -0.07, 1.00),
  vec3f(0.48, -0.07, 1.00),
  vec3f(-0.22, 0.06, 1.00),
  vec3f(-0.22, -0.06, 1.00),
  vec3f(-0.22, 0.06, 1.00),
  vec3f(-0.60, 0.15, 0.55),
  vec3f(-0.50, 0.00, 0.70),
  vec3f(-0.22, 0.06, 1.00),
  vec3f(-0.50, 0.00, 0.70),
  vec3f(-0.22, -0.06, 1.00),
  vec3f(-0.22, -0.06, 1.00),
  vec3f(-0.50, 0.00, 0.70),
  vec3f(-0.60, -0.15, 0.55),
  vec3f(0.26, 0.08, 1.00),
  vec3f(0.30, 0.55, 0.80),
  vec3f(0.04, 0.47, 0.75),
  vec3f(0.26, 0.08, 1.00),
  vec3f(0.04, 0.47, 0.75),
  vec3f(-0.06, 0.07, 0.95),
  vec3f(0.30, 0.55, 0.80),
  vec3f(-0.18, 1.02, 0.50),
  vec3f(0.04, 0.47, 0.75),
  vec3f(0.26, -0.08, 1.00),
  vec3f(0.30, -0.55, 0.80),
  vec3f(0.04, -0.47, 0.75),
  vec3f(0.26, -0.08, 1.00),
  vec3f(0.04, -0.47, 0.75),
  vec3f(-0.06, -0.07, 0.95),
  vec3f(0.30, -0.55, 0.80),
  vec3f(-0.18, -1.02, 0.50),
  vec3f(0.04, -0.47, 0.75),
);

const WING_ROOT = 0.08; // wings turn about the line this far either side of the body

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VOut {
  let b = birds[i];
  let dir = normalize(b.vel);
  // A bird's left is level with the ground. Flying straight up or down it has
  // none, so near vertical it eases over to a fixed sideways axis rather than
  // spinning about as the level one swings round.
  let level = cross(p.up, dir);
  let fallback = normalize(cross(vec3f(0.0, 0.0, 1.0), dir) + vec3f(0.0, 0.0, 1e-4));
  let side = normalize(mix(fallback, normalize(level + vec3f(1e-6)), smoothstep(0.05, 0.3, length(level))));
  let up = cross(dir, side);
  let is3d = p.extent.z > 0.0;

  // Wing beats: each wing turns about its root, the outer wing further. The
  // upstroke lifts the wings high and the downstroke takes them well below
  // level. Seen from below (2D) the raised wings fold almost out of sight, so
  // the span snaps between full and narrow; in 3D the wings rise and fall. A
  // gliding bird holds them out, slightly raised; a diving one tucks them in,
  // swept back along its body.
  let shape = SHAPE[v];
  let w = wing_beat(b, i, p.time, is3d);
  let tuck = dive(b.vel, is3d);
  let reach = max(abs(shape.y) - WING_ROOT, 0.0) * (1.0 - 0.6 * tuck);
  let outer = 0.75 + 0.45 * smoothstep(0.3, 1.0, abs(shape.y));
  let flap = min(p.flap * (0.2 + 0.8 * w.x) * outer, 1.5);
  let angle = mix(mix(0.12, 0.3, tuck), flap, w.z);
  let sweep = -reach * (0.1 * w.y * w.z + 0.9 * tuck); // a little forward on the way down; back in a dive
  let span = sign(shape.y) * (min(abs(shape.y), WING_ROOT) + reach * cos(angle));
  let local = vec3f(shape.x + sweep, span, reach * sin(angle)) * p.size;
  // Lift seen from below (2D): each downstroke carries the bird up, away from
  // you, so it shrinks a little, then grows again as it sinks. (In 3D the
  // flight itself rises and sinks; see flock.wgsl.)
  var scale = 1.0;
  if (!is3d) {
    scale = 1.0 + 0.12 * w.x * w.z;
  }
  let world = b.pos + (dir * local.x + side * local.y + up * local.z) * scale;

  var out: VOut;
  out.pos = p.view_proj * vec4f(world, 1.0);
  out.height = out.pos.y / out.pos.w * 0.5 + 0.5;
  out.shade = shape.z;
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
