// The flock on the GPU: bird state in a storage buffer, a compute pass that
// steps it, and a render pass that draws it straight from the same buffer.

import type { Gpu } from './gpu';
import common from './shaders/common.wgsl?raw';
import stepCode from './shaders/step.wgsl?raw';
import birdsCode from './shaders/birds.wgsl?raw';

const BIRD_BYTES = 16; // vec2f pos + vec2f vel
const WORKGROUP = 64;

export class Flock {
  private readonly params: GPUBuffer;
  private readonly paramData = new ArrayBuffer(16);
  private readonly stepPipeline: GPUComputePipeline;
  private readonly drawPipeline: GPURenderPipeline;
  private readonly stepGroup: GPUBindGroup;
  private readonly drawGroup: GPUBindGroup;

  constructor(
    private readonly gpu: Gpu,
    readonly count: number,
    private readonly size = 0.012,
  ) {
    const { device, format } = gpu;

    this.params = device.createBuffer({
      size: this.paramData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const birds = device.createBuffer({
      size: count * BIRD_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(birds, 0, randomBirds(count, gpu.canvas.width / gpu.canvas.height || 1));

    this.stepPipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: common + stepCode }), entryPoint: 'main' },
    });
    const drawModule = device.createShaderModule({ code: common + birdsCode });
    this.drawPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: drawModule, entryPoint: 'vs' },
      fragment: { module: drawModule, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });

    const entries = [
      { binding: 0, resource: { buffer: this.params } },
      { binding: 1, resource: { buffer: birds } },
    ];
    this.stepGroup = device.createBindGroup({ layout: this.stepPipeline.getBindGroupLayout(0), entries });
    this.drawGroup = device.createBindGroup({ layout: this.drawPipeline.getBindGroupLayout(0), entries });
  }

  frame(dt: number): void {
    const { device, context, canvas } = this.gpu;

    const view = new DataView(this.paramData);
    view.setFloat32(0, canvas.width / canvas.height, true);
    view.setFloat32(4, dt, true);
    view.setUint32(8, this.count, true);
    view.setFloat32(12, this.size, true);
    device.queue.writeBuffer(this.params, 0, this.paramData);

    const encoder = device.createCommandEncoder();

    const compute = encoder.beginComputePass();
    compute.setPipeline(this.stepPipeline);
    compute.setBindGroup(0, this.stepGroup);
    compute.dispatchWorkgroups(Math.ceil(this.count / WORKGROUP));
    compute.end();

    const render = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0.043, g: 0.063, b: 0.125, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    render.setPipeline(this.drawPipeline);
    render.setBindGroup(0, this.drawGroup);
    render.draw(3, this.count);
    render.end();

    device.queue.submit([encoder.finish()]);
  }
}

function randomBirds(count: number, aspect: number): Float32Array {
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.15 + Math.random() * 0.15;
    data[i * 4] = (Math.random() * 2 - 1) * aspect;
    data[i * 4 + 1] = Math.random() * 2 - 1;
    data[i * 4 + 2] = Math.cos(angle) * speed;
    data[i * 4 + 3] = Math.sin(angle) * speed;
  }
  return data;
}
