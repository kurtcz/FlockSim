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
@group(0) @binding(5) var<storage, read_write> slots: array<vec2u>; // (cell, slot in cell); after p.count of those, how each bird turns, and each in `sorted`
@group(0) @binding(6) var<storage, read_write> predators: array<Predator, MAX_PREDATORS>;

// Caps the work per bird inside a dense clump; separation keeps that rare.
// However close Personal space lets them, no bird comes within its wingspan
// of another (p.wing_clear), lest their wings strike: inside it, a hard push
// apart, whatever Separation is set to. Not in the 2D games.
const WING_PUSH = 200.0; // times the top speed, per second

const MAX_NEIGHBOURS: u32 = 64u;
const MAX_SCANNED: u32 = 256u;
// Real starlings follow their nearest six or seven, however far off those are
// (Ballerini et al. 2008). With p.nearest a bird does so too: it lines up with
// and draws toward those alone. To find them it looks at more birds.
const NEAREST: u32 = 7u;
const NEAREST_SCANNED: u32 = 1024u;
// The 3×3×3 cells round a bird's own, nearest first.
const NEAREST_CELLS = array<vec3i, 27>(
  vec3i(0, 0, 0),
  vec3i(1, 0, 0), vec3i(-1, 0, 0), vec3i(0, 1, 0), vec3i(0, -1, 0), vec3i(0, 0, 1), vec3i(0, 0, -1),
  vec3i(1, 1, 0), vec3i(1, -1, 0), vec3i(-1, 1, 0), vec3i(-1, -1, 0),
  vec3i(1, 0, 1), vec3i(1, 0, -1), vec3i(-1, 0, 1), vec3i(-1, 0, -1),
  vec3i(0, 1, 1), vec3i(0, 1, -1), vec3i(0, -1, 1), vec3i(0, -1, -1),
  vec3i(1, 1, 1), vec3i(1, 1, -1), vec3i(1, -1, 1), vec3i(1, -1, -1),
  vec3i(-1, 1, 1), vec3i(-1, 1, -1), vec3i(-1, -1, 1), vec3i(-1, -1, -1),
);
const SCAN_THREADS: u32 = 256u;

// With p.sight, `count` also adds each bird to one of MASSES, blocks the world
// is cut into, for the birds far off to see. They lie in cell_count, after the
// cells (flock.ts makes room), four words each: how many birds, and the sum of
// where in the block they are, along x, y and z, in 255ths of its side.
const MASSES = vec3u(8u, 6u, 8u);
const MASS_TOTAL: u32 = MASSES.x * MASSES.y * MASSES.z;
const MASSES_AT: u32 = 65536u; // MAX_CELLS in flock.ts

// Falcon 3D's aim (see fly): how far and how wide of its heading it looks for a bird.
const PREY_RANGE = 1.0;
const PREY_CONE = 1.3;
// Diving, it keeps its eye on the bird it dives on: the one nearest where it
// last saw it, within PREY_LOCK. That one may have this many more birds about
// it than one it would pick, so that it isn't lost as others pass.
const PREY_LOCK = 0.12;
const PREY_LOCK_CROWD = 4.0;
// A bird flying at the falcon is past it before it can be steered after: it
// counts for this much of one flying the falcon's way.
const PREY_ONCOMING = 0.3;
const DIVE_FALLS = 0.1; // as in falcon3d.ts: the slope down from which it dives
const REACH_SLACK = 0.04;
const SWOOP_LOOKS = 0.8; // radians up it looks for a bird to swoop up at

fn cell_of(pos: vec3f) -> vec3i {
  let c = vec3i(floor((pos + p.extent) / p.cell));
  // Birds pushed past the edge (or left outside by a resize) use the border cells.
  return clamp(c, vec3i(0), vec3i(p.grid) - 1);
}

// How near a bird in cell `c` can be to `pos`, squared. The border cells also
// hold the birds beyond the edge, so they reach out without end.
fn cell_near2(pos: vec3f, c: vec3i) -> f32 {
  let low = select(vec3f(c) * p.cell - p.extent, vec3f(-1e6), c <= vec3i(0));
  let high = select(vec3f(c + 1) * p.cell - p.extent, vec3f(1e6), c >= vec3i(p.grid) - 1);
  let gap = max(max(low - pos, pos - high), vec3f(0.0));
  return dot(gap, gap);
}

fn cell_index(c: vec3i) -> u32 {
  return (u32(c.z) * p.grid.y + u32(c.y)) * p.grid.x + u32(c.x);
}

fn cell_total() -> u32 {
  return p.grid.x * p.grid.y * p.grid.z;
}

// Whether the player's falcon (Falcon 3D) could get to a bird this far from
// it: one well below it, to dive on; one it has the speed to swoop up to; or
// one it can chase on the level. So a ring never marks a bird out of its
// reach. The bird it has its eye on may slip a little higher, so that the ring
// doesn't flicker.
fn on_reach(rel: vec3f, dist: f32, eye_on: bool) -> bool {
  let y = rel.y - select(0.0, REACH_SLACK, eye_on);
  return y < -DIVE_FALLS * dist || y < p.swoop || (dist < p.chase && y < p.chase_up * dist);
}

@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < cell_total()) {
    atomicStore(&cell_count[id.x], 0u);
  }
  if (p.sight > 0.0 && id.x < MASS_TOTAL * 4u) {
    atomicStore(&cell_count[MASSES_AT + id.x], 0u);
  }
}

@compute @workgroup_size(64)
fn count(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  // Migration: the dead and the waiting strays are no one's neighbours.
  let state = state_of(birds[i].phase);
  if ((running() && (state == DEAD || state == WAITING)) || is_taken(birds[i].phase) || is_landed(birds[i].phase)) {
    slots[i] = vec2u(NOT_IN_GRID, 0u);
    return;
  }
  let c = cell_index(cell_of(birds[i].pos));
  slots[i] = vec2u(c, atomicAdd(&cell_count[c], 1u));
  if (p.sight > 0.0) {
    // In 2D the world has no depth: z is 0, in the first block.
    let at = clamp((birds[i].pos + p.extent) / max(2.0 * p.extent, vec3f(1e-6)), vec3f(0.0), vec3f(0.9999)) * vec3f(MASSES);
    let m = vec3u(at);
    let k = MASSES_AT + 4u * ((m.z * MASSES.y + m.y) * MASSES.x + m.x);
    let part = vec3u(fract(at) * 255.0);
    atomicAdd(&cell_count[k], 1u);
    atomicAdd(&cell_count[k + 1u], part.x);
    atomicAdd(&cell_count[k + 2u], part.y);
    atomicAdd(&cell_count[k + 3u], part.z);
  }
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
  if (s.x == NOT_IN_GRID) {
    return;
  }
  let at = cell_start[s.x] + s.y;
  sorted[at] = birds[i];
  if (p.copy_turns == 1.0) {
    slots[p.count + at].y = slots[p.count + i].x;
  }
}

// How a starling turns. No one leads: each rule goes by the bird itself and
// those it follows.
// Seen from above, in radians a second, positive from x toward z (3D) or y (2D).
fn heading_of(vel: vec3f) -> vec2f {
  return select(vel.xy, vel.xz, p.extent.z > 0.0);
}
fn turned(was: vec3f, now: vec3f) -> f32 {
  let a = heading_of(was);
  let b = heading_of(now);
  return atan2(a.x * b.y - a.y * b.x, dot(a, b) + 1e-12);
}
// The push that turns a bird flying at `vel` by `turn`.
fn turn_push(vel: vec3f, turn: f32) -> vec3f {
  let side = heading_of(vel).yx * vec2f(-1.0, 1.0) * turn;
  return select(vec3f(side, 0.0), vec3f(side.x, 0.0, side.y), p.extent.z > 0.0);
}
// It wavers (p.waver): it drifts to one side or the other, mostly a little,
// now and then sharply, changing its mind every WAVER_PERIOD, each bird in its own time.
const WAVER = 1.5; // radians a second, at its sharpest
const WAVER_PERIOD = 0.7; // seconds
fn waver(i: u32) -> f32 {
  let t = p.time / WAVER_PERIOD + random01(hash(i));
  let k = u32(t);
  let a = 2.0 * random01(hash(i * 7919u + k)) - 1.0;
  let b = 2.0 * random01(hash(i * 7919u + k + 1u)) - 1.0;
  return WAVER * mix(a * a * a, b * b * b, smoothstep(0.0, 1.0, fract(t)));
}
// It keeps clear of others' wings, and with p.loose (in 3D only) of more than
// that to one side: up to SPACE_MORE as far again on the side own_side points
// to, nothing more on the other. That side drifts, changing every
// SPACE_PERIOD, each bird in its own time. If all kept the same distance all round, they would settle
// into a lattice. To make the room it slips aside, with no change of heading:
// if it steered, the flock would fall out of step.
const SPACE_MORE = 1.4;
const SPACE_PERIOD = 3.0; // seconds
const SLIP_MOST = 0.2; // times the top speed
// Climbing and diving cost a bird more than turning aside, so with p.level
// (in 3D only) it keeps to the height of those it follows: it is drawn
// LEVEL_DRAW times harder up or down to them than sideways, and makes less of
// its loose room by going up or down. No rule knows the flock's shape, but it
// spreads out into a sheet, as real ones do. Alarmed, a bird heeds this less.
// At 4 times, the sheet tips over on its side.
const LEVEL_DRAW = 5.0;
const LEVEL_ROOM = 0.3; // of the loose room sideways
fn own_side(i: u32) -> vec3f {
  let t = p.time / SPACE_PERIOD + random01(hash(i + 0x2bd1e995u));
  let k = i * 6151u + u32(t);
  return mix(random_way(k), random_way(k + 1u), smoothstep(0.0, 1.0, fract(t)));
}
fn random_way(k: u32) -> vec3f {
  let a = hash(k + 77u);
  let turn = 6.28318 * random01(a);
  let up = 2.0 * random01(hash(a)) - 1.0;
  return vec3f(sqrt(1.0 - up * up) * vec2f(cos(turn), sin(turn)), up);
}
// It turns in an arc (p.arcs): no sharper than this, in radians a second,
// calm and in full alarm. The edge of the world hurries it as a hawk does.
const TURN_MOST = vec2f(3.0, 9.0);
fn in_an_arc(was: vec3f, now: vec3f, alarm: f32) -> vec3f {
  let ahead = normalize(was + vec3f(1e-6, 0.0, 0.0));
  let speed = length(now);
  let to = now / max(speed, 1e-6);
  let most = mix(TURN_MOST.x, TURN_MOST.y, alarm) * p.dt;
  let along = clamp(dot(ahead, to), -1.0, 1.0);
  if (along >= cos(most)) {
    return now;
  }
  var side = to - ahead * along;
  if (dot(side, side) < 1e-8) {
    side = turn_push(ahead, 1.0); // straight back: round to one side
  }
  return speed * (ahead * cos(most) + normalize(side) * sin(most));
}
// It turns as those it follows turn (p.copy_turns), so a turn passes from
// bird to bird before their headings have come apart, as in real flocks
// (Attanasi et al. 2014). Below 1, or a turn would never end.
const TURN_COPIED = 0.9;
const TURN_FELT = 0.3; // seconds over which a bird's turn shows
// Or its turns have momentum (p.copy_turns 2), and this takes the place
// of lining up: neighbours heading elsewhere change how fast it turns, not its
// heading, and it goes on turning until they, or time, stop it. So a turn
// travels as a wave does instead of soaking away (the inertial spin model,
// Cavagna et al. 2015). `mean` is the velocity of those it follows.
const SWING = 800.0; // per second squared: how hard others change its turning
const SWING_KEPT = 1.0; // seconds a turn goes on by itself, about
fn swing(i: u32, vel: vec3f, mean: vec3f, alarm: f32) -> vec3f {
  let at = p.count + i;
  let speed = max(length(vel), 1e-6);
  let ahead = vel / speed;
  let side = normalize(turn_push(ahead, 1.0) + vec3f(1e-6, 0.0, 0.0));
  let up = cross(side, ahead) * f32(p.extent.z > 0.0);
  let off = mean / max(length(mean), 1e-6);
  let pull = min(SWING * (1.0 + 2.0 * alarm), 1.0 / (p.dt * p.dt + 1e-9)) * vec2f(dot(off, side), dot(off, up));
  var spin = bitcast<vec2f>(slots[at]) + pull * p.dt;
  spin *= exp(-p.dt / SWING_KEPT);
  let most = mix(select(TURN_MOST.y, TURN_MOST.x, p.arcs > 0.0), TURN_MOST.y, alarm);
  spin *= min(1.0, most / max(length(spin), 1e-6));
  slots[at] = bitcast<vec2u>(spin);
  return speed * (side * spin.x + up * spin.y);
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

// Herding (2D): the ring is a roost. A bird inside it is turned back toward
// its middle as it nears the rim, the way the edges turn it, so a flock driven
// in circles there instead of flying straight out the far side.
const ROOST_INNER = 0.55; // of the radius: the turn starts here
const ROOST_TURN = 2.5; // of edge_turn, at the rim, at full strength (zone_on 1)
fn roost_steer(pos: vec3f) -> vec3f {
  if (p.zone_on <= 0.0) {
    return vec3f(0.0);
  }
  let off = pos.xy - p.zone.xy;
  let d = length(off);
  if (d >= p.zone.z || d < ROOST_INNER * p.zone.z) {
    return vec3f(0.0);
  }
  let depth = (d - ROOST_INNER * p.zone.z) / ((1.0 - ROOST_INNER) * p.zone.z);
  return vec3f(-off / d * depth * depth * ROOST_TURN * p.zone_on * p.edge_turn, 0.0);
}

// Starlings gather over the place where they will sleep. With p.roost a bird
// that has strayed from over it is drawn back, the harder the further off it
// is. It is a wide area, not a point: over it nothing pulls, so the flock
// doesn't bunch into a ball. It lies under the middle of the world, and pulls
// along the ground only, not up or down.
const ROOST_AREA = 0.4; // its radius, of the world's half-width
const ROOST_PULL = 0.3; // world units per second, per second, at the world's edge
fn roost_pull(pos: vec3f) -> vec3f {
  let flat = select(vec3f(pos.xy, 0.0), vec3f(pos.x, 0.0, pos.z), p.extent.z > 0.0);
  let wide = select(p.extent.y, p.extent.x, p.extent.z > 0.0);
  let d = length(flat);
  let out = (d / wide - ROOST_AREA) / (1.0 - ROOST_AREA);
  return -flat / max(d, 1e-6) * ROOST_PULL * clamp(out, 0.0, 1.5);
}

// With p.sight a bird with few others about it, or with all of them to one
// side of it (`exposed`, 0 to 1), heads for the greatest mass of birds it
// sees. It knows only what it could see from where it is: a mass counts by how
// large it looks, so for less the further off, and for a little more ahead
// than behind. Squared, the greatest outweighs the rest, lest a bird between
// two make for the empty air between them.
const FEW = vec2f(8.0, 24.0); // with fewer about it a bird is wholly exposed; with more, not for that
const ONE_SIDED = vec2f(0.45, 0.75); // how one-sided those about it are, 0 to 1: about 0.5 at a flat edge
const SIGHT_PULL = 0.3; // world units per second, per second
const SIGHT_NEAR = 0.2; // nearer than this are its own companions, which it follows anyway
const SIGHT_FAR = 0.4; // from here a mass counts in full
fn sight_pull(pos: vec3f, vel: vec3f, exposed: f32) -> vec3f {
  let heading = normalize(vel + vec3f(1e-6, 0.0, 0.0));
  let block = 2.0 * p.extent / vec3f(MASSES);
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var m = 0u; m < MASS_TOTAL; m++) {
    let k = MASSES_AT + 4u * m;
    let n = f32(atomicLoad(&cell_count[k]));
    if (n < 1.0) {
      continue;
    }
    let part = vec3f(vec3u(atomicLoad(&cell_count[k + 1u]), atomicLoad(&cell_count[k + 2u]), atomicLoad(&cell_count[k + 3u])));
    let c = vec3u(m % MASSES.x, (m / MASSES.x) % MASSES.y, m / (MASSES.x * MASSES.y));
    let to = (vec3f(c) + part / (255.0 * n)) * block - p.extent - pos;
    let d = max(length(to), 1e-4);
    let looks = n / (d * d) * smoothstep(SIGHT_NEAR, SIGHT_FAR, d) * (1.0 + 0.3 * dot(to / d, heading));
    sum += to / d * looks * looks;
    total += looks * looks;
  }
  return sum / max(total, 1e-6) * SIGHT_PULL * exposed;
}

// Herding: a bird nearing an obstacle turns away from it, harder the closer
// it gets, and a little to the side it is already going, so the flock flows
// round it rather than bouncing back off it.
const OBSTACLE_MARGIN = 0.12; // world units out from its surface, where the turn starts
const OBSTACLE_TURN = 4.0; // of edge_turn, at its surface
const BLADE_SHY = 0.05; // world units out from a turbine blade, where birds start to shy from it
const BLADE_SHYNESS = 0.6; // of OBSTACLE_TURN, at the blade

// Herding: a turbine blade that catches a bird flings it off ahead of the
// blade, tumbling and in full alarm, which its neighbours catch, scattering
// them. (Real turbines kill birds; here they only knock them about.)
const BLADE_HIT = 0.01; // world units out from a blade that a bird is caught
const FLING = 1.8; // times the top speed: as fast as full alarm lets it fly
fn blade_strike(pos: ptr<function, vec3f>, vel: ptr<function, vec3f>, alarm: ptr<function, f32>) {
  for (var k = 0u; k < MAX_OBSTACLES; k++) {
    let o = p.obstacles[k];
    if (!is_turbine(o)) {
      continue;
    }
    let blade = nearest_blade((*pos).xy, o);
    if (length(blade.xy) >= blade.w + BLADE_HIT) {
      continue;
    }
    // The blades turn clockwise: the leading side of the blade, and where it is going.
    let point = (*pos).xy - blade.xy;
    let spoke = normalize(point - o.xy + vec2f(1e-6, 0.0));
    let ahead = vec2f(spoke.y, -spoke.x);
    *pos = vec3f(point + ahead * (blade.w + BLADE_HIT * 1.5), (*pos).z);
    *vel = vec3f(normalize(ahead + 0.4 * spoke) * p.max_speed * FLING, (*vel).z);
    *alarm = 1.0;
  }
}
fn obstacle_steer(pos: vec3f, vel: vec3f) -> vec3f {
  var turn = vec2f(0.0);
  for (var k = 0u; k < MAX_OBSTACLES; k++) {
    let o = p.obstacles[k];
    if (o.w < 0.5) {
      continue;
    }
    if (is_turbine(o)) {
      // A turbine's turning blades: birds shy from one sweeping near them,
      // but no more than that, so a flock can slip through between them.
      let blade = nearest_blade(pos.xy, o);
      let bd = length(blade.xy);
      if (bd > 1e-6 && bd < blade.w + BLADE_SHY) {
        let shy = 1.0 - max(bd - blade.w, 0.0) / BLADE_SHY;
        turn += blade.xy / bd * shy * shy * BLADE_SHYNESS;
      }
    }
    let core = from_obstacle(pos.xy, o);
    let off = core.xy;
    let d = length(off);
    if (d >= core.z + OBSTACLE_MARGIN || d < 1e-6) {
      continue;
    }
    let out = off / d;
    let depth = min(1.0 - (d - core.z) / OBSTACLE_MARGIN, 1.5);
    // Sideways, the way round it the bird is nearer to going.
    var side = vec2f(-out.y, out.x);
    side *= select(-1.0, 1.0, dot(side, vel.xy) >= 0.0);
    turn += (out + 0.6 * side) * depth * depth;
  }
  return vec3f(turn * OBSTACLE_TURN * p.edge_turn * select(1.0, p.run.z, running()), 0.0);
}

// The ring is also a refuge: hawks don't hunt birds in it, and don't fly in.
fn sheltered(pos: vec3f) -> bool {
  return p.zone_on > 0.0 && distance(pos.xy, p.zone.xy) < p.zone.z;
}

fn edge_steer(pos: vec3f) -> vec3f {
  let inner = p.extent - p.edge_margin;
  let depth = max(abs(pos) - inner, vec3f(0.0)) / p.edge_margin;
  var push = -sign(pos) * depth * depth * p.edge_turn;
  if (p.round > 0.0) {
    // Round walls: turned straight back toward the middle.
    let out = length(pos.xz);
    let past = max(out - (p.round - p.edge_margin), 0.0) / p.edge_margin;
    let in_from = -pos.xz / max(out, 1e-6) * past * past * p.edge_turn;
    push = vec3f(in_from.x, push.y, in_from.y);
  }
  // Migration: nothing holds birds up off the ground but the player.
  if (running() && pos.y < 0.0) {
    push.y = 0.0;
  }
  return push;
}

// --- Migration: a side-scroller. The world scrolls left under the flock as
// the wind (p.wind, the scroll's speed) carries every bird back: a bird
// flying on at that speed through the air holds its place on the screen. ---

const FALL = 2.5; // world units a second, each second: how a dead bird drops
const TUMBLE = 9.0; // radians a second its wings flail as it falls
const WAKE = 0.3; // the alarm a stray wakes with as it joins

// A dead bird drops, carried back with the scenery; once out of sight it is put away.
fn fall(i: u32, b: Bird) {
  if (is_gone(b.pos)) {
    return;
  }
  var vel = vec3f(b.vel.x * exp2(-p.dt * 3.0), b.vel.y - FALL * p.dt, 0.0);
  var pos = b.pos + (vel + vec3f(p.wind.xy, 0.0)) * p.dt;
  if (pos.y < -p.extent.y - 0.1 || pos.x < -p.extent.x - 0.2) {
    pos = vec3f(-p.extent.x - 1.0, -p.extent.y - 1.0, 0.0);
  }
  let beat = (b.phase - 200.0 + TUMBLE * p.dt) % 6.28318;
  birds[i] = Bird(pos, beat + 200.0, vel, 1.0);
}

// A stray waits where it is in the world, drifting back with the scenery, until
// a bird of the flock passes close enough: then it joins it. Gone off the left
// of the screen, it is lost.
fn wait(i: u32, b: Bird) {
  var pos = b.pos + vec3f(p.wind.xy, 0.0) * p.dt;
  let beat = (b.phase - 300.0 + 2.0 * p.dt) % 6.28318;
  if (pos.x < -p.extent.x - 0.3) {
    birds[i] = Bird(vec3f(-p.extent.x - 1.0, -p.extent.y - 1.0, 0.0), 200.0, b.vel, 0.0);
    return;
  }
  if (pos.x < p.extent.x + 0.1) {
    let home = cell_of(pos);
    let reach2 = p.run.y * p.run.y;
    let grid = vec3i(p.grid);
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        let c = home + vec3i(dx, dy, 0);
        if (any(c < vec3i(0)) || any(c >= grid)) {
          continue;
        }
        let ci = cell_index(c);
        let start = cell_start[ci];
        let end = start + atomicLoad(&cell_count[ci]);
        for (var j = start; j < end; j++) {
          let d = sorted[j].pos - pos;
          if (dot(d, d) < reach2) {
            atomicAdd(&stats[21], 1u);
            birds[i] = Bird(pos, beat, vec3f(-p.wind.x, 0.0, 0.0), WAKE);
            return;
          }
        }
      }
    }
  }
  birds[i] = Bird(pos, beat + 300.0, b.vel, 0.0);
}

// How the player draws the flock along: toward the goal point, harder along
// one axis or the other (RUN_SHAPE shapes the flock this way), and for
// RUN_SWARM a climb or sink the whole flock is steered to.
fn run_steer(pos: vec3f, vel: vec3f) -> vec3f {
  let off = p.goal.xy - pos.xy;
  var a = vec2f(off.x * p.goal.z, off.y * p.goal.w);
  a.y += (p.lift.x - vel.y) * p.lift.y;
  return vec3f(a, 0.0);
}

// A flying bird that has flown into something, or into the ground, or fallen
// too far behind, dies: counted, and dropping out of the sky.
fn hits_something(pos: vec3f) -> bool {
  if (pos.y < p.run.w || pos.x < -p.extent.x - 0.05) {
    return true;
  }
  for (var k = 0u; k < MAX_OBSTACLES; k++) {
    let o = p.obstacles[k];
    if (o.w < 0.5) {
      continue;
    }
    if (is_turbine(o)) {
      let blade = nearest_blade(pos.xy, o);
      if (length(blade.xy) < blade.w) {
        return true;
      }
    }
    let core = from_obstacle(pos.xy, o);
    if (length(core.xy) < core.z) {
      return true;
    }
  }
  return false;
}

// --- Resting (3D): the flock's birds go in parties, each flying a while, then
// coming down together to one of the places the page gives (rests.ts), to
// stand there till they have rested, or a hunter or the pointer comes near. ---

const PARTIES = 14u;
const REST_CALM = 0.1; // no bird more alarmed than this comes down
const REST_NEAR = 0.8; // of the fear radius: a hunter this near sends them up
const REST_LEAVES = 6.0; // seconds within which a rested party goes, one after another
const REST_DROP = 0.45; // the steepest way down (the sine of the angle; see dive)
const REST_SLOW = vec2f(0.35, 0.5); // coming in: its speed as a share of the slowest it flies, from this far off

const PERCHES = 128u; // to a place (as in perches.ts)
const PERCH_WAIT = 0.35; // how far out from a ledge a bird goes, at least, that would reach it through the rock

struct Spot {
  at: vec3f,
  now: bool, // whether it is time to rest there
  out: vec2f, // on a cliff: the way out from the rock; 0 on open ground
  ledge: bool, // in the cliff's face, not at its edge
}

// Where this bird would rest now.
fn rest_spot(i: u32) -> Spot {
  let nowhere = Spot(vec3f(0.0), false, vec2f(0.0), false);
  let party = i % PARTIES;
  let round_trip = p.rest.y + p.rest.z;
  // The parties take turns; each bird is a little behind or ahead of the rest.
  let clock = p.time / round_trip + f32(party) / f32(PARTIES);
  let late = random01(hash(i * 31u + 7u)) * REST_LEAVES;
  let turn = floor(clock);
  let into = (clock - turn) * round_trip - late;
  let roll = hash(party * 977u + u32(turn) * 131u + 5u);
  if (into < p.rest.y || random01(roll) >= p.rest.w) {
    return nowhere;
  }
  // (Parties down at once are next to one another in turn: each has its own.)
  let k = min((party + u32(turn) * 3u) % u32(p.rest.x), 7u);
  // Each has a spot of its own; those it has no room for stay up.
  let n = i / PARTIES;
  if (n >= u32(p.rests[k * 2u + 1u].x)) {
    return nowhere;
  }
  let perch = p.perches[k * PERCHES + n];
  if (perch.w > 15.0) {
    return Spot(perch.xyz, true, vec2f(0.0), false);
  }
  let ledge = perch.w > 5.0;
  let a = perch.w - select(0.0, 10.0, ledge);
  return Spot(perch.xyz, true, vec2f(cos(a), sin(a)), ledge);
}

// Flies on toward `spot`, down to it, and lands. `room` pushes it off the birds beside it.
fn come_down(i: u32, b: Bird, goal: Spot, room: vec3f) {
  let spot = goal.at;
  var to = spot - b.pos;
  var off = length(to.xz);
  let high = -to.y;
  let speed_now = length(b.vel);
  let slow = p.min_speed * REST_SLOW.x;
  if (off < 0.003 && abs(high) < 0.003) {
    let facing = normalize(b.vel.xz + vec2f(1e-5, 0.0));
    birds[i] = Bird(vec3f(b.pos.x, max(b.pos.y, spot.y), b.pos.z), 300.0, vec3f(facing.x, 0.0, facing.y) * 0.01, 0.0);
    return;
  }
  // To a ledge it comes from out in the open, round the rock, not through it.
  if (goal.ledge) {
    let open = -dot(to.xz, goal.out) / max(off, 1e-4);
    to += vec3f(goal.out.x, 0.0, goal.out.y) * max(0.5 * off, PERCH_WAIT) * smoothstep(0.6, 0.1, open);
    off = length(to.xz);
  }
  // It keeps some height till it is near, and comes in from above, never up
  // through a cliff's face; too high still, it circles down.
  let over = min(0.35 * off, 0.35);
  let excess = high - over;
  let cruise = mix(p.min_speed, p.max_speed, 0.3);
  var speed = mix(slow, cruise, smoothstep(0.03, REST_SLOW.y, off));
  speed *= mix(0.3, 1.0, smoothstep(0.0, 0.08, off)); // smaller by then (land_size), it covers less ground
  let ahead = to.xz / max(off, 1e-4);
  let round_it = clamp((high - 0.5 * off) / max(high, 0.05), 0.0, 1.0) * smoothstep(0.02, 0.12, high);
  speed = max(speed, mix(slow, p.min_speed, round_it));
  let around = vec2f(-ahead.y, ahead.x) * select(-1.0, 1.0, (i % PARTIES) % 2u == 0u);
  var way = normalize(mix(ahead, around, 0.85 * round_it) + vec2f(1e-5, 0.0));
  way *= mix(1.0, smoothstep(-0.25, -0.02, excess), smoothstep(0.6, 0.2, off)); // climbing first
  let sink = clamp(-mix(4.0, 1.5, smoothstep(0.02, 0.2, off)) * excess, -REST_DROP * speed, 0.5 * speed);
  let want = vec3f(way.x * speed, sink, way.y * speed);
  // A bird turns in time, sooner as it slows to land.
  let quick = mix(6.0, 1.6, smoothstep(0.05, 0.4, off));
  var vel = mix(b.vel, want, 1.0 - exp(-quick * p.dt)) + room * p.dt * smoothstep(0.03, 0.2, off);
  // Over the last of the way it goes straight for its spot, slower and slower,
  // or it would circle what is by then less than its turn.
  let left = length(to);
  vel = mix(vel, to / max(left, 1e-5) * clamp(2.5 * left, 0.015, slow), smoothstep(0.12, 0.05, left));
  let speed_next = length(vel);
  vel *= min(1.0, max(cruise, speed_now) / max(speed_next, 1e-6));
  let floor_y = select(-p.extent.y * 2.0, spot.y, off < 0.3);
  var pos = b.pos + vel * p.dt;
  pos.y = max(pos.y, floor_y);
  let beat = (b.phase + wing_pace(length(vel), p.size, i, 0.6) * p.dt) % 6.28318;
  birds[i] = Bird(pos, beat, vel, b.alarm * exp2(-p.dt));
}

// A bird on the ground: it stands, looks about and pecks (on a cliff, it sits), till it has
// rested, or something comes that it flees.
fn stand(i: u32, b: Bird) {
  var flee = vec4f(0.0);
  for (var k = 0u; k < min(p.predators, MAX_PREDATORS); k++) {
    let f = fear_of(b.pos, predators[k].pos, p.flee_radius * REST_NEAR);
    flee = vec4f(flee.xyz + f.xyz, max(flee.w, f.w));
  }
  if (p.cursor_on > 0.0) {
    let along = max(dot(b.pos - p.cursor, p.cursor_ray), 0.0);
    let f = fear_of(b.pos, p.cursor + p.cursor_ray * along, p.flee_radius * POINTER_REACH_3D);
    flee = vec4f(flee.xyz + f.xyz, max(flee.w, f.w));
  }
  let spot = rest_spot(i);
  // (Its place may have gone from under it: another landscape, say.)
  let stays = spot.now && distance(spot.at, b.pos) < 0.05;
  if (flee.w > 0.0 || !stays) {
    let seed = hash(i + u32(p.time * 60.0));
    let turn = (random01(seed) - 0.5) * 1.2;
    var way = b.vel.xz / max(length(b.vel.xz), 1e-6);
    if (flee.w > 0.0) {
      way = normalize(way * 0.2 + flee.xz / max(length(flee.xz), 1e-6) + vec2f(1e-5, 0.0));
    }
    // Off a cliff it drops away into the open.
    if (dot(spot.out, spot.out) > 0.0) {
      way = normalize(spot.out * select(1.0, 1.5, spot.ledge) + way * 0.6);
    }
    way = vec2f(way.x * cos(turn) - way.y * sin(turn), way.x * sin(turn) + way.y * cos(turn));
    let alarm = select(0.15, 1.0, flee.w > 0.0);
    let vel = vec3f(way.x, mix(0.45, 0.8, random01(hash(seed))), way.y) * p.min_speed;
    birds[i] = Bird(b.pos + vec3f(0.0, 0.004, 0.0), random01(seed) * 6.28, vel, alarm);
    return;
  }
  // Its head goes down to the ground and up again, each bird in its own time.
  let own = random01(hash(i + 91u));
  let t = p.time * mix(0.12, 0.3, own) + own * 50.0;
  let feeds = step(0.55, random01(hash(i * 13u + u32(t))));
  let within = fract(t);
  let down = feeds * smoothstep(0.05, 0.15, within) * (1.0 - smoothstep(0.8, 0.95, within));
  // On a cliff there is nothing to peck at: it turns to look out, or along its ledge.
  var facing = b.vel;
  let cliff = dot(spot.out, spot.out) > 0.0;
  if (cliff) {
    let side = select(-1.0, 1.0, random01(hash(i + 53u)) < 0.5);
    let round_by = select((own - 0.5) * 1.8, side * (1.1 + 0.5 * own), spot.ledge);
    let want = vec2f(spot.out.x * cos(round_by) - spot.out.y * sin(round_by), spot.out.x * sin(round_by) + spot.out.y * cos(round_by));
    let now = b.vel.xz / max(length(b.vel.xz), 1e-6);
    let next = normalize(mix(now, want, 1.0 - exp(-2.5 * p.dt)) + vec2f(-now.y, now.x) * 0.02 * step(dot(now, want), -0.95));
    facing = vec3f(next.x, 0.0, next.y) * 0.01;
  }
  var pose = 300.0 + down * (0.85 + 0.15 * sin(p.time * 9.0 + own * 6.28));
  // On a rock at sea (the one ground where birds are drawn that large) most of
  // them settle down, as the gulls nesting there do.
  if (cliff || (p.grounded > 0.4 && random01(hash(i + 17u)) < 0.65)) {
    pose = SITTING + min(max(b.phase - SITTING, 0.0) + 1.5 * p.dt, 1.0);
  }
  // (It came down a little off its spot, and settles onto it.)
  birds[i] = Bird(mix(spot.at, b.pos, exp(-6.0 * p.dt)), pose, facing, 0.0);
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

// The sun's glare (3D, by day): a bird looking at a hawk within GLARE_EDGE to
// GLARE_FULL (cosines) of the sun sees it this much later (as a share of the
// fear radius). A hawk sees birds with the sun behind it HUNTER_SIGHT better,
// and as much worse looking into the sun.
const GLARE_EDGE = 0.8;
const GLARE_FULL = 0.97;
const GLARE_BLINDS = 0.6;
const HUNTER_SIGHT = 0.3;

// Falcon 3D: how long before the diving falcon strikes (seconds) a bird
// dodges; how near the falcon's path it must be to (in reaches); how often it
// changes its mind (seconds); and how steeply, at most, it drops as it breaks
// to the side. How hard it dodges, falcon3d.ts sets per level.
const DODGE_TIME = 0.55;
const DODGE_WIDE = 2.0;
const DODGE_PERIOD = 1.2;
const DODGE_DROP = 1.2;

// How frightened (fear_of's w) a bird is that lets nothing draw it nearer.
const AFRAID = 0.3;
const WARY = 4.0; // per second: how fast it sheds any heading toward what it fears

// How far birds flee the pointer in 3D, as a share of how far they flee a hawk.
const POINTER_REACH_3D = 0.7;

// Fleeing a threat (a predator) at `threat`: away from it, the harder the closer it is
// (xyz), and how frightening it is, 0 at `reach` (flee_radius, for a hawk) to 1
// on top of it (w).
// In 3D the push falls off more gently, so birds clear a wide hole about it.
fn fear_of(pos: vec3f, threat: vec3f, reach: f32) -> vec4f {
  let d = pos - threat;
  let dist = length(d);
  if (dist >= reach || dist < 1e-6) {
    return vec4f(0.0);
  }
  let t = 1.0 - dist / reach;
  let push = select(t * t, t, p.extent.z > 0.0);
  return vec4f(d / dist * push, t);
}

// How far up from level the player's falcon can go after a bird now, in
// radians: sprinting, if it has the stamina, or swooping up out of a dive; 0
// if it can do neither. It looks for prey that high, though it flies level.
fn looks_up() -> f32 {
  let sprints = select(0.0, asin(clamp(p.chase_up, 0.0, 1.0)), p.chase > 0.0);
  return max(sprints, select(0.0, SWOOP_LOOKS, p.swoop > 0.0));
}

// Ringing up (3D): a bird that sees a hunting bird of prey below it, or level
// with it, climbs, as a lark or a pigeon does from a falcon. A falcon needs to
// be above its prey to stoop, and flapping, a small bird out-climbs it, so the
// falcon must get its height before it is seen. With the hunter well above,
// climbing is no help, and the bird only flees. How hard it climbs, 0 to 1:
// the nearer the hunter and the further below, the harder; it sees one out of
// the sun later, as it does when fleeing; and it climbs out of the top of the
// box only to RING_HEADROOM above it.
const RING_RANGE = 1.8; // of the fear radius: it climbs from a hunter this far off
const RING_FULL = 0.5; // and fully from this share of the way in
const RING_ABOVE = vec2f(0.05, 0.35); // the hunter's height above it, as the sine of the angle: up to this it climbs fully, past this not at all
const RING_CLIMB = 4.0; // world units a second, each second, at its hardest
const RING_SLOPE = 0.6; // the steepest it climbs (the sine of the angle, some 37 degrees)
const RING_ALARM = 0.4; // its alarm, ringing up at its hardest
const RING_HEADROOM = 0.4; // of the box's height
fn ringing_up(pos: vec3f, h: Predator, k: u32, dazzled: f32) -> f32 {
  if (p.extent.z <= 0.0) {
    return 0.0; // seen from below, there is no up to climb
  }
  // The player's falcon is always hunting; any other, once it sets out or attacks.
  let player = k == 0u && p.player.x > 0.0;
  if (!player && h.state != ATTACKING && h.timer >= 0.0) {
    return 0.0;
  }
  let rel = pos - h.pos;
  let dist = length(rel);
  let reach = RING_RANGE * p.flee_radius * (1.0 - GLARE_BLINDS * dazzled);
  if (dist >= reach || dist < 1e-6) {
    return 0.0;
  }
  let below = 1.0 - smoothstep(RING_ABOVE.x, RING_ABOVE.y, -rel.y / dist);
  let room = 1.0 - smoothstep(p.extent.y, p.extent.y * (1.0 + RING_HEADROOM), pos.y);
  return smoothstep(0.0, RING_FULL, 1.0 - dist / reach) * below * room;
}

// A calm bird (3D) never flies steeply down: it comes down on a shallow glide,
// no steeper than DESCENT_SLOPE (the sine of the angle), turning as it goes,
// all the same way round, so the flock descends in wide, slow circles (of
// radius speed / DESCENT_TURN, some 0.3 to 0.6 world units). Alarmed,
// by a hawk or the pointer, it may dive as steeply as it likes.
// Calm, it climbs no steeper than CLIMB_SLOPE either: were it free to climb
// but slow to come down, every swerve would ratchet the flock up to the top.
const DESCENT_SLOPE = 0.15; // about 9 degrees
const CLIMB_SLOPE = 0.2; // about 12 degrees
const DESCENT_TURN = 0.5; // radians per second, gliding down at the steepest
const DESCENT_ALARM = 0.25; // alarm at which the limit is gone

fn calm_descent(vel: vec3f, was: vec3f, alarm: f32) -> vec3f {
  let calm = 1.0 - smoothstep(0.0, DESCENT_ALARM, alarm);
  let speed = length(vel);
  if (calm <= 0.0 || speed < 1e-6) {
    return vel;
  }
  // The steepest it may go: from the slopes above calm, to straight up or down alarmed.
  let y = clamp(vel.y, -mix(1.0, DESCENT_SLOPE, calm) * speed, mix(1.0, CLIMB_SLOPE, calm) * speed);
  var flat = vel.xz;
  if (length(flat) < 1e-4) {
    flat = was.xz + vec2f(1e-4, 0.0);
  }
  // It keeps its speed: what it no longer drops, it flies forward.
  flat = normalize(flat) * sqrt(max(speed * speed - y * y, 0.0));
  // Gliding down, it banks round; the closer to the steepest glide, the harder.
  let turning = calm * smoothstep(0.4 * DESCENT_SLOPE, 0.9 * DESCENT_SLOPE, -y / speed);
  let a = DESCENT_TURN * turning * p.dt;
  let c = cos(a);
  let s = sin(a);
  flat = vec2f(c * flat.x - s * flat.y, s * flat.x + c * flat.y);
  return vec3f(flat.x, y, flat.y);
}

// The 3D wind (see air()): at WIND_FULL (world units a second, a gale's
// gust) it is at its strongest. Its gusts jostle the birds, each bit of the
// air its own way, so the flock's shape is ragged and torn; and the flock
// keeps lower and closer together, as starlings do on a windy evening.
const WIND_FULL = 0.16;
const BUFFET = 0.6; // how hard the gusts jostle a bird, at full strength
const BUFFET_SIZE = 0.35; // world units: about how big a bit of air is, that moves together
const WIND_LOW = 0.35; // how hard the flock is held down out of a gale
const WIND_CEILING = vec2f(0.6, -0.1); // of the box's height: the flock's top, calm and in a gale
const WIND_HUDDLE = 1.0; // how much more it keeps together, in a gale

// How windy it is, 0 to 1 (3D; 0 in 2D, where Herding has wind of its own).
fn windiness() -> f32 {
  if (p.extent.z <= 0.0) {
    return 0.0;
  }
  return clamp(length(p.wind.xy) / WIND_FULL, 0.0, 1.0);
}

// The gusts' push at `at`: smooth in space and time, swirling, so nearby
// birds are pushed together and far ones each their own way.
fn buffet(at: vec3f, strength: f32) -> vec3f {
  let q = at / BUFFET_SIZE;
  let t = p.time * (0.6 + 1.4 * strength);
  let v = vec3f(
    sin(q.y * 1.7 + t * 1.1 + sin(q.z * 1.3 + t * 0.7)),
    0.5 * sin(q.z * 1.9 - t * 0.9 + sin(q.x * 1.1 - t * 0.5)),
    sin(q.x * 1.5 + t * 1.3 + sin(q.y * 1.6 + t * 0.6)),
  );
  return v * BUFFET * strength * strength;
}

// How quickly alarm fades in a bird, and how much of a neighbour's it takes
// on. Taken on fresh each frame, it runs through the flock as a wave, as a
// startle does through a real murmuration. In 3D, where the flock is deeper,
// it lasts longer and carries further.
const ALARM_HALF_LIFE = vec2f(0.3, 1.0); // seconds, in 2D and 3D
const ALARM_PASSED_ON = vec2f(0.85, 0.93);

// Falcon 3D: a caught bird is snatched to the falcon's feet within GRAB
// seconds, wherever within reach it was, and carried under its belly until
// CARRY seconds after the catch; then it is put away, out of the world.
const GRAB = 0.15; // as in falcon3d.ts
const QUARRY_GRAB = 0.05; // a quarry is only caught once the feet are at it
// Seen through the falcon's own eyes, its feet are out of sight or too near:
// the bird is held out before it instead (world units), and sinks out of view.
const EYES_OUT = vec2f(0.12, -0.055);
const EYES_IN = vec2f(0.1, -0.16);
fn carry(i: u32, b: Bird) {
  if (b.alarm <= 0.0) {
    return; // gone
  }
  var left = b.alarm - p.dt / CARRY;
  if (taken_by(b.phase) == 0u && f32(atomicLoad(&stats[17])) / 1000.0 > p.time - (1.0 - b.alarm) * CARRY + 0.3) {
    left = min(left, TAKEN_SHRINKS); // the player's falcon has caught another since: it makes room
  }
  if (left <= 0.0) {
    birds[i] = Bird(vec3f(0.0, -100.0, 0.0), b.phase, b.vel, 0.0);
    return;
  }
  let by = min(taken_by(b.phase), MAX_PREDATORS - 1u);
  let falcon = predators[by];
  let ahead = normalize(falcon.vel + vec3f(1e-6, 0.0, 0.0));
  let right = normalize(cross(ahead, vec3f(0.0, 1.0, 0.0)) + vec3f(0.0, 0.0, 1e-6));
  let level = cross(right, ahead);
  let up = level * cos(falcon.bank) - right * sin(falcon.bank);
  let told = select(bitcast<f32>(falcon.prey), holds_out(b.alarm), by > 0u);
  let since = (1.0 - b.alarm) * CARRY;
  let strike = clamp(told, 0.0, 1.0);
  var feet = feet_at(falcon.kind, strike, grips(since), strike * wings_up(since)) * p.predator_size * raptor_of(falcon.kind).size;
  if (told > 5.0) {
    feet = mix(EYES_IN, EYES_OUT, told - 10.0);
  }
  // A rival flies on after this, in hunt; the player's has already flown.
  let on = select(vec3f(0.0), (falcon.vel + air()) * p.dt, by > 0u);
  let at = falcon.pos + on + ahead * feet.x + up * feet.y;
  // The gap closes evenly, to nothing as GRAB is up, and stays closed.
  let quarry = p.quarry > 0.0;
  let to_go = select(GRAB, QUARRY_GRAB, quarry) - (1.0 - b.alarm) * CARRY;
  let part = clamp(p.dt / max(to_go, p.dt), 0.0, 1.0);
  if (quarry) {
    // It goes on with the feet as the gap closes, and swings round to lie
    // along the flight. (Its speed stays: it tells the pose, see vs_hare.)
    let went = b.pos + (falcon.vel + air()) * p.dt;
    let heading = normalize(mix(normalize(b.vel + vec3f(1e-6, 0.0, 0.0)), ahead, part));
    birds[i] = Bird(mix(went, at, part), b.phase, heading * length(b.vel), left);
    return;
  }
  birds[i] = Bird(mix(b.pos, at, part), b.phase, falcon.vel, left);
}

// Falcon 3D: how far to the side of the falcon's line a bird may be and still
// be caught (world units): about as far as the falcon is wide, so that it is
// seen to hit the bird.
const CATCH_SIDE = 0.05;
fn on_line(pos: vec3f) -> bool {
  if (p.extent.z <= 0.0) {
    return true;
  }
  let rel = pos - predators[0].pos;
  let ahead = normalize(predators[0].vel + vec3f(1e-6, 0.0, 0.0));
  return length(rel - ahead * dot(rel, ahead)) < CATCH_SIDE;
}

@compute @workgroup_size(64)
fn fly(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.count) {
    return;
  }
  let b = birds[i];
  if (running()) {
    if (p.run.x > 1.5 && p.run.x < 2.5 && i == 0u) {
      return; // the leader, flown by the page
    }
    let state = state_of(b.phase);
    if (p.dt <= 0.0) {
      return;
    }
    if (state == DEAD) {
      fall(i, b);
      return;
    }
    if (state == WAITING) {
      wait(i, b);
      return;
    }
  }
  if (is_landed(b.phase)) {
    if (p.rest.x != 0.0 && p.dt > 0.0) {
      stand(i, b);
    }
    return;
  }
  if (is_taken(b.phase)) {
    if (p.dt > 0.0) {
      carry(i, b);
    }
    return;
  }
  let home = cell_of(b.pos);
  let view2 = p.view_radius * p.view_radius;
  let loose = p.loose > 0.0;
  let least = max(p.separation_radius, p.wing_clear);
  let space = select(0.0, min(least * (1.0 + SPACE_MORE), p.cell), loose); // the most it may want
  var side = vec3f(0.0);
  if (loose) {
    side = own_side(i);
  }
  let space2 = space * space;
  let sep2 = p.separation_radius * p.separation_radius;
  let clear = p.wing_clear;

  var n = 0u;
  var scanned = 0u;
  var sum_vel = vec3f(0.0);
  var sum_pos = vec3f(0.0);
  var sum_turn = 0.0; // how those it follows are turning
  var away = vec3f(0.0);
  var apart = vec3f(0.0); // and from any nearer than it wants on that side
  var bump = vec3f(0.0); // away from any whose wings its own would touch
  var heard = 0.0; // the most alarmed neighbour
  let grid = vec3i(p.grid);
  let picks = p.nearest > 0.0;
  let sees = p.sight > 0.0;
  let max_scanned = select(MAX_SCANNED, NEAREST_SCANNED, picks || sees || loose);
  var about = 0.0; // how many are about it, within a cell's width, for its exposure
  var sides = vec3f(0.0); // and the sum of the ways to them
  var found = 0u; // of its nearest, so far: how far off (squared), nearest first, and which
  var near_d2: array<f32, NEAREST>;
  var near_at: array<u32, NEAREST>;
  var pick2 = p.cell * p.cell; // nearer than this, a bird is among them

  // Its own cell first, then those beside it, then the corners: in a crowd
  // the nearest are heeded before MAX_NEIGHBOURS and MAX_SCANNED run out.
  for (var k = 0u; k < 27u && scanned < max_scanned; k++) {
    let c = home + NEAREST_CELLS[k];
    if (any(c < vec3i(0)) || any(c >= grid)) {
      continue;
    }
    if (picks && !sees && cell_near2(b.pos, c) >= max(max(pick2, view2), space2)) {
      continue;
    }
    let ci = cell_index(c);
    let start = cell_start[ci];
    let end = start + atomicLoad(&cell_count[ci]);
    // Past MAX_NEIGHBOURS it heeds only those near enough to touch
    // wings, looking at no more than MAX_SCANNED in all.
    for (var j = start; j < end && scanned < max_scanned; j++) {
      scanned++;
      let o = sorted[j];
      let d = o.pos - b.pos;
      let d2 = dot(d, d);
      if (picks && d2 > 0.0 && d2 < pick2) {
        // Into its place in the list, the furthest dropping out.
        var at = min(found, NEAREST - 1u);
        for (; at > 0u && near_d2[at - 1u] > d2; at--) {
          near_d2[at] = near_d2[at - 1u];
          near_at[at] = near_at[at - 1u];
        }
        near_d2[at] = d2;
        near_at[at] = j;
        found = min(found + 1u, NEAREST);
        if (found == NEAREST) {
          pick2 = near_d2[NEAREST - 1u];
        }
      }
      if (sees && d2 > 0.0 && d2 < p.cell * p.cell) {
        about += 1.0;
        sides += d / sqrt(d2);
      }
      if (d2 < space2 && d2 > 0.0) {
        let dist = sqrt(d2);
        let want = min(least * (1.0 + SPACE_MORE * (0.5 + 0.5 * dot(side, d) / dist)), p.cell);
        apart -= d / dist * max(1.0 - dist / want, 0.0);
      }
      // d2 == 0 is the bird itself (its own copy in `sorted`).
      if (d2 >= view2 || d2 == 0.0) {
        continue;
      }
      if (d2 < clear * clear) {
        // The nearer, the harder, without end.
        let dist = sqrt(d2);
        bump -= d / dist * min(clear / dist - 1.0, 8.0);
      }
      if (n >= MAX_NEIGHBOURS) {
        continue;
      }
      n++;
      sum_vel += o.vel;
      sum_pos += o.pos;
      if (p.copy_turns == 1.0) {
        sum_turn += bitcast<f32>(slots[p.count + j].y);
      }
      heard = max(heard, o.alarm);
      if (d2 < sep2) {
        let dist = sqrt(d2);
        away -= d / dist * (1.0 - dist / p.separation_radius);
      }
    }
  }

  var followed = n;
  if (picks) {
    // Alarm and personal space stay as they are, from all within view.
    followed = found;
    sum_vel = vec3f(0.0);
    sum_pos = vec3f(0.0);
    sum_turn = 0.0;
    for (var k = 0u; k < found; k++) {
      let o = sorted[near_at[k]];
      if (p.copy_turns == 1.0) {
        sum_turn += bitcast<f32>(slots[p.count + near_at[k]].y);
      }
      sum_vel += o.vel;
      sum_pos += o.pos;
    }
  }

  // Birds of prey: a bird flees any it sees close by. Alarm, from a predator
  // or a neighbour, makes it fly faster, match its neighbours more closely
  // and care less about keeping to the middle of them.
  var flee = vec4f(0.0);
  var ring = 0.0; // how hard it climbs away from a hunter below it (ringing_up)
  for (var k = 0u; k < min(p.predators, MAX_PREDATORS); k++) {
    // A hawk coming out of the sun is lost in its glare: a bird sees it only
    // when it is much closer.
    let hawk = predators[k].pos;
    let toward = normalize(hawk - b.pos + vec3f(1e-6, 0.0, 0.0));
    let dazzled = p.glare * smoothstep(GLARE_EDGE, GLARE_FULL, dot(toward, p.sun));
    let f = fear_of(b.pos, hawk, p.flee_radius * (1.0 - GLARE_BLINDS * dazzled));
    flee = vec4f(flee.xyz + f.xyz, max(flee.w, f.w));
    ring = max(ring, ringing_up(b.pos, predators[k], k, dazzled));
  }
  let hunted = flee; // by birds of prey alone, not the pointer
  // Ringing up, it is alarmed enough to climb steeply (see calm_descent).
  flee.w = max(flee.w, RING_ALARM * ring);
  if (p.cursor_on > 0.0) {
    // In 3D the pointer stands for the whole line of sight through it, so a
    // bird flees the nearest point on it, opening a tunnel under the pointer,
    // a little narrower than a hawk's reach.
    let along = max(dot(b.pos - p.cursor, p.cursor_ray), 0.0);
    let reach = p.flee_radius * select(1.0, POINTER_REACH_3D, p.extent.z > 0.0);
    let f = fear_of(b.pos, p.cursor + p.cursor_ray * along, reach) * min(p.cursor_on, 1.0);
    flee = vec4f(flee.xyz + f.xyz, max(flee.w, f.w));
  }
  let in3d = select(0u, 1u, p.extent.z > 0.0);
  let fading = b.alarm * exp2(-p.dt / ALARM_HALF_LIFE[in3d]);
  var alarm = max(flee.w, max(fading, heard * ALARM_PASSED_ON[in3d]));
  if (alarm < 0.02) {
    alarm = 0.0;
  }

  var edge = edge_steer(b.pos);
  if (ring > 0.0) {
    // Ringing up, it climbs out of the top of the box, a little way.
    edge.y = select(edge.y, edge.y * (1.0 - ring), edge.y < 0.0);
    let speed = length(b.vel);
    let steep = b.vel.y / max(speed, 1e-6);
    edge.y += RING_CLIMB * ring * clamp((RING_SLOPE - steep) / RING_SLOPE, 0.0, 1.0);
  }
  // Tired and calm, it comes down to rest, heeding only the birds beside it.
  if (p.rest.x > 0.5 && p.dt > 0.0 && alarm < REST_CALM && flee.w == 0.0 && b.alarm < REST_CALM && !is_tagged(b.phase)) {
    let spot = rest_spot(i);
    if (spot.now) {
      come_down(i, b, spot, WING_PUSH * p.max_speed * bump + p.separation * away);
      return;
    }
  }
  var accel = edge + roost_steer(b.pos) + obstacle_steer(b.pos, b.vel) + p.flee * flee.xyz;
  // In a wind (3D), the gusts knock it about, and it keeps low.
  let windy = windiness();
  if (windy > 0.0) {
    accel += buffet(b.pos, windy);
    let ceiling = mix(WIND_CEILING.x, WIND_CEILING.y, windy) * p.extent.y;
    accel.y -= WIND_LOW * windy * max(b.pos.y - ceiling, 0.0);
  }
  if (running()) {
    accel += run_steer(b.pos, b.vel);
  }
  // Fleeing a hawk comes first.
  if (p.roost > 0.0) {
    accel += (1.0 - 0.7 * alarm) * roost_pull(b.pos);
  }
  if (sees) {
    let few = 1.0 - smoothstep(FEW.x, FEW.y, about);
    let edge_on = smoothstep(ONE_SIDED.x, ONE_SIDED.y, length(sides) / max(about, 1.0));
    let exposed = max(few, edge_on);
    if (exposed > 0.0) {
      accel += (1.0 - 0.7 * alarm) * sight_pull(b.pos, b.vel, exposed);
    }
  }
  if (followed > 0u) {
    let inv = 1.0 / f32(followed);
    accel += p.separation * away + WING_PUSH * p.max_speed * bump;
    var along = sum_vel * inv - b.vel;
    if (p.copy_turns > 1.0) {
      let ahead = normalize(b.vel + vec3f(1e-6, 0.0, 0.0));
      along = ahead * dot(along, ahead); // only its speed: swing sees to its heading
    }
    accel += p.alignment * (1.0 + 2.0 * alarm) * along;
    var toward = sum_pos * inv - b.pos;
    if (p.level > 0.0) {
      toward.y *= mix(LEVEL_DRAW, 1.0, alarm);
    }
    accel += p.cohesion * (1.0 - 0.7 * alarm) * (1.0 + WIND_HUDDLE * windy) * toward;
    if (p.copy_turns == 1.0) {
      accel += turn_push(b.vel, TURN_COPIED * sum_turn * inv);
    }
  }
  if (p.copy_turns > 1.0) {
    accel += swing(i, b.vel, sum_vel, alarm);
  }
  if (p.waver > 0.0) {
    accel += turn_push(b.vel, waver(i));
  }
  // Nothing draws a frightened bird toward the bird of prey that frightens it:
  // not its neighbours, its lining up with them, nor its roost. Only the edges
  // of the world and the wings beside it may turn it that way. And flying
  // toward it, the bird turns off that way, so none trails after a hunter.
  if (hunted.w > 0.0) {
    let outward = hunted.xyz / max(length(hunted.xyz), 1e-6);
    let own = edge + select(vec3f(0.0), WING_PUSH * p.max_speed * bump, followed > 0u);
    let afraid = smoothstep(0.0, AFRAID, hunted.w);
    accel -= outward * min(dot(accel - own, outward), 0.0) * afraid;
    accel -= outward * min(dot(b.vel, outward), 0.0) * WARY * afraid;
  }

  // Falcon: a bird within the diving falcon's reach is caught, unless it is in the
  // thick of the flock, where the falcon can't pick it out: it must be split
  // off first. In 2D it is only marked, and flares off in alarm, which spreads
  // through the flock; in 3D the falcon carries it off (carry). One catch at a time, a little apart.
  var tagged = is_tagged(b.phase);
  let lock_off = select(1e3, distance(b.pos, predators[0].aim), p.player.x > 0.0 && p.extent.z > 0.0);
  let crowd_limit = p.player.z + select(0.0, PREY_LOCK_CROWD, lock_off < PREY_LOCK);
  if (p.player.x > 1.5 && !tagged && p.dt > 0.0 && distance(b.pos, predators[0].pos) < p.player.y && on_line(b.pos)) {
    let now = u32(p.time * 1000.0);
    if (f32(n) <= crowd_limit) {
      let last = atomicLoad(&stats[17]);
      if (now >= last + u32(p.player.w * 1000.0) && atomicCompareExchangeWeak(&stats[17], last, now).exchanged) {
        tagged = true;
        alarm = 1.0;
        atomicAdd(&stats[16], 1u);
        let at = clamp((b.pos.xy + p.extent.xy) / (2.0 * p.extent.xy), vec2f(0.0), vec2f(1.0));
        atomicStore(&stats[18], u32(at.x * 65535.0) | (u32(at.y * 65535.0) << 16u));
      }
    } else {
      atomicMax(&stats[19], now);
    }
  }
  // Falcon 3D's aim: of the birds it could catch, alone enough and not yet
  // caught, the nearest ahead of it, within PREY_RANGE and PREY_CONE of where
  // it flies, or the shorter range and narrower cone falcon3d.ts sets in the
  // falcon's seed and timer, and rather one flying its way than at it. It
  // passes over the birds it could not get to (on_reach). Its key is how good
  // a target it is (the high 8 bits, so atomicMax keeps the best) and which bird
  // it is (the low 24), cleared to 0, none, each frame. Where that one is,
  // listen.wgsl says.
  if (p.player.x > 0.0 && p.extent.z > 0.0 && !tagged && f32(n) <= crowd_limit) {
    let falcon = predators[0];
    let rel = b.pos - falcon.pos;
    let dist = length(rel);
    let ahead = normalize(falcon.vel + vec3f(1e-6, 0.0, 0.0));
    let right = normalize(cross(ahead, vec3f(0.0, 1.0, 0.0)) + vec3f(0.0, 0.0, 1e-6));
    let up = cross(right, ahead);
    let fwd = dot(rel, ahead);
    let ax = atan2(dot(rel, right), fwd);
    let ay = atan2(dot(rel, up), fwd);
    // Breaking away close by, the bird it dives on is soon far off its nose: it still sees it.
    let cone = select(PREY_CONE, min(falcon.timer, PREY_CONE), falcon.timer > 0.0 && lock_off >= PREY_LOCK);
    // Birds above it that it could take from below count as nearer its nose:
    // the cone reaches up to the steepest it can go after them.
    let tilt = asin(clamp(ahead.y, -1.0, 1.0));
    let off = length(vec2f(ax, ay * select(1.0, cone / max(cone, looks_up() - tilt), ay > 0.0)));
    let range = select(min(bitcast<f32>(falcon.seed), PREY_RANGE), PREY_RANGE, lock_off < PREY_LOCK);
    if (dist < range && fwd > 0.0 && off < cone && on_reach(rel, dist, lock_off < PREY_LOCK)) {
      let along = dot(b.vel, ahead) / max(length(b.vel), 1e-4); // 1 flying the falcon's way, -1 at it
      let fresh = clamp(1.0 - 0.5 * (dist / PREY_RANGE + off / cone), 0.0, 1.0) * mix(PREY_ONCOMING, 1.0, smoothstep(-0.5, 0.5, along));
      // The bird it already has its eye on comes before any other.
      let score = select(0.5 * fresh, 1.0 - 0.5 * lock_off / PREY_LOCK, lock_off < PREY_LOCK);
      atomicMax(&stats[22], (max(u32(score * 255.0), 1u) << 24u) | i);
    }
  }

  // Falcon 3D: a bird the diving falcon is about to strike dodges, at the last
  // moment, as real ones do: it breaks hard to the side, or folds and drops,
  // never up, where the falcon has the better of it. It goes to the side of the
  // falcon's path it is on or heading for, or if on it, to one or the other,
  // choosing afresh every DODGE_PERIOD (each bird its own). A dive held
  // straight through the flock finds the air empty before it; the player has
  // to pick a bird and steer after it.
  var dodging = false;
  if (p.player.x > 1.5 && p.extent.z > 0.0 && !tagged) {
    let falcon = predators[0];
    let rel = b.pos - falcon.pos;
    let dist = length(rel);
    let ahead = normalize(falcon.vel + vec3f(1e-6, 0.0, 0.0));
    let closing = dot(falcon.vel - b.vel, rel) / max(dist, 1e-4);
    let left = max(dist - p.player.y, 0.0) / max(closing, 0.05); // seconds until it is within reach
    let right = normalize(cross(ahead, vec3f(0.0, 1.0, 0.0)) + vec3f(0.0, 0.0, 1e-6));
    let off = rel - ahead * dot(rel, ahead);
    if (left < DODGE_TIME && dot(rel, ahead) > 0.0 && length(off) < DODGE_WIDE * p.player.y && falcon.crowd > 0.0) {
      let roll = hash(i * 7919u + u32(p.time / DODGE_PERIOD + random01(hash(i))));
      let way = (dot(off, right) + 0.3 * dot(b.vel, right)) / p.player.y + (random01(roll) - 0.5) * 0.6;
      let drop = random01(hash(roll)) * DODGE_DROP;
      let side = normalize(select(-right, right, way > 0.0) - vec3f(0.0, drop, 0.0));
      // For that moment it heeds nothing else but the edges and the wings beside it.
      let hard = smoothstep(0.0, 0.3, 1.0 - left / DODGE_TIME);
      accel = mix(accel, edge + WING_PUSH * p.max_speed * bump + side * falcon.crowd, hard);
      alarm = 1.0; // it flies its fastest
      dodging = true;
    }
  }

  var vel = limit_speed(b.vel + accel * p.dt, alarm);
  var steered = vel;
  // Alarmed among birds of prey, it turns in an arc whatever it does when
  // calm: a bird in full flight can't turn on the spot. Only the dodge from a
  // diving falcon, a roll and a break, is sharper than that.
  let arcs = p.arcs > 0.0 || (alarm > 0.0 && p.predators > 0u && !dodging);
  if (arcs || p.copy_turns == 1.0) {
    // Slipping aside from the wings beside it is no turn: it isn't held to an
    // arc, nor copied.
    let aside = select(vec3f(0.0), WING_PUSH * p.max_speed * bump * p.dt, followed > 0u);
    steered = limit_speed(b.vel + accel * p.dt - aside, alarm);
    if (arcs) {
      // Hurried, by a hawk or the edge of the world, it turns harder.
      steered = in_an_arc(b.vel, steered, max(alarm, min(length(edge) / p.edge_turn, 1.0)));
    }
    vel = limit_speed(steered + aside, alarm);
  }
  // A gliding bird keeps its height and speed. In 2D (seen from below) lift
  // would move birds toward you, so they stay flat and birds.wgsl shows it.
  let is3d = p.extent.z > 0.0;
  if (is3d) {
    vel = calm_descent(vel, b.vel, alarm);
  }
  let w = wing_beat(b.vel, b.phase, i, p.time, is3d);
  let push = max(-w.y, 0.0);
  let pulse = w.z * (push * push - 0.25);
  if (p.copy_turns == 1.0 && p.dt > 0.0) {
    let was = bitcast<f32>(slots[p.count + i].x);
    let turn = clamp(turned(b.vel, steered) / p.dt, -TURN_MOST.y, TURN_MOST.y);
    slots[p.count + i].x = bitcast<u32>(mix(was, turn, min(p.dt / TURN_FELT, 1.0)));
  }
  var step = vel * (1.0 + SURGE * pulse);
  if (is3d) {
    step.y += LIFT * pulse;
  }
  if (loose) {
    if (p.level > 0.0) {
      apart.y *= mix(LEVEL_ROOM, 1.0, alarm);
    }
    // Never toward one whose wings are near already.
    let clear_of = bump / max(length(bump), 1e-6);
    let slip = apart - min(dot(apart, clear_of), 0.0) * clear_of;
    step += slip * p.max_speed * min(1.0, SLIP_MOST / max(length(slip), 1e-6));
  }
  let beat = b.phase - select(0.0, TAGGED, is_tagged(b.phase));
  let phase = (beat + wing_pace(length(vel), p.size, i, flock_work(vel, alarm, is3d)) * p.dt) % 6.28318 + select(0.0, TAGGED, tagged);
  var pos = b.pos + (step + air()) * p.dt;
  if (running()) {
    if (p.dt > 0.0 && hits_something(pos)) {
      atomicAdd(&stats[20], 1u);
      birds[i] = Bird(pos, beat + 200.0, vec3f(vel.x * 0.3 + p.wind.x * -0.5, 0.2, 0.0), 1.0);
      return;
    }
    birds[i] = Bird(pos, phase, vel, alarm);
    return;
  }
  keep_out(&pos, &vel);
  blade_strike(&pos, &vel, &alarm);
  if (p.quarry > 0.0) {
    // A quarry is written flying only for the catch: it stays where it is.
    birds[i] = Bird(b.pos, select(b.phase, phase, tagged), b.vel, select(b.alarm, alarm, tagged));
    return;
  }
  birds[i] = Bird(pos, phase, vel, alarm);
}

// --- Birds of prey ---

// A predator circles high over the flock, gliding, with its eye on a bird in
// the thick of it. It attacks only where the flock is crowded, so the flock is
// seen to scatter: when it may attack and the birds about its prey number at
// least CROWD_START of the flock, it sets out; if they thin out below
// CROWD_KEEP, it gives up and waits again. It attacks in one of two ways,
// chosen while it rests between attacks:
//  - CHASE: it flies down at its prey and, once within ATTACK_RANGE (in fear
//    radii), goes for it, flapping hard, turning hard, heading for where the
//    bird is going.
//  - STOOP, its usual way in 3D: it climbs hard, flapping, to get well above
//    its prey and, once the bird is steeply below it and within STOOP_RANGE,
//    folds its wings and dives. A dive is fast but hard to turn, so it may
//    well miss; after it, it swings back up on its speed.
// It breaks off when it strikes (only Falcon 3D's rivals ever catch a bird, see
// RIVAL_CATCHES), when the bird gets
// away, when it dives past it, or when the attack runs too long, and glides
// slowly about, above the flock, a while before it may attack again.
const ATTACK_RANGE = 1.0; // close enough that the bird has seen it too
const ESCAPE_RANGE = 2.5;
const STOOP_RANGE = 2.5; // how far below it a bird may be, to stoop on it
const STOOP_STEEP = 1.2; // how much further below than out to the side
const STOOP_DROP = 1.0; // it dives from at least this far above (in fear radii), unseen until it does
const STOOP_SUN_LOW = 0.45; // radians: by day it dives out of the sun, but from no lower than this
const STOOP_FLOOR = -0.3; // of the box's height: not at a bird too near the ground to pull out
const STOOP_WAIT = 5.0; // seconds it will wait to get above a bird, before it chases instead
const RIVAL_CATCHES = 0.35; // the share of a rival's strikes that take the bird
const ATTACK_TIME = vec2f(3.0, 5.0); // seconds before it gives up, at least and at most
const REST_TIME = vec2f(1.5, 3.0); // seconds cruising before it may attack again
const ATTACK_SPEED = 1.5; // of hunt_speed: faster than a fleeing bird, so it closes in
// How fast it cruises and stoops, how quickly it turns and how often it stoops
// go by its kind: see Hunt in raptors.ts.
const CRUISE_CLIMB = vec2f(0.45, 0.25); // cruising, it climbs and sinks no steeper than this
const MOUNT_SPEED = 0.6; // of hunt_speed, setting out: closing on its prey, or climbing above it to stoop
const MOUNT_CLIMB = 0.7;
const MOUNT_TURN = 2.0;
const ZOOM_TURN = 3.0; // out of a dive, how quickly it pulls up
const ZOOM_SLOWING = 0.5; // and how much of its speed it keeps each second, the while
const LOOKS = 32u; // birds it glances at each step, for one steeper below it to stoop on
const CROWD_LOOKS = 64u; // birds it glances at each step, to tell how crowded it is about its prey
const CROWD_START = 0.15; // of the flock within a fear radius of its prey, for it to set out
const CROWD_KEEP = 0.09; // and below which it gives up
const CROWD_SETTLE = 2.0; // how quickly its idea of the crowd catches up (per second)
const CROWD_SWITCH = 0.04; // how much more crowded another bird's place must look, for it to watch that one
const CIRCLE_RADIUS = 0.35; // of the box's height: waiting, it circles about this far out
const SUN_SIDE = 1.0; // of that radius: how far toward the sun its circle sits

// How a hawk keeps clear of the things in the sky (Herding): within
// HAWK_MARGIN of one (a turbine counts its whole sweep of blades), it stops
// heading in toward it and turns out and round it, harder the closer it is.
// Gives the direction it now wants (xy) and how close it came (w, 0 clear to
// 1 at the surface).
const HAWK_BUFFET = 1.5; // how much harder than a bird gusts knock it, attacking (it flies faster, and further between)
const HAWK_MARGIN = 0.25; // world units out from the surface, where it starts to turn off
const HAWK_SHY_TURN = 8.0; // how hard it turns away at the surface
const HAWK_BREAK_OFF = 0.5; // this close, an attack is given up
fn hawk_wary(pos: vec2f, want: vec2f, size: f32) -> vec4f {
  var dir = want / max(length(want), 1e-6);
  var near = 0.0;
  for (var k = 0u; k < MAX_OBSTACLES; k++) {
    let o = p.obstacles[k];
    if (o.w < 0.5) {
      continue;
    }
    var core = from_obstacle(pos, o);
    if (is_turbine(o) && distance(pos, o.xy) - o.z < length(core.xy) - core.z) {
      core = vec3f(pos - o.xy, o.z); // nearer the sweep of its blades than its mast
    }
    let d = length(core.xy);
    let gap = d - core.z - size;
    if (gap >= HAWK_MARGIN || d < 1e-6) {
      continue;
    }
    let out = core.xy / d;
    let close = clamp(1.0 - gap / HAWK_MARGIN, 0.0, 1.0);
    near = max(near, close);
    var side = vec2f(-out.y, out.x);
    side *= select(-1.0, 1.0, dot(side, dir) >= 0.0);
    // No more heading in, and out and round, the more the closer.
    dir += out * max(-dot(dir, out), 0.0);
    dir += (out * close + side) * close * close * 2.0;
  }
  return vec4f(normalize(dir + vec2f(1e-6, 0.0)), 0.0, near);
}

@compute @workgroup_size(8)
fn hunt(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x;
  if (k >= min(p.predators, MAX_PREDATORS) || p.count == 0u) {
    return; // a predator not hunting keeps its place for when it is let back in
  }
  if (k == 0u && p.player.x > 0.0) {
    return; // the player's falcon: flown from falcon.ts
  }
  var h = predators[k];
  let kind = raptor_of(h.kind);
  let size = p.predator_size * kind.size;
  let was = h.vel;
  let is3d = p.extent.z > 0.0;
  h.timer -= p.dt;
  h.seed = hash(h.seed);
  h.prey = h.prey % p.count;
  let holding = is_taken(birds[h.prey].phase) && taken_by(birds[h.prey].phase) == k && birds[h.prey].alarm > 0.0;
  if (is_taken(birds[h.prey].phase) && !holding) {
    h.prey = hash(h.seed + 311u) % p.count; // another got there first, or it has had it
  }
  if (!is3d) {
    h.style = CHASE; // seen from below, there is no above to stoop from
  } else if (h.state == CRUISING && kind.stoop_chance >= 1.0) {
    h.style = STOOP; // a kind that never chases doesn't begin with one either
  }

  if (h.state == CRUISING) {
    // How crowded it is about its prey, from a glance at a few birds each
    // step, and about another bird it might watch instead.
    let watched = birds[h.prey].pos;
    let other = hash(h.seed + 977u) % p.count;
    let elsewhere = birds[other].pos;
    var seen = 0.0;
    var seen_elsewhere = 0.0;
    for (var n = 0u; n < CROWD_LOOKS; n++) {
      let at = birds[hash(h.seed + 101u + n) % p.count].pos;
      let open = !sheltered(at);
      seen += select(0.0, 1.0, open && distance(at, watched) < p.fear_radius);
      seen_elsewhere += select(0.0, 1.0, open && distance(at, elsewhere) < p.fear_radius);
    }
    // Climbing to stoop, it has picked a bird in the crowd, maybe at its edge,
    // and goes by the crowd it set out for (STOOP_WAIT limits how long).
    if (!(h.timer < 0.0 && h.style == STOOP)) {
      h.crowd = mix(h.crowd, seen / f32(CROWD_LOOKS), min(CROWD_SETTLE * p.dt, 1.0));
    }

    // Once it may attack, it sets out only over a crowd, and gives up if the
    // crowd thins out; until then it waits, the timer held at 0.
    let out_for = -h.timer;
    let enough = select(CROWD_START, CROWD_KEEP, out_for > 1.5 * p.dt); // (the timer has already counted this step down)
    if (h.timer <= 0.0 && h.crowd < enough) {
      h.timer = 0.0;
    }
    let setting_out = h.timer < 0.0;

    if (holding) {
      // It keeps hold of the bird in its feet.
    } else if (!setting_out) {
      // Resting or waiting, it keeps its eye on the most crowded place it sees.
      let crowd_elsewhere = seen_elsewhere / f32(CROWD_LOOKS);
      if (crowd_elsewhere > h.crowd + CROWD_SWITCH) {
        h.prey = other;
        h.crowd = crowd_elsewhere;
      }
    } else if (h.style == STOOP) {
      // Ready to stoop, it looks for a bird in the same crowd, steeper below it.
      let centre = birds[h.prey].pos;
      var best = prey_score(h.pos, centre);
      for (var n = 0u; n < LOOKS; n++) {
        let j = hash(h.seed + n) % p.count;
        let at = birds[j].pos;
        let score = prey_score(h.pos, at);
        if (score < best && distance(at, centre) < p.fear_radius) {
          best = score;
          h.prey = j;
        }
      }
    }

    let prey = birds[h.prey].pos;
    let near = distance(h.pos, prey);
    let below = h.pos.y - prey.y;
    let aside = length((prey - h.pos).xz);
    if (h.style == STOOP && h.timer < -STOOP_WAIT) {
      // It could not get above a bird. It will chase one instead; or if its
      // kind never does, soar a while and try again.
      if (kind.stoop_chance < 1.0) {
        h.style = CHASE;
      } else {
        h.timer = mix(REST_TIME.x, REST_TIME.y, random01(h.seed + 1u));
      }
    }
    if (!setting_out) {
      h.aim = circle_over(h, prey, k);
    } else if (h.style == STOOP) {
      // By day it dives on a slant, out of the sun, rather than from overhead.
      let steep = mix(STOOP_STEEP, tan(STOOP_SUN_LOW), p.glare);
      if (near < STOOP_RANGE * p.fear_radius * sight(h.pos, prey) && below > steep * aside && below > STOOP_DROP * mix(1.0, 0.6, p.glare) * p.fear_radius && prey.y > STOOP_FLOOR * p.extent.y) {
        h.state = ATTACKING;
        h.timer = mix(ATTACK_TIME.x, ATTACK_TIME.y, random01(h.seed));
      } else {
        // It climbs out well above its prey: by day, up the line from the
        // bird to the sun (no lower than STOOP_SUN_LOW), so that it will dive
        // out of the glare.
        let flat = normalize(p.sun.xz + vec2f(1e-6, 0.0));
        let low = max(asin(clamp(p.sun.y, -1.0, 1.0)), STOOP_SUN_LOW);
        let dive_from = normalize(mix(vec3f(0.0, 1.0, 0.0), vec3f(flat.x * cos(low), sin(low), flat.y * cos(low)), p.glare));
        let start = prey + dive_from * STOOP_RANGE * p.fear_radius * 0.8;
        h.aim = vec3f(start.x, min(start.y, 0.9 * p.extent.y), start.z);
      }
    } else if (near < ATTACK_RANGE * p.fear_radius * sight(h.pos, prey)) {
      h.state = ATTACKING;
      h.timer = mix(ATTACK_TIME.x, ATTACK_TIME.y, random01(h.seed));
    } else {
      // It flies down at the crowd, coming round to the sun's side of it.
      h.aim = prey + p.sun * ATTACK_RANGE * p.fear_radius * 0.8 * p.glare;
    }
  }

  var aim = h.aim;
  var speed = p.hunt_speed * kind.cruise_speed;
  var turn = kind.cruise_turn;
  if (h.state == ATTACKING) {
    let prey = birds[h.prey];
    let gap = distance(h.pos, prey.pos);
    let stoop = h.style == STOOP;
    // It heads for where its prey is going, not where it is. Diving, it
    // gathers speed but turns less sharply.
    speed = p.hunt_speed * select(ATTACK_SPEED, mix(ATTACK_SPEED, kind.stoop_speed, dive(h.vel, is3d)), stoop);
    let lead = min(gap / max(speed, 1e-3), 0.6);
    aim = prey.pos + prey.vel * lead;
    turn = select(kind.attack_turn, kind.stoop_turn, stoop);
    // A strike, an escape, a dive past its prey or an attack run too long: it
    // breaks off. It strikes at a bird within reach of its talons.
    let escape = select(ESCAPE_RANGE, STOOP_RANGE * 1.3, stoop) * p.fear_radius;
    // It pulls out of a dive with room to spare above the ground.
    let past = stoop && (h.pos.y < prey.pos.y - 0.3 * p.fear_radius || h.pos.y < -0.5 * p.extent.y);
    if (gap < size * 1.5 || gap > escape || past || h.timer <= 0.0 || sheltered(prey.pos)) {
      // Falcon 3D: a rival's strike now and then takes the bird, but never
      // one the player's falcon has its eye on.
      if (gap < size * 1.5 && is3d && p.player.x > 0.0 && !is_taken(prey.phase)
          && distance(prey.pos, predators[0].aim) > PREY_LOCK && random01(h.seed + 7u) < RIVAL_CATCHES) {
        birds[h.prey] = Bird(prey.pos, TAGGED + TAKEN_BY * f32(k) + prey.phase % 6.28318, prey.vel, 1.0);
        h.caught = p.time;
      }
      h.state = CRUISING;
      h.timer = mix(REST_TIME.x, REST_TIME.y, random01(h.seed + 1u)) + select(0.0, CARRY, h.caught == p.time && p.time > 0.0);
      h.aim.y = cruise_height(h.seed);
      h.style = select(CHASE, STOOP, is3d && random01(h.seed + 6u) < kind.stoop_chance);
    }
  }

  if (h.state == CRUISING && h.timer < 0.0) {
    // Setting out, it flies faster, and turns and climbs (or sinks) harder.
    speed = p.hunt_speed * MOUNT_SPEED;
    turn = MOUNT_TURN;
  }
  let to = aim - h.pos;
  var want = to / max(length(to), 1e-6) * speed;
  if (h.state == CRUISING && is3d) {
    // Cruising, it glides more or less level, climbing or sinking gently,
    // always going forward: with its aim right above or below it, it keeps
    // on its way and turns back, and so climbs or sinks in wide circles.
    let climb = select(CRUISE_CLIMB, vec2f(MOUNT_CLIMB), h.timer < 0.0);
    let across = vec3f(to.x, 0.0, to.z);
    let ahead = vec3f(h.vel.x, 0.0, h.vel.z) + vec3f(1e-6, 0.0, 0.0);
    let heading = normalize(select(ahead, across, length(across) > 0.1 * p.extent.y));
    want = heading * speed;
    want.y = clamp(to.y * 2.0, -climb.y * speed, climb.x * speed);
    // Out of a dive, still fast, it swings back up on its speed, slowing as
    // it climbs, and levels out near the top of the box.
    // It turns its flight path round, rather than braking, so it keeps its
    // speed through the turn.
    let now = length(h.vel);
    if (now > speed * 1.2) {
      let rise = select(0.8, 0.0, h.pos.y > 0.8 * p.extent.y);
      let path = normalize(vec3f(heading.x, rise, heading.z));
      let dir = normalize(mix(h.vel / now, path, min(ZOOM_TURN * p.dt, 1.0)) + vec3f(0.0, 1e-4, 0.0));
      want = dir * now * pow(ZOOM_SLOWING, p.dt);
      turn = 1.0 / max(p.dt, 1e-6); // exactly onto it
    }
  }
  // In a wind (3D), waiting over the flock, it hangs in the air rather than
  // circling: it faces into the wind, flying as fast as it blows, and so
  // holds its place over the ground, edging toward where it would circle.
  // Attacking, it is knocked about by the gusts, so its strike is less sure.
  let windy = windiness();
  if (windy > 0.0 && is3d) {
    if (h.state == CRUISING && h.timer >= 0.0 && length(h.vel) < speed * 1.2) {
      let drift = to * vec3f(1.0, 0.0, 1.0);
      let edge = drift / max(length(drift), 1e-6) * min(length(drift), 0.3) * 0.4;
      let hang = -air() + edge + vec3f(0.0, want.y, 0.0);
      want = mix(want, hang, smoothstep(0.15, 0.6, windy) * 0.85);
    } else if (h.state == ATTACKING) {
      h.vel += buffet(h.pos, windy) * HAWK_BUFFET * p.dt;
    }
  }
  // Herding: it gives chimneys, balloons and turbines a wide berth, turning
  // off well before it reaches one; coming close to one breaks off an attack.
  let wary = hawk_wary(h.pos.xy, want.xy, size);
  if (wary.w > 0.0) {
    want = vec3f(wary.xy * length(want.xy), want.z);
    turn = max(turn, HAWK_SHY_TURN * wary.w);
    if (h.state == ATTACKING && wary.w > HAWK_BREAK_OFF) {
      h.state = CRUISING;
      h.timer = mix(REST_TIME.x, REST_TIME.y, random01(h.seed + 1u));
      h.aim.y = cruise_height(h.seed);
    }
  }
  h.vel += (want - h.vel) * min(turn * p.dt, 1.0);
  h.pos = clamp(h.pos + (h.vel + air()) * p.dt, -p.extent * 1.1, p.extent * 1.1);
  // It keeps out of the ring, sliding round its rim.
  if (sheltered(h.pos)) {
    let off = h.pos.xy - p.zone.xy;
    let d = length(off);
    let out = select(vec2f(1.0, 0.0), off / d, d > 1e-6);
    h.pos = vec3f(p.zone.xy + out * p.zone.z, h.pos.z);
    h.vel = vec3f(h.vel.xy - out * min(dot(h.vel.xy, out), 0.0), h.vel.z);
  }
  var hp = h.pos;
  var hv = h.vel;
  keep_out(&hp, &hv);
  h.pos = hp;
  h.vel = hv;
  // How often it beats its wings goes by its kind and how hard it works them,
  // each bird a little faster or slower.
  let beats = raptor_beat(kind, raptor_work(h, k)).z * (0.92 + f32(k % 5u) * 0.04);
  h.phase = (h.phase + 6.28318 * beats * p.dt) % 6.28318;
  let since = p.time - h.caught;
  if (h.caught > 0.0 && since >= STRIKE_BEATS && since - p.dt < STRIKE_BEATS) {
    h.phase = STRIKE_PHASE;
  }
  h.bank = bank_into(h.bank, was, h.vel);
  // Stooping, it folds its wings back once it is going down, easing them out
  // again as it pulls up or gives up.
  let down = -h.vel.y / max(length(h.vel), 1e-6);
  let fold = select(0.0, smoothstep(0.05, 0.3, down), is3d && h.state == ATTACKING && h.style == STOOP);
  if (fold > 0.0 || h.fold > 0.0 || h.state == ATTACKING) {
    h.fold = mix(h.fold, fold, min(FOLD_EASE * p.dt, 1.0));
  } else {
    h.fold = mix(h.fold, -soaring(h, speed, down), min(SOAR_EASE * p.dt, 1.0));
  }
  predators[k] = h;
}

// A bird of prey banks into a turn as a real one does, its wings tilted so
// their lift pulls it round: by atan(speed * turn rate / BANK_G), at most
// BANK_MAX, easing to it at BANK_EASE a second. Turning left (seen from above)
// it drops its left wing. falcon3d.ts banks the player's falcon the same way.
const BANK_G = 0.6;
const BANK_MAX = 1.1;
const BANK_EASE = 5.0;
const FOLD_EASE = 4.0; // a second, how quickly a bird of prey folds its wings to stoop, or opens them
const SOAR_EASE = 2.5; // a second, how quickly it spreads them to soar, or draws them in again

fn bank_into(bank: f32, was: vec3f, vel: vec3f) -> f32 {
  let a = vec2f(was.x, was.z);
  let b = vec2f(vel.x, vel.z);
  if (p.extent.z == 0.0 || p.dt <= 0.0 || length(a) < 1e-4 || length(b) < 1e-4) {
    return bank * exp2(-p.dt * BANK_EASE);
  }
  // Signed turn, about p.up, from the old heading to the new; left is positive.
  let turn = atan2(a.y * b.x - a.x * b.y, dot(a, b)) / p.dt;
  let want = clamp(atan(length(vel) * turn / BANK_G), -BANK_MAX, BANK_MAX);
  return mix(bank, want, min(BANK_EASE * p.dt, 1.0));
}

// How far a cruising bird of prey is soaring, 0 to 1: waiting over the flock,
// on its circle or wheeling round to it, and neither sinking nor still fast
// from a dive. Straight on its way there, setting out to hunt, or hanging in a
// wind, it glides. It waits only a few seconds between attacks, so with a
// crowd to hunt it soars but briefly.
fn soaring(h: Predator, speed: f32, down: f32) -> f32 {
  if (p.extent.z == 0.0 || h.timer < 0.0) {
    return 0.0;
  }
  // (circle_over aims a little way on round the circle, within its radius.)
  let off = length((h.aim - h.pos).xz) / (CIRCLE_RADIUS * p.extent.y);
  let wheeling = smoothstep(0.15, 0.4, abs(h.bank));
  return max(1.0 - smoothstep(1.2, 2.0, off), wheeling)
    * (1.0 - smoothstep(0.1, 0.25, down))
    * (1.0 - smoothstep(1.8, 2.8, length(h.vel) / max(speed, 1e-6)))
    * (1.0 - smoothstep(0.15, 0.6, windiness()));
}

// How much a predator ready to stoop wants the bird at `at`: lower is better,
// the one most steeply below it within reach.
fn prey_score(pos: vec3f, at: vec3f) -> f32 {
  let d = distance(pos, at);
  let below = pos.y - at.y;
  if (below <= 0.0 || d > STOOP_RANGE * p.fear_radius || at.y < STOOP_FLOOR * p.extent.y) {
    return 100.0 + d; // none below it within reach: the nearest, then
  }
  return length((at - pos).xz) - 0.5 * below - (sight(pos, at) - 1.0) * p.fear_radius;
}

// How well a hawk at `pos` sees a bird at `at`, against or with the sun: 1
// without it; better with the sun behind it, worse looking into it.
fn sight(pos: vec3f, at: vec3f) -> f32 {
  let look = normalize(at - pos + vec3f(1e-6, 0.0, 0.0));
  return 1.0 - HUNTER_SIGHT * p.glare * dot(look, p.sun);
}

// Where a predator resting or waiting flies to next: round a circle high over
// its prey (in 2D, near the top of the sky over it), each its own way round.
fn circle_over(h: Predator, prey: vec3f, k: u32) -> vec3f {
  let is3d = p.extent.z > 0.0;
  let r = CIRCLE_RADIUS * p.extent.y;
  let height = select(h.aim.y, cruise_height(h.seed), h.aim.y < 0.5 * p.extent.y);
  // The circle is level in 3D; in 2D it stands in the plane of the sky.
  // In 3D it waits on the sun's side of the flock, the more so the lower the sun.
  let sunward = p.sun.xz * SUN_SIDE * r * p.glare;
  var centre = vec3f(prey.x + sunward.x, height, prey.z + sunward.y);
  centre = clamp(centre, -p.extent + r, p.extent - r);
  if (!is3d) {
    centre = vec3f(clamp(prey.x, -p.extent.x + r, p.extent.x - r), p.extent.y - 1.2 * r, 0.0);
  }
  let offset = h.pos - centre;
  let flat = select(vec2f(offset.x, offset.y), vec2f(offset.x, offset.z), is3d);
  let way = select(1.0, -1.0, k % 2u == 1u);
  let angle = atan2(flat.y, flat.x) + way * 0.9; // a little way on round it
  let on = vec2f(cos(angle), sin(angle)) * r;
  if (is3d) {
    return vec3f(centre.x + on.x, height, centre.z + on.y);
  }
  return vec3f(centre.x + on.x, centre.y + on.y, 0.0);
}

// How high a predator circles, in 3D: near the top of the box.
fn cruise_height(seed: u32) -> f32 {
  return mix(0.6, 0.85, random01(seed + 5u)) * p.extent.y;
}
