@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> birds: array<Bird>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) shade: f32,
}

// One triangle per bird, pointing along its velocity.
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
  out.shade = select(0.55, 1.0, v == 0u);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  return vec4f(vec3f(0.85, 0.89, 0.96) * in.shade, 1.0);
}
