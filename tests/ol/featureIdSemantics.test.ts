import Feature from 'ol/Feature'
import VectorSource from 'ol/source/Vector'
import { expect, it } from 'vitest'
import { createOlHarness } from './olHarness'

it('VectorSource.getFeatureById uses feature.setId, not feature.set("id")', () => {
  const h = createOlHarness()
  try {
    const source = new VectorSource()
    h.registerDisposable({ dispose: () => source.clear(true) })
    h.registerDisposable(source)

    const id = 'feature-1'

    const f = new Feature()
    f.set('id', id)
    source.addFeature(f)
    expect(source.getFeatureById(id)).toBeNull()

    f.setId(id)
    expect(source.getFeatureById(id)).toBe(f)
  } finally {
    h.dispose()
  }
})
