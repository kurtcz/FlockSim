// The water of the plunge, drawn over the view: the spray thrown up as the
// hunter goes in and comes out, and what is seen for the moment it is under.
// The water left on the camera's glass after is drawn by film.ts.

import type { Wetness } from './film';
import { noise } from './coast-map';

type Vec3 = [number, number, number];
type Project = (at: Vec3) => [number, number] | null;

// A drop, `size` metres across; or where `puff` is 0 or more, a tuft of finer spray (which sprite it wears).
interface Spray { at: Vec3; vel: Vec3; age: number; lasts: number; size: number; water: number; puff: number; turned: number }
interface Bubble { x: number; y: number; r: number; rises: number; sway: number }

const FALL = 9.8; // metres a second, a second
const DRAG = 2.2; // how fast the air stops the finest of it, a second
const SHUTTER = 1 / 70; // seconds a drop is drawn out over, as on film
const PUFFS = 6; // different tufts
const PUFF_SIDE = 96;
const UNDER = 0.8; // seconds it is under, as the 'water' phase of Plunge
const DRAINS = 0.2; // seconds the water takes to run off the bottom of the glass
const DRIES = 5; // the film left on it, to be gone, in film.wgsl's own seconds
const DRYING = 2; // how many of those pass in a second

export class Wet {
  private spray: Spray[] = [];
  private tufts: HTMLCanvasElement[] = [];
  private tuftsLit = '';
  /** The light on it: the sky's and the sun's together, each 0 to 255. */
  lit: Vec3 = [235, 246, 252];
  private bubbles: Bubble[] = [];
  private seed = 0;
  private under = Infinity; // seconds since it went under
  private out = Infinity; // and since it came out
  private blank = true;
  private readonly pen: CanvasRenderingContext2D | null;

  constructor(readonly canvas: HTMLCanvasElement, private readonly metre: number) {
    this.pen = canvas.getContext('2d');
  }

  // Spray from the water at `at`: a crown of it outward and a column up, drops large and small
  // among torn tufts too fine to see as drops.
  throwUp(at: Vec3, many: number, hard: number): void {
    const m = this.metre;
    const tufts = Math.round(many / 7);
    for (let i = 0; i < many + tufts; i++) {
      const way = Math.random() * Math.PI * 2;
      const column = i % 4 === 0;
      const puff = i < many ? -1 : Math.floor(Math.random() * PUFFS);
      const slow = puff < 0 ? 1 : 0.75;
      const out = (column ? 0.3 : 1.2 + 2.2 * Math.random()) * hard * m * slow;
      const up = (column ? 4 + 3 * Math.random() : 1.5 + 3 * Math.random()) * hard * m * slow;
      const from = 0.4 * Math.sqrt(hard) * m * (puff < 0 ? 1 : 0.6);
      this.spray.push({
        at: [at[0] + Math.cos(way) * from, at[1], at[2] + Math.sin(way) * from],
        vel: [Math.cos(way) * out, up, Math.sin(way) * out],
        age: 0,
        lasts: puff < 0 ? 2 : (0.45 + 0.5 * Math.random()) * Math.sqrt(hard) + 0.15,
        // (Most drops are small, a few large.)
        size: puff < 0 ? 0.006 + 0.03 * Math.random() ** 4 * (0.5 + hard) : (0.35 + 0.4 * Math.random()) * (0.35 + 0.65 * hard),
        water: at[1],
        puff,
        turned: Math.random() * Math.PI * 2,
      });
    }
  }

  plunged(): void {
    this.under = 0;
    this.bubbles = Array.from({ length: 70 }, () => ({ x: Math.random(), y: 0.2 + Math.random(), r: 1.5 + 9 * Math.random() ** 3, rises: 0.25 + 0.7 * Math.random(), sway: Math.random() * 6 }));
  }

  surfaced(): void {
    this.under = Infinity;
    this.out = 0;
    this.seed = Math.random() * 100;
  }

  // The water on the glass now, if there is any.
  get film(): Wetness | null {
    const time = this.out * DRYING;
    return time < DRIES ? { time, seed: this.seed } : null;
  }

  clear(): void {
    this.spray = [];
    this.under = this.out = Infinity;
    this.wipe();
  }

  private wipe(): void {
    if (this.blank) return;
    this.pen?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.blank = true;
  }

  step(dt: number): void {
    const m = this.metre;
    this.under += dt;
    this.out += dt;
    for (const s of this.spray) {
      s.age += dt;
      s.vel[1] -= FALL * m * dt * (s.puff < 0 ? 1 : 0.6);
      if (s.puff >= 0) for (let i = 0; i < 3; i++) s.vel[i] *= Math.exp(-DRAG * dt);
      for (let i = 0; i < 3; i++) s.at[i] += s.vel[i] * dt;
    }
    this.spray = this.spray.filter((s) => s.age < s.lasts && s.at[1] >= s.water); // (what falls back is water again)
    for (const b of this.bubbles) b.y -= b.rises * dt;
  }

  // `hidden` says what of the spray something stands before, if anything may.
  draw(project: Project, hidden?: (at: Vec3) => boolean): void {
    const pen = this.pen;
    const submerged = this.under < UNDER || this.out < DRAINS;
    if (!pen || (!this.spray.length && !submerged)) {
      this.wipe();
      return;
    }
    const w = innerWidth;
    const h = innerHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    if (this.canvas.width !== Math.round(w * ratio) || this.canvas.height !== Math.round(h * ratio)) {
      this.canvas.width = Math.round(w * ratio);
      this.canvas.height = Math.round(h * ratio);
    }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, w, h);
    this.blank = false;
    this.drawSpray(pen, project, hidden);
    if (submerged) this.drawUnder(pen, w, h);
  }

  // The tufts as the light is now, torn as the coast's spray is (fs_spray in sea.wgsl).
  private tuftsNow(): HTMLCanvasElement[] {
    const lit = this.lit.map(Math.round).join();
    if (lit === this.tuftsLit) return this.tufts;
    this.tuftsLit = lit;
    const smooth = (a: number, b: number, x: number) => {
      const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
      return t * t * (3 - 2 * t);
    };
    this.tufts = Array.from({ length: PUFFS }, (_, k) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PUFF_SIDE;
      const pen = canvas.getContext('2d');
      if (!pen) return canvas;
      const image = pen.createImageData(PUFF_SIDE, PUFF_SIDE);
      for (let i = 0; i < PUFF_SIDE * PUFF_SIDE; i++) {
        const [qx, qy] = [((i % PUFF_SIDE) + 0.5) / PUFF_SIDE * 2 - 1, (Math.floor(i / PUFF_SIDE) + 0.5) / PUFF_SIDE * 2 - 1];
        const [x, y] = [qx * 1.8 + 11.3 * k + 3, qy * 1.8 + 7.7 * k + 5];
        const round = 1 - (qx * qx + qy * qy) * 0.5;
        const bent = Math.hypot(qx + 0.9 * (noise(x * 1.3, y * 1.3) - 0.5) * round, qy + 0.9 * (noise(x * 1.3 + 17, y * 1.3 + 17) - 0.5) * round);
        const soft = (1 - smooth(0.1, 0.95, bent)) * smooth(1, 0.8, Math.max(Math.abs(qx), Math.abs(qy)));
        const torn = 0.4 * noise(x, y + 1.3 * noise(x * 0.7 + 9, y * 0.7 + 9)) + 0.3 * noise(x * 2.7 + 5, y * 2.7 + 5) + 0.18 * noise(x * 6.5, y * 6.5) + 0.12 * noise(x * 15, y * 15);
        const mist = smooth(0.45, 0.9, torn + 0.4 * soft - 0.1) * soft;
        const beads = smooth(0.62, 0.76, 0.55 * noise(x * 9 + 31, y * 9) + 0.45 * noise((0.6 * x + 0.8 * y) * 15, (0.8 * x - 0.6 * y) * 15)) * smooth(0.1, 0.5, soft);
        for (let c = 0; c < 3; c++) image.data[i * 4 + c] = this.lit[c];
        image.data[i * 4 + 3] = 255 * Math.min(0.6 * mist + 0.6 * beads, 1);
      }
      pen.putImageData(image, 0, 0);
      return canvas;
    });
    return this.tufts;
  }

  private drawSpray(pen: CanvasRenderingContext2D, project: Project, hidden?: (at: Vec3) => boolean): void {
    const m = this.metre;
    const tufts = this.tuftsNow();
    const light = this.lit.map(Math.round).join();
    pen.lineCap = 'round';
    for (const s of this.spray) {
      const at = project(s.at);
      // How many pixels a metre is there.
      const by = project([s.at[0], s.at[1] + 0.1 * m, s.at[2]]);
      if (!at || !by || hidden?.(s.at)) continue;
      const metre = Math.hypot(by[0] - at[0], by[1] - at[1]) * 10;
      const gone = s.age / s.lasts;
      if (s.puff >= 0) {
        const wide = metre * s.size * (0.6 + 1.1 * gone);
        if (wide < 1.5) continue;
        pen.save();
        pen.globalAlpha = 0.6 * Math.min(s.age / 0.05, 1) * (1 - gone) ** 1.3;
        pen.translate(at[0], at[1]);
        pen.rotate(s.turned);
        pen.drawImage(tufts[s.puff], -wide / 2, -wide / 2, wide, wide);
        pen.restore();
        continue;
      }
      // One finer than a pixel is as much fainter.
      const wide = Math.min(metre * s.size, 14);
      const was = project([s.at[0] - s.vel[0] * SHUTTER, s.at[1] - s.vel[1] * SHUTTER, s.at[2] - s.vel[2] * SHUTTER]) ?? at;
      if (wide < 3) {
        pen.strokeStyle = `rgba(${light}, ${(0.6 * Math.min(wide / 0.9, 1)).toFixed(3)})`;
        pen.lineWidth = Math.max(wide * 0.8, 0.7);
        pen.beginPath();
        pen.moveTo(was[0], was[1]);
        pen.lineTo(at[0], at[1] + 0.01);
        pen.stroke();
      } else this.drawDrop(pen, at, was, wide, light);
    }
  }

  // A drop near enough to see into: clear, with what is behind it upside down in it, so dark
  // above and light below, and the sun a point on it.
  private drawDrop(pen: CanvasRenderingContext2D, at: [number, number], was: [number, number], wide: number, light: string): void {
    const run = Math.hypot(at[0] - was[0], at[1] - was[1]);
    const r = wide / 2;
    pen.save();
    pen.translate((at[0] + was[0]) / 2, (at[1] + was[1]) / 2);
    const way = Math.atan2(at[1] - was[1], at[0] - was[0]);
    pen.beginPath();
    pen.ellipse(0, 0, r + Math.min(run / 2, r * 1.5), r, way, 0, Math.PI * 2);
    const body = pen.createLinearGradient(0, -r, 0, r);
    body.addColorStop(0, 'rgba(30, 48, 50, 0.42)');
    body.addColorStop(0.45, `rgba(${light}, 0.12)`);
    body.addColorStop(1, `rgba(${light}, 0.72)`);
    pen.fillStyle = body;
    pen.fill();
    pen.beginPath();
    pen.arc(-r * 0.3, -r * 0.35, Math.max(r * 0.2, 0.5), 0, Math.PI * 2);
    pen.fillStyle = `rgba(${light}, 0.95)`;
    pen.fill();
    pen.restore();
  }

  // The waterline climbs the glass as the hunter goes under, and runs off it
  // as it comes out; below it, green murk, lighter toward the top, and bubbles.
  private drawUnder(pen: CanvasRenderingContext2D, w: number, h: number): void {
    const out = this.out < DRAINS;
    const t = out ? UNDER + this.out : this.under;
    // How far up the screen the water is, 0 to 1. (The spray going up is seen first.)
    const up = out ? (1 - this.out / DRAINS) ** 1.5 : Math.min(Math.max((this.under - 0.18) / 0.22, 0), 1);
    if (up <= 0) return;
    const top = h * (1.12 - 1.24 * up);
    const line = (x: number) => top + h * (0.025 * Math.sin((x / w) * 5 + t * 7) + 0.012 * Math.sin((x / w) * 13 - t * 11) + 0.06 * (x / w - 0.5));
    const surface = () => {
      pen.beginPath();
      for (let x = -10; x <= w + 20; x += 12) pen.lineTo(x, line(x));
    };
    pen.save();
    surface();
    pen.lineTo(w + 20, h + 40);
    pen.lineTo(-10, h + 40);
    pen.clip();
    pen.globalAlpha = 0.93;
    const water = pen.createLinearGradient(0, 0, 0, h);
    water.addColorStop(0, '#8fc0a8');
    water.addColorStop(0.35, '#2f6a58');
    water.addColorStop(1, '#0b2a26');
    pen.fillStyle = water;
    pen.fillRect(0, 0, w, h);
    // Shafts of light down from above.
    pen.fillStyle = 'rgba(214, 240, 200, 0.09)';
    for (let i = 0; i < 6; i++) {
      const x = w * (i / 5) + Math.sin(t * 3 + i * 2) * 20;
      pen.beginPath();
      pen.moveTo(x - 10, 0);
      pen.lineTo(x + 14, 0);
      pen.lineTo(x + 60 - w * 0.1, h);
      pen.lineTo(x - 30 - w * 0.1, h);
      pen.fill();
    }
    pen.strokeStyle = 'rgba(225, 245, 240, 0.75)';
    pen.fillStyle = 'rgba(225, 245, 240, 0.18)';
    pen.lineWidth = 1.2;
    for (const b of this.bubbles) {
      pen.beginPath();
      pen.arc(b.x * w + Math.sin(t * 9 + b.sway) * 4, b.y * h, b.r, 0, Math.PI * 2);
      pen.fill();
      pen.stroke();
    }
    pen.restore();
    // Its edge on the glass: a dark line with the light caught along it.
    pen.save();
    pen.lineJoin = 'round';
    surface();
    pen.strokeStyle = 'rgba(40, 80, 82, 0.3)';
    pen.lineWidth = 7;
    pen.stroke();
    pen.translate(0, -6);
    surface();
    pen.strokeStyle = 'rgba(232, 248, 250, 0.8)';
    pen.lineWidth = 3;
    pen.stroke();
    pen.restore();
  }
}
