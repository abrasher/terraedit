import { describe, it, expect } from 'vitest'
import {
  createElevationStyle,
  createHillshadedElevationStyle,
  getExtentArea,
  hasSignificantExtentChange,
} from './map-utils'

describe('createElevationStyle', () => {
  it('should create style with correct breakpoints', () => {
    const min = 100
    const max = 500
    const style = createElevationStyle(min, max)

    expect(style.variables.minElev).toBe(100)
    expect(style.variables.maxElev).toBe(500)
    expect(style.variables.q1).toBe(200) // 100 + 400 * 0.25
    expect(style.variables.q2).toBe(300) // 100 + 400 * 0.5
    expect(style.variables.q3).toBe(400) // 100 + 400 * 0.75

    expect(style.color).toContain('interpolate')
    expect(style.color).toContainEqual(['linear'])
    expect(style.color).toContainEqual(['var', 'minElev'])
    expect(style.color).toContainEqual(['var', 'q1'])
    expect(style.color).toContainEqual(['var', 'q2'])
    expect(style.color).toContainEqual(['var', 'q3'])
    expect(style.color).toContainEqual(['var', 'maxElev'])
  })
})

describe('createHillshadedElevationStyle', () => {
  it('should include default hillshade variables', () => {
    const style = createHillshadedElevationStyle(100, 500)

    expect(style.variables.sunEl).toBe(45)
    expect(style.variables.sunAz).toBe(315)
    expect(style.variables.vert).toBe(1)
    expect(style.variables.ambient).toBe(0.25)

    expect(style.color[0]).toBe('color')
  })

  it('should allow overriding hillshade variables', () => {
    const style = createHillshadedElevationStyle(0, 100, {
      sunEl: 30,
      sunAz: 90,
      vert: 2,
      ambient: 0.1,
    })

    expect(style.variables.sunEl).toBe(30)
    expect(style.variables.sunAz).toBe(90)
    expect(style.variables.vert).toBe(2)
    expect(style.variables.ambient).toBe(0.1)
  })
})

describe('getExtentArea', () => {
  it('should calculate area correctly', () => {
    expect(getExtentArea([0, 0, 10, 10])).toBe(100)
    expect(getExtentArea([10, 10, 0, 0])).toBe(100)
    expect(getExtentArea([-5, -5, 5, 5])).toBe(100)
  })

  it('should handle undefined values', () => {
    expect(getExtentArea([0, 0])).toBe(0)
  })
})

describe('hasSignificantExtentChange', () => {
  it('should return true if no old extent', () => {
    expect(hasSignificantExtentChange(null, [0, 0, 10, 10])).toBe(true)
  })

  it('should return true if change is above threshold', () => {
    const oldExtent = [0, 0, 10, 10] // Area 100
    const newExtent = [0, 0, 11, 11] // Area 121
    expect(hasSignificantExtentChange(oldExtent, newExtent, 0.1)).toBe(true)
  })

  it('should return false if change is below threshold', () => {
    const oldExtent = [0, 0, 10, 10] // Area 100
    const newExtent = [0, 0, 10.1, 10.1] // Area 102.01
    expect(hasSignificantExtentChange(oldExtent, newExtent, 0.1)).toBe(false)
  })

  it('should handle zero area', () => {
    expect(hasSignificantExtentChange([0, 0, 0, 0], [0, 0, 1, 1])).toBe(true)
  })
})
