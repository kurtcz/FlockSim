// The reedbed: its map and the pictures of its reeds (marsh-map.ts and reed-baking.ts, worked out in a worker
// when it is first shown) and the pipeline that draws them with the sky (marsh.wgsl), compiled then too.
// Until both are ready, the open sky shows.
import { cloudsLayout } from './clouds';
import { MARSH_HALF, MARSH_PLANTS_SIDE, MARSH_SIDE, WOOD_TOP, knowMarsh, marshHeight } from './marsh-map';
import type { MarshData } from './marsh-worker';
import type { Vec3 } from './camera';
import type { Gpu } from './gpu';
import { CROWNS_SIDE, REED_LAYERS, REED_TALL, REED_WIDE } from './reed-baking';
import marshCode from './shaders/marsh.wgsl?raw';

export const MARSH_SHADERS = [marshCode];
const STEPS = [80, 90, 110, 140]; // the most a ray takes, by the level of detail
const SHEETS = [26, 32, 44, 56]; // and the most sheets of reeds it goes through near by
const NEAR = 1; // metres: where the depth begins
const CLEAR_AIR = 17000; // metres until haze hides 63%: damp air

// Worked out once a visit and kept: a new flock, as every new flight makes, has its marsh at once.
let mapped: Promise<MarshData> | undefined;

function mapOfMarsh(): Promise<MarshData> {
  return (mapped ??= new Promise((done, failed) => {
    const worker = new Worker(new URL('./marsh-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<MarshData>) => {
      worker.terminate();
      knowMarsh(data.map, data.plants);
      done(data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      mapped = undefined; // try again with the next flock
      failed(e.message);
    };
  }));
}

export class Marsh {
  private readonly textures: GPUTexture[];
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
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
    // The map, where the trees stand, the reeds' pictures and the wood's crowns.
    const reedLevels = Math.log2(REED_TALL) - 1;
    const [map, plants, reeds, crowns] = (this.textures = [
      device.createTexture({ size: [MARSH_SIDE, MARSH_SIDE], format: 'rgba16float', usage }),
      device.createTexture({ size: [MARSH_PLANTS_SIDE, MARSH_PLANTS_SIDE], format: 'rgba16float', usage }),
      device.createTexture({ size: [REED_WIDE, REED_TALL, REED_LAYERS], mipLevelCount: reedLevels, format: 'rgba8unorm', usage }),
      device.createTexture({ size: [CROWNS_SIDE, CROWNS_SIDE], mipLevelCount: Math.log2(CROWNS_SIDE) + 1, format: 'rgba8unorm', usage }),
    ]);
    this.uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    mapOfMarsh().then((data) => {
      if (this.destroyed) return;
      device.queue.writeTexture({ texture: map }, data.mapBits, { bytesPerRow: MARSH_SIDE * 8 }, [MARSH_SIDE, MARSH_SIDE]);
      device.queue.writeTexture({ texture: plants }, data.plantBits, { bytesPerRow: MARSH_PLANTS_SIDE * 8 }, [MARSH_PLANTS_SIDE, MARSH_PLANTS_SIDE]);
      data.reeds.slice(0, reedLevels).forEach((level, n) => {
        const [w, h] = [REED_WIDE >> n, REED_TALL >> n];
        device.queue.writeTexture({ texture: reeds, mipLevel: n }, level, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, REED_LAYERS]);
      });
      data.crowns.forEach((level, n) => {
        const side = CROWNS_SIDE >> n;
        device.queue.writeTexture({ texture: crowns, mipLevel: n }, level, { bytesPerRow: side * 4 }, [side, side]);
      });
      this.filled = true;
    }, (why) => console.warn('No map of the marsh:', why));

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
        { binding: 59, visibility, texture: { sampleType: 'unfilterable-float' } },
        { binding: 60, visibility, texture: { viewDimension: '2d-array' } },
        { binding: 61, visibility, texture: {} },
        { binding: 62, visibility, sampler: {} },
      ],
    });
    const module = device.createShaderModule({ code: `${skyCode}\n${marshCode}` });
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout, cloudsLayout(device)] }),
      vertex: { module, entryPoint: 'vs_sky' },
      fragment: { module, entryPoint: 'fs_marsh', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'always' },
    }).then((pipeline) => {
      const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      const mipped = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
      const tiled = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
      this.groupWith = ([treeLook, treeMore]) => device.createBindGroup({
        layout,
        entries: [
          { binding: 2, resource: { buffer: look } },
          { binding: 9, resource: treeLook.createView() },
          { binding: 10, resource: treeMore.createView() },
          { binding: 11, resource: mipped },
          { binding: 20, resource: noise.createView() },
          { binding: 56, resource: map.createView() },
          { binding: 57, resource: { buffer: this.uniform } },
          { binding: 58, resource: smooth },
          { binding: 59, resource: plants.createView() },
          { binding: 60, resource: reeds.createView({ dimension: '2d-array' }) },
          { binding: 61, resource: crowns.createView() },
          { binding: 62, resource: tiled },
        ],
      });
      this.group = this.groupWith(this.trees);
      this.pipeline = pipeline;
    }, (why) => console.warn('No marsh:', why));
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
    this.gpu.device.queue.writeBuffer(this.uniform, 0, new Float32Array([NEAR, CLEAR_AIR / (1 + 4 * storm + 3 * rain), SHEETS[level], STEPS[level]]));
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
      for (let t = 0.05; t < MARSH_HALF && eye[2] + sun[1] * t < WOOD_TOP; t *= 1.04) {
        if (marshHeight(eye[0] + sun[0] * t, eye[1] + sun[2] * t) > eye[2] + sun[1] * t) {
          this.hidden = true;
          break;
        }
      }
    }
    return this.hidden;
  }

  destroy(): void {
    this.destroyed = true;
    for (const texture of this.textures) texture.destroy();
    this.uniform.destroy();
  }
}
