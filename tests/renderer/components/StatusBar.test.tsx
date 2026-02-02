import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StatusBar } from '@renderer/components/StatusBar'

const mockSetColorRampLocked = vi.fn()
const mockSetLockedElevationRange = vi.fn()

let mockStoreState = {
  colorRampLocked: false,
  lockedElevationRange: null as [number, number] | null,
  viewportElevationRange: [100, 500] as [number, number] | null,
  setColorRampLocked: mockSetColorRampLocked,
  setLockedElevationRange: mockSetLockedElevationRange,
}

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: vi.fn((selector: (state: typeof mockStoreState) => unknown) => {
    return selector(mockStoreState)
  }),
}))

describe('StatusBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    mockStoreState = {
      colorRampLocked: false,
      lockedElevationRange: null,
      viewportElevationRange: [100, 500],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
    }
  })

  it('renders with default settings', () => {
    render(<StatusBar cursorCoords={{ x: 123.456, y: 789.012 }} cursorElevation={456.789} />)

    expect(screen.getByTestId('status-bar')).toBeInTheDocument()
    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('456.79 m')
  })

  it('shows dash when no elevation data available', () => {
    render(<StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={null} />)

    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('—')
  })

  it('uses last known values when cursor is null', () => {
    const { rerender } = render(
      <StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={300} />
    )

    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('300.00 m')

    rerender(<StatusBar cursorCoords={null} cursorElevation={null} />)

    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('300.00 m')
  })

  it('opens settings popover when gear icon clicked', async () => {
    const user = userEvent.setup()
    render(<StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={300} />)

    const settingsButton = screen.getByTestId('status-bar-settings-button')
    await user.click(settingsButton)

    expect(screen.getByText('Coordinates')).toBeInTheDocument()
    expect(screen.getByText('Elevation')).toBeInTheDocument()
  })

  it('shows padlock as unlocked when colorRampLocked is false', () => {
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const lockButton = screen.getByTestId('elevation-lock-button')
    expect(lockButton).toHaveAttribute('aria-label', 'Lock elevation range')
  })

  it('shows padlock as locked when colorRampLocked is true', () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const lockButton = screen.getByTestId('elevation-lock-button')
    expect(lockButton).toHaveAttribute('aria-label', 'Unlock elevation range')
  })

  it('locks elevation range when padlock clicked while unlocked', async () => {
    const user = userEvent.setup()
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const lockButton = screen.getByTestId('elevation-lock-button')
    await user.click(lockButton)

    expect(mockSetLockedElevationRange).toHaveBeenCalledWith([100, 500])
    expect(mockSetColorRampLocked).toHaveBeenCalledWith(true)
  })

  it('unlocks elevation range when padlock clicked while locked', async () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    const user = userEvent.setup()
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const lockButton = screen.getByTestId('elevation-lock-button')
    await user.click(lockButton)

    expect(mockSetColorRampLocked).toHaveBeenCalledWith(false)
    expect(mockSetLockedElevationRange).toHaveBeenCalledWith(null)
  })

  it('shows min/max inputs when locked', () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const minInput = screen.getByTestId('min-elevation-input')
    const maxInput = screen.getByTestId('max-elevation-input')

    expect(minInput.closest('div')).toHaveClass('max-w-[200px]')
    expect(maxInput.closest('div')).toHaveClass('max-w-[200px]')
  })

  it('hides min/max inputs when unlocked', () => {
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const minInput = screen.getByTestId('min-elevation-input')

    expect(minInput.closest('div')).toHaveClass('max-w-0')
  })

  it('commits min/max values on blur', async () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    const user = userEvent.setup()
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const minInput = screen.getByTestId('min-elevation-input')
    const maxInput = screen.getByTestId('max-elevation-input')

    await user.clear(minInput)
    await user.type(minInput, '50')
    await user.clear(maxInput)
    await user.type(maxInput, '600')

    fireEvent.blur(maxInput)

    expect(mockSetLockedElevationRange).toHaveBeenCalledWith([50, 600])
  })

  it('commits min/max values on Enter key', async () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    const user = userEvent.setup()
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const minInput = screen.getByTestId('min-elevation-input')

    await user.clear(minInput)
    await user.type(minInput, '75{Enter}')

    expect(mockSetLockedElevationRange).toHaveBeenCalled()
  })

  it('has proper accessibility attributes on all buttons', () => {
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const settingsButton = screen.getByTestId('status-bar-settings-button')
    expect(settingsButton).toHaveAttribute('aria-label', 'Display settings')

    const lockButton = screen.getByTestId('elevation-lock-button')
    expect(lockButton).toHaveAttribute('aria-label')
  })

  it('shows refresh button when locked and callback provided', () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    const mockRefresh = vi.fn()
    render(
      <StatusBar cursorCoords={null} cursorElevation={null} onRefreshColorRamp={mockRefresh} />
    )

    const refreshButton = screen.getByTestId('refresh-elevation-button')
    expect(refreshButton).toBeInTheDocument()
    expect(refreshButton).toHaveAttribute('aria-label', 'Refresh elevation range')
  })

  it('does not show refresh button when unlocked', () => {
    const mockRefresh = vi.fn()
    render(
      <StatusBar cursorCoords={null} cursorElevation={null} onRefreshColorRamp={mockRefresh} />
    )

    expect(screen.queryByTestId('refresh-elevation-button')).not.toBeInTheDocument()
  })

  it('calls refresh handler when refresh button clicked', async () => {
    mockStoreState.colorRampLocked = true
    mockStoreState.lockedElevationRange = [100, 500]

    const user = userEvent.setup()
    const mockRefresh = vi.fn()
    render(
      <StatusBar cursorCoords={null} cursorElevation={null} onRefreshColorRamp={mockRefresh} />
    )

    const refreshButton = screen.getByTestId('refresh-elevation-button')
    await user.click(refreshButton)

    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it('loads settings from localStorage on mount', () => {
    const storedSettings = JSON.stringify({
      showCoordinates: false,
      showElevation: true,
      offsetX: 50,
    })
    localStorage.setItem('statusBar-settings', storedSettings)

    render(<StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={300} />)

    const coordsContainer = screen.getByTestId('status-coordinates')
    expect(coordsContainer).not.toHaveTextContent('X:')
    expect(coordsContainer).not.toHaveTextContent('Y:')
    expect(coordsContainer).toHaveTextContent('300.00 m')
  })
})
