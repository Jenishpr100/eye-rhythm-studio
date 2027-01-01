import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  base: './', // the build also works from a sub-folder of a static host
  // `npm run build:single` produces one self-contained HTML file in dist-single/.
  plugins: [react(), tailwindcss(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  resolve: { alias: { '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
  build: mode === 'single' ? { outDir: 'dist-single' } : { chunkSizeWarningLimit: 2000 },
  // `npm run dev` is reachable from other devices on your network too.
  server: { host: true, port: 5173 },
}));
