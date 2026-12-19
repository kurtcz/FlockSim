// The flock on the GPU: bird state in a storage buffer, compute passes that
// sort it into a grid and step it, and a render pass that draws it straight
// from the same buffer.

import type { Gpu } from './gpu';
import common from './shaders/common.wgsl?raw';
import flockCode from './shaders/flock.wgsl?raw';
import birdsCode from './shaders/birds.wgsl?raw';
import type { SkyColours } from './sky';

const BIRD_BYTES = 16; // vec2f pos + vec2f vel
const PARAMS_BYTES = 64; // 16 four-byte fields, see Params in common.wgsl
const LOOK_BYTES = 48; // 3 vec4f, see Look in birds.wgsl
const WORKGROUP = 64;
// Grid cells are at least the view radius; on very wide or tall screens they
// grow so the grid stays within this many cells.
const MAX_CELLS = 1 << 16;

// World units: the screen is 2 tall and 2 * aspect wide.
export interface FlockSettings {
  count: number; // birds; changing it needs a new Flock
  viewRadius: number; // how far a bird sees its neighbours
  separationRadius: number; // closer than this, it moves away
  separation: number;
  alignment: number;
  cohesion: number;
  minSpeed: number;
  maxSpeed: number;
  edgeMargin: number; // birds start turning back this far inside each edge
  edgeTurn: number; // and are pushed this hard at the edge itself
  birdSize: number;
  // Sky (read by main.ts, not by the flock)
  followClock: number; // 1: the sky follows the local time; 0: it shows `hour`
  hour: number; // 0-24
}

export const defaultSettings: FlockSettings = {
  count: 10_000,
  viewRadius: 0.045,
  separationRadius: 0.012,
  separation: 2.5,
  alignment: 1.5,
  cohesion: 1.5,
  minSpeed: 0.15,
  maxSpeed: 0.3,
  edgeMargin: 0.2,
  edgeTurn: 2,
  birdSize: 0.012,
  followClock: 1,
  hour: 19,
};

export class Flock {
  readonly count: number;
  private readonly buffers: GPUBuffer[];
  private readonly params: GPUBuffer;
  private readonly paramData = new ArrayBuffer(PARAMS_BYTES);
  private readonly computeGroup: GPUBindGroup;
  private readonly passes: { pipeline: GPUComputePipeline; size: 'birds' | 'cells' | 'one' }[];
  private readonly drawPipeline: GPURenderPipeline;
  private readonly drawGroup: GPUBindGroup;
  private readonly skyPipeline: GPURenderPipeline;
  private readonly skyGroup: GPUBindGroup;
  private readonly look: GPUBuffer;
  private readonly lookData = new Float32Array(LOOK_BYTES / 4);
  private cells = 0;

  // `settings` is read every frame, so changes to it apply live (except count).
  constructor(
    private readonly gpu: Gpu,
    readonly settings: FlockSettings,
  ) {
    const { device, format } = gpu;
    const requested = Math.round(settings.count);
    const count = (this.count = Number.isFinite(requested) && requested >= 1 ? requested : defaultSettings.count);

    const storage = (size: number) =>
      device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.params = device.createBuffer({
      size: PARAMS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const birds = storage(count * BIRD_BYTES);
    const sorted = storage(count * BIRD_BYTES);
    const cellCount = storage(MAX_CELLS * 4);
    const cellStart = storage(MAX_CELLS * 4);
    const slots = storage(count * 8);
    this.look = device.createBuffer({ size: LOOK_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.buffers = [this.params, this.look, birds, sorted, cellCount, cellStart, slots];
    device.queue.writeBuffer(birds, 0, randomBirds(count, gpu.canvas.width / gpu.canvas.height || 1, this.settings));

    const visibility = GPUShaderStage.COMPUTE;
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility, buffer: { type: 'uniform' } },
        ...[1, 2, 3, 4, 5].map((binding) => ({ binding, visibility, buffer: { type: 'storage' as const } })),
      ],
    });
    this.computeGroup = device.createBindGroup({
      layout,
      entries: [this.params, birds, sorted, cellCount, cellStart, slots].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    const module = device.createShaderModule({ code: common + flockCode });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const pipeline = (entryPoint: string) =>
      device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } });
    this.passes = [
      { pipeline: pipeline('clear'), size: 'cells' },
      { pipeline: pipeline('count'), size: 'birds' },
      { pipeline: pipeline('scan'), size: 'one' },
      { pipeline: pipeline('scatter'), size: 'birds' },
      { pipeline: pipeline('fly'), size: 'birds' },
    ];

    const drawModule = device.createShaderModule({ code: common + birdsCode });
    this.drawPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: drawModule, entryPoint: 'vs' },
      fragment: { module: drawModule, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.drawGroup = device.createBindGroup({
      layout: this.drawPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: { buffer: birds } },
        { binding: 2, resource: { buffer: this.look } },
      ],
    });
    this.skyPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: drawModule, entryPoint: 'vs_sky' },
      fragment: { module: drawModule, entryPoint: 'fs_sky', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    this.skyGroup = device.createBindGroup({
      layout: this.skyPipeline.getBindGroupLayout(0),
      entries: [{ binding: 2, resource: { buffer: this.look } }],
    });
  }

  frame(dt: number, sky: SkyColours): void {
    const { device, context } = this.gpu;
    this.writeParams(dt);
    this.writeLook(sky);

    const encoder = device.createCommandEncoder();
    const compute = encoder.beginComputePass();
    compute.setBindGroup(0, this.computeGroup);
    for (const { pipeline, size } of this.passes) {
      compute.setPipeline(pipeline);
      const threads = size === 'birds' ? this.count : size === 'cells' ? this.cells : WORKGROUP;
      compute.dispatchWorkgroups(size === 'one' ? 1 : Math.ceil(threads / WORKGROUP));
    }
    compute.end();

    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: 'clear', // the sky covers every pixel
          storeOp: 'store',
        },
      ],
    });
    render.setPipeline(this.skyPipeline);
    render.setBindGroup(0, this.skyGroup);
    render.draw(3);
    render.setPipeline(this.drawPipeline);
    render.setBindGroup(0, this.drawGroup);
    render.draw(3, this.count);
    render.end();

    device.queue.submit([encoder.finish()]);
  }

  private writeLook(sky: SkyColours): void {
    this.lookData.set([...sky.top, 1, ...sky.horizon, 1, ...sky.bird, 1]);
    this.gpu.device.queue.writeBuffer(this.look, 0, this.lookData);
  }

  destroy(): void {
    for (const buffer of this.buffers) buffer.destroy();
  }

  // Field order must match Params in common.wgsl.
  private writeParams(dt: number): void {
    const s = this.settings;
    const aspect = this.gpu.canvas.width / this.gpu.canvas.height;
    let cell = s.viewRadius;
    let gridW = Math.ceil((2 * aspect) / cell);
    let gridH = Math.ceil(2 / cell);
    while (gridW * gridH > MAX_CELLS) {
      cell *= 1.25;
      gridW = Math.ceil((2 * aspect) / cell);
      gridH = Math.ceil(2 / cell);
    }
    this.cells = gridW * gridH;

    const v = new DataView(this.paramData);
    const f = (i: number, x: number) => v.setFloat32(i * 4, x, true);
    const u = (i: number, x: number) => v.setUint32(i * 4, x, true);
    f(0, aspect);
    f(1, dt);
    u(2, this.count);
    f(3, s.birdSize);
    u(4, gridW);
    u(5, gridH);
    f(6, cell);
    f(7, s.viewRadius);
    f(8, s.separationRadius);
    f(9, s.separation);
    f(10, s.alignment);
    f(11, s.cohesion);
    f(12, s.minSpeed);
    f(13, Math.max(s.minSpeed, s.maxSpeed));
    f(14, s.edgeMargin);
    f(15, s.edgeTurn);
    this.gpu.device.queue.writeBuffer(this.params, 0, this.paramData);
  }
}

function randomBirds(count: number, aspect: number, s: FlockSettings): Float32Array {
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = s.minSpeed + Math.random() * (s.maxSpeed - s.minSpeed);
    data[i * 4] = (Math.random() * 2 - 1) * aspect;
    data[i * 4 + 1] = Math.random() * 2 - 1;
    data[i * 4 + 2] = Math.cos(angle) * speed;
    data[i * 4 + 3] = Math.sin(angle) * speed;
  }
  return data;
}
