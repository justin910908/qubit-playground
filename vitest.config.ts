import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
    // Several tests enumerate every reachable state (2 to 3 s each on a quiet machine). The default 5 s
    // limit made them fail when the computer was busy, although nothing was wrong.
    testTimeout: 60_000,
  },
});
