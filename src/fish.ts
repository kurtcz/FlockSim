// Draws what shows on the lake to a fish hunter (plunge.ts): the fish as
// shadows in the water, their flashes and rings, the splash, the hunter's own
// shadow, and the fish it carries off.

import fishCode from './shaders/fish.wgsl?raw';
import type { Gpu } from './gpu';

export const FISH_FLOATS = 8; // a vertex: where it is, where on the shape, which shape, how plain, its tail
const MOST = 6 * 200; // vertices

export class FishLayer {
  private readonly pipeline: GPURenderPipeline;
  private readonly vertices: GPUBuffer;
  private readonly group: GPUBindGroup;

  constructor(private readonly gpu: Gpu, common: string, params: GPUBuffer, look: GPUBuffer, depthFormat: GPUTextureFormat) {
    const { device } = gpu;
    const module = device.createShaderModule({ code: common + fishCode });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vs_fish',
        buffers: [{
          arrayStride: FISH_FLOATS * 4,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x2' },
            { shaderLocation: 2, offset: 20, format: 'float32x3' },
          ],
        }],
      },
      fragment: {
        module,
        entryPoint: 'fs_fish',
        targets: [{
          format: gpu.format,
          blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } },
        }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
    });
    this.vertices = device.createBuffer({ size: MOST * FISH_FLOATS * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.group = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 2, resource: { buffer: look } },
      ],
    });
  }

  draw(pass: GPURenderPassEncoder, shapes: Float32Array): void {
    const count = Math.min(shapes.length / FISH_FLOATS, MOST);
    if (!count) return;
    this.gpu.device.queue.writeBuffer(this.vertices, 0, shapes, 0, count * FISH_FLOATS);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.setVertexBuffer(0, this.vertices);
    pass.draw(count);
  }

  destroy(): void {
    this.vertices.destroy();
  }
}
