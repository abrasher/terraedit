import { describe, it, expect } from 'vitest'
import { useListProjects } from './generated'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('generated hooks', () => {
  it('exports list projects hook', () => {
    expect(typeof useListProjects).toBe('function')
  })
})
