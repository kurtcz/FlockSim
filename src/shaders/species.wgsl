// --- The Kind menu's real birds, each drawn in its own shape and plumage:
// a starling, a rook, a jackdaw, a swift, a house sparrow, a feral pigeon,
// a herring gull, a woodpigeon and a white-throated swift, and a rock ptarmigan in winter white (see species-mesh.ts, and docs/birds.md for the sources).
// Appended to birds.wgsl.
//
// The whole flock is one kind. Each kind is built at three levels of detail;
// cull sorts the birds into those seen far off, nearer and close by, and
// leaves out those out of view, and each level is drawn as one indexed,
// indirect draw of the birds sorted to it. ---

struct SpeciesVertex {
  pos: vec3f,
  at: f32, // where on its part: across a wing from its leading edge (0) to its trailing edge (1); along a tail, bill or finger from its root
  normal: vec3f,
  part: f32,
}
const SP_BODY = 0u;
const SP_WING = 1u;
const SP_TAIL = 2u;
const SP_BILL = 3u;
const SP_FINGER = 4u;
const SP_LEG = 5u;
const SP_STARLING = 0u;
const SP_ROOK = 1u;
const SP_JACKDAW = 2u;
const SP_SWIFT = 3u;
const SP_SPARROW = 4u;
const SP_PIGEON = 5u;
const SP_GULL = 6u;
const SP_PTARMIGAN = 7u;
const SP_WOODPIGEON = 8u;
const SP_WHITE_SWIFT = 9u;
const SP_COOT = 10u;
const SP_YOUNG_COOT = 11u;
const SP_EIDER = 12u;

@group(0) @binding(12) var<storage, read_write> sorted_out: array<u32>; // cull: the birds of each level, each level `count` long
@group(0) @binding(13) var<storage, read> drawn: array<u32>; // the same, to draw
@group(0) @binding(14) var<storage, read> species: array<SpeciesVertex>;
@group(0) @binding(15) var<storage, read_write> lod_draws: array<atomic<u32>, 20>; // four drawIndexedIndirect argument sets: the three levels', and the shadows'

// A kind's measurements, from the records at the start of its block (see
// header() in species-mesh.ts), in its scaled units.
struct Kind {
  root: f32, // its wings turn about lines this far out either side
  glide: f32, // how high it holds its wings gliding (radians)
  hard: f32, // how many times as far its wings go, working its hardest
  half_span: f32,
  eye: vec3f, // its left eye
  eye_r: f32,
  bill_base: f32, // x of the base of its bill, its nape, breast, vent and tail root
  nape: f32,
  breast: f32,
  vent: f32,
  tail_root: f32,
  wrist: f32, // y of its wrist
  near: u32, // its levels of detail: where its nearer and close shapes start
  close: u32,
  tail_length: f32,
  bill_z: f32,
  bill_length: f32,
  bill_depth: f32,
  stroke: vec2f, // the top and bottom of its wing beat on the level (radians)
  cm: f32, // a centimetre of the real bird, in its units
  legs: f32, // how long its legs are beside a starling's
}

fn kind_at(base: u32) -> Kind {
  let a = species_at(base);
  let b = species_at(base + 1u);
  let c = species_at(base + 2u);
  var k: Kind;
  k.root = a.pos.x;
  k.glide = a.pos.y;
  k.hard = a.pos.z;
  k.half_span = a.at;
  k.eye = a.normal;
  k.eye_r = a.part;
  k.bill_base = b.pos.x;
  k.nape = b.pos.y;
  k.breast = b.pos.z;
  k.vent = b.at;
  k.tail_root = b.normal.x;
  k.wrist = b.normal.y;
  k.near = base + u32(b.normal.z + 0.5);
  k.close = base + u32(b.part + 0.5);
  k.tail_length = c.pos.x;
  k.bill_z = c.pos.y;
  k.bill_length = c.pos.z;
  k.bill_depth = c.at;
  k.stroke = vec2f(c.normal.x, -c.normal.y);
  k.cm = c.normal.z;
  k.legs = c.part;
  return k;
}

// The kind drawn (look.detail.y, 1 for the first of SPECIES, 0 for none) and
// where its block begins (look.detail.w).
fn kind_index() -> u32 {
  return u32(look.detail.y + 0.5) - 1u;
}
fn kind_base() -> u32 {
  return u32(look.detail.w + 0.5);
}

// Whether the quarry (p.quarry) is this kind, not the hare.
fn hunted_bird() -> bool {
  let kind = kind_index(); // (coots and eiders: on the water, see raft.ts)
  return p.quarry > 0.0 && (kind == SP_PTARMIGAN || kind == SP_COOT || kind == SP_YOUNG_COOT || kind == SP_EIDER || kind == SP_GULL);
}

// A bird's size as drawn: larger caught (Falcon) or leading (Migration).
fn drawn_size(i: u32, pos: vec3f, phase: f32, alarm: f32) -> f32 {
  let leader = running() && p.run.x > 1.5 && p.run.x < 2.5 && i == 0u;
  // A ptarmigan, coot or gull hunted (Falcon 3D) is drawn as big as it is beside its
  // hunter, standing or flying: a falcon's unit of predator_size is 33 cm.
  if (hunted_bird()) {
    let carried = is_taken(phase) && alarm <= 0.0;
    return select(p.predator_size / (33.0 * kind_at(kind_base()).cm), 0.0, carried);
  }
  return p.size * select(tag_size(phase, alarm), LEADER_SIZE, leader) * land_size(pos, phase);
}

// Past this many pixels long a bird is drawn finer, and past the next finer
// still: no sooner than its triangles would shrink to a pixel or two, which
// costs much and shows nothing, the more so with a flock of big birds.
const SP_NEAR_PIXELS = 16.0;
const SP_CLOSE_PIXELS = 90.0;

// The birds on the ground cast shadows, drawn from a list of their own, unless
// they are too far off for one to show.
const SP_SHADES = 3u;
const SP_SHADE_PIXELS = 3.0;

// Each bird, into the list of the level of detail it is seen at, unless it is
// out of view.
@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  let b = birds[i];
  let size = drawn_size(i, b.pos, b.phase, b.alarm);
  if (size <= 0.0 || (p.quarry > 0.0 && !hunted_bird())) { // (a hare is drawn apart, see vs_hare)
    return; // carried off by the falcon
  }
  let r = size * 1.6; // round it, wings and all
  let c = p.view_proj * vec4f(b.pos, 1.0);
  let m = p.view_proj;
  let sx = length(vec3f(m[0].x, m[1].x, m[2].x));
  let sy = length(vec3f(m[0].y, m[1].y, m[2].y));
  let w = c.w;
  if (w < -r || abs(c.x) - r * sx > w + r || abs(c.y) - r * sy > w + r) {
    return;
  }
  let pixels = 2.0 * size * sy / max(w, 1e-4) * look.detail.z * 0.5;
  var lod = 0u;
  if (pixels > SP_CLOSE_PIXELS || w < r) {
    lod = 2u;
  } else if (pixels > SP_NEAR_PIXELS * select(1.0, 0.35, is_landed(b.phase))) { // (the coarsest has no legs to stand on)
    lod = 1u;
  }
  let slot = atomicAdd(&lod_draws[lod * 5u + 1u], 1u);
  sorted_out[lod * p.count + slot] = i;
  if (is_landed(b.phase) && p.extent.z > 0.0 && pixels > SP_SHADE_PIXELS) {
    let shade = atomicAdd(&lod_draws[SP_SHADES * 5u + 1u], 1u);
    sorted_out[SP_SHADES * p.count + shade] = i;
  }
}

@vertex
fn vs_species(@builtin(vertex_index) v: u32, @builtin(instance_index) k: u32) -> VOut {
  let kind = kind_at(kind_base());
  // Which level of detail this vertex is of, so which list the bird is in.
  let lod = select(select(0u, 1u, v >= kind.near), 2u, v >= kind.close);
  let i = drawn_at(lod * p.count + k);
  let b = bird_at(i);
  var w = wing_beat(b.vel, b.phase, i, p.time, p.extent.z > 0.0);
  if (is_taken(b.phase)) {
    w.z = -limp(b.alarm); // as vs
  }
  var ground = vec3f(0.0);
  if (is_landed(b.phase)) {
    w.z = SP_SHUT;
    ground = on_ground(b);
  }
  let work = flock_work(b.vel, select(b.alarm, 0.0, is_taken(b.phase)), p.extent.z > 0.0);
  let stroke = beat_stroke(kind.stroke * mix(1.0, kind.hard, work));
  let size = drawn_size(i, b.pos, b.phase, b.alarm);
  var out = species_vertex(species_at(v), kind, b.pos, b.vel, w, stroke, size, ground);
  out.alarm = shown_alarm(b.phase, b.alarm);
  // Which of a raft are drakes, scattered among the ducks (see Flock.drakes).
  out.drake = select(0.0, 1.0, fract((f32(i) + 0.5) * 0.618034) < look.snow_drift.w);
  // (Birds below are painted pale, to stand out from dark water; on a field a
  // dark bird stands out as it is, so one on the ground, or coming down to it,
  // keeps its own colours however far off. On the rocks at sea, where grounded
  // birds are drawn that large, they are over dark water still, and match the
  // ones flying.)
  let landing = select((1.0 - land_size(b.pos, b.phase)) / (1.0 - p.grounded), 1.0, is_landed(b.phase));
  let down = select(landing, 0.0, p.grounded > 0.4);
  out.view.y *= 1.0 - smoothstep(0.0, 0.6, down);
  // And from a way off, the sun and its gloss brighten a black bird on the
  // ground less, or it fades into the field.
  let which = kind_index();
  if (which == SP_STARLING || which == SP_ROOK || which == SP_JACKDAW) {
    let dim = 1.0 - 0.8 * smoothstep(0.0, 0.6, down) * smoothstep(0.3, 1.2, length(out.view));
    out.lit *= dim;
    out.through *= dim;
  }
  if (running() && p.run.x > 1.5 && p.run.x < 2.5 && i == 0u) {
    out.alarm = -2.0;
  }
  return out;
}

// A landed bird's pose: how far its head is down to feed; where its legs are in a
// step, or 0 standing still; and how far it has sat down (see stand in
// flock.wgsl, and stalk in falcon3d.ts for the feeding flock).
fn on_ground(b: Bird) -> vec3f {
  if (b.phase >= SITTING) {
    return vec3f(0.0, 0.0, min(b.phase - SITTING, 1.0));
  }
  return vec3f(clamp(b.phase - 300.0, 0.0, 1.0), b.alarm, 0.0);
}

// The shadow of a bird on the ground: the bird itself, at its middle level of
// detail, pressed flat along the light onto the ground at its feet. (A stencil
// lets each pixel be darkened only once.)
const SHADE_LONG = 5.0; // no longer than this times its height, however low the sun
struct ShadeOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) dark: f32,
}

@vertex
fn vs_shadow(@builtin(vertex_index) v: u32, @builtin(instance_index) k: u32) -> ShadeOut {
  let kind = kind_at(kind_base());
  let i = drawn_at(SP_SHADES * p.count + k);
  let b = bird_at(i);
  let ground = on_ground(b);
  let bird = species_vertex(species_at(v), kind, b.pos, b.vel, vec3f(0.0, 0.0, SP_SHUT), kind.stroke, drawn_size(i, b.pos, b.phase, b.alarm), ground);
  var at = bird.view + p.eye;
  // Its folded wings stand a little off its sides, which would let a line of light through.
  let side = bird_frame(b.vel)[1];
  at -= side * dot(at - b.pos, side) * select(0.0, 0.2, bird.part == SP_WING || bird.part == SP_FINGER);
  let sun = look.sun.xyz;
  let strength = look.light.w;
  // Under cloud there is only the dimness right beneath it.
  let clear = smoothstep(0.05, 0.25, strength) * smoothstep(0.0, 0.05, sun.y);
  let level = sun.xz / max(length(sun.xz), 1e-4);
  let long = min(length(sun.xz) / max(sun.y, 0.01), SHADE_LONG) * clear;
  let high = max(at.y - b.pos.y, 0.0);
  at = vec3f(at.x - level.x * long * high, b.pos.y, at.z - level.y * long * high);
  var out: ShadeOut;
  out.pos = p.view_proj * vec4f(at, 1.0);
  out.pos.z -= 0.0002 * out.pos.w; // clear of the rock it lies on (skerry.ts)
  out.dark = mix(0.25, 0.6, clear * smoothstep(0.0, 0.6, strength)) * (1.0 - bird.fog);
  return out;
}

@fragment
fn fs_shadow(in: ShadeOut) -> @location(0) vec4f {
  return vec4f(look.sky_top.rgb * 0.12, in.dark); // what light the sky still gives
}

// How far its wing is raised at `out`, 0 at its root to 1 at its tip: as a bird
// of prey's (see wing_raised), whatever its span.
fn kind_raised(out: f32, w: vec3f, stroke: vec2f) -> f32 {
  return wing_raised(mix(WING_BENDS.x, WING_BENDS.y, out), w, stroke);
}

const SP_SHUT = 2.0; // in place of how far it flaps (see wing_beat): on the ground, its wings folded
const SP_FOLD = 1.25; // radians its wings swing back, folded for a dive

// A bird on the ground, after photographs: its body tilted up, standing, and
// down, feeding; its head turned on its neck against that, level or bill to
// the ground (radians, nose up positive; standing, then feeding); how full its
// body is, across and deep, beside flying; and where its folded wings end (see
// Stance.tip). The rest is a starling's, in cm from the base of its bill and
// above its line, and as many times as big for the others as their bodies are
// long (or as their legs are): the hips and neck about which they turn, and how
// far below its line the ground is.
struct Stance {
  pitch: vec2f,
  head: vec2f,
  plump: vec2f,
  tip: f32, // from the base of its bill: over the middle of a starling's tail, past the end of a gull's
}
const HIP = vec2f(-7.0, -0.6);
const NECK = vec2f(-3.0, 0.0);
const GROUND = vec2f(0.8, 5.8); // its body's share, and its legs'
const RAISED = 0.8; // its head held up over its back
const SIT_PITCH = 0.1; // sitting, on a ledge or on eggs alike: its body all but level,
const SIT_DEEP = 1.8; // its belly on the rock this far below its line (as many times more as it is plump)
const STRIDE = 1.1; // how far a foot swings either way, walking
const STEP_UP = 0.9; // and how high it lifts

fn stance_of(which: u32) -> Stance {
  switch (which) {
    case SP_ROOK: { return Stance(vec2f(0.5, -0.23), vec2f(-0.4, -0.78), vec2f(1.15, 1.25), -16.7); }
    case SP_JACKDAW: { return Stance(vec2f(0.45, -0.36), vec2f(-0.35, -0.9), vec2f(1.15, 1.25), -16.0); }
    case SP_SPARROW: { return Stance(vec2f(0.5, -0.28), vec2f(-0.4, -0.83), vec2f(1.2, 1.35), -10.8); }
    case SP_PIGEON: { return Stance(vec2f(0.3, -0.23), vec2f(-0.2, -0.78), vec2f(1.15, 1.25), -15.0); }
    case SP_WOODPIGEON: { return Stance(vec2f(0.3, -0.23), vec2f(-0.2, -0.78), vec2f(1.15, 1.25), -18.7); }
    case SP_PTARMIGAN: { return Stance(vec2f(0.6, -0.3), vec2f(-0.15, -0.55), vec2f(1.08, 1.15), -11.2); }
    case SP_COOT, SP_YOUNG_COOT: { return Stance(vec2f(0.1, -0.1), vec2f(0.0, -0.7), vec2f(1.0, 1.0), -11.4); }
    case SP_EIDER: { return Stance(vec2f(SIT_PITCH, SIT_PITCH), vec2f(0.0, 0.0), vec2f(1.0, 1.0), -8.5); }
    case SP_GULL: { return Stance(vec2f(0.15, -0.22), vec2f(-0.05, -0.75), vec2f(1.15, 1.25), -17.5); }
    default: { return Stance(vec2f(0.6, -0.36), vec2f(-0.45, -0.78), vec2f(1.25, 1.55), -14.0); }
  }
}

// (x, z) of `at` turned by `angle`, nose up, about `about`.
fn turned(at: vec3f, about: vec2f, angle: f32) -> vec3f {
  let d = at.xz - about;
  let c = cos(angle);
  let s = sin(angle);
  return vec3f(about.x + d.x * c - d.y * s, at.y, about.y + d.x * s + d.y * c);
}

// An eider's body `back` cm behind the base of its bill: its half width, its
// height above its line and that line's own (see EIDER in species-mesh.ts).
fn eider_girth(back: f32) -> vec3f {
  var g = mix(vec3f(5.6, 3.8, 4.4), vec3f(8.0, 5.8, 0.5), clamp((back - 10.6) / 2.4, 0.0, 1.0));
  g = mix(g, vec3f(9.4, 6.8, 0.0), clamp((back - 13.0) / 4.0, 0.0, 1.0));
  g = mix(g, vec3f(7.6, 5.4, 0.0), clamp((back - 23.0) / 6.0, 0.0, 1.0));
  g = mix(g, vec3f(4.6, 3.0, 0.0), clamp((back - 29.0) / 5.0, 0.0, 1.0));
  return mix(g, vec3f(2.2, 1.2, 0.2), clamp((back - 34.0) / 4.0, 0.0, 1.0));
}

// A point `m` of a bird of `kind` at `pos` flying along `vel`, its wings at
// `w` (see wing_beat), `size` long. Its wings beat between the angles of
// `stroke`, top and bottom, bending along their length as a bird of prey's do
// (see hawk_vertex), their thickness and normals with them; diving, they fold
// back along its sides and its tail closes.
fn species_vertex(m: SpeciesVertex, kind: Kind, pos: vec3f, vel: vec3f, wings: vec3f, stroke: vec2f, size: f32, ground: vec3f) -> VOut {
  let shut = wings.z >= SP_SHUT;
  let w = vec3f(wings.xy, select(max(wings.z, 0.0), 0.0, shut));
  let frame = bird_frame(vel);
  let is3d = p.extent.z > 0.0;
  let dead = max(-wings.z, 0.0); // limp in a hawk's feet (see limp)
  let tuck = select(select(dive(vel, is3d), LIMP_FOLD, dead > 0.0), 1.0, shut);
  let part = u32(m.part + 0.5);
  let left = select(-1.0, 1.0, m.pos.y >= 0.0);
  let beats = select(0.0, 1.0, part == SP_WING || part == SP_FINGER);
  let out_from = abs(m.pos.y) * select(1.0, 1.0 - 0.5 * tuck, part == SP_TAIL);
  let from_root = max(out_from - kind.root, 0.0) * beats;
  let out_frac = from_root / max(kind.half_span - kind.root, 1e-4);
  // Folding: each wing swings back about its shoulder, shortening a little.
  let swing = SP_FOLD * tuck * smoothstep(0.0, 0.15, out_frac) * beats;
  let chord = (m.pos.x - kind.breast) * (1.0 - 0.5 * tuck * beats);
  let span = from_root * (1.0 - 0.2 * tuck);
  let folded_x = kind.breast + chord * cos(swing) - span * sin(swing);
  let reach = chord * sin(swing) + span * cos(swing);
  let beating = w.z * (1.0 - tuck) * (1.0 - dead);
  let flap = kind_raised(out_frac, w, stroke);
  let angle = mix(mix(mix(kind.glide, 0.15, tuck), flap, w.z * (1.0 - tuck)), limp_wing(left, out_frac), dead);
  let ease = smoothstep(0.0, 0.06, out_frac); // so it does not crease at its body
  let raised = angle * ease;
  // Bending, it slopes more than the line to it from its root does.
  let bend = (kind_raised(out_frac + 0.02, w, stroke) - flap) / 0.02 * beating;
  let turn = raised + atan(out_frac * bend) * ease;
  let c = cos(turn);
  let s = sin(turn);
  // A little forward on the way down; on the way up it bends its wrist,
  // drawing its hand in and back.
  let hand = max(out_from - kind.wrist, 0.0) * beats * max(w.y, 0.0) * beating;
  let sweep = -from_root * 0.1 * w.y * beating - hand * WRIST_BACK;
  let drawn_in = reach - hand * WRIST_IN;
  let along = min(out_from, kind.root) + drawn_in * cos(raised) - m.pos.z * s * beats;
  let height = select(m.pos.z, drawn_in * sin(raised) + m.pos.z * c, beats > 0.0);
  var local = vec3f(select(m.pos.x, folded_x + sweep, beats > 0.0), left * along, height);
  let n_x = m.normal.x * cos(swing) - left * m.normal.y * sin(swing);
  let n_out = m.normal.x * sin(swing) + left * m.normal.y * cos(swing);
  var normal = vec3f(n_x, left * (n_out * c - m.normal.z * s), n_out * s + m.normal.z * c);
  if (beats == 0.0) {
    normal = m.normal;
  }
  if (dead > 0.0) {
    if (beats == 0.0) {
      let a = limp_bend(local.x) * dead;
      normal = vec3f(normal.x * cos(a) + normal.z * sin(a), normal.y, normal.z * cos(a) - normal.x * sin(a));
      local = limp_body(local, dead);
    }
    local = limp_lie(local, dead);
    normal = limp_lie(normal, dead);
  }
  let leg = part == SP_LEG;
  let nose = kind.bill_base; // x of the base of its bill
  // A starling's centimetre, on this kind's body and on its legs.
  let cm = (nose - kind.vent) / 9.5;
  let leg_cm = kind.legs * kind.cm;
  if (shut) {
    let stance = stance_of(kind_index());
    // An eider is only ever on the water, its shape drawn as it floats.
    let eider = kind_index() == SP_EIDER;
    if (beats > 0.0) {
      // Its wing, folded along its flank and back, from its shoulder to a
      // point over its tail.
      let u = clamp(out_frac, 0.0, 1.0);
      let x = mix(-3.8, stance.tip, u);
      let z = mix(mix(-0.9, 0.35, pow(u, 0.7)), mix(2.1, 0.7, u), m.at);
      let round = sqrt(max(1.0 - pow((max(x, -14.0) + 5.8) / 7.0, 2.0), 0.02));
      let high = min(pow(z / 2.2, 2.0), 1.0);
      let y = max(1.95 * round * sqrt(1.0 - 0.7 * high), 0.2 * (1.0 - u) + 0.1) + 0.14 + 0.07 * sign(m.normal.z);
      // A ptarmigan's lies lower and further out, on its rounder body.
      let fat = kind_index() == SP_PTARMIGAN || kind_index() == SP_COOT || kind_index() == SP_YOUNG_COOT || kind_index() == SP_EIDER;
      local = vec3f(nose + x * cm, left * y * stance.plump.x * select(1.0, 1.13, fat) * cm, z * select(1.0, 0.66, fat) * cm);
      normal = normalize(vec3f(0.0, left, z / 2.2));
      // An eider's is long and broad, lying over the round of its back.
      if (eider) {
        let back = mix(12.5, 38.0, u); // cm behind the base of its bill
        let girth = eider_girth(back);
        let low = mix(mix(0.3, -0.05, smoothstep(0.0, 0.25, u)), 0.55, smoothstep(0.45, 1.0, u));
        let high = mix(0.5, 0.94, smoothstep(0.0, 0.2, u));
        let f = mix(low, high, m.at);
        let out_to = sqrt(1.0 - f * f);
        local = vec3f(nose - back * kind.cm, left * (girth.x * out_to + 0.25 + 0.07 * sign(m.normal.z)) * kind.cm, (girth.z + f * girth.y + 0.15 * f) * kind.cm);
        normal = normalize(vec3f(0.0, left * out_to, f));
      }
    }
    let neck = vec2f(nose + NECK.x * cm, NECK.y * cm);
    let hip = vec2f(nose + HIP.x * cm, HIP.y * cm);
    if (leg) {
      let walking = ground.y > 0.0;
      let at = ground.y + select(0.0, 3.14159, left < 0.0);
      local.x += select(0.35 * left, STRIDE * sin(at), walking) * leg_cm * m.at;
      local.z += select(0.0, STEP_UP * max(cos(at), 0.0), walking) * leg_cm * m.at * m.at;
    } else {
      if (part == SP_BODY) {
        let full = 1.0 - smoothstep(nose - 4.0 * cm, nose - 2.0 * cm, m.pos.x); // not its head
        local = vec3f(local.x, local.y * mix(1.0, stance.plump.x, full), local.z * mix(1.0, stance.plump.y, full));
      } else if (part == SP_TAIL) {
        local.z *= 2.5; // closed, its feathers lie one over another
        let root = kind.tail_root;
        local.x = root + (local.x - root) * 0.8;
      }
      if (part == SP_BODY || part == SP_BILL) {
        let on_neck = smoothstep(nose - 4.4 * cm, nose - 1.8 * cm, m.pos.x);
        // (Sitting, it looks out as level as standing.)
        let level = stance.head.x + (stance.pitch.x - SIT_PITCH) * ground.z;
        let head = mix(level, stance.head.y, ground.x) * on_neck;
        // (An eider's neck is raised in its rings already.)
        local.z += select(RAISED, 0.0, eider) * (1.0 - ground.x) * on_neck * cm;
        local = turned(local, neck, head);
        normal = turned(normal, vec2f(0.0), head);
      }
      let pitch = mix(mix(stance.pitch.x, stance.pitch.y, ground.x), select(SIT_PITCH, 0.0, eider), ground.z);
      local = turned(local, hip, pitch);
      normal = turned(normal, vec2f(0.0), pitch);
    }
    if (leg) {
      // Its legs fold away under it as it sits down.
      local = mix(local, vec3f(hip.x, 0.0, hip.y), ground.z);
    }
    // Its feet where it is, or its belly.
    local.z += mix(GROUND.x * cm + GROUND.y * leg_cm, SIT_DEEP * stance.plump.y * cm * select(1.0, 0.5, eider), ground.z);
  } else if (leg) {
    local = vec3f(nose + HIP.x * cm, 0.0, 0.0); // tucked away in flight
  }
  var scale = 1.0;
  if (!is3d) {
    scale = 1.0 + 0.12 * w.x * w.z; // as bird_vertex
  }
  let world = pos + frame * local * size * scale;

  var out: VOut;
  out.pos = p.view_proj * vec4f(world, 1.0);
  if (!is3d) {
    // Seen from below, its underside is nearest. (Every bird in 2D is at
    // the same depth, so draw order alone would decide.) Birds of prey,
    // drawn at 0.5, stay in front.
    out.pos.z = (0.55 + 0.05 * clamp(height * 3.0, -1.0, 1.0)) * out.pos.w;
  }
  out.height = out.pos.y / out.pos.w * 0.5 + 0.5;
  // Its upper side shows its back, its underside its belly (see fs_species).
  // (A folded wing's upper side faces out.)
  out.shade = smoothstep(-0.35, 0.35, select(normal.z, select(-1.0, 1.0, m.normal.z >= 0.0), shut && beats > 0.0));
  out.fog = p.fog * smoothstep(p.fog_start, p.fog_end, distance(world, p.eye));
  out.alarm = 0.0;
  out.local = vec4f(m.pos, m.at);
  out.part = part;
  if (is3d) {
    let n = normalize(frame * normal);
    let to_eye = normalize(p.eye - world);
    let sun = look.sun.xyz;
    let strength = look.light.w;
    out.view = world - p.eye;
    out.lit = max(dot(n, sun), 0.0) * strength;
    let behind = max(-dot(to_eye, sun), 0.0);
    out.through = pow(behind, 4.0) * max(-dot(n, sun), 0.0) * strength * beats;
  }
  return out;
}

// --- Plumage. Each kind's feathers are drawn from where on it a point is
// (VOut.local), so they stay put as it beats its wings, and fade toward
// their mean colour where too small to see, rather than shimmer. ---

fn sp_hash(c: vec2f) -> f32 {
  return fract(sin(dot(c, vec2f(127.1, 311.7))) * 43758.5453);
}

// Smooth value noise, 0 to 1, varying over about a unit of `p`.
fn sp_noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sp_hash(i), sp_hash(i + vec2f(1.0, 0.0)), u.x), mix(sp_hash(i + vec2f(0.0, 1.0)), sp_hash(i + vec2f(1.0, 1.0)), u.x), u.y);
}

// One layer of spots: cells of `cell`, each with a spot set anywhere in it
// and sized at random up to `radius` (of a cell), `share` of them having one.
fn sp_spot_layer(g: vec2f, radius: f32, share: f32) -> f32 {
  let id = floor(g);
  let f = fract(g) - 0.5;
  let size = radius * (0.45 + 0.55 * sp_hash(id + 5.1)) * select(0.0, 1.0, sp_hash(id + 9.7) < share);
  let jitter = (vec2f(sp_hash(id), sp_hash(id + 17.3)) - 0.5) * (1.0 - 2.0 * size);
  // Each spot a little oval, turned its own way: a feather's pale tip.
  let turn = sp_hash(id + 3.3) * 6.2832;
  let d = f - jitter;
  let r = vec2f(d.x * cos(turn) + d.y * sin(turn), (d.y * cos(turn) - d.x * sin(turn)) * 1.4);
  return 1.0 - smoothstep(size * 0.65, size, length(r));
}

// Spots scattered without rows or columns: two layers of cells, one turned
// and finer, over ground that is itself warped, so no two lie in a line or
// the same distance apart. 1 in a spot; they fade to their mean as `detail`
// does. (No derivatives here: these are called where the part varies.)
fn sp_spots(at: vec2f, cell: vec2f, radius: f32, share: f32, detail: f32) -> f32 {
  var g = at / cell;
  g += 0.6 * vec2f(sp_noise(g * 0.37 + 4.1), sp_noise(g * 0.37 + 9.2)) - 0.3;
  let h = mat2x2f(0.8, 0.6, -0.6, 0.8) * g * 1.37 + 0.5;
  let spot = max(sp_spot_layer(g, radius, share * 0.75), sp_spot_layer(h, radius * 0.85, share * 0.45));
  let mean = 3.14159 * radius * radius * 0.5 * share;
  return mix(mean, spot, detail);
}

// Where along `t` a row of `n` feathers falls, its rows unevenly spaced and
// bending as `s` (across them) changes, as feathers overlap and fan: no two
// rows parallel or the same distance apart. Its whole part is the feather's
// number, its fraction how far across it.
fn sp_rows(t: f32, s: f32, n: f32) -> f32 {
  let u = t * n;
  // Spacing varying by up to about a half, its rise kept positive.
  let uneven = 0.3 * sin(u * 1.37 + 2.1) + 0.18 * sin(u * 2.71 + 0.4);
  // Each row bowed, and swung across the part, by its own amount.
  let bend = (0.35 + 0.3 * sin(u * 0.83 + 1.3)) * (s - 0.5) * (s - 0.5) + (0.12 * sin(u * 1.9) + 0.45) * (s - 0.5);
  return u + uneven + bend + 0.05 * (sp_noise(vec2f(u * 1.7, s * 3.0)) - 0.5);
}

// Rows of feathers along `t` (`n` of them, bending with `s`): 1 at each one's
// pale edge, about `width` of a feather wide, each its own width; fading to
// their mean.
fn sp_edges(t: f32, s: f32, n: f32, width: f32, detail: f32) -> f32 {
  let r = sp_rows(t, s, n);
  let own = width * (0.65 + 0.7 * sp_hash(vec2f(floor(r), n)));
  let f = fract(r);
  // Worn and overlapped, an edge shows more in places than in others.
  let worn = 0.45 + 0.55 * smoothstep(0.2, 0.7, sp_noise(vec2f(r * 1.3, s * 5.0)));
  let edge = smoothstep(1.0 - own - 0.06, 1.0 - own + 0.02, f) * worn;
  return mix(width * 0.75, edge, detail);
}

// The thin dark lines between flight feathers, out along a wing (`t`, `n`
// feathers, bending with `s`): 1 on a line, each line its own strength.
fn sp_gaps(t: f32, s: f32, n: f32, detail: f32) -> f32 {
  let r = sp_rows(t, s, n);
  let f = abs(fract(r) - 0.5) * 2.0;
  let strength = 0.55 + 0.45 * sp_hash(vec2f(floor(r + 0.5), n + 1.0));
  return smoothstep(0.8, 0.95, f) * strength * detail;
}

// Where on a kind's wing: out from its root (0) to its tip (1), and its wrist's.
struct WingAt {
  out: f32,
  wrist: f32,
  chord: f32, // across it: 0 at its leading edge, 1 at its trailing edge
  hand: bool, // past the wrist, or a finger
  // Which way its flight feathers lie: across its arm, out along it, but
  // fanned out from its wrist across its hand, as primaries are.
  feather: f32,
}

fn wing_at(q: vec4f, part: u32, kind: Kind) -> WingAt {
  var a: WingAt;
  a.out = clamp((abs(q.y) - kind.root) / max(kind.half_span - kind.root, 1e-4), 0.0, 1.0);
  a.wrist = clamp((kind.wrist - kind.root) / max(kind.half_span - kind.root, 1e-4), 0.0, 1.0);
  a.chord = q.w;
  if (part == SP_FINGER) {
    a.out = max(a.out, a.wrist + 0.05);
    a.chord = 0.6;
  }
  a.hand = a.out > a.wrist;
  a.feather = a.out;
  if (a.hand) {
    a.feather = a.wrist + (a.out - a.wrist) / (0.3 + 0.7 * clamp(a.chord, 0.0, 1.0));
  }
  return a;
}

// 1 in its eye, which `eye_r` round; 0 elsewhere.
fn in_eye(q: vec4f, kind: Kind) -> f32 {
  let d = distance(vec3f(q.x, abs(q.y), q.z), kind.eye) / kind.eye_r;
  return 1.0 - smoothstep(0.85, 1.0, d);
}
// Its pupil, dark in the middle of its eye.
fn in_pupil(q: vec4f, kind: Kind) -> f32 {
  let d = distance(vec3f(q.x, abs(q.y), q.z), kind.eye) / kind.eye_r;
  return 1.0 - smoothstep(0.4, 0.55, d);
}

// How far along its head, body and tail: 1 on its head, ahead of its nape.
fn on_head(q: vec4f, kind: Kind) -> f32 {
  return smoothstep(kind.nape - 0.02, kind.nape + 0.02, q.x);
}

// A winter starling, as murmurations are: glossy black, sheened purple and
// green, spotted all over: buff above, larger and white beneath; its wing and
// tail feathers dark, fringed buff; beneath, its wings grey-brown, their
// coverts edged pale. Bill dark.
fn starling_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let black = vec3f(0.035, 0.035, 0.04);
  let buff = vec3f(0.62, 0.5, 0.34);
  let white = vec3f(0.78, 0.76, 0.72);
  var above = black;
  var below = black;
  let head = on_head(q, kind);
  if (part == SP_BODY) {
    // Spots, smaller on its head, thick on its back and belly.
    let fine = mix(1.0, 0.6, head);
    let up = sp_spots(q.xy, vec2f(0.045, 0.04) * fine, 0.2, 0.85, detail);
    let down = sp_spots(q.xy, vec2f(0.05, 0.045) * fine, 0.26, 0.9, detail);
    above = mix(black, buff, up);
    below = mix(black, white, down);
  } else if (part == SP_WING || part == SP_FINGER) {
    let a = wing_at(q, part, kind);
    let flight = smoothstep(0.35, 0.5, a.chord) + select(0.0, 1.0, a.hand && a.chord > 0.25);
    // Above, its coverts spotted buff at their tips; its flight feathers
    // fringed buff along their edges.
    // (Its coverts' tips are spots, scattered as its body's are, not rows.)
    let covert_tips = sp_spots(q.xy, vec2f(0.05, 0.04), 0.22, 0.8, detail) * (1.0 - clamp(flight, 0.0, 1.0));
    let fringe = sp_edges(a.feather, a.chord, select(9.0, 10.0, a.hand), 0.07, detail) * clamp(flight, 0.0, 1.0);
    above = mix(black, buff, max(0.75 * covert_tips, 0.45 * fringe) + 0.3 * smoothstep(0.88, 1.0, a.chord) * (0.6 + 0.4 * sp_noise(vec2f(a.out * 31.0, 2.0))));
    let grey = vec3f(0.24, 0.22, 0.2);
    below = mix(mix(grey * 0.75, grey, clamp(flight, 0.0, 1.0)), vec3f(0.5, 0.46, 0.4), 0.6 * covert_tips);
    below = mix(below, below * 0.6, sp_gaps(a.feather, a.chord, 10.0, detail) * clamp(flight, 0.0, 1.0));
  } else if (part == SP_TAIL) {
    let edge = sp_edges(abs(q.y) / max(kind.half_span * 0.13 * mix(0.4, 1.0, q.w), 1e-4), q.w, 3.0, 0.08, detail);
    above = mix(black, buff, max(0.45 * edge, 0.6 * smoothstep(0.9, 1.0, q.w)));
    below = mix(vec3f(0.12, 0.11, 0.1), white, 0.5 * smoothstep(0.85, 1.0, q.w));
  } else if (part == SP_BILL) {
    above = vec3f(0.1, 0.09, 0.08);
    below = above;
  }
  var eye = in_eye(q, kind);
  if (part == SP_LEG) { // pinkish brown, its thighs feathered dark
    above = mix(black, vec3f(0.38, 0.17, 0.12), smoothstep(0.25, 0.45, q.w));
    below = above;
    eye = 0.0;
  }
  above = mix(above, vec3f(0.03, 0.025, 0.02), eye);
  below = mix(below, vec3f(0.03, 0.025, 0.02), eye);
  return Plumage(above, below);
}

// A rook: all glossy black, sheened blue and purple, beneath as well; the
// bare, whitish-grey skin of its face round the base of its grey bill.
fn rook_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let black = vec3f(0.03, 0.03, 0.04);
  var above = black;
  var below = black * 1.1;
  if (part == SP_WING || part == SP_FINGER) {
    let a = wing_at(q, part, kind);
    // The lines between its flight feathers, and between its splayed fingers.
    let gaps = sp_gaps(a.feather, a.chord, select(10.0, 0.0, part == SP_FINGER), detail) * smoothstep(0.4, 0.6, a.chord);
    above = mix(black, black * 0.6, gaps);
    below = mix(vec3f(0.045, 0.045, 0.05), vec3f(0.03, 0.03, 0.035), gaps);
  } else if (part == SP_BODY) {
    // Its face: bare from the eye forward round the bill, and down its chin.
    let face = smoothstep(kind.bill_base - 0.55 * kind.bill_length, kind.bill_base - 0.2 * kind.bill_length, q.x);
    let skin = vec3f(0.58, 0.57, 0.56);
    let low = smoothstep(kind.eye.z + kind.eye_r * 0.5, kind.eye.z - kind.eye_r, q.z);
    above = mix(black, skin, face * low);
    below = mix(below, skin, face);
  } else if (part == SP_BILL) {
    let bill = mix(vec3f(0.42, 0.41, 0.4), vec3f(0.12, 0.12, 0.13), smoothstep(0.3, 1.0, q.w));
    above = bill;
    below = bill;
  }
  let eye = in_eye(q, kind);
  above = mix(above, vec3f(0.04, 0.035, 0.03), eye);
  below = mix(below, vec3f(0.04, 0.035, 0.03), eye);
  return Plumage(above, below);
}

// A jackdaw: a black cap and face, its nape and the sides of its neck grey;
// its back and wings black, sheened a little blue; beneath, dark slate grey,
// its wings grey-black beneath. A pale, silvery eye; a short black bill.
fn jackdaw_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let black = vec3f(0.035, 0.035, 0.045);
  let slate = vec3f(0.12, 0.12, 0.14);
  let grey = vec3f(0.42, 0.42, 0.45);
  var above = black * 1.3;
  var below = slate;
  if (part == SP_BODY) {
    // Its grey shawl: the nape and neck, behind its black cap and face.
    let shawl = smoothstep(kind.nape - 0.12, kind.nape - 0.04, q.x) * (1.0 - smoothstep(kind.eye.x - kind.eye_r * 1.5, kind.eye.x - kind.eye_r * 0.4, q.x));
    let cap = smoothstep(kind.eye.z, kind.eye.z + kind.eye_r * 2.0, q.z) * smoothstep(kind.nape - 0.05, kind.eye.x, q.x);
    above = mix(slate * 1.1, grey, shawl * (1.0 - cap));
    below = mix(slate, grey * 0.85, shawl * smoothstep(-0.02, kind.eye.z, q.z));
    below = mix(below, black, smoothstep(kind.eye.x - 0.02, kind.bill_base, q.x)); // a black chin
  } else if (part == SP_WING || part == SP_FINGER) {
    let a = wing_at(q, part, kind);
    let gaps = sp_gaps(a.feather, a.chord, select(10.0, 0.0, part == SP_FINGER), detail) * smoothstep(0.4, 0.6, a.chord);
    above = mix(black, black * 0.6, gaps);
    below = mix(vec3f(0.1, 0.1, 0.115), vec3f(0.06, 0.06, 0.07), smoothstep(0.4, 0.6, a.chord)); // coverts grey, flight feathers darker
  } else if (part == SP_TAIL) {
    above = black;
    below = black * 1.4;
  } else if (part == SP_BILL) {
    above = vec3f(0.05, 0.05, 0.055);
    below = above;
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.85, 0.87, 0.9), vec3f(0.03, 0.03, 0.03), in_pupil(q, kind) * 0.7);
  above = mix(above, iris, eye);
  below = mix(below, iris, eye);
  return Plumage(above, below);
}

// A swift: sooty blackish brown all over, a little paler on its inner wing
// above, with a whitish throat; its feathers finely fringed paler beneath.
fn swift_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let sooty = vec3f(0.085, 0.072, 0.062);
  var above = sooty;
  var below = sooty * 1.15;
  if (part == SP_BODY) {
    let throat = smoothstep(kind.breast + 0.02, kind.eye.x - 0.02, q.x) * smoothstep(kind.eye.z, kind.eye.z - kind.eye_r * 2.5, q.z);
    let scallop = sp_edges(q.x, abs(q.y) * 12.0, 30.0, 0.18, detail) * 0.25;
    below = mix(mix(below, below * 1.6, scallop), vec3f(0.55, 0.52, 0.48), throat);
    above = mix(sooty, sooty * 0.8, on_head(q, kind) * 0.3);
  } else if (part == SP_WING) {
    let a = wing_at(q, part, kind);
    // Its secondaries and inner primaries a little paler than its back and
    // outer hand; beneath, its flight feathers paler than its coverts.
    let pale = smoothstep(0.45, 0.6, a.chord) * (1.0 - smoothstep(0.35, 0.75, a.out));
    above = mix(sooty, sooty * 1.55, pale);
    below = mix(sooty * 0.9, sooty * 1.65, smoothstep(0.4, 0.55, a.chord));
    let gaps = sp_gaps(a.feather, a.chord, 10.0, detail) * smoothstep(0.45, 0.6, a.chord);
    above = mix(above, above * 0.65, gaps);
    below = mix(below, below * 0.7, gaps);
  }
  let eye = in_eye(q, kind);
  above = mix(above, vec3f(0.02, 0.02, 0.02), eye);
  below = mix(below, vec3f(0.02, 0.02, 0.02), eye);
  return Plumage(above, below);
}

// A woodpigeon: a blue-grey head; a white patch on each side of its neck,
// glossed green above it; its back grey-brown, its rump blue-grey; a white
// crescent across each wing, from the wrist back over its coverts, and a
// blackish hand; its tail grey with a broad black end. Beneath, a mauve-pink
// breast, a pale grey belly, grey wings, and a broad pale band across the
// middle of its dark tail. A pink bill tipped yellow; a pale yellow eye.
fn woodpigeon_plumage(q: vec4f, part: u32, kind: Kind, detail: f32, sheen: f32) -> Plumage {
  let blue = vec3f(0.25, 0.29, 0.37);
  let back = vec3f(0.22, 0.21, 0.21);
  let mauve = vec3f(0.42, 0.27, 0.29);
  let belly = vec3f(0.5, 0.5, 0.53);
  let dark = vec3f(0.045, 0.045, 0.055);
  let white = vec3f(0.92, 0.92, 0.9);
  var above = back;
  var below = belly;
  // Where on the bird, in the real one's centimetres.
  let x = (q.x - kind.bill_base) / kind.cm;
  let side = abs(q.y) / kind.cm;
  let high = q.z / kind.cm;
  if (part == SP_BODY) {
    let head = on_head(q, kind);
    let breast = smoothstep(-17.0, -10.0, x);
    let rump = smoothstep(-17.0, -20.0, x);
    above = mix(mix(back, blue * 1.15, rump), blue, head);
    below = mix(mix(belly, mauve, breast), blue, head);
    // Its neck: glossed, and the white patch behind the gloss.
    let neck = smoothstep(-3.0, -3.8, x) * smoothstep(-7.4, -6.4, x);
    let gloss = mix(vec3f(0.14, 0.34, 0.24), vec3f(0.34, 0.2, 0.36), sheen);
    let glossy = neck * smoothstep(-0.2, 0.8, high) * (1.0 - smoothstep(-4.4, -5.0, x) * 0.6);
    above = mix(above, gloss, glossy);
    below = mix(below, gloss, glossy * 0.5);
    let patch_at = vec2f((x + 5.3) / 1.2, (high - 0.4) / 1.3);
    let neck_patch = (1.0 - smoothstep(0.75, 1.0, length(patch_at))) * smoothstep(0.55, 0.9, side);
    above = mix(above, white, neck_patch);
    below = mix(below, white, neck_patch);
  } else if (part == SP_WING) {
    let a = wing_at(q, part, kind);
    let hand = smoothstep(a.wrist - 0.04, a.wrist + 0.1, a.out + 0.12 * (a.chord - 0.5));
    let flight = smoothstep(0.6, 0.68, a.chord);
    above = mix(back * 1.05, blue * 0.55, flight);
    above = mix(above, dark, hand * smoothstep(0.12, 0.3, a.chord));
    let gaps = sp_gaps(a.feather, a.chord, 10.0, detail) * max(hand, flight);
    above = mix(above, above * 0.6, gaps);
    // The white crescent: by the wrist at its leading edge, running inward
    // as it goes back.
    let centre = a.wrist + 0.07 - 0.24 * a.chord;
    let crescent = (1.0 - smoothstep(0.04, 0.06, abs(a.out - centre))) * (1.0 - smoothstep(0.6, 0.7, a.chord));
    above = mix(above, white, crescent);
    below = mix(vec3f(0.36, 0.37, 0.41), vec3f(0.24, 0.24, 0.27), flight);
    below = mix(below, vec3f(0.11, 0.11, 0.12), smoothstep(0.75, 0.95, a.out));
    below = mix(below, below * 0.7, gaps);
  } else if (part == SP_TAIL) {
    let end = smoothstep(0.66, 0.71, q.w);
    above = mix(vec3f(0.2, 0.22, 0.27), dark, end);
    let band = smoothstep(0.36, 0.42, q.w) * (1.0 - end);
    below = mix(mix(vec3f(0.1, 0.1, 0.12), vec3f(0.74, 0.74, 0.75), band), dark, end);
  } else if (part == SP_BILL) {
    let cere = (1.0 - smoothstep(0.28, 0.36, q.w)) * smoothstep(kind.bill_z - 0.01, kind.bill_z + kind.bill_depth * 0.2, q.z);
    let horn = mix(vec3f(0.74, 0.22, 0.16), vec3f(0.82, 0.6, 0.14), smoothstep(0.45, 0.65, q.w));
    above = mix(horn, vec3f(0.86, 0.85, 0.82), cere);
    below = horn;
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.85, 0.78, 0.42), vec3f(0.02, 0.02, 0.02), in_pupil(q, kind));
  above = mix(above, iris, eye);
  below = mix(below, iris, eye);
  return Plumage(above, below);
}

// A white-throated swift: blackish brown, with a white throat and breast that
// narrows to a stripe down its belly, a white patch on each flank beside its
// rump, and a thin white edge to the back of its inner wing.
fn white_swift_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let black = vec3f(0.05, 0.043, 0.04);
  let white = vec3f(0.86, 0.85, 0.82);
  var above = black;
  var below = black * 1.15;
  let x = (q.x - kind.bill_base) / kind.cm;
  let side = abs(q.y) / kind.cm;
  let high = q.z / kind.cm;
  if (part == SP_BODY) {
    let brown = mix(black, vec3f(0.13, 0.11, 0.095), on_head(q, kind));
    above = brown;
    // Its throat and cheeks, up to its eye; then its breast, the stripe
    // narrowing toward its vent.
    let throat = (1.0 - smoothstep(-0.15, 0.1, high)) * smoothstep(-3.4, -2.6, x);
    above = mix(above, white, throat);
    let half = mix(0.3, 1.0, smoothstep(-7.5, -3.2, x));
    let stripe = (1.0 - smoothstep(half - 0.12, half + 0.12, side)) * smoothstep(-8.4, -7.6, x);
    below = mix(below, white, max(stripe, throat));
    let flank = smoothstep(-9.0, -8.5, x) * (1.0 - smoothstep(-7.0, -6.2, x)) * smoothstep(0.45, 0.65, side) * (1.0 - smoothstep(0.35, 0.6, high));
    above = mix(above, white, flank);
    below = mix(below, white, flank);
  } else if (part == SP_WING) {
    let a = wing_at(q, part, kind);
    let inner = 1.0 - smoothstep(0.28, 0.45, a.out);
    below = mix(black, black * 2.0, smoothstep(0.4, 0.55, a.chord));
    let gaps = sp_gaps(a.feather, a.chord, 10.0, detail) * smoothstep(0.45, 0.6, a.chord);
    above = mix(above, above * 0.6, gaps);
    below = mix(below, below * 0.7, gaps);
    let edge = smoothstep(0.86, 0.91, a.chord) * inner;
    above = mix(above, white, edge);
    below = mix(below, white, edge);
  }
  let eye = in_eye(q, kind);
  above = mix(above, vec3f(0.02, 0.02, 0.02), eye);
  below = mix(below, vec3f(0.02, 0.02, 0.02), eye);
  return Plumage(above, below);
}

// A male house sparrow: a grey crown; a broad chestnut stripe from behind
// its eye round its nape, a white spot behind its eye; its back warm brown,
// streaked black; a chestnut shoulder and a white wing bar, its wing feathers
// dark with rufous and buff edges; its rump greyish. Beneath, a black bib,
// pale grey cheeks and a grey-white belly; its wings greyish buff beneath.
// A dark bill.
fn sparrow_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let brown = vec3f(0.4, 0.27, 0.15);
  let streak = vec3f(0.07, 0.05, 0.04);
  let chestnut = vec3f(0.45, 0.2, 0.08);
  let grey = vec3f(0.46, 0.46, 0.46);
  let belly = vec3f(0.68, 0.67, 0.63);
  var above = brown;
  var below = belly;
  let head = on_head(q, kind);
  if (part == SP_BODY) {
    // Its back, streaked black along its length: broken dashes, each side
    // its own, of no set length or spacing.
    let along = vec2f(q.x * 13.0, q.y * 55.0 + select(0.0, 7.3, q.y < 0.0));
    let dashes = max(smoothstep(0.66, 0.76, sp_noise(along)), 0.8 * smoothstep(0.7, 0.8, sp_noise(along * vec2f(1.7, 1.3) + 11.0)));
    let streaks = mix(0.25, dashes, detail) * (1.0 - smoothstep(kind.vent + 0.05, kind.vent - 0.05, q.x)) * smoothstep(0.004, 0.012, abs(q.y));
    let back = mix(brown, streak, 0.8 * streaks);
    let rump = mix(back, vec3f(0.42, 0.38, 0.32), smoothstep(kind.vent + 0.04, kind.vent - 0.04, q.x));
    // Its head: grey crown, chestnut down its sides behind its eye.
    let side = smoothstep(kind.eye.z + kind.eye_r * 2.5, kind.eye.z, q.z + 0.4 * abs(q.y) - 0.4 * kind.eye.y);
    let behind_eye = 1.0 - smoothstep(kind.eye.x - 0.01, kind.eye.x + 0.01, q.x);
    let crown = mix(grey, chestnut, max(side * behind_eye, smoothstep(kind.nape + 0.03, kind.nape - 0.01, q.x) * head));
    let spot = 1.0 - smoothstep(kind.eye_r * 0.5, kind.eye_r * 0.8, distance(vec2f(q.x, q.z), vec2f(kind.eye.x - kind.eye_r * 2.0, kind.eye.z + kind.eye_r * 0.4)));
    var face = mix(crown, vec3f(0.85, 0.84, 0.8), spot * detail);
    face = mix(face, streak, smoothstep(kind.eye.x - 0.005, kind.bill_base, q.x) * smoothstep(kind.eye.z + kind.eye_r, kind.eye.z - kind.eye_r * 0.5, q.z)); // the black lores
    above = mix(rump, face, head);
    // Beneath: a black bib from chin to breast, pale grey cheeks, a pale belly.
    let bib = smoothstep(kind.breast - 0.04, kind.breast + 0.02, q.x) * (1.0 - smoothstep(0.03, 0.06, abs(q.y)) * head);
    let cheeks = vec3f(0.66, 0.66, 0.64);
    below = mix(mix(belly, grey * 1.2, smoothstep(0.03, 0.08, abs(q.y)) * 0.6), cheeks, head);
    below = mix(below, vec3f(0.04, 0.04, 0.045), bib);
  } else if (part == SP_WING) {
    let a = wing_at(q, part, kind);
    let dark = vec3f(0.17, 0.11, 0.07);
    // From its leading edge: chestnut lesser coverts, the black median
    // coverts tipped white, a bar; greater coverts dark, edged rufous; its
    // flight feathers dark, edged buff.
    // (The bands' borders waver, as rows of overlapping feathers end.)
    let c = a.chord + 0.025 * sin(a.out * 8.3 + 0.4) + 0.05 * (sp_noise(vec2f(a.out * 17.0, 2.0)) - 0.5);
    let lesser = 1.0 - smoothstep(0.18, 0.24, c);
    // The bar is the white tips of its median coverts: broken into its
    // feathers' tips, broader and narrower, fading out toward the wrist.
    let tips_c = c - 0.03 * sp_noise(vec2f(a.out * 41.0, 5.0));
    let bar = smoothstep(0.24, 0.27, tips_c) * (1.0 - smoothstep(0.3 + 0.03 * sp_noise(vec2f(a.out * 29.0, 8.0)), 0.34, tips_c)) * (1.0 - smoothstep(a.wrist - 0.25, a.wrist - 0.02, a.out + 0.08 * sp_noise(vec2f(a.chord * 9.0, 4.0))));
    let greater = smoothstep(0.33, 0.36, c) * (1.0 - smoothstep(0.5, 0.53, c));
    let edged = sp_edges(a.feather, a.chord, select(8.0, 9.0, a.hand), 0.16, detail);
    var wing = mix(dark, mix(dark, vec3f(0.55, 0.33, 0.16), 0.7 * edged), greater + smoothstep(0.5, 0.53, c));
    wing = mix(wing, chestnut, lesser * (1.0 - select(0.0, 0.7, a.hand)));
    above = mix(wing, vec3f(0.88, 0.86, 0.8), bar);
    below = mix(vec3f(0.58, 0.53, 0.45), vec3f(0.42, 0.39, 0.35), smoothstep(0.4, 0.55, a.chord));
    below = mix(below, below * 0.75, sp_gaps(a.feather, a.chord, 9.0, detail) * smoothstep(0.45, 0.6, a.chord));
  } else if (part == SP_TAIL) {
    // Its feathers fanned from the root: edges spread as the tail does.
    let edge = sp_edges(abs(q.y) / (0.03 * mix(0.4, 1.0, q.w)), q.w, 1.0, 0.12, detail);
    above = mix(vec3f(0.22, 0.15, 0.1), vec3f(0.45, 0.33, 0.21), 0.6 * edge);
    below = vec3f(0.36, 0.32, 0.28);
  } else if (part == SP_BILL) {
    above = vec3f(0.08, 0.075, 0.07);
    below = above;
  }
  let eye = in_eye(q, kind);
  above = mix(above, vec3f(0.04, 0.03, 0.02), eye);
  below = mix(below, vec3f(0.04, 0.03, 0.02), eye);
  return Plumage(above, below);
}

// A blue-barred feral pigeon, the rock dove's pattern: a blue-grey head; its
// neck glossed green and purple; its back and wings pale grey, two black bars
// across its inner wing; its primaries darker, tipped blackish, a dark edge
// along the back of its wing; a white rump; its tail grey with a broad black
// band at its end, the outer feathers edged white. Beneath, its breast glossed
// and its belly blue-grey; its wings white beneath, their flight feathers grey
// with dark tips. A dark bill with a white cere; an orange eye.
fn pigeon_plumage(q: vec4f, part: u32, kind: Kind, detail: f32, sheen: f32) -> Plumage {
  let blue = vec3f(0.3, 0.33, 0.4);
  let pale = vec3f(0.56, 0.59, 0.64);
  let dark = vec3f(0.07, 0.07, 0.08);
  var above = pale;
  var below = blue;
  if (part == SP_BODY) {
    let neck = smoothstep(kind.nape + 0.02, kind.nape - 0.03, q.x) * smoothstep(kind.breast - 0.1, kind.breast + 0.01, q.x);
    let gloss = mix(vec3f(0.18, 0.38, 0.26), vec3f(0.38, 0.22, 0.4), sheen);
    let rump = smoothstep(kind.vent + 0.08, kind.vent + 0.02, q.x);
    above = mix(mix(pale * 0.97, blue, on_head(q, kind)), gloss, neck);
    above = mix(above, vec3f(0.86, 0.87, 0.88), rump);
    below = mix(blue * 1.2, gloss, neck);
    below = mix(below, blue * 1.25, on_head(q, kind));
  } else if (part == SP_WING) {
    let a = wing_at(q, part, kind);
    // Two black bars across its inner wing: its greater coverts and its
    // tertials and inner secondaries.
    let arm = 1.0 - smoothstep(a.wrist - 0.2, a.wrist - 0.05, a.out);
    // They are not parallel: each bows and wavers along the wing, the rear one
    // the broader, its feathers ending unevenly.
    let c1 = a.chord - 0.04 * sin(a.out * 5.3 + 0.7) - 0.03 * (sp_noise(vec2f(a.out * 23.0, 1.0)) - 0.5);
    let c2 = a.chord + 0.05 * a.out - 0.035 * sin(a.out * 4.1 + 2.3) - 0.05 * (sp_noise(vec2f(a.out * 19.0, 7.0)) - 0.5);
    let bar = (smoothstep(0.42, 0.45, c1) * (1.0 - smoothstep(0.5, 0.53, c1)) + smoothstep(0.69, 0.72, c2) * (1.0 - smoothstep(0.8, 0.83, c2))) * arm;
    let primaries = smoothstep(a.wrist - 0.02, a.wrist + 0.1, a.out) * smoothstep(0.2, 0.35, a.chord);
    let tips = smoothstep(0.82, 0.92, a.out);
    let trailing = smoothstep(0.9, 0.96, a.chord) * (1.0 - arm * 0.5);
    above = mix(pale, vec3f(0.36, 0.38, 0.42), primaries);
    above = mix(above, dark, max(max(bar, tips * 0.85), trailing * 0.7));
    above = mix(above, above * 0.7, sp_gaps(a.feather, a.chord, 10.0, detail) * primaries);
    // Beneath: white linings, grey flight feathers, dark at the tips.
    // Its pale linings fade out unevenly, into the hand and back to its
    // grey flight feathers, rather than ending at straight edges.
    let lining_edge = 0.42 + 0.06 * sin(a.out * 6.1 + 0.5) + 0.08 * (sp_noise(vec2f(a.out * 9.0, 3.0)) - 0.5);
    let into_hand = smoothstep(a.wrist - 0.12, a.wrist + 0.12, a.out + 0.05 * sin(a.chord * 4.7));
    below = mix(vec3f(0.9, 0.9, 0.9), vec3f(0.56, 0.58, 0.62), clamp(smoothstep(lining_edge - 0.12, lining_edge + 0.1, a.chord) + 0.6 * into_hand, 0.0, 1.0));
    below = mix(below, vec3f(0.24, 0.24, 0.26), max(tips * 0.8, trailing * 0.6));
  } else if (part == SP_TAIL) {
    let band = smoothstep(0.72, 0.78, q.w);
    let outer = smoothstep(0.85, 0.95, abs(q.y) / max(0.001, kind.half_span * 0.11 + 0.2 * q.w * kind.half_span * 0.1)) * (1.0 - band);
    above = mix(mix(vec3f(0.46, 0.49, 0.55), dark, band), vec3f(0.9, 0.9, 0.9), outer * 0.8);
    below = mix(mix(vec3f(0.4, 0.42, 0.47), dark, band), vec3f(0.92, 0.92, 0.92), outer);
  } else if (part == SP_BILL) {
    let cere = (1.0 - smoothstep(0.25, 0.35, q.w)) * smoothstep(kind.bill_z - 0.01, kind.bill_z + kind.bill_depth * 0.2, q.z);
    above = mix(vec3f(0.16, 0.15, 0.15), vec3f(0.88, 0.87, 0.84), cere);
    below = vec3f(0.16, 0.15, 0.15);
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.85, 0.36, 0.1), vec3f(0.02, 0.02, 0.02), in_pupil(q, kind));
  above = mix(above, iris, eye);
  below = mix(below, iris, eye);
  return Plumage(above, below);
}

// An adult herring gull: white, its back and wings pale silver grey, the
// back of its wing edged white; the tips of its primaries black, with white
// mirrors and white tips. Beneath, white, its flight feathers greyer, the
// black of its wingtip showing through. A yellow bill, a red spot near the
// tip of its lower half; a pale eye, ringed orange.
fn gull_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let white = vec3f(0.92, 0.92, 0.9);
  let silver = vec3f(0.58, 0.62, 0.67);
  let black = vec3f(0.04, 0.04, 0.045);
  var above = white;
  var below = white;
  if (part == SP_BODY) {
    // Its mantle, between its wings.
    let mantle = smoothstep(kind.breast + 0.03, kind.breast - 0.04, q.x) * smoothstep(kind.vent - 0.04, kind.vent + 0.04, q.x);
    above = mix(white, silver, mantle * smoothstep(0.0, kind.root * 0.6, kind.root - abs(q.y) * 0.3));
  } else if (part == SP_WING) {
    let a = wing_at(q, part, kind);
    // The black tip, reaching further in along its leading edge; white
    // mirrors in its outer two primaries; white tips, the string of pearls.
    let tip = smoothstep(0.79 - 0.08 * (1.0 - a.chord), 0.83 - 0.08 * (1.0 - a.chord), a.out);
    let mirror = 1.0 - smoothstep(0.08, 0.12, distance(vec2f(a.out * 3.0, a.chord), vec2f(0.955 * 3.0, 0.45)));
    let pearls = smoothstep(0.985, 1.0, a.out) + smoothstep(0.93, 0.97, a.chord) * tip;
    let trailing = smoothstep(0.86, 0.93, a.chord) * (1.0 - tip);
    above = mix(silver, white, trailing);
    var wingtip = mix(black, white, max(mirror * detail, pearls));
    wingtip = mix(wingtip, black * 2.0, sp_gaps(a.feather, a.chord, 10.0, detail) * (1.0 - mirror));
    above = mix(above, wingtip, tip);
    above = mix(above, above * 0.9, sp_gaps(a.feather, a.chord, 10.0, detail) * smoothstep(0.4, 0.6, a.chord) * (1.0 - tip));
    below = mix(white, vec3f(0.74, 0.76, 0.78), smoothstep(0.4, 0.55, a.chord) * (1.0 - trailing));
    below = mix(below, mix(vec3f(0.12, 0.12, 0.13), white, max(mirror * detail, pearls)), tip);
  } else if (part == SP_BILL) {
    // Its red spot, on the angle under its lower half.
    let spot = (1.0 - smoothstep(0.08, 0.14, abs(q.w - 0.7))) * smoothstep(kind.bill_z, kind.bill_z - kind.bill_depth * 0.2, q.z);
    let bill = mix(vec3f(0.92, 0.75, 0.18), vec3f(0.85, 0.15, 0.06), spot);
    above = bill;
    below = bill;
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.95, 0.88, 0.55), vec3f(0.02, 0.02, 0.02), in_pupil(q, kind));
  let ring = smoothstep(0.65, 0.8, distance(vec3f(q.x, abs(q.y), q.z), kind.eye) / kind.eye_r);
  let eye_colour = mix(iris, vec3f(0.95, 0.6, 0.15), ring);
  above = mix(above, eye_colour, eye);
  below = mix(below, eye_colour, eye);
  return Plumage(above, below);
}

// A coot: slate black all over, its head blacker, its bill and the bare
// shield up its forehead ivory white, its eye red.
fn coot_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  let shade = mix(0.5, sp_noise(vec2f(q.x * 38.0 + q.z * 17.0, abs(q.y) * 29.0 - q.z * 23.0)), detail);
  var above = vec3f(0.042, 0.044, 0.052) * (0.85 + 0.3 * shade); // slaty black
  var below = above * 1.35; // greyer under
  let white = vec3f(0.86, 0.83, 0.77);
  if (part == SP_BILL) {
    above = white;
    below = white;
  }
  if (part == SP_BODY) {
    let from_eye = (vec2f(q.x, q.z) - vec2f(kind.eye.x, kind.eye.z)) / kind.cm;
    let head = smoothstep(-4.5, -2.0, from_eye.x);
    above = mix(above, vec3f(0.008, 0.008, 0.01), head);
    below = mix(below, vec3f(0.008, 0.008, 0.01), head);
    let shield = smoothstep(0.35, 0.6, from_eye.x) * smoothstep(-0.6, -0.3, from_eye.y)
      * (1.0 - smoothstep(0.8, 1.2, abs(q.y) / kind.cm));
    above = mix(above, white, shield);
    below = mix(below, white, shield);
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.35, 0.02, 0.02), vec3f(0.01, 0.01, 0.01), in_pupil(q, kind));
  above = mix(above, iris, eye);
  below = mix(below, iris, eye);
  return Plumage(above, below);
}

// A half-grown young coot: sooty on its crown and nape, speckled pale, its
// throat and the front of its neck whitish, its breast silver grey; its back
// a soft brownish grey, its sides paler; its bill horn coloured,
// dark at its tip and above its base, with no shield yet.
fn young_coot_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  // Its down lies back along it in fine tufts.
  let cm = q.xyz / kind.cm;
  let tufts = mix(0.5, sp_noise(vec2f(cm.x * 1.3 + 0.7 * cm.z, abs(cm.y) * 2.6 - cm.z * 2.2)), detail);
  let wisps = mix(0.4, sp_noise(vec2f(cm.x * 2.4, abs(cm.y) * 6.5 + cm.z * 5.5)), detail);
  let down = 0.6 * tufts + 0.4 * wisps;
  let back = mix(vec3f(0.135, 0.118, 0.106), vec3f(0.215, 0.19, 0.173), smoothstep(0.3, 0.8, down));
  let silver = vec3f(0.36, 0.36, 0.36) * (0.8 + 0.4 * down);
  var above = back;
  var below = back * 1.35;
  if (part == SP_BODY) {
    let from_eye = vec2f(q.x - kind.eye.x, q.z - kind.eye.z) / kind.cm;
    // Its head and the back of its neck sooty; before and under a line from
    // its bill down to its shoulder, whitish, and its breast silver.
    let neck = smoothstep(-5.3, -4.2, from_eye.x + 0.5 * (down - 0.5));
    let pale = smoothstep(0.7, -0.7, from_eye.y + 1.3 - 0.75 * from_eye.x + 1.0 * (down - 0.5));
    let sooty = mix(vec3f(0.036, 0.034, 0.034), vec3f(0.13, 0.125, 0.12), smoothstep(0.6, 0.95, wisps));
    let throat = mix(silver, vec3f(0.46, 0.45, 0.43) * (0.8 + 0.4 * wisps), smoothstep(-5.5, -3.0, from_eye.y));
    let front = mix(sooty, throat, pale);
    above = mix(above, front, neck);
    below = mix(below, front, neck);
  } else if (part == SP_BILL) {
    let horn = vec3f(0.52, 0.45, 0.38);
    let dark = max(smoothstep(0.75, 0.95, q.w), 0.8 * smoothstep(0.3, 0.05, q.w) * smoothstep(0.0, 0.3, (q.z - kind.eye.z) / kind.cm + 0.5));
    above = mix(horn, vec3f(0.07, 0.06, 0.055), dark);
    below = above;
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.07, 0.04, 0.025), vec3f(0.01, 0.01, 0.01), in_pupil(q, kind));
  above = mix(above, iris, eye);
  below = mix(below, iris, eye);
  return Plumage(above, below);
}

// A rock ptarmigan in winter: white all over, to the toes, but for its tail,
// black outside the white feathers that lie over its middle; its short black
// bill and, a cock's, the black stripe from it through the eye, with a red
// comb above; and the dark shafts of its primaries.
fn ptarmigan_plumage(q: vec4f, part: u32, kind: Kind, detail: f32) -> Plumage {
  // Never one flat white: its feathers lie in faint, irregular shades.
  let shade = mix(0.5, sp_noise(vec2f(q.x * 38.0 + q.z * 17.0, abs(q.y) * 29.0 - q.z * 23.0)), detail);
  let white = vec3f(0.9, 0.91, 0.92) * (0.95 + 0.08 * shade);
  let black = vec3f(0.025, 0.025, 0.03);
  // Against snow it must still show: its underside and low on its sides take
  // the blue-grey of shaded white, and its folded wing's feathers are edged.
  let shaded = vec3f(0.6, 0.66, 0.79);
  var above = white;
  var below = mix(white, shaded, 0.85);
  if (part == SP_BODY) {
    let low = smoothstep(0.5, -3.5, q.z / kind.cm + 1.2 * (shade - 0.5));
    above = mix(above, shaded, 0.7 * low);
  }
  if (part == SP_WING || part == SP_FINGER) {
    let a = wing_at(q, part, kind);
    let primaries = smoothstep(a.wrist - 0.02, a.wrist + 0.12, a.out) * smoothstep(0.15, 0.4, a.chord);
    let shafts = sp_gaps(a.feather, a.chord, 10.0, detail) * primaries;
    above = mix(white, vec3f(0.35, 0.33, 0.31), shafts * 0.6);
    below = mix(below, vec3f(0.5, 0.49, 0.48), shafts * 0.35);
    let edges = sp_edges(a.chord, a.out, 5.0, 0.3, detail) * (1.0 - primaries);
    above = mix(above, shaded, 0.22 * edges + 0.3 * smoothstep(0.75, 0.95, a.chord) * (1.0 - primaries));
  } else if (part == SP_TAIL) {
    let half = kind.cm * (2.2 + 2.4 * pow(clamp(q.w, 0.0, 1.0), 0.8));
    let across = abs(q.y) / half;
    let ragged = 0.12 * (sp_noise(vec2f(q.y * 70.0, q.w * 6.0)) - 0.5);
    let covered = (1.0 - smoothstep(0.55, 0.75, across + ragged)) * (1.0 - smoothstep(0.8, 0.95, q.w + ragged));
    above = mix(black, white, covered);
    below = mix(white, black, smoothstep(0.2, 0.35, q.w + ragged));
  } else if (part == SP_BILL) {
    above = black;
    below = black;
  }
  if (part == SP_BODY || part == SP_BILL) {
    // Where it is from its eye, in cm: forward, and up.
    let from_eye = (vec2f(q.x, q.z) - vec2f(kind.eye.x, kind.eye.z)) / kind.cm;
    let side = smoothstep(0.3, 0.8, abs(q.y) / kind.cm);
    if (part == SP_BODY) {
      let along = smoothstep(-1.5, -0.9, from_eye.x);
      let stripe = along * (1.0 - smoothstep(0.32, 0.55, abs(from_eye.y - 0.08 * from_eye.x))) * side;
      above = mix(above, black, stripe);
      below = mix(below, black, stripe);
      let comb = 1.0 - smoothstep(0.7, 1.0, length((from_eye - vec2f(-0.1, 0.8)) * vec2f(1.0, 2.6)));
      above = mix(above, vec3f(0.62, 0.07, 0.05), comb * side);
      below = mix(below, vec3f(0.62, 0.07, 0.05), comb * side);
    }
  }
  let eye = in_eye(q, kind);
  let iris = mix(vec3f(0.09, 0.05, 0.035), vec3f(0.01, 0.01, 0.01), in_pupil(q, kind));
  above = mix(above, iris, eye);
  below = mix(below, iris, eye);
  return Plumage(above, below);
}

// The legs of the rest, feathered above and bare below: a rook's and a
// jackdaw's black, a sparrow's pale brown, a pigeon's red, a herring gull's
// pink; a ptarmigan's feathered white to its toes. `down`: how far down one is, 0 to 1.
// A common eider, on the water. The drake: white head, neck and back, a black
// cap down to its eye, split behind by a white line, a pale green nape, a
// creamy pink breast, black flanks, belly, rump and tail, and a white patch
// ahead of its rump. The duck: warm brown, her head finely speckled, her body
// closely barred dark and rufous buff. Both bills a long wedge running back
// toward the eye, pale at its nail.
fn eider_plumage(q: vec4f, part: u32, kind: Kind, detail: f32, drake: bool) -> Plumage {
  // (From the base of its bill, as it is measured: its mesh is not.)
  let cm = (q.xyz - vec3f(kind.bill_base, 0.0, 0.0)) / kind.cm;
  let side = abs(cm.y);
  // Ragged, so no edge of colour runs straight.
  let ragged = (sp_noise(vec2f(cm.x * 1.3 + side * 0.7, cm.z * 1.3 - side)) - 0.5) * mix(0.3, 1.0, detail);
  let white = vec3f(0.82, 0.82, 0.78);
  let black = vec3f(0.012, 0.012, 0.014);
  let dark = vec3f(0.06, 0.036, 0.02);
  let buff = vec3f(0.42, 0.27, 0.13);
  var colour: vec3f;
  if (drake) {
    colour = white;
    if (part == SP_BODY) {
      // Its breast, creamy pink, under the white of its neck.
      let breast = smoothstep(-16.0, -12.0, cm.x + ragged * 2.0) * (1.0 - smoothstep(3.0, 7.0, cm.z + ragged * 2.5));
      colour = mix(colour, vec3f(0.78, 0.65, 0.52), breast);
      // Black from its flanks down and from its rump back.
      let flank = (1.0 - smoothstep(1.4, 2.4, cm.z + ragged * 1.6 - 1.8 * smoothstep(-22.0, -31.0, cm.x)))
        * (1.0 - smoothstep(-14.5, -11.5, cm.x + ragged * 2.0));
      let rump = 1.0 - smoothstep(-32.5, -30.5, cm.x + ragged * 1.5);
      colour = mix(colour, black, max(flank, rump));
      let patch_ = 1.0 - smoothstep(0.75, 1.0, length((vec2f(cm.x, cm.z) - vec2f(-31.5, -0.4)) / vec2f(3.6, 2.8)) + 0.2 * ragged);
      colour = mix(colour, white, patch_);
      // Its nape, pale green.
      let nape = 1.0 - smoothstep(0.7, 1.15, length((vec2f(cm.x, cm.z) - vec2f(-7.6, 15.0)) / vec2f(2.2, 2.8)) + 0.3 * ragged);
      colour = mix(colour, vec3f(0.34, 0.55, 0.27), nape);
      // Its cap: black down to the level of its eye, sloping up behind,
      // with a white line along the middle of it from the crown back.
      let low = 15.9 - 0.12 * clamp(-cm.x - 3.0, 0.0, 6.0) + 0.5 * ragged;
      let cap = smoothstep(low - 0.2, low + 0.2, cm.z + 0.35 * max(cm.x + 3.0, 0.0)) * smoothstep(-7.6, -6.6, cm.x + ragged);
      let stripe = (1.0 - smoothstep(0.25, 0.55, side + 0.15 * ragged)) * (1.0 - smoothstep(-4.5, -3.0, cm.x));
      colour = mix(colour, black, cap * (1.0 - stripe));
    }
    if (part == SP_WING) {
      // Folded: white over its back, its long black flight feathers behind
      // and along its lower edge.
      let wing = wing_at(q, part, kind);
      let primary = smoothstep(0.66, 0.72, wing.out + 0.08 * ragged);
      let lower = 1.0 - smoothstep(0.28, 0.42, wing.chord + 0.12 * ragged);
      colour = mix(white * (1.0 - 0.12 * sp_gaps(wing.chord, wing.out, 7.0, detail)), black, max(primary, lower));
    }
    if (part == SP_TAIL || part == SP_FINGER) {
      colour = black;
    }
  } else {
    // Each feather barred in a crescent of its own, set half a feather off
    // from the row ahead, so no bar runs on round her.
    let along = -cm.x / 1.7 + 0.7 * sp_noise(cm.xz * 0.45 + side * 0.3);
    let row = floor(along);
    let over = (cm.z + side) / 1.8 + 0.5 * row + 0.5 * sp_noise(cm.zx * 0.6);
    let feather = vec2f(row, floor(over));
    let bow = 2.0 * fract(over) - 1.0;
    let at_ = fract(along - 0.4 * bow * bow);
    let bar = smoothstep(0.52, 0.64, at_) * (1.0 - smoothstep(0.9, 1.0, at_));
    let pale = 0.35 + 0.65 * sp_hash(feather);
    colour = mix(dark, buff, mix(0.22, bar * pale, detail));
    if (part == SP_BODY) {
      let speckle = sp_spots(vec2f(cm.x + side * 0.6, cm.z), vec2f(0.55, 0.4), 0.34, 0.7, detail);
      let head = mix(vec3f(0.14, 0.085, 0.043), vec3f(0.34, 0.22, 0.115), speckle);
      // Her crown darker.
      let crown = smoothstep(16.2, 17.4, cm.z + 0.6 * ragged);
      colour = mix(colour, mix(head, dark, 0.65 * crown), smoothstep(-14.0, -8.0, cm.x + 0.25 * cm.z + ragged * 2.0));
    }
    if (part == SP_WING) {
      let wing = wing_at(q, part, kind);
      // Her tertials, long and rufous with pale edges, and her dark flight
      // feathers behind them.
      let tertial = smoothstep(0.5, 0.65, wing.chord) * smoothstep(0.35, 0.5, wing.out);
      colour = mix(colour, mix(vec3f(0.17, 0.085, 0.032), vec3f(0.55, 0.43, 0.25), sp_edges(wing.chord, wing.out, 7.0, 0.24, detail)), tertial);
      colour = mix(colour, dark * 0.8, smoothstep(0.72, 0.8, wing.out + 0.08 * ragged));
    }
    if (part == SP_TAIL || part == SP_FINGER) {
      colour = dark;
    }
  }
  // Its bill, and the lobe of it running back up toward its eye.
  let horn = select(vec3f(0.09, 0.11, 0.11), vec3f(0.36, 0.34, 0.12), drake);
  if (part == SP_BILL) {
    colour = mix(horn, vec3f(0.55, 0.5, 0.36), smoothstep(0.8, 0.9, q.w));
    let nostril = 1.0 - smoothstep(0.7, 1.0, length((vec2f(cm.x, cm.z) - vec2f(2.2, 12.9)) / vec2f(0.75, 0.25)));
    colour = mix(colour, black, nostril * step(0.1, side));
  }
  if (part == SP_BODY) {
    let back = -cm.x; // cm behind the base of its bill
    let line = 14.1 + 0.5 * back;
    let lobe = (1.0 - smoothstep(0.75, 1.05, abs(cm.z - line) / max(1.1 - 0.35 * back, 0.05))) * (1.0 - smoothstep(2.2, 2.9, back));
    colour = mix(colour, horn, lobe);
  }
  let eye = in_eye(q, kind);
  colour = mix(colour, vec3f(0.006, 0.005, 0.004), eye);
  return Plumage(colour, colour);
}

fn legs_of(which: u32, down: f32) -> Plumage {
  var thigh = vec3f(0.035, 0.035, 0.045);
  var bare = vec3f(0.045, 0.045, 0.05);
  switch (which) {
    case SP_JACKDAW: { thigh = vec3f(0.11, 0.11, 0.13); }
    case SP_SPARROW: { thigh = vec3f(0.55, 0.54, 0.5); bare = vec3f(0.5, 0.33, 0.25); }
    case SP_PIGEON: { thigh = vec3f(0.3, 0.33, 0.4); bare = vec3f(0.55, 0.12, 0.11); }
    case SP_GULL: { thigh = vec3f(0.9, 0.9, 0.88); bare = vec3f(0.78, 0.5, 0.48); }
    case SP_WOODPIGEON: { thigh = vec3f(0.42, 0.4, 0.42); bare = vec3f(0.6, 0.16, 0.17); }
    case SP_COOT, SP_YOUNG_COOT: { bare = vec3f(0.3, 0.36, 0.22); }
    case SP_EIDER: { bare = vec3f(0.25, 0.22, 0.07); }
    case SP_PTARMIGAN: { thigh = vec3f(0.88, 0.89, 0.9); bare = vec3f(0.82, 0.81, 0.77); }
    default: {}
  }
  let colour = mix(thigh, bare, smoothstep(0.25, 0.45, down));
  return Plumage(colour, colour);
}

@fragment
fn fs_species(in: VOut) -> @location(0) vec4f {
  let q = in.local;
  let kind = kind_at(kind_base());
  let which = kind_index();
  // How much of a feather a pixel covers: past a few, its pattern fades.
  let detail = 1.0 - smoothstep(0.004, 0.018, length(fwidth(q.xyz)));
  // An iridescent sheen, its hue turning with the light on it.
  // (Noise, not a wave, so it lies in patches rather than stripes.)
  // Only the pigeons and the glossy black birds have one.
  let glossy = in.part != SP_BILL && in.part != SP_LEG && (which == SP_STARLING || which == SP_ROOK || which == SP_JACKDAW);
  var sheen = 0.0;
  if (((which == SP_PIGEON || which == SP_WOODPIGEON) && in.part != SP_LEG) || (glossy && look.sun.w > 0.5)) {
    sheen = smoothstep(0.25, 0.75, 0.6 * sp_noise(q.xy * 55.0 + vec2f(in.lit * 4.0, in.lit * 2.0)) + 0.4 * sp_noise(q.yx * 140.0));
  }
  var look_of: Plumage;
  switch (which) {
    case SP_STARLING: { look_of = starling_plumage(q, in.part, kind, detail); }
    case SP_ROOK: { look_of = rook_plumage(q, in.part, kind, detail); }
    case SP_JACKDAW: { look_of = jackdaw_plumage(q, in.part, kind, detail); }
    case SP_SWIFT: { look_of = swift_plumage(q, in.part, kind, detail); }
    case SP_SPARROW: { look_of = sparrow_plumage(q, in.part, kind, detail); }
    case SP_PIGEON: { look_of = pigeon_plumage(q, in.part, kind, detail, sheen); }
    case SP_WOODPIGEON: { look_of = woodpigeon_plumage(q, in.part, kind, detail, sheen); }
    case SP_WHITE_SWIFT: { look_of = white_swift_plumage(q, in.part, kind, detail); }
    case SP_COOT: { look_of = coot_plumage(q, in.part, kind, detail); }
    case SP_YOUNG_COOT: { look_of = young_coot_plumage(q, in.part, kind, detail); }
    case SP_EIDER: { look_of = eider_plumage(q, in.part, kind, detail, in.drake > 0.5); }
    case SP_PTARMIGAN: { look_of = ptarmigan_plumage(q, in.part, kind, detail); }
    default: { look_of = gull_plumage(q, in.part, kind, detail); }
  }
  if (in.part == SP_LEG && which != SP_STARLING) {
    look_of = legs_of(which, in.local.w);
  }
  let feathers = mix(look_of.below, look_of.above, in.shade);
  // Its feathers in the shade take what light the sky gives: full under a
  // bright sky, less in the dusk, and under heavy cloud less again, down to
  // under half under a storm's dark deck, where even a gull is grey.
  let sky_light = dot(look.sky_horizon.rgb, vec3f(0.3, 0.59, 0.11));
  let overcast = clamp(look.sky_top.w - 0.6, 0.0, 1.4) / 1.4;
  let base = feathers * mix(0.35, 1.0, smoothstep(0.1, 0.6, sky_light)) * (1.0 - 0.55 * overcast);
  // Lit by the sun, as the generic bird is, but the paler its feathers the
  // less they gain, or a silver grey gull or a blue-grey pigeon would burn
  // out to the white of its head.
  var colour = sunlit(base, feathers * 2.2 / (1.0 + 1.4 * feathers) + 0.02, in);
  // Glossy feathers (starling, rook, jackdaw) catch the light purple and
  // green, or blue and purple.
  if (glossy && look.sun.w > 0.5) {
    let tint = select(mix(vec3f(0.25, 0.1, 0.4), vec3f(0.1, 0.4, 0.2), sheen), mix(vec3f(0.12, 0.15, 0.45), vec3f(0.3, 0.12, 0.4), sheen), which != SP_STARLING);
    // Its flight feathers glossed less than its body.
    let strength = select(0.25, 0.4, which == SP_STARLING) * select(1.0, 0.4, which == SP_JACKDAW) * select(1.0, 0.5, in.part != SP_BODY);
    colour += tint * look.light.rgb * pow(in.lit, 2.0) * strength * select(1.0, 0.3, look.ray_x.w > 0.5);
  }
  // In the dark, real colours would be lost against the night sky, so as
  // the sky's own bird colour turns pale (look.bird: dark by day, pale at
  // night, as the plain bird is drawn), its plumage gives way to it, keeping
  // only its pattern in lighter and darker: a gull still paler than a rook.
  let night = smoothstep(0.25, 0.5, dot(look.bird.rgb, vec3f(0.3, 0.59, 0.11)));
  let tone = clamp(0.8 + 0.9 * (dot(feathers, vec3f(0.3, 0.59, 0.11)) - 0.3), 0.6, 1.2);
  colour = mix(colour, look.bird.rgb * tone * mix(0.8, 1.0, in.shade), 0.85 * night);
  let below = paled(in.view);
  if (below > 0.0) {
    // As fs: seen against the sea from above, its back catches the sky's light.
    let pale = max(look.sky_horizon.rgb * 1.15, vec3f(0.62, 0.58, 0.55));
    colour = mix(colour, pale * mix(0.6, 1.0, in.shade), 0.5 * below);
  }
  colour *= 1.0 - 0.45 * smoothstep(0.0, 0.6, in.alarm);
  if (in.alarm < -1.5) {
    colour = LEADER_COLOUR * mix(0.75, 1.0, in.shade);
  } else if (in.alarm < -0.5) {
    colour = TAG_GOLD * mix(0.8, 1.0, in.shade);
  }
  return fogged(colour, in);
}

// --- The hare the eagle hunts (hare-mesh.ts), which is bird 0 of the flock,
// p.quarry long. On the ground it sits, hops slowly on, or gallops; taken, it
// goes slack and hangs from the talons, which hold it at the top of its back,
// where its place is (see carry in flock.wgsl). ---

const HARE_HIGH = 0.35; // its back over its feet (hare-mesh.ts)
const HARE_SLACKENS = 0.1; // seconds, taken up
const HARE_BOUND = 0.1; // how high it bounds, galloping
const HARE_HOP = 0.07; // and hopping slowly on

struct HareIn {
  @location(0) sit: vec3f,
  @location(1) run: vec3f,
  @location(2) hang: vec3f,
  @location(3) gather: vec3f,
  @location(4) sit_out: vec3f,
  @location(5) run_out: vec3f,
  @location(6) hang_out: vec3f,
  @location(7) gather_out: vec3f,
  @location(8) colour: vec3f,
}

struct HareOut {
  @builtin(position) pos: vec4f,
  @location(0) local: vec3f,
  @location(1) colour: vec3f,
  @location(2) view: vec3f,
  @location(3) lit: f32,
  @location(4) shade: f32,
}

struct HarePoint {
  world: vec3f,
  normal: vec3f,
  ground: f32, // the height it stands on, or -1000 off the ground
}

const HARE_GRIPPED = 0.12; // how deep, in its lengths

fn hare_point(m: HareIn) -> HarePoint {
  let b = bird_at(0u);
  let taken = is_taken(b.phase);
  let landed = is_landed(b.phase);
  // Its speed tells its gait, 0 sitting, 1 hopping, 2 galloping, and b.alarm
  // how far round its stride it is (see moveHare in falcon3d.ts): bunched at 0,
  // stretched out half way.
  let gait = clamp((length(b.vel) - 0.01) * 100.0, 0.0, 2.0);
  let hops = min(gait, 1.0);
  let gallops = max(gait - 1.0, 0.0);
  let round = select(b.alarm, 3.14159265, taken);
  let reach = 0.5 - 0.5 * cos(round);
  // (Hopping it goes from sitting up to half stretched, and back.)
  let hopping = hops * min(reach * 1.5, 1.0);
  var at = mix(mix(m.sit, m.run, 0.65 * hopping), mix(m.gather, m.run, reach), gallops);
  var out = mix(mix(m.sit_out, m.run_out, 0.65 * hopping), mix(m.gather_out, m.run_out, reach), gallops);
  var ahead = b.vel;
  var origin = b.pos;
  var ground = -1000.0;
  if (landed) {
    ground = b.pos.y;
    origin.y += HARE_HIGH * p.quarry;
    // Off the ground as it stretches, its head up leaving and down landing.
    let high = hops * mix(HARE_HOP, HARE_BOUND, gallops);
    origin.y += high * reach * reach * p.quarry;
    ahead.y = 0.0;
    ahead = normalize(ahead);
    ahead.y = hops * mix(0.3, 0.16, gallops) * sin(round);
  }
  if (taken) {
    let slack = smoothstep(0.0, HARE_SLACKENS, (1.0 - b.alarm) * CARRY);
    at = mix(at, m.hang, slack);
    out = mix(out, m.hang_out, slack);
    ahead = normalize(ahead);
    ahead.y *= 0.5;
    origin.y += HARE_GRIPPED * p.quarry; // the claws close into its back
  }
  let forward = normalize(ahead + vec3f(1e-6, 0.0, 0.0));
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let frame = mat3x3f(forward, cross(right, forward), right);
  var world = origin + frame * at * p.quarry;
  if (taken && b.alarm <= 0.0) {
    world = vec3f(0.0, -100.0, 0.0); // gone
  }
  return HarePoint(world, normalize(frame * out), ground);
}

@vertex
fn vs_hare(m: HareIn) -> HareOut {
  let h = hare_point(m);
  var out: HareOut;
  out.pos = p.view_proj * vec4f(h.world, 1.0);
  out.local = m.sit;
  out.colour = m.colour;
  out.view = h.world - p.eye;
  out.lit = max(dot(h.normal, look.sun.xyz), 0.0) * look.light.w;
  out.shade = h.normal.y * 0.5 + 0.5;
  return out;
}

@fragment
fn fs_hare(in: HareOut) -> @location(0) vec4f {
  // Grizzled fur, its mottling fading where too fine to see.
  let q = in.local;
  let detail = 1.0 - smoothstep(0.008, 0.035, length(fwidth(q)));
  let fur = 0.75 + 0.5 * sp_noise(vec2f(q.x * 60.0 + q.z * 45.0, q.y * 90.0));
  let white = smoothstep(0.55, 0.75, dot(in.colour, vec3f(0.3, 0.59, 0.11)));
  let coat = in.colour * mix(1.0, fur, detail * (1.0 - 0.7 * white));
  var as_bird: VOut;
  as_bird.pos = in.pos;
  as_bird.view = in.view;
  as_bird.lit = in.lit;
  as_bird.shade = in.shade;
  as_bird.through = 0.0;
  as_bird.alarm = 0.0;
  let sky_light = dot(look.sky_horizon.rgb, vec3f(0.3, 0.59, 0.11));
  let overcast = clamp(look.sky_top.w - 0.6, 0.0, 1.4) / 1.4;
  let base = coat * mix(0.35, 1.0, smoothstep(0.1, 0.6, sky_light)) * (1.0 - 0.55 * overcast) * mix(0.75, 1.0, in.shade);
  return fogged(sunlit(base, coat * 2.2 / (1.0 + 1.4 * coat) + 0.02, as_bird), as_bird);
}

@vertex
fn vs_hare_shadow(m: HareIn) -> ShadeOut {
  let h = hare_point(m);
  let sun = look.sun.xyz;
  let strength = look.light.w;
  let clear = smoothstep(0.05, 0.25, strength) * smoothstep(0.0, 0.05, sun.y);
  let level = sun.xz / max(length(sun.xz), 1e-4);
  let long = min(length(sun.xz) / max(sun.y, 0.01), SHADE_LONG) * clear;
  let high = max(h.world.y - h.ground, 0.0);
  let at = vec3f(h.world.x - level.x * long * high, h.ground, h.world.z - level.y * long * high);
  var out: ShadeOut;
  out.pos = select(vec4f(2.0, 2.0, 2.0, 1.0), p.view_proj * vec4f(at, 1.0), h.ground > -999.0);
  out.pos.z -= 0.0002 * out.pos.w;
  out.dark = mix(0.25, 0.6, clear * smoothstep(0.0, 0.6, strength));
  return out;
}
