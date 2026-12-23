// WebGPU setup: device, canvas context, and a canvas that tracks its size on screen.

export interface Gpu {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  canvas: HTMLCanvasElement;
  // Whether WebGPU is only at its compatibility level here, as on many phones:
  // its vertex shaders can't read storage buffers (see textured.wgsl).
  compat: boolean;
  chip: string; // the graphics chip, as far as the browser tells
}

// Why there is no WebGPU here, and what may help.
function unsupported(): string {
  if (!isSecureContext) return 'WebGPU works only on a secure page: open this one at its https:// address.';
  if (/Android/.test(navigator.userAgent)) return 'This browser does not support WebGPU. On Android, try an up-to-date Chrome.';
  return 'This browser does not support WebGPU.';
}

export async function initGpu(canvas: HTMLCanvasElement): Promise<Gpu> {
  if (!navigator.gpu) throw new Error(unsupported());
  let adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  // Without all of WebGPU, its compatibility level will do.
  const compat = !adapter;
  adapter ??= await navigator.gpu.requestAdapter({ featureLevel: 'compatibility', powerPreference: 'high-performance' });
  if (!adapter) throw new Error('This browser has WebGPU, but it does not work with the graphics chip or driver of this device. Closing the browser fully and opening it again may help, or updating it or the system.');
  // Timestamps, where offered, let the landing page time its frames on the GPU (see Flock.judgeDetail).
  const timed = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice(timed ? { requiredFeatures: ['timestamp-query'] } : undefined);

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('Could not create a WebGPU canvas context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  trackSize(canvas, device.limits.maxTextureDimension2D);
  const { vendor, architecture, device: model, description } = adapter.info;
  const chip = [vendor, architecture, model, description].filter(Boolean).join(' ') || 'unknown';
  return { device, context, format, canvas, compat, chip };
}

// Keeps the canvas's backing store at its on-screen size in device pixels,
// times its render scale (see setRenderScale).
const sized = new WeakMap<HTMLCanvasElement, { width: number; height: number; scale: number; max: number }>();

function fit(canvas: HTMLCanvasElement): void {
  const s = sized.get(canvas);
  if (!s) return;
  canvas.width = Math.max(1, Math.min(Math.round(s.width * s.scale), s.max));
  canvas.height = Math.max(1, Math.min(Math.round(s.height * s.scale), s.max));
}

// Draws the canvas at this share of its pixels (1 all of them), stretched
// over the same room on screen: fewer pixels to draw, a softer picture.
export function setRenderScale(canvas: HTMLCanvasElement, scale: number): void {
  const s = sized.get(canvas);
  if (!s || s.scale === scale) return;
  s.scale = scale;
  fit(canvas);
}

function trackSize(canvas: HTMLCanvasElement, max: number): void {
  if (sized.has(canvas)) return; // set up a second time (see prepareGpu)
  sized.set(canvas, { width: canvas.width, height: canvas.height, scale: 1, max });
  const observer = new ResizeObserver(([entry]) => {
    const box = entry.devicePixelContentBoxSize?.[0];
    const s = sized.get(canvas)!;
    s.width = box ? box.inlineSize : Math.round(entry.contentRect.width * devicePixelRatio);
    s.height = box ? box.blockSize : Math.round(entry.contentRect.height * devicePixelRatio);
    fit(canvas);
  });
  try {
    observer.observe(canvas, { box: 'device-pixel-content-box' });
  } catch {
    observer.observe(canvas);
  }
}
