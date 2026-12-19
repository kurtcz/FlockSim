// One frame of flocking, as five dispatches over shared buffers:
//   clear   - empty every grid cell
//   count   - each bird finds its cell and takes a slot in it
//   scan    - prefix sum of the cell counts gives each cell's first index
//   scatter - copy each bird to its cell's run in `sorted`
//   fly     - each bird reads its neighbours from the 3x3 cells around it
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

fn cell_of(pos: vec2f) -> vec2i {
  let c = vec2i(floor((pos + vec2f(p.aspect, 1.0)) / p.cell));
  // Birds pushed past the edge (or left outside by a resize) use the border cells.
  return clamp(c, vec2i(0), vec2i(i32(p.grid_w) - 1, i32(p.grid_h) - 1));
}

fn cell_index(c: vec2i) -> u32 {
  return u32(c.y) * p.grid_w + u32(c.x);
}

@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < p.grid_w * p.grid_h) {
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
  let cells = p.grid_w * p.grid_h;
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
fn edge_steer(pos: vec2f) -> vec2f {
  let inner = vec2f(p.aspect, 1.0) - p.edge_margin;
  let depth = max(abs(pos) - inner, vec2f(0.0)) / p.edge_margin;
  return -sign(pos) * depth * depth * p.edge_turn;
}

fn limit_speed(vel: vec2f) -> vec2f {
  let speed = length(vel);
  if (speed < 1e-6) {
    return vec2f(p.min_speed, 0.0);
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
  var sum_vel = vec2f(0.0);
  var sum_pos = vec2f(0.0);
  var away = vec2f(0.0);

  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let c = home + vec2i(dx, dy);
      if (c.x < 0 || c.y < 0 || c.x >= i32(p.grid_w) || c.y >= i32(p.grid_h)) {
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

  var accel = edge_steer(b.pos);
  if (n > 0u) {
    let inv = 1.0 / f32(n);
    accel += p.separation * away;
    accel += p.alignment * (sum_vel * inv - b.vel);
    accel += p.cohesion * (sum_pos * inv - b.pos);
  }

  let vel = limit_speed(b.vel + accel * p.dt);
  birds[i] = Bird(b.pos + vel * p.dt, vel);
}
