// Birds live in 3D. In 2D mode every z (position and velocity) is exactly 0
// and stays 0, since no rule ever pushes along z, so one simulation serves both.
struct Bird {
  pos: vec3f,
  phase: f32, // where its wings are in their beat, 0 to 2π (fills pos's padding)
  vel: vec3f,
  alarm: f32, // 0 calm to 1 fleeing; it spreads from bird to bird (fills vel's padding)
}

// A bird of prey. It cruises about the flock, and attacks a bird that comes
// close enough (see hunt in flock.wgsl).
const MAX_PREDATORS = 5u;
const MAX_OBSTACLES = 24u;
const ATTACKING = 0.0;
const CRUISING = 1.0;
const CHASE = 0u; // how it attacks: level and flapping, straight at its prey
const STOOP = 1u; // or (in 3D) from above, its wings folded, in a steep dive
// A field added here is to be read in predator_at of textured.wgsl too.
struct Predator {
  pos: vec3f,
  phase: f32, // wing beat, as for a bird
  vel: vec3f,
  timer: f32, // attacking: seconds before it gives up; cruising: before it may attack again
  aim: vec3f, // where it is cruising to
  state: f32, // ATTACKING or CRUISING
  // The bird it has its eye on, in the thick of the flock, or is attacking. The
  // player's falcon: the bits of an f32, how far it has thrown its feet forward
  // to strike, 0 to 1, and 10 more when seen through its own eyes.
  prey: u32,
  seed: u32, // for its random choices
  // CHASE or STOOP: how it will attack next, or is attacking. The player's: the
  // bits of an f32, how far its wings are held still in a climb, 0 to 1; below 0,
  // how far it beats them sprinting or carrying a bird off.
  style: u32,
  crowd: f32, // the share of the flock about its prey, as near as it can tell
  bank: f32, // its roll into a turn (3D), radians: positive drops its left wing
  // How far its wings are folded back for an attack dive (3D), 0 to 1; below 0,
  // how far they and its tail are spread to soar, -1 all the way. At 0 it glides.
  fold: f32,
  kind: u32, // its place in RAPTORS: how it is drawn and how it flies
  caught: f32, // when it last caught a bird (Falcon 3D), on p.time's clock; 0 if never
}
// What tells one kind from another: its figures, written by raptors.ts.
fn raptor_of(kind: u32) -> Raptor {
  return raptor_figures(kind);
}

// Mirrors writeParams() in flock.ts, field for field.
struct Params {
  extent: vec3f, // half-size of the world: it spans [-extent, extent]; z is 0 in 2D
  dt: f32,

  grid: vec3u, // cells along x, y and z (z is 1 in 2D)
  count: u32,

  cell: f32, // cell side, at least view_radius, so 3x3x3 cells hold every neighbour
  view_radius: f32,
  separation_radius: f32,
  separation: f32,

  alignment: f32,
  cohesion: f32,
  min_speed: f32,
  max_speed: f32,

  edge_margin: f32,
  edge_turn: f32,
  size: f32,
  time: f32, // seconds of flight, for wing beats

  // Drawing
  view_proj: mat4x4f,
  up: vec3f, // the world's up for a bird's wings: z in 2D (seen from below), y in 3D
  flap: f32, // how far the flock's wings swing, times what is real: 1 in 3D, more in 2D
  eye: vec3f,
  fog: f32, // how far the farthest birds fade into the sky (0 in 2D)
  fog_start: f32,
  fog_end: f32,
  box_alpha: f32, // the outline of the 3D box, shown while the camera moves

  // Birds of prey
  predators: u32, // how many hunt, up to MAX_PREDATORS
  cursor: vec3f, // the pointer, while it hunts: one more predator (in 3D, the eye)
  cursor_on: f32, // 0 unless it hunts; then how strongly, up to 1
  fear_radius: f32, // the scale of a hunt: the crowd a hawk looks for, how close it strikes from
  flee: f32, // how hard they steer away
  hunt_speed: f32, // a predator's top speed in a chase
  predator_size: f32, // times its kind's own size
  cursor_ray: vec3f, // in 3D, the way from the eye through the pointer; 0 in 2D
  flee_radius: f32, // birds flee a predator, or the pointer, this close
  sun: vec3f, // the way to the sun
  glare: f32, // how bright it is, 0 to 1: 0 in 2D, and at night

  // Herding (2D): the circle whose share of the flock is counted (listen.wgsl)
  zone: vec3f, // x, y, radius
  zone_on: f32, // 0 with none; else how firmly it holds the birds in it, up to 1
  // Herding (2D): things in the sky that birds fly round. x, y, radius, and
  // w the kind: 0 none, 1 a ball at (x, y) (a balloon), 2 a tower standing up
  // from below the screen, its rounded top at (x, y), 5 one hanging down from
  // above it, its rounded foot at (x, y), 3 to 4 a wind turbine:
  // a mast up to its hub at (x, y), and blades `radius` long, turned to
  // fract(w) of a full turn.
  obstacles: array<vec4f, MAX_OBSTACLES>,
  // The wind, which carries birds and hawks along with the air (xy, world
  // units a second; in 3D along x and z, see air()), and how far the air has
  // moved in all (zw, 2D), for the streaks that show it.
  wind: vec4f,
  // Falcon (2D): x 1 when predator 0 is flown by the player rather than by
  // hunt(), 2 while it dives or sprints (it catches only then); y how close it
  // must come to a bird to catch it (world units); z the most neighbours a bird
  // may have and still be picked out of the flock (a hawk can't single one out
  // of a crowd); w seconds between catches.
  player: vec4f,
  // Migration (2D, a side-scroller): x the control, 0 off, RUN_SWARM,
  // RUN_LEADER (bird 0 is flown by the page) or RUN_SHAPE; y how close a
  // flying bird must pass a waiting stray to take it along; z how much birds
  // steer round obstacles themselves (of what they do in Herding); w the
  // ground: a bird below it dies.
  run: vec4f,
  // The point the flock is drawn to (xy) and how hard, along x (z) and y (w).
  goal: vec4f,
  // RUN_SWARM: the climb or sink the flock is steered to (x, world units a
  // second) and how hard (y); how far the far and near scenery have scrolled (z, w, of the screen's width).
  lift: vec4f,
  // No bird comes closer to another than this (world units), whatever its
  // separation radius: about its wingspan, or 0 in the 2D games.
  wing_clear: f32,
  // Above 0, a bird follows its nearest NEAREST neighbours, as far off as a
  // cell is wide, instead of all within view_radius (starlings, if asked).
  nearest: f32,
  // Above 0, birds are drawn back over their roost (roost_pull), and strays
  // and small groups toward the greatest mass of birds they see (sight_pull):
  // starlings, if asked.
  roost: f32,
  sight: f32,
  // Starlings again, each if asked: above 0, a bird wavers in its flight
  // (waver); turns no sharper than TURN_MOST; and turns as its neighbours
  // turn, besides lining up with them (TURN_COPIED), or at 2 with momentum
  // instead of lining up (swing).
  waver: f32,
  arcs: f32,
  copy_turns: f32,
  // And above 0 (in 3D only), each keeps more room on one side than the other (own_side).
  loose: f32,
  // And above 0 (in 3D only), each keeps to the height of those it follows (LEVEL_DRAW).
  level: f32,
  // Falcon 3D: the birds the player's could get to as it flies now, besides
  // those well below it (see on_reach in flock.wgsl): those no higher above it
  // than swoop, and those nearer than chase and no higher than chase_up of
  // their distance.
  swoop: f32,
  chase: f32,
  chase_up: f32,
  // How often the flock's kind of bird beats its wings, beats a second on the
  // level (species-mesh.ts), or 0 for the plain bird (see wing_pace).
  beat_rate: f32,
  // Falcon 3D: above 0, the walls stand round: a circle of this radius about
  // the middle (see edge_steer in flock.wgsl).
  round: f32,
  // Falcon 3D, the eagle and hare test: above 0, the one bird is a quarry,
  // drawn as a hare of this length (world units).
  quarry: f32,
  // How big a bird on the ground is drawn, beside one in the air (see land_size).
  grounded: f32,
  // Resting on the ground (3D; see rests.ts and rest in flock.wgsl): x, how
  // many places there are for it, 0 if the page itself puts the birds on the
  // ground (about the first of `rests`), -1 if there are none; y and z, how long a party of birds flies
  // and then rests (seconds); w, the share of the parties that do.
  rest: vec4f,
  // Each place, two at a time: where its middle is and how far it reaches; then
  // how many spots it has for birds to stand on, of the PERCHES it may have.
  // Each spot has in w, on a cliff (perches.ts), the way out from the rock
  // (radians, from x to z; 10 more on a ledge), and on open ground 20.
  rests: array<vec4f, 16>,
  perches: array<vec4f, 1024>,
}

// The air's own motion, world units a second, which carries birds and birds
// of prey along: p.wind's xy in 2D (Herding, Migration), its x and z in 3D
// (the wind under a cloudy or stormy sky, sky.ts).
fn air() -> vec3f {
  if (p.extent.z > 0.0) {
    return vec3f(p.wind.x, 0.0, p.wind.y);
  }
  return vec3f(p.wind.xy, 0.0);
}

const RUN_SWARM = 1.0;
const RUN_LEADER = 2.0;
const RUN_SHAPE = 3.0;
fn running() -> bool {
  return p.run.x > 0.5;
}

// A bird's state rides on its wing phase (which otherwise runs 0 to 2π), in
// hundreds: FLYING; TAGGED, caught by the player's falcon, so it is drawn
// marked and not caught again; and in Migration DEAD, falling out of the sky
// (or gone), or WAITING, a stray the flock may take along as it passes.
const FLYING = 0u;
const TAGGED_STATE = 1u;
const DEAD = 2u;
const WAITING = 3u;
const TAGGED = 100.0;
fn state_of(phase: f32) -> u32 {
  return u32(max(phase, 0.0) / 100.0);
}
fn is_tagged(phase: f32) -> bool {
  return state_of(phase) == TAGGED_STATE;
}
// Falcon 3D: a caught bird is taken: snatched to the falcon's feet, carried a
// moment, then gone. Its alarm is then how much of that is left, 1 down to 0.
fn is_taken(phase: f32) -> bool {
  return p.extent.z > 0.0 && is_tagged(phase);
}
// In 3D a bird on the ground, out of the grid: one that rests a while (rest in
// flock.wgsl), or in Falcon 3D's feeding flocks one the page put there, which
// stands till the page writes it anew, flying.
fn is_landed(phase: f32) -> bool {
  return p.extent.z > 0.0 && state_of(phase) == WAITING;
}
// Landed, from here up it is sitting, not standing: 1 more once it is down.
const SITTING = 310.0;
// Which bird of prey took it: 10 more on its phase for each before that one,
// so 0 for the player's.
const TAKEN_BY = 10.0;
fn taken_by(phase: f32) -> u32 {
  return u32(max(phase - TAGGED, 0.0) / TAKEN_BY);
}
// It is carried until CARRY seconds after the catch, long enough to be noticed,
// and shrinks away in the last TAKEN_SHRINKS of that. A rival's feet stay flung
// out a moment, as falcon3d.ts has the player's: how far, 1 to 0.
const CARRY = 2.5;
const TAKEN_SHRINKS = 0.1;
fn holds_out(alarm: f32) -> f32 {
  return 1.0 - smoothstep(0.4, 0.85, (1.0 - alarm) * CARRY);
}
// Flying on, it carries the bird in its feet, its legs hanging below its belly,
// till it is gone: how firmly, `since` seconds after the catch.
fn grips(since: f32) -> f32 {
  return smoothstep(0.0, 0.1, since) * (1.0 - smoothstep(CARRY * (1.0 - TAKEN_SHRINKS), CARRY, since));
}

// Its wings, thrown up to brake as it strikes, are let go sooner than its feet, straight
// into a downstroke: how far they still are up, `since` seconds after the catch.
const STRIKE_BEATS = 0.09; // seconds after it, its wings up, from which its beat runs on from
const STRIKE_PHASE = 0.7; // here, so that they come down from the top of it
fn wings_up(since: f32) -> f32 {
  return 1.0 - smoothstep(0.12, 0.27, since);
}

// A bird of prey's legs swing from its hips (Raptor.hip: x, z, inside its belly,
// in its lengths). In flight they are tucked up into its belly feathers, out of sight but for a hawk's
// feet, under its tail; in the last moment
// before it strikes they swing forward and down from the hip, LEG_BACK radians
// behind straight down to LEG_FORWARD before it, toes spread. Carrying a bird
// they hang LEG_CARRIES behind. Raptor.holds is how far below the hip it
// holds the bird.
const LEG_BACK = 1.4;
const LEG_FORWARD = 1.05;
const LEG_CARRIES = 0.35;
const STRIKE_PITCH = 0.8; // radians its body pitches up, striking
fn leg_angle(strike: f32, grip: f32) -> f32 {
  return max(mix(-LEG_BACK, LEG_FORWARD, smoothstep(0.0, 1.0, strike)), mix(-LEG_BACK, -LEG_CARRIES, grip));
}
fn leg_out(strike: f32, grip: f32) -> f32 {
  return max(smoothstep(0.0, 0.45, strike), grip);
}
// Where its feet hold a bird: ahead of and above its middle, in its lengths (as hawk_vertex draws them).
// `flung` is how far its wings are up, which pitches its body: less than
// `strike` once it has let them go and holds its catch with its feet still out.
fn feet_at(kind: u32, strike: f32, grip: f32, flung: f32) -> vec2f {
  let bird = raptor_of(kind);
  let a = leg_angle(strike, grip);
  let long = bird.holds * leg_out(strike, grip);
  let foot = bird.hip + long * vec2f(sin(a), -cos(a));
  let pitch = STRIKE_PITCH * smoothstep(0.0, 0.6, flung);
  return vec2f(foot.x * cos(pitch) - foot.y * sin(pitch), foot.x * sin(pitch) + foot.y * cos(pitch));
}
// The alarm a bird is drawn with, or -1, in gold: caught, or a stray. A bird
// taken in 3D keeps its own colours, as the feet and the message tell of it.
fn shown_alarm(phase: f32, alarm: f32) -> f32 {
  if (is_taken(phase) || is_landed(phase)) {
    return 0.0;
  }
  return select(alarm, -1.0, is_tagged(phase) || state_of(phase) == WAITING);
}
// A caught bird is drawn a little larger, to stand out; one taken
// shrinks away at the last.
fn tag_size(phase: f32, alarm: f32) -> f32 {
  if (is_taken(phase)) {
    return 1.2 * smoothstep(0.0, TAKEN_SHRINKS, alarm);
  }
  return select(1.0, 1.4, is_tagged(phase));
}
// The flock is drawn far larger than the land under it, or it could hardly be
// seen: some 28 times. So a bird that comes down among hedges and rocks grows
// smaller on the way, and as it leaves them larger again (3D; how much it is
// scaled at `pos`).
const GROWN_BY = 0.45; // world units from its place to rest
fn land_size(pos: vec3f, phase: f32) -> f32 {
  // (A flock that the page itself put on the ground has its one place first.)
  let places = select(u32(max(p.rest.x, 0.0)), 1u, p.rest.x == 0.0 && p.rests[0].w > 0.0);
  if (p.extent.z <= 0.0 || places == 0u || is_tagged(phase)) {
    return 1.0;
  }
  if (is_landed(phase)) {
    return p.grounded;
  }
  var near = GROWN_BY;
  for (var k = 0u; k < min(places, 8u); k++) {
    let place = p.rests[k * 2u];
    let off = pos - place.xyz;
    near = min(near, length(vec2f(max(length(off.xz) - place.w, 0.0), off.y)));
  }
  return mix(p.grounded, 1.0, smoothstep(0.0, GROWN_BY, near));
}
// The grid slot of a bird left out of the grid: Migration's dead and waiting,
// and Falcon 3D's taken.
const NOT_IN_GRID: u32 = 0xffffffffu;
// Where a gone bird is put, out of the way below the world; and whether it is there.
fn is_gone(pos: vec3f) -> bool {
  return pos.y < -p.extent.y - 0.5;
}

// A wind turbine's mast, as thick as birds find it, and its blades: TURBINE_BLADES
// of them, as wide (each side of the middle) as BLADE_ROOT of their length at
// the hub, narrowing to BLADE_TIP at the tip.
const MAST_RADIUS = 0.02;
const TURBINE_BLADES = 3u;
const BLADE_ROOT = 0.05;
const BLADE_TIP = 0.02;

// From the nearest point of an obstacle's solid middle (its centre, or its
// tower's or mast's axis) to `at` (xy), and how far out from there its surface
// is (z).
fn is_turbine(o: vec4f) -> bool {
  return o.w > 2.5 && o.w < 4.5;
}
fn from_obstacle(at: vec2f, o: vec4f) -> vec3f {
  var core = select(o.xy, vec2f(o.x, min(at.y, o.y)), o.w > 1.5);
  if (o.w > 4.5) {
    core = vec2f(o.x, max(at.y, o.y));
  }
  return vec3f(at - core, select(o.z, MAST_RADIUS, is_turbine(o)));
}

// A turbine's blade nearest `at`: the offset to `at` from the nearest point
// on its middle line (xy), how far along the blade that point is (z, 0 at the
// hub, 1 at the tip), and the blade's half-width there (w).
fn nearest_blade(at: vec2f, o: vec4f) -> vec4f {
  let turned = fract(o.w) * 6.28318;
  let rel = at - o.xy;
  var best = vec4f(1e9, 0.0, 0.0, 0.0);
  for (var b = 0u; b < TURBINE_BLADES; b++) {
    let a = turned + f32(b) * 6.28318 / f32(TURBINE_BLADES);
    let dir = vec2f(cos(a), sin(a));
    let along = clamp(dot(rel, dir), 0.0, o.z);
    let off = rel - dir * along;
    if (dot(off, off) < dot(best.xy, best.xy)) {
      best = vec4f(off, along / o.z, 0.0);
    }
  }
  // Narrowing to the tip, bellied out a little near the root.
  best.w = o.z * mix(BLADE_ROOT, BLADE_TIP, best.z) * (1.0 + 0.4 * sin(3.14159 * min(best.z * 2.5, 1.0)));
  return best;
}

// Puts something that has got inside an obstacle back on its surface, and
// takes away the part of its velocity that went in.
fn keep_out(pos: ptr<function, vec3f>, vel: ptr<function, vec3f>) {
  for (var k = 0u; k < MAX_OBSTACLES; k++) {
    let o = p.obstacles[k];
    if (o.w < 0.5) {
      continue;
    }
    let core = from_obstacle((*pos).xy, o);
    let off = core.xy;
    let d = length(off);
    if (d >= core.z) {
      continue;
    }
    let out = select(vec2f(0.0, 1.0), off / d, d > 1e-6);
    *pos = vec3f((*pos).xy + out * (core.z - d), (*pos).z);
    *vel = vec3f((*vel).xy - out * min(dot((*vel).xy, out), 0.0), (*vel).z);
  }
}

// A bird's wing beat, shared by its flight (flock.wgsl) and its drawing
// (birds.wgsl). x: the stroke, 1 with the wings up, -1 down; y: how fast it
// changes, below 0 on the downstroke; z: 1 while flapping, 0 while gliding.
// Now and then a bird stops to glide with its wings held out, and in 3D a bird
// diving steeply tucks them in and stops beating (see dive()).
fn wing_beat(vel: vec3f, phase: f32, i: u32, time: f32, is3d: bool) -> vec3f {
  let glide = sin(time * (0.9 + f32(i % 11u) * 0.08) + f32(i % 997u) * 4.08);
  let flapping = smoothstep(-0.75, -0.45, glide) * (1.0 - dive(vel, is3d));
  return vec3f(sin(phase), cos(phase), flapping);
}

// 0 in level flight, 1 for a bird heading steeply down (3D only).
fn dive(vel: vec3f, is3d: bool) -> f32 {
  if (!is3d) {
    return 0.0;
  }
  return smoothstep(0.5, 0.85, -vel.y / max(length(vel), 1e-6));
}

// How hard a bird of the flock works its wings, 0 flying level to 1: fleeing,
// or climbing steeply (3D only), as a bird of prey does (see raptor_work).
fn flock_work(vel: vec3f, alarm: f32, is3d: bool) -> f32 {
  let climb = select(0.0, smoothstep(0.05, 0.5, vel.y / max(length(vel), 1e-6)), is3d);
  return max(clamp(alarm, 0.0, 1.0), climb);
}

// How fast a bird beats its wings, in radians per second. A real kind has its
// own rate, whatever its speed, and beats a little faster working hard (`work`,
// see flock_work). The plain bird beats faster the faster it flies, one beat for
// every BODY_LENGTHS_PER_BEAT of its own lengths, within what most birds do.
// Each bird is a little faster or slower than the rest.
const BODY_LENGTHS_PER_BEAT = 3.0;
const BEAT_HARD = 1.15; // times as often, working its hardest
fn wing_pace(speed: f32, size: f32, i: u32, work: f32) -> f32 {
  let plain = clamp(speed / (size * BODY_LENGTHS_PER_BEAT), 2.5, 6.0);
  let beats = select(plain, p.beat_rate * mix(1.0, BEAT_HARD, work), p.beat_rate > 0.0);
  return 6.28318 * beats * (0.92 + f32(i % 5u) * 0.04);
}

// A bird of prey beats its wings sprinting after a bird or carrying one off (see
// raptor_effort) and to climb steeply, and holds them still otherwise, unless it is of a kind that
// beats them now and then as it cruises (see cruise_flapping): from STEEP.x, the
// sine of its climb, it begins to, and from STEEP.y (30 degrees) it does fully.
const STEEP = vec2f(0.35, 0.5);
// Swinging up out of a dive on its speed it holds them still as well, however
// steep: cruising, but this much of hunt_speed fast or more.
const RAPTOR_ZOOMS = vec2f(0.85, 1.0);

// Climbing, it beats them in bursts of some two seconds, with rests as long
// between: how far it rests them at `t` seconds, 0 to 1. The times are judged by
// eye. As climbRest in raptors.ts.
fn climb_rest(t: f32) -> f32 {
  let x = t % 4.0;
  return smoothstep(1.6, 2.0, x) * (1.0 - smoothstep(3.6, 4.0, x));
}

// Cruising, a kind with cruise_beats (the goshawk) beats them in short bursts of
// some 3 to 6 strokes, at the pace shown, with a long glide after each: whether
// it does at `t` seconds, 0 to 1.
fn cruise_flapping(every: f32, t: f32) -> f32 {
  if (every <= 0.0) {
    return 0.0;
  }
  let x = t % every;
  let lasts = 1.5 + 1.0 * fract(floor(t / every) * 0.618); // seconds, each burst its own
  return smoothstep(0.0, 0.3, x) * (1.0 - smoothstep(lasts, lasts + 0.3, x));
}

// With a bird in its feet it beats them as hard as sprinting, till the bird is gone,
// but not on the way steeply down, nor while it is fast from a stoop: from LADEN_FAST.x
// of hunt_speed flying level, or LADEN_FAST.y climbing, falling off over LADEN_EASE.
// falcon3d.ts has the player's.
const LADEN_FAST = vec2f(2.0, 1.8);
const LADEN_EASE = 0.3;
fn raptor_laden(h: Predator) -> f32 {
  let since = p.time - h.caught;
  if (h.caught <= 0.0 || since < 0.0 || since > CARRY + 0.4) {
    return 0.0;
  }
  let speed = length(h.vel);
  let rise = h.vel.y / max(speed, 1e-6);
  let limit = mix(LADEN_FAST.x, LADEN_FAST.y, smoothstep(0.0, 0.3, rise));
  return smoothstep(0.0, 0.1, since) * (1.0 - smoothstep(CARRY, CARRY + 0.4, since)) * (1.0 - smoothstep(0.35, 0.55, -rise))
    * (1.0 - smoothstep(limit - LADEN_EASE, limit, speed / max(p.hunt_speed, 1e-6)));
}

// How hard bird of prey k works its wings sprinting after a bird, 0 to 1: attacking, but
// not stooping; or carrying one off (see raptor_laden). The player's is as falcon3d.ts has it. The others begin to beat their
// wings as they pick up speed from SPRINTS.x of hunt_speed, fully from SPRINTS.y,
// and ease off as they give up; in 3D not on the way steeply down.
const SPRINTS = vec2f(0.6, 0.9);
fn raptor_effort(h: Predator, k: u32) -> f32 {
  if (k == 0u && p.player.x > 0.0) {
    return clamp(-bitcast<f32>(h.style), 0.0, 1.0);
  }
  if (h.state != ATTACKING || h.style == STOOP) {
    return raptor_laden(h);
  }
  let speed = length(h.vel);
  let down = -h.vel.y / max(speed, 1e-6);
  return smoothstep(SPRINTS.x, SPRINTS.y, speed / max(p.hunt_speed, 1e-6)) * smoothstep(0.0, 0.3, h.timer)
    * select(1.0, 1.0 - smoothstep(0.35, 0.55, down), p.extent.z > 0.0);
}

// Whether bird of prey k is beating them, 0 to 1.
fn raptor_flapping(h: Predator, k: u32) -> f32 {
  let speed = length(h.vel);
  let rise = h.vel.y / max(speed, 1e-6);
  let steep = smoothstep(STEEP.x, STEEP.y, rise);
  let t = p.time + f32(k) * 1.3; // each at its own times
  let player = k == 0u && p.player.x > 0.0;
  var fast = smoothstep(RAPTOR_ZOOMS.x, RAPTOR_ZOOMS.y, speed / max(p.hunt_speed, 1e-6));
  if (player) {
    fast = max(bitcast<f32>(h.style), 0.0); // as falcon3d.ts has it, with its rests in a climb
  }
  // On the level or climbing gently: not sinking, soaring, or fast from a dive.
  var cruise = 0.0;
  if (h.state == CRUISING) {
    cruise = cruise_flapping(raptor_of(h.kind).cruise_beats, t)
      * smoothstep(-0.25, -0.1, rise) * (1.0 - smoothstep(0.1, 0.5, -h.fold)) * (1.0 - fast);
  }
  var still = climb_rest(t);
  if (player) {
    still = fast;
  } else if (h.state == CRUISING) {
    still = max(still, fast);
  } else if (h.style == STOOP) {
    still = 1.0;
  }
  return max(mix(cruise, 1.0 - still, steep), raptor_effort(h, k));
}

// How hard it works them then, 0 to 1: the harder the steeper it climbs, and its
// hardest sprinting or carrying a bird. As beatRate in raptors.ts.
fn raptor_work(h: Predator, k: u32) -> f32 {
  return max(smoothstep(STEEP.x, 0.7, h.vel.y / max(length(h.vel), 1e-6)), raptor_effort(h, k));
}

// Its wingbeat then: the wings' top and bottom, in radians, and beats a second
// as the games show them (BEAT_PACE in raptors.ts).
fn raptor_beat(bird: Raptor, work: f32) -> vec3f {
  return mix(bird.beat_level, bird.beat_hard, work);
}

// A well-mixed hash, for random choices on the GPU (PCG).
fn hash(x: u32) -> u32 {
  let state = x * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

fn random01(x: u32) -> f32 {
  return f32(hash(x)) / 4294967295.0;
}
