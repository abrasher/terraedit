import { vi, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom'

afterEach(() => {
  cleanup()
})

// Polyfill ResizeObserver for OpenLayers
;(globalThis as any).ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

// Mock Electron APIs
Object.defineProperty(window, 'electron', {
  value: {
    ipcRenderer: {
      invoke: vi.fn(),
    },
    dialog: {
      showOpen: vi.fn(),
      showSave: vi.fn(),
      showOpenDirectory: vi.fn(),
    },
  },
  writable: true,
})

Object.defineProperty(window, 'api', {
  value: {
    getBackendUrl: vi.fn().mockResolvedValue('http://localhost:54321'),
    convertDtmToCog: vi.fn(),
    getDtmMetadata: vi.fn(),
    listProjects: vi.fn(),
    createProject: vi.fn(),
    openProject: vi.fn(),
    listEdits: vi.fn(),
    upsertEdit: vi.fn(),
    deleteEdit: vi.fn(),
  },
  writable: true,
})

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

// Mock fetch
vi.stubGlobal('fetch', vi.fn())
