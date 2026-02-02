import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createOlHarness } from './olHarness'
import type { CogMetadata } from '../../src/renderer/src/lib/api/generated/schemas'
import { TileGrid } from 'ol/tilegrid'

const mockMetadata: CogMetadata = {
  path: '/tmp/terrain.cog.tif',
  epsg: 'EPSG:26917',
  bounds: [612_000, 4_845_000, 613_000, 4_846_000],
  resolution: [1, 1],
  size: [1000, 1000],
  elevationRange: [0, 100],
}

function createTileGridFromMetadata(metadata: CogMetadata): TileGrid {
  const [minX = 0, minY = 0, maxX = 0, maxY = 0] = metadata.bounds
  const [resX = 1, resY = 1] = metadata.resolution
  const [width = 0, height = 0] = metadata.size
  const tileSize = 256
  const baseResolution = Math.max(Math.abs(resX), Math.abs(resY))
  const maxDimension = Math.max(width, height)

  const maxZoom = maxDimension > 0 ? Math.max(0, Math.ceil(Math.log2(maxDimension / tileSize))) : 0
  const resolutions = Array.from({ length: maxZoom + 1 }, (_, z) => baseResolution / Math.pow(2, z))

  return new TileGrid({
    extent: [minX, minY, maxX, maxY],
    tileSize,
    minZoom: 0,
    resolutions,
  })
}

describe('createTileGridFromMetadata (integration)', () => {
  let h: ReturnType<typeof createOlHarness>

  beforeEach(() => {
    h = createOlHarness()
  })

  afterEach(() => {
    h.dispose()
  })

  it('creates tile grid from metadata', () => {
    const tileGrid = createTileGridFromMetadata(mockMetadata)
    expect(tileGrid).toBeDefined()
    expect(tileGrid.getResolutions()).toHaveLength(3)
    expect(tileGrid.getTileSize(0)).toEqual(256)
  })

  it('creates correct resolution array', () => {
    const tileGrid = createTileGridFromMetadata(mockMetadata)
    const resolutions = tileGrid.getResolutions()

    expect(resolutions).toHaveLength(3)
    expect(resolutions[0]).toBe(1)
    expect(resolutions[1]).toBe(0.5)
    expect(resolutions[2]).toBe(0.25)
  })

  it('creates tile grid with small dimension', () => {
    const smallMetadata: CogMetadata = {
      ...mockMetadata,
      size: [100, 100],
    }

    const tileGrid = createTileGridFromMetadata(smallMetadata)
    expect(tileGrid.getResolutions()).toHaveLength(1)
  })

  it('handles zero dimension safely', () => {
    const zeroMetadata: CogMetadata = {
      ...mockMetadata,
      size: [0, 0],
    }

    const tileGrid = createTileGridFromMetadata(zeroMetadata)
    expect(tileGrid.getResolutions()).toHaveLength(1)
    expect(tileGrid.getResolutions()[0]).toBe(1)
  })
})
