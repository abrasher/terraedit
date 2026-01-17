import { describe, it, expect } from 'vitest'
import { createTileGridFromMetadata, getTileForCoordinate } from './tile-grid'
import type { CogMetadata } from '../types'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('tile-grid', () => {
  const mockMetadata: CogMetadata = {
    width: 1000,
    height: 1000,
    bounds: [0, 0, 1000, 1000],
    projection: 'EPSG:3857',
    tileSize: 256,
    zoomLevels: [0, 1, 2],
  }

  it('creates tile grid from metadata', () => {
    const tileGrid = createTileGridFromMetadata(mockMetadata)
    expect(tileGrid).toBeDefined()
    expect(tileGrid.getResolutions()).toHaveLength(3)
    expect(tileGrid.getTileSize(0)).toEqual(256)
  })

  it('calculates tile for coordinate', () => {
    const { x, y } = getTileForCoordinate(500, 500, 1, mockMetadata)
    // At zoom 1, we have 2x2 tiles for the extent
    // Center is (500, 500)
    // x = floor((500 - 0) / 1000 * 2) = floor(0.5 * 2) = 1
    // y = floor((1000 - 500) / 1000 * 2) = floor(0.5 * 2) = 1
    expect(x).toBe(1)
    expect(y).toBe(1)
  })
})
