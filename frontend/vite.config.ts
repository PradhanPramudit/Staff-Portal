/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  // Locks the cache inside frontend/node_modules/.vite:
  cacheDir: path.resolve(__dirname, 'node_modules/.vite'),
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});