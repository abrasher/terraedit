import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { CrossSectionGraph } from '@renderer/components/properties/CrossSectionGraph'

describe('CrossSectionGraph', () => {
  it('calls onChange during drag and onCommit on mouse up', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()

    render(
      <CrossSectionGraph
        crossSection={{
          points: [
            { offset: -5, elevation: 10 },
            { offset: 0, elevation: 8 },
            { offset: 5, elevation: 12 },
          ],
        }}
        onChange={onChange}
        onCommit={onCommit}
      />
    )

    const point = screen.getByTestId('cross-section-point-1')
    const svg = screen.getByTestId('cross-section-graph')

    fireEvent.mouseDown(point, { clientX: 100, clientY: 60 })
    fireEvent.mouseMove(svg, { clientX: 100, clientY: 40 })
    fireEvent.mouseUp(svg)

    expect(onChange).toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ points: expect.any(Array) })
    )
  })

  it('adds point on click', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()

    render(
      <CrossSectionGraph
        crossSection={{
          points: [
            { offset: -5, elevation: 10 },
            { offset: 0, elevation: 8 },
            { offset: 5, elevation: 12 },
          ],
        }}
        onChange={onChange}
        onCommit={onCommit}
      />
    )

    const svg = screen.getByTestId('cross-section-graph')
    fireEvent.click(svg, { clientX: 200, clientY: 80 })

    expect(onChange).toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalled()
    expect(onCommit.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ points: expect.any(Array) })
    )
  })
})
