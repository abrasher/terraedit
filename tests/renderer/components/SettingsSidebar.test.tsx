import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SettingsSidebar } from '@renderer/components/SettingsSidebar'

describe('SettingsSidebar', () => {
  it('renders without crashing', () => {
    render(<SettingsSidebar />)
    expect(screen.getByText('settings')).toBeInTheDocument()
  })
})
