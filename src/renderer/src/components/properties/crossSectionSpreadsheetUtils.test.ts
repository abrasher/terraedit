import { describe, it, expect } from 'vitest'
import {
  crossSectionToData,
  dataToCrossSectionUnsorted,
  normalizeCrossSectionData,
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

  it('normalizeCrossSectionData fills blank rows with non-zero offsets', () => {
    const data = [
      ['-1', '2'],
      ['', ''],
      ['1', '3'],
    ]

    const normalized = normalizeCrossSectionData(data, { offsetStep: 0.1 })
    expect(normalized[1]?.[0]).not.toBe('')
    expect(normalized[1]?.[0]).not.toBe('0')
    expect(normalized[1]?.[1]).toBe('0')

    const cs = dataToCrossSectionUnsorted(normalized)
    expect(cs.points.every((p) => Number.isFinite(p.offset) && Number.isFinite(p.elevation))).toBe(
      true
    )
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
