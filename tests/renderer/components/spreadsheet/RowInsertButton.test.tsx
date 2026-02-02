import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { RowInsertButton } from '@renderer/components/spreadsheet/RowInsertButton'

describe('RowInsertButton', () => {
  it('renders at the correct position', () => {
    const { container } = render(<RowInsertButton rowIndex={2} rowHeight={32} onInsert={vi.fn()} />)

    const wrapper = container.querySelector('div[data-insert-row-index]') as HTMLElement
    expect(wrapper.style.top).toBe('64px')
    expect(wrapper.style.transform).toBe('translateY(-50%)')
  })

  it('shows plus button on hover', () => {
    const { container } = render(<RowInsertButton rowIndex={0} rowHeight={32} onInsert={vi.fn()} />)

    const button = container.querySelector('button') as HTMLElement
    const plusIcon = container.querySelector('svg') as SVGElement

    expect(plusIcon.getAttribute('class')).toContain('opacity-0')

    fireEvent.mouseEnter(button)
    expect(plusIcon.getAttribute('class')).toContain('opacity-100')
  })

  it('hides plus button when mouse leaves', () => {
    const { container } = render(<RowInsertButton rowIndex={0} rowHeight={32} onInsert={vi.fn()} />)

    const button = container.querySelector('button') as HTMLElement
    const plusIcon = container.querySelector('svg') as SVGElement

    fireEvent.mouseEnter(button)
    expect(plusIcon.getAttribute('class')).toContain('opacity-100')

    fireEvent.mouseLeave(button)
    expect(plusIcon.getAttribute('class')).toContain('opacity-0')
  })

  it('calls onInsert with correct row index when clicked', () => {
    const onInsert = vi.fn()

    const { container } = render(
      <RowInsertButton rowIndex={3} rowHeight={32} onInsert={onInsert} />
    )

    const button = container.querySelector('button') as HTMLElement
    fireEvent.click(button)

    expect(onInsert).toHaveBeenCalledWith(3)
  })

  it('stops click propagation', () => {
    const onInsert = vi.fn()
    const onClickParent = vi.fn()

    const { container } = render(
      <div onClick={onClickParent}>
        <RowInsertButton rowIndex={0} rowHeight={32} onInsert={onInsert} />
      </div>
    )

    const button = container.querySelector('button') as HTMLElement
    fireEvent.click(button)

    expect(onInsert).toHaveBeenCalled()
    expect(onClickParent).not.toHaveBeenCalled()
  })

  it('has correct z-index for appearing above other elements', () => {
    const { container } = render(<RowInsertButton rowIndex={0} rowHeight={32} onInsert={vi.fn()} />)

    const wrapper = container.querySelector('div[data-insert-row-index]') as HTMLElement
    expect(wrapper.className).toContain('z-30')
  })

  it('is accessible via aria-label', () => {
    render(<RowInsertButton rowIndex={0} rowHeight={32} onInsert={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Add row' })).toBeTruthy()
  })
})
