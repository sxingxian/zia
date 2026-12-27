import { defineConfig } from 'vite';

// Built into the app's own files as /trip/ (apps/mobile/package.json), so it shares the server's address
export default defineConfig({
  base: '/trip/',
  build: { target: 'es2022', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  worker: { format: 'es' },
});
