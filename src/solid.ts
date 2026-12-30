// The mountains' trees as solid things, so that a bird cannot fly through them:
// where the GPU put each one (bake_trees, bake_spots), read back once. The
// trees of the stands and the ones standing alone; not the hills' trees.

const NOISE_SIDE = 512; // as in flock.ts
const PLOTS = 128; // as bake_trees has it
const STAND_GRID = 0.1; // eye heights, as in birds.wgsl
const CROWN = 0.75; // of its picture's half width that is solid: leaves brush past
const BROAD = [8, 9]; // TREE_BIRCH and TREE_BEECH (see broad_leaved in birds.wgsl)

interface Tree { x: number; z: number; foot: number; tall: number; wide: number; broad: boolean } // eye heights

// A whole number from 0 to 1 for the place (x, z): as ihash in birds.wgsl.
function ihash(x: number, z: number, salt: number): number {
  let h = Math.imul(x, 1597334677) ^ Math.imul(z, 3812015801) ^ Math.imul(salt, 2654435769);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// A crown's half width at the share `up` of its height, of its widest.
function crown(up: number, broad: boolean): number {
  if (up < 0 || up > 1) return 0;
  if (broad) return up < 0.25 ? 0.12 : Math.sqrt(Math.max(1 - ((up - 0.62) / 0.4) ** 2, 0));
  return up < 0.1 ? 0.12 : Math.min(1.25 * (1.05 - up), 1);
}

export class Solids {
  // `placed`: bake_trees' table from its start, two halves to a number, four to
  // a place. `spots`: where each lone fir's plot puts it.
  constructor(private placed: Float32Array, private spots: Float32Array) {}

  // The trees that could reach the place (x, z), eye heights.
  private *near(x: number, z: number): Generator<Tree> {
    const [ci, cj] = [Math.floor(x / STAND_GRID), Math.floor(z / STAND_GRID)];
    for (let j = cj - 1; j <= cj + 1; j++) {
      for (let i = ci - 1; i <= ci + 1; i++) {
        const [u, v] = [i + NOISE_SIDE, j + NOISE_SIDE];
        if (u < 0 || v < 0 || u >= 2 * NOISE_SIDE || v >= 2 * NOISE_SIDE) continue;
        const square = Math.floor(u / NOISE_SIDE) + 2 * Math.floor(v / NOISE_SIDE);
        const k = ((square * NOISE_SIDE + (v % NOISE_SIDE)) * NOISE_SIDE + (u % NOISE_SIDE)) * 4;
        const tall = this.placed[k + 1];
        if (!(tall > 0)) continue;
        const broad = BROAD.includes(this.placed[k + 2]);
        yield {
          x: (i + 0.5 + (ihash(i, j, 3) - 0.5) * 0.84) * STAND_GRID,
          z: (j + 0.5 + (ihash(i, j, 11) - 0.5) * 0.84) * STAND_GRID,
          foot: this.placed[k], tall, broad,
          wide: tall * (broad ? 0.45 : 0.32) * (0.78 + 0.5 * ihash(i, j, 47)) * CROWN,
        };
      }
    }
    const [li, lj] = [Math.floor(x * 2.5), Math.floor(z * 2.5)];
    for (let j = lj - 1; j <= lj + 1; j++) {
      for (let i = li - 1; i <= li + 1; i++) {
        const [u, v] = [i + PLOTS, j + PLOTS];
        if (u < 0 || v < 0 || u >= 2 * PLOTS || v >= 2 * PLOTS) continue;
        const k = ((4 * NOISE_SIDE + v) * NOISE_SIDE + u) * 4;
        const tall = this.placed[k + 1];
        if (!(tall > 0)) continue;
        const broad = BROAD.includes(this.placed[k + 2]);
        const s = (v * 2 * PLOTS + u) * 2;
        yield { x: this.spots[s], z: this.spots[s + 1], foot: this.placed[k], tall, broad, wide: tall * (broad ? 0.45 : 0.32) * CROWN };
      }
    }
  }

  // The tree a bird `size` across at (x, y, z) is in, if any: which way out of
  // it (over the ground), how far that leaves it, and how high its top is.
  // All in world units, the sea lying at `sea`.
  at(x: number, y: number, z: number, size: number, sea: number, eyeHeight: number): { out: [number, number]; to: [number, number]; top: number } | null {
    const [px, pz, up, more] = [x / eyeHeight, z / eyeHeight, (y - sea) / eyeHeight, size / eyeHeight];
    for (const t of this.near(px, pz)) {
      const wide = t.wide * crown((up - t.foot) / t.tall, t.broad);
      if (wide <= 0) continue;
      const [dx, dz] = [px - t.x, pz - t.z];
      const far = Math.hypot(dx, dz);
      if (far >= wide + more) continue;
      const out: [number, number] = far > 1e-6 ? [dx / far, dz / far] : [1, 0];
      return {
        out,
        to: [(t.x + out[0] * (wide + more)) * eyeHeight, (t.z + out[1] * (wide + more)) * eyeHeight],
        top: sea + (t.foot + t.tall) * eyeHeight + size,
      };
    }
    return null;
  }
}
