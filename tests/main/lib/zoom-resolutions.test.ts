import { describe, expect, it } from 'vitest'

import { makeViewResolutions } from '../../../src/renderer/src/lib/zoom-resolutions'

describe('makeViewResolutions', () => {
  it('returns [] for empty/invalid input', () => {
    expect(makeViewResolutions([], 3)).toEqual([])
    expect(makeViewResolutions(null as unknown as number[], 3)).toEqual([])
  })

  it('appends extra halved levels from smallest resolution', () => {
    expect(makeViewResolutions([8, 4, 2], 3)).toEqual([8, 4, 2, 1, 0.5, 0.25])
  })

  it('floors extraLevels and clamps at 0', () => {
    expect(makeViewResolutions([2], 2.7)).toEqual([2, 1, 0.5])
    expect(makeViewResolutions([2], -1)).toEqual([2])
  })
})
