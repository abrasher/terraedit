import { defineProject } from 'vitest/config'

export default defineProject({
  resolve: {
    // Ordered so `@/test/*` wins over `@/*`
    alias: [
      {
        find: /^@\/test\//,
        replacement: new URL('src/test', import.meta.url).pathname + '/',
      },
      {
        find: /^@renderer\//,
        replacement: new URL('src/renderer/src', import.meta.url).pathname + '/',
      },
      {
        find: /^@\//,
        replacement: new URL('src/renderer/src', import.meta.url).pathname + '/',
      },
    ],
  },
  test: {
    name: 'ol',
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/renderer/src/test/setupOlIntegration.ts'],
    include: ['tests/ol/**/*.{test,spec}.ts'],
    exclude: ['node_modules', 'dist', 'out', '.git', '.cache', 'build', 'test-legacy'],

    maxWorkers: 1,

    // Vitest 4 runs projects in grouped batches; group this suite separately
    // because it intentionally uses a different worker count.
    sequence: {
      groupOrder: 1,
    },
  },
})
