import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // jsdom for React component render assertions (mirrors @bobble/canvas).
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
