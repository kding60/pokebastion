import { defineConfig } from 'vite';
import { assetManifest } from './scripts/asset-manifest.mjs';

export default defineConfig({
  base: './',
  plugins: [assetManifest()],
  server: {
    port: 5173,
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('node_modules/phaser/')) {
            return 'vendor-phaser';
          }
          // Data and the modules it is written in. They import each other.
          if (
            /\/src\/(types|data\/|engine\/(kit|rules|effectT|status|typeChart|pathfinding))/.test(
              normalized,
            )
          ) {
            return 'game-data';
          }
          // The rules of combat, without rendering or menus.
          if (/\/src\/engine\/(sim\/|effects|combat)/.test(normalized)) {
            return 'game-sim';
          }
          return undefined;
        },
      },
    },
  },
});
