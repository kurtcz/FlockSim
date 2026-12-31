// The landing page's cameras, which Tab goes through in turn (3D only): its
// own view of the whole flock (the OrbitCamera), then one with each bird of
// prey, if there are any, following it as it cruises and hunts. C changes the
// angle the bird is seen from (ANGLES), which stays as Tab goes on to the
// next bird. Behind a bird or through its eyes, a drag or the arrows turn the
// head to look about from there; from the other angles they circle the bird.
// Let go, and the view eases back.

import { raptor } from './raptors';
import { OVER_SEA, Rig, type OrbitCamera, type Vec3, type View } from './camera';
import { canyonHeight } from './canyon-map';
import { marshHeight } from './marsh-map';
import { coastHeight } from './coast-map';
import { LANDSCAPES, type Flock } from './flock';
import { Rests } from './rests';
import { skerryHeight } from './skerry';

const SWITCH_TIME = 0.7; // seconds to move from one camera to the next
const LOOK_YAW = Math.PI * 0.75; // how far round the head turns, either way
const LOOK_PITCH = 1.1; // and up or down
const LOOK_RATE = 1.4; // radians a second, with the arrows
const LOOK_BACK = 2.5; // how quickly it eases back once let go
const DEG = Math.PI / 180;
// The sea lies this far below the middle of the box, as in Falcon 3D: the
// landing page's own camera keeps it still, a following one flies over it.
const SEA = -1.5;

// Where a followed bird is seen from. Those outside it look at the bird from
// `round` (radians from the way it flies, to its left), `up` (above it, or
// below 0) and `off` (world units); behind it and through its eyes they look
// the way it flies; and for a flyby the camera waits ahead (see flyby).
// Where a camera outside a bird looks at it from (Falcon 3D's too).
export const OUTSIDE = {
  side: { round: 80 * DEG, up: 6 * DEG, off: 0.36 },
  front: { round: 14 * DEG, up: 5 * DEG, off: 0.42 },
  above: { round: 160 * DEG, up: 62 * DEG, off: 0.36 },
  below: { round: 20 * DEG, up: -62 * DEG, off: 0.36 },
};
export type Outside = (typeof OUTSIDE)['side'];
interface Angle {
  short: string; // for the button
  name: (bird: string) => string;
  outside?: Outside;
}
const ANGLES: Angle[] = [
  { short: 'Behind', name: (b) => `Behind the ${b}` },
  { short: 'Its eyes', name: (b) => `Through the ${b}'s eyes` },
  { short: 'Side', name: (b) => `Beside the ${b}`, outside: OUTSIDE.side },
  { short: 'Front', name: (b) => `In front of the ${b}`, outside: OUTSIDE.front },
  { short: 'Above', name: (b) => `Above the ${b}`, outside: OUTSIDE.above },
  { short: 'Below', name: (b) => `Below the ${b}`, outside: OUTSIDE.below },
  { short: 'Flyby', name: (b) => `The ${b} flies by` },
];
// (From above the eye is behind the bird, from below it is ahead, so that either
// way it flies up the screen.)
const EYES = 1; // of ANGLES
const FLYBY = 6; // of ANGLES
const FLYBY_LEAD = 1.4; // seconds of flight ahead of the bird that the camera waits
const FLYBY_NEAR = 0.8; // but at least so far, world units
const FLYBY_FAR = 2.2; // and at most
const FLYBY_ASIDE = 0.24; // how far beside its way
const FLYBY_UNDER = 0.05; // and below it
const FLYBY_LASTS = 6; // seconds it waits at most, should the bird turn off
const FLYBY_FILLS = 0.3; // world units across the bird that the view zooms to hold
const OUTSIDE_FOV = 48 * DEG;
const CIRCLE_PITCH = 1.35; // how steeply a bird is looked up or down at, at most
const HIDES = 0.06; // a bird of prey this near the eye is not drawn: it is seen through its eyes
// How low a camera outside a bird goes: this far over the sea, or over the
// land's trees, which stand TREES_TALL of the eye's height (as in Falcon 3D).
const CLEAR = OVER_SEA;
const TREES_TALL = 0.21;

export interface Pose {
  eye: Vec3;
  ahead: Vec3;
  up: Vec3;
  fov: number;
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mixV = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
// Up, square to dir and rolled about it (positive drops the left side).
const banked = (dir: Vec3, roll: number): Vec3 => {
  const side = norm([dir[2], 0, -dir[0]]);
  const up = norm(add([0, 1, 0], dir, -dir[1]));
  return norm(add(up.map((v) => v * Math.cos(roll)) as Vec3, side, Math.sin(roll)));
};

// A head turned to look about, behind a bird of prey or through its eyes:
// how far (radians, left and up), eased back once nothing holds it.
export class Head {
  private yaw = 0;
  private pitch = 0;

  // Turned by dx, dy pixels, as the landing page's own camera is: to the
  // right looks left, down looks down (dragSign makes a drag of it).
  // `round`: how far round it may go, either way.
  lookBy(dx: number, dy: number, round = LOOK_YAW): void {
    this.yaw = Math.max(-round, Math.min(round, this.yaw + dx * 0.006));
    this.pitch = Math.max(-LOOK_PITCH, Math.min(LOOK_PITCH, this.pitch - dy * 0.006));
  }

  // Back toward looking ahead.
  ease(dt: number): void {
    const k = Math.exp(-LOOK_BACK * dt);
    this.yaw *= k;
    this.pitch *= k;
  }

  reset(): void {
    this.yaw = this.pitch = 0;
  }

  // Which way it looks, when looking ahead would be `ahead`.
  turned(ahead: Vec3): Vec3 {
    if (!this.yaw && !this.pitch) return ahead;
    const yaw = Math.atan2(ahead[2], ahead[0]) - this.yaw;
    const pitch = Math.max(-1.45, Math.min(1.45, Math.asin(ahead[1]) + this.pitch));
    return [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
  }

  // Circling a bird instead: how far round it and above it the eye has gone
  // (radians), the land following the fingers as the OrbitCamera has it.
  get circled(): [number, number] {
    return [-this.yaw, -this.pitch];
  }

  // How much of the bird's bank the view still leans by: less, the further it looks about.
  get lean(): number {
    return Math.max(0, 1 - Math.hypot(this.yaw, this.pitch));
  }
}

// How low a camera may go at (x, z).
type Floor = (x: number, z: number) => number;

// Looking at a bird at `at`, flying on `course`, from outside it. Where the
// ground is in the way, the camera goes round it higher, as far off as ever.
export function outsideView(at: Vec3, course: number, from: Outside, head: Head, floorAt: Floor): Pose {
  const [round, over] = head.circled;
  const way = course - from.round + round;
  let up = Math.max(-CIRCLE_PITCH, Math.min(CIRCLE_PITCH, from.up + over));
  const eyeAt = (): Vec3 => add(at, [Math.cos(up) * Math.cos(way), Math.sin(up), Math.cos(up) * Math.sin(way)], from.off);
  for (let i = 0; i < 3; i++) {
    const eye = eyeAt();
    const least = floorAt(eye[0], eye[2]);
    if (eye[1] >= least) break;
    up = Math.min(CIRCLE_PITCH, Math.asin(Math.max(-1, Math.min(1, (least - at[1]) / from.off))));
  }
  const eye = eyeAt();
  return { eye, ahead: norm(add(at, eye, -1)), up: [0, 1, 0], fov: OUTSIDE_FOV };
}

// Waiting beside a bird's way, turning to watch it come, sweep past and go;
// then at once ahead of it again, on its other side.
export class Flyby {
  // Where the camera waits, how long it has, and on which side of the bird's way.
  private post: Vec3 | null = null;
  private waited = 0;
  private side = 1;

  reset(): void {
    this.post = null;
  }

  // `fills`: world units across the bird that the view zooms to hold. `scale`:
  // below 1 for a bird drawn small, to wait that much nearer it.
  view(dt: number, at: Vec3, heading: Vec3, speed: number, course: number, head: Head, floorAt: Floor, fills = FLYBY_FILLS, scale = 1): Pose {
    const lead = Math.max(FLYBY_NEAR * scale, Math.min(FLYBY_FAR * scale, speed * FLYBY_LEAD));
    this.waited += dt;
    const gone = (post: Vec3) => {
      const to = add(at, post, -1);
      const leaving = to[0] * heading[0] + to[1] * heading[1] + to[2] * heading[2] > 0;
      return leaving && Math.hypot(...to) > lead;
    };
    if (!this.post || gone(this.post) || this.waited > FLYBY_LASTS) {
      this.side = -this.side;
      this.waited = 0;
      const left: Vec3 = [Math.sin(course), 0, -Math.cos(course)];
      const post = add(add(add(at, heading, lead), left, FLYBY_ASIDE * scale * this.side), [0, 1, 0], -FLYBY_UNDER * scale);
      post[1] = Math.max(post[1], floorAt(post[0], post[2]));
      this.post = post;
    }
    const to = add(at, this.post, -1);
    const fov = 2 * Math.atan(fills / Math.max(Math.hypot(...to), 1e-3 * scale));
    return { eye: this.post, ahead: head.turned(norm(to)), up: [0, 1, 0], fov: Math.max(24 * DEG, Math.min(62 * DEG, fov)) };
  }
}

export class RaptorCameras {
  // 0: the whole flock; k > 0: with bird of prey k - 1.
  index = 0;
  private angle = 0; // of ANGLES
  private readonly rig = new Rig();
  private from: Pose | null = null; // while moving from one camera to the next: where it started
  private fromAt: Vec3 | null = null; // and where the bird was then, if it is the same one: the move goes along with it
  private moved = 1; // and how far along it is, 0 to 1
  private pose: Pose | null = null;
  private dir: Vec3 = [1, 0, 0]; // the way the followed bird flies, lagging a little
  private course = 0; // its heading over the ground, radians, for the angles outside it, lagging too
  private at: Vec3 | null = null; // where it is, smoothed over each new sighting
  private readonly flyby = new Flyby();
  private readonly eyeHeight: number;
  // Looking about, with a bird: the head, whether a drag holds it turned,
  // and the arrows held (-1, 0 or 1).
  private readonly head = new Head();
  looking = false;
  lookUntil = 0; // and until when (performance.now()) a trackpad's swipe does
  hold = { turn: 0, tilt: 0 };

  private rests: Rests | null = null; // where the flock may land

  constructor(private readonly orbit: OrbitCamera) {
    this.eyeHeight = orbit.eye[1] - SEA;
  }

  get following(): boolean {
    return this.index > 0;
  }

  // On to the next camera; returns its name.
  next(flock: Flock): string {
    const count = flock.predatorCount;
    this.index = count > 0 ? (this.index + 1) % (count + 1) : 0;
    this.begin();
    return this.name(flock);
  }

  // The same bird from the next angle; returns its name, or null with no bird followed.
  nextAngle(flock: Flock): string | null {
    if (!this.following) return null;
    this.angle = (this.angle + 1) % ANGLES.length;
    this.begin(true);
    return this.name(flock);
  }

  get angleName(): string {
    return ANGLES[this.angle].short;
  }

  // Back to the whole flock, at once (on leaving 3D).
  reset(): void {
    this.index = 0;
    this.from = null;
    this.pose = null;
  }

  name(flock: Flock): string {
    if (!this.following) return 'The whole flock';
    const count = flock.predatorCount;
    const kind = raptor(flock.predatorAt(this.index - 1)?.kind ?? 'hawk').name;
    const name = ANGLES[this.angle].name(kind);
    return count > 1 ? `${name} (${this.index} of ${count})` : name;
  }

  // A drag of dx, dy pixels, with a bird.
  lookBy(dx: number, dy: number): void {
    this.head.lookBy(dx, dy, ANGLES[this.angle].outside ? Math.PI : undefined);
  }

  private begin(sameBird = false): void {
    this.head.reset();
    this.fromAt = sameBird ? this.at : null;
    if (this.pose) {
      this.from = { ...this.pose };
      this.moved = 0;
    }
    if (!sameBird) this.at = null;
    this.flyby.reset();
  }

  // The view for the frame about to be drawn, `dt` seconds on for the birds
  // and `real` for the camera, which still moves while they are paused.
  // Returns the OrbitCamera itself while it is the one in use and still.
  view(dt: number, real: number, flock: Flock): View {
    flock.watchPredators = true;
    flock.hideRaptor = -1;
    // A bird no longer flying (fewer of them now): back to the whole flock.
    if (this.following && this.index > flock.predatorCount) {
      this.index = 0;
      this.begin();
    }
    const goal = this.goal(dt, real, flock);
    if (this.from && this.moved < 1) {
      this.moved = Math.min(this.moved + real / SWITCH_TIME, 1);
      const t = smooth(this.moved);
      const along = this.fromAt && this.at ? add(this.at, this.fromAt, -1) : ([0, 0, 0] as Vec3);
      this.pose = {
        eye: mixV(add(this.from.eye, along), goal.eye, t),
        ahead: norm(mixV(this.from.ahead, goal.ahead, t)),
        up: norm(mixV(this.from.up, goal.up, t)),
        fov: this.from.fov + (goal.fov - this.from.fov) * t,
      };
    } else {
      this.pose = goal;
      this.from = null;
    }
    const moving = this.from !== null;
    if (!this.following && !moving) {
      flock.sea = [0, 0, 1];
      // (The land is a backdrop here, not under the flock: nowhere to rest.)
      flock.rests = [];
      flock.rocks = false;
      return this.orbit;
    }
    const { rig, pose } = this;
    for (let k = 0; k < flock.predatorCount; k++) {
      const at = this.following && k === this.index - 1 ? this.at : flock.predatorAt(k, dt)?.pos;
      if (at && Math.hypot(...add(at, pose.eye, -1)) < HIDES) flock.hideRaptor = k;
    }
    rig.eye = pose.eye;
    rig.ahead = pose.ahead;
    rig.up = pose.up;
    rig.fov = pose.fov;
    rig.near = 0.01;
    rig.far = Math.max(14, this.orbit.distance + 6);
    rig.distance = this.following ? 3.4 : this.orbit.distance;
    rig.boxAlpha = 0;
    // (Behind a bird that climbs, or on the way from the whole flock, the eye may be lower than that.)
    flock.sea = [pose.eye[0] / this.eyeHeight, pose.eye[2] / this.eyeHeight, Math.max(pose.eye[1] - SEA, OVER_SEA) / this.eyeHeight];
    flock.rests = (this.rests ??= new Rests(this.eyeHeight)).of(flock);
    flock.rocks = true;
    return rig;
  }

  private goal(dt: number, real: number, flock: Flock): Pose {
    const orbitPose = (): Pose => {
      const eye = this.orbit.eye;
      return { eye, ahead: norm(eye.map((v) => -v) as Vec3), up: [0, 1, 0], fov: 50 * DEG };
    };
    const seen = this.following ? flock.predatorAt(this.index - 1, dt) : null;
    if (!seen) return this.pose && this.following ? this.pose : orbitPose();
    const speed = Math.hypot(...seen.vel);
    const heading = speed > 1e-4 ? norm(seen.vel) : this.dir;
    // Each new sighting nudges where it is shown, rather than jumping there.
    if (!this.at) {
      this.at = seen.pos;
      this.dir = heading;
      this.course = Math.atan2(heading[2], heading[0]);
    } else {
      this.at = mixV(add(this.at, seen.vel, dt), seen.pos, 1 - Math.exp(-20 * real));
    }
    const angle = ANGLES[this.angle];
    this.dir = norm(mixV(this.dir, heading, 1 - Math.exp((this.angle === EYES ? -10 : -3.5) * dt)));
    // Flying steeply up or down it has little heading, and turns this little.
    const off = Math.atan2(heading[2], heading[0]) - this.course;
    this.course += Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-3.5 * Math.hypot(heading[0], heading[2]) * dt));
    // The head turned, or the bird circled, eased back once nothing holds it.
    const { turn, tilt } = this.hold;
    if (turn || tilt) this.lookBy(turn * LOOK_RATE * real / 0.006, tilt * LOOK_RATE * real / 0.006);
    else if (!this.looking && performance.now() > this.lookUntil) this.head.ease(real);
    const floorAt = (x: number, z: number) => this.floorAt(x, z, flock);
    if (this.angle === FLYBY) return this.flyby.view(dt, this.at, heading, speed, this.course, this.head, floorAt);
    if (angle.outside) return outsideView(this.at, this.course, angle.outside, this.head, floorAt);
    const fold = seen.fold;
    if (this.angle === EYES) {
      const ahead = this.head.turned(this.dir);
      return { eye: add(this.at, heading, 0.03), ahead, up: banked(ahead, seen.bank * 0.8 * this.head.lean), fov: (68 + 22 * fold) * DEG };
    }
    const back = 0.55 - 0.15 * fold;
    const eye = add(add(this.at, this.dir, -back), [0, 1, 0], 0.13 - 0.04 * fold);
    const forward = norm(add(add(this.at, this.dir, 0.6), eye, -1));
    const ahead = this.head.turned(forward);
    const roll = seen.bank * 0.5 * this.head.lean;
    return { eye, ahead, up: banked(ahead, roll), fov: (56 + 24 * fold) * DEG };
  }

  // How low a camera may go at (x, z).
  private floorAt(x: number, z: number, flock: Flock): number {
    const land = LANDSCAPES[flock.settings.landscape];
    if (land === 'None') return -Infinity;
    if (land === 'Sea') return SEA + CLEAR + Math.max(skerryHeight(x, z), 0);
    if (land === 'Coast') return SEA + CLEAR + Math.max(coastHeight(x / this.eyeHeight, z / this.eyeHeight), 0) * this.eyeHeight;
    if (land === 'Canyon') return SEA + CLEAR + Math.max(canyonHeight(x / this.eyeHeight, z / this.eyeHeight, 0.05), 0) * this.eyeHeight;
    if (land === 'Marsh') return SEA + CLEAR + marshHeight(x / this.eyeHeight, z / this.eyeHeight) * this.eyeHeight;
    return SEA + CLEAR + TREES_TALL * this.eyeHeight + (flock.updraught?.groundAt(x, z, land === 'Hills', this.eyeHeight) ?? 0);
  }
}
