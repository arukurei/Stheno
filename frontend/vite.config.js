import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BACKEND_ORIGIN = 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react()],
  base: './',
  publicDir: false,
  build: {
    outDir: 'site',
    emptyOutDir: false,
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        app: resolve(__dirname, 'app.html'),
      },
    },
  },
  server: {
    proxy: {
      '/api': BACKEND_ORIGIN,
      '/css': BACKEND_ORIGIN,
      '/js': BACKEND_ORIGIN,
      '/Libron': BACKEND_ORIGIN,
      '/logo.jpg': BACKEND_ORIGIN,
      '/workspace_logo.jpg': BACKEND_ORIGIN,
      '/index.html': BACKEND_ORIGIN,
      '/login.html': BACKEND_ORIGIN,
      '/register.html': BACKEND_ORIGIN,
      '/settings.html': BACKEND_ORIGIN,
      '/delete-account.html': BACKEND_ORIGIN,
    },
  },
});