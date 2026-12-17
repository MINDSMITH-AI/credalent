import { defineConfig, mergeConfig } from 'vitest/config';
import base from '@credalent/config/vitest';

// Starting a PostgreSQL container takes longer than a unit test. The "@/" alias is apps/web's own, for the suites that
// call its server code (web-pools.test.ts); next-auth is inlined as in apps/web/vitest.config.ts.
export default mergeConfig(
  base,
  defineConfig({
    resolve: {
      alias: {
        '@': new URL('../../apps/web/src', import.meta.url).pathname,
        'server-only': new URL('../../apps/web/vitest.server-only.ts', import.meta.url).pathname,
      },
    },
    test: { hookTimeout: 180_000, testTimeout: 60_000, server: { deps: { inline: ['next-auth'] } } },
  }),
);
