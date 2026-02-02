import { describe, it, expect, vi } from 'vitest'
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
  it('returns elevation when data is valid', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
      vi.spyOn(mockLayer, 'getData').mockReturnValue([250])

      const result = getElevationAtCoordinate(map, mockLayer, [5, 5])

      expect(result).toBe(250)
    })
  })

  it('returns null for nodata values', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
      vi.spyOn(mockLayer, 'getData').mockReturnValue([-9999])

      expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
    })
  })

  it('returns null for missing samples', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
  })

  it('returns null for undefined data', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
      vi.spyOn(mockLayer, 'getData').mockReturnValue(undefined)

      expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
    })
  })

  it('returns null for NaN values', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

      const mockLayer = new WebGLTileLayer({
        source: new DataTileSource({
          loader: () => new Float32Array([NaN]),
          tileGrid: new TileGrid({
            extent: [-180, -90, 180, 90],
            tileSize: 256,
            resolutions: [1],
          }),
        }),
      })

      vi.spyOn(map, 'getPixelFromCoordinate').mockReturnValue([10, 20])
      vi.spyOn(mockLayer, 'getData').mockReturnValue([NaN])

      expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
    })
  })

  it('returns null for infinite values', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
      vi.spyOn(mockLayer, 'getData').mockReturnValue([Infinity])

      expect(getElevationAtCoordinate(map, mockLayer, [5, 5])).toBeNull()
    })
  })
})

describe('getViewportElevationStats (integration)', () => {
  it('calculates min and max from sampled pixels', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({
          center: [0, 0],
          zoom: 10,
        }),
      })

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
        .mockReturnValueOnce([100])
        .mockReturnValueOnce([500])
        .mockReturnValue([250])

      const result = getViewportElevationStats(map, mockLayer)

      expect(result).toEqual({ min: 100, max: 500 })
    })
  })

  it('returns null when all samples are nodata', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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

      vi.spyOn(mockLayer, 'getData').mockReturnValue([-9999])

      const result = getViewportElevationStats(map, mockLayer)

      expect(result).toBeNull()
    })
  })

  it('returns null when layer returns undefined', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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

      vi.spyOn(mockLayer, 'getData').mockReturnValue(undefined)

      const result = getViewportElevationStats(map, mockLayer)

      expect(result).toBeNull()
    })
  })

  it('skips NaN and infinite values', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
        .mockReturnValueOnce([NaN])
        .mockReturnValueOnce([Infinity])
        .mockReturnValueOnce([-10_000])
        .mockReturnValue([200])

      const result = getViewportElevationStats(map, mockLayer)

      expect(result).toEqual({ min: 200, max: 200 })
    })
  })

  it('returns null when map size is null', () => {
    createOlHarness((harness) => {
      const target = harness.element()
      const map = new OlMap({
        target,
        view: new View({ center: [0, 0], zoom: 10 }),
      })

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
})
