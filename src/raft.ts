// Winter storm's and Reedbed's prey: birds on the water, harried by a white-tailed
// eagle, or a marsh harrier over its pools
// (docs/chapters.md). Eiders and coots dive as it closes, and each dive tires
// them, until one can no longer get under in time. Worked out here, not by the
// flock's rules.
// Positions are in world units, at the hare hunt's scale (330 m to one).

type Vec3 = [number, number, number];

export interface Waters {
  birds: number; // on the water, together
  wide: number; // how far from their middle they spread
  nerve: number; // how near the eagle is when one dives
  dives: number; // how many in a row tire a bird out
  drakes?: number; // of eiders, the share that are drakes, 0 to 1
  shore?: [number, number]; // in the marsh: how far out from the reeds they start, least and most
}

interface Swimmer {
  x: number;
  z: number;
  heading: number;
  under: number; // seconds left under water
  spent: number; // 0 fresh, 1 too tired to dive
  breath: number; // seconds till it can dive again
  turn: number; // seconds till it changes its way
}

const DIVE: [number, number] = [3, 1.2]; // seconds under, fresh and tired
const BREATH: [number, number] = [0.5, 2.2]; // on the surface before it can dive again, fresh and tired
const GOES: [number, number] = [0.008, 0.025]; // how far off it comes up
const RESTS = 1 / 270; // of its tiredness got back, a second
const PADDLES = 0.0012; // world units a second on the surface
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Splash { x: number; z: number }

export class Raft {
  readonly swimmers: Swimmer[];
  splashes: Splash[] = [];
  private middle: [number, number];
  private message = '';
  dived = 0; // dives made, for the texts

  /** `wet` says where there is water, if not everywhere. */
  constructor(readonly waters: Waters, at: [number, number], private readonly wet: (x: number, z: number) => boolean = () => true) {
    this.middle = at;
    this.swimmers = Array.from({ length: waters.birds }, () => {
      let a = 0;
      let [x, z] = at;
      for (let k = 0; k < 30; k++) {
        a = Math.random() * Math.PI * 2;
        const out = waters.wide * Math.sqrt(Math.random());
        const [px, pz] = [at[0] + Math.cos(a) * out, at[1] + Math.sin(a) * out];
        if (!wet(px, pz)) continue;
        [x, z] = [px, pz];
        break;
      }
      return { x, z, heading: a, under: 0, spent: 0, breath: 0, turn: 0 };
    });
  }

  /** `eagle` and `vel` in world units, its height over the water as y. */
  step(dt: number, eagle: Vec3, vel: Vec3, watching: boolean): void {
    this.splashes = []; // those of this step only
    for (const s of this.swimmers) {
      const rel: Vec3 = [s.x - eagle[0], -eagle[1], s.z - eagle[2]];
      const close = Math.hypot(...rel);
      const comes = vel[0] * rel[0] + vel[1] * rel[1] + vel[2] * rel[2] > 0;
      s.spent = Math.max(s.spent - RESTS * dt, 0);
      if (s.under > 0) {
        s.under -= dt;
        if (s.under <= 0) {
          s.breath = mix(...BREATH, Math.min(s.spent, 1));
          this.splashes.push({ x: s.x, z: s.z });
        }
        continue;
      }
      s.breath -= dt;
      const nerve = this.waters.nerve * mix(0.8, 1.2, Math.random());
      if (watching && comes && close < nerve && s.breath <= 0 && s.spent < 1) {
        this.splashes.push({ x: s.x, z: s.z });
        s.under = mix(...DIVE, s.spent);
        s.spent += 1 / this.waters.dives;
        // (At the reeds it comes up another way, or, hemmed in, nearly where it went down.)
        for (let k = 0; k < 12; k++) {
          const way = Math.atan2(rel[2], rel[0]) + (Math.random() - 0.5) * (2.5 + k * 0.4);
          const far = mix(...GOES, Math.random()) * (1 - 0.6 * Math.min(s.spent, 1)) * (1 - k * 0.07);
          const [px, pz] = [s.x + Math.cos(way) * far, s.z + Math.sin(way) * far];
          if (!this.wet(px, pz)) continue;
          [s.x, s.z, s.heading] = [px, pz, way];
          break;
        }
        this.dived++;
        if (s.spent >= 1 && this.waters.birds === 1) this.message = 'It is worn out!';
        continue;
      }
      // Paddling about, back toward the others if it has strayed.
      s.turn -= dt;
      if (s.turn <= 0) {
        const [mx, mz] = this.middle;
        const strayed = Math.hypot(s.x - mx, s.z - mz) > this.waters.wide;
        s.heading = strayed ? Math.atan2(mz - s.z, mx - s.x) : s.heading + (Math.random() - 0.5) * 2;
        s.turn = 1 + Math.random() * 3;
      }
      const paddled = PADDLES * (1 - 0.6 * Math.min(s.spent, 1)) * dt;
      const [px, pz] = [s.x + Math.cos(s.heading) * paddled, s.z + Math.sin(s.heading) * paddled];
      if (this.wet(px, pz)) [s.x, s.z] = [px, pz];
      else {
        s.heading += 2 + Math.random() * 2; // (the reeds: about)
        s.turn = 1 + Math.random() * 2;
      }
    }
  }

  /** Where the birds are, to point the way to them. */
  get centre(): [number, number] {
    const n = this.swimmers.length;
    return [this.swimmers.reduce((sum, s) => sum + s.x, 0) / n, this.swimmers.reduce((sum, s) => sum + s.z, 0) / n];
  }

  say(): string {
    const m = this.message;
    this.message = '';
    return m;
  }
}
