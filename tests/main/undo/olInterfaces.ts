/**
 * OpenLayers abstraction interfaces for testing.
 *
 * These interfaces allow unit tests to run without importing 'ol/*' at runtime.
 * Production code uses real OpenLayers types; tests use in-memory fakes.
 */

/**
 * Minimal geometry interface for testing.
 * Matches ol/geom/Geometry API surface used by the undo system.
 */
export interface GeometryLike {
  getType(): string
  getCoordinates(): number[] | number[][]
  clone(): GeometryLike
}

/**
 * Minimal feature interface for testing.
 * Matches ol/Feature API surface used by the undo system.
 */
export interface FeatureLike {
  getId(): string | undefined
  get(key: string): unknown
  set(key: string, value: unknown): void
  getGeometry(): GeometryLike | null
  setGeometry(geometry: GeometryLike | null): void
}

/**
 * Minimal vector source interface for testing.
 * Matches ol/source/Vector API surface used by the undo system.
 */
export interface VectorSourceLike {
  getFeatureById(id: string): FeatureLike | null
  getFeatures(): FeatureLike[]
  addFeature(feature: FeatureLike): void
  removeFeature(feature: FeatureLike): void
}

/**
 * Create a fake geometry for testing.
 */
export function createFakeGeometry(overrides?: Partial<GeometryLike>): GeometryLike {
  return {
    getType: () => 'LineString',
    getCoordinates: () => [
      [0, 0],
      [1, 1],
    ],
    clone: function () {
      return createFakeGeometry(overrides)
    },
    ...overrides,
  }
}

/**
 * Create a fake feature for testing.
 */
export function createFakeFeature(id: string, overrides?: Partial<FeatureLike>): FeatureLike {
  const props: Record<string, unknown> = {
    id,
    type: 'berm',
    enabled: true,
    ...overrides,
  }

  let geometry: GeometryLike | null = null

  return {
    getId: () => id,
    get: (key: string) => props[key],
    set: (key: string, value: unknown) => {
      props[key] = value
    },
    getGeometry: () => geometry,
    setGeometry: (geom: GeometryLike | null) => {
      geometry = geom
    },
    ...overrides,
  }
}

/**
 * Create a fake vector source for testing.
 */
export function createFakeVectorSource(): VectorSourceLike {
  const features = new Map<string, FeatureLike>()

  return {
    getFeatureById: (id: string) => features.get(id) ?? null,
    getFeatures: () => Array.from(features.values()),
    addFeature: (feature: FeatureLike) => {
      const id = feature.getId()
      if (id) features.set(id, feature)
    },
    removeFeature: (feature: FeatureLike) => {
      const id = feature.getId()
      if (id) features.delete(id)
    },
  }
}
