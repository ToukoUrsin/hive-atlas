// Node bundles: the web preview server and the measurement script.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  build: {
    ssr: true,
    target: 'node22',
    outDir: fileURLToPath(new URL('./web', import.meta.url)),
    emptyOutDir: false,
    rollupOptions: {
      input: {
        server: fileURLToPath(new URL('./src/preview/server.ts', import.meta.url)),
        measure: fileURLToPath(new URL('./tools/measure.ts', import.meta.url)),
      },
      output: { format: 'es', entryFileNames: '[name].mjs' },
    },
  },
  ssr: { noExternal: true },
});
