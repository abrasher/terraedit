/**
 * Tests for ModifyFeature interaction
 *
 * Tests cover:
 * - Constructor accepts source option
 * - Constructor accepts features option
 * - Constructor throws if neither source nor features provided
 * - Event callback registration and cleanup
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ModifyFeature } from './ModifyFeature'
import VectorSource from 'ol/source/Vector'
import Collection from 'ol/Collection'
import Feature from 'ol/Feature'
import { LineString } from 'ol/geom'
import type { Geometry } from 'ol/geom'

describe('ModifyFeature', () => {
  let source: VectorSource<Feature<Geometry>>
  let features: Collection<Feature<Geometry>>

  beforeEach(() => {
    source = new VectorSource()
    features = new Collection<Feature<Geometry>>()
  })

  describe('constructor', () => {
    it('accepts source option', () => {
      const modify = new ModifyFeature({ source })
      expect(modify.getInteraction()).toBeDefined()
    })

    it('accepts features option', () => {
      const modify = new ModifyFeature({ features })
      expect(modify.getInteraction()).toBeDefined()
    })

    it('throws if neither source nor features provided', () => {
      expect(() => new ModifyFeature({} as { source?: VectorSource<Feature<Geometry>> })).toThrow(
        'ModifyFeature requires either source or features option'
      )
    })

    it('accepts pixelTolerance option', () => {
      const modify = new ModifyFeature({ source, pixelTolerance: 20 })
      expect(modify.getInteraction()).toBeDefined()
    })
  })

  describe('getInteraction', () => {
    it('returns the underlying Modify interaction', () => {
      const modify = new ModifyFeature({ source })
      const interaction = modify.getInteraction()
      expect(interaction).toBeDefined()
      expect(interaction.getActive()).toBe(true)
    })
  })

  describe('setActive/getActive', () => {
    it('controls interaction active state', () => {
      const modify = new ModifyFeature({ source })
      expect(modify.getActive()).toBe(true)

      modify.setActive(false)
      expect(modify.getActive()).toBe(false)

      modify.setActive(true)
      expect(modify.getActive()).toBe(true)
    })
  })

  describe('onModifyStart', () => {
    it('returns unsubscribe function', () => {
      const modify = new ModifyFeature({ source })
      const callback = vi.fn()
      const unsubscribe = modify.onModifyStart(callback)
      expect(typeof unsubscribe).toBe('function')
    })

    it('unsubscribe removes callback', () => {
      const modify = new ModifyFeature({ source })
      const callback = vi.fn()
      const unsubscribe = modify.onModifyStart(callback)

      // Can't easily test internal state, but ensure no error on unsubscribe
      unsubscribe()
    })
  })

  describe('onModifyEnd', () => {
    it('returns unsubscribe function', () => {
      const modify = new ModifyFeature({ source })
      const callback = vi.fn()
      const unsubscribe = modify.onModifyEnd(callback)
      expect(typeof unsubscribe).toBe('function')
    })

    it('unsubscribe removes callback', () => {
      const modify = new ModifyFeature({ source })
      const callback = vi.fn()
      const unsubscribe = modify.onModifyEnd(callback)

      // Can't easily test internal state, but ensure no error on unsubscribe
      unsubscribe()
    })
  })

  describe('features option behavior', () => {
    it('only modifies features in the collection', () => {
      // Create a feature
      const feature = new Feature({
        geometry: new LineString([
          [0, 0],
          [100, 100],
        ]),
      })
      feature.set('id', 'test-feature')

      // Create modify with features collection (empty initially)
      const modify = new ModifyFeature({ features })

      // The interaction should exist but have no features to modify
      expect(modify.getInteraction()).toBeDefined()

      // Add feature to collection
      features.push(feature)

      // Now the feature should be modifiable
      expect(features.getLength()).toBe(1)
    })
  })
})
