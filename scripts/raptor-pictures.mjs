// Draws the pictures on the buttons of most birds of prey (picture, in
// src/raptors.ts): each kind's own solid (raptor-mesh.ts), posed its own way so
// that close relatives can be told apart, and its outline traced. The hawk's and
// the falcon's are drawn by hand and left alone.
// Run from the repo root:  node scripts/raptor-pictures.mjs
import fs from 'node:fs';
const root = new URL('..', import.meta.url);
const M = await import(new URL('src/raptor-mesh.ts', root));
const common = fs.readFileSync(new URL('src/shaders/common.wgsl', root), 'utf8');
const num = (n) => Number(common.match(new RegExp(`const ${n} = ([-\\d.]+)`))[1]);
const LEG_BACK = num('LEG_BACK'), LEG_FORWARD = num('LEG_FORWARD');
const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const rad = Math.PI / 180;

// A port of hawk_vertex's posing (birds.wgsl): a still of a wing, not a beat.
function pose(mesh, s, p) {
  const { angle = 0.03, tip = 0, arch = 0, tuck = 0, drawn = 0, strike = 0, sweep: sw = 0, close = 0 } = p;
  const brake = strike, out = [];
  for (let i = 0; i < mesh.length; i += 8) {
    let [x, y, z, at] = mesh.subarray(i, i + 4);
    const piece = Math.round(mesh[i + 7]) % 5, left = y >= 0 ? 1 : -1;
    if (piece === 4) {
      const lo = ss(0, 0.45, strike), [hx, hz] = s.leg.hip;
      if (at < 0) { x = mix(x, hx, lo); z = mix(z, hz + 0.03, lo); }
      else {
        const a = mix(-LEG_BACK, LEG_FORWARD, ss(0, 1, strike)), lx = x * lo, lz = z * lo;
        x = hx + lx * Math.cos(a) - lz * Math.sin(a); z = hz + lx * Math.sin(a) + lz * Math.cos(a);
      }
    }
    const closing = mix(0.15, s.tailClose, ss(0, 0.8, at)) * (1 - (1 - Math.max(tuck, close)) ** 2.5);
    const outFrom = Math.abs(y) * (piece === 3 ? (1 - closing) * (1 + 0.3 * brake) : 1);
    const beats = piece === 1 || piece === 2 ? 1 : 0;
    const fromRoot = Math.max(outFrom - s.wingRoot, 0) * beats;
    const swing = 1.64 * tuck * beats * ss(0, 0.2, fromRoot);
    const span = fromRoot * (1 - 0.12 * tuck);
    const chord = (x - 0.08) * (1 - 0.65 * tuck * beats);
    const reach = chord * Math.sin(swing) + span * Math.cos(swing);
    const a = mix(angle + tip * ss(0.2, 1.4, outFrom), 0.85 * (0.85 + 0.25 * ss(0.4, 1.2, outFrom)), brake);
    const u = fromRoot / 1.25, arched = 4 * arch * beats * (1 - tuck) * (1 - brake);
    const turn = (a + Math.atan(arched * (1 - 2 * u) / 1.25)) * ss(0, 0.08, fromRoot);
    const hand = Math.max(fromRoot - 0.4, 0) * drawn * (1 - tuck);
    const d = reach - hand * 0.2;
    const along = (beats ? Math.min(outFrom, s.wingRoot) : outFrom) + d * Math.cos(a) - z * Math.sin(turn);
    let h = d * Math.sin(a) + arched * u * (1 - u) + z * Math.cos(turn);
    const X = (beats ? 0.08 + chord * Math.cos(swing) - span * Math.sin(swing) : x) + fromRoot * (sw + 0.3 * brake) - hand * 0.35;
    if (piece === 3 || piece === 0) h -= Math.max(-(x + 0.2), 0) * 0.35 * brake;
    const pi = 0.8 * brake;
    out.push([X * Math.cos(pi) - h * Math.sin(pi), left * along, X * Math.sin(pi) + h * Math.cos(pi)]);
  }
  return out;
}

// Seen from `elev` above (90: straight down; below 0, from beneath), the bird
// turned `yaw` (0: head to the right), rolled `bank`; then turned `tilt` on the page.
function view(pts, { elev = 90, yaw = 90, bank = 0, tilt = 0 }) {
  const e = elev * rad, w = yaw * rad, b = bank * rad, t = tilt * rad;
  return pts.map(([x, y, z]) => {
    [y, z] = [y * Math.cos(b) - z * Math.sin(b), y * Math.sin(b) + z * Math.cos(b)];
    const fx = x * Math.cos(w) - y * Math.sin(w), depth = x * Math.sin(w) + y * Math.cos(w);
    const sx = fx, sy = -(z * Math.cos(e) + depth * Math.sin(e));
    return [sx * Math.cos(t) - sy * Math.sin(t), sx * Math.sin(t) + sy * Math.cos(t)];
  });
}

// The outline of the triangles as they cover a fine grid, as an SVG path that
// fits a box of 100 by 92 (from y -2), its corners thinned.
const GRID = 900; // pixels to the longer side
const SLACK = 1.3; // pixels a thinned outline may stray
function outline(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), W = Math.max(...xs) - x0, H = Math.max(...ys) - y0;
  const k = GRID / Math.max(W, H);
  const cols = Math.ceil(W * k) + 3, rows = Math.ceil(H * k) + 3;
  const filled = new Uint8Array(cols * rows);
  const at = (p) => [(p[0] - x0) * k + 1, (p[1] - y0) * k + 1];
  for (let i = 0; i + 2 < pts.length; i += 3) {
    const [a, b, c] = [at(pts[i]), at(pts[i + 1]), at(pts[i + 2])];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) continue;
    const side = (p, q, x, y) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) * Math.sign(area);
    for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) {
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
        if (side(a, b, x + 0.5, y + 0.5) >= 0 && side(b, c, x + 0.5, y + 0.5) >= 0 && side(c, a, x + 0.5, y + 0.5) >= 0) filled[y * cols + x] = 1;
      }
    }
  }
  // The edges between covered and bare pixels, each with the covered one on the
  // same hand, joined into loops.
  const from = new Map();
  const edge = (ax, ay, bx, by) => {
    const key = `${ax},${ay}`;
    if (!from.has(key)) from.set(key, []);
    from.get(key).push([bx, by]);
  };
  const full = (x, y) => filled[y * cols + x] === 1;
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (!full(x, y)) continue;
      if (!full(x, y - 1)) edge(x, y, x + 1, y);
      if (!full(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (!full(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
      if (!full(x - 1, y)) edge(x, y + 1, x, y);
    }
  }
  const thin = (line) => {
    const [a, b] = [line[0], line[line.length - 1]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let far = 0, most = 0;
    for (let i = 1; i < line.length - 1; i++) {
      const [x, y] = line[i];
      const off = length ? Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / length : Math.hypot(x - a[0], y - a[1]);
      if (off > most) [far, most] = [i, off];
    }
    return most > SLACK ? [...thin(line.slice(0, far + 1)).slice(0, -1), ...thin(line.slice(far))] : [a, b];
  };
  const scale = Math.min(96 / W, 84 / H) / k;
  const place = ([x, y]) => `${(50 + (x - 1 - (W * k) / 2) * scale).toFixed(1)} ${(44 + (y - 1 - (H * k) / 2) * scale).toFixed(1)}`;
  let d = '';
  for (const [key, ends] of from) {
    while (ends.length) {
      const loop = [key.split(',').map(Number)];
      let next = ends.pop();
      while (next) {
        loop.push(next);
        next = from.get(`${next[0]},${next[1]}`)?.pop();
      }
      if (loop.length < 40) continue; // a speck
      const half = loop.length >> 1;
      const corners = [...thin(loop.slice(0, half + 1)).slice(0, -1), ...thin(loop.slice(half)).slice(0, -1)];
      d += `M${corners.map(place).join('L')}z`;
    }
  }
  return d;
}

// [its id, how it is shown, its Shape, how it is posed, how it is seen]
const PICTURES = [
  // As the game has it striking, braking with its feet forward.
  ['hawk', 'Charging, its broad wings thrown up and its talons reaching ahead.', M.HAWK,
    { strike: 1 }, { elev: 0, yaw: 55, tilt: 15, bank: -10 }],
  // As the game has it in a dive, its wings folded 0.45 of the way: its glide
  // of -2 degrees turned toward 0.18, its hands drawn back 0.9, its tail 0.2
  // closed (the falcon's figures in raptors.ts).
  ['falcon', 'In a dive, its pointed wings folded back.', M.FALCON,
    { tuck: 0.45, angle: mix(-2 * rad, 0.18, 0.45), arch: M.FALCON.wingArch, drawn: 0.9, close: 0.2 }, { elev: -50, yaw: 25, bank: 25, tilt: 40 }],
  ['goshawk', 'Banking, seen from beneath.', M.GOSHAWK, { angle: 0.08 }, { elev: -62, yaw: 60, tilt: -15 }],
  ['hobby', 'Half stooping, its wings swept back like scythes.', M.HOBBY, { tuck: 0.3, drawn: 0.6 }, { tilt: 40 }],
  ['merlin', 'At the top of its up-stroke.', M.MERLIN, { angle: 0.75, tip: 0.25 }, { elev: 14, yaw: 40 }],
  ['sparrowhawk', 'Dashing, its wings half closed.', M.SPARROWHAWK, { tuck: 0.16, drawn: 0.5 }, { tilt: -32 }],
  ['eagle', 'Soaring, seen nearly head on, its wings raised in a V.', M.EAGLE, { angle: 0.24, tip: 0.12 }, { elev: 12, yaw: 115 }],
  ['seaeagle', 'Gliding, seen from above.', M.SEA_EAGLE, { angle: 0.02 }, { tilt: 26 }],
  ['bald', 'Striking, its talons reaching out.', M.BALD_EAGLE, { strike: 1 }, { elev: 14, yaw: 8 }],
  ['gyrfalcon', 'On a down-stroke, seen level from the side.', M.GYRFALCON, { angle: -0.5, tip: -0.3, sweep: -0.2 }, { elev: 0, yaw: 12 }],
  ['saker', 'Banking hard.', M.SAKER, { angle: 0.05 }, { elev: 68, yaw: 128, bank: 34, tilt: -8 }],
  ['lanner', 'Gliding, its hands drawn back.', M.LANNER, { drawn: 1.5, sweep: -0.2, close: 0.4 }, { tilt: -20 }],
  // (Its mark in the field: an M from beneath, wrists forward and hands back.)
  ['osprey', 'Banking, seen from beneath, its long wings crooked in an M.', M.OSPREY, { angle: 0.1, sweep: 0.45, drawn: 2.4 }, { elev: -75, yaw: 75, tilt: -15 }],
];

const file = new URL('src/raptors.ts', root);
let text = fs.readFileSync(file, 'utf8');
for (const [id, how, shape, posed, seen] of PICTURES) {
  const start = text.indexOf(`id: '${id}',`);
  const old = /(?: {4}\/\/[^\n]*\n)* {4}picture: \{(?:[^\n]*\},\n|\n[\s\S]*?\n {4}\},\n)/g;
  old.lastIndex = start;
  const found = old.exec(text);
  if (start < 0 || !found) throw new Error(`no picture for ${id}`);
  const path = outline(view(pose(M.raptorMesh(shape, 0), shape, posed), seen));
  const made = `    // ${how}\n    picture: { box: '0 -2 100 92', tip: '', path: '${path}' },\n`;
  text = text.slice(0, found.index) + made + text.slice(found.index + found[0].length);
  console.log(id, path.length);
}
fs.writeFileSync(file, text);
