import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages: the simulation, and Herding, the game, at /herding.html.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        herding: resolve(import.meta.dirname, 'herding.html'),
      },
    },
  },
});
