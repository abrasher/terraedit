import path from 'node:path'
import type { Plugin } from 'vite'

export function getRustBackendBinaryName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'rust-backend.exe' : 'rust-backend'
}

export function getRustBackendBinaryPath(params: {
  rootDir: string
  platform: NodeJS.Platform
}): string {
  return path.resolve(
    params.rootDir,
    'rust-backend',
    'target',
    'debug',
    getRustBackendBinaryName(params.platform)
  )
}

export function getRustBackendBinaryDir(rootDir: string): string {
  return path.resolve(rootDir, 'rust-backend', 'target', 'debug')
}

export function watchRustBackendBinary(): Plugin {
  return {
    name: 'terraedit:watch-rust-backend-binary',
    buildStart() {
      // electron-vite runs main/preload via Vite build() even during dev.
      // Only enable this in the electron-vite dev server context.
      if (process.env.NODE_ENV_ELECTRON_VITE !== 'development') return

      const rootDir = process.cwd()
      this.addWatchFile(getRustBackendBinaryDir(rootDir))
      this.addWatchFile(
        getRustBackendBinaryPath({ rootDir, platform: process.platform })
      )
    },
  }
}
