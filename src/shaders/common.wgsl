// Birds live in 3D. In 2D mode every z (position and velocity) is exactly 0
// and stays 0, since no rule ever pushes along z, so one simulation serves both.
struct Bird {
  pos: vec3f,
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
  flap: f32, // wing beat height, as a fraction of size (0 in 2D)
  eye: vec3f,
  fog: f32, // how far the farthest birds fade into the sky (0 in 2D)
  fog_start: f32,
  fog_end: f32,
  box_alpha: f32, // the outline of the 3D box, shown while the camera moves
}
