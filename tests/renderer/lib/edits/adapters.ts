/**
 * Adapters for testing OpenLayers-dependent code without importing OL at runtime.
 *
 * These adapters allow unit tests to run in pure jsdom without pulling in the
 * heavy OpenLayers library, while integration tests in tests/ol/ can validate
 * the actual OL semantics.
 */

/**
 * Geometry adapter interface for GeoJSON serialization.
 *
 * This abstracts the OL GeoJSON format instance (ol/format/GeoJSON) which
 * requires the full OL library at runtime.
 */
export interface GeometryAdapter {
  /**
   * Serialize geometry to GeoJSON object.
   * Equivalent to: new GeoJSON().writeGeometryObject(geometry)
   */
  writeGeometryObject(geometry: unknown): {
    type: 'LineString' | 'Polygon'
    coordinates: number[][] | number[][][]
  }

  /**
   * Read geometry from GeoJSON object.
   * Equivalent to: new GeoJSON().readGeometry(geoJSON)
   */
  readGeometry(geoJSON: {
    type: 'LineString' | 'Polygon'
    coordinates: number[][] | number[][][]
  }): unknown
}

/**
 * Feature adapter interface for property mutation.
 *
 * This abstracts the OL Feature API (feature.get(), feature.set()) which
 * requires the full OL library at runtime.
 */
export interface FeatureAdapter {
  /**
   * Get a property value from the feature.
   * Equivalent to: feature.get(key)
   */
  get(key: string): unknown

  /**
   * Set a property value on the feature.
   * Equivalent to: feature.set(key, value)
   */
  set(key: string, value: unknown): void

  /**
   * Set the feature ID for vector source lookup.
   * Equivalent to: feature.setId(id)
   */
  setId?(id: string): void

  /**
   * Get the feature ID.
   * Equivalent to: feature.getId()
   */
  getId?(): string | null
}

/**
 * Mock geometry adapter for unit tests.
 *
 * Returns the input geometry as-is (assuming it's already in GeoJSON format).
 */
export class MockGeometryAdapter implements GeometryAdapter {
  writeGeometryObject(geometry: unknown): {
    type: 'LineString' | 'Polygon'
    coordinates: number[][] | number[][][]
  } {
    // For testing, assume geometry is already a GeoJSON object
    return geometry as {
      type: 'LineString' | 'Polygon'
      coordinates: number[][] | number[][][]
    }
  }

  readGeometry(geoJSON: {
    type: 'LineString' | 'Polygon'
    coordinates: number[][] | number[][][]
  }): unknown {
    // For testing, return the GeoJSON as-is
    return geoJSON
  }
}

/**
 * Mock feature adapter for unit tests.
 *
 * Stores properties in a simple Map-like structure.
 */
export class MockFeatureAdapter implements FeatureAdapter {
  private _properties = new Map<string, unknown>()
  private _id: string | null = null

  get(key: string): unknown {
    return this._properties.get(key)
  }

  set(key: string, value: unknown): void {
    this._properties.set(key, value)
  }

  setId(id: string): void {
    this._id = id
  }

  getId(): string | null {
    return this._id
  }

  /**
   * Helper to get all properties for testing assertions.
   */
  getAllProperties(): Record<string, unknown> {
    return Object.fromEntries(this._properties)
  }
}
