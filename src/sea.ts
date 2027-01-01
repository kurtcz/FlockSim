// The open sea with waves that stand up and break into foam, raised by the wind:
// the waves are worked out on the GPU (waves.wgsl) and drawn as a mesh
// (sea.wgsl) over the sky's picture, which stays one full-screen triangle. Until
// it is ready, wherever it can't be had, and at Low where it is too slow (see
// Flock.judgeSea), the flat sea of birds.wgsl shows.
// docs/dynamic-sea.md has why it is done so and what it costs.
import type { Gpu } from './gpu';
import type { Vec3 } from './camera';
import { cloudsLayout } from './clouds';
import seaCode from './shaders/sea.wgsl?raw';
import probeCode from './shaders/waves-probe.wgsl?raw';
import smallerCode from './shaders/waves-smaller.wgsl?raw';
import wavesCode from './shaders/waves.wgsl?raw';

export const SEA_SHADERS = [wavesCode, smallerCode, seaCode, probeCode];

const EYE_HEIGHT = 95; // metres to an eye height (as in sea.wgsl)
const PERIOD = 1000; // seconds (as in waves.wgsl)
const GRAVITY = 9.81;
const SIZES = [700, 113, 17.3]; // the sides of the squares of waves, metres
const LEAN = 1.4; // how far the crests lean together: 0 round, more sharper
const FAR = 60_000; // metres to the mesh's last ring
const SPRAY_FROM = 8; // metres a second (as in vs_spray)
const DOME = 192; // the mirrored sky, pixels across
const FADE = 1.5; // seconds until the waves have taken the flat sea's place
const EASE = 5; // seconds or so for the sea to follow a new wind
// An old swell runs under the wind's own waves, so a calm sea still breathes.
const SWELL_LONG = 85; // metres from crest to crest
const SWELL_HIGH = 0.6; // metres (see wavesHigh)
// How far below the flat sea's level the waves' middle lies at the coast, in metres:
// the tide there can't fall as the wind rises.
const SINK_COAST = 1.5;
// The wind in metres a second for the sky's `wind` of 0 to 1.
const WINDS_BLOW = [[0, 2.5], [0.12, 5], [0.45, 11.5], [1, 22]];

// By the level of detail (1 to 3): points along the side of a square, how many
// squares, the mesh's rings and columns, and how many puffs of spray there can be.
interface Fineness { n: number; squares: number; rings: number; columns: number; spray: number }
const FINENESS: Fineness[] = [
  { n: 256, squares: 2, rings: 256, columns: 448, spray: 6000 }, // (0 isn't used)
  { n: 128, squares: 2, rings: 192, columns: 320, spray: 2000 },
  { n: 256, squares: 2, rings: 256, columns: 448, spray: 6000 },
  { n: 256, squares: 3, rings: 384, columns: 640, spray: 16000 },
];

const UNIFORM_FLOATS = 40; // Waves in waves.wgsl
const PROBES = 64; // points whose height can be asked for (as POINTS in waves-probe.wgsl)

export function windBlows(strength: number): number {
  for (let k = 1; k < WINDS_BLOW.length; k++) {
    const [s0, u0] = WINDS_BLOW[k - 1];
    const [s1, u1] = WINDS_BLOW[k];
    if (strength <= s1) return u0 + ((u1 - u0) * Math.max(strength - s0, 0)) / (s1 - s0);
  }
  return WINDS_BLOW[WINDS_BLOW.length - 1][1];
}

// How far the wind has blown over the sea: far enough, up to a limit, to raise
// about the waves that such a wind has.
const fetchOf = (wind: number) => Math.min(1760 * wind * wind, 200_000);

// The height of the waves in a wind of `wind` metres a second: of the highest
// third, from trough to crest, as sailors give it. (The sum of variance() in waves.wgsl.)
export function wavesHigh(wind: number): number {
  const fetch = fetchOf(wind);
  const peak = 22 * Math.cbrt((GRAVITY * GRAVITY) / (wind * fetch));
  const level = 0.076 * ((wind * wind) / (fetch * GRAVITY)) ** 0.22;
  let sum = (SWELL_HIGH / 4) ** 2;
  const step = peak / 40;
  for (let w = peak / 2; w < peak * 8; w += step) {
    const wide = w <= peak ? 0.07 : 0.09;
    const s = ((level * GRAVITY * GRAVITY) / w ** 5) * Math.exp(-1.25 * (peak / w) ** 4);
    sum += s * 3.3 ** Math.exp(-0.5 * ((w - peak) / (wide * peak)) ** 2) * step;
  }
  return 4 * Math.sqrt(sum);
}

interface Compute { layout: GPUBindGroupLayout; raise: GPUComputePipeline; evolve: GPUComputePipeline; rows: GPUComputePipeline; columns: GPUComputePipeline; gather: GPUComputePipeline; smaller: GPUComputePipeline }
interface Drawing { layout: GPUBindGroupLayout; dome: GPURenderPipeline; mesh: GPURenderPipeline; spray: GPURenderPipeline }
const computes = new WeakMap<GPUDevice, Map<number, Promise<Compute>>>();
const drawings = new WeakMap<GPUDevice, Promise<Drawing>>();

// The pipelines that work out squares of `n` by `n`, compiled once for each device.
function computeFor(device: GPUDevice, n: number): Promise<Compute> {
  const made = computes.get(device) ?? new Map<number, Promise<Compute>>();
  computes.set(device, made);
  let promise = made.get(n);
  if (!promise) made.set(n, (promise = compileWaves(device, n)));
  return promise;
}

async function compileWaves(device: GPUDevice, n: number): Promise<Compute> {
  const visibility = GPUShaderStage.COMPUTE;
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: { type: 'uniform' } },
      ...[1, 2, 3, 4].map((binding) => ({ binding, visibility, buffer: { type: 'storage' as const } })),
      ...[5, 6].map((binding) => ({ binding, visibility, storageTexture: { format: 'rgba16float' as const, viewDimension: '2d-array' as const } })),
    ],
  });
  const code = wavesCode.replace('const N = 256u', `const N = ${n}u`).replace('const LOG_N = 8u', `const LOG_N = ${Math.log2(n)}u`);
  const module = device.createShaderModule({ code });
  const all = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const waves = (entryPoint: string, constants?: Record<string, number>) =>
    device.createComputePipelineAsync({ layout: all, compute: { module, entryPoint, constants } });
  const [raise, evolve, rows, columns, gather, smaller] = await Promise.all([
    waves('raise'),
    waves('evolve'),
    waves('transform', { ALONG: 1 }),
    waves('transform', { ALONG: 0 }),
    waves('gather'),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: smallerCode }), entryPoint: 'smaller' } }),
  ]);
  return { layout, raise, evolve, rows, columns, gather, smaller };
}

// `struct Waves` of waves.wgsl, for the shaders that read its uniform.
function wavesStruct(): string {
  const waves = wavesCode.slice(wavesCode.indexOf('struct Waves'));
  return waves.slice(0, waves.indexOf('}') + 1);
}

// `skyCode`: birds.wgsl and what it needs, for the sky in it.
function drawingFor({ device, format }: Gpu, skyCode: string, depth: GPUTextureFormat): Promise<Drawing> {
  let promise = drawings.get(device);
  if (!promise) drawings.set(device, (promise = compileDrawing(device, format, skyCode, depth)));
  return promise;
}

async function compileDrawing(device: GPUDevice, format: GPUTextureFormat, skyCode: string, depth: GPUTextureFormat): Promise<Drawing> {
  const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const struct = wavesStruct();
  const module = device.createShaderModule({ code: `${skyCode}\n${struct}\n${seaCode}` });
  const sky = [
    { binding: 2, visibility, buffer: { type: 'uniform' as const } },
    { binding: 20, visibility, texture: {} },
  ];
  const clouds = cloudsLayout(device); // the clouds in the round, as birds.wgsl reads them
  const domeLayout = device.createBindGroupLayout({ entries: sky });
  const layout = device.createBindGroupLayout({
    entries: [
      ...sky,
      { binding: 50, visibility, buffer: { type: 'uniform' } },
      { binding: 51, visibility, texture: { viewDimension: '2d-array' } },
      { binding: 52, visibility, texture: { viewDimension: '2d-array' } },
      { binding: 53, visibility, sampler: {} },
      { binding: 54, visibility, texture: {} },
      { binding: 55, visibility, sampler: {} },
      { binding: 56, visibility, texture: {} },
    ],
  });
  const over: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const [dome, mesh, spray] = await Promise.all([
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [domeLayout, clouds] }),
      vertex: { module, entryPoint: 'vs_sky' },
      fragment: { module, entryPoint: 'fs_dome', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout, clouds] }),
      vertex: { module, entryPoint: 'vs_waves' },
      fragment: {
        module,
        entryPoint: 'fs_waves',
        targets: [{ format, blend: over }],
      },
      primitive: { topology: 'triangle-strip' },
      depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' },
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout, clouds] }),
      vertex: { module, entryPoint: 'vs_spray' },
      fragment: { module, entryPoint: 'fs_spray', targets: [{ format, blend: over }] },
      primitive: { topology: 'triangle-strip' },
      depthStencil: { format: depth, depthWriteEnabled: false, depthCompare: 'less' },
    }),
  ]);
  return { layout, dome, mesh, spray };
}

// The squares of waves at one fineness.
interface Squares {
  fine: Fineness;
  pipelines: Compute;
  buffers: GPUBuffer[];
  textures: GPUTexture[];
  group: GPUBindGroup;
  smaller: [number, GPUBindGroup][]; // the size drawn into, and what with
  drawing: GPUBindGroup;
}

export interface SeaView {
  wind: number; // the sky's, 0 to 1
  way: number; // which way it blows, radians from x toward z
  storm: number; // 0 to 1
  rain: number;
  atOnce: boolean; // not fading in over the flat sea, as nobody sees it yet
  eye: [number, number, number]; // x, z and height in eye heights (Flock.sea)
  rays: [Vec3, Vec3, Vec3]; // View.viewRays
  coast: boolean; // whether the shore of the coast's map is there (see Sea.shore)
}

export class Sea {
  private readonly device: GPUDevice;
  private readonly uniform: GPUBuffer;
  private readonly data = new Float32Array(UNIFORM_FLOATS);
  private readonly dome: GPUTexture;
  private domeGroup?: GPUBindGroup;
  private drawing?: Drawing;
  private squares?: Squares;
  private wanted = 0; // the level last asked for
  private failed = false;
  private destroyed = false;
  private wind = -1; // metres a second; -1 before the first frame
  private way = 0;
  private raisedFor = [-1, 0]; // the wind and way the waves were last raised for
  private high = 0;
  private shown = 0;
  private lastTime = 0;
  private visible = false;
  private coast = false;
  private map?: GPUTexture;
  private readonly noMap: GPUTexture;
  // How high the water stands at the points last asked for (see probe): worked
  // out on the GPU, read back a frame or two later.
  private probing?: {
    pipeline: GPUComputePipeline; points: GPUBuffer; high: GPUBuffer; read: GPUBuffer;
    group?: GPUBindGroup; of?: Squares;
  };
  private readonly asked = new Float32Array(PROBES * 4);
  private asking = 0;
  private reading: 'free' | 'copied' | 'mapping' = 'free';
  private readonly found = new Float32Array(PROBES);

  constructor(gpu: Gpu, private readonly look: GPUBuffer, private readonly noise: GPUTexture, skyCode: string, depth: GPUTextureFormat) {
    const { device } = gpu;
    this.device = device;
    this.uniform = device.createBuffer({ size: UNIFORM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.dome = device.createTexture({ size: [DOME, DOME], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.noMap = device.createTexture({ size: [1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING });
    drawingFor(gpu, skyCode, depth).then((drawing) => {
      if (this.destroyed) return;
      this.domeGroup = device.createBindGroup({ layout: drawing.dome.getBindGroupLayout(0), entries: this.sky() });
      this.drawing = drawing;
      this.refine();
    }, this.fail);
  }

  // Whether it can be drawn yet, whether it never can be, and whether the waves are all there is to see of it.
  get ready(): boolean {
    return !!this.squares && !this.failed;
  }
  get broken(): boolean {
    return this.failed;
  }
  get whole(): boolean {
    return this.ready && this.shown >= 1;
  }

  // Asks how high the water stands at some points (x and z by turns, in eye heights).
  probe(points: ArrayLike<number>): void {
    this.asking = Math.min(points.length / 2, PROBES);
    for (let k = 0; k < this.asking; k++) {
      this.asked[k * 4] = points[k * 2] * EYE_HEIGHT;
      this.asked[k * 4 + 1] = points[k * 2 + 1] * EYE_HEIGHT;
    }
  }

  // The height over the sea's mean level at the `k`th point asked, in eye heights.
  heightAt(k: number): number {
    return this.found[k] / EYE_HEIGHT;
  }

  private measure(encoder: GPUCommandEncoder, squares: Squares): void {
    const probing = this.probing;
    // What was copied last time has been sent to the GPU by now.
    if (probing && this.reading === 'copied') {
      this.reading = 'mapping';
      probing.read.mapAsync(GPUMapMode.READ).then(() => {
        this.found.set(new Float32Array(probing.read.getMappedRange()));
        probing.read.unmap();
        this.reading = 'free';
      }, () => {}); // (destroyed)
    }
    if (!this.asking || this.reading !== 'free') return;
    if (!probing) {
      const module = this.device.createShaderModule({ code: `${wavesStruct()}\n${probeCode}` });
      const buffer = (size: number, usage: number) => this.device.createBuffer({ size, usage });
      this.probing = {
        pipeline: this.device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'probe' } }),
        points: buffer(PROBES * 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
        high: buffer(PROBES * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
        read: buffer(PROBES * 4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST),
      };
      return this.measure(encoder, squares);
    }
    if (probing.of !== squares) {
      probing.of = squares;
      probing.group = this.device.createBindGroup({
        layout: probing.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: squares.textures[0].createView({ dimension: '2d-array' }) },
          { binding: 2, resource: this.device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) },
          { binding: 3, resource: { buffer: probing.points } },
          { binding: 4, resource: { buffer: probing.high } },
        ],
      });
    }
    this.device.queue.writeBuffer(probing.points, 0, this.asked);
    const pass = encoder.beginComputePass();
    pass.setPipeline(probing.pipeline);
    pass.setBindGroup(0, probing.group!);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(probing.high, 0, probing.read, 0, PROBES * 4);
    this.reading = 'copied';
  }

  // The coast's map, once there is one: how near the shore is (see coast-map.ts).
  set shore(map: GPUTexture) {
    if (map === this.map) return;
    this.map = map;
    if (this.squares && this.drawing) this.squares.drawing = this.drawingGroup(this.squares.textures, this.drawing);
  }

  // The level of detail, 1 to 3.
  set level(level: number) {
    if (level === this.wanted) return;
    this.wanted = level;
    this.refine();
  }

  private readonly fail = (why: unknown) => {
    if (this.destroyed) return;
    console.warn('No waves on the sea:', why);
    this.failed = true;
  };

  private refine(): void {
    const level = this.wanted;
    if (!this.drawing || !level) return;
    computeFor(this.device, FINENESS[level].n).then((pipelines) => {
      if (this.destroyed || level !== this.wanted) return;
      const old = this.squares;
      this.squares = this.makeSquares(FINENESS[level], pipelines, this.drawing!);
      this.raisedFor = [-1, 0];
      if (old) this.drop(old);
    }).catch(this.fail);
  }

  private sky(): GPUBindGroupEntry[] {
    return [
      { binding: 2, resource: { buffer: this.look } },
      { binding: 20, resource: this.noise.createView() },
    ];
  }

  private makeSquares(fine: Fineness, pipelines: Compute, drawing: Drawing): Squares {
    const { device } = this;
    const { n, squares } = fine;
    const points = n * n * squares;
    const buffer = (bytes: number) => device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const buffers = [buffer(points * 16), buffer(points * 16), buffer(points * 32), buffer(points * 4)];
    device.queue.writeBuffer(buffers[0], 0, drawNumbers(n, squares));
    const sizes = Math.log2(n) - 1;
    const textures = [0, 1].map(() =>
      device.createTexture({
        size: [n, n, squares],
        mipLevelCount: sizes,
        format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      }),
    );
    const one = (texture: GPUTexture, level: number) => texture.createView({ dimension: '2d-array', baseMipLevel: level, mipLevelCount: 1 });
    const group = device.createBindGroup({
      layout: pipelines.layout,
      entries: [
        ...[this.uniform, ...buffers].map((b, binding) => ({ binding, resource: { buffer: b } })),
        ...textures.map((t, k) => ({ binding: 5 + k, resource: one(t, 0) })),
      ],
    });
    const smaller: Squares['smaller'] = [];
    for (let level = 1; level < sizes; level++) {
      const views = [one(textures[0], level - 1), one(textures[1], level - 1), one(textures[0], level), one(textures[1], level)];
      smaller.push([n >> level, device.createBindGroup({
        layout: pipelines.smaller.getBindGroupLayout(0),
        entries: views.map((resource, binding) => ({ binding, resource })),
      })]);
    }
    return {
      fine, pipelines, buffers, textures, group, smaller,
      drawing: this.drawingGroup(textures, drawing),
    };
  }

  private drawingGroup(textures: GPUTexture[], drawing: Drawing): GPUBindGroup {
    const { device } = this;
    const linear = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;
    return device.createBindGroup({
      layout: drawing.layout,
      entries: [
        ...this.sky(),
        { binding: 50, resource: { buffer: this.uniform } },
        { binding: 51, resource: textures[0].createView({ dimension: '2d-array' }) },
        { binding: 52, resource: textures[1].createView({ dimension: '2d-array' }) },
        { binding: 53, resource: device.createSampler({ ...linear, addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }) },
        { binding: 54, resource: this.dome.createView() },
        { binding: 55, resource: device.createSampler(linear) },
        { binding: 56, resource: (this.map ?? this.noMap).createView() },
      ],
    });
  }

  // Moves the waves on to now and works them out, and the sky they mirror: before
  // the pass that draw() draws in, and after `clouds`, the clouds in the round, are worked out.
  update(encoder: GPUCommandEncoder, view: SeaView, clouds: GPUBindGroup, timed?: GPUComputePassTimestampWrites): void {
    const { squares, drawing, domeGroup } = this;
    if (!squares || !drawing || !domeGroup) return;
    const now = performance.now() / 1000;
    const since = Math.min(Math.max(now - this.lastTime, 0), 0.1);
    this.lastTime = now;
    const blows = windBlows(view.wind);
    if (this.wind < 0) this.wind = blows;
    this.wind += (blows - this.wind) * (1 - Math.exp(-since / EASE));
    if (Math.abs(blows - this.wind) < 0.01) this.wind = blows;
    this.way = view.way;
    this.coast = view.coast;
    this.shown = view.atOnce ? 1 : Math.min(this.shown + since / FADE, 1);
    const raise = this.raisedFor[0] !== this.wind || this.raisedFor[1] !== this.way;
    if (raise) {
      this.raisedFor = [this.wind, this.way];
      this.high = wavesHigh(this.wind);
    }
    this.writeWaves(view, squares.fine, now % PERIOD, since);

    const { n, squares: count } = squares.fine;
    const { pipelines } = squares;
    const pass = encoder.beginComputePass({ timestampWrites: timed });
    pass.setBindGroup(0, squares.group);
    const each = (pipeline: GPUComputePipeline, x: number, y: number, z = 1) => {
      pass.setPipeline(pipeline);
      pass.dispatchWorkgroups(x, y, z);
    };
    if (raise) each(pipelines.raise, n / 8, n / 8, count);
    each(pipelines.evolve, n / 8, n / 8, count);
    each(pipelines.rows, n, count);
    each(pipelines.columns, n, count);
    each(pipelines.gather, n / 8, n / 8, count);
    for (const [size, group] of squares.smaller) {
      pass.setBindGroup(0, group);
      each(pipelines.smaller, Math.ceil(size / 8), Math.ceil(size / 8), count);
    }
    pass.end();
    this.measure(encoder, squares);
    if (!this.visible) return;
    const dome = encoder.beginRenderPass({ colorAttachments: [{ view: this.dome.createView(), loadOp: 'clear', storeOp: 'store' }] });
    dome.setPipeline(drawing.dome);
    dome.setBindGroup(0, domeGroup);
    dome.setBindGroup(1, clouds);
    dome.draw(3);
    dome.end();
  }

  // Over the sky, in a pass whose depth is still clear, with the clouds bound.
  draw(pass: GPURenderPassEncoder): void {
    const { squares, drawing } = this;
    if (!squares || !drawing || !this.visible) return;
    pass.setPipeline(drawing.mesh);
    pass.setBindGroup(0, squares.drawing);
    pass.draw(2 * (squares.fine.columns + 1), squares.fine.rings);
    // Spray, where there is wind enough to break the waves, or a shore that does.
    if (this.wind < SPRAY_FROM && !this.coast) return;
    pass.setPipeline(drawing.spray);
    pass.draw(4, squares.fine.spray);
  }

  private writeWaves(view: SeaView, fine: Fineness, time: number, since: number): void {
    const { wind, way } = this;
    const [x, y, ahead] = view.rays;
    const high = this.high;
    const above = view.eye[2] * EYE_HEIGHT;
    const angle = seaAngle(view.rays);
    this.visible = angle > 0;
    const over = (v: Vec3) => v.map((c) => c / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2));
    const swell = (2 * Math.PI) / SWELL_LONG;
    this.data.set([
      ...over(x), 0,
      ...over(y), 0,
      ...ahead, seaNear(view.eye[2]),
      view.eye[0] * EYE_HEIGHT, above + (view.coast ? SINK_COAST : 0), view.eye[1] * EYE_HEIGHT, this.shown,
      time, since, LEAN, Math.min(Math.max((wind - 4) / 8, 0), 1),
      wind, Math.cos(way), Math.sin(way), high,
      ...SIZES, fine.squares,
      swell * Math.cos(way + 0.9), swell * Math.sin(way + 0.9), (SWELL_HIGH / 4) ** 2, fetchOf(wind),
      angle, Math.max(14, above * 0.25), fine.rings, fine.columns,
      Math.max(3, above * 0.08), FAR, seaHaze(view.storm, view.rain), view.coast ? 1 : 0,
    ]);
    this.device.queue.writeBuffer(this.uniform, 0, this.data);
  }

  private drop(squares: Squares): void {
    for (const buffer of squares.buffers) buffer.destroy();
    for (const texture of squares.textures) texture.destroy();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.squares) this.drop(this.squares);
    this.uniform.destroy();
    this.probing?.points.destroy();
    this.probing?.high.destroy();
    this.probing?.read.destroy();
    this.dome.destroy();
    this.noMap.destroy();
  }
}

// Where the mesh's depth begins for an eye `height` eye heights up, and how far one sees before haze hides 63%: metres.
export const seaNear = (height: number) => Math.min(Math.max(height * EYE_HEIGHT * 0.1, 0.3), 3);
export const seaHaze = (storm: number, rain: number) => 6000 / (1 + 2.2 * storm + 1.2 * rain);

// How far to either side of straight ahead the sea is in view, in radians; 0, not at all.
function seaAngle([x, y, ahead]: [Vec3, Vec3, Vec3]): number {
  const facing = Math.atan2(ahead[0], ahead[2]);
  // Straight down in view: the sea lies all round.
  const size = (v: Vec3) => v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
  if (ahead[1] < 0 && Math.abs(y[1] / size(y)) <= -ahead[1] && Math.abs(x[1] / size(x)) <= -ahead[1]) return Math.PI;
  let most = 0;
  const STEPS = 16;
  for (let k = 0; k <= STEPS; k++) {
    const s = (k / STEPS) * 2 - 1;
    for (const [sx, sy] of [[s, -1], [s, 1], [-1, s], [1, s]]) {
      const d = [0, 1, 2].map((i) => ahead[i] + x[i] * sx + y[i] * sy);
      if (d[1] > 0.02 * Math.hypot(d[0], d[1], d[2])) continue;
      const turn = Math.atan2(d[0], d[2]) - facing;
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
    }
  }
  return most && Math.min(most * 1.1 + 0.08, Math.PI);
}

// Two random numbers from a bell curve for each wave, always the same ones; and
// after them the two of the wave that runs the other way, the second turned round,
// as the sum of the waves has to be a real number.
function drawNumbers(n: number, squares: number): Float32Array<ArrayBuffer> {
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const bell = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const out = new Float32Array(n * n * squares * 4);
  for (let c = 0; c < squares; c++) {
    const own = Float32Array.from({ length: n * n * 2 }, bell);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const at = (j * n + i) * 2;
        const against = (((n - j) % n) * n + ((n - i) % n)) * 2;
        out.set([own[at], own[at + 1], own[against], -own[against + 1]], c * n * n * 4 + at * 2);
      }
    }
  }
  return out;
}
