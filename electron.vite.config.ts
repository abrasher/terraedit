import path from 'node:path'
import { defineConfig } from 'electron-vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { watchRustBackendBinary } from './scripts/watchRustBackendBinary'

export default defineConfig({
  main: {
    build: {
      watch: {
        buildDelay: 300,
      },
      rollupOptions: {
        output: {
          // ES modules required for top-level await in main process
          format: 'es',
        },
      },
    },
    plugins: [watchRustBackendBinary()],
  },
  preload: {
    build: {
      rollupOptions: {
        output: {
          format: 'cjs',
          inlineDynamicImports: true,
        },
      },
    },
  },
  renderer: {
    resolve: {
      alias: {
        '@': path.resolve('src/renderer/src'),
        '@renderer': path.resolve('src/renderer/src'),
      },
    },
    plugins: [
      react({
        babel: {
          plugins: [['babel-plugin-react-compiler', {}]],
        },
      }),
      tailwindcss(),
    ],
    clearScreen: false,
  },
})
