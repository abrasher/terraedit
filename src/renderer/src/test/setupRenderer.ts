import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom'
import { afterEach, beforeEach, vi } from 'vitest'

import { registerStoreReset, resetAllStores } from '@/test/utils/resetStores'
import { useProjectStore } from '@/stores/project'

const resetProjectStore = () => {
  useProjectStore.getState().clearProject()
}

registerStoreReset(resetProjectStore)

beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('fetch called without mock')
  })
})
;(globalThis as any).ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

afterEach(() => {
  resetAllStores()
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
