// One frame of flocking, as five dispatches over shared buffers:
//   clear   - empty every grid cell
//   count   - each bird finds its cell and takes a slot in it
//   scan    - prefix sum of the cell counts gives each cell's first index
//   scatter - copy each bird to its cell's run in `sorted`
//   fly     - each bird reads its neighbours from the 3x3x3 cells around it
//             (3x3 in 2D, where the grid is one cell deep)
//             and applies separation, alignment, cohesion and edge steering

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> birds: array<Bird>;
@group(0) @binding(2) var<storage, read_write> sorted: array<Bird>;
@group(0) @binding(3) var<storage, read_write> cell_count: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> cell_start: array<u32>;
@group(0) @binding(5) var<storage, read_write> slots: array<vec2u>; // (cell, slot in cell)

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

fn limit_speed(vel: vec3f) -> vec3f {
  let speed = length(vel);
  if (speed < 1e-6) {
    return vec3f(p.min_speed, 0.0, 0.0);
  }
  return vel / speed * clamp(speed, p.min_speed, p.max_speed);
}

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
          if (d2 < sep2) {
            let dist = sqrt(d2);
            away -= d / dist * (1.0 - dist / p.separation_radius);
          }
        }
      }
    }
  }

  var accel = edge_steer(b.pos);
  if (n > 0u) {
    let inv = 1.0 / f32(n);
    accel += p.separation * away;
    accel += p.alignment * (sum_vel * inv - b.vel);
    accel += p.cohesion * (sum_pos * inv - b.pos);
  }

  let vel = limit_speed(b.vel + accel * p.dt);
  // A gliding bird keeps its height and speed. In 2D (seen from below) lift
  // would move birds toward you, so they stay flat and birds.wgsl shows it.
  let is3d = p.extent.z > 0.0;
  let w = wing_beat(b, i, p.time, is3d);
  let push = max(-w.y, 0.0);
  let pulse = w.z * (push * push - 0.25);
  var step = vel * (1.0 + SURGE * pulse);
  if (is3d) {
    step.y += LIFT * pulse;
  }
  let phase = (b.phase + wing_pace(length(vel), p.size, i) * p.dt) % 6.28318;
  birds[i] = Bird(b.pos + step * p.dt, phase, vel);
}
