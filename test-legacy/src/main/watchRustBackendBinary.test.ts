import { describe, it, expect, vi } from 'vitest'
import {
  getRustBackendBinaryDir,
  getRustBackendBinaryName,
  getRustBackendBinaryPath,
  watchRustBackendBinary,
} from '../../scripts/watchRustBackendBinary'

describe('watchRustBackendBinary', () => {
  it('computes binary name per platform', () => {
    expect(getRustBackendBinaryName('darwin')).toBe('rust-backend')
    expect(getRustBackendBinaryName('linux')).toBe('rust-backend')
    expect(getRustBackendBinaryName('win32')).toBe('rust-backend.exe')
  })

  it('computes binary path in debug target dir', () => {
    const p = getRustBackendBinaryPath({ rootDir: '/repo', platform: 'darwin' })
    expect(p).toBe('/repo/rust-backend/target/debug/rust-backend')
  })

  it('computes binary dir in debug target dir', () => {
    const p = getRustBackendBinaryDir('/repo')
    expect(p).toBe('/repo/rust-backend/target/debug')
  })

  it('adds both dir and binary to watch list in electron-vite dev', () => {
    const prev = process.env.NODE_ENV_ELECTRON_VITE
    process.env.NODE_ENV_ELECTRON_VITE = 'development'

    const plugin = watchRustBackendBinary()
    const addWatchFile = vi.fn()

    // @ts-expect-error minimal rollup context
    plugin.buildStart.call({ addWatchFile })

    expect(addWatchFile).toHaveBeenCalledTimes(2)

    process.env.NODE_ENV_ELECTRON_VITE = prev
  })
})
