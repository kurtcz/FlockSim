// The waves' textures at half the size, and so on down: for the sea far off (see waves.wgsl).
@group(0) @binding(0) var moved: texture_2d_array<f32>;
@group(0) @binding(1) var slopes: texture_2d_array<f32>;
@group(0) @binding(2) var moved_small: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(3) var slopes_small: texture_storage_2d_array<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn smaller(@builtin(global_invocation_id) g: vec3u) {
  let n = textureDimensions(moved_small).x;
  if (g.x >= n || g.y >= n) {
    return;
  }
  var a = vec4f(0.0);
  var b = vec4f(0.0);
  for (var i = 0u; i < 4u; i++) {
    let at = g.xy * 2u + vec2u(i & 1u, i >> 1u);
    a += textureLoad(moved, at, g.z, 0);
    b += textureLoad(slopes, at, g.z, 0);
  }
  textureStore(moved_small, g.xy, g.z, a * 0.25);
  textureStore(slopes_small, g.xy, g.z, b * 0.25);
}
