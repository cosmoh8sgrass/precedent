import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ command }) => ({
  // Forge serves the bundle from a nested path, so asset URLs must be relative.
  base: './',
  define: {
    // Names the shape of what is kept in the browser: a new build never reads what an older one stored.
    __BUILD__: JSON.stringify(command === 'serve' ? 'dev' : Date.now().toString(36)),
  },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  resolve: {
    alias: {
      // The same component code on a runtime a tenth of the size: the frame is loaded on every work item.
      react: 'preact/compat',
      'react-dom/client': 'preact/compat/client',
      // Outside Jira there is no Forge bridge; the dev server swaps in a stand-in with fixture data.
      ...(command === 'serve' ? { '@forge/bridge': fileURLToPath(new URL('./dev/bridge.js', import.meta.url)) } : {}),
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
  // The page runs the same matching code as the backend, which lives outside this folder.
  server: { port: 5183, strictPort: true, fs: { allow: ['../..'] } },
}));
