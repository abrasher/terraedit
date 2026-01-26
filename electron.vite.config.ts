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
    },
    plugins: [watchRustBackendBinary()],
  },
  preload: {
    build: {
      // Bundle all dependencies for preload scripts since they run in a
      // sandboxed context without access to node_modules
      externalizeDeps: false,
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
