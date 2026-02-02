import { vi } from 'vitest'
import type { TerraEditAPI } from '../../types/api'

export function installMockWindowApi(overrides?: Partial<TerraEditAPI>): () => void {
  const win = (globalThis as any).window as any

  const previousGlobal = (globalThis as any).api as TerraEditAPI | undefined
  const previousWindow = win?.api as TerraEditAPI | undefined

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
    ...(overrides ?? {}),
  }

  Object.defineProperty(globalThis, 'api', {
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
      delete (globalThis as any).api
    } else {
      Object.defineProperty(globalThis, 'api', {
        value: previousGlobal,
        writable: true,
        configurable: true,
      })
    }

    if (!win) return

    if (previousWindow === undefined) {
      delete (win as any).api
      return
    }

    Object.defineProperty(win, 'api', {
      value: previousWindow,
      writable: true,
      configurable: true,
    })
  }
}
