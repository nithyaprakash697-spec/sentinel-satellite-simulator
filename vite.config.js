import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base keeps built asset URLs valid on GitHub Pages project sites
// (https://<user>.github.io/<repository>/) without hard-coded repository names.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
  },
});
