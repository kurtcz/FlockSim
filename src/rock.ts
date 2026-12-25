// The mountains' rock, as a picture that repeats without a seam, in two
// layers: a cliff face, y up it, with its beds standing out as ledges and
// joints splitting them into blocks; and loose stones, seen from above.
//
// Each pixel holds how the surface slopes along x and y (0.5 level), how much
// it stands out of what lies round it (0 deep in a crack, 0.5 level) and how
// pale it is. Read by rock_at in birds.wgsl.

export const ROCK_SIDE = 512;
export const ROCK_LAYERS = 2;
export const ROCK_LEVELS = 8; // mip levels

function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrap = (i: number, n: number): number => ((i % n) + n) % n;

// Value noise with `nx` by `ny` cells over the picture.
function noise(x: number, y: number, nx: number, ny: number, salt: number): number {
  const px = x * nx;
  const py = y * ny;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = wrap(ix, nx);
  const x1 = wrap(ix + 1, nx);
  const y0 = wrap(iy, ny);
  const y1 = wrap(iy + 1, ny);
  const a = hash(x0, y0, salt);
  const b = hash(x0, y1, salt);
  return (a + (hash(x1, y0, salt) - a) * u) * (1 - v) + (b + (hash(x1, y1, salt) - b) * u) * v;
}

// The nearest of the points scattered one to a cell: how far it is short of
// the border with the next nearest, in cells, and which it is, 0 to 1.
const near = { edge: 0, id: 0 };
function blocks(x: number, y: number, nx: number, ny: number, salt: number): typeof near {
  const px = x * nx;
  const py = y * ny;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let first = 9;
  let second = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(ix + i, nx);
      const cy = wrap(iy + j, ny);
      const dx = ix + i + 0.15 + 0.7 * hash(cx, cy, salt) - px;
      const dy = iy + j + 0.15 + 0.7 * hash(cx, cy, salt + 1) - py;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < first) {
        second = first;
        first = d;
        near.id = hash(cx, cy, salt + 2);
      } else if (d < second) second = d;
    }
  }
  near.edge = second - first;
  return near;
}

const BEDS = 9; // up the cliff

// The cliff's height out of the face, and how pale it is there.
function cliff(x: number, y: number, out: Float32Array, tone: Float32Array, at: number): void {
  const big = noise(x, y, 4, 3, 1);
  const mid = noise(x, y, 11, 7, 2);
  const fine = noise(x, y, 29, 21, 3);
  // The beds, not level, thick and thin: a sheer front, broken here and there, then a ledge.
  const up = y * BEDS + 1.9 * (big - 0.5) + 0.8 * (mid - 0.5) + 0.35 * (fine - 0.5) + 0.42 * Math.sin(2 * Math.PI * (2 * y + 0.2 * mid));
  const bed = Math.floor(up);
  const f = up - bed;
  const n = wrap(bed, BEDS);
  const strong = hash(n, 7, 4) * (0.35 + 1.3 * noise(x, y, 6, 5, 6)); // how far a bed stands out
  const h0 = f < 0.72 ? 1 - 0.3 * (f / 0.72) : 0.7 * (1 - (f - 0.72) / 0.28);
  // Joints, mostly upright, broken off and not equally deep: buttresses and slots between them.
  const bend = 0.09 * (mid - 0.5) + 0.03 * (fine - 0.5);
  const b = blocks(x + bend, y + bend, 13, 4, 5);
  const deep = Math.max(noise(x, y, 9, 8, 8) * 1.7 - 0.6, 0);
  const crack = Math.max(1 - b.edge / 0.16, 0) * deep;
  // Upright flutes and the grain of the broken stone.
  const flute = 1 - Math.abs(2 * noise(x + 0.6 * bend, y, 43, 9, 9) - 1);
  const grain = 1 - Math.abs(2 * noise(x, y, 71, 47, 12) - 1);
  const dust = noise(x, y, 173, 131, 13);
  const h = 0.95 * strong * h0 + 0.55 * (b.id - 0.5) + 1.1 * (big - 0.5) + 0.7 * (mid - 0.5) + 0.35 * fine + 0.24 * flute + 0.2 * grain + 0.09 * dust - 0.6 * crack;
  out[at] = h * 0.019;
  // Stained down the face, the beds of slightly different stone.
  const stain = noise(x + 0.4 * bend, y, 37, 3, 14);
  tone[at] = 0.5 + 0.2 * (b.id - 0.5) + 0.24 * (hash(n, 3, 15) - 0.5) + 0.34 * (stain - 0.5) + 0.2 * (grain - 0.5) - 0.15 * crack;
}

// Loose stones, large ones lying among small.
function stones(x: number, y: number, out: Float32Array, tone: Float32Array, at: number): void {
  let h = 0;
  let pale = 0.3;
  for (let o = 0; o < 3; o++) {
    const n = [11, 27, 61][o];
    const s = blocks(x + 0.013 * noise(x, y, 40, 40, 30 + o), y, n, n, 20 + 3 * o);
    const lies = o === 2 || s.id < 0.5; // whether there is a stone here at all
    if (!lies) continue;
    const pick = o === 2 ? s.id : s.id * 2;
    const top = (Math.min(s.edge / 0.35, 1) ** 0.6 * (0.7 + 0.6 * pick)) / n;
    if (top > h) {
      h = top;
      pale = 0.3 + 0.45 * pick;
    }
  }
  out[at] = h * 0.55 + 0.0012 * noise(x, y, 150, 150, 40);
  tone[at] = pale + 0.12 * (noise(x, y, 90, 90, 41) - 0.5);
}

const byte = (v: number): number => Math.round(Math.min(Math.max(v, 0), 1) * 255);

// The rock's mip levels, layer by layer.
export function bakeRock(): Uint8Array<ArrayBuffer>[][] {
  const N = ROCK_SIDE;
  return [cliff, stones].map((shape, layer) => {
    const h = new Float32Array(N * N);
    const tone = new Float32Array(N * N);
    for (let y = 0, i = 0; y < N; y++) {
      for (let x = 0; x < N; x++, i++) shape((x + 0.5) / N, (y + 0.5) / N, h, tone, i);
    }
    const first = new Uint8Array(N * N * 4);
    // What lies round a pixel: eight others, a few pixels off.
    const R = layer ? 7 : 9;
    for (let y = 0, i = 0; y < N; y++) {
      const row = (dy: number): number => ((y + dy) & (N - 1)) * N;
      const [m, u, d, uu, dd] = [row(0), row(1), row(-1), row(R), row(-R)];
      for (let x = 0; x < N; x++, i++) {
        const r = (x + 1) & (N - 1);
        const l = (x - 1) & (N - 1);
        const rr = (x + R) & (N - 1);
        const ll = (x - R) & (N - 1);
        const round = (h[m + rr] + h[m + ll] + h[uu + x] + h[dd + x] + h[uu + rr] + h[uu + ll] + h[dd + rr] + h[dd + ll]) / 8;
        const o = i * 4;
        // (The slopes are held to 1 either way.)
        first[o] = byte(0.5 + ((h[m + r] - h[m + l]) * N) / 8);
        first[o + 1] = byte(0.5 + ((h[u + x] - h[d + x]) * N) / 8);
        first[o + 2] = byte(0.5 + (h[i] - round) * (layer ? 14 : 22));
        first[o + 3] = byte(tone[i]);
      }
    }
    const levels = [first];
    for (let side = N >> 1; levels.length < ROCK_LEVELS; side >>= 1) {
      const from = levels[levels.length - 1];
      const to = new Uint8Array(side * side * 4);
      const wide = side * 2;
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          const a = (y * 2 * wide + x * 2) * 4;
          const b = a + wide * 4;
          for (let c = 0; c < 4; c++) to[(y * side + x) * 4 + c] = (from[a + c] + from[a + 4 + c] + from[b + c] + from[b + 4 + c] + 2) >> 2;
        }
      }
      levels.push(to);
    }
    return levels;
  });
}
