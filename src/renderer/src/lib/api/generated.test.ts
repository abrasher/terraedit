import { describe, it, expect } from 'vitest'
import { useListProjects } from './generated'

describe('generated hooks', () => {
  it('exports list projects hook', () => {
    expect(typeof useListProjects).toBe('function')
  })
})
