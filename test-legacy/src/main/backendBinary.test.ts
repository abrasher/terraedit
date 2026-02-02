import { describe, it, expect, vi } from 'vitest'
import { assertDevBackendBinaryExists, getBackendPath } from './backendBinary'

describe('backendBinary', () => {
  it('computes dev backend path (non-win32)', () => {
    const p = getBackendPath({
      isDev: true,
      mainDir: '/repo/out/main',
      resourcesPath: '/ignored',
      platform: 'darwin',
    })

    expect(p).toBe('/repo/rust-backend/target/debug/rust-backend')
  })

  it('computes dev backend path (win32)', () => {
    const p = getBackendPath({
      isDev: true,
      mainDir: '/repo/out/main',
      resourcesPath: '/ignored',
      platform: 'win32',
    })

    expect(p).toBe('/repo/rust-backend/target/debug/rust-backend.exe')
  })

  it('does not check existence in production mode', async () => {
    const access = vi.fn(async () => {
      throw new Error('should not be called')
    })

    await expect(
      assertDevBackendBinaryExists({ isDev: false, backendPath: '/x', fsAccess: access })
    ).resolves.toBeUndefined()

    expect(access).not.toHaveBeenCalled()
  })

  it('checks existence in dev mode', async () => {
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
})
