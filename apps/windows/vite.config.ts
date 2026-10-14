import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const kontrakt = fileURLToPath(new URL('../../packages/typescript/contract/index.ts', import.meta.url));

export default defineConfig({
  root: '.',
  base: './',
  resolve: { alias: { '@danaco-too/contract': kontrakt } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: { index: 'index.html', pomocnik: 'pomocnik.html', przybornik: 'przybornik.html' },
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
