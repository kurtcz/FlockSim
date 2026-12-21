// The landing page's cameras, which Tab goes through in turn (3D only): its
// own view of the whole flock (the OrbitCamera), then one behind each bird
// of prey, if there are any, following it as it cruises and hunts.

import { Rig, type OrbitCamera, type Vec3, type View } from './camera';
import type { Flock } from './flock';

const SWITCH_TIME = 0.7; // seconds to move from one camera to the next
const DEG = Math.PI / 180;
// The sea lies this far below the middle of the box, as in Falcon 3D: the
// landing page's own camera keeps it still, a following one flies over it.
const SEA = -1.5;

interface Pose {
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

export class RaptorCameras {
  // 0: the whole flock; k > 0: behind bird of prey k - 1.
  index = 0;
  private readonly rig = new Rig();
  private from: Pose | null = null; // while moving from one camera to the next: where it started
  private moved = 1; // and how far along it is, 0 to 1
  private pose: Pose | null = null;
  private dir: Vec3 = [1, 0, 0]; // the way the followed bird flies, lagging a little
  private at: Vec3 | null = null; // where it is, smoothed over each new sighting
  private readonly eyeHeight: number;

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

  // Back to the whole flock, at once (on leaving 3D).
  reset(): void {
    this.index = 0;
    this.from = null;
    this.pose = null;
  }

  name(flock: Flock): string {
    if (!this.following) return 'The whole flock';
    const count = flock.predatorCount;
    const kind = flock.predatorAt(this.index - 1)?.falcon ? 'falcon' : 'hawk';
    return count > 1 ? `Behind the ${kind} (${this.index} of ${count})` : `Behind the ${kind}`;
  }

  private begin(): void {
    if (this.pose) {
      this.from = { ...this.pose };
      this.moved = 0;
    }
    this.at = null;
  }

  // The view for the frame about to be drawn, `dt` seconds on. Returns the
  // OrbitCamera itself while it is the one in use and still.
  view(dt: number, flock: Flock): View {
    flock.watchPredators = true;
    // A bird no longer flying (fewer of them now): back to the whole flock.
    if (this.following && this.index > flock.predatorCount) {
      this.index = 0;
      this.begin();
    }
    const goal = this.goal(dt, flock);
    if (this.from && this.moved < 1) {
      this.moved = Math.min(this.moved + dt / SWITCH_TIME, 1);
      const t = smooth(this.moved);
      this.pose = {
        eye: mixV(this.from.eye, goal.eye, t),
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
      return this.orbit;
    }
    const { rig, pose } = this;
    rig.eye = pose.eye;
    rig.ahead = pose.ahead;
    rig.up = pose.up;
    rig.fov = pose.fov;
    rig.near = 0.01;
    rig.far = Math.max(14, this.orbit.distance + 6);
    rig.distance = this.following ? 3.4 : this.orbit.distance;
    rig.boxAlpha = 0;
    flock.sea = [pose.eye[0] / this.eyeHeight, pose.eye[2] / this.eyeHeight, Math.max(pose.eye[1] - SEA, 0.003) / this.eyeHeight];
    return rig;
  }

  private goal(dt: number, flock: Flock): Pose {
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
    } else {
      this.at = mixV(add(this.at, seen.vel, dt), seen.pos, 1 - Math.exp(-20 * dt));
    }
    this.dir = norm(mixV(this.dir, heading, 1 - Math.exp(-3.5 * dt)));
    const fold = seen.fold;
    const back = 0.55 - 0.15 * fold;
    const eye = add(add(this.at, this.dir, -back), [0, 1, 0], 0.13 - 0.04 * fold);
    const ahead = norm(add(add(this.at, this.dir, 0.6), eye, -1));
    return { eye, ahead, up: banked(ahead, seen.bank * 0.5), fov: (56 + 24 * fold) * DEG };
  }
}
