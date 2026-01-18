/**
 * Tests for edit synchronization utilities
 *
 * Per edit-persistence spec:
 * - Backend sync happens on mouse up after geometry changes
 * - Sync is debounced for rapid undo/redo sequences
 * - All mutation endpoints return EditsSnapshot with edit_version
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  scheduleFeatureSync,
  syncFeatureImmediately,
  cancelFeatureSync,
  cancelAllPendingSyncs,
  hasPendingSyncs,
  getEditsSnapshot,
  removeFeatureFromBackend,
  setLayerOrderOnBackend,
  renameLayerOnBackend,
  clearEditsOnBackend,
} from './sync'
import type { EditFeature, BermProperties } from './types'

// Mock window.api
const mockApi = {
  upsertEdit: vi.fn(),
  removeEdit: vi.fn(),
  setLayerOrder: vi.fn(),
  renameLayer: vi.fn(),
  clearEdits: vi.fn(),
  getEditsSnapshot: vi.fn(),
}

// Mock the project store
const mockSetEditVersion = vi.fn()

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: {
    getState: () => ({
      setEditVersion: mockSetEditVersion,
    }),
  },
}))

// Setup mock window.api before each test
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  ;(global as any).window = { api: mockApi }
})

afterEach(() => {
  vi.useRealTimers()
  cancelAllPendingSyncs()
})

const createTestFeature = (id: string): EditFeature => ({
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  },
  properties: {
    id,
    type: 'berm',
    enabled: true,
    created_at: 12345,
    elevations: [100],
    top_width: 5,
    left_slope: 2,
    right_slope: 2,
  } as BermProperties,
})

const mockSnapshot = {
  edit_version: 42,
  layer_order: ['edit1'],
  layer_names: { edit1: 'Berm 1' },
  features: [],
}

describe('scheduleFeatureSync', () => {
  it('should debounce sync calls', async () => {
    mockApi.upsertEdit.mockResolvedValue(mockSnapshot)
    const feature = createTestFeature('edit1')

    scheduleFeatureSync(feature, { debounceMs: 100 })
    scheduleFeatureSync(feature, { debounceMs: 100 })
    scheduleFeatureSync(feature, { debounceMs: 100 })

    expect(mockApi.upsertEdit).not.toHaveBeenCalled()
    expect(hasPendingSyncs()).toBe(true)

    await vi.advanceTimersByTimeAsync(150)

    expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
    expect(mockSetEditVersion).toHaveBeenCalledWith(42)
  })

  it('should cancel previous sync when new one is scheduled', async () => {
    mockApi.upsertEdit.mockResolvedValue(mockSnapshot)
    const feature1 = createTestFeature('edit1')

    scheduleFeatureSync(feature1, { debounceMs: 100 })
    await vi.advanceTimersByTimeAsync(50)

    // Schedule another sync - should cancel the first
    scheduleFeatureSync(feature1, { debounceMs: 100 })
    await vi.advanceTimersByTimeAsync(150)

    expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
  })

  it('should not sync feature without id', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const feature = createTestFeature('edit1')
    feature.properties.id = undefined

    scheduleFeatureSync(feature)

    expect(consoleError).toHaveBeenCalledWith('scheduleFeatureSync: feature missing id')
    expect(hasPendingSyncs()).toBe(false)

    consoleError.mockRestore()
  })
})

describe('syncFeatureImmediately', () => {
  it('should sync immediately without debounce', async () => {
    mockApi.upsertEdit.mockResolvedValue(mockSnapshot)
    const feature = createTestFeature('edit1')

    const result = await syncFeatureImmediately(feature)

    expect(mockApi.upsertEdit).toHaveBeenCalledWith(feature, undefined)
    expect(mockSetEditVersion).toHaveBeenCalledWith(42)
    expect(result.edit_version).toBe(42)
  })

  it('should cancel pending debounced sync', async () => {
    mockApi.upsertEdit.mockResolvedValue(mockSnapshot)
    const feature = createTestFeature('edit1')

    scheduleFeatureSync(feature, { debounceMs: 100 })
    expect(hasPendingSyncs()).toBe(true)

    await syncFeatureImmediately(feature)

    expect(hasPendingSyncs()).toBe(false)
    expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
  })

  it('should throw for feature without id', async () => {
    const feature = createTestFeature('edit1')
    feature.properties.id = undefined

    await expect(syncFeatureImmediately(feature)).rejects.toThrow(
      'syncFeatureImmediately: feature missing id'
    )
  })
})

describe('cancelFeatureSync', () => {
  it('should cancel pending sync for specific feature', async () => {
    mockApi.upsertEdit.mockResolvedValue(mockSnapshot)
    const feature = createTestFeature('edit1')

    scheduleFeatureSync(feature, { debounceMs: 100 })
    expect(hasPendingSyncs()).toBe(true)

    cancelFeatureSync('edit1')
    expect(hasPendingSyncs()).toBe(false)

    await vi.advanceTimersByTimeAsync(150)
    expect(mockApi.upsertEdit).not.toHaveBeenCalled()
  })
})

describe('cancelAllPendingSyncs', () => {
  it('should cancel all pending syncs', async () => {
    mockApi.upsertEdit.mockResolvedValue(mockSnapshot)

    scheduleFeatureSync(createTestFeature('edit1'), { debounceMs: 100 })
    scheduleFeatureSync(createTestFeature('edit2'), { debounceMs: 100 })

    expect(hasPendingSyncs()).toBe(true)

    cancelAllPendingSyncs()
    expect(hasPendingSyncs()).toBe(false)

    await vi.advanceTimersByTimeAsync(150)
    expect(mockApi.upsertEdit).not.toHaveBeenCalled()
  })
})

describe('getEditsSnapshot', () => {
  it('should return snapshot from backend', async () => {
    mockApi.getEditsSnapshot.mockResolvedValue(mockSnapshot)

    const result = await getEditsSnapshot()

    expect(mockApi.getEditsSnapshot).toHaveBeenCalled()
    expect(result.edit_version).toBe(42)
    expect(result.layer_order).toEqual(['edit1'])
  })
})

describe('removeFeatureFromBackend', () => {
  it('should remove feature and update edit version', async () => {
    mockApi.removeEdit.mockResolvedValue(mockSnapshot)

    const result = await removeFeatureFromBackend('edit1')

    expect(mockApi.removeEdit).toHaveBeenCalledWith('edit1')
    expect(mockSetEditVersion).toHaveBeenCalledWith(42)
    expect(result.edit_version).toBe(42)
  })
})

describe('setLayerOrderOnBackend', () => {
  it('should set layer order and update edit version', async () => {
    mockApi.setLayerOrder.mockResolvedValue(mockSnapshot)

    const result = await setLayerOrderOnBackend(['edit2', 'edit1'])

    expect(mockApi.setLayerOrder).toHaveBeenCalledWith(['edit2', 'edit1'])
    expect(mockSetEditVersion).toHaveBeenCalledWith(42)
    expect(result.edit_version).toBe(42)
  })
})

describe('renameLayerOnBackend', () => {
  it('should rename layer and update edit version', async () => {
    mockApi.renameLayer.mockResolvedValue(mockSnapshot)

    const result = await renameLayerOnBackend('edit1', 'New Name')

    expect(mockApi.renameLayer).toHaveBeenCalledWith('edit1', 'New Name')
    expect(mockSetEditVersion).toHaveBeenCalledWith(42)
    expect(result.edit_version).toBe(42)
  })
})

describe('clearEditsOnBackend', () => {
  it('should clear all edits and update edit version', async () => {
    const emptySnapshot = { ...mockSnapshot, features: [], layer_order: [], layer_names: {} }
    mockApi.clearEdits.mockResolvedValue(emptySnapshot)

    const result = await clearEditsOnBackend()

    expect(mockApi.clearEdits).toHaveBeenCalled()
    expect(mockSetEditVersion).toHaveBeenCalledWith(42)
    expect(result.edit_version).toBe(42)
  })
})
