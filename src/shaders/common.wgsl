// Birds live in 3D. In 2D mode every z (position and velocity) is exactly 0
// and stays 0, since no rule ever pushes along z, so one simulation serves both.
struct Bird {
  pos: vec3f,
  phase: f32, // where its wings are in their beat, 0 to 2π (fills pos's padding)
  vel: vec3f,
}

// Mirrors writeParams() in flock.ts, field for field.
struct Params {
  extent: vec3f, // half-size of the world: it spans [-extent, extent]; z is 0 in 2D
  dt: f32,

  grid: vec3u, // cells along x, y and z (z is 1 in 2D)
  count: u32,

  cell: f32, // cell side, at least view_radius, so 3x3x3 cells hold every neighbour
  view_radius: f32,
  separation_radius: f32,
  separation: f32,

  alignment: f32,
  cohesion: f32,
  min_speed: f32,
  max_speed: f32,

  edge_margin: f32,
  edge_turn: f32,
  size: f32,
  time: f32, // seconds of flight, for wing beats

  // Drawing
  view_proj: mat4x4f,
  up: vec3f, // the world's up for a bird's wings: z in 2D (seen from below), y in 3D
  flap: f32, // how far the wings swing, in radians
  eye: vec3f,
  fog: f32, // how far the farthest birds fade into the sky (0 in 2D)
  fog_start: f32,
  fog_end: f32,
  box_alpha: f32, // the outline of the 3D box, shown while the camera moves
}

// A bird's wing beat, shared by its flight (flock.wgsl) and its drawing
// (birds.wgsl). x: the stroke, 1 with the wings up, -1 down; y: how fast it
// changes, below 0 on the downstroke; z: 1 while flapping, 0 while gliding.
// Now and then a bird stops to glide with its wings held out, and in 3D a bird
// diving steeply tucks them in and stops beating (see dive()).
fn wing_beat(b: Bird, i: u32, time: f32, is3d: bool) -> vec3f {
  let glide = sin(time * (0.9 + f32(i % 11u) * 0.08) + f32(i % 997u) * 4.08);
  let flapping = smoothstep(-0.75, -0.45, glide) * (1.0 - dive(b.vel, is3d));
  return vec3f(sin(b.phase), cos(b.phase), flapping);
}

// 0 in level flight, 1 for a bird heading steeply down (3D only).
fn dive(vel: vec3f, is3d: bool) -> f32 {
  if (!is3d) {
    return 0.0;
  }
  return smoothstep(0.5, 0.85, -vel.y / max(length(vel), 1e-6));
}

// How fast a bird beats its wings, in radians per second: faster the faster it
// flies, one beat for every BODY_LENGTHS_PER_BEAT of its own lengths, within
// what birds can do. Each bird is a little faster or slower than the rest.
const BODY_LENGTHS_PER_BEAT = 3.0;
fn wing_pace(speed: f32, size: f32, i: u32) -> f32 {
  let beats = clamp(speed / (size * BODY_LENGTHS_PER_BEAT), 2.5, 6.0);
  return 6.28318 * beats * (0.92 + f32(i % 5u) * 0.04);
}
