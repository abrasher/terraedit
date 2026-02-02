import { describe, it, expect } from 'vitest'
import type { CogMetadata } from '../../../../../src/renderer/src/lib/api/generated/schemas'
import { getTileForCoordinate } from '../../../../../src/renderer/src/lib/tile-grid'

describe('getTileForCoordinate', () => {
  const mockMetadata: CogMetadata = {
    path: '/tmp/terrain.cog.tif',
    epsg: 'EPSG:26917',
    bounds: [612_000, 4_845_000, 613_000, 4_846_000],
    resolution: [1, 1],
    size: [1000, 1000],
    elevationRange: [0, 100],
  }

  it('calculates tile for coordinate at zoom 0', () => {
    const { x, y } = getTileForCoordinate(612_500, 4_845_500, 0, mockMetadata)
    expect(x).toBe(0)
    expect(y).toBe(0)
  })

  it('calculates tile for coordinate at zoom 1', () => {
    const { x, y } = getTileForCoordinate(612_500, 4_845_500, 1, mockMetadata)
    // At zoom 1, we have 2x2 tiles for the extent [612000, 4845000, 613000, 4846000]
    // Center is (612500, 4845500)
    // x = floor((612500 - 612000) / 1000 * 2) = floor(0.5 * 2) = 1
    // y = floor((4846000 - 4845500) / 1000 * 2) = floor(0.5 * 2) = 1
    expect(x).toBe(1)
    expect(y).toBe(1)
  })

  it('calculates tile for coordinate at higher zoom', () => {
    const { x, y } = getTileForCoordinate(612_250, 4_845_250, 2, mockMetadata)
    // At zoom 2, we have 4x4 tiles
    // x = floor((612250 - 612000) / 1000 * 4) = floor(0.25 * 4) = 1
    // y = floor((4846000 - 4845250) / 1000 * 4) = floor(0.75 * 4) = 3
    expect(x).toBe(1)
    expect(y).toBe(3)
  })

  it('calculates tile for minimum bounds', () => {
    const { x, y } = getTileForCoordinate(612_000, 4_845_000, 1, mockMetadata)
    expect(x).toBe(0)
    expect(y).toBe(2)
  })

  it('calculates tile for maximum bounds', () => {
    const { x, y } = getTileForCoordinate(613_000, 4_846_000, 1, mockMetadata)
    expect(x).toBe(2)
    expect(y).toBe(0)
  })

  it('returns (0, 0) for invalid bounds with zero width', () => {
    const invalidMetadata: CogMetadata = {
      ...mockMetadata,
      bounds: [612_000, 4_845_000, 612_000, 4_846_000],
    }

    const { x, y } = getTileForCoordinate(612_500, 4_845_500, 1, invalidMetadata)
    expect(x).toBe(0)
    expect(y).toBe(0)
  })

  it('returns (0, 0) for invalid bounds with zero height', () => {
    const invalidMetadata: CogMetadata = {
      ...mockMetadata,
      bounds: [612_000, 4_845_000, 613_000, 4_845_000],
    }

    const { x, y } = getTileForCoordinate(612_500, 4_845_500, 1, invalidMetadata)
    expect(x).toBe(0)
    expect(y).toBe(0)
  })

  it('returns (0, 0) for inverted bounds (negative width)', () => {
    const invalidMetadata: CogMetadata = {
      ...mockMetadata,
      bounds: [613_000, 4_845_000, 612_000, 4_846_000],
    }

    const { x, y } = getTileForCoordinate(612_500, 4_845_500, 1, invalidMetadata)
    expect(x).toBe(0)
    expect(y).toBe(0)
  })

  it('handles coordinates outside bounds', () => {
    const { x, y } = getTileForCoordinate(614_000, 4_847_000, 1, mockMetadata)
    // x = floor((614000 - 612000) / 1000 * 2) = floor(2 * 2) = 4
    // y = floor((4846000 - 4847000) / 1000 * 2) = floor(-0.1 * 2) = -0.2 -> floor = -1
    // But the actual formula is: y = floor((maxY - lat) / height * 2^zoom)
    // y = floor((4846000 - 4847000) / 1000 * 2) = floor(-1000 / 1000 * 2) = floor(-2) = -2
    expect(x).toBe(4)
    expect(y).toBe(-2)
  })
})
