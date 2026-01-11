import { render, screen, fireEvent } from '@testing-library/react'
import { useProjectStore } from '@/stores/project'
import ElevationRampStatus from './ElevationRampStatus'

// Mock the store
vi.mock('@/stores/project')

describe('ElevationRampStatus', () => {
  const mockSetColorRampLocked = vi.fn()
  const mockSetLockedElevationRange = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useProjectStore).mockReturnValue({
      colorRampLocked: false,
      viewportElevationRange: [100, 500],
      lockedElevationRange: null,
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
    } as any)
  })

  it('should display "Auto" when unlocked', () => {
    render(<ElevationRampStatus />)

    expect(screen.getByText(/Elevation: Auto/i)).toBeInTheDocument()
  })

  it('should display elevation range when locked', () => {
    vi.mocked(useProjectStore).mockReturnValue({
      colorRampLocked: true,
      viewportElevationRange: [100, 500],
      lockedElevationRange: [120, 450],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
    } as any)

    render(<ElevationRampStatus />)

    expect(screen.getByText(/Elevation: 120-450m/i)).toBeInTheDocument()
  })

  it('should lock color ramp when toggle button clicked while unlocked', () => {
    render(<ElevationRampStatus />)

    const button = screen.getByRole('button', { name: /lock color ramp/i })
    fireEvent.click(button)

    expect(mockSetLockedElevationRange).toHaveBeenCalledWith([100, 500])
    expect(mockSetColorRampLocked).toHaveBeenCalledWith(true)
  })

  it('should unlock color ramp when toggle button clicked while locked', () => {
    vi.mocked(useProjectStore).mockReturnValue({
      colorRampLocked: true,
      viewportElevationRange: [100, 500],
      lockedElevationRange: [120, 450],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
    } as any)

    render(<ElevationRampStatus />)

    const button = screen.getByRole('button', { name: /unlock color ramp/i })
    fireEvent.click(button)

    expect(mockSetLockedElevationRange).toHaveBeenCalledWith(null)
    expect(mockSetColorRampLocked).toHaveBeenCalledWith(false)
  })

  it('should show locked icon when locked', () => {
    vi.mocked(useProjectStore).mockReturnValue({
      colorRampLocked: true,
      viewportElevationRange: [100, 500],
      lockedElevationRange: [120, 450],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
    } as any)

    render(<ElevationRampStatus />)

    expect(screen.getByText('🔒')).toBeInTheDocument()
  })

  it('should show unlocked icon when unlocked', () => {
    render(<ElevationRampStatus />)

    expect(screen.getByText('🔓')).toBeInTheDocument()
  })
})
