import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createOlHarness } from './olHarness'
import {
  getElevationAtCoordinate,
  getViewportElevationStats,
} from '../../src/renderer/src/lib/map-utils'
import OlMap from 'ol/Map'
import WebGLTileLayer from 'ol/layer/WebGLTile'
import View from 'ol/View'
import DataTileSource from 'ol/source/DataTile'
import { TileGrid } from 'ol/tilegrid'

describe('getElevationAtCoordinate (integration)', () => {
  let ol: ReturnType<typeof createOlHarness>
  let target: HTMLDivElement

  beforeEach(() => {
    ol = createOlHarness()
    target = document.createElement('div')
    target.style.width = '256px'
    target.style.height = '256px'
    document.body.append(target)
  })

  afterEach(() => {
    ol.dispose()
    target.remove()
  })

  it('returns elevation when data is valid', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([250]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])
    vi.spyOn(mockLayer, 'getData').mockReturnValue([250] as any)

    const result = getElevationAtCoordinate(map, mockLayer, [5, 5])

    expect(result).toBe(250)
  })

  it('returns null for nodata values', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([-9999]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])
    vi.spyOn(mockLayer, 'getData').mockReturnValue([-9999] as any)

    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
  })

  it('returns null for missing samples', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([250]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue(null as unknown as [number, number])

    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
  })

  it('returns null for undefined data', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([250]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])
    vi.spyOn(mockLayer, 'getData').mockReturnValue(undefined as any)

    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
  })

  it('returns null for NaN values', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([Number.NaN]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])
    vi.spyOn(mockLayer, 'getData').mockReturnValue([Number.NaN] as any)

    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
  })

  it('returns null for infinite values', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([Infinity]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])
    vi.spyOn(mockLayer, 'getData').mockReturnValue([Infinity] as any)

    expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
  })
})

describe('getViewportElevationStats (integration)', () => {
  let ol: ReturnType<typeof createOlHarness>
  let target: HTMLDivElement

  beforeEach(() => {
    ol = createOlHarness()
    target = document.createElement('div')
    target.style.width = '256px'
    target.style.height = '256px'
    document.body.append(target)
  })

  afterEach(() => {
    ol.dispose()
    target.remove()
  })

  it('calculates min and max from sampled pixels', () => {
    const map = new OlMap({
      target,
      view: new View({
        center: [0, 0],
        zoom: 10,
      }),
    })
    ol.registerMap(map)

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map.getView(), 'calculateExtent').mockReturnValue([-180, -90, 180, 90])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([250]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(mockLayer, 'getData')
      .mockReturnValueOnce([100] as any)
      .mockReturnValueOnce([500] as any)
      .mockReturnValue([250] as any)

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toEqual({ min: 100, max: 500 })
  })

  it('returns null when all samples are nodata', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map.getView(), 'calculateExtent').mockReturnValue([-180, -90, 180, 90])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([-9999]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(mockLayer, 'getData').mockReturnValue([-9999] as any)

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('returns null when layer returns undefined', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map.getView(), 'calculateExtent').mockReturnValue([-180, -90, 180, 90])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([200]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(mockLayer, 'getData').mockReturnValue(undefined as any)

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('skips NaN and infinite values', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    vi.spyOn(map, 'getSize').mockReturnValue([1000, 1000])
    vi.spyOn(map.getView(), 'calculateExtent').mockReturnValue([-180, -90, 180, 90])
    vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([500, 500])

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([200]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    vi.spyOn(mockLayer, 'getData')
      .mockReturnValueOnce([Number.NaN] as any)
      .mockReturnValueOnce([Infinity] as any)
      .mockReturnValueOnce([-10_000] as any)
      .mockReturnValue([200] as any)

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toEqual({ min: 200, max: 200 })
  })

  it('returns null when map size is null', () => {
    const map = new OlMap({
      target,
      view: new View({ center: [0, 0], zoom: 10 }),
    })
    ol.registerMap(map)

    vi.spyOn(map, 'getSize').mockReturnValue(undefined)

    const mockLayer = new WebGLTileLayer({
      source: new DataTileSource({
        loader: () => new Float32Array([200]),
        tileGrid: new TileGrid({
          extent: [-180, -90, 180, 90],
          tileSize: 256,
          resolutions: [1],
        }),
      }),
    })

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })
})
