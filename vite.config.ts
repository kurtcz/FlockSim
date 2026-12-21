import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Three pages: the simulation, and two games, Herding at /herding.html and Falcon at /falcon.html.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        herding: resolve(import.meta.dirname, 'herding.html'),
        falcon: resolve(import.meta.dirname, 'falcon.html'),
      },
    },
  },
});
