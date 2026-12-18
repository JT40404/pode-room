import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// two pages: the board (/) and pode's 3D room (/room/)
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        board: resolve(__dirname, 'index.html'),
        room: resolve(__dirname, 'room/index.html'),
        b: resolve(__dirname, 'b/index.html'),
      },
    },
  },
});
