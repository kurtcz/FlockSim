// One frame of flocking, as five dispatches over shared buffers:
//   clear   - empty every grid cell
//   count   - each bird finds its cell and takes a slot in it
//   scan    - prefix sum of the cell counts gives each cell's first index
//   scatter - copy each bird to its cell's run in `sorted`
//   fly     - each bird reads its neighbours from the 3x3x3 cells around it
//             (3x3 in 2D, where the grid is one cell deep)
//             and applies separation, alignment, cohesion and edge steering,
//             and flees any predator close by
//   hunt    - each predator glides about, and chases a bird close by or stoops on one below

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> birds: array<Bird>;
@group(0) @binding(2) var<storage, read_write> sorted: array<Bird>;
@group(0) @binding(3) var<storage, read_write> cell_count: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> cell_start: array<u32>;
@group(0) @binding(5) var<storage, read_write> slots: array<vec2u>; // (cell, slot in cell)
@group(0) @binding(6) var<storage, read_write> predators: array<Predator, MAX_PREDATORS>;

// Caps the work per bird inside a dense clump; separation keeps that rare.
const MAX_NEIGHBOURS: u32 = 64u;
const SCAN_THREADS: u32 = 256u;

fn cell_of(pos: vec3f) -> vec3i {
  let c = vec3i(floor((pos + p.extent) / p.cell));
  // Birds pushed past the edge (or left outside by a resize) use the border cells.
  return clamp(c, vec3i(0), vec3i(p.grid) - 1);
}

fn cell_index(c: vec3i) -> u32 {
  return (u32(c.z) * p.grid.y + u32(c.y)) * p.grid.x + u32(c.x);
}

fn cell_total() -> u32 {
  return p.grid.x * p.grid.y * p.grid.z;
}

@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < cell_total()) {
    atomicStore(&cell_count[id.x], 0u);
  }
}

@compute @workgroup_size(64)
fn count(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  let c = cell_index(cell_of(birds[i].pos));
  slots[i] = vec2u(c, atomicAdd(&cell_count[c], 1u));
}

var<workgroup> sums: array<u32, SCAN_THREADS>;

// A single workgroup: each thread sums a run of cells, the run totals are
// scanned in shared memory, then each thread writes its cells' start indices.
@compute @workgroup_size(SCAN_THREADS)
fn scan(@builtin(local_invocation_index) t: u32) {
  let cells = cell_total();
  let chunk = (cells + SCAN_THREADS - 1u) / SCAN_THREADS;
  let first = t * chunk;
  let last = min(first + chunk, cells);

  var total = 0u;
  for (var c = first; c < last; c++) {
    total += atomicLoad(&cell_count[c]);
  }
  sums[t] = total;
  workgroupBarrier();

  for (var offset = 1u; offset < SCAN_THREADS; offset <<= 1u) {
    var add = 0u;
    if (t >= offset) {
      add = sums[t - offset];
    }
    workgroupBarrier();
    sums[t] += add;
    workgroupBarrier();
  }

  var run = 0u;
  if (t > 0u) {
    run = sums[t - 1u];
  }
  for (var c = first; c < last; c++) {
    cell_start[c] = run;
    run += atomicLoad(&cell_count[c]);
  }
}

@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  let s = slots[i];
  sorted[cell_start[s.x] + s.y] = birds[i];
}

// Pushes a bird back toward the middle once it is within edge_margin of an edge.
// The push grows with the square of the depth, so it starts gently and gets firm;
// a bird left outside the world (after a resize) is pushed back harder still.
// In 2D, z is 0, so sign(z) is 0 and nothing pushes along z.
// How the wing beats move a bird. Each downstroke lifts it and pushes it on;
// between them it sinks and eases off. Both average out over a beat, so the
// flock keeps its height and speed, but each bird climbs in steps.
const LIFT = 0.5; // world units per second at the peak of a downstroke
const SURGE = 0.3; // speed varies between 0.93 and 1.23 times, then back

fn edge_steer(pos: vec3f) -> vec3f {
  let inner = p.extent - p.edge_margin;
  let depth = max(abs(pos) - inner, vec3f(0.0)) / p.edge_margin;
  return -sign(pos) * depth * depth * p.edge_turn;
}

// An alarmed bird may fly well past its usual top speed.
fn limit_speed(vel: vec3f, alarm: f32) -> vec3f {
  let speed = length(vel);
  let low = p.min_speed * (1.0 + 0.4 * alarm);
  let high = p.max_speed * (1.0 + 0.8 * alarm);
  if (speed < 1e-6) {
    return vec3f(low, 0.0, 0.0);
  }
  return vel / speed * clamp(speed, low, high);
}

// Fleeing a threat (a predator) at `threat`: away from it, the harder the closer it is
// (xyz), and how frightening it is, 0 at fear_radius to 1 on top of it (w).
fn fear_of(pos: vec3f, threat: vec3f) -> vec4f {
  let d = pos - threat;
  let dist = length(d);
  if (dist >= p.fear_radius || dist < 1e-6) {
    return vec4f(0.0);
  }
  let t = 1.0 - dist / p.fear_radius;
  return vec4f(d / dist * t * t, t);
}

// How quickly alarm fades in a bird, and how much of a neighbour's it takes
// on. Taken on fresh each frame, it runs through the flock as a wave, as a
// startle does through a real murmuration.
const ALARM_HALF_LIFE = 0.3; // seconds
const ALARM_PASSED_ON = 0.85;

@compute @workgroup_size(64)
fn fly(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  let b = birds[i];
  let home = cell_of(b.pos);
  let view2 = p.view_radius * p.view_radius;
  let sep2 = p.separation_radius * p.separation_radius;

  var n = 0u;
  var sum_vel = vec3f(0.0);
  var sum_pos = vec3f(0.0);
  var away = vec3f(0.0);
  var heard = 0.0; // the most alarmed neighbour
  let grid = vec3i(p.grid);

  for (var dz = -1; dz <= 1; dz++) {
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        let c = home + vec3i(dx, dy, dz);
        if (any(c < vec3i(0)) || any(c >= grid)) {
          continue;
        }
        let ci = cell_index(c);
        let start = cell_start[ci];
        let end = start + atomicLoad(&cell_count[ci]);
        for (var j = start; j < end && n < MAX_NEIGHBOURS; j++) {
          let o = sorted[j];
          let d = o.pos - b.pos;
          let d2 = dot(d, d);
          // d2 == 0 is the bird itself (its own copy in `sorted`).
          if (d2 >= view2 || d2 == 0.0) {
            continue;
          }
          n++;
          sum_vel += o.vel;
          sum_pos += o.pos;
          heard = max(heard, o.alarm);
          if (d2 < sep2) {
            let dist = sqrt(d2);
            away -= d / dist * (1.0 - dist / p.separation_radius);
          }
        }
      }
    }
  }

  // Birds of prey: a bird flees any it sees close by. Alarm, from a predator
  // or a neighbour, makes it fly faster, match its neighbours more closely
  // and care less about keeping to the middle of them.
  var flee = vec4f(0.0);
  for (var k = 0u; k < min(p.predators, MAX_PREDATORS); k++) {
    let f = fear_of(b.pos, predators[k].pos);
    flee = vec4f(flee.xyz + f.xyz, max(flee.w, f.w));
  }
  if (p.cursor_on > 0.0) {
    let f = fear_of(b.pos, p.cursor);
    flee = vec4f(flee.xyz + f.xyz, max(flee.w, f.w));
  }
  let fading = b.alarm * exp2(-p.dt / ALARM_HALF_LIFE);
  var alarm = max(flee.w, max(fading, heard * ALARM_PASSED_ON));
  if (alarm < 0.02) {
    alarm = 0.0;
  }

  var accel = edge_steer(b.pos) + p.flee * flee.xyz;
  if (n > 0u) {
    let inv = 1.0 / f32(n);
    accel += p.separation * away;
    accel += p.alignment * (1.0 + 2.0 * alarm) * (sum_vel * inv - b.vel);
    accel += p.cohesion * (1.0 - 0.7 * alarm) * (sum_pos * inv - b.pos);
  }

  let vel = limit_speed(b.vel + accel * p.dt, alarm);
  // A gliding bird keeps its height and speed. In 2D (seen from below) lift
  // would move birds toward you, so they stay flat and birds.wgsl shows it.
  let is3d = p.extent.z > 0.0;
  let w = wing_beat(b.vel, b.phase, i, p.time, is3d);
  let push = max(-w.y, 0.0);
  let pulse = w.z * (push * push - 0.25);
  var step = vel * (1.0 + SURGE * pulse);
  if (is3d) {
    step.y += LIFT * pulse;
  }
  let phase = (b.phase + wing_pace(length(vel), p.size, i) * p.dt) % 6.28318;
  birds[i] = Bird(b.pos + step * p.dt, phase, vel, alarm);
}

// --- Birds of prey ---

// A predator cruises about the flock, gliding level and keeping an eye on the
// nearest bird it has seen. It attacks in one of two ways, chosen while it
// rests between attacks:
//  - CHASE: when that bird comes within ATTACK_RANGE (in fear radii) it goes
//    for it level, flapping hard, turning hard, heading for where the bird is
//    going.
//  - STOOP, its usual way in 3D: it glides out over its prey and, once the bird
//    is steeply below it and within STOOP_RANGE, folds its wings and dives.
//    A dive is fast but hard to turn, so it may well miss.
// It breaks off when it strikes (birds are never caught), when the bird gets
// away, when it dives past it, or when the attack runs too long, and climbs
// back to cruise a while before it may attack again.
const ATTACK_RANGE = 1.0; // close enough that the bird has seen it too
const ESCAPE_RANGE = 2.5;
const STOOP_RANGE = 2.5; // how far below it a bird may be, to stoop on it
const STOOP_STEEP = 1.2; // how much further below than out to the side
const STOOP_CHANCE = 0.75; // in 3D, the share of attacks that are stoops
const STOOP_WAIT = 8.0; // seconds it will wait to get above a bird, before it chases instead
const ATTACK_TIME = vec2f(3.0, 5.0); // seconds before it gives up, at least and at most
const REST_TIME = vec2f(2.5, 5.0); // seconds cruising before it may attack again
const ATTACK_TURN = 3.0; // how quickly it turns toward its prey (per second)
const STOOP_TURN = 1.8; // diving, it turns less sharply
const ATTACK_SPEED = 1.5; // of hunt_speed: faster than a fleeing bird, so it closes in
const STOOP_SPEED = 2.2; // of hunt_speed, at the steepest of a dive
const CRUISE_TURN = 1.2;
const CRUISE_SPEED = 0.5; // of hunt_speed
const CRUISE_CLIMB = 0.25; // cruising, it climbs and sinks no steeper than this
const LOOKS = 32u; // birds it glances at each step, for one nearer than its prey

@compute @workgroup_size(8)
fn hunt(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= min(p.predators, MAX_PREDATORS) || p.count == 0u) {
    return; // a predator not hunting keeps its place for when it is let back in
  }
  var h = predators[k];
  let is3d = p.extent.z > 0.0;
  h.timer -= p.dt;
  h.seed = hash(h.seed);
  h.prey = h.prey % p.count;
  if (!is3d) {
    h.style = CHASE; // seen from below, there is no above to stoop from
  }

  if (h.state == CRUISING) {
    // It looks about for a nearer bird than the one it is watching.
    var near = distance(h.pos, birds[h.prey].pos);
    for (var n = 0u; n < LOOKS; n++) {
      let j = hash(h.seed + n) % p.count;
      let d = distance(h.pos, birds[j].pos);
      if (d < near) {
        near = d;
        h.prey = j;
      }
    }
    let prey = birds[h.prey].pos;
    let below = h.pos.y - prey.y;
    let aside = length((prey - h.pos).xz);
    if (h.style == STOOP && h.timer < -STOOP_WAIT) {
      h.style = CHASE; // it could not get above a bird; it will chase one instead
    }
    if (h.timer > 0.0) {
      if (distance(h.pos, h.aim) < 0.3 * p.extent.y) {
        h.aim = cruise_to(h.seed, prey);
      }
    } else if (h.style == STOOP) {
      if (near < STOOP_RANGE * p.fear_radius && below > STOOP_STEEP * aside && below > 0.3 * p.fear_radius) {
        h.state = ATTACKING;
        h.timer = mix(ATTACK_TIME.x, ATTACK_TIME.y, random01(h.seed));
      } else {
        // It glides out over its prey, well above it.
        h.aim = vec3f(prey.x, min(prey.y + STOOP_RANGE * p.fear_radius * 0.7, 0.9 * p.extent.y), prey.z);
      }
    } else if (near < ATTACK_RANGE * p.fear_radius) {
      h.state = ATTACKING;
      h.timer = mix(ATTACK_TIME.x, ATTACK_TIME.y, random01(h.seed));
    } else if (distance(h.pos, h.aim) < 0.3 * p.extent.y) {
      h.aim = cruise_to(h.seed, prey);
    }
  }

  var aim = h.aim;
  var speed = p.hunt_speed * CRUISE_SPEED;
  var turn = CRUISE_TURN;
  if (h.state == ATTACKING) {
    let prey = birds[h.prey];
    let gap = distance(h.pos, prey.pos);
    let stoop = h.style == STOOP;
    // It heads for where its prey is going, not where it is. Diving, it
    // gathers speed but turns less sharply.
    speed = p.hunt_speed * select(ATTACK_SPEED, mix(ATTACK_SPEED, STOOP_SPEED, dive(h.vel, is3d)), stoop);
    let lead = min(gap / max(speed, 1e-3), 0.6);
    aim = prey.pos + prey.vel * lead;
    turn = select(ATTACK_TURN, STOOP_TURN, stoop);
    // A strike, an escape, a dive past its prey or an attack run too long: it
    // breaks off. It strikes at a bird within reach of its talons.
    let escape = select(ESCAPE_RANGE, STOOP_RANGE * 1.3, stoop) * p.fear_radius;
    let past = stoop && h.pos.y < prey.pos.y - 0.3 * p.fear_radius;
    if (gap < p.predator_size * 1.5 || gap > escape || past || h.timer <= 0.0) {
      h.state = CRUISING;
      h.timer = mix(REST_TIME.x, REST_TIME.y, random01(h.seed + 1u));
      h.aim = cruise_to(h.seed, vec3f(0.0));
      h.style = select(CHASE, STOOP, is3d && random01(h.seed + 6u) < STOOP_CHANCE);
    }
  }

  let to = aim - h.pos;
  var want = to / max(length(to), 1e-6) * speed;
  if (h.state == CRUISING && is3d) {
    // Cruising, it glides more or less level, climbing or sinking gently,
    // always going forward: with its aim right above or below it, it keeps
    // on its way and turns back, and so climbs or sinks in wide circles.
    let across = vec3f(to.x, 0.0, to.z);
    let ahead = vec3f(h.vel.x, 0.0, h.vel.z) + vec3f(1e-6, 0.0, 0.0);
    let heading = normalize(select(ahead, across, length(across) > 0.1 * p.extent.y));
    want = heading * speed;
    want.y = clamp(to.y * 2.0, -CRUISE_CLIMB * speed, CRUISE_CLIMB * speed);
  }
  h.vel += (want - h.vel) * min(turn * p.dt, 1.0);
  h.pos = clamp(h.pos + h.vel * p.dt, -p.extent * 1.1, p.extent * 1.1);
  // It beats its wings slower and deeper than the flock does; cruising, slower still.
  let pace = select(0.45, 0.8, h.state == ATTACKING);
  h.phase = (h.phase + pace * wing_pace(length(h.vel), p.predator_size, k) * p.dt) % 6.28318;
  predators[k] = h;
}

fn cruise_to(seed: u32, near: vec3f) -> vec3f {
  let r = vec3f(random01(seed + 2u), random01(seed + 3u), random01(seed + 4u)) * 2.0 - 1.0;
  var at = mix(r * 0.8 * p.extent, near, 0.5);
  if (p.extent.z > 0.0) {
    at.y = mix(0.6, 0.85, random01(seed + 5u)) * p.extent.y;
  }
  return at;
}
