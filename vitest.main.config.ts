import { defineProject } from 'vitest/config'
import path from 'node:path'

export default defineProject({
  resolve: {
    alias: {
      '@renderer': path.resolve(__dirname, 'src/renderer/src'),
      '@/test': path.resolve(__dirname, 'src/test'),
    },
  },
  test: {
    name: 'main',
    environment: 'node',
    globals: true,
    setupFiles: ['./src/test/setupNode.ts'],
    include: ['tests/main/**/*.{test,spec}.ts'],
    exclude: ['node_modules', 'dist', 'out', '.git', '.cache', 'build', 'test-legacy'],
  },
})
