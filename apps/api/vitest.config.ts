import { defineConfig } from 'vitest/config';

// Each test file starts its own in-memory MongoDB replica set; two at a time keeps start-up reliable.
export default defineConfig({
  test: { maxWorkers: 2, hookTimeout: 120_000, testTimeout: 30_000 },
});
