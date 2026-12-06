import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// M1: the browser calls same-origin /api/* (Nginx proxies to the backend),
// so no dev-time backend URL is baked into the bundle.
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  // The formatter worker lazily loads its Python WASM formatter chunk.
  worker: { format: 'es' },
  resolve: {
    alias: {
      dashjs: fileURLToPath(
        new URL('./node_modules/dashjs/dist/modern/esm/dash.all.debug.js', import.meta.url),
      ),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env['VITE_DEV_API_PROXY'] ?? 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  ssr: { noExternal: true },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: isSsrBuild ? '[name].mjs' : 'assets/[name]-[hash].js',
        ...(isSsrBuild
          ? {}
          : {
              manualChunks(id) {
                if (id.includes('node_modules/dashjs')) return 'vendor-dashjs';
                if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
                  return 'vendor-react';
                }
                return undefined;
              },
            }),
      },
    },
  },
}));
