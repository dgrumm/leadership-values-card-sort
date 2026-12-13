import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        // Deterministic test-only secret — never used outside vitest-pool-workers.
        bindings: { SESSION_TOKEN_SECRET: 'test-secret-do-not-use-in-prod' },
      },
    }),
  ],
  test: {
    name: 'party',
    // The first test that opens a Durable Object socket pays workerd's cold start, which on
    // a CI runner can pass 5 s. Each test still fails on a real hang.
    testTimeout: 20_000,
  },
});
