import { defineConfig } from 'vitest/config';

// The suite runs in UTC, like most server containers. Without this, the time
// zone would come from the machine running the tests, and date tests (voucher
// date around midnight, UTC vs Argentina) would behave differently on a laptop
// in Argentina (UTC-3) than in CI. Pinning it makes a date test mean the same
// thing everywhere.
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
