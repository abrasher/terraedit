import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom'
import { afterEach, beforeEach, vi } from 'vitest'

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as any
  )

  vi.stubGlobal('fetch', () => {
    throw new Error('fetch called without mock')
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
