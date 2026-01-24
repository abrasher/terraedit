/**
 * Tests for edit synchronization utilities
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getEditsSnapshot } from './sync'

const snapshot = vi.fn()

vi.mock('@renderer/lib/api/generated', () => ({
  snapshot: (...args: unknown[]) => snapshot(...args),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

const mockSnapshot = {
  editVersion: 42,
  layerOrder: ['edit1'],
  layerNames: { edit1: 'Berm 1' },
  features: [],
}

describe('getEditsSnapshot', () => {
  it('should return snapshot from backend', async () => {
    snapshot.mockResolvedValue({ data: mockSnapshot, status: 200 })

    const result = await getEditsSnapshot()

    expect(snapshot).toHaveBeenCalled()
    expect(result.editVersion).toBe(42)
    expect(result.layerOrder).toEqual(['edit1'])
  })
})
