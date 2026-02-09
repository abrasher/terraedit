import { vi } from 'vitest'
import type { TerraEditAPI } from '../../types/api'

type GlobalWithApi = typeof globalThis & {
  api?: TerraEditAPI
  window?: { api?: TerraEditAPI }
}

export function installMockWindowApi(overrides?: Partial<TerraEditAPI>): () => void {
  const globalRef = globalThis as GlobalWithApi
  const win = globalRef.window

  const previousGlobal = globalRef.api
  const previousWindow = win?.api

  const api: TerraEditAPI = {
    getBackendUrl: vi.fn().mockResolvedValue('http://localhost:54321'),
    showOpenDialog: vi.fn().mockResolvedValue(null),
    showSaveDialog: vi.fn().mockResolvedValue(null),
    showOpenDirectory: vi.fn().mockResolvedValue(null),
    openProjectsFolder: vi.fn().mockResolvedValue('/mock/projects'),
    log: vi.fn().mockResolvedValue(undefined),
    getRuntimeVersions: vi.fn().mockReturnValue({
      electron: '0.0.0',
      chrome: '0.0.0',
      node: '0.0.0',
    }),
    onMenuAction: vi.fn().mockImplementation(() => () => {}),
    ...overrides,
  }

  Object.defineProperty(globalRef, 'api', {
    value: api,
    writable: true,
    configurable: true,
  })

  if (win) {
    Object.defineProperty(win, 'api', {
      value: api,
      writable: true,
      configurable: true,
    })
  }

  return () => {
    if (previousGlobal === undefined) {
      Object.defineProperty(globalRef, 'api', {
        value: undefined,
        writable: true,
        configurable: true,
      })
    } else {
      Object.defineProperty(globalRef, 'api', {
        value: previousGlobal,
        writable: true,
        configurable: true,
      })
    }

    if (!win) return

    if (previousWindow === undefined) {
      Object.defineProperty(win, 'api', {
        value: undefined,
        writable: true,
        configurable: true,
      })
      return
    }

    Object.defineProperty(win, 'api', {
      value: previousWindow,
      writable: true,
      configurable: true,
    })
  }
}
