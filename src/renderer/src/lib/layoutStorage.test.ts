import { describe, it, expect, vi, beforeEach } from 'vitest'
import { loadLayout, saveLayout, clearLayout } from './layoutStorage'

const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
  }
})()
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock })

describe('layoutStorage', () => {
  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllMocks()
  })

  describe('loadLayout', () => {
    it('returns null when storage is empty', () => {
      expect(loadLayout()).toBeNull()
    })

    it('returns parsed layout when valid JSON exists', () => {
      const layout = { panels: [], groups: [] }
      localStorageMock.getItem.mockReturnValueOnce(JSON.stringify(layout))
      expect(loadLayout()).toEqual(layout)
    })

    it('returns null and clears storage when JSON is invalid', () => {
      localStorageMock.getItem.mockReturnValueOnce('invalid{json')
      expect(loadLayout()).toBeNull()
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
    })
  })

  describe('saveLayout', () => {
    it('saves layout as JSON string', () => {
      const layout = { panels: [], groups: [] }
      saveLayout(layout)
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'dockview.layout.v1',
        JSON.stringify(layout)
      )
    })
  })

  describe('clearLayout', () => {
    it('removes the storage key', () => {
      clearLayout()
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
    })
  })
})
