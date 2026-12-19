# FlockSim

A flocking simulation of birds, in 2D and 3D.

**Live: [flocksim.pages.dev](https://flocksim.pages.dev)** (needs a browser with WebGPU)

## Stack

- **TypeScript + Vite**: the web build is the main target
- **WebGPU (WGSL compute shaders)**: flocking simulation with a uniform-grid neighbour search rebuilt on the GPU each frame
- **WebGPU render pass**: instanced birds drawn straight from the simulation's buffers
- **Tauri 2**: desktop builds
- **Hosting**: Cloudflare Pages and itch.io

## Modes

- **2D**: a flat sky seen from below
- **3D**: a murmuration in space, with an orbit camera

## License

MIT, see [LICENSE](LICENSE).
