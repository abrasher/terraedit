import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createOlHarness } from './olHarness'
import { transformCoordinates, ensureProjection } from '../../src/renderer/src/lib/projection'

describe('projection (integration)', () => {
  let harness: ReturnType<typeof createOlHarness>

  beforeEach(() => {
    harness = createOlHarness()
  })

  afterEach(() => {
    harness.dispose()
  })

  it('transforms coordinates between projections', () => {
    const coords = [
      [0, 0],
      [1, 1],
    ]
    const result = transformCoordinates(coords, 'EPSG:4326', 'EPSG:3857')

    expect(result).toHaveLength(2)
    expect(result[0]).not.toEqual(coords[0])
    if (result[0] && result[0][0] !== undefined) {
      expect(result[0][0]).toBeCloseTo(0, 4)
    }
    if (result[0] && result[0][1] !== undefined) {
      expect(result[0][1]).toBeCloseTo(0, 4)
    }

    if (result[1] && result[1][0] !== undefined) {
      expect(result[1][0]).toBeCloseTo(111_319.49, 0)
    }
    if (result[1] && result[1][1] !== undefined) {
      expect(result[1][1]).toBeCloseTo(111_325.14, 0)
    }
  })

  it('transforms coordinates from Web Mercator to geographic', () => {
    const coords = [[111_319.49, 111_325.14]]
    const result = transformCoordinates(coords, 'EPSG:3857', 'EPSG:4326')

    expect(result).toHaveLength(1)
    if (result[0] && result[0][0] !== undefined) {
      expect(result[0][0]).toBeCloseTo(1, 4)
    }
    if (result[0] && result[0][1] !== undefined) {
      expect(result[0][1]).toBeCloseTo(1, 4)
    }
  })

  it('returns valid projection for known code', () => {
    const proj = ensureProjection('EPSG:3857')

    expect(proj).toBeDefined()
    expect(proj?.getCode()).toBe('EPSG:3857')
  })

  it('falls back to EPSG:3857 for unknown projection', () => {
    const proj = ensureProjection('EPSG:9999')

    expect(proj).toBeDefined()
    expect(proj?.getCode()).toBe('EPSG:3857')
  })

  it('handles empty coordinate array', () => {
    const result = transformCoordinates([], 'EPSG:4326', 'EPSG:3857')

    expect(result).toHaveLength(0)
  })

  it('preserves coordinate ordering', () => {
    const coords = [
      [1, 1],
      [2, 3],
      [4, 5],
    ]
    const result = transformCoordinates(coords, 'EPSG:4326', 'EPSG:3857')

    expect(result).toHaveLength(3)
    for (let i = 0; i < coords.length; i++) {
      const transformed = result[i]
      const source = coords[i]
      if (transformed && source && transformed[0] !== undefined && transformed[1] !== undefined) {
        expect(transformed[0]).toBeGreaterThan(source[0] ?? 0)
        expect(transformed[1]).toBeGreaterThan(source[1] ?? 0)
      }
    }
  })
})
