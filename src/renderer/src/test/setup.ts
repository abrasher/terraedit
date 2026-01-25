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
Object.defineProperty(globalThis, 'electron', {
  value: {
    ipcRenderer: {
      send: vi.fn(),
      invoke: vi.fn(),
      on: vi.fn(),
      once: vi.fn(),
      removeAllListeners: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  writable: true,
})

Object.defineProperty(globalThis, 'api', {
  value: {
    getBackendUrl: vi.fn().mockResolvedValue('http://localhost:54321'),
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
    showOpenDirectory: vi.fn(),
    openProjectsFolder: vi.fn(),
    log: vi.fn(),
  },
  writable: true,
})

Object.defineProperty(globalThis, 'matchMedia', {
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
