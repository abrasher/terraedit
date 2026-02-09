import react from '@vitejs/plugin-react'
import { defineProject } from 'vitest/config'

export default defineProject({
  plugins: [
    react({
      babel: {
        plugins: ['babel-plugin-react-compiler'],
      },
    }),
  ],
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
    name: 'renderer',
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/renderer/src/test/setupRenderer.ts'],
    include: ['tests/renderer/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', 'dist', 'out', '.git', '.cache', 'build', 'test-legacy'],
  },
})
