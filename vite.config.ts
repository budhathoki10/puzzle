import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'src/client', plugins: [react()],
  optimizeDeps: { include: ['mediabunny'] },
  server: { fs: { deny: ['**/.env', '**/.env.*', '**/.git/**', '**/.local/**'] } },
  build: { outDir: '../../dist', emptyOutDir: true },
  test: { root: '.', include: ['src/**/*.test.ts', 'server/**/*.test.ts'], environment: 'node' },
});
