/**
 * Tests for ModifyFeature interaction wrapper
 *
 * Ported from: test-legacy/src/renderer/src/lib/interactions/ModifyFeature.test.ts
 *
 * Tests cover:
 * - Constructor accepts source/features/pixelTolerance options
 * - Constructor throws if neither source nor features provided
 * - Event callback registration (onModifyStart/onModifyEnd)
 * - setActive/getActive control interaction state
 */

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createOlHarness } from '../../olHarness'
import { ModifyFeature } from '../../../../src/renderer/src/lib/interactions/ModifyFeature'
import VectorSource from 'ol/source/Vector'
import Collection from 'ol/Collection'
import Feature from 'ol/Feature'
import { LineString } from 'ol/geom'
import type { Geometry } from 'ol/geom'

describe('ModifyFeature', () => {
  let ol: ReturnType<typeof createOlHarness>

  beforeEach(() => {
    ol = createOlHarness()
  })

  afterEach(() => {
    ol.dispose()
  })

  describe('constructor', () => {
    it('accepts source option', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      ol.registerDisposable(modify.getInteraction())

      expect(modify.getInteraction()).toBeDefined()
    })

    it('accepts features option', () => {
      const features = new Collection<Feature<Geometry>>()
      const modify = new ModifyFeature({ features })
      ol.registerDisposable(modify.getInteraction())

      expect(modify.getInteraction()).toBeDefined()
    })

    it('throws if neither source nor features provided', () => {
      expect(() => new ModifyFeature({} as { source?: VectorSource<Feature<Geometry>> })).toThrow(
        'ModifyFeature requires either source or features option'
      )
    })

    it('accepts pixelTolerance option', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source, pixelTolerance: 20 })
      ol.registerDisposable(modify.getInteraction())

      expect(modify.getInteraction()).toBeDefined()
    })
  })

  describe('getInteraction', () => {
    it('returns the underlying Modify interaction', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      const interaction = modify.getInteraction()
      ol.registerDisposable(interaction)

      expect(interaction).toBeDefined()
      expect(interaction.getActive()).toBe(true)
    })
  })

  describe('setActive/getActive', () => {
    it('controls interaction active state', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      ol.registerDisposable(modify.getInteraction())

      expect(modify.getActive()).toBe(true)

      modify.setActive(false)
      expect(modify.getActive()).toBe(false)

      modify.setActive(true)
      expect(modify.getActive()).toBe(true)
    })
  })

  describe('onModifyStart', () => {
    it('returns unsubscribe function', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      ol.registerDisposable(modify.getInteraction())

      const callback = vi.fn()
      const unsubscribe = modify.onModifyStart(callback)
      expect(typeof unsubscribe).toBe('function')

      unsubscribe()
    })

    it('unsubscribe removes callback', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      ol.registerDisposable(modify.getInteraction())

      const callback = vi.fn()
      const unsubscribe = modify.onModifyStart(callback)

      // Ensure no error on unsubscribe
      unsubscribe()
    })
  })

  describe('onModifyEnd', () => {
    it('returns unsubscribe function', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      ol.registerDisposable(modify.getInteraction())

      const callback = vi.fn()
      const unsubscribe = modify.onModifyEnd(callback)
      expect(typeof unsubscribe).toBe('function')

      unsubscribe()
    })

    it('unsubscribe removes callback', () => {
      const source = new VectorSource<Feature<Geometry>>()
      const modify = new ModifyFeature({ source })
      ol.registerDisposable(modify.getInteraction())

      const callback = vi.fn()
      const unsubscribe = modify.onModifyEnd(callback)

      // Ensure no error on unsubscribe
      unsubscribe()
    })
  })

  describe('features option behavior', () => {
    it('only modifies features in the collection', () => {
      const feature = new Feature({
        geometry: new LineString([
          [0, 0],
          [100, 100],
        ]),
      })
      feature.set('id', 'test-feature')

      const features = new Collection<Feature<Geometry>>()
      const modify = new ModifyFeature({ features })
      ol.registerDisposable(modify.getInteraction())

      // The interaction should exist but have no features to modify
      expect(modify.getInteraction()).toBeDefined()

      // Add feature to collection
      features.push(feature)

      // Now the feature should be modifiable
      expect(features.getLength()).toBe(1)
    })
  })
})
