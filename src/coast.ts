// The chalk coast: its map (coast-map.ts, worked out in a worker when the coast is
// first shown) and the pipeline that draws it with the sky (coast.wgsl), compiled
// then too, so that no other land has to wait for it. Until both are ready, the
// open sea shows. The waves are those of sea.ts, which read the map for how near the shore is.
import { cloudsLayout } from './clouds';
import { COAST_HALF, COAST_SIDE, PLANTS_ROWS, PLANTS_SIDE, SHRUBS_SIDE, coastHeight } from './coast-map';
import type { Vec3 } from './camera';
import type { Gpu } from './gpu';
import coastCode from './shaders/coast.wgsl?raw';

export const COAST_SHADERS = [coastCode];
const STEPS = [80, 80, 110, 140]; // the most a ray takes, by the level of detail

// The map, worked out once a visit and kept: a new flock, as every new
// flight makes, has its coast at once.
let mapped: Promise<[Uint16Array<ArrayBuffer>, Uint16Array<ArrayBuffer>, Uint8Array<ArrayBuffer>]> | undefined;

function mapOfCoast(): Promise<[Uint16Array<ArrayBuffer>, Uint16Array<ArrayBuffer>, Uint8Array<ArrayBuffer>]> {
  return (mapped ??= new Promise((done, failed) => {
    const worker = new Worker(new URL('./coast-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<[Uint16Array<ArrayBuffer>, Uint16Array<ArrayBuffer>, Uint8Array<ArrayBuffer>]>) => {
      worker.terminate();
      done(data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      mapped = undefined; // try again with the next flock
      failed(e.message);
    };
  }));
}

export class Coast {
  readonly map: GPUTexture;
  private readonly plants: GPUTexture; // where the trees stand (see coastPlants)
  private readonly shrubs: GPUTexture; // and the hedges' shrubs and the gorse (see coastShrubs)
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
    this.map = device.createTexture({ size: [COAST_SIDE, COAST_SIDE], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.plants = device.createTexture({ size: [PLANTS_SIDE, PLANTS_ROWS], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.shrubs = device.createTexture({ size: [SHRUBS_SIDE, SHRUBS_SIDE], format: 'rgba8uint', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    mapOfCoast().then(([map, plants, shrubs]) => {
      if (this.destroyed) return;
      device.queue.writeTexture({ texture: this.map }, map, { bytesPerRow: COAST_SIDE * 8 }, [COAST_SIDE, COAST_SIDE]);
      device.queue.writeTexture({ texture: this.plants }, plants, { bytesPerRow: PLANTS_SIDE * 8 }, [PLANTS_SIDE, PLANTS_ROWS]);
      device.queue.writeTexture({ texture: this.shrubs }, shrubs, { bytesPerRow: SHRUBS_SIDE * 4 }, [SHRUBS_SIDE, SHRUBS_SIDE]);
      this.filled = true;
    }, (why) => console.warn('No map of the coast:', why));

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
        { binding: 60, visibility, texture: { sampleType: 'uint' } },
      ],
    });
    const module = device.createShaderModule({ code: `${skyCode}\n${coastCode}` });
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout, cloudsLayout(device)] }),
      vertex: { module, entryPoint: 'vs_sky' },
      fragment: { module, entryPoint: 'fs_coast', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'always' },
    }).then((pipeline) => {
      const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      const mipped = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
      this.groupWith = ([treeLook, treeMore]) => device.createBindGroup({
        layout,
        entries: [
          { binding: 2, resource: { buffer: look } },
          { binding: 9, resource: treeLook.createView() },
          { binding: 10, resource: treeMore.createView() },
          { binding: 11, resource: mipped },
          { binding: 20, resource: noise.createView() },
          { binding: 56, resource: this.map.createView() },
          { binding: 57, resource: { buffer: this.uniform } },
          { binding: 58, resource: smooth },
          { binding: 59, resource: this.plants.createView() },
          { binding: 60, resource: this.shrubs.createView() },
        ],
      });
      this.group = this.groupWith(this.trees);
      this.pipeline = pipeline;
    }, (why) => console.warn('No coast:', why));
  }

  // The trees' pictures, when others take their place (see loadTrees in flock.ts).
  showTrees(trees: GPUTexture[]): void {
    this.trees = trees;
    this.group = this.groupWith?.(trees);
  }

  get ready(): boolean {
    return this.filled && !!this.pipeline;
  }

  // The sky and the land, in a pass with the clouds bound. `near` and `haze`: the
  // waves' (see sea.ts); `waves`: whether they cover the sea.
  draw(pass: GPURenderPassEncoder, near: number, haze: number, waves: boolean, level: number): void {
    if (!this.pipeline || !this.group) return;
    this.gpu.device.queue.writeBuffer(this.uniform, 0, new Float32Array([near, haze, waves ? 1 : 0, STEPS[level]]));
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
      for (let t = 0.05; t < COAST_HALF && eye[2] + sun[1] * t < 2.4; t *= 1.06) {
        if (coastHeight(eye[0] + sun[0] * t, eye[1] + sun[2] * t) > eye[2] + sun[1] * t) {
          this.hidden = true;
          break;
        }
      }
    }
    return this.hidden;
  }

  destroy(): void {
    this.destroyed = true;
    this.map.destroy();
    this.plants.destroy();
    this.shrubs.destroy();
    this.uniform.destroy();
  }
}
