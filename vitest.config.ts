import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    conditions: ['development', 'browser'],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['packages/**/test/**/*.spec.ts', 'apps/**/test/**/*.spec.ts'],
    passWithNoTests: false,
  },
})
