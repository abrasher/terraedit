/**
 * ModifyFeature interaction - Modify interaction that emits events for undo system.
 *
 * Per edit-undo-redo spec:
 * - Pure OpenLayers event handling
 * - Emits modifystart and modifyend events
 * - No knowledge of undo system (triggers listen to events)
 * - Clones geometries at the boundary (when emitting events)
 *
 * This replaces ModifyWithUndo.ts which had direct UndoRedo dependency.
 */

import { Modify } from 'ol/interaction'
import type VectorSource from 'ol/source/Vector'
import type Feature from 'ol/Feature'
import type { Geometry } from 'ol/geom'
import GeoJSON from 'ol/format/GeoJSON'
import type { ModifyStartEvent, ModifyEndEvent } from '@renderer/lib/undo/types'

export interface ModifyFeatureOptions {
  /** Vector source containing features to modify */
  source: VectorSource<Feature<Geometry>>
  /** Pixel tolerance for considering pointer close to a segment. Default: 10 */
  pixelTolerance?: number
}

/** Callback type for modifystart events */
export type ModifyStartCallback = (event: ModifyStartEvent) => void

/** Callback type for modifyend events */
export type ModifyEndCallback = (event: ModifyEndEvent) => void

// GeoJSON format for serializing geometry for comparison
const geoJSONFormat = new GeoJSON()

/**
 * Serialize geometry to JSON string for comparison.
 * Uses GeoJSON format which works for all geometry types.
 */
function serializeGeometry(geom: Geometry): string {
  return JSON.stringify(geoJSONFormat.writeGeometryObject(geom))
}

/**
 * ModifyFeature interaction that emits events for the undo system.
 *
 * Usage:
 * ```typescript
 * const modify = new ModifyFeature({ source: vectorSource })
 *
 * // Listen for events (typically in a trigger)
 * const cleanup = modify.onModifyEnd((event) => {
 *   undoManager.push(geometryOperation({
 *     featureId: event.feature.getId(),
 *     before: event.beforeGeometry,
 *     after: event.afterGeometry,
 *   }))
 * })
 *
 * map.addInteraction(modify.getInteraction())
 * ```
 */
export class ModifyFeature {
  private modify: Modify

  /** Track geometry before modification for each feature */
  private beforeGeometries: Map<string, Geometry> = new Map()

  /** Event callbacks */
  private modifyStartCallbacks: Set<ModifyStartCallback> = new Set()
  private modifyEndCallbacks: Set<ModifyEndCallback> = new Set()

  constructor(options: ModifyFeatureOptions) {
    const { source, pixelTolerance = 10 } = options

    this.modify = new Modify({
      source,
      pixelTolerance,
    })

    this.setupEventHandlers()
  }

  /**
   * Get the underlying OpenLayers Modify interaction.
   * Add this to the map.
   */
  getInteraction(): Modify {
    return this.modify
  }

  /**
   * Subscribe to modifystart events.
   * @returns Unsubscribe function
   */
  onModifyStart(callback: ModifyStartCallback): () => void {
    this.modifyStartCallbacks.add(callback)
    return () => {
      this.modifyStartCallbacks.delete(callback)
    }
  }

  /**
   * Subscribe to modifyend events.
   * @returns Unsubscribe function
   */
  onModifyEnd(callback: ModifyEndCallback): () => void {
    this.modifyEndCallbacks.add(callback)
    return () => {
      this.modifyEndCallbacks.delete(callback)
    }
  }

  /**
   * Set the active state of the interaction.
   */
  setActive(active: boolean): void {
    this.modify.setActive(active)
  }

  /**
   * Get the active state of the interaction.
   */
  getActive(): boolean {
    return this.modify.getActive()
  }

  private setupEventHandlers(): void {
    // Capture geometry before modification starts
    this.modify.on('modifystart', (event) => {
      this.beforeGeometries.clear()

      // Type assertion - OL modify events have features property
      const features = (
        event as unknown as { features: { forEach: (fn: (f: Feature<Geometry>) => void) => void } }
      ).features

      features.forEach((feature) => {
        const id = feature.get('id') as string | undefined
        if (!id) return

        const geom = feature.getGeometry()
        if (!geom) return

        // Clone geometry at capture time
        const clonedGeom = geom.clone()
        this.beforeGeometries.set(id, clonedGeom)

        // Emit modifystart event
        const startEvent: ModifyStartEvent = {
          feature,
          geometry: clonedGeom,
        }
        this.modifyStartCallbacks.forEach((cb) => cb(startEvent))
      })
    })

    // Emit modifyend events
    this.modify.on('modifyend', (event) => {
      // Type assertion - OL modify events have features property
      const features = (
        event as unknown as { features: { forEach: (fn: (f: Feature<Geometry>) => void) => void } }
      ).features

      features.forEach((feature) => {
        const id = feature.get('id') as string | undefined
        if (!id) return

        const beforeGeom = this.beforeGeometries.get(id)
        const afterGeom = feature.getGeometry()

        if (!beforeGeom || !afterGeom) return

        // Only emit if geometry actually changed
        const beforeStr = serializeGeometry(beforeGeom)
        const afterStr = serializeGeometry(afterGeom)

        if (beforeStr === afterStr) return

        // Clone geometry at emission time
        const clonedAfterGeom = afterGeom.clone()

        // Emit modifyend event
        const endEvent: ModifyEndEvent = {
          feature,
          beforeGeometry: beforeGeom, // Already cloned at modifystart
          afterGeometry: clonedAfterGeom,
        }
        this.modifyEndCallbacks.forEach((cb) => cb(endEvent))
      })

      this.beforeGeometries.clear()
    })
  }
}

/**
 * Create a ModifyFeature interaction.
 *
 * Convenience function matching the old createModifyWithUndo pattern.
 */
export function createModifyFeature(options: ModifyFeatureOptions): ModifyFeature {
  return new ModifyFeature(options)
}

export default ModifyFeature
