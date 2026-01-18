/**
 * Tests for UndoRedo interaction
 *
 * Per edit-persistence spec:
 * - Undo/redo is implemented entirely in the frontend at the OpenLayers level
 * - Undo restores previous geometry instantly
 * - Redo restores forward geometry instantly
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Feature from 'ol/Feature'
import LineString from 'ol/geom/LineString'
import { UndoRedo, UndoRedoEvent } from './UndoRedo'

describe('UndoRedo', () => {
  let undoRedo: UndoRedo
  let feature: Feature<LineString>
  let beforeGeom: LineString
  let afterGeom: LineString

  beforeEach(() => {
    undoRedo = new UndoRedo({ maxLength: 10 })

    // Create test geometries
    beforeGeom = new LineString([
      [0, 0],
      [1, 1],
    ])
    afterGeom = new LineString([
      [0, 0],
      [1, 1],
      [2, 2],
    ])

    feature = new Feature({
      geometry: afterGeom.clone(),
    })
    feature.set('id', 'test-feature')
  })

  describe('pushChange', () => {
    it('should add entry to undo stack', () => {
      expect(undoRedo.hasUndo()).toBe(false)

      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)

      expect(undoRedo.hasUndo()).toBe(true)
      expect(undoRedo.undoLength()).toBe(1)
    })

    it('should clear redo stack on new action', () => {
      // Push initial change
      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)

      // Undo to populate redo stack
      undoRedo.undo()
      expect(undoRedo.hasRedo()).toBe(true)

      // Push new change - should clear redo
      const newGeom = new LineString([
        [5, 5],
        [6, 6],
      ])
      undoRedo.pushChange('test-feature', feature, afterGeom, newGeom)

      expect(undoRedo.hasRedo()).toBe(false)
    })

    it('should trim stack when exceeding maxLength', () => {
      const smallUndoRedo = new UndoRedo({ maxLength: 3 })

      for (let i = 0; i < 5; i++) {
        const geom = new LineString([
          [i, i],
          [i + 1, i + 1],
        ])
        smallUndoRedo.pushChange(`feature-${i}`, feature, beforeGeom, geom)
      }

      expect(smallUndoRedo.undoLength()).toBe(3)
    })

    it('should clone geometries to prevent external mutation', () => {
      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)

      // Mutate original geometry
      beforeGeom.setCoordinates([
        [100, 100],
        [200, 200],
      ])

      // Undo should restore the original coordinates, not the mutated ones
      undoRedo.undo()

      const restoredGeom = feature.getGeometry()
      expect(restoredGeom?.getCoordinates()).toEqual([
        [0, 0],
        [1, 1],
      ])
    })
  })

  describe('undo', () => {
    it('should restore previous geometry', () => {
      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)

      const result = undoRedo.undo()

      expect(result).toBe(true)
      expect(feature.getGeometry()?.getCoordinates()).toEqual([
        [0, 0],
        [1, 1],
      ])
    })

    it('should return false when stack is empty', () => {
      expect(undoRedo.undo()).toBe(false)
    })

    it('should move entry to redo stack', () => {
      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)

      expect(undoRedo.hasRedo()).toBe(false)
      undoRedo.undo()
      expect(undoRedo.hasRedo()).toBe(true)
      expect(undoRedo.hasUndo()).toBe(false)
    })

    it('should fire undo event', () => {
      const callback = vi.fn()
      undoRedo.onUndo(callback)

      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)
      undoRedo.undo()

      expect(callback).toHaveBeenCalledTimes(1)
      const event = callback.mock.calls[0][0] as UndoRedoEvent
      expect(event.entry.featureId).toBe('test-feature')
    })
  })

  describe('redo', () => {
    it('should restore forward geometry', () => {
      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)
      undoRedo.undo()

      const result = undoRedo.redo()

      expect(result).toBe(true)
      expect(feature.getGeometry()?.getCoordinates()).toEqual([
        [0, 0],
        [1, 1],
        [2, 2],
      ])
    })

    it('should return false when stack is empty', () => {
      expect(undoRedo.redo()).toBe(false)
    })

    it('should move entry back to undo stack', () => {
      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)
      undoRedo.undo()

      expect(undoRedo.hasUndo()).toBe(false)
      undoRedo.redo()
      expect(undoRedo.hasUndo()).toBe(true)
      expect(undoRedo.hasRedo()).toBe(false)
    })

    it('should fire redo event', () => {
      const callback = vi.fn()
      undoRedo.onRedo(callback)

      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)
      undoRedo.undo()
      undoRedo.redo()

      expect(callback).toHaveBeenCalledTimes(1)
      const event = callback.mock.calls[0][0] as UndoRedoEvent
      expect(event.entry.featureId).toBe('test-feature')
    })
  })

  describe('clear', () => {
    it('should clear all undo/redo history', () => {
      undoRedo.pushChange('feature-1', feature, beforeGeom, afterGeom)
      undoRedo.pushChange('feature-2', feature, beforeGeom, afterGeom)
      undoRedo.undo()

      expect(undoRedo.hasUndo()).toBe(true)
      expect(undoRedo.hasRedo()).toBe(true)

      undoRedo.clear()

      expect(undoRedo.hasUndo()).toBe(false)
      expect(undoRedo.hasRedo()).toBe(false)
    })
  })

  describe('clearFeature', () => {
    it('should remove entries for specific feature', () => {
      const feature2 = new Feature({
        geometry: new LineString([
          [10, 10],
          [20, 20],
        ]),
      })
      feature2.set('id', 'feature-2')

      undoRedo.pushChange('feature-1', feature, beforeGeom, afterGeom)
      undoRedo.pushChange('feature-2', feature2, beforeGeom, afterGeom)
      undoRedo.undo()

      expect(undoRedo.undoLength()).toBe(1)
      expect(undoRedo.redoLength()).toBe(1)

      undoRedo.clearFeature('feature-1')

      expect(undoRedo.undoLength()).toBe(0)
      expect(undoRedo.redoLength()).toBe(1)
    })
  })

  describe('event subscriptions', () => {
    it('should allow unsubscribing from events', () => {
      const callback = vi.fn()
      const unsubscribe = undoRedo.onUndo(callback)

      undoRedo.pushChange('test-feature', feature, beforeGeom, afterGeom)
      undoRedo.undo()

      expect(callback).toHaveBeenCalledTimes(1)

      unsubscribe()

      undoRedo.pushChange('test-feature', feature, afterGeom, beforeGeom)
      undoRedo.undo()

      expect(callback).toHaveBeenCalledTimes(1) // Still 1, not called again
    })
  })
})
