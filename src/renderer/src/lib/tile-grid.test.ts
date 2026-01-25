import { describe, it, expect } from 'vitest'
import { createTileGridFromMetadata, getTileForCoordinate } from './tile-grid'
import type { CogMetadata } from '@renderer/lib/api/generated/schemas'

describe('tile-grid', () => {
  // Use realistic DTM CRS (UTM Zone 17N) instead of Web Mercator
  const mockMetadata: CogMetadata = {
    path: '/tmp/terrain.cog.tif',
    epsg: 'EPSG:26917',
    bounds: [612_000, 4_845_000, 613_000, 4_846_000],
    resolution: [1, 1],
    size: [1000, 1000],
    elevationRange: [0, 100],
  }

  it('creates tile grid from metadata', () => {
    const tileGrid = createTileGridFromMetadata(mockMetadata)
    expect(tileGrid).toBeDefined()
    expect(tileGrid.getResolutions()).toHaveLength(3)
    expect(tileGrid.getTileSize(0)).toEqual(256)
  })

  it('calculates tile for coordinate', () => {
    const { x, y } = getTileForCoordinate(612_500, 4_845_500, 1, mockMetadata)
    // At zoom 1, we have 2x2 tiles for the extent [612000, 4845000, 613000, 4846000]
    // Center is (612500, 4845500)
    // x = floor((612500 - 612000) / 1000 * 2) = floor(0.5 * 2) = 1
    // y = floor((4846000 - 4845500) / 1000 * 2) = floor(0.5 * 2) = 1
    expect(x).toBe(1)
    expect(y).toBe(1)
  })
})
