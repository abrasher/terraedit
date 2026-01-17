import { describe, it, expect } from 'vitest'
import { transformCoordinates, ensureProjection } from './projection'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('projection', () => {
  it('transforms coordinates between projections', () => {
    const coords = [
      [0, 0],
      [1, 1],
    ]
    const result = transformCoordinates(coords, 'EPSG:4326', 'EPSG:3857')

    expect(result).toHaveLength(2)
    expect(result[0]).not.toEqual(coords[0])
  })

  it('falls back to EPSG:3857 for unknown projection', () => {
    const proj = ensureProjection('EPSG:9999')

    expect(proj).toBeDefined()
    expect(proj?.getCode()).toBe('EPSG:3857')
  })
})
