import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 1100 }, // the map library is one large file, loaded only on pages with a map
  // In development the API runs next to Vite. In production the API server also serves this app.
  server: { port: 5173, proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' } },
});
