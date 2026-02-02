import { describe, it, expect } from 'vitest'
import { listProjects } from './generated'

describe('generated hooks', () => {
  it('exports list projects fetcher', () => {
    expect(typeof listProjects).toBe('function')
  })
})
