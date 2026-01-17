import { describe, it, expect, vi } from 'vitest'
import {
  createElevationStyle,
  createHillshadedElevationStyle,
  getElevationAtCoordinate,
  getViewportElevationStats,
} from './map-utils'
import OlMap from 'ol/Map'
import WebGLTileLayer from 'ol/layer/WebGLTile'
import View from 'ol/View'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('createElevationStyle', () => {
  it('should create style with correct breakpoints', () => {
    const min = 100
    const max = 500
    const style = createElevationStyle(min, max)

    expect(style.variables.minElev).toBe(100)
    expect(style.variables.maxElev).toBe(500)
    expect(style.variables.q1).toBe(200) // 100 + 400 * 0.25
    expect(style.variables.q2).toBe(300) // 100 + 400 * 0.5
    expect(style.variables.q3).toBe(400) // 100 + 400 * 0.75

    expect(style.color).toContain('interpolate')
    expect(style.color).toContainEqual(['linear'])
    expect(style.color).toContainEqual(['var', 'minElev'])
    expect(style.color).toContainEqual(['var', 'q1'])
    expect(style.color).toContainEqual(['var', 'q2'])
    expect(style.color).toContainEqual(['var', 'q3'])
    expect(style.color).toContainEqual(['var', 'maxElev'])
  })
})

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('createHillshadedElevationStyle', () => {
  it('should include default hillshade variables', () => {
    const style = createHillshadedElevationStyle(100, 500)

    expect(style.variables.sunEl).toBe(45)
    expect(style.variables.sunAz).toBe(315)
    expect(style.variables.vert).toBe(1)
    expect(style.variables.ambient).toBe(0.25)

    expect(style.color[0]).toBe('color')
  })

  it('should allow overriding hillshade variables', () => {
    const style = createHillshadedElevationStyle(0, 100, {
      sunEl: 30,
      sunAz: 90,
      vert: 2,
      ambient: 0.1,
    })

    expect(style.variables.sunEl).toBe(30)
    expect(style.variables.sunAz).toBe(90)
    expect(style.variables.vert).toBe(2)
    expect(style.variables.ambient).toBe(0.1)
  })
})

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('getElevationAtCoordinate', () => {
  it('should return elevation when data is valid', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])

    const mockLayer = {
      getData: vi.fn().mockReturnValue([250]),
    } as unknown as WebGLTileLayer

    const result = getElevationAtCoordinate(map, mockLayer, [5, 5])

    expect(result).toBe(250)
  })

  it('should return null for nodata or missing samples', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])

    const mockLayer = {
      getData: vi.fn().mockReturnValue([-9999]),
    } as unknown as WebGLTileLayer

    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue(null as unknown as [number, number])
    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
  })
})

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('getViewportElevationStats', () => {
  it('should calculate min and max from sampled pixels', () => {
    // Create mock map
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({
        center: [0, 0],
        zoom: 10,
      }),
    })

    // Mock map size
    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])

    // Mock getPixelFromCoordinate to return valid pixel coordinates
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    // Mock layer with getData returning varied elevations
    const mockLayer = {
      getData: vi
        .fn()
        .mockReturnValueOnce([100]) // min
        .mockReturnValueOnce([500]) // max
        .mockReturnValue([250]), // middle values
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toEqual({ min: 100, max: 500 })
  })

  it('should return null when all samples are nodata', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = {
      getData: vi.fn().mockReturnValue([-9999]),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('should return null when layer returns undefined', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = {
      getData: vi.fn().mockReturnValue(undefined),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('should skip NaN and infinite values', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = {
      getData: vi
        .fn()
        .mockReturnValueOnce([NaN])
        .mockReturnValueOnce([Infinity])
        .mockReturnValueOnce([-10000])
        .mockReturnValue([200]),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toEqual({ min: 200, max: 200 })
  })

  it('should return null when no valid samples found', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = {
      getData: vi.fn().mockReturnValue(undefined),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('should return null when map size is null', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    vi.spyOn(map, 'getSize').mockReturnValue(undefined)

    const mockLayer = {
      getData: vi.fn().mockReturnValue([200]),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })
})
