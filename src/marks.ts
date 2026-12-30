// Birds' tracks in the snow, wherever they come down in winter (rests.ts): a
// sheet of footprints laid on the ground there, over the picture of the land
// and under the birds. After photographs: each bird's trail wanders on its own,
// one foot before the other and turned a little in, a sparrow's in pairs as it
// hops; trails cross, end where the bird flew up, and here and there a patch is
// trampled, the ground showing dark through it (docs/birds.md). A ptarmigan
// sitting alone leaves one trail, ending where it sits.

import marksCode from './shaders/marks.wgsl?raw';
import type { Gpu } from './gpu';
import type { Rest } from './rests';

export const MARKED = 8; // places at most (MAX_RESTS)
const SIDE = 2048; // texels across the sheet
const PER_CM = 2.7; // of them to a cm of a starling's leg: so big a piece of ground it covers, over and over
const MOST = 0.55; // world units, at most, from a place's middle to its last tracks
const PAST = 0.14; // and past where the birds stand now
const GRID = 36; // squares across each place's mesh
const FLOATS = 9; // a vertex: where it is, where on the sheet, the sheet's turn, how plain the tracks are, which place
const EASE = 0.25; // seconds in which a place comes into view or goes out of it

// A kind's feet: a cm of a starling's leg on it, in world units (see `legs` in species-mesh.ts);
// whether it hops; whether they are webbed; and whether it walked alone.
export interface Feet {
  cm: number;
  hops: boolean;
  webbed: boolean;
  lone?: boolean;
}

// The sheet, white where the snow is pressed in.
function sheet({ hops, webbed, lone }: Feet): OffscreenCanvas {
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, SIDE, SIDE);
  c.strokeStyle = c.fillStyle = '#fff';
  c.lineCap = 'round';
  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const about = () => random() + random() - 1; // -1 to 1, mostly near 0
  const l = PER_CM;
  const print = (x: number, y: number, way: number, side: number, deep: number) => {
    c.save();
    c.translate(((x % SIDE) + SIDE) % SIDE, ((y % SIDE) + SIDE) % SIDE);
    c.rotate(way + side * -0.12 + about() * 0.15);
    c.lineWidth = Math.max((lone ? 1.1 : 0.42) * l, 1.1); // (a ptarmigan's toes are feathered broad)
    const toes: [number, number][] = [[1.7, side * 0.9], [2, 0], [1.7, side * -0.8]];
    c.globalAlpha = deep;
    c.beginPath();
    for (const [a, b] of toes) {
      c.moveTo(0, 0);
      c.lineTo(a * l, b * l);
    }
    c.moveTo(0, 0);
    c.lineTo(-(webbed ? 0.4 : 1.5) * l, 0);
    c.stroke();
    if (webbed) {
      c.globalAlpha = deep * 0.7;
      c.beginPath();
      c.moveTo(0, 0);
      for (const [a, b] of toes) c.lineTo(a * l, b * l);
      c.fill();
    }
    // Lifted out, its toes often drag.
    if (random() < 0.45) {
      c.globalAlpha = deep * 0.3;
      c.lineWidth *= 0.7;
      c.beginPath();
      c.moveTo(-1.4 * l, 0);
      c.lineTo(-(2 + 1.8 * random()) * l, about() * 0.4 * l);
      c.stroke();
    }
    c.restore();
  };
  const middle = () => random() * SIDE;
  const stride = (hops ? 6 : 5) * l;
  const walk = (x: number, y: number, steps: number) => {
    let way = random() * Math.PI * 2;
    let bend = 0;
    const deep = 0.55 + 0.45 * random();
    for (let k = 0; k < steps; k++) {
      bend = bend * 0.85 + about() * 0.09;
      way += bend + (random() < 0.03 ? about() * 2 : 0);
      const long = stride * (1 + 0.25 * about());
      x += Math.cos(way) * long;
      y += Math.sin(way) * long;
      for (const side of hops ? [1, -1] : [k % 2 ? 1 : -1]) {
        const out = side * (hops ? 0.95 : 0.55) * l;
        print(x - Math.sin(way) * out, y + Math.cos(way) * out, way, side, deep * (0.7 + 0.3 * random()));
      }
    }
  };
  if (lone) {
    // Back from the middle of the sheet, where it sits, to near its edge.
    let [x, y] = [SIDE / 2, SIDE / 2];
    let way = random() * Math.PI * 2;
    let bend = 0;
    for (let k = 0; Math.hypot(x - SIDE / 2, y - SIDE / 2) < SIDE * 0.46 && k < 400; k++) {
      bend = bend * 0.85 + about() * 0.09;
      way += bend;
      x += Math.cos(way) * stride * 1.5; // apart, so each print shows
      y += Math.sin(way) * stride * 1.5;
      const side = k % 2 ? 1 : -1;
      print(x - Math.sin(way) * side * 0.7 * l, y + Math.cos(way) * side * 0.7 * l, way + Math.PI, side, 0.75 + 0.25 * random());
    }
    return canvas;
  }
  // As many prints as a flock leaves in a morning, fewer the bigger they are.
  const prints = Math.min((SIDE * SIDE) / (130 * l * l), 9000);
  for (let made = 0; made < prints; ) {
    const steps = 12 + Math.floor(random() * 70);
    walk(middle(), middle(), steps);
    made += steps;
  }
  for (let patch = 0; patch < 9; patch++) {
    const [x, y] = [middle(), middle()];
    const wide = (10 + 14 * random()) * l;
    for (let k = 0; k < 70; k++) print(x + about() * wide, y + about() * wide, random() * 6.28, k % 2 ? 1 : -1, 0.6 + 0.4 * random());
  }
  return canvas;
}

export class Marks {
  private readonly pipeline: GPURenderPipeline;
  private readonly shown: GPUBuffer;
  private readonly clear = new Float32Array(MARKED);
  private readonly sampler: GPUSampler;
  private sheet: GPUTexture | null = null;
  private vertices: GPUBuffer | null = null;
  private group: GPUBindGroup | null = null;
  private count = 0;
  private places: Rest[] | null = null;
  private feet = '';
  private last = 0;

  constructor(private readonly gpu: Gpu, common: string, private readonly params: GPUBuffer, private readonly look: GPUBuffer, depthFormat: GPUTextureFormat) {
    const { device } = gpu;
    const module = device.createShaderModule({ code: common + marksCode });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs_marks',
        buffers: [{
          arrayStride: FLOATS * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x4' },
            { shaderLocation: 2, offset: 28, format: 'float32x2' },
          ],
        }],
      },
      fragment: {
        module,
        entryPoint: 'fs_marks',
        targets: [{
          format: gpu.format,
          blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } },
        }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
    });
    this.shown = device.createBuffer({ size: MARKED * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
  }

  // The sheet for these feet, and its smaller copies for further off.
  private tread(feet: Feet): void {
    const { device } = this.gpu;
    this.sheet?.destroy();
    const mips = Math.log2(SIDE) - 2;
    this.sheet = device.createTexture({
      size: [SIDE, SIDE],
      format: 'r8unorm',
      mipLevelCount: mips,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    let from = sheet(feet);
    for (let level = 0, side = SIDE; level < mips; level++, side /= 2) {
      if (level) {
        const half = new OffscreenCanvas(side, side);
        half.getContext('2d')!.drawImage(from, 0, 0, side, side);
        from = half;
      }
      device.queue.copyExternalImageToTexture({ source: from }, { texture: this.sheet, mipLevel: level }, [side, side]);
    }
    this.group = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 2, resource: { buffer: this.look } },
        { binding: 3, resource: { buffer: this.shown } },
        { binding: 4, resource: this.sheet.createView() },
        { binding: 5, resource: this.sampler },
      ],
    });
  }

  private lay(places: Rest[], cm: number, lone = false): void {
    const span = (cm * SIDE) / PER_CM;
    const at: number[] = [];
    places.slice(0, MARKED).forEach(({ at: [cx, , cz], wide, top }, which) => {
      const reach = lone ? span / 2 : Math.min(wide + PAST, MOST);
      const turn = which * 2.4 + 0.5; // each its own piece of the sheet, turned
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const rows = Array.from({ length: GRID + 1 }, (_, j) => Array.from({ length: GRID + 1 }, (_, i) => {
        const [x, z] = [(i / GRID) * 2 - 1, (j / GRID) * 2 - 1].map((v) => v * reach);
        const { y, on } = top(cx + x, cz + z);
        const plain = Math.min(Math.max((1 - Math.hypot(x, z) / reach) / 0.4, 0), 1) * on;
        return [cx + x, y, cz + z, (x * c - z * s) / span + (lone ? 0.5 : which * 0.37), (x * s + z * c) / span + (lone ? 0.5 : which * 0.61), c, s, plain, which];
      }));
      for (let j = 0; j < GRID; j++) {
        for (let i = 0; i < GRID; i++) {
          const four = [rows[j][i], rows[j + 1][i], rows[j][i + 1], rows[j + 1][i + 1]];
          if (four.every((v) => v[7] <= 0)) continue;
          for (const k of [0, 1, 2, 2, 1, 3]) at.push(...four[k]);
        }
      }
    });
    this.vertices?.destroy();
    this.vertices = null;
    this.count = at.length / FLOATS;
    if (!this.count) return;
    this.vertices = this.gpu.device.createBuffer({ size: at.length * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.gpu.device.queue.writeBuffer(this.vertices, 0, new Float32Array(at));
  }

  // The tracks at `places`, as plain as `winter` (0 to 1), but for those `hidden`
  // from the eye: the land is a picture, which hides nothing by itself.
  draw(pass: GPURenderPassEncoder, places: Rest[], feet: Feet, winter: number, hidden: (place: Rest) => boolean): void {
    if (winter <= 0 || !places.length) return;
    const key = JSON.stringify(feet);
    const other = key !== this.feet;
    if (other) this.tread(feet);
    this.feet = key;
    const now = performance.now() / 1000;
    const step = places === this.places ? Math.min((now - this.last) / EASE, 1) : 1;
    this.last = now;
    if (other || places !== this.places) this.lay(places, feet.cm, feet.lone);
    this.places = places;
    if (!this.vertices || !this.group) return;
    places.slice(0, MARKED).forEach((place, k) => {
      const want = hidden(place) ? 0 : winter;
      this.clear[k] += Math.min(Math.max(want - this.clear[k], -step), step);
    });
    this.gpu.device.queue.writeBuffer(this.shown, 0, this.clear);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.setVertexBuffer(0, this.vertices);
    pass.draw(this.count);
  }

  destroy(): void {
    this.sheet?.destroy();
    this.vertices?.destroy();
    this.shown.destroy();
  }
}
