/**
 * Tests for OL feature conversion to EditFeature
 */

import { describe, it, expect } from 'vitest'
import Feature from 'ol/Feature'
import LineString from 'ol/geom/LineString'
import Polygon from 'ol/geom/Polygon'
import { olFeatureToEditFeature } from './convert'
import { isBermProperties, isRegionProperties } from './types'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('olFeatureToEditFeature', () => {
  it('should convert LineString to berm EditFeature', () => {
    const olFeature = new Feature({
      geometry: new LineString([
        [0, 0],
        [1, 1],
        [2, 1],
      ]),
    })

    const result = olFeatureToEditFeature(olFeature, 'berm')

    expect(result.type).toBe('Feature')
    expect(result.geometry.type).toBe('LineString')
    expect(result.geometry.coordinates).toEqual([
      [0, 0],
      [1, 1],
      [2, 1],
    ])

    expect(result.properties.type).toBe('berm')
    expect(result.properties.enabled).toBe(true)

    if (isBermProperties(result.properties)) {
      expect(result.properties.elevations).toEqual([])
      expect(result.properties.top_width).toBe(5.0)
      expect(result.properties.left_slope).toBe(2.0)
      expect(result.properties.right_slope).toBe(2.0)
    } else {
      throw new Error('Expected berm properties')
    }

    expect(result.properties.created_at).toBeTypeOf('number')
    expect(result.properties.id).toBeUndefined()
  })

  it('should convert Polygon to region EditFeature', () => {
    const olFeature = new Feature({
      geometry: new Polygon([
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ]),
    })

    const result = olFeatureToEditFeature(olFeature, 'region')

    expect(result.type).toBe('Feature')
    expect(result.geometry.type).toBe('Polygon')
    expect(result.geometry.coordinates).toEqual([
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ])

    expect(result.properties.type).toBe('region')
    expect(result.properties.enabled).toBe(true)

    if (isRegionProperties(result.properties)) {
      expect(result.properties.mode).toBe('absolute')
      expect(result.properties.elevation).toBe(100.0)
      expect(result.properties.blend_distance).toBe(0.0)
    } else {
      throw new Error('Expected region properties')
    }

    expect(result.properties.created_at).toBeTypeOf('number')
    expect(result.properties.id).toBeUndefined()
  })

  it('should throw error for feature without geometry', () => {
    const olFeature = new Feature()

    expect(() => olFeatureToEditFeature(olFeature, 'berm')).toThrow(
      'olFeatureToEditFeature: feature has no geometry'
    )
  })

  it('should set created_at to current timestamp', () => {
    const before = Date.now()
    const olFeature = new Feature({
      geometry: new LineString([
        [0, 0],
        [1, 1],
      ]),
    })
    const result = olFeatureToEditFeature(olFeature, 'berm')
    const after = Date.now()

    expect(result.properties.created_at).toBeGreaterThanOrEqual(before)
    expect(result.properties.created_at).toBeLessThanOrEqual(after)
  })
})
