import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

function preloadCriticalFonts(): Plugin {
  return {
    name: 'preload-critical-fonts',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        const critical = Object.keys(ctx.bundle).filter((file) =>
          /^assets\/cairo-arabic-(400|700|800)-normal-.*\.woff2$/.test(file),
        );
        return critical.map((file) => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            as: 'font',
            type: 'font/woff2',
            crossorigin: '',
            href: `/${file}`,
          },
          injectTo: 'head' as const,
        }));
      },
    },
  };
}

// M1: the browser calls same-origin /api/* (Nginx proxies to the backend),
// so no dev-time backend URL is baked into the bundle.
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), ...(isSsrBuild ? [] : [preloadCriticalFonts()])],
  // The formatter worker lazily loads its Python WASM formatter chunk.
  worker: { format: 'es' },
  resolve: {
    alias: {
      // Keep the unminified ESM build: scripts/patch-dashjs.mjs verifies and
      // patches the exact ClearKey `cenc` signature in dash.all.debug.js (absent
      // in dash.all.min.js). Vite minifies the output vendor-dashjs chunk in
      // production builds, and Player.tsx lazy-imports it only when DASH playback
      // is needed.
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
                if (
                  id.includes('node_modules/codemirror') ||
                  id.includes('node_modules/@codemirror/') ||
                  id.includes('node_modules/@lezer/')
                ) {
                  return 'vendor-codemirror';
                }
                if (id.includes('node_modules/prettier')) return 'vendor-prettier';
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
