// The red canyons: their map (canyon-map.ts, worked out in a worker when they are first
// shown) and the pipeline that draws them with the sky (canyon.wgsl), compiled then too, so that no
// other land has to wait for it. Until both are ready, the open sky shows.
import { cloudsLayout } from './clouds';
import { CANYON_HALF, CANYON_SIDE, COARSE_SIDE, MIDDLE_TOP, PLANTS_SIDE, TOP_MOST, canyonHeight } from './canyon-map';
import type { Vec3 } from './camera';
import type { Gpu } from './gpu';
import { whole } from './halves';
import canyonCode from './shaders/canyon.wgsl?raw';

export const CANYON_SHADERS = [canyonCode];
const STEPS = [130, 130, 170, 220]; // the most a ray takes, by the level of detail
const NEAR = 1; // metres: where the depth begins
const CLEAR_AIR = 42000; // metres until haze hides 63%: desert air is clear

// The map, worked out once a visit and kept: a new flock, as every new
// flight makes, has its canyon at once.
let mapped: Promise<(Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>)[]> | undefined;

function mapOfCanyon(): Promise<(Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>)[]> {
  return (mapped ??= new Promise((done, failed) => {
    const worker = new Worker(new URL('./canyon-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<(Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>)[]>) => {
      worker.terminate();
      drawn = data[0] as Uint16Array;
      done(data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      mapped = undefined; // try again with the next flock
      failed(e.message);
    };
  }));
}

let drawn: Uint16Array | undefined;
/** One of the map's points just as it is drawn (inside, top, foot; eye heights), or null until the map is there. By the
 *  edge it is not what groundOf() says: the rock's top there is that of the rock behind it (see canyonMap). */
export function canyonDrawn(): ((i: number, j: number) => [number, number, number]) | null {
  const map = drawn;
  return map ? (i, j) => {
    const k = (j * CANYON_SIDE + i) * 4;
    return [whole(map[k]), whole(map[k + 1]) + MIDDLE_TOP, whole(map[k + 2]) + 0.7];
  } : null;
}

export class Canyon {
  private readonly maps: { texture: GPUTexture; side: number; bytes: number }[];
  private readonly uniform: GPUBuffer;
  private pipeline?: GPURenderPipeline;
  private group?: GPUBindGroup;
  private groupWith?: (trees: GPUTexture[]) => GPUBindGroup;
  private filled = false;
  private hidden = false;
  private hiddenFor = '';
  private destroyed = false;

  constructor(private readonly gpu: Gpu, look: GPUBuffer, noise: GPUTexture, private trees: GPUTexture[], skyCode: string, depth: GPUTextureFormat) {
    const { device, format } = gpu;
    // The map, the coarser one, where the trees stand, and how far off any rock is, with the dry washes; and how wide the green belt by the river is.
    this.maps = [CANYON_SIDE, COARSE_SIDE, PLANTS_SIDE, CANYON_SIDE, COARSE_SIDE].map((side, n) => ({
      side,
      bytes: [8, 8, 8, 2, 1][n],
      texture: device.createTexture({ size: [side, side], format: n === 4 ? 'r8unorm' : n === 3 ? 'rg8unorm' : 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }),
    }));
    this.uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    mapOfCanyon().then((data) => {
      if (this.destroyed) return;
      this.maps.forEach(({ texture, side, bytes }, n) => device.queue.writeTexture({ texture }, data[n], { bytesPerRow: side * bytes }, [side, side]));
      this.filled = true;
    }, (why) => console.warn('No map of the canyon:', why));

    const visibility = GPUShaderStage.FRAGMENT;
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 2, visibility: visibility | GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 9, visibility, texture: {} },
        { binding: 10, visibility, texture: {} },
        { binding: 11, visibility, sampler: {} },
        { binding: 20, visibility, texture: {} },
        { binding: 56, visibility, texture: {} },
        { binding: 57, visibility, buffer: { type: 'uniform' } },
        { binding: 58, visibility, sampler: {} },
        { binding: 59, visibility, texture: {} },
        { binding: 60, visibility, texture: { sampleType: 'unfilterable-float' } },
        { binding: 61, visibility, texture: {} },
        { binding: 62, visibility, texture: {} },
      ],
    });
    const module = device.createShaderModule({ code: `${skyCode}\n${canyonCode}` });
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout, cloudsLayout(device)] }),
      vertex: { module, entryPoint: 'vs_sky' },
      fragment: { module, entryPoint: 'fs_canyon', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'always' },
    }).then((pipeline) => {
      const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      const mipped = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
      const [map, coarse, plants, clear, belt] = this.maps.map(({ texture }) => texture.createView());
      this.groupWith = ([treeLook, treeMore]) => device.createBindGroup({
        layout,
        entries: [
          { binding: 2, resource: { buffer: look } },
          { binding: 9, resource: treeLook.createView() },
          { binding: 10, resource: treeMore.createView() },
          { binding: 11, resource: mipped },
          { binding: 20, resource: noise.createView() },
          { binding: 56, resource: map },
          { binding: 57, resource: { buffer: this.uniform } },
          { binding: 58, resource: smooth },
          { binding: 59, resource: coarse },
          { binding: 60, resource: plants },
          { binding: 61, resource: clear },
          { binding: 62, resource: belt },
        ],
      });
      this.group = this.groupWith(this.trees);
      this.pipeline = pipeline;
    }, (why) => console.warn('No canyon:', why));
  }

  // The trees' pictures, when others take their place (see loadTrees in flock.ts).
  showTrees(trees: GPUTexture[]): void {
    this.trees = trees;
    this.group = this.groupWith?.(trees);
  }

  get ready(): boolean {
    return this.filled && !!this.pipeline;
  }

  // The sky and the land, in a pass with the clouds bound.
  draw(pass: GPURenderPassEncoder, storm: number, rain: number, level: number): void {
    if (!this.pipeline || !this.group) return;
    this.gpu.device.queue.writeBuffer(this.uniform, 0, new Float32Array([NEAR, CLEAR_AIR / (1 + 4 * storm + 3 * rain), 0, STEPS[level]]));
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(3);
  }

  // Whether the land stands before the sun, the way `sun`, from `eye` (x, z and height, eye heights).
  hides(sun: ArrayLike<number>, eye: Vec3): boolean {
    const asked = [...Array.from(sun, (v) => v.toFixed(4)), ...eye.map((v) => v.toFixed(3))].join();
    if (asked !== this.hiddenFor) {
      this.hiddenFor = asked;
      this.hidden = false;
      for (let t = 0.05; t < CANYON_HALF && eye[2] + sun[1] * t < TOP_MOST; t *= 1.04) {
        if (canyonHeight(eye[0] + sun[0] * t, eye[1] + sun[2] * t) > eye[2] + sun[1] * t) {
          this.hidden = true;
          break;
        }
      }
    }
    return this.hidden;
  }

  destroy(): void {
    this.destroyed = true;
    for (const { texture } of this.maps) texture.destroy();
    this.uniform.destroy();
  }
}
