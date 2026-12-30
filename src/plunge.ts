// The plunge (docs/chapters.md): a rough test of hunting fish on a mountain
// lake. The hunter searches, hovers, plunges feet first, grabs and lifts off.
// Nothing is left to chance: a plunge takes a fish if the feet go in where the
// fish is by then, deep enough to reach it. Lengths here are in metres unless
// said; `metre` turns them into world units.

type Vec3 = [number, number, number];

// The lakes, as in birds.wgsl (LAKES, basin, lake_level and water_level): in eye heights.
const LAKES = [[-5.5, 8.5, 9, 6, 0.8, 0.6], [18, 5, 14, 8.5, 0.28, -0.96], [-10, -22, 17, 10.5, 0.96, 0.28]];
const SHORE = 0.6; // water where the basin is below it
const WATER = -0.15; // and how high it lies, from the sea's level

export function basin(x: number, z: number): number {
  const s = Math.sin;
  const px = x + 0.9 * s(z * 0.4 + 1.3) + 0.1 * s(z * 1.2 + 3.7) + 0.2 * s(z * 1.7 + 0.8);
  const pz = z + 0.9 * s(x * 0.4 + 4.1) + 0.1 * s(x * 1.2 + 0.6) + 0.2 * s(x * 1.9 + 2.9);
  let deep = 0;
  LAKES.forEach(([cx, cz, wide, long, ax, az], i) => {
    const [ox, oz] = [px - cx, pz - cz];
    const ex = (ox * ax + oz * az) / wide;
    const ey = (-ox * az + oz * ax) / long;
    if (Math.abs(ex) >= 1.28 || Math.abs(ey) >= 1.6) return;
    const turn = 2.1 * i;
    const v = ey + 0.42 * s(ex * 4.4 + turn + 0.6);
    const k = Math.max(1 - 0.62 * ex * ex - v * v * (2.1 - 1.35 * s(ex * 8 + turn + 2 * v)), 0);
    deep += k * k;
  });
  return 1 - Math.min(deep, 1);
}

// How a level's water and fish are: what makes it harder. (A roach is 1 point,
// a pike 3.)
export interface Waters {
  swims: number; // how many times as fast the roach swim
  glare: number; // 0 to 1: how much of the fish toward the sun it hides
  ruffled: number; // 0 to 1: a wind that breaks up the water and pushes the hunter about
}

const WIND = 2.5; // metres a second it drifts, at its most ruffled

const HIGH = 60; // as high as it goes
const LOW = 3; // and as low, unless it plunges
const GLIDE = 11; // metres a second
const PLUNGE = 20; // and at its fastest, plunging
const TURNS = 1.4; // radians a second
const STEEP = 1.1; // radians, its path in a plunge
const PLUNGE_FROM = 8; // no plunge from lower
const COMMITTED = 5; // and none broken off from lower than this
const CLOSES = 0.35; // seconds before the water, by hand, its feet are to close
const EXAGGERATED = 1.5; // the fish are drawn so much larger than they are, to be seen
const SPOOKS = 2; // its shadow, this near a fish, sends it down
const TOO_LOW = 8; // and so does hovering lower than this, within that of it too
const SUNK = 7; // seconds a fright keeps a fish down
const REACH = { roach: 1.2, pike: 1.5 }; // how far to the side of a fish its feet still take it
const LENGTH = { roach: 0.25, pike: 0.8 };
const LIFT = { roach: { climb: 3, tires: 0.05 }, pike: { climb: 1.5, tires: 0.08 } };
const CARRIED_TO = 10; // the fish is yours, lifted this high

type Kind = 'roach' | 'pike';

interface Fish {
  kind: Kind;
  x: number; // world units
  z: number;
  deep: number; // metres under the surface
  cruises: number; // the depth it keeps to, undisturbed
  heading: number;
  turns: number; // radians a second
  sunk: number; // seconds it still keeps down
  tail: number; // where its tail is in its beat
  flash: number; // seconds of a flash left
  shoal: number; // which shoal, or -1
}

interface Ripple { x: number; z: number; age: number; wide: number; lasts: number; splash: boolean }

export interface PlungeInput {
  steer: number; // -1 right to 1 left, as smaller yaw is left
  climb: number; // -1 down to 1 up
  hover: boolean;
  dive: boolean;
  grab: boolean; // its feet closing now
  byHand: boolean; // whether they close only so
}

export interface PlungeWorld {
  metre: number; // world units
  eyeHeight: number;
  sea: number;
  roam: number; // world units from the middle it may fly
  sun: Vec3; // the way to the sun
  floorAt: (x: number, z: number) => number;
}

export class Plunge {
  pos: Vec3 = [0, 0, 0];
  yaw = 0;
  pitch = 0;
  speed = 0;
  wings = 1; // stamina
  tired = false;
  score = 0;
  phase: 'fly' | 'plunge' | 'water' | 'lift' = 'fly';
  hovering = false;
  carrying: Kind | null = null;
  message = ''; // what to tell the player, taken by say()
  private fish: Fish[] = [];
  private ripples: Ripple[] = [];
  private shoals: { x: number; z: number; heading: number }[] = [];
  private since = 0; // seconds in this phase
  private time = 0;
  private from = 0; // how high the plunge began
  private grabbed = -Infinity; // when its feet last closed
  private wait = 0; // seconds till more fish come
  private dived = false; // the dive is held from the plunge before

  constructor(private readonly world: PlungeWorld, private readonly waters: Waters) {
    this.stock();
    const first = this.fish[0];
    const way = Math.random() * Math.PI * 2;
    const m = world.metre;
    const x = first.x - Math.cos(way) * 70 * m;
    const z = first.z - Math.sin(way) * 70 * m;
    this.pos = [x, this.water + 30 * m, z];
    this.yaw = way;
    this.pos[1] = Math.max(this.pos[1], this.under(x, z) + LOW * m);
    this.speed = GLIDE;
  }

  private get water(): number {
    return this.world.sea + WATER * this.world.eyeHeight;
  }

  private wet(x: number, z: number, by = 0): boolean {
    return basin(x / this.world.eyeHeight, z / this.world.eyeHeight) < SHORE - by;
  }

  private under(x: number, z: number): number {
    return this.wet(x, z) ? this.water : this.world.floorAt(x, z);
  }

  // Somewhere well out from the shore, within reach; near `by`, if given, so
  // that no fish is minutes of flying from the others.
  private openWater(by?: [number, number]): [number, number] {
    const reach = this.world.roam * 0.8;
    if (by) {
      for (let i = 0; i < 400; i++) {
        const way = Math.random() * Math.PI * 2;
        const far = (30 + 110 * Math.random()) * this.world.metre;
        const x = by[0] + Math.cos(way) * far;
        const z = by[1] + Math.sin(way) * far;
        if (Math.hypot(x, z) < reach && this.wet(x, z, 0.25)) return [x, z];
      }
    }
    for (let i = 0; i < 4000; i++) {
      const x = (Math.random() * 2 - 1) * reach;
      const z = (Math.random() * 2 - 1) * reach;
      if (Math.hypot(x, z) < reach && this.wet(x, z, 0.25)) return [x, z];
    }
    return [-0.6, 0.85];
  }

  private newFish(kind: Kind, x: number, z: number, shoal: number): Fish {
    const cruises = kind === 'pike' ? 0.3 + 0.4 * Math.random() : 0.1 + 0.8 * Math.random() ** 1.5;
    return { kind, x, z, deep: cruises, cruises, heading: Math.random() * Math.PI * 2, turns: 0, sunk: 0, tail: Math.random() * 6, flash: 0, shoal };
  }

  // Two small shoals of roach, and one pike lying still.
  private stock(): void {
    const m = this.world.metre;
    this.fish = [];
    // (The first where there is any water; the rest, and those that come later, near.)
    const first: [number, number] = this.pos[1] ? [this.pos[0], this.pos[2]] : this.openWater();
    this.shoals = [0, 1].map(() => {
      const [x, z] = this.openWater(first);
      return { x, z, heading: Math.random() * Math.PI * 2 };
    });
    this.shoals.forEach(({ x, z, heading }, k) => {
      const many = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < many; i++) {
        const fish = this.newFish('roach', x + (Math.random() - 0.5) * 6 * m, z + (Math.random() - 0.5) * 6 * m, k);
        fish.heading = heading;
        this.fish.push(fish);
      }
    });
    this.fish.push(this.newFish('pike', ...this.openWater(first), -1));
  }

  private swim(dt: number): void {
    const m = this.world.metre;
    const { swims } = this.waters;
    for (const s of this.shoals) {
      s.heading += (Math.random() - 0.5) * 1.2 * dt;
      const x = s.x + Math.cos(s.heading) * 0.3 * swims * m * dt;
      const z = s.z + Math.sin(s.heading) * 0.3 * swims * m * dt;
      if (this.wet(x, z, 0.15)) [s.x, s.z] = [x, z];
      else s.heading += Math.PI * dt;
    }
    for (const f of this.fish) {
      f.sunk = Math.max(f.sunk - dt, 0);
      const want = f.sunk > 0 ? 2.5 : f.cruises;
      f.deep += (want - f.deep) * Math.min((f.sunk > 0 ? 2.5 : 0.4) * dt, 1);
      f.flash -= dt;
      if (f.kind === 'pike') {
        f.tail += 0.6 * dt;
        continue;
      }
      // Each wanders, and is drawn back to its shoal.
      const s = this.shoals[f.shoal];
      const off = Math.hypot(s.x - f.x, s.z - f.z) / m;
      f.turns = Math.max(-1, Math.min(1, f.turns + (Math.random() - 0.5) * 3 * dt));
      const back = Math.atan2(s.z - f.z, s.x - f.x);
      const toward = off > 2.5 ? back : s.heading;
      const d = Math.atan2(Math.sin(toward - f.heading), Math.cos(toward - f.heading));
      f.heading += (f.turns * 0.6 + d * (off > 2.5 ? 1.2 : 0.4)) * dt;
      const speed = f.sunk > SUNK - 1.5 ? 1.2 : 0.3 * swims;
      f.x += Math.cos(f.heading) * speed * m * dt;
      f.z += Math.sin(f.heading) * speed * m * dt;
      f.tail += (5 + 8 * speed) * dt;
      if (f.deep < 0.5 && Math.random() < 0.3 * dt) f.flash = 0.25;
      if (f.deep < 0.3 && Math.random() < 0.12 * dt) this.ripples.push({ x: f.x, z: f.z, age: 0, wide: 0.9, lasts: 2.5, splash: false });
    }
  }

  private frighten(who: Fish): void {
    const all = who.shoal < 0 ? [who] : this.fish.filter((f) => f.shoal === who.shoal);
    for (const f of all) {
      f.sunk = SUNK;
      if (f.shoal >= 0) f.heading += (Math.random() - 0.5) * 2;
    }
  }

  // Where its shadow falls on the water, if the sun is up.
  private shadow(): [number, number] | null {
    const [sx, sy, sz] = this.world.sun;
    if (sy < 0.1) return null;
    const h = this.pos[1] - this.water;
    return [this.pos[0] - (sx / sy) * h, this.pos[2] - (sz / sy) * h];
  }

  private warn(): void {
    const m = this.world.metre;
    const h = (this.pos[1] - this.water) / m;
    const shadow = this.shadow();
    for (const f of this.fish) {
      if (f.sunk > 0) continue;
      const shaded = !!shadow && h < 45 && Math.hypot(shadow[0] - f.x, shadow[1] - f.z) < SPOOKS * m;
      const looming = this.hovering && h < TOO_LOW && Math.hypot(this.pos[0] - f.x, this.pos[2] - f.z) < TOO_LOW * m;
      if (!shaded && !looming) continue;
      this.frighten(f);
      this.message = shaded ? 'Your shadow crossed them: they sink' : 'Too low over them: they sink';
    }
  }

  drop(): void {
    if (this.phase !== 'lift' || !this.carrying) return;
    this.splash(this.pos[0], this.pos[2], 1);
    this.carrying = null;
    this.message = 'Let go';
  }

  private splash(x: number, z: number, wide: number): void {
    this.ripples.push({ x, z, age: 0, wide, lasts: 0.9, splash: true });
    for (let k = 0; k < 3; k++) this.ripples.push({ x, z, age: -0.3 * k, wide: wide * 3, lasts: 3, splash: false });
  }

  // The feet go in here.
  private strike(input: PlungeInput): void {
    const m = this.world.metre;
    const [x, , z] = this.pos;
    this.splash(x, z, 1.2);
    this.phase = 'water';
    this.speed = this.pitch = 0; // the water stops it
    this.since = 0;
    this.carrying = null;
    const reaches = 0.4 + 0.6 * Math.min(this.from / 35, 1);
    let nearest: Fish | null = null;
    let off = Infinity;
    for (const f of this.fish) {
      const d = Math.hypot(f.x - x, f.z - z) / m;
      if (d - LENGTH[f.kind] / 2 < off) [nearest, off] = [f, d - LENGTH[f.kind] / 2];
    }
    const closed = !input.byHand || this.time - this.grabbed < CLOSES;
    const within = !!nearest && off + LENGTH[nearest.kind] / 2 < REACH[nearest.kind];
    if (nearest && within && nearest.deep <= reaches && closed) {
      this.carrying = nearest.kind;
      this.fish.splice(this.fish.indexOf(nearest), 1);
      this.message = nearest.kind === 'pike' ? 'A pike! Heavy: X lets it go' : 'Got one! Lift it clear';
    } else if (!closed) {
      this.message = this.grabbed > -Infinity && this.time - this.grabbed < 2 ? 'Closed too early' : 'Your feet never closed';
    } else if (nearest && within) {
      this.message = this.from < 25 ? 'Too deep: plunge from higher' : 'Too deep to reach';
    } else if (nearest && off < 15) {
      const [dx, dz] = [(nearest.x - x) / m, (nearest.z - z) / m];
      const ahead = dx * Math.cos(this.yaw) + dz * Math.sin(this.yaw);
      const side = dz * Math.cos(this.yaw) - dx * Math.sin(this.yaw);
      this.message = Math.abs(ahead) > Math.abs(side) ? `Missed: ${ahead > 0 ? 'short' : 'past it'} by ${off.toFixed(1)} m` : `Missed: ${side > 0 ? 'left' : 'right'} of it by ${off.toFixed(1)} m`;
    } else {
      this.message = 'Nothing there';
    }
    for (const f of this.fish) if (Math.hypot(f.x - x, f.z - z) < 12 * m) this.frighten(f);
  }

  // Where the plunge would go in, held as it is.
  private aim(): [number, number] {
    const h = this.pos[1] - this.water;
    const out = h / Math.tan(Math.max(-this.pitch, 0.3));
    return [this.pos[0] + Math.cos(this.yaw) * out, this.pos[2] + Math.sin(this.yaw) * out];
  }

  step(dt: number, input: PlungeInput): void {
    const m = this.world.metre;
    this.time += dt;
    this.since += dt;
    if (input.grab) this.grabbed = this.time;
    this.swim(dt);
    for (const r of this.ripples) r.age += dt;
    this.ripples = this.ripples.filter((r) => r.age < r.lasts);
    if (!this.fish.some((f) => f.kind === 'roach')) {
      this.wait += dt;
      if (this.wait > 4) {
        this.stock();
        this.wait = 0;
      }
    }
    let [x, y, z] = this.pos;
    const h = (y - this.water) / m;
    if (!input.dive) this.dived = false;
    let want = GLIDE;
    let pitch = input.climb * 0.45;
    let turns = TURNS;
    let uses = -0.05; // stamina a second; below 0, got back
    this.hovering = false;
    switch (this.phase) {
      case 'fly': {
        this.hovering = input.hover && !this.tired;
        if (this.hovering) {
          want = 0;
          pitch = 0;
          uses = 0.055;
          y += input.climb * 3 * m * dt;
        } else if (input.climb > 0.2 && !this.tired) {
          uses = 0.02;
        }
        if (input.dive && !this.dived && h >= PLUNGE_FROM) {
          this.phase = 'plunge';
          this.since = 0;
          this.from = h;
          this.dived = true;
          this.speed = Math.max(this.speed, 6);
        } else if (input.dive && !this.dived) {
          this.message = 'Too low to plunge';
          this.dived = true;
        }
        break;
      }
      case 'plunge': {
        want = PLUNGE;
        pitch = -STEEP + input.climb * 0.35;
        turns = 0.8;
        uses = 0;
        if (!input.dive && h > COMMITTED) {
          this.phase = 'fly';
          this.since = 0;
        }
        break;
      }
      case 'water': {
        want = 0;
        pitch = 0;
        uses = 0.02;
        if (this.since > 0.8) {
          this.phase = 'lift';
          this.since = 0;
          this.wings = Math.max(this.wings - (this.carrying ? 0.05 : 0.15), 0);
          this.splash(x, z, 0.9);
        }
        break;
      }
      case 'lift': {
        const load = this.carrying ? LIFT[this.carrying] : { climb: 4, tires: 0.04 };
        want = 6;
        pitch = 0;
        uses = load.tires;
        y += load.climb * Math.min(this.since, 1) * m * dt;
        if (this.carrying && this.wings <= 0) {
          this.drop();
          this.message = 'Too heavy: you let it go';
        }
        if (h >= CARRIED_TO) {
          if (this.carrying) {
            this.score += this.carrying === 'pike' ? 3 : 1;
            this.message = this.carrying === 'pike' ? 'The pike is yours: 3 points' : 'Carried off: 1 point';
            this.carrying = null;
          }
          this.phase = 'fly';
          this.since = 0;
        }
        break;
      }
    }
    this.wings = Math.max(0, Math.min(1, this.wings - uses * dt));
    if (this.wings <= 0) this.tired = true;
    else if (this.wings > 0.3) this.tired = false;
    this.speed += Math.max(-25 * dt, Math.min((this.phase === 'plunge' ? 12 : 8) * dt, want - this.speed));
    this.pitch += Math.max(-3 * dt, Math.min(3 * dt, pitch - this.pitch));
    if (this.phase !== 'water') {
      // Far out, it is turned back toward the middle.
      const out = Math.hypot(x, z);
      let turn = -input.steer * turns;
      if (out > this.world.roam * 0.85) turn = Math.sin(Math.atan2(-z, -x) - this.yaw) > 0 ? TURNS : -TURNS;
      this.yaw += turn * dt;
    }
    const along = this.speed * Math.cos(this.pitch) * m * dt;
    x += Math.cos(this.yaw) * along;
    z += Math.sin(this.yaw) * along;
    if (this.phase !== 'water') {
      // The wind, in gusts, from one side that slowly shifts.
      const blows = this.waters.ruffled * WIND * (0.6 + 0.4 * Math.sin(this.time * 0.7) * Math.sin(this.time * 1.9)) * m * dt;
      const way = 0.6 * Math.sin(this.time * 0.11);
      x += Math.cos(way) * blows;
      z += Math.sin(way) * blows;
    }
    y += this.speed * Math.sin(this.pitch) * m * dt;
    const wet = this.wet(x, z);
    if (this.phase === 'plunge') {
      this.pos = [x, y, z];
      if (wet && y <= this.water + 0.3 * m) {
        this.pos[1] = this.water + 0.3 * m;
        this.strike(input);
        return;
      }
      if (!wet && y < this.under(x, z) + LOW * m) {
        this.phase = 'fly';
        this.message = 'No water there';
      }
    }
    if (this.phase === 'fly') y = Math.max(this.under(x, z) + LOW * m, Math.min(this.water + HIGH * m, y));
    this.pos = [x, y, z];
    if (this.phase === 'fly') this.warn();
  }

  // What shows on the water, for FishLayer: two triangles a shape.
  // `feet`, where the hunter's feet are as it is drawn: what it has caught is in them.
  shapes(feet?: Vec3): Float32Array {
    const m = this.world.metre;
    const out: number[] = [];
    const quad = (at: Vec3, along: Vec3, across: Vec3, kind: number, plain: number, tail = 0) => {
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]) {
        out.push(at[0] + along[0] * u + across[0] * v, at[1] + along[1] * u + across[1] * v, at[2] + along[2] * u + across[2] * v, u, v, kind, plain, tail);
      }
    };
    const flat = (x: number, z: number, heading: number, long: number, wide: number, kind: number, plain: number, tail = 0) => {
      const [c, s] = [Math.cos(heading), Math.sin(heading)];
      quad([x, this.water + 0.05 * m, z], [c * long * m, 0, s * long * m], [-s * wide * m, 0, c * wide * m], kind, plain, tail);
    };
    // (The fish cast no shadows: they are over deep water, with no bed to be seen.)
    const [sx, , sz] = this.world.sun;
    const level = Math.hypot(sx, sz) || 1;
    for (const f of this.fish) {
      // (Sunk out of reach, it is still a faint shape, not gone.)
      let plain = 0.92 * Math.max(0.28, Math.min(1, 1.15 - f.deep * 0.75));
      // Toward the sun the glare hides it; in ruffled water it comes and goes.
      const far = Math.hypot(f.x - this.pos[0], f.z - this.pos[2]) || 1;
      const sunward = ((f.x - this.pos[0]) * sx + (f.z - this.pos[2]) * sz) / (far * level);
      plain *= 1 - this.waters.glare * Math.max(0, Math.min(1, sunward / 0.7));
      plain *= 1 - this.waters.ruffled * (0.35 + 0.35 * Math.sin(this.time * 2.3 + f.x * 40 + f.z * 70));
      const half = (LENGTH[f.kind] / 2) * EXAGGERATED;
      const pike = f.kind === 'pike';
      flat(f.x, f.z, f.heading, half, half * 0.5, pike ? 1 : 0, plain, f.tail);
      if (f.flash > 0) flat(f.x, f.z, f.heading, half * 1.4, half * 0.8, 2, Math.min(f.flash / 0.15, 1));
    }
    for (const r of this.ripples) {
      if (r.age < 0) continue;
      const t = r.age / r.lasts;
      const wide = r.splash ? r.wide * (0.6 + t) : 0.15 + r.wide * t;
      flat(r.x, r.z, 0, wide, wide, r.splash ? 4 : 3, 1 - t, r.age * 9);
    }
    const shadow = this.shadow();
    const h = (this.pos[1] - this.water) / m;
    // (An osprey is some 1.6 m across; diving, its wings are drawn in.)
    if (shadow && this.wet(...shadow)) flat(shadow[0], shadow[1], this.yaw, 0.85, this.phase === 'plunge' ? 0.6 : 0.85, 5, Math.max(0.15, 1 - h / 70));
    if (this.phase === 'plunge') {
      const [ax, az] = this.aim();
      if (this.wet(ax, az)) flat(ax, az, this.yaw, 1.2, 1.2, 6, 0.8);
    }
    if (this.carrying) {
      // Head first under its body, seen from the side and from above.
      const half = LENGTH[this.carrying] / 2;
      const along: Vec3 = [Math.cos(this.yaw) * half * m, 0, Math.sin(this.yaw) * half * m];
      const side: Vec3 = [-Math.sin(this.yaw) * half * 0.5 * m, 0, Math.cos(this.yaw) * half * 0.5 * m];
      // (Its back in the talons, its belly hanging under them.)
      const under = feet ?? this.pos;
      const at: Vec3 = [under[0], under[1] - half * 0.15 * m, under[2]];
      const pike = this.carrying === 'pike';
      quad(at, along, [0, half * 0.55 * m, 0], pike ? 8 : 7, 1, this.time * 14);
      quad(at, along, side, pike ? 12 : 11, 1, this.time * 14);
    }
    return new Float32Array(out);
  }

  // Where the fish are, to point the way to them: each shoal, and the pike.
  get marks(): { at: Vec3; name: string }[] {
    if (this.carrying || this.phase !== 'fly') return [];
    const at = (x: number, z: number): Vec3 => [x, this.water, z];
    const shoals = this.shoals
      .filter((_, k) => this.fish.some((f) => f.shoal === k))
      .map((s) => ({ at: at(s.x, s.z), name: 'Roach' }));
    return [...shoals, ...this.fish.filter((f) => f.kind === 'pike').map((f) => ({ at: at(f.x, f.z), name: 'Pike' }))];
  }

  // For scripted tests: the fish, and where a plunge would go in.
  get seen() {
    return { fish: this.fish.map(({ kind, x, z, deep, sunk }) => ({ kind, x, z, deep, sunk })), aim: this.aim(), water: this.water, height: (this.pos[1] - this.water) / this.world.metre };
  }

  say(): string {
    const m = this.message;
    this.message = '';
    return m;
  }
}
