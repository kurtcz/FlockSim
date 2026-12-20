// Scenery for Herding's levels: a skyline along the bottom of the 2D sky,
// painted as masks for Flock.setLand. Red marks the far hills, green what
// stands nearer, blue the roost; the GPU colours each from the sky, so they
// only need shapes here. Painted additively on black, a layer's channel holds
// how much of each pixel it covers, soft edges and all.

import type { Obstacle } from './flock';

export type Scene = 'country' | 'town' | 'mill' | 'farm' | 'fair' | 'coast';

export interface Roost {
  x: number; // its middle, as a share of the width
  width: number; // as a share of the width
}

// The same level always gets the same skyline.
const seeded = (seed: number) => {
  let a = seed * 2654435761 + 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const FAR = '#f00';
const NEAR = '#0f0';
const ROOST = '#00f';

export function paintScenery(
  mask: HTMLCanvasElement,
  scene: Scene,
  seed: number,
  roost: Roost | null,
  obstacles: readonly Obstacle[] = [],
): void {
  const g = mask.getContext('2d')!;
  const w = mask.width;
  const h = mask.height;
  const u = h / 2; // pixels to a world unit: the sky is 2 tall
  const rnd = seeded(seed);
  const between = (a: number, b: number) => a + (b - a) * rnd();
  const ground = (x: number) => h - x; // from a height above the bottom to a canvas y

  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';

  // A ridge line: a few waves of random length and phase over a base height.
  const ridge = (base: number, swell: number) => {
    const waves = [0, 1, 2].map((k) => ({ len: between(0.6, 1.4) * u * (1.2 - k * 0.35), phase: between(0, 6.3), size: swell / (k + 1) }));
    return (x: number) => u * base + waves.reduce((s, v) => s + v.size * u * Math.sin(x / v.len + v.phase), 0);
  };
  const fillRidge = (height: (x: number) => number, colour: string) => {
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 4) g.lineTo(x, ground(height(x)));
    g.lineTo(w, h);
    g.fill();
  };

  // The far hills, in the haze.
  // On the coast, the far haze is the sea, flat to the horizon.
  const hills = scene === 'coast' ? () => u * 0.13 : ridge(scene === 'town' ? 0.17 : 0.2, 0.07);
  fillRidge(hills, FAR);

  // Nearer: fields with trees and a church, or a town.
  const fields = ridge(0.06, 0.02);
  fillRidge(fields, NEAR);
  const reeds = roost ? { from: (roost.x - roost.width / 2) * w, to: (roost.x + roost.width / 2) * w } : null;
  const clear = (x: number, half: number) => !reeds || x + half < reeds.from - u * 0.05 || x - half > reeds.to + u * 0.05;

  // Small wind turbines on the far hills, at these fractions across, standing still.
  const farTurbines = (across: number[]) => {
    g.fillStyle = FAR;
    g.strokeStyle = FAR;
    for (const f of across) {
      const tx = f * w;
      const base = ground(hills(tx)) + u * 0.01;
      const tall = between(0.16, 0.22) * u;
      g.fillRect(tx - u * 0.004, base - tall, u * 0.008, tall);
      const turn = between(0, Math.PI * 2);
      g.lineWidth = u * 0.008;
      g.lineCap = 'round';
      for (let b = 0; b < 3; b++) {
        const a = turn + (b * Math.PI * 2) / 3;
        g.beginPath();
        g.moveTo(tx, base - tall);
        g.lineTo(tx + Math.cos(a) * tall * 0.45, base - tall + Math.sin(a) * tall * 0.45);
        g.stroke();
      }
    }
    g.fillStyle = NEAR;
  };

  g.fillStyle = NEAR;
  if (scene === 'country') {
    // A church with a spire, somewhere off the roost.
    let cx = between(0.1, 0.9) * w;
    for (let k = 0; k < 8 && !clear(cx, u * 0.12); k++) cx = between(0.1, 0.9) * w;
    if (clear(cx, u * 0.12)) {
      const base = ground(fields(cx)) + u * 0.01;
      g.fillRect(cx - u * 0.1, base - u * 0.07, u * 0.13, u * 0.07); // the nave
      g.beginPath(); // its roof
      g.moveTo(cx - u * 0.105, base - u * 0.07);
      g.lineTo(cx - u * 0.035, base - u * 0.105);
      g.lineTo(cx + u * 0.035, base - u * 0.07);
      g.fill();
      g.fillRect(cx + u * 0.03, base - u * 0.13, u * 0.045, u * 0.13); // the tower
      g.beginPath(); // the spire
      g.moveTo(cx + u * 0.025, base - u * 0.13);
      g.lineTo(cx + u * 0.0525, base - u * 0.24);
      g.lineTo(cx + u * 0.08, base - u * 0.13);
      g.fill();
    }
    // Trees, alone and in hedgerows.
    const trees = Math.round(w / (u * 0.09));
    for (let k = 0; k < trees; k++) {
      const x = between(0, 1) * w;
      const r = between(0.018, 0.045) * u;
      if (!clear(x, r * 1.5) || rnd() < 0.3) continue;
      const base = ground(fields(x)) + u * 0.005;
      const trunk = r * between(0.8, 1.4);
      g.fillRect(x - r * 0.12, base - trunk, r * 0.24, trunk);
      for (let b = 0; b < 3; b++) {
        g.beginPath();
        g.arc(x + between(-0.5, 0.5) * r, base - trunk - r * between(0.3, 0.9), r * between(0.7, 1), 0, Math.PI * 2);
        g.fill();
      }
    }
  } else if (scene === 'farm') {
    // Open farmland: a farmstead or two with a barn, and hedgerows along the field edges.
    const steads = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < steads; k++) {
      let cx = between(0.1, 0.9) * w;
      for (let t = 0; t < 8 && !clear(cx, u * 0.15); t++) cx = between(0.1, 0.9) * w;
      if (!clear(cx, u * 0.15)) continue;
      const base = ground(fields(cx)) + u * 0.01;
      // The house: a gable end and a chimney.
      g.fillRect(cx - u * 0.04, base - u * 0.05, u * 0.08, u * 0.05);
      g.beginPath();
      g.moveTo(cx - u * 0.045, base - u * 0.05);
      g.lineTo(cx, base - u * 0.085);
      g.lineTo(cx + u * 0.045, base - u * 0.05);
      g.fill();
      g.fillRect(cx + u * 0.02, base - u * 0.09, u * 0.01, u * 0.03);
      // The barn beside it, long and low, with a round-topped silo.
      const bx = cx + u * between(0.06, 0.08);
      g.fillRect(bx, base - u * 0.045, u * 0.12, u * 0.045);
      g.beginPath();
      g.moveTo(bx - u * 0.005, base - u * 0.045);
      g.lineTo(bx + u * 0.03, base - u * 0.07);
      g.lineTo(bx + u * 0.09, base - u * 0.07);
      g.lineTo(bx + u * 0.125, base - u * 0.045);
      g.fill();
      const sx = bx + u * 0.14;
      g.fillRect(sx, base - u * 0.1, u * 0.03, u * 0.1);
      g.beginPath();
      g.arc(sx + u * 0.015, base - u * 0.1, u * 0.015, Math.PI, 0);
      g.fill();
    }
    // Hedgerows: low runs of bushes, with a tree standing up from them here and there.
    let x = between(0, 0.1) * w;
    while (x < w) {
      const run = between(0.2, 0.5) * u;
      for (let b = x; b < x + run && b < w; b += u * 0.012) {
        if (!clear(b, u * 0.02)) continue;
        const base = ground(fields(b)) + u * 0.005;
        g.beginPath();
        g.arc(b, base - u * 0.01, u * between(0.01, 0.016), 0, Math.PI * 2);
        g.fill();
        if (rnd() < 0.04) {
          const r = between(0.025, 0.04) * u;
          g.fillRect(b - r * 0.12, base - r * 1.2, r * 0.24, r * 1.2);
          g.beginPath();
          g.arc(b, base - r * 1.6, r, 0, Math.PI * 2);
          g.fill();
        }
      }
      x += run + between(0.1, 0.3) * u;
    }
    const many = 4 + Math.floor(rnd() * 3);
    farTurbines(Array.from({ length: many }, (_, k) => (k + between(0.2, 0.8)) / many));
  } else if (scene === 'fair') {
    // A balloon festival's field: marquees with pennants on their poles, strung
    // with bunting, and far off, balloons already up, small in the haze.
    const tents: { x: number; top: number }[] = [];
    let x = between(0.02, 0.1) * w;
    while (x < w) {
      const tw = between(0.08, 0.16) * u;
      if (clear(x + tw / 2, tw / 2)) {
        const base = ground(fields(x + tw / 2)) + u * 0.01;
        const wall = between(0.025, 0.035) * u;
        const top = base - wall - tw * between(0.35, 0.5);
        g.fillRect(x, base - wall, tw, wall);
        g.beginPath(); // the roof, peaked over a pole
        g.moveTo(x - u * 0.005, base - wall);
        g.lineTo(x + tw / 2, top);
        g.lineTo(x + tw + u * 0.005, base - wall);
        g.fill();
        g.fillRect(x + tw / 2 - u * 0.002, top - u * 0.03, u * 0.004, u * 0.03); // the pole
        g.beginPath(); // its pennant
        g.moveTo(x + tw / 2, top - u * 0.03);
        g.lineTo(x + tw / 2 + u * 0.025, top - u * 0.022);
        g.lineTo(x + tw / 2, top - u * 0.014);
        g.fill();
        tents.push({ x: x + tw / 2, top: top - u * 0.02 });
      }
      x += tw + between(0.03, 0.25) * u;
    }
    // Bunting from pole to pole, sagging, with little flags hung along it.
    g.strokeStyle = NEAR;
    g.lineWidth = Math.max(1, u * 0.002);
    for (let k = 0; k + 1 < tents.length; k++) {
      const a = tents[k];
      const b = tents[k + 1];
      if (b.x - a.x > u * 0.4) continue;
      const sag = (b.x - a.x) * 0.15;
      const at = (t: number) => [a.x + (b.x - a.x) * t, a.top + (b.top - a.top) * t + sag * 4 * t * (1 - t)];
      g.beginPath();
      for (let t = 0; t <= 1.001; t += 0.05) g.lineTo(at(t)[0], at(t)[1]);
      g.stroke();
      const flags = Math.floor((b.x - a.x) / (u * 0.015));
      for (let f = 1; f < flags; f++) {
        const [fx, fy] = at(f / flags);
        g.beginPath();
        g.moveTo(fx - u * 0.004, fy);
        g.lineTo(fx, fy + u * 0.009);
        g.lineTo(fx + u * 0.004, fy);
        g.fill();
      }
    }
    // Far-off balloons, up in the haze.
    g.fillStyle = FAR;
    const far = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < far; k++) {
      const bx = ((k + between(0.2, 0.8)) / far) * w;
      const by = between(0.35, 0.9) * h;
      const r = between(0.012, 0.022) * u;
      g.beginPath();
      g.arc(bx, by, r, Math.PI * 0.8, Math.PI * 0.2);
      g.lineTo(bx + r * 0.25, by + r * 1.35);
      g.lineTo(bx - r * 0.25, by + r * 1.35);
      g.fill();
      g.fillRect(bx - r * 0.2, by + r * 1.55, r * 0.4, r * 0.3);
    }
    g.fillStyle = NEAR;
  } else if (scene === 'coast') {
    // A windy coast: a lighthouse out on a headland, sails on the sea, and
    // along the shore beach huts and trees bent over by the wind.
    g.fillStyle = FAR;
    const left = rnd() < 0.5;
    // The headland, rising from the sea at one side.
    g.beginPath();
    const side = left ? 0 : w;
    const tip = left ? w * 0.3 : w * 0.7;
    g.moveTo(side, ground(u * 0.13));
    g.lineTo(side, ground(u * 0.25));
    g.quadraticCurveTo((side + tip) / 2, ground(u * 0.26), tip, ground(u * 0.13));
    g.fill();
    // The lighthouse near its tip.
    const lx = side + (tip - side) * 0.7;
    const lb = ground(u * 0.2);
    const lt = lb - u * 0.12;
    g.beginPath();
    g.moveTo(lx - u * 0.016, lb);
    g.lineTo(lx - u * 0.01, lt);
    g.lineTo(lx + u * 0.01, lt);
    g.lineTo(lx + u * 0.016, lb);
    g.fill();
    g.fillRect(lx - u * 0.013, lt - u * 0.02, u * 0.026, u * 0.02);
    g.beginPath();
    g.moveTo(lx - u * 0.015, lt - u * 0.02);
    g.lineTo(lx, lt - u * 0.035);
    g.lineTo(lx + u * 0.015, lt - u * 0.02);
    g.fill();
    // Sails on the sea.
    const sails = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < sails; k++) {
      const sx = left ? between(0.4, 0.95) * w : between(0.05, 0.6) * w;
      const sy = ground(u * 0.13) + u * 0.003;
      const tall = between(0.02, 0.035) * u;
      g.beginPath();
      g.moveTo(sx, sy - tall);
      g.lineTo(sx + tall * 0.55, sy - u * 0.004);
      g.lineTo(sx, sy - u * 0.004);
      g.fill();
      g.fillRect(sx - tall * 0.3, sy - u * 0.004, tall * 0.9, u * 0.004);
    }
    g.fillStyle = NEAR;
    // Beach huts in a row, and trees leaning away from the sea.
    const hutsFrom = between(0.1, 0.6) * w;
    const huts = hutsFrom + between(0.1, 0.25) * w;
    let x = hutsFrom;
    while (x < huts) {
      const hw = u * 0.03;
      if (clear(x + hw / 2, hw)) {
        const base = ground(fields(x + hw / 2)) + u * 0.01;
        g.fillRect(x, base - u * 0.03, hw, u * 0.03);
        g.beginPath();
        g.moveTo(x - u * 0.003, base - u * 0.03);
        g.lineTo(x + hw / 2, base - u * 0.045);
        g.lineTo(x + hw + u * 0.003, base - u * 0.03);
        g.fill();
      }
      x += u * 0.04;
    }
    const lean = left ? 1 : -1; // away from the headland's side, as if the wind came off the sea there
    const trees = 4 + Math.floor(rnd() * 4);
    for (let k = 0; k < trees; k++) {
      const tx = ((k + between(0.1, 0.9)) / trees) * w;
      if (!clear(tx, u * 0.06) || (tx > hutsFrom - u * 0.08 && tx < huts + u * 0.08)) continue;
      const base = ground(fields(tx)) + u * 0.01;
      const tall = between(0.06, 0.1) * u;
      g.strokeStyle = NEAR;
      g.lineWidth = u * 0.008;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(tx, base);
      g.quadraticCurveTo(tx, base - tall * 0.6, tx + lean * tall * 0.4, base - tall);
      g.stroke();
      // The crown, swept out one way.
      g.beginPath();
      g.ellipse(tx + lean * tall * 0.55, base - tall, tall * 0.45, tall * 0.2, lean * 0.25, 0, Math.PI * 2);
      g.fill();
    }
  } else if (scene === 'mill') {
    // Mill sheds with saw-tooth roofs all along, and a gasholder or two.
    let x = 0;
    while (x < w) {
      const bw = between(0.15, 0.35) * u;
      const bh = between(0.04, 0.08) * u;
      const base = ground(fields(x + bw / 2)) + u * 0.01;
      if (rnd() < 0.2) {
        // A gasholder: a squat drum.
        g.fillRect(x + bw * 0.2, base - bh * 1.6, bw * 0.6, bh * 1.6);
        x += bw;
        continue;
      }
      g.fillRect(x, base - bh, bw + 1, bh);
      const teeth = Math.max(2, Math.round(bw / (u * 0.04)));
      const tooth = bw / teeth;
      g.beginPath();
      g.moveTo(x, base - bh);
      for (let t = 0; t < teeth; t++) {
        g.lineTo(x + t * tooth, base - bh - tooth * 0.6);
        g.lineTo(x + (t + 1) * tooth, base - bh);
      }
      g.fill();
      x += bw + between(0, 0.05) * u;
    }
  } else {
    // Rooftops along the middle of the screen, a spire among them.
    let x = between(0.15, 0.3) * w;
    const end = between(0.7, 0.85) * w;
    const spire = between(0.3, 0.7) * w;
    let spired = false;
    while (x < end) {
      const bw = between(0.05, 0.14) * u;
      const bh = between(0.05, 0.13) * u;
      const base = ground(fields(x + bw / 2)) + u * 0.01;
      g.fillRect(x, base - bh, bw + 1, bh);
      if (rnd() < 0.6) {
        g.beginPath(); // a gable
        g.moveTo(x, base - bh);
        g.lineTo(x + bw / 2, base - bh - bw * between(0.3, 0.5));
        g.lineTo(x + bw, base - bh);
        g.fill();
      }
      if (rnd() < 0.5) g.fillRect(x + bw * between(0.15, 0.75), base - bh - u * 0.035, u * 0.012, u * 0.035); // a chimney
      if (!spired && x > spire) {
        spired = true;
        g.fillRect(x + bw / 2 - u * 0.025, base - u * 0.2, u * 0.05, u * 0.2);
        g.beginPath();
        g.moveTo(x + bw / 2 - u * 0.03, base - u * 0.2);
        g.lineTo(x + bw / 2, base - u * 0.34);
        g.lineTo(x + bw / 2 + u * 0.03, base - u * 0.2);
        g.fill();
      }
      x += bw;
    }
    // Wind turbines on the far hills, out at the sides.
    const few = 2 + Math.floor(rnd() * 3);
    farTurbines(Array.from({ length: few }, (_, k) => (k < few / 2 ? between(0.02, 0.15) : between(0.85, 0.98))));
  }

  // The things in the way, drawn just as large as the birds find them.
  const px = (x: number) => w / 2 + x * u;
  const py = (y: number) => h / 2 - y * u;
  g.fillStyle = NEAR;
  for (const o of obstacles) {
    const x = px(o.x);
    const y = py(o.y);
    const r = o.radius * u;
    if (o.kind === 'turbine') {
      // A wind turbine's mast, narrowing up to the nacelle; its blades and hub
      // turn, so birds.wgsl draws them. As thick as MAST_RADIUS in common.wgsl at the top.
      const top = u * 0.02;
      g.beginPath();
      g.moveTo(x - top * 0.8, y);
      g.lineTo(x - top * 1.5, h);
      g.lineTo(x + top * 1.5, h);
      g.lineTo(x + top * 0.8, y);
      g.fill();
      g.beginPath();
      g.roundRect(x - top * 1.2, y - top * 0.9, top * 2.4, top * 1.8, top * 0.6);
      g.fill();
    } else if (o.kind === 'tower') {
      // A mill chimney: a little wider at its foot, a band of brick at the top.
      g.beginPath();
      g.moveTo(x - r, y);
      g.lineTo(x - r * 1.25, h);
      g.lineTo(x + r * 1.25, h);
      g.lineTo(x + r, y);
      g.arc(x, y, r, 0, Math.PI, true);
      g.fill();
      g.fillRect(x - r * 1.1, y - r * 0.15, r * 2.2, r * 0.35);
    }
    // Balloons drift, so birds.wgsl draws them, where they are.
  }

  // The roost: a reed bed by water, where the flock comes down for the night.
  if (roost && reeds) {
    g.fillStyle = ROOST;
    g.strokeStyle = ROOST;
    g.lineCap = 'round';
    const width = reeds.to - reeds.from;
    const count = Math.round(width / (u * 0.006));
    for (let k = 0; k < count; k++) {
      const t = k / count;
      // Taller in the middle of the bed, lower at its ends.
      const edge = Math.sin(Math.PI * t);
      const x = reeds.from + width * t + between(-1, 1) * u * 0.004;
      const tall = u * (0.05 + 0.08 * Math.sqrt(edge)) * between(0.75, 1.15);
      const lean = between(-0.25, 0.25) * tall;
      g.lineWidth = u * between(0.003, 0.006);
      g.beginPath();
      g.moveTo(x, h);
      g.quadraticCurveTo(x, h - tall * 0.6, x + lean, h - tall);
      g.stroke();
      if (rnd() < 0.35) {
        // A seed head.
        g.beginPath();
        g.ellipse(x + lean, h - tall, u * 0.005, u * 0.016, lean / tall, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.globalCompositeOperation = 'source-over';
}
