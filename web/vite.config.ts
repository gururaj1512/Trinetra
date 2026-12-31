import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 1100 }, // the map renderer is one large file, loaded only with a map
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': { target: process.env.TRINETRA_API ?? 'http://127.0.0.1:8000', ws: true } }, // ws: video calls ring over it
  },
  test: { include: ['src/**/*.test.ts'] },
});
