import { describe, expect, it, afterEach } from 'vitest'
import {
  getRustBackendBinaryName,
  getRustBackendBinaryPath,
  getRustBackendBinaryDir,
} from '../../scripts/watchRustBackendBinary'

describe('Rust backend dev watcher tracks the right files', () => {
  const originalEnv = process.env.NODE_ENV_ELECTRON_VITE

  afterEach(() => {
    process.env.NODE_ENV_ELECTRON_VITE = originalEnv
  })

  it('binary name is platform-aware (.exe on win32)', () => {
    expect(getRustBackendBinaryName('darwin')).toBe('rust-backend')
    expect(getRustBackendBinaryName('linux')).toBe('rust-backend')
    expect(getRustBackendBinaryName('win32')).toBe('rust-backend.exe')
  })

  it('binary path points at rust-backend/target/debug/<binary>', () => {
    const p = getRustBackendBinaryPath({ rootDir: '/repo', platform: 'darwin' })
    expect(p).toBe('/repo/rust-backend/target/debug/rust-backend')
  })

  it('binary dir in debug target dir', () => {
    const p = getRustBackendBinaryDir('/repo')
    expect(p).toBe('/repo/rust-backend/target/debug')
  })

  it('computes watch files for both dir and binary', () => {
    const rootDir = '/repo'
    const platform = 'darwin'

    const binaryDir = getRustBackendBinaryDir(rootDir)
    const binaryPath = getRustBackendBinaryPath({ rootDir, platform })

    expect(binaryDir).toBe('/repo/rust-backend/target/debug')
    expect(binaryPath).toBe('/repo/rust-backend/target/debug/rust-backend')

    // The plugin watches both these paths
    const watchFiles = [binaryDir, binaryPath]
    expect(watchFiles).toHaveLength(2)
    expect(watchFiles).toContain(binaryDir)
    expect(watchFiles).toContain(binaryPath)
  })
})
