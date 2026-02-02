import { describe, expect, it, vi } from 'vitest'
import { getBackendPath, assertDevBackendBinaryExists } from '../../src/main/backendBinary'

describe('Backend binary path + dev existence checks', () => {
  it('computes dev backend binary path from repo root (darwin)', () => {
    const p = getBackendPath({
      isDev: true,
      mainDir: '/repo/out/main',
      resourcesPath: '/ignored',
      platform: 'darwin',
    })

    expect(p).toBe('/repo/rust-backend/target/debug/rust-backend')
  })

  it('computes dev backend binary path from repo root (win32)', () => {
    const p = getBackendPath({
      isDev: true,
      mainDir: '/repo/out/main',
      resourcesPath: '/ignored',
      platform: 'win32',
    })

    expect(p).toBe('/repo/rust-backend/target/debug/rust-backend.exe')
  })

  it('in dev mode, checks the binary exists and surfaces fs failures', async () => {
    const access = vi.fn(async () => {})
    await expect(
      assertDevBackendBinaryExists({ isDev: true, backendPath: '/x', fsAccess: access })
    ).resolves.toBeUndefined()

    expect(access).toHaveBeenCalledWith('/x')
  })

  it('propagates fs access failure in dev mode', async () => {
    const access = vi.fn(async () => {
      throw new Error('missing')
    })

    await expect(
      assertDevBackendBinaryExists({ isDev: true, backendPath: '/x', fsAccess: access })
    ).rejects.toThrow('missing')
  })

  it('in production mode, skips the dev existence check', async () => {
    const access = vi.fn(async () => {
      throw new Error('should not be called')
    })

    await expect(
      assertDevBackendBinaryExists({ isDev: false, backendPath: '/x', fsAccess: access })
    ).resolves.toBeUndefined()

    expect(access).not.toHaveBeenCalled()
  })
})
