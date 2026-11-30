import { defineConfig } from 'vitest/config';

// Two projects: every unit test runs under jsdom; core's `/testing` helpers ALSO run under
// happy-dom — the environment most component suites use — so they are proven in both (SPEC §12.7).
// No `extends` on the happy-dom project: it would concatenate the jsdom project's `include`.
export default defineConfig({
  test: {
    // `npm run test:coverage` — measured, not reasoned about (review 2026-11-03).
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test-util.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'html'],
    },
    projects: [
      {
        test: {
          name: 'jsdom',
          environment: 'jsdom', // core's suites need a DOM; the /testing suite also runs under happy-dom (the project below)
          include: ['src/**/*.test.ts'],
        },
      },
      {
        test: { name: 'happy-dom', environment: 'happy-dom', include: ['src/testing/**/*.test.ts'] },
      },
    ],
  },
});
