import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { useProjectStore } from './project'

describe('selectedLayerId', () => {
  beforeEach(() => {
    useProjectStore.setState({
      selectedLayerId: null,
      layers: [
        { id: 'a', type: 'berm', name: 'Layer A', enabled: true },
        { id: 'b', type: 'region', name: 'Layer B', enabled: true },
      ],
    })
  })

  it('should initialize to null', () => {
    const state = useProjectStore.getState()
    expect(state.selectedLayerId).toBeNull()
  })

  it('should update selection correctly', () => {
    const { setSelectedLayerId } = useProjectStore.getState()
    setSelectedLayerId('a')
    expect(useProjectStore.getState().selectedLayerId).toBe('a')
  })

  it('should clear selection when set to null', () => {
    const { setSelectedLayerId } = useProjectStore.getState()
    setSelectedLayerId('a')
    setSelectedLayerId(null)
    expect(useProjectStore.getState().selectedLayerId).toBeNull()
  })

  it('should clear selection on clearProject', () => {
    const { setSelectedLayerId, clearProject } = useProjectStore.getState()
    setSelectedLayerId('a')
    clearProject()
    expect(useProjectStore.getState().selectedLayerId).toBeNull()
  })
})

describe('bermDefaults', () => {
  beforeEach(() => {
    useProjectStore.setState({
      bermDefaults: {
        topWidth: 5,
        leftSlope: 2,
        rightSlope: 2,
      },
    })
  })

  it('should initialize with correct default values', () => {
    const state = useProjectStore.getState()
    expect(state.bermDefaults).toEqual({
      topWidth: 5,
      leftSlope: 2,
      rightSlope: 2,
    })
  })

  it('should update topWidth correctly', () => {
    const { setBermDefault } = useProjectStore.getState()
    setBermDefault('topWidth', 10)
    expect(useProjectStore.getState().bermDefaults.topWidth).toBe(10)
  })

  it('should update leftSlope correctly', () => {
    const { setBermDefault } = useProjectStore.getState()
    setBermDefault('leftSlope', 3)
    expect(useProjectStore.getState().bermDefaults.leftSlope).toBe(3)
  })

  it('should update rightSlope correctly', () => {
    const { setBermDefault } = useProjectStore.getState()
    setBermDefault('rightSlope', 4)
    expect(useProjectStore.getState().bermDefaults.rightSlope).toBe(4)
  })

  it('should reset defaults on clearProject', () => {
    const { setBermDefault, clearProject } = useProjectStore.getState()
    setBermDefault('topWidth', 100)
    setBermDefault('leftSlope', 10)
    clearProject()

    const state = useProjectStore.getState()
    expect(state.bermDefaults).toEqual({
      topWidth: 5,
      leftSlope: 2,
      rightSlope: 2,
    })
  })
})

describe('channelDefaults', () => {
  beforeEach(() => {
    useProjectStore.setState({
      channelDefaults: {
        width: 20,
        mode: 'cut',
      },
    })
  })

  it('should initialize with correct default values', () => {
    const state = useProjectStore.getState()
    expect(state.channelDefaults).toEqual({
      width: 20,
      mode: 'cut',
    })
  })

  it('should update width correctly', () => {
    const { setChannelDefault } = useProjectStore.getState()
    setChannelDefault('width', 30)
    expect(useProjectStore.getState().channelDefaults.width).toBe(30)
  })

  it('should update mode correctly', () => {
    const { setChannelDefault } = useProjectStore.getState()
    setChannelDefault('mode', 'fill')
    expect(useProjectStore.getState().channelDefaults.mode).toBe('fill')
  })

  it('should reset defaults on clearProject', () => {
    const { setChannelDefault, clearProject } = useProjectStore.getState()
    setChannelDefault('width', 99)
    setChannelDefault('mode', 'fill')
    clearProject()

    const state = useProjectStore.getState()
    expect(state.channelDefaults).toEqual({
      width: 20,
      mode: 'cut',
    })
  })
})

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
