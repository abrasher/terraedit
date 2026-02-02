import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { SpreadsheetCell } from '@renderer/components/spreadsheet/SpreadsheetCell'

describe('SpreadsheetCell', () => {
  const defaultProps = {
    value: 'test',
    rowIndex: 0,
    colIndex: 0,
    onEdit: vi.fn(),
    onSelect: vi.fn(),
    onDoubleClick: vi.fn(),
    onEndEdit: vi.fn(),
    onCommitAndMove: vi.fn(),
  }

  describe('styling', () => {
    it('applies selected styling when isSelected is true', () => {
      const { container } = render(<SpreadsheetCell {...defaultProps} isSelected={true} />)

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('bg-blue-100/50')
      expect(cell?.className).not.toContain('bg-white')
    })

    it('applies white background when not selected and not read-only', () => {
      const { container } = render(<SpreadsheetCell {...defaultProps} isSelected={false} />)

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('bg-white')
      expect(cell?.className).not.toContain('bg-blue-100/50')
    })

    it('applies read-only styling when readOnly is true', () => {
      const { container } = render(
        <SpreadsheetCell {...defaultProps} isSelected={false} readOnly={true} />
      )

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('bg-gray-100/80')
      expect(cell?.className).toContain('cursor-not-allowed')
    })

    it('applies locked styling when isLocked is true', () => {
      const { container } = render(
        <SpreadsheetCell {...defaultProps} isSelected={false} isLocked={true} />
      )

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('bg-gray-100/80')
      expect(cell?.className).toContain('cursor-not-allowed')
    })

    it('selected styling takes precedence over read-only styling', () => {
      const { container } = render(
        <SpreadsheetCell {...defaultProps} isSelected={true} readOnly={true} />
      )

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('bg-blue-100/50')
      expect(cell?.className).not.toContain('bg-gray-100/80')
    })

    it('applies focused ring styling when isFocused is true', () => {
      const { container } = render(<SpreadsheetCell {...defaultProps} isFocused={true} />)

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('ring-2')
      expect(cell?.className).toContain('ring-blue-600')
      expect(cell?.className).toContain('ring-inset')
      expect(cell?.className).toContain('z-10')
    })

    it('applies both selected and focused styling when both are true', () => {
      const { container } = render(
        <SpreadsheetCell {...defaultProps} isSelected={true} isFocused={true} />
      )

      const cell = container.querySelector('div')
      expect(cell?.className).toContain('bg-blue-100/50')
      expect(cell?.className).toContain('ring-2')
      expect(cell?.className).toContain('ring-blue-600')
    })
  })

  describe('interaction', () => {
    it('calls onSelect with rowIndex, colIndex, and shiftKey on click', () => {
      const onSelect = vi.fn()

      const { container } = render(<SpreadsheetCell {...defaultProps} onSelect={onSelect} />)

      const cell = container.querySelector('div') as HTMLElement
      cell.click()

      expect(onSelect).toHaveBeenCalledWith(0, 0, false)
    })

    it('passes shiftKey to onSelect when shift key is pressed during click', () => {
      const onSelect = vi.fn()

      const { container } = render(
        <SpreadsheetCell {...defaultProps} onSelect={onSelect} rowIndex={1} colIndex={2} />
      )

      const cell = container.querySelector('div') as HTMLElement
      fireEvent.click(cell, { shiftKey: true })

      expect(onSelect).toHaveBeenCalledWith(1, 2, true)
    })

    it('calls onDoubleClick when double-clicked and not read-only', () => {
      const onDoubleClick = vi.fn()

      const { container } = render(
        <SpreadsheetCell {...defaultProps} onDoubleClick={onDoubleClick} />
      )

      const cell = container.querySelector('div') as HTMLElement
      fireEvent.doubleClick(cell)

      expect(onDoubleClick).toHaveBeenCalledWith(0, 0)
    })

    it('does not call onDoubleClick when read-only', () => {
      const onDoubleClick = vi.fn()

      const { container } = render(
        <SpreadsheetCell {...defaultProps} onDoubleClick={onDoubleClick} readOnly={true} />
      )

      const cell = container.querySelector('div') as HTMLElement
      fireEvent.doubleClick(cell)

      expect(onDoubleClick).not.toHaveBeenCalled()
    })

    it('does not call onDoubleClick when locked', () => {
      const onDoubleClick = vi.fn()

      const { container } = render(
        <SpreadsheetCell {...defaultProps} onDoubleClick={onDoubleClick} isLocked={true} />
      )

      const cell = container.querySelector('div') as HTMLElement
      fireEvent.doubleClick(cell)

      expect(onDoubleClick).not.toHaveBeenCalled()
    })

    it('renders non-editing cells focusable for programmatic focus', () => {
      const { container } = render(<SpreadsheetCell {...defaultProps} />)
      const cell = container.querySelector('div') as HTMLElement
      expect(cell.getAttribute('tabindex')).toBe('-1')
    })
  })

  describe('initialEditValue', () => {
    it('applies empty-string initialEditValue', () => {
      const { container } = render(
        <SpreadsheetCell
          {...defaultProps}
          kind="number"
          value="123"
          isEditing={true}
          initialEditValue=""
        />
      )

      const input = container.querySelector('input') as HTMLInputElement
      expect(input.value).toBe('')
    })
  })

  describe('custom cell renderer', () => {
    it('uses custom renderer when provided and not editing', () => {
      const cellRenderer = vi.fn((value: string) => <strong>{value}</strong>)

      const { container } = render(
        <SpreadsheetCell {...defaultProps} cellRenderer={cellRenderer} rowData={['test', 'data']} />
      )

      expect(cellRenderer).toHaveBeenCalledWith('test', ['test', 'data'])
      expect(container.innerHTML).toContain('<strong>test</strong>')
    })
  })
})
