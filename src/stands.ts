// What stands in the reedbed, reeds and trees, before the birds: the marsh is
// drawn small and enlarged (see SmallSky in flock.ts), and of its depth this
// takes what stands up over to the large picture, so that birds are drawn
// behind the reeds they are behind.

const CODE = /* wgsl */ `
struct Stands {
  aside: vec2f, // how far to one side the small picture looked, on a screen from -1 to 1
  near: f32, // where the birds' depth begins, in metres
  far: f32, // and by what it is stretched, to end where it does
}
@group(0) @binding(0) var<uniform> stands: Stands;
@group(0) @binding(1) var small: texture_depth_2d;

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs_stands(@builtin(vertex_index) v: u32) -> Out {
  let xy = vec2f(f32((v << 1u) & 2u), f32(v & 2u));
  return Out(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}

@fragment
fn fs_stands(in: Out) -> @builtin(frag_depth) f32 {
  let size = vec2f(textureDimensions(small));
  let at = vec2i(clamp((in.uv + vec2f(-0.5, 0.5) * stands.aside) * size, vec2f(0.0), size - 1.0));
  let left = 1.0 - textureLoad(small, at, 0); // one over how far off, metres (it begins at 1 m)
  if (left <= 0.0) {
    discard;
  }
  return clamp((1.0 - stands.near * left) * stands.far, 0.0, 1.0);
}
`;

export class Stands {
  private readonly pipeline: GPURenderPipeline;
  private readonly uniform: GPUBuffer;
  private group?: GPUBindGroup;
  private of?: GPUTexture;

  constructor(private readonly device: GPUDevice, colour: GPUTextureFormat, depth: GPUTextureFormat) {
    const module = device.createShaderModule({ code: CODE });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs_stands' },
      fragment: { module, entryPoint: 'fs_stands', targets: [{ format: colour, writeMask: 0 }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'always' },
    });
    this.uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  // `small`: the depth of the small picture, which looked `aside`; `near` and `far`: the birds' camera's, metres.
  draw(pass: GPURenderPassEncoder, small: GPUTexture, aside: ArrayLike<number>, near: number, far: number): void {
    this.device.queue.writeBuffer(this.uniform, 0, new Float32Array([aside[0], aside[1], near, far / (far - near)]));
    if (this.of !== small) {
      this.of = small;
      this.group = this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: small.createView({ aspect: 'depth-only' }) },
        ],
      });
    }
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(3);
  }
}
