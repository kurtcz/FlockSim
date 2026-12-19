struct Bird {
  pos: vec2f,
  vel: vec2f,
}

// Mirrors writeParams() in flock.ts, field for field.
struct Params {
  aspect: f32, // half-width of the world; it spans [-aspect, aspect] x [-1, 1]
  dt: f32,
  count: u32,
  size: f32,

  grid_w: u32,
  grid_h: u32,
  cell: f32, // cell side, at least view_radius, so 3x3 cells hold every neighbour
  view_radius: f32,

  separation_radius: f32,
  separation: f32,
  alignment: f32,
  cohesion: f32,

  min_speed: f32,
  max_speed: f32,
  edge_margin: f32,
  edge_turn: f32,
}
