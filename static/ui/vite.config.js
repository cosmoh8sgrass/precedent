import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ command }) => ({
  // Forge serves the bundle from a nested path, so asset URLs must be relative.
  base: './',
  plugins: [react()],
  resolve: {
    // Outside Jira there is no Forge bridge; the dev server swaps in a stand-in with fixture data.
    alias: command === 'serve' ? { '@forge/bridge': fileURLToPath(new URL('./dev/bridge.js', import.meta.url)) } : {},
  },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5183, strictPort: true },
}));
