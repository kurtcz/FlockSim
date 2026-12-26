// A test page for volumetric clouds (clouds-test.html; not part of the published site): how they look and what
// they cost, before anything is built into the app. The drawing is in shaders/clouds-test.wgsl. The address may
// set where it starts: ?hour=14&cover=0.5&yaw=0&pitch=12&up=0.095&detail=3&wind=8&bare=1
import { initGpu } from './gpu';
import { skyAt } from './sky';
import code from './shaders/clouds-test.wgsl?raw';

const ask = new URLSearchParams(location.search);
const number = (name: string, usual: number) => (ask.has(name) ? Number(ask.get(name)) : usual);
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const settings = { hour: number('hour', 14), cover: number('cover', 0.5), wind: number('wind', 8), detail: number('detail', 3) };
let yaw = (number('yaw', 0) * Math.PI) / 180;
let pitch = (number('pitch', 12) * Math.PI) / 180;
const eye = [number('x', 0), number('up', 0.095), number('z', 0)];

// Per detail: rays for how small a part of the width and height, steps along a ray, steps toward the sun,
// and how small a part the joined picture is.
const DETAIL: Record<number, [number, number, number, number]> = { 3: [4, 80, 5, 2], 2: [6, 64, 4, 2] };

// Blue noise, 64 by 64 and repeating, by void and cluster: value after value goes to the place that is furthest
// from those that have one.
function blueNoise(): Uint8Array<ArrayBuffer> {
  const n = 64;
  const near = new Float32Array(n * n); // how crowded each place is
  const out = new Uint8Array(n * n);
  const apart = (d: number) => Math.min(d, n - d);
  const weight = Float32Array.from({ length: n * n }, (_, i) => Math.exp(-(apart(i % n) ** 2 + apart(Math.floor(i / n)) ** 2) / (2 * 1.9 ** 2)));
  for (let i = 0; i < n * n; i++) near[i] = Math.random() * 1e-3;
  for (let k = 0; k < n * n; k++) {
    let best = 0;
    for (let i = 1; i < n * n; i++) if (near[i] < near[best]) best = i;
    out[best] = Math.floor((k * 256) / (n * n));
    const [bx, by] = [best % n, Math.floor(best / n)];
    near[best] = Infinity;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) near[y * n + x] += weight[((y - by + n) % n) * n + ((x - bx + n) % n)];
  }
  return out;
}

async function start(): Promise<void> {
  const canvas = byId<HTMLCanvasElement>('view');
  const { device, context, format } = await initGpu(canvas);
  const timed = device.features.has('timestamp-query');
  const module = device.createShaderModule({ code });

  const T = GPUTextureUsage;
  const cube = (n: number) => device.createTexture({ size: [n, n, n], dimension: '3d', format: 'rgba8unorm', usage: T.STORAGE_BINDING | T.TEXTURE_BINDING });
  const flat = (n: number) => device.createTexture({ size: [n, n], format: 'rgba8unorm', usage: T.STORAGE_BINDING | T.TEXTURE_BINDING });
  const shape = cube(96);
  const detail = cube(32);
  const weather = flat(512);
  const shade = flat(256);
  const blue = device.createTexture({ size: [64, 64], format: 'r8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST });
  device.queue.writeTexture({ texture: blue }, blueNoise(), { bytesPerRow: 64 }, [64, 64]);
  const skyMap = device.createTexture({ size: [384, 128], format: 'rgba16float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
  const repeat = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', magFilter: 'linear', minFilter: 'linear' });
  const plain = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

  const compute = (entryPoint: string) => device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
  const draw = (entryPoint: string, targets: GPUTextureFormat[]) =>
    device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module, entryPoint: 'screen_vs' },
      fragment: { module, entryPoint, targets: targets.map((f) => ({ format: f })) },
    });
  const [shapeCs, detailCs, weatherCs, shadeCs, marchFs, joinFs, bakeFs, showFs] = await Promise.all([
    compute('noise_shape_cs'), compute('noise_detail_cs'), compute('weather_cs'), compute('shade_cs'),
    draw('march_fs', ['rgba16float', 'r16float']), draw('join_fs', ['rgba16float']), draw('bake_fs', ['rgba16float']), draw('show_fs', [format]),
  ]);

  {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    for (const [pipeline, texture, binding, groups] of [[shapeCs, shape, 0, [24, 24, 24]], [detailCs, detail, 0, [8, 8, 8]], [weatherCs, weather, 1, [64, 64, 1]]] as const) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(1, device.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries: [{ binding, resource: texture.createView() }] }));
      pass.dispatchWorkgroups(groups[0], groups[1], groups[2]);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  const uniform = device.createBuffer({ size: 13 * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const all: GPUBindGroupEntry[] = [
    { binding: 0, resource: { buffer: uniform } },
    { binding: 1, resource: repeat },
    { binding: 2, resource: shape.createView() },
    { binding: 3, resource: detail.createView() },
    { binding: 4, resource: weather.createView() },
    { binding: 5, resource: blue.createView() },
  ];
  const world = (pipeline: GPUPipelineBase, count: number) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: all.slice(0, count) });
  const shadeWorld = world(shadeCs, 5);
  const marchWorld = world(marchFs, 6);
  const bakeWorld = world(bakeFs, 6);
  const joinWorld = world(joinFs, 1);
  const showWorld = world(showFs, 2);
  const shadeOut = device.createBindGroup({ layout: shadeCs.getBindGroupLayout(1), entries: [{ binding: 0, resource: shade.createView() }] });

  // The pictures that follow the canvas's size.
  let made = '';
  let old: GPUTexture[] = [];
  let small!: GPUTexture, off!: GPUTexture, kept!: GPUTexture[];
  let joinGroups!: GPUBindGroup[], showGroups!: GPUBindGroup[];
  let known = false;
  const fit = (narrow: number, joined: number) => {
    const key = `${canvas.width}x${canvas.height}/${narrow}/${joined}`;
    if (key === made) return;
    made = key;
    known = false;
    old.forEach((t) => t.destroy());
    const make = (part: number, f: GPUTextureFormat) =>
      device.createTexture({ size: [Math.ceil(canvas.width / part), Math.ceil(canvas.height / part)], format: f, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
    small = make(narrow, 'rgba16float');
    off = make(narrow, 'r16float');
    kept = [make(joined, 'rgba16float'), make(joined, 'rgba16float')];
    old = [small, off, ...kept];
    joinGroups = kept.map((k) =>
      device.createBindGroup({ layout: joinFs.getBindGroupLayout(1), entries: [small.createView(), off.createView(), k.createView(), plain].map((resource, binding) => ({ binding, resource })) }));
    showGroups = kept.map((k) =>
      device.createBindGroup({ layout: showFs.getBindGroupLayout(1), entries: [k.createView(), plain, shade.createView(), skyMap.createView()].map((resource, binding) => ({ binding, resource })) }));
  };

  // GPU time: the clouds (from the first of their passes to the end of the last: they overlap, so their own times
  // cannot be added up), and the whole picture.
  const stamps = timed ? device.createQuerySet({ type: 'timestamp', count: 10 }) : undefined;
  const resolve = device.createBuffer({ size: 80, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const read = device.createBuffer({ size: 80, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const times: number[][] = [];
  const stamp = (k: number) => (stamps ? { timestampWrites: { querySet: stamps, beginningOfPassWriteIndex: 2 * k, endOfPassWriteIndex: 2 * k + 1 } } : {});

  // What can be tried out: blue noise or plain, the mirrored sky or none, and more, fewer, longer or shorter steps.
  const tries = { blue: number('blue', 0), bake: number('bake', 1), steps: number('steps', 0), stride: number('stride', 1) };
  const wind = [number('blown', 0), 0];
  let frame = 0;
  let was: number[][] = [];
  const picture = (seconds: number) => {
    const [narrow, steps, sunSteps, joined] = DETAIL[settings.detail] ?? DETAIL[3];
    fit(narrow, joined);
    wind[0] += (seconds * settings.wind) / 1000;
    wind[1] += (seconds * settings.wind * 0.4) / 1000;
    const sky = skyAt(settings.hour);
    const tall = Math.tan((number('fov', 60) * Math.PI) / 360);
    const wide = (tall * canvas.width) / canvas.height;
    const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
    const now = [[cy * wide, 0, sy * wide], [-sy * sp * tall, cp * tall, cy * sp * tall], [sy * cp, sp, -cy * cp], [...eye]];
    if (!known) was = now;
    // Halton's points: over 16 frames the rays look through every part of a small pixel.
    const halton = (i: number, base: number) => {
      let r = 0;
      for (let f = 1 / base, n = i; n > 0; n = Math.floor(n / base), f /= base) r += f * (n % base);
      return r;
    };
    const k = (frame % 16) + 1;
    const jitter = [((halton(k, 2) - 0.5) * 2) / small.width, ((halton(k, 3) - 0.5) * 2) / small.height];
    device.queue.writeBuffer(uniform, 0, new Float32Array([
      ...now[0], 0, ...now[1], 0, ...now[2], known ? 1 : 0, ...now[3], frame % 1024,
      ...was[0], tries.blue, ...was[1], tries.stride, ...was[2], 0, ...was[3], 0,
      ...sky.light.dir, sky.light.strength * (sky.light.moon ? 0.12 : 1), ...sky.light.colour, settings.cover,
      ...sky.top, tries.steps || steps, ...sky.horizon, sunSteps, ...wind, ...jitter,
    ]));
    was = now;
    const from = frame % 2;
    const encoder = device.createCommandEncoder();
    const c = encoder.beginComputePass(stamp(0));
    c.setPipeline(shadeCs);
    c.setBindGroup(0, shadeWorld);
    c.setBindGroup(1, shadeOut);
    c.dispatchWorkgroups(32, 32);
    c.end();
    const pass = (n: number, views: GPUTextureView[], pipeline: GPURenderPipeline, groups: GPUBindGroup[], strip?: [number, number]) => {
      const p = encoder.beginRenderPass({ colorAttachments: views.map((view) => ({ view, loadOp: strip ? ('load' as const) : ('clear' as const), storeOp: 'store' as const })), ...stamp(n) });
      p.setPipeline(pipeline);
      groups.forEach((g, i) => p.setBindGroup(i, g));
      if (strip) p.setScissorRect(strip[0], 0, strip[1], skyMap.height);
      p.draw(3);
      p.end();
    };
    pass(1, [small.createView(), off.createView()], marchFs, [marchWorld]);
    pass(2, [kept[1 - from].createView()], joinFs, [joinWorld, joinGroups[from]]);
    // The mirrored sky: all of it at first, then a sixteenth each frame.
    const wide16 = skyMap.width / 16;
    if (tries.bake) pass(3, [skyMap.createView()], bakeFs, [bakeWorld], known ? [(frame % 16) * wide16, wide16] : [0, skyMap.width]);
    pass(tries.bake ? 4 : 3, [context.getCurrentTexture().createView()], showFs, [showWorld, showGroups[1 - from]]);
    const reads = stamps && read.mapState === 'unmapped';
    if (stamps && reads) {
      encoder.resolveQuerySet(stamps, 0, 10, resolve, 0);
      encoder.copyBufferToBuffer(resolve, 0, read, 0, 80);
    }
    device.queue.submit([encoder.finish()]);
    if (reads)
      void read.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(read.getMappedRange().slice(0));
        read.unmap();
        times.push((tries.bake ? [t[7], t[9]] : [t[5], t[7]]).map((end) => Number(end - t[0]) / 1e6));
        if (times.length > 120) times.shift();
      });
    known = true;
    frame++;
  };
  const median = (n: number) => times.map((t) => t[n]).sort((a, b) => a - b)[times.length >> 1] ?? 0;

  // --- The panel, the keys and the mouse ---
  for (const name of ['hour', 'cover', 'wind', 'detail'] as const) {
    const el = byId<HTMLInputElement>(name);
    el.value = String(settings[name]);
    el.addEventListener('input', () => {
      settings[name] = Number(el.value);
      times.length = 0;
    });
  }
  byId<HTMLSelectElement>('place').addEventListener('change', (e) => {
    eye[1] = Number((e.target as HTMLSelectElement).value);
    pitch = eye[1] > 2.7 ? -0.35 : eye[1] > 1 ? 0 : 0.2;
    (e.target as HTMLElement).blur();
  });
  if (ask.has('bare')) byId('panel').classList.add('hidden');
  const keys = new Set<string>();
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' && !e.repeat) byId('panel').classList.toggle('hidden');
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId));
  canvas.addEventListener('pointermove', (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    yaw -= e.movementX * 0.003;
    pitch = Math.min(1.5, Math.max(-1.5, pitch + e.movementY * 0.003));
  });
  const fly = (seconds: number) => {
    const on = (code: string) => (keys.has(code) ? 1 : 0);
    const go = seconds * (on('ShiftLeft') || on('ShiftRight') ? 0.6 : 0.12);
    const ahead = go * (on('KeyW') - on('KeyS'));
    const aside = go * (on('KeyD') - on('KeyA'));
    eye[0] += Math.sin(yaw) * Math.cos(pitch) * ahead + Math.cos(yaw) * aside;
    eye[1] = Math.min(6, Math.max(0.02, eye[1] + Math.sin(pitch) * ahead + go * (on('KeyE') - on('KeyQ'))));
    eye[2] += -Math.cos(yaw) * Math.cos(pitch) * ahead + Math.sin(yaw) * aside;
  };

  let last = performance.now();
  let told = 0;
  const loop = (at: number) => {
    const seconds = Math.min((at - last) / 1000, 0.1);
    last = at;
    fly(seconds);
    picture(seconds);
    if (at - told > 500) {
      told = at;
      byId('cost').textContent = !timed
        ? 'This browser does not time the GPU.'
        : `Clouds: ${median(0).toFixed(2)} ms on the GPU, at ${canvas.width} × ${canvas.height}`;
    }
    if (!stopped) requestAnimationFrame(loop);
  };
  let stopped = false;
  requestAnimationFrame(loop);
  // For the tests: frames one after another, and their times.
  Object.assign(window, {
    cloudsTest: {
      settings, tries, eye,
      stop: () => (stopped = true),
      turn: (y: number, p: number) => ([yaw, pitch] = [(y * Math.PI) / 180, (p * Math.PI) / 180]),
      again: () => (known = false),
      run: async (n: number, seconds = 1 / 60, each?: (i: number) => void) => {
        times.length = 0;
        for (let i = 0; i < n; i++) {
          each?.(i);
          picture(seconds);
          // (Several at once keep the chip at its full speed, as in the app.)
          if (i % 6 === 5) await device.queue.onSubmittedWorkDone();
        }
        await new Promise((r) => setTimeout(r, 50));
        return [0, 1].map(median);
      },
      shot: () => {
        picture(0);
        return canvas.toDataURL('image/jpeg', 0.93);
      },
    },
  });
}

start().catch((e: unknown) => {
  byId('cost').textContent = e instanceof Error ? e.message : String(e);
  console.error(e);
});
