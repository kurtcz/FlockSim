struct Bird {
  pos: vec2f,
  vel: vec2f,
}

struct Params {
  aspect: f32, // half-width of the world; it spans [-aspect, aspect] x [-1, 1]
  dt: f32,
  count: u32,
  size: f32,
}
