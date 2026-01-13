import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsSidebar } from './SettingsSidebar'

describe('SettingsSidebar', () => {
  it('renders without crashing', () => {
    render(<SettingsSidebar />)
    expect(screen.getByText('settings')).toBeInTheDocument()
  })

  it('renders the invalidate tile cache button when callback is provided', async () => {
    const user = userEvent.setup()
    const mockInvalidate = vi.fn()
    render(<SettingsSidebar onInvalidateTiles={mockInvalidate} />)

    // Switch to debug tab
    const debugTab = screen.getByRole('tab', { name: 'Debug' })
    await user.click(debugTab)

    // Now the button should be visible
    expect(screen.getByTestId('invalidate-tiles-button')).toBeInTheDocument()
  })

  it('does not render the invalidate tile cache button when callback is not provided', () => {
    render(<SettingsSidebar />)

    expect(screen.queryByTestId('invalidate-tiles-button')).not.toBeInTheDocument()
  })

  it('calls onInvalidateTiles when button is clicked', async () => {
    const user = userEvent.setup()
    const mockInvalidate = vi.fn()
    render(<SettingsSidebar onInvalidateTiles={mockInvalidate} />)

    // Switch to debug tab
    const debugTab = screen.getByRole('tab', { name: 'Debug' })
    await user.click(debugTab)

    // Wait for tab content to render
    await waitFor(() => {
      expect(screen.getByTestId('invalidate-tiles-button')).toBeInTheDocument()
    })

    // Click the button
    const button = screen.getByTestId('invalidate-tiles-button')
    await user.click(button)

    expect(mockInvalidate).toHaveBeenCalledTimes(1)
  })
})
