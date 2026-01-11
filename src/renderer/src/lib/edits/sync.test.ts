/**
 * Tests for edit synchronization utilities
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { syncEditsToBackend } from './sync'

const mockWindow = {
  api: {
    'edits/clear': vi.fn(),
    'edits/upsert': vi.fn(),
    'edits/set_layer_order': vi.fn(),
  },
}

Object.assign(window, mockWindow)

// Mock store state setter
const mockSetState = vi.fn()
vi.mock('@renderer/stores/project', () => ({
  useProjectStore: {
    getState: () => ({
      projectId: 'test-project',
      layers: [{ id: 'edit1', type: 'berm' as const, name: 'Berm 1' }],
      editsById: {
        edit1: {
          type: 'Feature' as const,
          geometry: {
            type: 'LineString' as const,
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
          properties: {
            id: 'edit1',
            created_at: 1234567890,
            enabled: true,
            type: 'berm' as const,
            elevations: [100],
            top_width: 5.0,
            left_slope: 2.0,
            right_slope: 2.0,
          },
        },
      },
      editVersion: null,
      setEditVersion: mockSetState,
    }),
  },
}))

describe('syncEditsToBackend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should clear, upsert edits, and set layer order', async () => {
    mockWindow.api['edits/clear'].mockResolvedValue({})
    mockWindow.api['edits/upsert'].mockResolvedValue({ edit_version: 5 })
    mockWindow.api['edits/set_layer_order'].mockResolvedValue({ edit_version: 5 })

    await syncEditsToBackend()

    expect(mockWindow.api['edits/clear']).toHaveBeenCalledWith({ project_id: 'test-project' })
    expect(mockWindow.api['edits/upsert']).toHaveBeenCalledWith({
      project_id: 'test-project',
      feature: expect.any(Object),
    })
    expect(mockWindow.api['edits/set_layer_order']).toHaveBeenCalledWith({
      project_id: 'test-project',
      layer_ids: ['edit1'],
    })
    expect(mockSetState).toHaveBeenCalledWith(5)
  })

  it('should throw error on sync failure', async () => {
    mockWindow.api['edits/clear'].mockRejectedValue(new Error('Network error'))

    await expect(syncEditsToBackend()).rejects.toThrow('Failed to sync edits to backend')
  })
})
