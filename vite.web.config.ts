// Web preview build (Fly): same client, Devvit client API replaced by a small shim.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: 'src/client',
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  plugins: [react(), tailwind()],
  define: { 'import.meta.env.VITE_PREVIEW': JSON.stringify('1') },
  resolve: { alias: { '@devvit/web/client': fileURLToPath(new URL('./src/preview/shim.ts', import.meta.url)) } },
  build: {
    outDir: fileURLToPath(new URL('./web/public', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./src/client/index.html', import.meta.url)),
        splash: fileURLToPath(new URL('./src/client/splash.html', import.meta.url)),
        game: fileURLToPath(new URL('./src/client/game.html', import.meta.url)),
      },
    },
  },
});
