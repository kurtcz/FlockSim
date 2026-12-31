// The clouds in the round (3D, from Medium up): rays through a layer of cloud, drawn small and
// joined to what earlier frames showed (shaders/clouds.wgsl). birds.wgsl lays them over its sky. They compile on
// their own after the rest, so the page never waits for them; until then, or if they fail, the painted clouds of
// birds.wgsl stand in for them.
import code from './shaders/clouds.wgsl?raw';
import type { SkyColours } from './sky';

const KM = 0.095; // to an eye height, as CLOUD_KM in birds.wgsl
// For each level of detail: how small a part of the width and height the rays are drawn at, steps along a ray, and
// steps toward the sun.
const DETAIL: Record<number, [number, number, number]> = { 2: [6, 64, 4], 3: [4, 80, 5] };
const JOINED = 2; // how small a part the joined picture is
const SHADE_SIDE = 256; // the shade on the ground, SHADE_WIDE across
const SHADE_WIDE = 24; // km, as in clouds.wgsl
const SHADE_EVERY = 8; // frames
const MAP: [number, number] = [384, 128]; // all of the clouds, for water to mirror
const STRIPS = 16; // frames in which it is all drawn anew
const WAYS = 16; // how many ways the small picture looks to one side, one a frame
const WIND = [0.04, 0.017]; // eye heights a second, as CLOUD_WIND in birds.wgsl
const DAY = 0.4; // how bright the horizon is by day, of 1
const MOON = 0.18; // how strong the moon is on the clouds, against the sun
const FADE = 1.5; // seconds they take to come in, once they are compiled

// What the shaders of birds.wgsl read of them, in a bind group of its own.
export function cloudsLayout(device: GPUDevice): GPUBindGroupLayout {
  const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  return device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, sampler: {} },
      ...[1, 2, 3].map((binding) => ({ binding, visibility, texture: {} })),
    ],
  });
}

interface Made {
  shade: GPUComputePipeline;
  march: GPURenderPipeline;
  join: GPURenderPipeline;
  bake: GPURenderPipeline;
  shadeWorld: GPUBindGroup;
  marchWorld: GPUBindGroup;
  joinWorld: GPUBindGroup;
  bakeWorld: GPUBindGroup;
  shadeOut: GPUBindGroup;
}

export interface CloudView {
  width: number; // of the canvas
  height: number;
  level: number;
  rays: Float32Array; // as Look's ray_x, ray_y and ahead, in fours
  eye: [number, number, number]; // x, height, z in eye heights
  sky: SkyColours;
  clock: number; // the clouds' own, in seconds: it may start again at 0
  land: GPUTexture | null; // the land's last picture, if its alpha tells where it is sky
}

const halton = (i: number, base: number) => {
  let r = 0;
  for (let f = 1 / base, n = i; n > 0; n = Math.floor(n / base), f /= base) r += f * (n % base);
  return r;
};

export class Clouds {
  group: GPUBindGroup; // for birds.wgsl to read
  private made: Made | null = null;
  private asked = false;
  broken = false; // they could not be made
  atOnce = false; // nothing is seen yet: they need not fade in
  private since = 0; // when they were first ready, ms
  private readonly uniform: GPUBuffer;
  private readonly data = new Float32Array(14 * 4);
  private readonly repeat: GPUSampler;
  private readonly plain: GPUSampler;
  private readonly none: GPUTexture; // in place of what is not drawn yet
  private shade?: GPUTexture;
  private map?: GPUTexture;
  private noise: GPUTexture[] = [];
  private pictures: GPUTexture[] = []; // the rays' light, how far off it is, and the joined pictures
  private joins: GPUBindGroup[] = [];
  private groups: GPUBindGroup[] = [];
  private size = '';
  private at = 0; // which of the joined pictures is the last
  private frame = 0;
  private was: number[] | null = null; // the view before
  private shaded = ''; // where the shade was last worked out
  private clock = -1;
  private readonly blown = [0, 0]; // km
  private destroyed = false;

  constructor(private readonly device: GPUDevice) {
    this.uniform = device.createBuffer({ size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.repeat = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', magFilter: 'linear', minFilter: 'linear' });
    this.plain = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.none = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    const blank = this.none.createView();
    this.group = this.reading(blank, blank, blank);
  }

  // How far they stand in for the painted clouds, 0 to 1. Asking has them compiled.
  get shown(): number {
    if (!this.asked) {
      this.asked = true;
      this.make().catch((e: unknown) => {
        this.broken = true;
        console.warn('The clouds in the round could not be made:', e);
      });
    }
    if (!this.made) return 0;
    if (this.atOnce) this.since = performance.now() - FADE * 1000;
    this.since ||= performance.now();
    return Math.min((performance.now() - this.since) / 1000 / FADE, 1);
  }

  private reading(joined: GPUTextureView, shade: GPUTextureView, map: GPUTextureView): GPUBindGroup {
    return this.device.createBindGroup({
      layout: cloudsLayout(this.device),
      entries: [this.repeat, joined, shade, map].map((resource, binding) => ({ binding, resource })),
    });
  }

  private async make(): Promise<void> {
    const { device } = this;
    const module = device.createShaderModule({ code });
    const compute = (entryPoint: string) => device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
    const draw = (entryPoint: string, targets: GPUTextureFormat[]) =>
      device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'screen_vs' },
        fragment: { module, entryPoint, targets: targets.map((format) => ({ format })) },
      });
    const [shapeCs, detailCs, weatherCs, shade, march, join, bake] = await Promise.all([
      compute('noise_shape_cs'), compute('noise_detail_cs'), compute('weather_cs'), compute('shade_cs'),
      draw('march_fs', ['rgba16float', 'r16float']), draw('join_fs', ['rgba16float']), draw('bake_fs', ['rgba16float']),
    ]);
    if (this.destroyed) return;
    const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
    const cube = (n: number) => device.createTexture({ size: [n, n, n], dimension: '3d', format: 'rgba8unorm', usage });
    const flat = (n: number) => device.createTexture({ size: [n, n], format: 'rgba8unorm', usage });
    const [shape, detail, weather] = (this.noise = [cube(96), cube(32), flat(512)]);
    this.shade = flat(SHADE_SIDE);
    this.map = device.createTexture({ size: MAP, format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    for (const [pipeline, texture, binding, groups] of [[shapeCs, shape, 0, [24, 24, 24]], [detailCs, detail, 0, [8, 8, 8]], [weatherCs, weather, 1, [64, 64, 1]]] as const) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(1, device.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries: [{ binding, resource: texture.createView() }] }));
      pass.dispatchWorkgroups(groups[0], groups[1], groups[2]);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
    const all: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: this.uniform } },
      ...[this.repeat, shape.createView(), detail.createView(), weather.createView()].map((resource, k) => ({ binding: k + 1, resource })),
    ];
    const world = (pipeline: GPUPipelineBase, count = all.length) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: all.slice(0, count) });
    this.made = {
      shade, march, join, bake,
      shadeWorld: world(shade),
      marchWorld: world(march),
      joinWorld: world(join, 1),
      bakeWorld: world(bake),
      shadeOut: device.createBindGroup({ layout: shade.getBindGroupLayout(1), entries: [{ binding: 0, resource: this.shade.createView() }] }),
    };
  }

  // The pictures that follow the canvas's size.
  private fit(made: Made, width: number, height: number, narrow: number): void {
    const size = `${width}x${height}/${narrow}`;
    if (size === this.size) return;
    this.size = size;
    this.was = null;
    for (const picture of this.pictures) picture.destroy();
    const { device, plain } = this;
    const picture = (part: number, format: GPUTextureFormat) =>
      device.createTexture({ size: [Math.ceil(width / part), Math.ceil(height / part)], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.pictures = [picture(narrow, 'rgba16float'), picture(narrow, 'r16float'), picture(JOINED, 'rgba16float'), picture(JOINED, 'rgba16float')];
    const [light, off, ...joined] = this.pictures.map((p) => p.createView());
    this.joins = joined.map((before) =>
      device.createBindGroup({ layout: made.join.getBindGroupLayout(1), entries: [light, off, before, plain].map((resource, binding) => ({ binding, resource })) }));
    this.groups = joined.map((view) => this.reading(view, this.shade!.createView(), this.map!.createView()));
  }

  // The next view is not joined to the last.
  forget(): void {
    this.was = null;
  }

  // Draws them for this frame. `timestampWrites` go to the first pass.
  draw(encoder: GPUCommandEncoder, view: CloudView, timestampWrites?: GPURenderPassTimestampWrites): void {
    const { made, device, data, blown } = this;
    if (!made) return;
    const { width, height, rays, eye, sky } = view;
    const [narrow, steps, sunSteps] = DETAIL[view.level] ?? DETAIL[2];
    this.fit(made, width, height, narrow);
    // The wind: at first as far as the painted clouds have gone.
    const gone = this.clock < 0 || view.clock < this.clock ? view.clock : view.clock - this.clock;
    this.clock = view.clock;
    blown[0] += gone * WIND[0] * KM;
    blown[1] += gone * WIND[1] * KM;

    const [light] = this.pictures;
    const k = (this.frame % WAYS) + 1;
    const now = [...rays.subarray(0, 3), 0, ...rays.subarray(4, 7), 0, ...rays.subarray(8, 11), 0, ...eye.map((e) => e * KM), 0];
    const was = this.was ?? now;
    const texel = SHADE_WIDE / SHADE_SIDE;
    const middle = [now[12], now[14]].map((x) => Math.round(x / texel) * texel);
    data.set(now, 0);
    data[11] = this.was ? 1 : 0;
    data[15] = this.frame % 1024;
    data.set(was, 16);
    data[27] = this.was && view.land ? 1 : 0;
    // Whether the deck is closed, and how stormy; how bright the day is; and how much of the sun or moon the clouds
    // get, the moon by far less. Once the sun is down, the glow it leaves over the horizon lights them from the side.
    const { dir, colour, strength, moon } = sky.light;
    const down = moon ? 0 : 1 - Math.min(Math.max((dir[1] + 0.06) / 0.12, 0), 1);
    const [r, g, b] = sky.horizon.map((c) => c ** 2.2);
    data[3] = sky.cover > 0.85 ? 1 : 0;
    data[7] = sky.storm;
    data[19] = Math.min(Math.max((0.3 * r + 0.59 * g + 0.11 * b) / DAY, 0.02), 1);
    data[23] = strength * (moon ? MOON : 1 - 0.4 * down);
    data[31] = moon ? 0.55 + 0.4 * strength : 1 - 0.45 * down;
    data.set([
      dir[0], Math.max(dir[1], 0.03), dir[2], strength, ...colour.map((c, i) => c + (sky.horizon[i] - c) * 0.5 * down), Math.min(sky.cover, 0.42 + (sky.cover - 0.42) * 0.6), // (many clouds, and still blue between them)
      ...sky.top, moon ? steps * 0.7 : steps, ...sky.horizon, moon ? sunSteps - 2 : sunSteps, // (in the dark, less of it shows)
      ...blown, ((halton(k, 2) - 0.5) * 2) / light.width, ((halton(k, 3) - 0.5) * 2) / light.height,
      light.width, light.height, ...middle,
    ], 32);
    device.queue.writeBuffer(this.uniform, 0, data);

    // What it looks like from above changes slowly, unless the eye has moved on.
    const shaded = middle.join();
    if (shaded !== this.shaded || !this.was || this.frame % SHADE_EVERY === 0) {
      this.shaded = shaded;
      const pass = encoder.beginComputePass();
      pass.setPipeline(made.shade);
      pass.setBindGroup(0, made.shadeWorld);
      pass.setBindGroup(1, made.shadeOut);
      pass.dispatchWorkgroups(SHADE_SIDE / 8, SHADE_SIDE / 8);
      pass.end();
    }
    const pass = (targets: GPUTexture[], pipeline: GPURenderPipeline, groups: GPUBindGroup[], stamps?: GPURenderPassTimestampWrites, strip?: number) => {
      const p = encoder.beginRenderPass({
        colorAttachments: targets.map((t) => ({ view: t.createView(), loadOp: strip === undefined ? ('clear' as const) : ('load' as const), storeOp: 'store' as const })),
        timestampWrites: stamps,
      });
      p.setPipeline(pipeline);
      groups.forEach((g, i) => p.setBindGroup(i, g));
      if (strip !== undefined) p.setScissorRect((strip * MAP[0]) / STRIPS, 0, MAP[0] / STRIPS, MAP[1]);
      p.draw(3);
      p.end();
    };
    const land = device.createBindGroup({ layout: made.march.getBindGroupLayout(1), entries: [{ binding: 0, resource: (view.land ?? this.none).createView() }] });
    pass(this.pictures.slice(0, 2), made.march, [made.marchWorld, land], timestampWrites);
    pass([this.pictures[3 - this.at]], made.join, [made.joinWorld, this.joins[this.at]]);
    this.at = 1 - this.at;
    this.group = this.groups[this.at];
    // All of the map at first, then a strip each frame.
    pass([this.map!], made.bake, [made.bakeWorld], undefined, this.was ? this.frame % STRIPS : undefined);
    this.was = now;
    this.frame++;
  }

  destroy(): void {
    this.destroyed = true;
    this.uniform.destroy();
    for (const texture of [this.none, this.shade, this.map, ...this.noise, ...this.pictures]) texture?.destroy();
  }
}
