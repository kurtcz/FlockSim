// WebGPU setup: device, canvas context, and a canvas that tracks its size on screen.

export interface Gpu {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  canvas: HTMLCanvasElement;
}

export async function initGpu(canvas: HTMLCanvasElement): Promise<Gpu> {
  if (!navigator.gpu) throw new Error('This browser does not support WebGPU.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter is available on this device.');
  // Timestamps, where offered, let the landing page time its frames on the GPU (see Flock.judgeDetail).
  const timed = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice(timed ? { requiredFeatures: ['timestamp-query'] } : undefined);

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('Could not create a WebGPU canvas context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  trackSize(canvas, device.limits.maxTextureDimension2D);
  return { device, context, format, canvas };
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
