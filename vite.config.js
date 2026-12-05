import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The UI lives in renderer/. Electron loads the dev server in development
// and the built files (dist/) when packaged.
export default defineConfig({
  root: 'renderer',
  base: './',
  plugins: [react()],
  server: { port: 5810, strictPort: true },
  build: { outDir: '../dist', emptyOutDir: true },
});
