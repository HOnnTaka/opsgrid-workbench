import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = import.meta.dirname;

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'client/src'),
      '@client': path.resolve(rootDir, 'client'),
      '@shared': path.resolve(rootDir, 'shared'),
      '@server': path.resolve(rootDir, 'server'),
    },
  },
  publicDir: path.resolve(rootDir, 'client/public'),
  define: {
    global: 'globalThis',
    'process.env.CLIENT_BASE_PATH': JSON.stringify(
      process.env.CLIENT_BASE_PATH || '',
    ),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(rootDir, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('echarts') || id.includes('zrender')) {
              return 'vendor-echarts';
            }
            if (id.includes('ag-grid-')) {
              return 'vendor-ag-grid';
            }
            if (
              id.includes('node_modules/xlsx') ||
              id.includes('node_modules\\xlsx') ||
              id.includes('exceljs')
            ) {
              return 'vendor-xlsx';
            }
            if (id.includes('framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('@tanstack')) {
              return 'vendor-tanstack';
            }
            if (
              id.includes('react/') ||
              id.includes('react-dom/') ||
              id.includes('react-router') ||
              id.includes('@remix-run')
            ) {
              return 'vendor-react';
            }
            if (id.includes('@radix-ui') || id.includes('lucide-react')) {
              return 'vendor-ui';
            }
          }
          return undefined;
        },
      },
    },
  },
});
