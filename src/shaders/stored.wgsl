// How the drawing shaders read the flock and the shapes it is drawn with:
// straight from their storage buffers. Appended to birds.wgsl, except where
// WebGPU is only at its compatibility level: see textured.wgsl.

fn bird_at(i: u32) -> Bird {
  return birds[i];
}
fn predator_at(k: u32) -> Predator {
  return predators[k];
}
fn hawk_at(v: u32) -> HawkVertex {
  return hawk[v];
}
fn species_at(v: u32) -> SpeciesVertex {
  return species[v];
}
fn drawn_at(k: u32) -> u32 {
  return drawn[k];
}
fn crest_at(k: u32) -> f32 {
  return crests[k];
}
