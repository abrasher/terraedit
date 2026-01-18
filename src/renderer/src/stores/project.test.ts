import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { useProjectStore } from './project'

describe('setLayerOrder strict behavior', () => {
  beforeEach(() => {
    // Reset store before each test
    useProjectStore.setState({
      layers: [
        { id: 'a', type: 'berm', name: 'Layer A', enabled: true },
        { id: 'b', type: 'region', name: 'Layer B', enabled: true },
        { id: 'c', type: 'berm', name: 'Layer C', enabled: false },
      ],
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('should reorder layers correctly with all valid IDs', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { setLayerOrder } = useProjectStore.getState()
    setLayerOrder(['c', 'a', 'b'])

    const state = useProjectStore.getState()
    expect(state.layers.map((l) => l.id)).toEqual(['c', 'a', 'b'])
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    expect(consoleWarnSpy).not.toHaveBeenCalled()
  })

  it('should log error when new order contains IDs not in current state', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { setLayerOrder } = useProjectStore.getState()
    setLayerOrder(['a', 'b', 'unknown-id'])

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[setLayerOrder] Layer IDs not found in current state:',
      ['unknown-id'],
      'Current layers:',
      ['a', 'b', 'c']
    )

    // Should still include valid IDs
    const state = useProjectStore.getState()
    expect(state.layers.map((l) => l.id)).toEqual(['a', 'b'])
  })

  it('should log warning when current IDs are being dropped from new order', () => {
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { setLayerOrder } = useProjectStore.getState()
    // Only include 'a' and 'b', dropping 'c'
    setLayerOrder(['a', 'b'])

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      '[setLayerOrder] Layer IDs will be dropped from order:',
      ['c'],
      'This may indicate a state mismatch.'
    )

    // Should result in only the specified IDs
    const state = useProjectStore.getState()
    expect(state.layers.map((l) => l.id)).toEqual(['a', 'b'])
  })

  it('should log both error and warning when order has unknown IDs and drops existing IDs', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { setLayerOrder } = useProjectStore.getState()
    // Include unknown 'x', missing 'c'
    setLayerOrder(['a', 'b', 'x'])

    expect(consoleErrorSpy).toHaveBeenCalled()
    expect(consoleWarnSpy).toHaveBeenCalled()

    const state = useProjectStore.getState()
    // Only valid IDs remain
    expect(state.layers.map((l) => l.id)).toEqual(['a', 'b'])
  })
})

// TODO: Re-enable after edit-persistence spec implementation
// Note: These tests use the old Zundo-based temporal state which no longer exists
// The undo/redo system has been replaced with UndoManager (see lib/undo/)
// The store no longer has editsById or upsertEdit - those are now in OpenLayers
describe.skip('Color Ramp State', () => {
  beforeEach(() => {
    // Reset store before each test without creating history
    const initialState = useProjectStore.getInitialState()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(useProjectStore as any).temporal?.getState().clear()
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
    // NOTE: This test is outdated - undo/redo now uses UndoManager, not Zundo temporal state
    // The store no longer has editsById or upsertEdit - those are now in OpenLayers
    const { setColorRampLocked, setLockedElevationRange, addLayer } = useProjectStore.getState()

    // Clear temporal state first
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(useProjectStore as any).temporal?.getState().clear()

    // Call an action that modifies layers (used to be undoable)
    addLayer({
      id: 'test-edit-id',
      type: 'berm',
      name: 'Test Berm',
      enabled: true,
    })

    // Call color ramp actions (should NOT be tracked in undo history)
    setColorRampLocked(true)
    setLockedElevationRange([100, 500])

    // Get the past states
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pastStates = (useProjectStore as any).temporal?.getState().pastStates ?? []

    // Verify that past states only contain partialized fields (layers)
    pastStates.forEach((state: Record<string, unknown>) => {
      // Color ramp properties should NOT be in any past state
      expect(state).not.toHaveProperty('colorRampLocked')
      expect(state).not.toHaveProperty('lockedElevationRange')
      expect(state).not.toHaveProperty('viewportElevationRange')

      // Only partialized fields should be present
      expect(state).toHaveProperty('layers')
    })
  })
})
