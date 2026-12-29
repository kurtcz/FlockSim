// Bakes the flapping peregrine of Falcon 3D's loading screen into
// falcon3d.html:  node scripts/flap.mjs
// The game's own falcon (FALCON in raptor-mesh.ts) with its wingbeat (hawk_vertex
// in birds.wgsl) at its hardest and its glide, seen from its side and a little below. Run it
// again after a change to either.
import { readFileSync, writeFileSync } from 'node:fs';
import { raptorMesh, FALCON } from '../src/raptor-mesh.ts';

const FRAMES = 60; // to a beat
const TURNING = 24; // frames from beating to gliding, and as many back
const GLIDE = (-2 * Math.PI) / 180; // how far above level it holds its wings, gliding, and how far its hands are
const DRAWN = 0.9; // drawn back then: the falcon's glide and drawn in raptors.ts
const BEGINS = Math.PI - 0.12; // the phase of the beat, going down, at which its wings pass the glide
const PAD = 30; // pixels round the bird, for the room it drifts in
const SIZE = 640; // pixels across the picture the outlines are traced from
const AZIMUTH = -75, ELEVATION = -15; // degrees: from dead ahead, and from level

const mesh = raptorMesh(FALCON, 0), rad = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const stroke = [45 * rad, -62 * rad], root = FALCON.wingRoot;
const raised = (out, wx, wy) => {
  const along = smooth(0.2, 1.4, out), lag = 0.45 * along, beat = wx * Math.cos(lag) - wy * Math.sin(lag);
  return (stroke[1] + (stroke[0] - stroke[1]) * (0.5 + 0.5 * beat)) * (0.65 + 0.35 * along);
};

// Its points at `phase` of the beat, `beating` 1 to 0 gliding.
function pose(phase, beating = 1) {
  const wx = Math.sin(phase), wy = Math.cos(phase), points = [];
  for (let i = 0; i < mesh.length; i += 8) {
    const [x, y, z, at] = [mesh[i], mesh[i + 1], mesh[i + 2], mesh[i + 3]];
    const piece = Math.round(mesh[i + 7]) % 5, left = y >= 0 ? 1 : -1;
    if (piece === 4 && at >= 0) { points.push(null); continue; } // its legs are tucked away
    const closing = (0.15 + (FALCON.tailClose - 0.15) * smooth(0, 0.8, at)) * (1 - 0.8 ** 2.5);
    const out = Math.abs(y) * (piece === 3 ? 1 - closing : 1);
    const beats = piece === 1 || piece === 2;
    const from = beats ? Math.max(out - root, 0) : 0;
    const flap = raised(out, wx, wy), angle = GLIDE + (flap - GLIDE) * beating;
    const t = from / 1.25, arched = beats ? 4 * FALCON.wingArch : 0;
    const bend = ((raised(out + 0.02, wx, wy) - flap) / 0.02) * beating;
    const turn = (angle + Math.atan(from * bend) + Math.atan((arched * (1 - 2 * t)) / 1.25)) * smooth(0, 0.08, from);
    const hand = Math.max(from - 0.4, 0) * (DRAWN + (Math.max(wy, 0) - DRAWN) * beating), drawn = from - hand * 0.2;
    const along = (beats ? Math.min(out, root) : out) + drawn * Math.cos(angle) - z * Math.sin(turn);
    const height = drawn * Math.sin(angle) + arched * t * (1 - t) + z * Math.cos(turn);
    points.push([x - (beats ? from * 0.1 * wy * beating + hand * 0.35 : 0), left * along, height]);
  }
  return points;
}

const a = AZIMUTH * rad, e = ELEVATION * rad;
const eye = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
const right = [-Math.sin(a), Math.cos(a), 0];
const up = [eye[1] * right[2] - eye[2] * right[1], eye[2] * right[0] - eye[0] * right[2], eye[0] * right[1] - eye[1] * right[0]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const flat = (points) => points.map((p) => p && [dot(p, right), -dot(p, up)]);
const turned = 0.87 * 2 * Math.PI; // of the beat, gone through while it turns from one to the other
const list = (n, f) => Array.from({ length: n }, (_, i) => flat(f(i)));
const parts = {
  beat: list(FRAMES, (i) => pose(BEGINS + (2 * Math.PI * i) / FRAMES)),
  stop: list(TURNING, (i) => pose(BEGINS + (turned * i) / TURNING, 1 - smooth(0, TURNING, i))),
  glide: list(1, () => pose(BEGINS, 0)),
  start: list(TURNING, (i) => pose(BEGINS - turned * (1 - i / TURNING), smooth(0, TURNING, i))),
};
const poses = Object.values(parts).flat();

// One box for the whole beat.
const all = poses.flat().filter(Boolean);
const [x0, x1] = all.reduce(([lo, hi], p) => [Math.min(lo, p[0]), Math.max(hi, p[0])], [Infinity, -Infinity]);
const [y0, y1] = all.reduce(([lo, hi], p) => [Math.min(lo, p[1]), Math.max(hi, p[1])], [Infinity, -Infinity]);
const scale = SIZE / Math.max(x1 - x0, y1 - y0);
const width = Math.ceil((x1 - x0) * scale) + 2 * PAD, height = Math.ceil((y1 - y0) * scale) + 2 * PAD;

// Which pixels the bird covers.
function cover(points) {
  const on = new Uint8Array(width * height);
  for (let i = 0; i + 2 < points.length; i += 3) {
    const tri = points.slice(i, i + 3);
    if (tri.includes(null)) continue;
    const c = tri.map(([x, y]) => [(x - x0) * scale + PAD, (y - y0) * scale + PAD]);
    const ys = c.map((p) => p[1]);
    for (let row = Math.ceil(Math.min(...ys) - 0.5); row + 0.5 <= Math.max(...ys); row++) {
      const y = row + 0.5, xs = [];
      for (let k = 0; k < 3; k++) {
        const [p, q] = [c[k], c[(k + 1) % 3]];
        if (p[1] <= y !== q[1] <= y) xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
      }
      if (xs.length === 2) on.fill(1, row * width + Math.round(Math.min(...xs)), row * width + Math.round(Math.max(...xs)));
    }
  }
  return on;
}

// The corners of a line that stays within `slack` of all its points.
function simplify(line, slack) {
  const [p, q] = [line[0], line[line.length - 1]];
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]], length = Math.hypot(dx, dy);
  let far = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const [u, v] = [line[i][0] - p[0], line[i][1] - p[1]];
    const d = length ? Math.abs(u * dy - v * dx) / length : Math.hypot(u, v);
    if (d > far) [far, at] = [d, i];
  }
  if (far <= slack) return [p, q];
  return [...simplify(line.slice(0, at + 1), slack).slice(0, -1), ...simplify(line.slice(at), slack)];
}

// The outlines round the covered pixels, as an SVG path to be filled evenodd.
function outline(on) {
  const covered = (x, y) => x >= 0 && y >= 0 && x < width && y < height && on[y * width + x];
  const edges = new Map(); // from a corner, to those its edges lead to, the bird on their right
  const edge = (x, y, u, v) => edges.set(`${x},${y}`, [...(edges.get(`${x},${y}`) ?? []), [u, v]]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!covered(x, y)) continue;
      if (!covered(x, y - 1)) edge(x, y, x + 1, y);
      if (!covered(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (!covered(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
      if (!covered(x - 1, y)) edge(x, y + 1, x, y);
    }
  }
  let d = '';
  for (const start of edges.keys()) {
    while (edges.get(start)?.length) {
      const loop = [start.split(',').map(Number)];
      let key = start;
      while (edges.get(key)?.length) {
        const next = edges.get(key).pop();
        loop.push(next);
        key = next.join(',');
      }
      if (loop.length < 40) continue; // a speck
      const half = loop.length >> 1;
      const line = [...simplify(loop.slice(0, half + 1), 1.2).slice(0, -1), ...simplify(loop.slice(half), 1.2).slice(0, -1)];
      d += `M${line.map((p) => p.join(' ')).join('L')}Z`;
    }
  }
  return d;
}

const frames = Object.entries(parts).map(([name, list]) =>
  `            ${name}: [\n${list.map((p) => `              '${outline(cover(p))}',`).join('\n')}\n            ],`);
const block = `      <!-- The game's peregrine flapping, seen from its side and a little below: baked by
           scripts/flap.mjs, do not edit. A worker draws it, so that it goes on beating its
           wings while the page's own thread is busy getting ready. -->
      <canvas class="loader-falcon" width="${width}" height="${height}" aria-hidden="true"></canvas>
      <script>
        (() => {
          const draw = (canvas, frames, still) => {
            const BEATS = 2.9; // a second: half a real peregrine's, as in the game
            const FLAPS = 4; // beats in a spell of them
            const TURN = 0.3, GLIDE = 1.5; // seconds to stop or start beating, and held gliding
            const paths = {};
            for (const [name, list] of Object.entries(frames)) paths[name] = list.map((d) => new Path2D(d));
            const spell = FLAPS / BEATS, cycle = spell + TURN + GLIDE + TURN;
            const of = (list, done) => list[Math.min(Math.floor(done * list.length), list.length - 1)];
            const pose = (t) => {
              if (t < spell) return paths.beat[Math.floor(t * BEATS * paths.beat.length) % paths.beat.length];
              if (t < spell + TURN) return of(paths.stop, (t - spell) / TURN);
              if (t < spell + TURN + GLIDE) return paths.glide[0];
              return of(paths.start, (t - spell - TURN - GLIDE) / TURN);
            };
            const g = canvas.getContext('2d');
            g.fillStyle = '#e6e9f0';
            const frame = (now) => {
              // In Chrome the first frame's time can be a little before 0.
              const s = still ? 0 : Math.max(now, 0) / 1000, w = canvas.width, h = canvas.height;
              g.setTransform(1, 0, 0, 1, 0, 0);
              g.clearRect(0, 0, w, h);
              // Air streams by from right to left: its long tail is easily taken for a head, and
              // this shows that it flies to the right.
              for (let i = 0; i < 7; i++) {
                const long = w * (0.22 + 0.05 * (i % 3)), speed = 1.1 + 0.17 * ((i * 3) % 5);
                const x = w - ((s * speed + i * 0.37) % 1) * (w + long), y = h * (0.2 + 0.1 * ((i * 3) % 7));
                g.globalAlpha = 0.3 * Math.sin(Math.PI * Math.min(Math.max((x + long / 2) / w, 0), 1));
                g.fillRect(x, y, long, 4);
              }
              g.globalAlpha = 1;
              // It drifts and tilts a little all the while, so that gliding it is not frozen.
              g.translate(w / 2 + 16 * Math.sin(1.3 * s), h / 2 + 18 * Math.sin(2.1 * s));
              g.rotate(0.07 * Math.sin(1.7 * s + 1));
              g.translate(-w / 2, -h / 2);
              g.fill(pose(s % cycle), 'evenodd');
              if (!still) requestAnimationFrame(frame);
            };
            frame(0);
          };
          const code = \`onmessage = ({ data }) => (\${draw})(data.canvas, data.frames, data.still);\`;
          const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
          const frames = {
${frames.join('\n')}
          };
          const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
          // Draws the falcon on \`canvas\` until the function returned is called.
          const fly = (canvas) => {
            const worker = new Worker(url);
            const off = canvas.transferControlToOffscreen();
            worker.postMessage({ canvas: off, frames, still }, [off]);
            return () => worker.terminate();
          };
          window.loaderFalcon = fly; // for the game's later waits (falcon3d.ts)
          const canvas = document.currentScript.previousElementSibling;
          const stop = fly(canvas);
          // Gone with the loading screen.
          new MutationObserver((_, watch) => {
            if (canvas.isConnected) return;
            stop();
            watch.disconnect();
          }).observe(document.body, { childList: true, subtree: true });
        })();
      </script>
`;
const page = new URL('../falcon3d.html', import.meta.url);
const html = readFileSync(page, 'utf8');
const title = html.indexOf('      <div class="loader-title">');
const from = html.search(/ {6}<!-- (A peregrine from above|The game's peregrine flapping)/);
if (title < 0) throw new Error('No loader title in falcon3d.html');
writeFileSync(page, html.slice(0, from < 0 ? title : from) + block + html.slice(title));
console.log(`${width}×${height}, ${block.length} bytes`);
