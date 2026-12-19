// The 3D camera: it circles the middle of the flock's box at the spin speed
// it is given, and follows a drag (turn) or the scroll wheel and pinch (zoom).
// Moving it calls onMove, which in the app stops the spin.

export type Vec3 = [number, number, number];
export type Mat4 = Float32Array; // column-major, as WGSL's mat4x4f

const FOV = (50 * Math.PI) / 180;
const PITCH_LIMIT = 1.3;
const BOX_HOLD = 1; // seconds the box outline stays after the camera stops
const BOX_FADE = 0.8; // seconds it then takes to fade out

export class OrbitCamera {
  yaw = 0.6;
  pitch = -0.22; // a little below the flock, looking up at it
  distance = 3.4; // close enough that the flock fills most of the screen
  private idle = Infinity; // seconds since the camera was last moved
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly active: () => boolean,
    private readonly onMove: () => void,
  ) {
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active()) return;
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.pinch = this.pinchSpan();
    });
    canvas.addEventListener('pointermove', (e) => {
      const last = this.pointers.get(e.pointerId);
      if (!last) return;
      if (this.pointers.size === 1) {
        this.turn(e.clientX - last.x, e.clientY - last.y);
      }
      last.x = e.clientX;
      last.y = e.clientY;
      if (this.pointers.size === 2) {
        const span = this.pinchSpan();
        if (this.pinch > 0 && span > 0) this.zoom(this.pinch / span);
        this.pinch = span;
      }
    });
    const release = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinch = this.pinchSpan();
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active()) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.001));
      },
      { passive: false },
    );
  }

  // `spin` is in degrees per second.
  update(dt: number, spin: number): void {
    this.idle += dt;
    if (this.pointers.size === 0) this.yaw += ((spin * Math.PI) / 180) * dt;
  }

  // How strongly to outline the box: fully while the camera is being moved,
  // then fading out.
  get boxAlpha(): number {
    if (this.pointers.size > 0) return 1;
    return Math.min(1, Math.max(0, 1 - (this.idle - BOX_HOLD) / BOX_FADE));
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
    const far = this.distance + 6;
    const near = Math.max(0.05, this.distance - 4);
    return multiply(perspective(FOV, aspect, near, far), lookAt(this.eye, [0, 0, 0], [0, 1, 0]));
  }

  private turn(dx: number, dy: number): void {
    this.idle = 0;
    this.onMove();
    this.yaw -= dx * 0.006;
    this.pitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, this.pitch + dy * 0.006));
  }

  private zoom(factor: number): void {
    this.idle = 0;
    this.onMove();
    this.distance = Math.min(12, Math.max(1.5, this.distance * factor));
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
