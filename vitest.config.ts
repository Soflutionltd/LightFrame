import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const pkg = JSON.parse(readFileSync('./package.json', 'utf8')) as { version: string };

export default defineConfig({
  define: {
    __LF_VERSION__: JSON.stringify(pkg.version),
    __LF_BUILD_TIME__: JSON.stringify(new Date().toISOString())
  },
  resolve: {
    alias: {
      'cloudflare:workers': path.resolve('./src/test/cloudflare-workers.ts')
    }
  },
  test: {
    include: ['src/**/*.{test,spec}.{js,ts}', 'packages/**/src/**/*.test.ts', 'updater/src/**/*.test.ts', 'scripts/**/*.test.mjs', 'instances/**/*.test.mjs', 'deploy/**/*.test.mjs'],
    setupFiles: ['src/test/i18n-setup.ts']
  }
});
