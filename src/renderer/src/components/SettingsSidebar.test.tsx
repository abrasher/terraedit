import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SettingsSidebar } from './SettingsSidebar'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('SettingsSidebar', () => {
  it('renders without crashing', () => {
    render(<SettingsSidebar />)
    expect(screen.getByText('settings')).toBeInTheDocument()
  })
})
