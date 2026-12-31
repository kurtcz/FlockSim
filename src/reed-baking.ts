// The reeds' pictures, for the marsh (marsh.wgsl): a stand of common reed seen from the side, in leaf and
// as winter leaves it, one of narrow reedmace, and reeds from straight above. Drawn here, leaf by leaf, to the
// shapes and sizes of photographs (see docs/new-landscape.md): straight thin stems, leaves that leave them on
// both sides, all blown to the lee, rising a little and then hanging to a fine tip; plumes nodding the same way.
// Every picture closes up on itself from side to side (those from above, both ways).
export const REED_WIDE = 1024;
export const REED_TALL = 512;
export const REED_LAYERS = 5; // reed; reed in winter; reedmace; reed from above; that in winter
export const REED_METRES = 6; // how much of the stand one picture is across; 3 m tall
const FINER = 2;
const [W, H] = [REED_WIDE * FINER, REED_TALL * FINER];
const PER = W / REED_METRES; // points to a metre

function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// What a point shows: how light (0 to 1), how far it is plume rather than leaf, how far straw, and whether anything is there.
class Sheet {
  readonly to = new Float32Array(W * H * 4);
  private readonly round: boolean;
  constructor(round: boolean) {
    this.round = round;
  }

  dot(x: number, y: number, light: number, plume: number, straw: number): void {
    let j = Math.floor(y);
    if (this.round) j = ((j % H) + H) % H;
    else if (j < 0 || j >= H) return;
    const i = ((Math.floor(x) % W) + W) % W;
    this.to.set([light, plume, straw, 1], (j * W + i) * 4);
  }

  // A strip along a path of points in metres, `wide(s)` across at s of its length, 0 to 1; lighter on one side of its rib.
  strip(path: [number, number][], wide: (s: number) => number, light: number, plume: number, straw: number, rib = 0.12): void {
    for (let k = 0; k + 1 < path.length; k++) {
      const [[ax, ay], [bx, by]] = [path[k], path[k + 1]];
      const long = Math.hypot(bx - ax, by - ay) || 1e-6;
      const [nx, ny] = [-(by - ay) / long, (bx - ax) / long];
      const steps = Math.ceil(long * PER * 1.6);
      for (let n = 0; n <= steps; n++) {
        const f = n / steps;
        const w = Math.max(wide((k + f) / (path.length - 1)) / 2, 0.35 / PER);
        const across = Math.ceil(w * PER * 1.6);
        for (let m = -across; m <= across; m++) {
          const o = (m / Math.max(across, 1)) * w;
          this.dot((ax + (bx - ax) * f + nx * o) * PER, (ay + (by - ay) * f + ny * o) * PER, light + (o > 0 ? rib : -rib), plume, straw);
        }
      }
    }
  }
}

// A leaf from (x, y), `long` metres, setting out at `up` radians over the level, to the side `side`, and hanging over by `droop`.
function leaf(sheet: Sheet, x: number, y: number, long: number, wide: number, up: number, side: number, droop: number, light: number, straw: number): void {
  const path: [number, number][] = [[x, y]];
  let way = up;
  const n = 9;
  for (let k = 0; k < n; k++) {
    x += (side * Math.cos(way) * long) / n;
    y += (Math.sin(way) * long) / n;
    path.push([x, y]);
    way -= (droop * (0.4 + 1.2 * (k / n))) / n;
  }
  // (Broadest a quarter of the way out, then narrowing evenly to a point.)
  sheet.strip(path, (s) => wide * Math.min(0.45 + 2.6 * s, 1) * Math.pow(1 - s, 0.75), light, 0, straw);
}

// A plume: a nodding stalk with fine branches that all hang to the lee.
function plume(sheet: Sheet, rnd: () => number, x: number, y: number, long: number, lean: number, light: number, open: number): void {
  let way = Math.PI / 2 - lean;
  const n = 26;
  for (let k = 0; k < n; k++) {
    const s = k / n;
    x += (Math.cos(way) * long) / n;
    y += (Math.sin(way) * long) / n;
    way -= (0.5 + 1.1 * s) / n;
    const reach = open * long * 0.42 * Math.sin(Math.PI * Math.min(0.12 + 0.88 * s, 1)) * (0.7 + 0.6 * rnd());
    for (const side of [1, -0.45]) {
      const [ex, ey] = [x + side * reach * (0.6 + 0.4 * rnd()), y + reach * (0.35 - 0.8 * rnd() * (side > 0 ? 1 : 0.3))];
      const tone = light + 0.3 * (rnd() - 0.5);
      sheet.strip([[x, y], [(x + ex) / 2, (y + ey) / 2 + 0.12 * reach], [ex, ey - 0.12 * reach]], (t) => 0.011 * (1 - 0.6 * t), tone, 1, 0, 0.08);
    }
  }
}

function reeds(winter: boolean): Sheet {
  const [sheet, rnd] = [new Sheet(false), dice(winter ? 411 : 405)];
  const many = winter ? 210 : 150;
  for (let k = 0; k < many; k++) {
    // (The hindmost first: those are the darker.)
    const near = k / many;
    const x0 = rnd() * REED_METRES;
    const tall = 3 * (0.6 + 0.3 * rnd() + 0.06 * near);
    const lean = 0.03 + 0.07 * rnd() + (winter ? 0.14 * rnd() * rnd() : 0);
    const light = 0.36 + 0.24 * near + 0.16 * (rnd() - 0.5);
    const at = (s: number): [number, number] => [x0 + lean * tall * s * s, tall * s];
    const dead = winter || rnd() < 0.1;
    sheet.strip([0, 0.25, 0.5, 0.75, 1].map(at), (s) => 0.011 - 0.006 * s, light + (dead ? 0.1 : -0.02), 0, dead ? 1 : 0.35, 0.1);
    if (!dead || winter) {
      const leaves = winter ? 3 : 13;
      for (let n = 0; n < leaves; n++) {
        const s = 0.28 + 0.7 * ((n + 0.7 * rnd()) / leaves);
        const [x, y] = at(s);
        const lee = n % 2 === 0 || rnd() < 0.62; // (most have turned round the stem to the lee)
        const long = (0.3 + 0.28 * rnd()) * (1 - 0.3 * Math.abs(s - 0.65));
        const own = light + 0.28 * (rnd() - 0.5) + 0.12 * s;
        if (winter) leaf(sheet, x, y, long * 0.8, 0.014, 0.2 + 0.4 * rnd(), lee ? 1 : -1, 2.4 + rnd(), own, 1);
        else leaf(sheet, x, y, long, 0.021 + 0.011 * rnd(), lee ? 0.35 + 0.5 * rnd() : 0.8 + 0.4 * rnd(), lee ? 1 : -1, 0.7 + 1.3 * rnd() * (0.6 + 0.6 * (1 - s)), own, s < 0.42 && rnd() < 0.5 ? 0.8 : 0.08 * rnd());
      }
    }
    if (rnd() < (winter ? 0.7 : 0.42)) {
      const [x, y] = at(1);
      plume(sheet, rnd, x, y - 0.03, 0.2 + 0.1 * rnd(), lean + 0.15, 0.42 + 0.22 * near, winter ? 1.15 : 0.95);
    }
  }
  return sheet;
}

function reedmace(): Sheet {
  const [sheet, rnd] = [new Sheet(false), dice(431)];
  for (let k = 0; k < 330; k++) {
    const near = k / 330;
    const x0 = rnd() * REED_METRES;
    const light = 0.34 + 0.26 * near + 0.16 * (rnd() - 0.5);
    const lean = 0.16 * (rnd() - 0.38);
    const tall = 3 * (0.55 + 0.36 * rnd());
    const dead = rnd() < 0.1;
    const fold = rnd() < 0.14 ? 0.5 + 0.3 * rnd() : 2; // (some are broken over)
    const path: [number, number][] = [];
    for (let n = 0; n <= 10; n++) {
      const s = n / 10;
      const bent = Math.max(s - fold, 0);
      path.push([x0 + lean * tall * s * s + bent * 1.6, tall * (s - 1.7 * bent)]);
    }
    sheet.strip(path, (s) => 0.013 * Math.min(4 * (1 - s) + 0.1, 1), light, 0, dead ? 0.9 : 0, 0.13);
    if (rnd() < 0.13) {
      // The brown head, and over it the bare spike.
      const high = 3 * (0.66 + 0.2 * rnd());
      const x = (y: number) => x0 + 0.05 * (y / 3) ** 2;
      sheet.strip([[x0, 0], [x(high * 0.5), high * 0.5], [x(high), high]], () => 0.008, light, 0, 0.3);
      sheet.strip([[x(high), high], [x(high + 0.11), high + 0.11], [x(high + 0.21), high + 0.21]], (s) => 0.026 * Math.min(1, 9 * Math.min(s + 0.05, 1.05 - s)), 0.26, 1, 0.6, 0.06);
      sheet.strip([[x(high + 0.24), high + 0.24], [x(high + 0.38), high + 0.38]], () => 0.009, 0.5, 0.6, 0.8);
    }
  }
  return sheet;
}

// From straight above: leaves over leaves, most of them down the wind, and the plumes lying across them.
function above(winter: boolean): Sheet {
  const [sheet, rnd] = [new Sheet(true), dice(winter ? 463 : 457)];
  const many = winter ? 900 : 2100;
  for (let k = 0; k < many; k++) {
    const near = k / many;
    let [x, y] = [rnd() * REED_METRES, rnd() * 3];
    const way = (rnd() + rnd() + rnd() - 1.5) * 1.5 + (rnd() < 0.2 ? Math.PI : 0);
    const long = (0.2 + 0.28 * rnd()) * (winter ? 0.7 : 1);
    const bend = 0.7 * (rnd() - 0.5);
    const path: [number, number][] = [];
    for (let n = 0; n <= 6; n++) {
      path.push([x, y]);
      x += (Math.cos(way + bend * (n / 6)) * long) / 6;
      y += (Math.sin(way + bend * (n / 6)) * long) / 6;
    }
    const wide = winter ? 0.012 : 0.02 + 0.01 * rnd();
    sheet.strip(path, (s) => wide * Math.min(0.45 + 2.6 * s, 1) * Math.pow(1 - s, 0.75), 0.3 + 0.34 * near + 0.22 * (rnd() - 0.5), 0, winter ? 1 : 0.1 * rnd());
    if (k % (winter ? 5 : 16) === 0) plume(sheet, rnd, rnd() * REED_METRES, rnd() * 3, 0.17 + 0.08 * rnd(), Math.PI / 2 - 0.5 * (rnd() - 0.5), 0.42 + 0.2 * near, 0.8);
  }
  return sheet;
}

// The pictures as the texture takes them, all layers one after another to each of its levels, the finest first. In
// the side views the first row is the foot of the stand. Red: how light; green: plume; blue: straw; alpha: how much is covered.
export function bakedReeds(): Uint8Array<ArrayBuffer>[] {
  const sheets = [reeds(false), reeds(true), reedmace(), above(false), above(true)];
  const levels: Uint8Array<ArrayBuffer>[] = [];
  let [w, h] = [W, H];
  let now = sheets.map(({ to }) => to); // (each point's numbers times how much is covered)
  while (h > 2) {
    const [a, b] = [w / 2, h / 2];
    now = now.map((from) => {
      const half = new Float32Array(a * b * 4);
      for (let j = 0; j < b; j++) {
        for (let i = 0; i < a; i++) {
          for (let c = 0; c < 4; c++) {
            const k = (j * 2 * w + i * 2) * 4 + c;
            half[(j * a + i) * 4 + c] = 0.25 * (from[k] + from[k + 4] + from[k + w * 4] + from[k + w * 4 + 4]);
          }
        }
      }
      return half;
    });
    [w, h] = [a, b];
    const out = new Uint8Array(w * h * 4 * now.length);
    now.forEach((from, layer) => {
      // (Where nothing is, the picture's own mean, or its edges would be dark.)
      const mean = [0, 0, 0, 1e-6];
      for (let k = 0; k < from.length; k++) mean[k & 3] += from[k];
      for (let k = 0; k < from.length; k += 4) {
        const a_ = from[k + 3];
        for (let c = 0; c < 3; c++) out[layer * w * h * 4 + k + c] = 255 * Math.min((from[k + c] + 0.02 * (mean[c] / mean[3])) / (a_ + 0.02), 1);
        out[layer * w * h * 4 + k + 3] = 255 * a_;
      }
    });
    levels.push(out);
  }
  return levels;
}

// The wood's crowns from above, 16 by 16 of them, closing up on itself both ways. Red: how high (0 between crowns);
// green: a number of the crown's own; blue and alpha: which way its side slopes (0.5: not at all).
export const CROWNS_SIDE = 512;
export function bakedCrowns(): Uint8Array<ArrayBuffer>[] {
  const n = CROWNS_SIDE;
  const many = 16;
  const rnd = dice(479);
  const trees = Array.from({ length: many * many }, (_, k) => [(k % many) + 0.1 + 0.8 * rnd(), Math.floor(k / many) + 0.1 + 0.8 * rnd(), 0.62 + 0.38 * rnd(), rnd(), 0.62 + 0.3 * rnd()]);
  // (Leafy clumps make each crown lumpy.)
  const lumps = trees.map(() => Array.from({ length: 9 }, () => [(rnd() - 0.5) * 1.1, (rnd() - 0.5) * 1.1, 0.16 + 0.16 * rnd()]));
  const high = new Float32Array(n * n);
  const own = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, y] = [((i + 0.5) / n) * many, ((j + 0.5) / n) * many];
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const t = ((Math.floor(y) + b + many) % many) * many + ((Math.floor(x) + a + many) % many);
          const [tx, ty, tall, chance, wide] = trees[t];
          let [dx, dy] = [x - tx, y - ty];
          dx -= Math.round(dx / many) * many;
          dy -= Math.round(dy / many) * many;
          const r = Math.hypot(dx, dy) / wide;
          if (r >= 1) continue;
          let up = tall * Math.sqrt(1 - r * r) * 0.86;
          for (const [lx, ly, lw] of lumps[t]) {
            const l = Math.hypot(dx - lx, dy - ly) / lw;
            if (l < 1) up += 0.13 * Math.sqrt(1 - l * l) * Math.sqrt(1 - r * r);
          }
          if (up > high[j * n + i]) [high[j * n + i], own[j * n + i]] = [up, chance];
        }
      }
    }
  }
  let side = n;
  let now = new Float32Array(n * n * 4);
  const h = (i: number, j: number) => high[((j + n) % n) * n + ((i + n) % n)];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [dx, dy] = [h(i - 1, j) - h(i + 1, j), h(i, j - 1) - h(i, j + 1)].map((d) => Math.max(Math.min(d * 4, 1), -1));
      now.set([h(i, j), own[j * n + i], 0.5 + 0.5 * dx, 0.5 + 0.5 * dy], (j * n + i) * 4);
    }
  }
  const levels: Uint8Array<ArrayBuffer>[] = [];
  for (; ;) {
    levels.push(Uint8Array.from(now, (v) => 255 * Math.min(v, 1)));
    if (side === 1) return levels;
    const half = new Float32Array((side / 2) ** 2 * 4);
    for (let j = 0; j < side / 2; j++) {
      for (let i = 0; i < side / 2; i++) {
        for (let c = 0; c < 4; c++) {
          const k = (j * 2 * side + i * 2) * 4 + c;
          half[(j * (side / 2) + i) * 4 + c] = 0.25 * (now[k] + now[k + 4] + now[k + side * 4] + now[k + side * 4 + 4]);
        }
      }
    }
    side /= 2;
    now = half;
  }
}
