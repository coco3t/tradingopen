import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [
    react(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@tradingopen/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@tradingopen/pine-engine': path.resolve(__dirname, '../../packages/pine-engine/src/index.ts'),
      'charting_library': path.resolve(__dirname, './src/chart/chart-widget-types.ts'),
      'datafeed-api': path.resolve(__dirname, './src/chart/chart-widget-types.ts'),
    },
  },
  worker: { format: 'es' },
  build: {
    target: 'esnext',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('monaco-editor') || id.includes('@monaco-editor')) return 'vendor-monaco';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'vendor-react';
            if (id.includes('zustand')) return 'vendor-state';
          }
          if (id.includes('packages/pine-engine') || id.includes('packages/pinets')) return 'pine-engine';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:3001',
        ws: true,
      },
    },
  },
});
