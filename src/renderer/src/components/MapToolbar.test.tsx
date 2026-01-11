import { render, screen } from '@testing-library/react'
import MapToolbar from './MapToolbar'

describe('MapToolbar', () => {
  it('should render toolbar container', () => {
    render(
      <MapToolbar>
        <div>Elevation Status</div>
      </MapToolbar>
    )

    expect(screen.getByText('Elevation Status')).toBeInTheDocument()
  })

  it('should render children components', () => {
    render(
      <MapToolbar>
        <div data-testid="child-component">Child Component</div>
      </MapToolbar>
    )

    expect(screen.getByTestId('child-component')).toBeInTheDocument()
  })

  it('should apply correct CSS classes for positioning', () => {
    const { container } = render(
      <MapToolbar>
        <div>Content</div>
      </MapToolbar>
    )

    const toolbar = container.firstChild as HTMLElement
    expect(toolbar.className).toContain('absolute')
    expect(toolbar.className).toContain('top-4')
    expect(toolbar.className).toContain('left-4')
    expect(toolbar.className).toContain('right-4')
  })
})
