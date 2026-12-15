import path from 'node:path';
import { defineConfig } from 'vitest/config';

const rootDir = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'client/src'),
      '@client': path.resolve(rootDir, 'client'),
      '@shared': path.resolve(rootDir, 'shared'),
      '@server': path.resolve(rootDir, 'server'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.spec.ts', 'test/**/*.test.ts'],
  },
});
