import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Some tests play whole runs, which takes a slow CI machine over 5 seconds.
    testTimeout: 30_000,
    include: ['tests/**/*.test.ts'],
  },
});
