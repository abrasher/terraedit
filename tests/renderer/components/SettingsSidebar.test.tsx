import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SettingsSidebar } from '@renderer/components/SettingsSidebar'

describe('SettingsSidebar', () => {
  it('renders without crashing', () => {
    render(
      <SettingsSidebar drawMode="none" onDrawModeChange={() => {}} onError={() => {}} />
    )
    expect(screen.getByText('settings')).toBeInTheDocument()
  })
})
