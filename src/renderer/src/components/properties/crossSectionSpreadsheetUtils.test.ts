import { describe, it, expect } from 'vitest'
import {
  crossSectionToData,
  dataToCrossSectionUnsorted,
  sortCrossSectionByOffset,
} from './crossSectionSpreadsheetUtils'

describe('crossSectionSpreadsheetUtils', () => {
  it('crossSectionToData preserves row order', () => {
    const cs = {
      points: [
        { offset: 10, elevation: 1 },
        { offset: -10, elevation: 2 },
      ],
    }

    expect(crossSectionToData(cs)).toEqual([
      ['10', '1'],
      ['-10', '2'],
    ])
  })

  it('dataToCrossSectionUnsorted preserves row order', () => {
    const data = [
      ['10', '1'],
      ['-10', '2'],
    ]

    expect(dataToCrossSectionUnsorted(data)).toEqual({
      points: [
        { offset: 10, elevation: 1 },
        { offset: -10, elevation: 2 },
      ],
    })
  })

  it('sortCrossSectionByOffset sorts by offset without mutating input', () => {
    const cs = {
      points: [
        { offset: 10, elevation: 1 },
        { offset: -10, elevation: 2 },
      ],
    }

    const sorted = sortCrossSectionByOffset(cs)
    expect(sorted).toEqual({
      points: [
        { offset: -10, elevation: 2 },
        { offset: 10, elevation: 1 },
      ],
    })

    // Input remains unchanged
    expect(cs).toEqual({
      points: [
        { offset: 10, elevation: 1 },
        { offset: -10, elevation: 2 },
      ],
    })
  })
})
