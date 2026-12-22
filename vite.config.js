import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// the board (/, also reached as /b/) and pode's 3D room (/room/)
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        board: resolve(__dirname, 'index.html'),
        room: resolve(__dirname, 'room/index.html'),
        archive: resolve(__dirname, 'archive/index.html'), // same page as the board, in archive mode
        mint: resolve(__dirname, 'mint/index.html'), // the 777 pode mint
      },
    },
  },
});
