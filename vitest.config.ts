import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite 8 transforms TypeScript with Oxc, not esbuild, and Oxc reads
  // `experimentalDecorators` from a tsconfig. Without naming one, the specs under
  // `tests/` fall outside every project and their inline `@Component` decorators
  // are emitted untouched — which V8 rejects as "Invalid or unexpected token".
  tsconfig: './tsconfig.spec.json',
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['tests/unit/**/*.spec.ts'],
    setupFiles: ['./vitest.setup.ts'],
    // The full suite creates ~150 jsdom environments and imports every module
    // in a smoke spec; under load the default 5 s budget occasionally expired on
    // a cold import rather than on a hanging test. 15 s still fails a real hang
    // while leaving room for scheduler contention on CI and Windows machines.
    testTimeout: 15_000,
    coverage: {
      provider: 'istanbul',
      // Every file the app ships is measured, whether or not a test happens to
      // import it, so the percentage cannot be raised by leaving files out.
      all: true,
      include: ['src/app/**/*.ts'],
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      // A failed test run still produces the report the CI summary needs.
      reportOnFailure: true,
      /**
       * The coverage gate.
       *
       * Two rules, and they are different on purpose:
       *
       * 1. **Nothing may go backwards.** The plain numbers are the floor the
       *    suite reaches today; raise them as tests are added.
       * 2. **The logic layer must stay at 90%.** `core/utils` is the code that
       *    can be pinned down exactly — analytics, CSV export, xlsx/zip, dates,
       *    windowing — and it is where 90% is both meaningful and already met.
       *
       * The whole app is reported next to it (84.8% of statements and 86.8% of
       * lines at the time of writing, with page-level numbers printed by
       * `scripts/coverage-summary.mjs`). Reaching 90% there still means more
       * behavior tests for the remaining pages and shared components; the
       * Playwright suite covers the end-to-end flows in the meantime.
       */
      thresholds: {
        statements: 83,
        branches: 73,
        functions: 82,
        lines: 85,
        'src/app/core/utils/**': {
          statements: 90,
          branches: 75,
          functions: 90,
          lines: 90,
        },
      },
    },
  },
});
