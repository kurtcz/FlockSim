// The 3D camera: it circles the middle of the flock's box at the spin speed
// it is given, and follows a drag or a trackpad's two-finger swipe (turn),
// the scroll wheel or a pinch (zoom), and keys held (see hold). Scrolling is
// taken as the Controls tab's Scrolling option says (see controls.ts).
// Moving it calls onMove, which in the app stops the spin; a double-click or
// double-tap calls onHome, which in the app takes it back to where it started.
//
// Pressing and holding still for a moment instead makes the pointer a bird of
// prey, until it is let go: the flock flees the line from the eye through the
// pointer (see huntRay). onHunt tells the app when that starts and stops.

import { WheelKind, controlOptions, dragSign, type ViewAction } from './controls';

export type Vec3 = [number, number, number];
export type Mat4 = Float32Array; // column-major, as WGSL's mat4x4f

// How far over the sea's level a camera and the falcon keep, in 3D: 14 metres, where the
// highest crest of a gale reaches 7 or so (see sea.ts), so that no wave drowns them.
export const OVER_SEA = 0.05;

const FOV = (50 * Math.PI) / 180;
const PITCH_UP = -1.3; // looking up at the flock from below, as far as it goes
// Always looking up a little: the land is a painted backdrop round the
// horizon, not ground to look down on, and the flock reads best against the
// sky; so the camera tilts no lower than it starts, with the horizon about
// 11% up a wide screen (a little more on a phone held upright).
const PITCH_DOWN = -0.35;
const BOX_HOLD = 1; // seconds the box outline stays after the camera stops
const BOX_FADE = 0.8; // seconds it then takes to fade out
const HOLD_TIME = 250; // ms a press must stay still to hunt rather than turn
const HOLD_SLACK = 6; // px a press may wander and still count as still
const DOUBLE_TAP = 350; // ms within which a second tap is a double tap
const TAP_SLACK = 24; // px apart the two taps may be
const KEY_TURN = 1.4; // radians a second, turning with the arrows
const KEY_ZOOM = 0.8; // e-folds a second, coming closer or standing back with + and −
const EDGE = 0.35; // of the way from the middle to the edge, where the hovering pointer starts to turn the view
const START = { yaw: 0.6, pitch: PITCH_DOWN, zoomed: 3.4 };

// What the flock is drawn through, in 3D: the landing page's OrbitCamera, or
// one of Falcon 3D's (see Rig).
export interface View {
  readonly eye: Vec3;
  readonly distance: number; // about how far off the flock is: birds past it fade into the sky
  readonly boxAlpha: number; // how strongly to outline the box
  viewProj(aspect: number): Mat4;
  // The way through a point on the screen is x * ndcX + y * ndcY + ahead.
  viewRays(aspect: number): [Vec3, Vec3, Vec3];
  // While the pointer hunts, the line from the eye through it; null otherwise.
  huntRay(aspect: number): Vec3 | null;
}

// A camera anywhere, looking any way, rolled about it: set eye, ahead (a
// unit vector), up and fov each frame. It never hunts with the pointer.
export class Rig implements View {
  eye: Vec3 = [0, 0, 3];
  ahead: Vec3 = [0, 0, -1];
  up: Vec3 = [0, 1, 0];
  fov = FOV;
  near = 0.02;
  far = 14;
  distance = 3.4;
  boxAlpha = 0;

  viewProj(aspect: number): Mat4 {
    const target: Vec3 = [this.eye[0] + this.ahead[0], this.eye[1] + this.ahead[1], this.eye[2] + this.ahead[2]];
    return multiply(perspective(this.fov, aspect, this.near, this.far), lookAt(this.eye, target, this.up));
  }

  viewRays(aspect: number): [Vec3, Vec3, Vec3] {
    const f = Math.min(1, aspect) / Math.tan(this.fov / 2);
    const z = normalize([-this.ahead[0], -this.ahead[1], -this.ahead[2]]);
    const x = normalize(cross(this.up, z));
    const y = cross(z, x);
    const scale = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];
    return [scale(x, aspect / f), scale(y, 1 / f), scale(z, -1)];
  }

  huntRay(): Vec3 | null {
    return null;
  }
}

export class OrbitCamera implements View {
  yaw = START.yaw;
  pitch = START.pitch; // below the flock, looking up at it: land fills only the bottom of the view
  zoomed = START.zoomed; // close enough that the flock fills most of the screen
  // Keys held: -1, 0 or 1 for turning left/right, tilting down/up, and
  // coming closer/standing back. The app sets it from the arrows and + −.
  hold = { turn: 0, tilt: 0, zoom: 0 };
  onHome: () => void = () => {};
  private readonly wheel = new WheelKind();
  private lastTap: { x: number; y: number; t: number } | null = null;
  private gestureScale = 1; // Safari's pinch, as it goes
  // The mouse over the view with no button held, -1 to 1 from the middle
  // each way, for the Controls tab's Pointer: it turns the view near the edges.
  private hover: { x: number; y: number } | null = null;
  world = 1; // how much bigger the flock's world is (Flock.worldScale)
  private idle = Infinity; // seconds since the camera was last moved
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  // A single press: where it started, and whether it has turned into a
  // turn of the camera or a hunt. Until then it is held, waiting to see.
  // A single press: where it started, and what it does once it is known
  // whether it is a drag or a hold (the Controls tab's Drag and Hold, drag).
  private press: { x: number; y: number; timer: number; act: ViewAction | null } | null = null;
  private hunt: { x: number; y: number } | null = null; // the pointer, while hunting

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly active: () => boolean,
    private readonly onMove: () => void,
    private readonly onHunt: (hunting: boolean) => void = () => {},
  ) {
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active()) return;
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.pinch = this.pinchSpan();
      this.endPress();
      if (this.pointers.size === 1 && controlOptions.gestures.move === 'turn' && e.pointerType !== 'touch') {
        // The pointer turns the view, so a press needs no wait: it hunts.
        this.press = { x: e.clientX, y: e.clientY, timer: 0, act: null };
        this.begin('hunt', e.clientX, e.clientY);
      } else if (this.pointers.size === 1) {
        const timer = window.setTimeout(() => {
          const at = this.pointers.get(e.pointerId);
          if (!this.press || this.press.act || !at) return;
          this.begin(controlOptions.gestures.hold, at.x, at.y);
        }, HOLD_TIME);
        this.press = { x: e.clientX, y: e.clientY, timer, act: null };
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch' && e.buttons === 0) {
        const r = canvas.getBoundingClientRect();
        this.hover = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: ((e.clientY - r.top) / r.height) * 2 - 1 };
      } else {
        this.hover = null;
      }
      const last = this.pointers.get(e.pointerId);
      if (!last) return;
      if (this.hunt) {
        this.hunt = { x: e.clientX, y: e.clientY };
      } else if (this.press && !this.press.act) {
        // A press that wanders off before it is held long enough is a drag.
        if (Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > HOLD_SLACK) {
          this.begin(controlOptions.gestures.drag, e.clientX, e.clientY);
          this.drag(this.press?.act ?? 'none', e.clientX - this.press!.x, e.clientY - this.press!.y);
        }
      } else if (this.pointers.size === 1 && this.press?.act) {
        this.drag(this.press.act, e.clientX - last.x, e.clientY - last.y);
      }
      last.x = e.clientX;
      last.y = e.clientY;
      if (this.pointers.size === 2) {
        const span = this.pinchSpan();
        if (this.pinch > 0 && span > 0 && controlOptions.gestures.pinch === 'zoom') this.zoom(this.pinch / span);
        this.pinch = span;
      }
    });
    const release = (e: PointerEvent) => {
      // A short press that neither turned nor hunted is a tap; two close
      // together are a double tap (or a double-click).
      const tap = e.type === 'pointerup' && this.pointers.size === 1 && this.press && !this.press.act && !this.hunt;
      if (tap && this.active()) {
        const near = this.lastTap && e.timeStamp - this.lastTap.t < DOUBLE_TAP && Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < TAP_SLACK;
        this.lastTap = near ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp };
        if (near) this.onHome();
      }
      this.pointers.delete(e.pointerId);
      this.pinch = this.pinchSpan();
      this.endPress();
    };
    canvas.addEventListener('pointerleave', () => (this.hover = null));
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active()) return;
        e.preventDefault();
        // Lines or pages, from some mice: as pixels.
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        const dx = e.deltaX * unit;
        const dy = e.deltaY * unit;
        const g = controlOptions.gestures;
        if (e.ctrlKey) {
          // A pinch on a trackpad (or Ctrl and the wheel).
          if (g.pinch === 'zoom') this.zoom(Math.exp(dy * 0.01));
          return;
        }
        // Only when a wheel and a swipe do different things does it matter which this is.
        const use = g.wheel === g.swipe ? g.wheel : this.wheel.isTrackpad(e) ? g.swipe : g.wheel;
        if (use === 'turn') {
          // As a drag: the view follows the fingers (unless inverted).
          const k = dragSign();
          this.turn(-dx * k.x, -dy * k.y);
        } else if (use === 'zoom') {
          this.zoom(Math.exp((Math.abs(dy) >= Math.abs(dx) ? dy : dx) * 0.001 * (this.wheel.isTrackpad(e) ? 3 : 1)));
        }
      },
      { passive: false },
    );
    // Safari's own pinch, on a trackpad.
    type Gesture = Event & { scale: number };
    canvas.addEventListener('gesturestart', (e) => {
      if (!this.active()) return;
      e.preventDefault();
      this.gestureScale = (e as Gesture).scale;
    });
    canvas.addEventListener('gesturechange', (e) => {
      if (!this.active()) return;
      e.preventDefault();
      const scale = (e as Gesture).scale;
      if (scale > 0 && this.gestureScale > 0 && controlOptions.gestures.pinch === 'zoom') this.zoom(this.gestureScale / scale);
      this.gestureScale = scale;
    });
  }

  // A press has turned out a drag or a hold: it now does what that is set to do.
  private begin(act: ViewAction, x: number, y: number): void {
    if (!this.press) return;
    this.press.act = act;
    if (act === 'hunt') {
      this.hunt = { x, y };
      this.onHunt(true);
    }
  }

  private drag(act: ViewAction, dx: number, dy: number): void {
    if (act === 'turn') {
      const k = dragSign();
      this.turn(dx * k.x, dy * k.y);
    } else if (act === 'zoom') this.zoom(Math.exp(dy * 0.005));
  }

  // Back where it first looks from.
  home(): void {
    this.yaw = START.yaw;
    this.pitch = START.pitch;
    this.zoomed = START.zoomed;
    this.idle = 0;
  }

  // `spin` is in degrees per second.
  // It keeps spinning while the pointer hunts, but not while it is held to turn.
  update(dt: number, spin: number): void {
    this.idle += dt;
    const { turn, tilt, zoom } = this.hold;
    if (turn || tilt) this.turn(turn * KEY_TURN * dt / 0.006, tilt * KEY_TURN * dt / 0.006);
    if (zoom) this.zoom(Math.exp(zoom * KEY_ZOOM * dt));
    if (this.hover && this.pointers.size === 0 && controlOptions.gestures.move === 'turn' && this.active()) {
      const edge = (v: number) => Math.sign(v) * Math.min(1, Math.max(0, Math.abs(v) - EDGE) / (1 - EDGE)) ** 2;
      const x = edge(this.hover.x);
      const y = edge(this.hover.y);
      // Toward the right, the view turns right: the other way from a drag.
      if (x || y) this.turn(-x * KEY_TURN * dt / 0.006, -y * KEY_TURN * 0.6 * dt / 0.006);
    }
    if (this.pointers.size === 0 || this.hunt) this.yaw += ((spin * Math.PI) / 180) * dt;
  }

  // How strongly to outline the box: fully while the camera is being moved,
  // then fading out.
  get boxAlpha(): number {
    if (this.pointers.size > 0 && (!this.press || this.press.act === 'turn' || this.press.act === 'zoom')) return 1;
    return Math.min(1, Math.max(0, 1 - (this.idle - BOX_HOLD) / BOX_FADE));
  }

  // A bigger world is seen from further off, but not as much further, so
  // that a flock of bigger birds fills more of the view.
  get distance(): number {
    return this.zoomed * Math.sqrt(this.world);
  }

  get eye(): Vec3 {
    const c = Math.cos(this.pitch);
    return [
      this.distance * c * Math.sin(this.yaw),
      this.distance * Math.sin(this.pitch),
      this.distance * c * Math.cos(this.yaw),
    ];
  }

  viewProj(aspect: number): Mat4 {
    const far = this.distance + 6 * this.world;
    const near = Math.max(0.05, this.distance - 4 * this.world);
    return multiply(perspective(FOV, aspect, near, far), lookAt(this.eye, [0, 0, 0], [0, 1, 0]));
  }

  // While the pointer hunts, the line from the eye through it, as a unit
  // direction (the eye is where it starts); null otherwise.
  huntRay(aspect: number): Vec3 | null {
    if (!this.hunt) return null;
    const r = this.canvas.getBoundingClientRect();
    const ndcX = ((this.hunt.x - r.left) / r.width) * 2 - 1;
    const ndcY = 1 - ((this.hunt.y - r.top) / r.height) * 2;
    const [x, y, ahead] = this.viewRays(aspect);
    return normalize([0, 1, 2].map((k) => x[k] * ndcX + y[k] * ndcY + ahead[k]) as Vec3);
  }

  // Undo perspective() and lookAt(): the way through a point on the screen
  // is x * ndcX + y * ndcY + ahead (in the world, not of unit length).
  viewRays(aspect: number): [Vec3, Vec3, Vec3] {
    const f = Math.min(1, aspect) / Math.tan(FOV / 2);
    const z = normalize(this.eye);
    const x = normalize(cross([0, 1, 0], z));
    const y = cross(z, x);
    const scale = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];
    return [scale(x, aspect / f), scale(y, 1 / f), scale(z, -1)];
  }

  // A press is over, or has become a pinch: it neither turns nor hunts now.
  private endPress(): void {
    if (this.press) window.clearTimeout(this.press.timer);
    this.press = null;
    if (this.hunt) {
      this.hunt = null;
      this.onHunt(false);
    }
  }

  private turn(dx: number, dy: number): void {
    this.idle = 0;
    this.onMove();
    // To the right, the view turns left, so the land follows the fingers, as
    // it does behind a bird of prey (Head.lookBy).
    this.yaw += dx * 0.006;
    this.pitch = Math.min(PITCH_DOWN, Math.max(PITCH_UP, this.pitch + dy * 0.006));
  }

  private zoom(factor: number): void {
    this.idle = 0;
    this.onMove();
    this.zoomed = Math.min(12, Math.max(1.5, this.zoomed * factor));
  }

  private pinchSpan(): number {
    if (this.pointers.size !== 2) return 0;
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
}

// A flat view of the 2D world, which spans [-aspect, aspect] x [-1, 1].
export function flatView(aspect: number): Mat4 {
  const m = new Float32Array(16);
  m[0] = 1 / aspect;
  m[5] = 1;
  m[14] = 0.5; // every bird at the same depth
  m[15] = 1;
  return m;
}

// Right-handed, looking down -z, with WebGPU's depth range of 0 to 1.
// On a tall screen the field of view widens upward, so the box still fits across.
function perspective(fov: number, aspect: number, near: number, far: number): Mat4 {
  const f = Math.min(1, aspect) / Math.tan(fov / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (near * far) / (near - far);
  return m;
}

function lookAt(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  const z = normalize(sub(eye, target));
  const x = normalize(cross(up, z));
  const y = cross(z, x);
  // prettier-ignore
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
}

function multiply(a: Mat4, b: Mat4): Mat4 {
  const m = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      m[col * 4 + row] = sum;
    }
  }
  return m;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
