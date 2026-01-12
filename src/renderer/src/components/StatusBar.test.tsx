import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StatusBar } from './StatusBar'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
  }
})()
Object.defineProperty(window, 'localStorage', { value: localStorageMock })

// Mock the store
const mockSetColorRampLocked = vi.fn()
const mockSetLockedElevationRange = vi.fn()

let mockStoreState = {
  editVersion: 5,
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
    localStorageMock.clear()
    mockStoreState = {
      editVersion: 5,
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
    expect(screen.getByTestId('status-version')).toHaveTextContent('v5')
    // Coordinates are hidden by default
    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('456.79 m')
  })

  it('shows dash when no elevation data available', () => {
    render(<StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={null} />)

    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('—')
  })

  it('uses last known values when cursor is null', () => {
    // First render with valid data
    const { rerender } = render(
      <StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={300} />
    )

    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('300.00 m')

    // Re-render with null values - should keep last known values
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
    expect(screen.getByText('Version')).toBeInTheDocument()
  })

  it('toggles display items via settings switches', async () => {
    const user = userEvent.setup()
    render(<StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={300} />)

    // Open settings
    await user.click(screen.getByTestId('status-bar-settings-button'))

    // Toggle on coordinates (default is off)
    const coordsSwitch = screen.getByTestId('toggle-coordinates')
    await user.click(coordsSwitch)

    // Both coordinates and elevation should be visible
    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('X: 100.00')
    expect(screen.getByTestId('status-coordinates')).toHaveTextContent('300.00 m')

    // Settings should persist to localStorage
    expect(localStorageMock.setItem).toHaveBeenCalled()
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

    // When locked, inputs should have visible class (max-w-[200px])
    expect(minInput.closest('div')).toHaveClass('max-w-[200px]')
    expect(maxInput.closest('div')).toHaveClass('max-w-[200px]')
  })

  it('hides min/max inputs when unlocked', () => {
    render(<StatusBar cursorCoords={null} cursorElevation={null} />)

    const minInput = screen.getByTestId('min-elevation-input')

    // When unlocked, container should have max-w-0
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

    // Blur to commit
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
    localStorageMock.getItem.mockReturnValue(
      JSON.stringify({
        showCoordinates: false,
        showElevation: true,
        showVersion: true,
        offsetX: 50,
      })
    )

    render(<StatusBar cursorCoords={{ x: 100, y: 200 }} cursorElevation={300} />)

    // Coordinates should be hidden based on saved settings, but elevation should be visible
    const coordsContainer = screen.getByTestId('status-coordinates')
    expect(coordsContainer).not.toHaveTextContent('X:')
    expect(coordsContainer).not.toHaveTextContent('Y:')
    expect(coordsContainer).toHaveTextContent('300.00 m')
  })
})
