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

// Keeps the canvas's backing store at its on-screen size in device pixels.
function trackSize(canvas: HTMLCanvasElement, max: number): void {
  const observer = new ResizeObserver(([entry]) => {
    const box = entry.devicePixelContentBoxSize?.[0];
    const width = box ? box.inlineSize : Math.round(entry.contentRect.width * devicePixelRatio);
    const height = box ? box.blockSize : Math.round(entry.contentRect.height * devicePixelRatio);
    canvas.width = Math.max(1, Math.min(width, max));
    canvas.height = Math.max(1, Math.min(height, max));
  });
  try {
    observer.observe(canvas, { box: 'device-pixel-content-box' });
  } catch {
    observer.observe(canvas);
  }
}
