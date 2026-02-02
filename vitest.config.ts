import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Vitest 4: multi-project setup is configured via `test.projects`.
    projects: ['./vitest.main.config.ts', './vitest.renderer.config.ts', './vitest.ol.config.ts'],
  },
})
