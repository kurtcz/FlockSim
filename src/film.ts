// The sheet of water on the camera's glass (see shaders/film.wgsl). While there
// is some, the picture is drawn aside and then shown through it.

import code from './shaders/film.wgsl?raw';
import type { Gpu } from './gpu.ts';

export interface Wetness {
  time: number; // seconds since it came out of the water
  seed: number;
}

export class Film {
  private readonly pipeline: GPURenderPipeline;
  private readonly params: GPUBuffer;
  private readonly sampler: GPUSampler;
  private picture: GPUTexture | null = null;
  private group: GPUBindGroup | null = null;

  constructor(private readonly gpu: Gpu) {
    const { device, format } = gpu;
    const module = device.createShaderModule({ code });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    });
    this.params = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  // Where to draw the picture, to be seen through the water.
  aside(): GPUTextureView {
    const { device, format, canvas } = this.gpu;
    const { width, height } = canvas;
    if (this.picture?.width !== width || this.picture.height !== height) {
      this.picture?.destroy();
      this.picture = device.createTexture({ size: [width, height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      this.group = device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.params } },
          { binding: 1, resource: this.picture.createView() },
          { binding: 2, resource: this.sampler },
        ],
      });
    }
    return this.picture.createView();
  }

  draw(encoder: GPUCommandEncoder, onto: GPUTextureView, { time, seed }: Wetness): void {
    const { device, canvas } = this.gpu;
    device.queue.writeBuffer(this.params, 0, new Float32Array([time, seed, canvas.width / canvas.height, 0]));
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: onto, loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
  }
}
