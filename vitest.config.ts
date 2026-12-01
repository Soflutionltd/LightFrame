import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      'cloudflare:workers': path.resolve('./src/test/cloudflare-workers.ts')
    }
  },
  test: {
    include: ['src/**/*.{test,spec}.{js,ts}', 'updater/src/**/*.test.ts', 'scripts/**/*.test.mjs', 'instances/**/*.test.mjs'],
    setupFiles: ['src/test/i18n-setup.ts']
  }
});
