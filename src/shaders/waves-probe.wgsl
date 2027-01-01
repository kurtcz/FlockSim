// How high the waves stand at a few points of the sea, for what floats on it
// (see Sea.probe). It comes after `Waves` of waves.wgsl; lengths are in metres.

const POINTS = 64u; // (as PROBES in sea.ts)

@group(0) @binding(0) var<uniform> u: Waves;
@group(0) @binding(1) var moved: texture_2d_array<f32>;
@group(0) @binding(2) var round_again: sampler;
@group(0) @binding(3) var<uniform> at: array<vec4f, POINTS>; // xy: a point, x and z
@group(0) @binding(4) var<storage, read_write> high: array<f32, POINTS>;

// How far the water that starts at `p` is moved (as vs_waves has it, but for the tips of its crests).
fn shift_at(p: vec2f) -> vec3f {
  var shift = textureSampleLevel(moved, round_again, p / u.sizes.x, 0, 0.0).xyz;
  shift += textureSampleLevel(moved, round_again, p / u.sizes.y, 1, 0.0).xyz;
  if (u.sizes.w > 2.5) {
    shift += textureSampleLevel(moved, round_again, p / u.sizes.z, 2, 0.0).xyz;
  }
  return shift;
}

@compute @workgroup_size(64)
fn probe(@builtin(global_invocation_id) g: vec3u) {
  let to = at[g.x].xy;
  // The waves move the water sideways too: look for the water that ends up here.
  var start = to;
  for (var k = 0; k < 4; k++) {
    start = to - shift_at(start).xz;
  }
  high[g.x] = shift_at(start).y;
}
