import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NumberInput } from './NumberInput'

describe('NumberInput', () => {
  const defaultProps = {
    label: 'Test Input',
    value: 5,
    onChange: vi.fn(),
    onCommit: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('basic rendering', () => {
    it('renders with label and value', () => {
      render(<NumberInput {...defaultProps} />)

      expect(screen.getByLabelText('Test Input')).toBeInTheDocument()
      expect(screen.getByRole('spinbutton')).toHaveValue(5)
    })

    it('renders suffix when provided', () => {
      render(<NumberInput {...defaultProps} suffix="m" />)

      expect(screen.getByText('m')).toBeInTheDocument()
    })

    it('sets min, max, and step attributes', () => {
      render(<NumberInput {...defaultProps} min={0} max={100} step={0.5} />)

      const input = screen.getByRole('spinbutton')
      expect(input).toHaveAttribute('min', '0')
      expect(input).toHaveAttribute('max', '100')
      expect(input).toHaveAttribute('step', '0.5')
    })
  })

  describe('allowing empty values during editing', () => {
    it('allows clearing the field with backspace', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} />)

      const input = screen.getByRole('spinbutton')

      // Clear the input
      await user.clear(input)

      // Input should be empty (not reset to previous value)
      expect(input).toHaveValue(null) // empty number input has null value
    })

    it('shows invalid state when field is empty', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)

      expect(input).toHaveAttribute('aria-invalid', 'true')
    })

    it('removes invalid state when valid value entered', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      expect(input).toHaveAttribute('aria-invalid', 'true')

      await user.type(input, '10')
      expect(input).toHaveAttribute('aria-invalid', 'false')
    })

    it('does not call onChange when value is empty', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      render(<NumberInput {...defaultProps} onChange={onChange} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)

      // onChange should not be called for empty value
      expect(onChange).not.toHaveBeenCalled()
    })
  })

  describe('blur behavior', () => {
    it('resets to last valid value on blur when empty', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} value={42} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      expect(input).toHaveValue(null)

      // Blur the input
      fireEvent.blur(input)

      // Should reset to 42
      expect(input).toHaveValue(42)
    })

    it('commits valid value on blur', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      render(<NumberInput {...defaultProps} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '10')
      fireEvent.blur(input)

      expect(onCommit).toHaveBeenCalledTimes(1)
    })

    it('does not commit when value unchanged', async () => {
      const onCommit = vi.fn()
      render(<NumberInput {...defaultProps} value={5} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      fireEvent.blur(input)

      expect(onCommit).not.toHaveBeenCalled()
    })
  })

  describe('Enter key behavior', () => {
    it('commits and blurs on Enter when valid', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      render(<NumberInput {...defaultProps} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '10')
      await user.keyboard('{Enter}')

      expect(onCommit).toHaveBeenCalledTimes(1)
      expect(document.activeElement).not.toBe(input)
    })

    it('does not commit on Enter when empty', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      render(<NumberInput {...defaultProps} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.keyboard('{Enter}')

      expect(onCommit).not.toHaveBeenCalled()
      // Input should still be focused (not blurred)
      expect(document.activeElement).toBe(input)
    })
  })

  describe('Escape key behavior', () => {
    it('resets to last valid value and blurs on Escape', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} value={42} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '999')
      await user.keyboard('{Escape}')

      // Should reset to original value
      expect(input).toHaveValue(42)
      // Should blur
      expect(document.activeElement).not.toBe(input)
    })
  })

  describe('selectOnFocus behavior', () => {
    it('does not call select() on focus when selectOnFocus is false', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} value={123} selectOnFocus={false} />)

      const input = screen.getByRole('spinbutton') as HTMLInputElement
      const selectSpy = vi.spyOn(input, 'select' as never)

      await user.click(input)

      expect(selectSpy).not.toHaveBeenCalled()
    })

    it('calls select() on focus when selectOnFocus is true', async () => {
      const user = userEvent.setup()
      render(<NumberInput {...defaultProps} value={123} selectOnFocus />)

      const input = screen.getByRole('spinbutton') as HTMLInputElement
      const selectSpy = vi.spyOn(input, 'select' as never)

      await user.click(input)

      expect(selectSpy).toHaveBeenCalledTimes(1)
    })
  })

  describe('min/max constraints', () => {
    it('constrains value to min on change', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      render(<NumberInput {...defaultProps} onChange={onChange} min={0} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '-5')

      // onChange should receive constrained value
      expect(onChange).toHaveBeenLastCalledWith(0)
    })

    it('constrains value to max on change', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      render(<NumberInput {...defaultProps} onChange={onChange} max={10} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '100')

      // onChange should receive constrained value
      expect(onChange).toHaveBeenLastCalledWith(10)
    })
  })

  describe('external value updates', () => {
    it('syncs display when external value changes', () => {
      const { rerender } = render(<NumberInput {...defaultProps} value={5} />)

      const input = screen.getByRole('spinbutton')
      expect(input).toHaveValue(5)

      // Simulate external change (e.g., undo)
      rerender(<NumberInput {...defaultProps} value={10} />)

      expect(input).toHaveValue(10)
    })

    it('syncs display during editing when external value changes', async () => {
      const user = userEvent.setup()
      const { rerender } = render(<NumberInput {...defaultProps} value={5} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '9')

      // External update (simulating undo)
      rerender(<NumberInput {...defaultProps} value={20} />)

      // Display should sync to new external value
      expect(input).toHaveValue(20)
    })
  })

  describe('live preview', () => {
    it('calls onChange for each valid keystroke', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      render(<NumberInput {...defaultProps} onChange={onChange} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '123')

      // Should have called onChange for each valid number
      expect(onChange).toHaveBeenCalledWith(1)
      expect(onChange).toHaveBeenCalledWith(12)
      expect(onChange).toHaveBeenCalledWith(123)
    })
  })
})
