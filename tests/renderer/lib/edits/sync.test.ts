/**
 * Tests for edit synchronization utilities.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getEditsSnapshot } from '@/lib/edits/sync'

// Mock the Orval-generated API function
vi.mock('@renderer/lib/api/generated', () => ({
  snapshot: vi.fn(),
}))

import { snapshot } from '@renderer/lib/api/generated'

const mockSnapshot = vi.mocked(snapshot)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getEditsSnapshot', () => {
  it('returns snapshot from backend', async () => {
    const expectedSnapshot = {
      editVersion: 42,
      layerOrder: ['edit1'],
      layerNames: { edit1: 'Berm 1' },
      features: [],
    }
    mockSnapshot.mockResolvedValueOnce({
      data: expectedSnapshot,
      status: 200,
      headers: new Headers(),
    })

    const result = await getEditsSnapshot()

    expect(mockSnapshot).toHaveBeenCalledOnce()
    expect(result.editVersion).toBe(42)
    expect(result.layerOrder).toEqual(['edit1'])
  })

  it('passes through backend errors', async () => {
    mockSnapshot.mockRejectedValueOnce(new Error('Backend connection failed'))

    await expect(getEditsSnapshot()).rejects.toThrow('Backend connection failed')
  })
})
