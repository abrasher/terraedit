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
