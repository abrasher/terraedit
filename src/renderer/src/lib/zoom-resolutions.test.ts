import { describe, expect, it } from 'vitest'

import { makeViewResolutions } from './zoom-resolutions'

describe('makeViewResolutions', () => {
  it('adds exactly 3 levels by default', () => {
    const native = [8, 4, 2]
    const out = makeViewResolutions(native)
    expect(out).toEqual([8, 4, 2, 1, 0.5, 0.25])
  })

  it('halves each step from smallest native resolution', () => {
    const native = [10, 5]
    const out = makeViewResolutions(native, 3)
    const extra = out.slice(native.length)
    expect(extra).toEqual([2.5, 1.25, 0.625])
  })

  it('does not mutate input', () => {
    const native = [8, 4, 2]
    const snapshot = native.slice()
    makeViewResolutions(native)
    expect(native).toEqual(snapshot)
  })
})
