// The water of the plunge, drawn over the view: the spray thrown up as the
// hunter goes in and comes out, and what is seen for the moment it is under.
// The water left on the camera's glass after is drawn by film.ts.

import type { Wetness } from './film';

type Vec3 = [number, number, number];
type Project = (at: Vec3) => [number, number] | null;

interface Spray { at: Vec3; vel: Vec3; age: number; lasts: number; size: number }
interface Bubble { x: number; y: number; r: number; rises: number; sway: number }

const FALL = 9.8; // metres a second, a second
const UNDER = 0.8; // seconds it is under, as the 'water' phase of Plunge
const DRAINS = 0.2; // seconds the water takes to run off the bottom of the glass
const DRIES = 5; // the film left on it, to be gone, in film.wgsl's own seconds
const DRYING = 2; // how many of those pass in a second

export class Wet {
  private spray: Spray[] = [];
  private bubbles: Bubble[] = [];
  private seed = 0;
  private under = Infinity; // seconds since it went under
  private out = Infinity; // and since it came out
  private blank = true;
  private readonly pen: CanvasRenderingContext2D | null;

  constructor(readonly canvas: HTMLCanvasElement, private readonly metre: number) {
    this.pen = canvas.getContext('2d');
  }

  // Spray from the water at `at`: a crown of it outward and a column up.
  throwUp(at: Vec3, many: number, hard: number): void {
    const m = this.metre;
    for (let i = 0; i < many; i++) {
      const way = Math.random() * Math.PI * 2;
      const column = i % 4 === 0;
      const out = (column ? 0.3 : 1.2 + 2.2 * Math.random()) * hard * m;
      const up = (column ? 4 + 3 * Math.random() : 1.5 + 3 * Math.random()) * hard * m;
      this.spray.push({
        at: [at[0] + Math.cos(way) * 0.4 * m, at[1], at[2] + Math.sin(way) * 0.4 * m],
        vel: [Math.cos(way) * out, up, Math.sin(way) * out],
        age: 0,
        lasts: 0.6 + 0.8 * Math.random(),
        size: 0.6 + Math.random(),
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
      s.vel[1] -= FALL * m * dt;
      for (let i = 0; i < 3; i++) s.at[i] += s.vel[i] * dt;
    }
    this.spray = this.spray.filter((s) => s.age < s.lasts);
    for (const b of this.bubbles) b.y -= b.rises * dt;
  }

  draw(project: Project): void {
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
    this.drawSpray(pen, project);
    if (submerged) this.drawUnder(pen, w, h);
  }

  private drawSpray(pen: CanvasRenderingContext2D, project: Project): void {
    const m = this.metre;
    for (const s of this.spray) {
      const at = project(s.at);
      // How large a tenth of a metre looks there.
      const by = project([s.at[0], s.at[1] + 0.1 * m, s.at[2]]);
      if (!at || !by) continue;
      const size = Math.min(3.5, Math.max(0.6, Math.hypot(by[0] - at[0], by[1] - at[1]) * s.size * 0.35));
      // Drawn out along its flight.
      const was = project([s.at[0] - s.vel[0] * 0.05, s.at[1] - s.vel[1] * 0.05, s.at[2] - s.vel[2] * 0.05]) ?? at;
      pen.strokeStyle = `rgba(235, 246, 252, ${(0.75 * (1 - (s.age / s.lasts) ** 2)).toFixed(3)})`;
      pen.lineWidth = size;
      pen.lineCap = 'round';
      pen.beginPath();
      pen.moveTo(was[0], was[1]);
      pen.lineTo(at[0], at[1] + 0.01);
      pen.stroke();
    }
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
