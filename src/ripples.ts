// The marks of a splash on still water, drawn by FishLayer (fish.ts): waves
// running out in rings as far as the shore, and the foam it leaves for a moment.

export interface Ripple {
  x: number; z: number; age: number; lasts: number; foam: boolean;
  size: number; // metres across the hole it made, about
  room: number[]; // metres of open water about it, each way round
}

export interface Waters { metre: number; open: (x: number, z: number) => boolean }

const WAYS = 32;

const wideAt = (size: number, age: number, foam: boolean) => foam ? size * 1.6 : 0.3 + size + 2.1 * Math.sqrt(size) * age;

function made(x: number, z: number, size: number, lasts: number, foam: boolean, on: Waters): Ripple {
  const most = wideAt(size, lasts, foam) / Math.cos(Math.PI / WAYS);
  const room = Array.from({ length: WAYS }, (_, k) => {
    const way = (k / WAYS) * 2 * Math.PI;
    const [dx, dz] = [Math.cos(way) * on.metre, Math.sin(way) * on.metre];
    let r = 0;
    while (r < most && on.open(x + dx * (r + 0.25), z + dz * (r + 0.25))) r += 0.25;
    return r;
  });
  return { x, z, age: 0, size, lasts, foam, room };
}

export function splashOn(ripples: Ripple[], x: number, z: number, size: number, on: Waters): void {
  ripples.push(made(x, z, size, 1.1 + 1.6 * Math.sqrt(size), true, on));
  ripples.push(ringsOn(x, z, size * 0.5, on));
}

export function ringsOn(x: number, z: number, size: number, on: Waters): Ripple {
  return made(x, z, size, 3 + 4 * Math.sqrt(size), false, on);
}

export function agedRipples(ripples: Ripple[], dt: number): Ripple[] {
  for (const r of ripples) r.age += dt;
  return ripples.filter((r) => r.age < r.lasts);
}

// A fan on the water at height `y`, `m` to a metre. Its places on the shape are in metres.
export function rippleShape(out: number[], r: Ripple, y: number, m: number): void {
  const wide = wideAt(r.size, r.age, r.foam) / Math.cos(Math.PI / WAYS);
  const put = (u: number, v: number) => out.push(r.x + u * m, y, r.z + v * m, u, v, r.foam ? 4 : 3, r.size, r.foam ? r.age / r.lasts : r.age);
  const rim = (k: number) => {
    const way = (k / WAYS) * 2 * Math.PI;
    const far = Math.min(wide, r.room[k % WAYS]);
    put(Math.cos(way) * far, Math.sin(way) * far);
  };
  for (let k = 0; k < WAYS; k++) {
    put(0, 0);
    rim(k);
    rim(k + 1);
  }
}
