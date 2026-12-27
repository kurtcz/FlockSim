// What the flock sounds like from where you are: one more dispatch after fly,
// run only while the sound is on. Each bird counts for more the closer it is
// to you (in 2D every bird is as far, overhead), and its share is summed
// into a few totals that the CPU reads back for the sound (see sound.ts).
//
// Totals are fixed point (LISTEN_SCALE per unit) in atomics: each workgroup
// sums its birds in shared memory first, so there is one atomicAdd per total
// per workgroup, not per bird.

@group(0) @binding(7) var<storage, read_write> stats: array<atomic<u32>, 56>;
// Stats 0 to 15 are cleared before each listen; 16 to 19 are the Falcon's
// and kept for the whole round (see fly in flock.wgsl): birds caught, when the
// last was (ms of flight), where (x and y in 16 bits each, over the world), and
// when the falcon last came at birds too crowded to pick one out (ms).
// 20 and 21 are Migration's: birds lost, and strays taken along.
// 24 to 47 are Falcon 3D's, cleared before each listen: how many birds fly at
// each height, over HEIGHTS_REACH times the height of the flock's box, as some
// stray above and below it.
// 48 to 53 are where the bird Falcon 3D aims at is, and how fast it flies (as
// floats), once it has flown this frame; stats 22 says which it is (see fly).
const PREY_AT = 48u;
const HEIGHTS_SLOT = 24u;
const HEIGHTS = 24u;
const HEIGHTS_REACH = 1.75;

const LISTEN_SCALE = 256.0;
// The last three are for Herding: a plain count of the birds in the zone, and
// the sums of where the others are (from the world's corner, so never below
// 0), which go to stats 11 and 12; see slot().
const LISTEN_VALUES = 9u;
fn slot(k: u32) -> u32 {
  return select(k, k + 4u, k >= 7u);
}
// In 3D a bird this far away counts 1, closer more (up to NEAR_CAP), further
// less, as the square of the distance; in 2D each counts BIRD_2D.
const EAR_DISTANCE = 1.0;
const NEAR_CAP = 4.0;
const BIRD_2D = 0.15;
const TURN_FULL = 6.0; // radians per second that count as the sharpest turn

var<workgroup> heard: array<array<f32, LISTEN_VALUES>, 64>;

// Where a point is across the screen, -1 left to 1 right.
fn across(pos: vec3f) -> f32 {
  let clip = p.view_proj * vec4f(pos, 1.0);
  return clamp(clip.x / max(abs(clip.w), 1e-3), -1.0, 1.0);
}

fn closeness(pos: vec3f) -> f32 {
  if (p.extent.z == 0.0) {
    return BIRD_2D;
  }
  let d = max(distance(pos, p.eye), 0.05) / EAR_DISTANCE;
  return min(1.0 / (d * d), NEAR_CAP);
}

@compute @workgroup_size(64)
fn listen(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) t: u32) {
  let i = id.x;
  var v = array<f32, LISTEN_VALUES>(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  // Migration's dead and waiting birds are out of the grid (see count in
  // flock.wgsl), and silent.
  if (i < p.count && p.dt > 0.0 && slots[i].x != NOT_IN_GRID) {
    let b = birds[i];
    if (p.player.x > 0.0 && p.extent.z > 0.0) {
      let up = clamp((b.pos.y / (p.extent.y * HEIGHTS_REACH) * 0.5 + 0.5) * f32(HEIGHTS), 0.0, f32(HEIGHTS) - 1.0);
      atomicAdd(&stats[HEIGHTS_SLOT + u32(up)], 1u);
      let prey = atomicLoad(&stats[22]);
      if (prey != 0u && (prey & 0xffffffu) == i) {
        for (var k = 0u; k < 3u; k++) {
          atomicStore(&stats[PREY_AT + k], bitcast<u32>(b.pos[k]));
          atomicStore(&stats[PREY_AT + 3u + k], bitcast<u32>(b.vel[k]));
        }
      }
    }
    // The bird as it was before this frame's flight, in its cell's run.
    let s = slots[i];
    let was = sorted[cell_start[s.x] + s.y];
    let w = closeness(b.pos);
    let speed = length(b.vel);
    let turn = acos(clamp(dot(b.vel, was.vel) / max(speed * length(was.vel), 1e-9), -1.0, 1.0)) / p.dt;
    let beat = wing_beat(b.vel, b.phase, i, p.time, p.extent.z > 0.0);
    let inside = p.zone_on > 0.0 && distance(b.pos.xy, p.zone.xy) < p.zone.z;
    let out = p.zone_on > 0.0 && !inside;
    v = array<f32, LISTEN_VALUES>(
      w,
      w * min(speed / max(p.max_speed, 1e-6), 2.0) * 0.5,
      w * b.alarm,
      w * min(turn / TURN_FULL, 1.0),
      w * (across(b.pos) * 0.5 + 0.5),
      w * beat.z,
      select(0.0, 1.0, inside),
      select(0.0, b.pos.x + p.extent.x, out),
      select(0.0, b.pos.y + p.extent.y, out),
    );
  }
  heard[t] = v;
  workgroupBarrier();
  for (var half = 32u; half > 0u; half >>= 1u) {
    if (t < half) {
      for (var k = 0u; k < LISTEN_VALUES; k++) {
        heard[t][k] += heard[t + half][k];
      }
    }
    workgroupBarrier();
  }
  if (t == 0u) {
    for (var k = 0u; k < LISTEN_VALUES; k++) {
      atomicAdd(&stats[slot(k)], u32(heard[0][k] * LISTEN_SCALE + 0.5));
    }
  }
  // The nearest bird, for the flutter of single wings; and the hawks: how
  // close and how fast the nearest is, for the rush of a stoop going by.
  if (i < p.count && p.dt > 0.0) {
    atomicMax(&stats[8], u32(closeness(birds[i].pos) * LISTEN_SCALE));
  }
  if (i < min(p.predators, MAX_PREDATORS)) {
    let hawk = predators[i];
    // Gliding about it is silent; attacking, and most of all in a stoop, it roars.
    let rush = closeness(hawk.pos) * smoothstep(0.6, 2.2, length(hawk.vel) / max(p.hunt_speed, 1e-6));
    atomicMax(&stats[9], u32(rush * LISTEN_SCALE));
    // Where the loudest hawk is across the screen: its rush in the high bits
    // makes the max pick that hawk, its place goes in the low 16.
    atomicMax(&stats[10], u32((across(hawk.pos) * 0.5 + 0.5) * LISTEN_SCALE) | (u32(rush * 64.0) << 16u));
  }
}
