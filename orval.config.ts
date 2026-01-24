import { defineConfig } from 'orval'

export default defineConfig({
  terraedit: {
    input: 'rust-backend/openapi.json',
    output: {
      target: 'src/renderer/src/lib/api/generated/index.ts',
      schemas: 'src/renderer/src/lib/api/generated/schemas',
      client: 'fetch',
      mode: 'split',
      override: {
        mutator: {
          path: 'src/renderer/src/lib/api/fetcher.ts',
          name: 'fetcher',
        },
      },
    },
  },
})
