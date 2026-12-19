@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> birds: array<Bird>;

const MIN_SPEED: f32 = 0.15;
const MAX_SPEED: f32 = 0.3;
// Birds start turning back this far (world units) inside each edge...
const EDGE_MARGIN: f32 = 0.2;
// ...and turn harder the deeper they go: at the edge itself the push is this strong.
const EDGE_TURN: f32 = 2.0;

// Pushes a bird back toward the middle once it is within EDGE_MARGIN of an edge.
// The push grows with the square of the depth, so it starts gently and gets firm;
// a bird left outside the world (after a resize) is pushed back harder still.
fn edge_steer(pos: vec2f) -> vec2f {
  let inner = vec2f(p.aspect, 1.0) - EDGE_MARGIN;
  let depth = max(abs(pos) - inner, vec2f(0.0)) / EDGE_MARGIN;
  return -sign(pos) * depth * depth * EDGE_TURN;
}

fn limit_speed(vel: vec2f) -> vec2f {
  let speed = length(vel);
  if (speed < 1e-6) {
    return vec2f(MIN_SPEED, 0.0);
  }
  return vel / speed * clamp(speed, MIN_SPEED, MAX_SPEED);
}

// The flocking rules (separation, alignment, cohesion) join edge_steer here.
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  var b = birds[i];
  b.vel = limit_speed(b.vel + edge_steer(b.pos) * p.dt);
  b.pos += b.vel * p.dt;
  birds[i] = b;
}
