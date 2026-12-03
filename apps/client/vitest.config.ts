import { defineConfig } from 'vitest/config';

// Client tests run in a simulated browser (jsdom). `npm test -w apps/client` uses this file.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
  },
});
