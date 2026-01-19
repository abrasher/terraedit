/**
 * Tests for edit synchronization utilities
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getEditsSnapshot } from './sync'

// Mock window.api
const mockApi = {
  getEditsSnapshot: vi.fn(),
}

// Setup mock window.api before each test
beforeEach(() => {
  vi.clearAllMocks()
  ;(global as any).window = { api: mockApi }
})

const mockSnapshot = {
  edit_version: 42,
  layer_order: ['edit1'],
  layer_names: { edit1: 'Berm 1' },
  features: [],
}

describe('getEditsSnapshot', () => {
  it('should return snapshot from backend', async () => {
    mockApi.getEditsSnapshot.mockResolvedValue(mockSnapshot)

    const result = await getEditsSnapshot()

    expect(mockApi.getEditsSnapshot).toHaveBeenCalled()
    expect(result.edit_version).toBe(42)
    expect(result.layer_order).toEqual(['edit1'])
  })
})
