// Thermals (Falcon 3D, over land): columns of warm air rising off the
// sunlit ground, which a raptor circles in to climb without a wingbeat, as
// buzzards, eagles and falcons do. Each rises for a while, a little wider
// and stronger at its heart, drifting downwind, then dies away, and another
// rises somewhere else. Just outside, the air sinks a little, as it does
// round a real thermal. They need the sun on the ground: strongest at
// midday under a clear sky, weak late in the day or under cloud, gone at
// night, in rain, and torn apart by a gale. Over the sea there are none.
//
// A thermal itself can't be seen, but what it carries up can: thistledown,
// seeds and insects (which swifts and kestrels feed on), drawn as dark
// specks circling up the column, so a bird can find one from afar. On a
// day of scattered cloud a cumulus tops each one, growing as it does and
// lingering a little once the air under it has stopped rising; under a
// clear sky the air is too dry for one, overcast the sun can't raise one.
// Some have a bird of prey or two circling in them too, as soaring birds do
// wherever air rises: the sign real glider pilots look for. Which and how
// many goes with the land and season: hawks (for buzzards) over the hills,
// seldom one in winter, golden eagles in the mountains.
// The pale wisps are the game's own: they rise as fast as the air does, and can be turned off.

import type { SoaringGroup } from './flock';
import type { RaptorId } from './raptors';
import type { SkyColours } from './sky';

const COUNT = 5; // thermals rising at a time, at most
const RADIUS: [number, number] = [0.35, 0.6]; // world units across the strongest lift
const LIFT = 0.45; // world units a second at the heart of the strongest, in full sun
const LIFE: [number, number] = [35, 80]; // seconds each one rises for
const SWELL = 8; // seconds it takes to build, and to die away
const SINK = 0.18; // of its lift, the air sinking just outside it
const DRIFT = 0.08; // world units a second each drifts, in a gale
const DRIFT_DIR: [number, number] = [0.96, 0.28]; // the way the wind carries them
const REACH = 2.4; // how far from the middle they rise
const SPECKS = 130; // specks circling up each one
const SPECK_SEEN = 4.5; // world units off, past which its specks fade out
const LINGER = 8; // seconds its cloud outlasts it
const CLOUD_WIDE = 2.6; // its cloud's width, in its own: a cumulus spreads wider than the air feeding it

const WISPS = 16; // pale streaks winding up each one
const WISP_SEEN = 6; // world units off, past which they have faded out
const WISP_POINTS = 9;
const WISP_LONG = 0.34; // world units from its head down to its tail
const WISP_WINDS = 1.5; // radians it winds round the middle in that
// The birds of prey that circle in some: up slowly on the rising air, near
// its middle, then down again round the outside of it, over and over.
const HAWKS = 2; // in one, at most
const ALOFT = { Hills: 3, Mountains: 2, winter: 1 }; // in them all, at most; winter's over the hills
const HAWK_SPEED = 0.22; // world units a second
const HAWK_ROUND = 50; // seconds from the bottom to the top and back
const HAWK_UP = 0.74; // the share of them it climbs for
const HAWK_LOW = 0.42; // of the way from the ground to the ceiling
const HAWK_HIGH = 0.9;
const HAWK_BANK = 0.45; // radians it leans into its circle
const HAWK_COMES = 2; // world units off, from where they come as it builds, and to where they go

type At = [number, number, number];

interface Wisp {
  angle: number;
  out: number;
  height: number;
}

interface Hawk {
  angle: number;
  out: number; // of the radius
  round: number; // where in its round it began, 0 to 1
}

interface Speck {
  angle: number;
  out: number; // of the radius, from the middle
  height: number; // 0 at the ground to 1 at the top
  spin: number; // radians a second it circles
}

interface Thermal {
  x: number;
  z: number;
  radius: number;
  lift: number; // world units a second, at its heart
  age: number;
  life: number;
  specks: Speck[];
  wisps: Wisp[];
  hawks: Hawk[];
  turn: 1 | -1; // the way the wisps wind and the hawks circle
  roll: number; // 0 to 1: how many of them it draws
  birds: number; // how many of them circle in it
  guide?: boolean; // the tutorial's, which always has them
}

const between = ([a, b]: [number, number]) => a + Math.random() * (b - a);
const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export class Thermals {
  private list: Thermal[] = [];
  private power = 0; // 0 to 1: how much the sun warms the ground now
  private wind = 0;
  private cloudy = 0; // 0 to 1: whether the sky has cumulus (a few clouds or many)
  private mountains = false;
  private winter = false;

  constructor(
    private floor: number,
    private ceiling: number,
  ) {}

  // Starts afresh, over land or (with none) the sea.
  reset(overLand: boolean, floor: number, mountains: boolean) {
    this.floor = floor;
    this.mountains = mountains;
    this.list = [];
    if (!overLand) return;
    // Some already risen, at all ages, so the sky isn't empty at the start.
    for (let i = 0; i < COUNT; i++) {
      const t = this.born();
      t.age = Math.random() * t.life * 0.8;
      this.list.push(t);
      this.share(t);
    }
  }

  // One more, strong and long-lived, at (x, z): the tutorial's.
  raise(x: number, z: number) {
    this.list.push({ ...this.born(), x, z, radius: RADIUS[1], lift: LIFT, age: SWELL, life: 180, birds: HAWKS, guide: true });
  }

  get active() {
    return this.list.length > 0;
  }

  // How much the sun warms the ground under this sky.
  // `autumn` and `winter`, how far each has come: the ground warms less under a
  // low sun, and least of all under snow.
  weather(sky: SkyColours, autumn = 0, winter = 0) {
    const sun = sky.light.moon ? 0 : smooth(sky.light.dir[1] / 0.45);
    this.power = sun * (1 - 0.75 * sky.cover) * (1 - sky.rain) * (1 - 0.6 * sky.wind) * (1 - 0.4 * autumn - 0.75 * winter);
    this.wind = sky.wind;
    if (winter > 0.5 !== this.winter) {
      this.winter = winter > 0.5;
      for (const t of this.list) if (!t.guide) t.birds = 0;
      for (const t of this.list) this.share(t);
    }
    this.cloudy = smooth(sky.cover / 0.25) * (1 - smooth((sky.cover - 0.75) / 0.15)) * (1 - sky.rain);
  }

  step(dt: number) {
    const drift = DRIFT * (0.15 + this.wind) * dt;
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i];
      t.age += dt;
      t.x += DRIFT_DIR[0] * drift;
      t.z += DRIFT_DIR[1] * drift;
      if (t.age >= t.life + LINGER || Math.hypot(t.x, t.z) > REACH + 0.5) {
        this.list[i] = this.born();
        this.share(this.list[i]);
        continue;
      }
      const lift = this.strength(t);
      const tall = this.ceiling - this.floor;
      for (const s of t.specks) {
        s.angle += s.spin * dt;
        // Up with the air, faster in the middle; round again from the ground.
        s.height += ((0.25 + lift / LIFT) * (1 - 0.6 * s.out) * 0.12 * dt) / tall * 3;
        if (s.height > 1) s.height -= 1;
      }
      for (const w of t.wisps) {
        const up = (Math.max(lift, 0.08) * (1 - 0.6 * w.out * w.out) * dt);
        w.height += up / tall;
        w.angle += t.turn * ((up / WISP_LONG) * WISP_WINDS + 0.25 * dt);
        if (w.height > 1.15) {
          w.height -= 1.15;
          w.angle = Math.random() * Math.PI * 2;
        }
      }
    }
  }

  // How fast the air rises at (x, y, z), in world units a second: less than
  // nothing just outside a thermal, and nothing near the ceiling.
  liftAt(x: number, y: number, z: number) {
    if (this.power <= 0) return 0;
    let lift = 0;
    for (const t of this.list) {
      const d = Math.hypot(x - t.x, z - t.z) / t.radius;
      if (d > 1.8) continue;
      const strength = this.strength(t);
      if (d < 1) lift += strength * (1 - d * d);
      else lift -= strength * SINK * Math.sin(((d - 1) / 0.8) * Math.PI);
    }
    return lift * (1 - smooth((y - (this.ceiling - 0.5)) / 0.5));
  }

  // The thermal at or just by (x, y, z), if any: the way to its middle, how much
  // of its best lift there is here (0 to 1), and whether this is its middle: as
  // near as a raptor circling round it keeps.
  around(x: number, y: number, z: number): { to: [number, number]; fill: number; middle: boolean } | null {
    if (this.power <= 0.02) return null;
    let best: Thermal | null = null;
    let near = 1.4; // of its radius
    for (const t of this.list) {
      const d = Math.hypot(x - t.x, z - t.z) / t.radius;
      if (d < near && this.strength(t) > 0.15 * t.lift * this.power) [best, near] = [t, d];
    }
    if (!best) return null;
    const lift = Math.max(this.liftAt(x, y, z), 0);
    return {
      to: [best.x - x, best.z - z],
      fill: Math.min(lift / (best.lift * this.power), 1),
      middle: near < Math.max(0.5, 0.3 / best.radius),
    };
  }

  // The specks to draw: each with where it is and how strongly it shows (0 to 1).
  *specks(eye: [number, number, number]): Generator<[[number, number, number], number]> {
    if (this.power <= 0.02) return;
    const tall = this.ceiling - this.floor;
    for (const t of this.list) {
      const shows = this.strength(t) / LIFT;
      if (shows < 0.02) continue;
      const off = Math.hypot(t.x - eye[0], t.z - eye[2]);
      if (off > SPECK_SEEN + t.radius) continue;
      for (const s of t.specks) {
        const r = s.out * t.radius;
        const at: [number, number, number] = [t.x + Math.cos(s.angle) * r, this.floor + s.height * tall, t.z + Math.sin(s.angle) * r];
        // Faint at the ground and the top, so the column has no hard ends.
        const ends = smooth(s.height / 0.12) * smooth((1 - s.height) / 0.15);
        yield [at, shows * ends];
      }
    }
  }

  // The wisps to draw: each its points, from its head down to its tail, and
  // how strongly it shows (0 to 1), most where the air rises fastest.
  *wisps(eye: At): Generator<[At[], number]> {
    if (this.power <= 0.02) return;
    const tall = this.ceiling - this.floor;
    for (const t of this.list) {
      const shows = this.strength(t) / LIFT;
      const off = Math.hypot(t.x - eye[0], t.z - eye[2]);
      if (shows < 0.02 || off > WISP_SEEN) continue;
      const far = 1 - smooth((off - WISP_SEEN + 2) / 2);
      for (const w of t.wisps) {
        const points: At[] = [];
        for (let i = 0; i < WISP_POINTS; i++) {
          const back = i / (WISP_POINTS - 1);
          const angle = w.angle - t.turn * WISP_WINDS * back;
          const r = t.radius * w.out * (1 + 0.12 * Math.sin(5 * back + 7 * w.out));
          points.push([t.x + Math.cos(angle) * r, this.floor + w.height * tall - WISP_LONG * back, t.z + Math.sin(angle) * r]);
        }
        const ends = smooth((w.height - 0.08) / 0.15) * smooth((1 - w.height) / 0.15);
        const at = Math.sqrt(shows) * ends * far * (1 - 0.6 * w.out * w.out);
        if (at > 0.01) yield [points, at];
      }
    }
  }

  // How many birds circle in it: most have none, and there are never more
  // than a few in the sky at once.
  private share(t: Thermal) {
    if (t.guide) return;
    const bare = this.winter && !this.mountains;
    const want = bare ? (t.roll < 0.12 ? 1 : 0) : t.roll < 0.1 ? 2 : t.roll < 0.4 ? 1 : 0;
    const most = this.mountains ? ALOFT.Mountains : this.winter ? ALOFT.winter : ALOFT.Hills;
    const others = this.list.reduce((n, o) => n + (o === t ? 0 : o.birds), 0);
    t.birds = Math.max(0, Math.min(want, most - others));
  }

  // The birds circling in them, for Flock.soaring: they come in from round
  // about as it builds, and scatter as it dies away. `lowest`: how low they may fly at (x, z).
  soarers(lowest: (x: number, z: number) => number): SoaringGroup[] {
    const sunny = smooth((this.power - 0.05) / 0.08);
    const tall = this.ceiling - this.floor;
    const kind: RaptorId = this.mountains ? 'eagle' : 'hawk';
    return this.list.map((t) => {
      const here = smooth(t.age / SWELL) * smooth((t.life - t.age) / SWELL);
      const place = (h: Hawk, age: number): At => {
        const u = (h.round + age / HAWK_ROUND) % 1;
        const up = u < HAWK_UP ? smooth(u / HAWK_UP) : 1 - smooth((u - HAWK_UP) / (1 - HAWK_UP));
        const down = u < HAWK_UP ? 0 : Math.sin(((u - HAWK_UP) / (1 - HAWK_UP)) * Math.PI);
        const near = smooth(age / SWELL) * smooth((t.life - age) / SWELL);
        const r = t.radius * h.out * (1 + 0.8 * down) + HAWK_COMES * (1 - near);
        const angle = h.angle + (t.turn * HAWK_SPEED * age) / (t.radius * h.out);
        return [t.x + Math.cos(angle) * r, this.floor + (HAWK_LOW + (HAWK_HIGH - HAWK_LOW) * up) * tall, t.z + Math.sin(angle) * r];
      };
      return {
        kind,
        size: sunny * smooth(here / 0.4),
        birds: t.hawks.slice(0, t.birds).map((h) => {
          const pos = place(h, t.age);
          const next = place(h, t.age + 0.05);
          const vel = next.map((v, i) => (v - pos[i]) / 0.05) as At;
          pos[1] = Math.max(pos[1], lowest(pos[0], pos[2]) + 0.25);
          return { pos, vel, bank: -t.turn * HAWK_BANK };
        }),
      };
    });
  }

  // The cloud atop each, while it has one: where it is, how wide, and how
  // far it has grown (0 to 1). It forms once the thermal is rising well,
  // and thins away after it.
  *cumuli(): Generator<[number, number, number, number]> {
    const sun = smooth(this.power / 0.3) * this.cloudy;
    if (sun <= 0.01) return;
    for (const t of this.list) {
      const grown = sun * smooth((t.age - 4) / 14) * smooth((t.life + LINGER - t.age) / (SWELL + LINGER));
      if (grown > 0.01) yield [t.x, t.z, t.radius * CLOUD_WIDE, grown];
    }
  }

  // Its lift now: it builds, rises, and dies away, with the sun.
  private strength(t: Thermal) {
    return t.lift * this.power * smooth(t.age / SWELL) * smooth((t.life - t.age) / SWELL);
  }

  private born(): Thermal {
    // A little upwind, so they drift across the middle.
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * REACH;
    const radius = between(RADIUS);
    const specks: Speck[] = [];
    for (let i = 0; i < SPECKS; i++) {
      specks.push({ angle: Math.random() * Math.PI * 2, out: Math.sqrt(Math.random()) * 0.9, height: Math.random(), spin: (0.5 + Math.random()) * (Math.random() < 0.85 ? 1 : -1) });
    }
    // Spread evenly, so that they never fly as one.
    const spread = <T>(n: number, make: (share: number) => T) => Array.from({ length: n }, (_, i) => make((i + Math.random() * 0.6) / n));
    const angled = Math.random() * Math.PI * 2;
    return {
      x: Math.cos(a) * r - DRIFT_DIR[0] * 0.6,
      z: Math.sin(a) * r - DRIFT_DIR[1] * 0.6,
      radius,
      // The wider ones are the stronger, as in real ones.
      lift: LIFT * (0.55 + 0.45 * (radius - RADIUS[0]) / (RADIUS[1] - RADIUS[0])),
      age: 0,
      life: between(LIFE),
      specks,
      wisps: spread(WISPS, (share) => ({ angle: Math.random() * Math.PI * 2, out: 0.15 + 0.75 * Math.sqrt(Math.random()), height: share })),
      hawks: spread(HAWKS, (share) => ({ angle: angled + share * Math.PI * 2, out: 0.45 + 0.15 * Math.random(), round: share })),
      turn: Math.random() < 0.5 ? 1 : -1,
      roll: Math.random(),
      birds: 0,
    };
  }
}
