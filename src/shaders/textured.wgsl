// In place of stored.wgsl where WebGPU is only at its compatibility level, as
// on many phones: there a vertex shader may have no storage buffers at all,
// so flock.ts copies each one into a texture (see Mirror), bit for bit as
// unsigned integers, MIRROR_WIDE texels to a row. Each has the binding of its
// buffer plus 20.

const MIRROR_WIDE = 4096u; // as in flock.ts
@group(0) @binding(21) var bird_texels: texture_2d<u32>;
@group(0) @binding(23) var predator_texels: texture_2d<u32>;
@group(0) @binding(26) var hawk_texels: texture_2d<u32>;
@group(0) @binding(33) var drawn_texels: texture_2d<u32>;
@group(0) @binding(34) var species_texels: texture_2d<u32>;
@group(0) @binding(36) var crest_texels: texture_2d<u32>;

fn texel_of(k: u32) -> vec2u {
  return vec2u(k % MIRROR_WIDE, k / MIRROR_WIDE);
}

fn bird_at(i: u32) -> Bird {
  let a = bitcast<vec4f>(textureLoad(bird_texels, texel_of(i * 2u), 0));
  let b = bitcast<vec4f>(textureLoad(bird_texels, texel_of(i * 2u + 1u), 0));
  return Bird(a.xyz, a.w, b.xyz, b.w);
}
fn predator_at(k: u32) -> Predator {
  let a = bitcast<vec4f>(textureLoad(predator_texels, texel_of(k * 5u), 0));
  let b = bitcast<vec4f>(textureLoad(predator_texels, texel_of(k * 5u + 1u), 0));
  let c = bitcast<vec4f>(textureLoad(predator_texels, texel_of(k * 5u + 2u), 0));
  let d = textureLoad(predator_texels, texel_of(k * 5u + 3u), 0);
  let e = textureLoad(predator_texels, texel_of(k * 5u + 4u), 0);
  return Predator(
    a.xyz, a.w, b.xyz, b.w, c.xyz, c.w,
    d.x, d.y, d.z, bitcast<f32>(d.w),
    bitcast<f32>(e.x), bitcast<f32>(e.y), e.z, bitcast<f32>(e.w),
  );
}
fn hawk_at(v: u32) -> HawkVertex {
  let a = bitcast<vec4f>(textureLoad(hawk_texels, texel_of(v * 2u), 0));
  let b = bitcast<vec4f>(textureLoad(hawk_texels, texel_of(v * 2u + 1u), 0));
  return HawkVertex(a.xyz, a.w, b.xyz, b.w);
}
fn species_at(v: u32) -> SpeciesVertex {
  let a = bitcast<vec4f>(textureLoad(species_texels, texel_of(v * 2u), 0));
  let b = bitcast<vec4f>(textureLoad(species_texels, texel_of(v * 2u + 1u), 0));
  return SpeciesVertex(a.xyz, a.w, b.xyz, b.w);
}
fn drawn_at(k: u32) -> u32 {
  return textureLoad(drawn_texels, texel_of(k), 0).x;
}
fn crest_at(k: u32) -> f32 {
  return bitcast<f32>(textureLoad(crest_texels, texel_of(k), 0).x);
}
