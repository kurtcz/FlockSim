import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The simulation, and the games: Herding at /herding.html, Falcon at /falcon.html (and in 3D at /falcon3d.html), and
// three prototypes of Migration, a side-scroller, at /migration-leader.html,
// /migration-swarm.html and /migration-shape.html.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        herding: resolve(import.meta.dirname, 'herding.html'),
        falcon: resolve(import.meta.dirname, 'falcon.html'),
        falcon3d: resolve(import.meta.dirname, 'falcon3d.html'),
        'migration-leader': resolve(import.meta.dirname, 'migration-leader.html'),
        'migration-swarm': resolve(import.meta.dirname, 'migration-swarm.html'),
        'migration-shape': resolve(import.meta.dirname, 'migration-shape.html'),
      },
    },
  },
});
