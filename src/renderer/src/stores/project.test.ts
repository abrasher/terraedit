import { describe, it, expect, beforeEach } from 'vitest'
import { useProjectStore } from './project'
import type { EditFeature } from '@renderer/lib/edits/types'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('Color Ramp State', () => {
  beforeEach(() => {
    // Reset store before each test without creating history
    const initialState = useProjectStore.getInitialState()
    useProjectStore.temporal.getState().clear()
    useProjectStore.setState(initialState, false)
  })

  it('should initialize with unlocked color ramp', () => {
    const state = useProjectStore.getState()
    expect(state.colorRampLocked).toBe(false)
    expect(state.lockedElevationRange).toBeNull()
    expect(state.viewportElevationRange).toBeNull()
  })

  it('should update color ramp locked state', () => {
    const { setColorRampLocked } = useProjectStore.getState()

    setColorRampLocked(true)
    expect(useProjectStore.getState().colorRampLocked).toBe(true)

    setColorRampLocked(false)
    expect(useProjectStore.getState().colorRampLocked).toBe(false)
  })

  it('should update locked elevation range', () => {
    const { setLockedElevationRange } = useProjectStore.getState()
    const range: [number, number] = [100, 500]

    setLockedElevationRange(range)
    expect(useProjectStore.getState().lockedElevationRange).toEqual(range)

    setLockedElevationRange(null)
    expect(useProjectStore.getState().lockedElevationRange).toBeNull()
  })

  it('should update viewport elevation range', () => {
    const { setViewportElevationRange } = useProjectStore.getState()
    const range: [number, number] = [120, 450]

    setViewportElevationRange(range)
    expect(useProjectStore.getState().viewportElevationRange).toEqual(range)

    setViewportElevationRange(null)
    expect(useProjectStore.getState().viewportElevationRange).toBeNull()
  })

  it('should not include color ramp state in undo history', () => {
    const { setColorRampLocked, setLockedElevationRange, upsertEdit } = useProjectStore.getState()

    // Clear temporal state first
    useProjectStore.temporal.getState().clear()

    // Call an undoable action first
    const mockEdit: EditFeature = {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
      properties: {
        id: 'test-edit-id',
        type: 'berm',
        enabled: true,
        created_at: Date.now(),
        elevations: [10, 20],
        top_width: 5,
        left_slope: 2,
        right_slope: 2,
      },
    }
    upsertEdit(mockEdit)

    // Call color ramp actions (should NOT be tracked in undo history)
    setColorRampLocked(true)
    setLockedElevationRange([100, 500])

    // Get the past states
    const pastStates = useProjectStore.temporal.getState().pastStates

    // Verify that past states only contain partialized fields (layers, editsById)
    pastStates.forEach((state) => {
      // Color ramp properties should NOT be in any past state
      expect(state).not.toHaveProperty('colorRampLocked')
      expect(state).not.toHaveProperty('lockedElevationRange')
      expect(state).not.toHaveProperty('viewportElevationRange')

      // Only partialized fields should be present
      expect(state).toHaveProperty('layers')
      expect(state).toHaveProperty('editsById')
    })
  })
})
