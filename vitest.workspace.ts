import { defineWorkspace } from 'vitest/config';

// Every unit test runs under jsdom (vitest.config.ts); core's `/testing` helpers ALSO run under
// happy-dom — the environment most component suites use — so they are proven in both (SPEC §12.7).
// No `extends` on the happy-dom project: it would concatenate the jsdom project's `include`.
export default defineWorkspace([
  './vitest.config.ts',
  {
    test: { name: 'happy-dom', environment: 'happy-dom', include: ['src/testing/**/*.test.ts'] },
  },
]);
