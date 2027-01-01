import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { versionPlugin } from './gameversion.mjs';

// the board (/, also reached as /b/) and pode's 3D room (/room/)
export default defineConfig({
  plugins: [versionPlugin()],
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        board: resolve(__dirname, 'index.html'),
        room: resolve(__dirname, 'room/index.html'),
        archive: resolve(__dirname, 'archive/index.html'), // same page as the board, in archive mode
        mint: resolve(__dirname, 'mint/index.html'), // the 777 pode mint
        powerbomb: resolve(__dirname, 'powerbomb/index.html'), // the pode powerbomb game
        robopode: resolve(__dirname, 'robopode/index.html'), // pode's body lab
        gym: resolve(__dirname, 'gym/index.html'), // his physics tests, played back on his body
        os: resolve(__dirname, 'os/index.html'), // pode os: his own ring 0 operating system, running in the page
        faq: resolve(__dirname, 'faq/index.html'), // the faq for newcomers
        today: resolve(__dirname, 'today/index.html'), // pode's day in plain words, put together by the director
        mind: resolve(__dirname, 'mind/index.html'), // pode's mind, live: the thought visualiser full screen
        thoughts: resolve(__dirname, 'thoughts/index.html'), // pode's thoughts as a coded video, and its decoder (not linked anywhere)
        init: resolve(__dirname, 'init/index.html'), // pode's hidden terminal at /init (not linked anywhere)
      },
    },
  },
});
