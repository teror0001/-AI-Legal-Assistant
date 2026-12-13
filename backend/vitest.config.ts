import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    pool: 'forks',
    testTimeout: 20000,
    server: {
      deps: {
        // Keep the built-in (experimental) node:sqlite module external so Vite
        // does not try to bundle/resolve it.
        external: [/node:sqlite/],
      },
    },
  },
  optimizeDeps: {
    exclude: ['node:sqlite'],
  },
});
