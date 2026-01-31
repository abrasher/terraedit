import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { DeleteRowButton } from '../DeleteRowButton'

describe('DeleteRowButton', () => {
  it('calls onDelete with correct row index when clicked', () => {
    const onDelete = vi.fn()

    render(<DeleteRowButton rowIndex={2} onDelete={onDelete} />)

    const button = screen.getByRole('button', { name: 'Delete row' })
    fireEvent.click(button)

    expect(onDelete).toHaveBeenCalledWith(2)
  })

  it('does not call onDelete when disabled', () => {
    const onDelete = vi.fn()

    const { container } = render(<DeleteRowButton rowIndex={0} onDelete={onDelete} disabled />)

    // When disabled, no button is rendered
    const button = container.querySelector('button')
    expect(button).toBeNull()
  })

  it('shows red color on hover', () => {
    const { container } = render(<DeleteRowButton rowIndex={0} onDelete={vi.fn()} />)

    const button = container.querySelector('button') as HTMLElement

    // Before hover
    expect(button.className).toContain('text-gray-300')

    // After hover
    fireEvent.mouseEnter(button)
    expect(button.className).toContain('text-red-600')
    expect(button.className).toContain('bg-red-50')
  })

  it('stops click propagation', () => {
    const onDelete = vi.fn()
    const onClickParent = vi.fn()

    const { container } = render(
      <div onClick={onClickParent}>
        <DeleteRowButton rowIndex={0} onDelete={onDelete} />
      </div>
    )

    const button = container.querySelector('button') as HTMLElement
    fireEvent.click(button)

    expect(onDelete).toHaveBeenCalled()
    expect(onClickParent).not.toHaveBeenCalled()
  })

  it('renders placeholder when disabled', () => {
    const { container } = render(<DeleteRowButton rowIndex={0} onDelete={vi.fn()} disabled />)

    // Should render the disabled placeholder div
    const placeholder = container.querySelector('div')
    expect(placeholder?.className).toContain('bg-gray-50')
  })
})
