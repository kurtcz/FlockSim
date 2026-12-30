// The open sea's one piece of ground: a few low, bare rocks near the middle of
// the flock's sky, the birds' only place to come down there (rests.ts). Real
// ones, off Scotland and Norway: rounded by the ice, longer than wide, 
// parted into blocks by straight joints that gape toward the sea, a belt of
// brown wrack where the tide wets them and bare rock above it.

import { COLONY, NEST } from './colony';
import skerryCode from './shaders/skerry.wgsl?raw';
import type { Gpu } from './gpu';

const SEA = -1.5;
// Each rock: its middle (x, z), half its length and width, how high it stands,
// and which way it lies. World units, of 10 m.
const ROCKS: [number, number, number, number, number, number][] = [
  [1.5, -1.3, 1.65, 0.72, 0.3, 0.4],
  [-1.7, 1.2, 1.05, 0.5, 0.2, 0.55],
  [3.45, -0.35, 0.45, 0.22, 0.09, 0.3],
];
const DIP = 0.4; // how much higher one side stands than the other
const UNDER = -0.05; // the mesh goes this far under water

export const SKERRIES = { room: 0.4 }; // how far each place to rest on them reaches

// How near `at` is to one of the joints about `apart` from one another, 1 on it.
const joint = (at: number, apart: number) => {
  const off = (at / apart + 0.17 * Math.sin((at / apart) * 2.7)) % 1;
  const from = Math.min(Math.abs(off), 1 - Math.abs(off)) * apart;
  return Math.exp(-((from / 0.035) ** 2));
};

// How high they stand at (x, z) over the sea's level, below 0 under water.
export function skerryHeight(x: number, z: number): number {
  let most = -1;
  for (const [cx, cz, long, wide, high, turn] of ROCKS) {
    const [dx, dz] = [x - cx, z - cz];
    const u = (dx * Math.cos(turn) + dz * Math.sin(turn)) / long;
    const v = (dz * Math.cos(turn) - dx * Math.sin(turn)) / wide;
    if (u * u + v * v > 2.5) continue;
    // Its outline, in and out in coves and points.
    const a = Math.atan2(v, u);
    const shore = 1 + 0.07 * Math.sin(3 * a + cx) + 0.05 * Math.sin(7 * a + cz * 3) + 0.03 * Math.sin(13 * a);
    const e = Math.hypot(u, v) / shore;
    const top = high * (1 - e ** 3.2) * (1 + DIP * v) * (1 + 0.12 * Math.sin(2.1 * u + cx));
    // Two sets of joints cross it, worn into clefts down its sides; its back is whole, where the birds stand.
    const worn = Math.min(Math.max((e - 0.45) / 0.4, 0), 1);
    const cleft = Math.max(joint(dx * 0.95 + dz * 0.3 + cx, 0.43), 0.8 * joint(dz * 0.9 - dx * 0.44 + cz, 0.37));
    most = Math.max(most, top - high * worn * (0.42 * cleft + 0.1 * Math.sin(9 * u + 5 * v + cx) + 0.06 * Math.sin(17 * v - 8 * u)));
  }
  return most;
}

// The birds' nests: each a low ring of dry grass round a shallow bowl.
function nests(at: number[]): void {
  const SIDES = 9;
  // Out from the middle: how far (of its width), how high (of its rim), and which way its side leans.
  const rings = [[0.35, 0.3, -0.5], [0.65, 1, 0], [1, 0.1, 0.7]];
  for (const [x, z] of COLONY.nests) {
    const middle = SEA + skerryHeight(x, z);
    const point = (ring: number, k: number) => {
      const [out, high, lean] = rings[ring];
      const a = (k / SIDES) * Math.PI * 2;
      const rough = 1 + 0.2 * Math.sin((k % SIDES) * 2.7 + x * 90 + ring);
      const [px, pz] = [x + Math.cos(a) * out * rough * NEST.wide, z + Math.sin(a) * out * rough * NEST.wide];
      const l = Math.hypot(lean, 1);
      const py = SEA + skerryHeight(px, pz) + high * NEST.high;
      // (With its way from the nest's middle, by which it is drawn smaller for a smaller bird.)
      return [px, py, pz, (Math.cos(a) * lean) / l, 1 / l, (Math.sin(a) * lean) / l, px - x, py - middle, pz - z, 1];
    };
    for (let k = 0; k < SIDES; k++) {
      // (The bowl's floor, then the rim's two sides.)
      at.push(x, middle + 0.3 * NEST.high, z, 0, 1, 0, 0, 0.3 * NEST.high, 0, 1, ...point(0, k + 1), ...point(0, k));
      for (let r = 0; r < 2; r++) {
        const [a, b, c, d] = [point(r, k), point(r, k + 1), point(r + 1, k), point(r + 1, k + 1)];
        at.push(...a, ...b, ...c, ...b, ...d, ...c);
      }
    }
  }
}

// Draws them, in the flock's own pass.
export class Skerry {
  private pipeline: GPURenderPipeline;
  private vertices: GPUBuffer;
  private count: number;
  private group: GPUBindGroup;

  constructor(gpu: Gpu, common: string, params: GPUBuffer, look: GPUBuffer, format: GPUTextureFormat, depthFormat: GPUTextureFormat) {
    const { device } = gpu;
    const at: number[] = [];
    for (const [cx, cz, long] of ROCKS) {
      const [reach, n] = [long * 1.25, Math.round(long * 70)];
      const step = (2 * reach) / n;
      // (Above where the others lie, a rock's own square would draw them twice: they are far enough apart.)
      const point = (i: number, j: number) => {
        const [x, z] = [cx - reach + i * step, cz - reach + j * step];
        const e = 0.01;
        const h = skerryHeight(x, z);
        const [sx, sz] = [(skerryHeight(x + e, z) - skerryHeight(x - e, z)) / (2 * e), (skerryHeight(x, z + e) - skerryHeight(x, z - e)) / (2 * e)];
        const l = Math.hypot(sx, 1, sz);
        return { h, data: [x, SEA + Math.max(h, UNDER * 4), z, -sx / l, 1 / l, -sz / l, 0, 0, 0, 0] };
      };
      const rows = Array.from({ length: n + 1 }, (_, j) => Array.from({ length: n + 1 }, (_, i) => point(i, j)));
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const [a, b, c, d] = [rows[j][i], rows[j][i + 1], rows[j + 1][i], rows[j + 1][i + 1]];
          if (Math.max(a.h, b.h, c.h, d.h) < UNDER) continue;
          for (const p of [a, c, b, b, c, d]) at.push(...p.data);
        }
      }
    }
    nests(at);
    this.count = at.length / 10;
    this.vertices = device.createBuffer({ size: at.length * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.vertices, 0, new Float32Array(at));
    const module = device.createShaderModule({ code: common + skerryCode });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs_skerry',
        buffers: [{ arrayStride: 40, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x4' }] }],
      },
      fragment: { module, entryPoint: 'fs_skerry', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.group = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: params } }, { binding: 2, resource: { buffer: look } }],
    });
  }

  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.setVertexBuffer(0, this.vertices);
    pass.draw(this.count);
  }

  destroy(): void {
    this.vertices.destroy();
  }
}
