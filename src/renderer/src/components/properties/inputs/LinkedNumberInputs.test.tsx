import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { LinkedNumberInputs } from './LinkedNumberInputs'

// Wrap in TooltipProvider since LinkedNumberInputs uses tooltips
import { TooltipProvider } from '@renderer/components/ui/tooltip'

function renderWithTooltip(ui: React.ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>)
}

/** Helper to get both inputs in unlinked mode with proper typing */
function getUnlinkedInputs(): [HTMLInputElement, HTMLInputElement] {
  const inputs = screen.getAllByRole('spinbutton')
  if (inputs.length !== 2) {
    throw new Error(`Expected 2 inputs, got ${inputs.length}`)
  }
  return [inputs[0] as HTMLInputElement, inputs[1] as HTMLInputElement]
}

describe('LinkedNumberInputs', () => {
  const defaultProps = {
    label: 'Test Linked',
    leftLabel: 'Left',
    rightLabel: 'Right',
    leftValue: 2,
    rightValue: 2,
    onLeftChange: vi.fn(),
    onRightChange: vi.fn(),
    onCommit: vi.fn(),
    linked: true,
    onLinkToggle: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('linked mode', () => {
    it('renders single input when linked', () => {
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} />)

      // Should only have one number input
      const inputs = screen.getAllByRole('spinbutton')
      expect(inputs).toHaveLength(1)
    })

    it('shows link icon when linked', () => {
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} />)

      expect(screen.getByLabelText('Unlink slopes')).toBeInTheDocument()
    })

    it('updates both values when linked input changes', async () => {
      const user = userEvent.setup()
      const onLeftChange = vi.fn()
      const onRightChange = vi.fn()

      renderWithTooltip(
        <LinkedNumberInputs
          {...defaultProps}
          onLeftChange={onLeftChange}
          onRightChange={onRightChange}
        />
      )

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '5')

      expect(onLeftChange).toHaveBeenCalledWith(5)
      expect(onRightChange).toHaveBeenCalledWith(5)
    })
  })

  describe('unlinked mode', () => {
    const unlinkedProps = { ...defaultProps, linked: false, leftValue: 2, rightValue: 3 }

    it('renders two inputs when unlinked', () => {
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      const inputs = screen.getAllByRole('spinbutton')
      expect(inputs).toHaveLength(2)
    })

    it('shows unlink icon when unlinked', () => {
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      expect(screen.getByLabelText('Link slopes')).toBeInTheDocument()
    })

    it('shows left and right labels', () => {
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      expect(screen.getByText('Left')).toBeInTheDocument()
      expect(screen.getByText('Right')).toBeInTheDocument()
    })

    it('updates only left value when left input changes', async () => {
      const user = userEvent.setup()
      const onLeftChange = vi.fn()
      const onRightChange = vi.fn()

      renderWithTooltip(
        <LinkedNumberInputs
          {...unlinkedProps}
          onLeftChange={onLeftChange}
          onRightChange={onRightChange}
        />
      )

      const [leftInput] = getUnlinkedInputs()
      await user.clear(leftInput)
      await user.type(leftInput, '10')

      expect(onLeftChange).toHaveBeenCalledWith(10)
      expect(onRightChange).not.toHaveBeenCalled()
    })

    it('updates only right value when right input changes', async () => {
      const user = userEvent.setup()
      const onLeftChange = vi.fn()
      const onRightChange = vi.fn()

      renderWithTooltip(
        <LinkedNumberInputs
          {...unlinkedProps}
          onLeftChange={onLeftChange}
          onRightChange={onRightChange}
        />
      )

      const [, rightInput] = getUnlinkedInputs()
      await user.clear(rightInput)
      await user.type(rightInput, '20')

      expect(onLeftChange).not.toHaveBeenCalled()
      expect(onRightChange).toHaveBeenCalledWith(20)
    })
  })

  describe('allowing empty values during editing (linked)', () => {
    it('allows clearing the field with backspace', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)

      expect(input).toHaveValue(null)
    })

    it('shows invalid state when field is empty', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)

      expect(input).toHaveAttribute('aria-invalid', 'true')
    })

    it('does not call onChange when value is empty', async () => {
      const user = userEvent.setup()
      const onLeftChange = vi.fn()
      const onRightChange = vi.fn()

      renderWithTooltip(
        <LinkedNumberInputs
          {...defaultProps}
          onLeftChange={onLeftChange}
          onRightChange={onRightChange}
        />
      )

      const input = screen.getByRole('spinbutton')
      await user.clear(input)

      expect(onLeftChange).not.toHaveBeenCalled()
      expect(onRightChange).not.toHaveBeenCalled()
    })
  })

  describe('allowing empty values during editing (unlinked)', () => {
    const unlinkedProps = { ...defaultProps, linked: false }

    it('allows clearing left field', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      const [leftInput] = getUnlinkedInputs()
      await user.clear(leftInput)

      expect(leftInput).toHaveValue(null)
      expect(leftInput).toHaveAttribute('aria-invalid', 'true')
    })

    it('allows clearing right field independently', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      const [leftInput, rightInput] = getUnlinkedInputs()
      await user.clear(rightInput)

      expect(rightInput).toHaveValue(null)
      expect(rightInput).toHaveAttribute('aria-invalid', 'true')
      // Left should remain valid
      expect(leftInput).toHaveAttribute('aria-invalid', 'false')
    })
  })

  describe('blur behavior (linked)', () => {
    it('resets to last valid value on blur when empty', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} leftValue={42} rightValue={42} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      fireEvent.blur(input)

      expect(input).toHaveValue(42)
    })

    it('commits valid value on blur', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '10')
      fireEvent.blur(input)

      expect(onCommit).toHaveBeenCalledTimes(1)
    })
  })

  describe('blur behavior (unlinked)', () => {
    const unlinkedProps = { ...defaultProps, linked: false, leftValue: 10, rightValue: 20 }

    it('resets left input on blur when empty', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      const [leftInput] = getUnlinkedInputs()
      await user.clear(leftInput)
      fireEvent.blur(leftInput)

      expect(leftInput).toHaveValue(10)
    })

    it('resets right input on blur when empty', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...unlinkedProps} />)

      const [, rightInput] = getUnlinkedInputs()
      await user.clear(rightInput)
      fireEvent.blur(rightInput)

      expect(rightInput).toHaveValue(20)
    })
  })

  describe('Enter key behavior', () => {
    it('commits and blurs on Enter when valid (linked)', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '10')
      await user.keyboard('{Enter}')

      expect(onCommit).toHaveBeenCalledTimes(1)
      expect(document.activeElement).not.toBe(input)
    })

    it('does not commit on Enter when empty (linked)', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} onCommit={onCommit} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.keyboard('{Enter}')

      expect(onCommit).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(input)
    })

    it('does not commit on Enter when empty (unlinked left)', async () => {
      const user = userEvent.setup()
      const onCommit = vi.fn()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} linked={false} onCommit={onCommit} />)

      const [leftInput] = getUnlinkedInputs()
      await user.clear(leftInput)
      await user.keyboard('{Enter}')

      expect(onCommit).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(leftInput)
    })
  })

  describe('Escape key behavior', () => {
    it('resets to last valid value and blurs on Escape (linked)', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} leftValue={42} rightValue={42} />)

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '999')
      await user.keyboard('{Escape}')

      expect(input).toHaveValue(42)
      expect(document.activeElement).not.toBe(input)
    })

    it('resets to last valid value and blurs on Escape (unlinked left)', async () => {
      const user = userEvent.setup()
      renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} linked={false} leftValue={10} rightValue={20} />
      )

      const [leftInput] = getUnlinkedInputs()
      await user.clear(leftInput)
      await user.type(leftInput, '999')
      await user.keyboard('{Escape}')

      expect(leftInput).toHaveValue(10)
      expect(document.activeElement).not.toBe(leftInput)
    })

    it('resets to last valid value and blurs on Escape (unlinked right)', async () => {
      const user = userEvent.setup()
      renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} linked={false} leftValue={10} rightValue={20} />
      )

      const [, rightInput] = getUnlinkedInputs()
      await user.click(rightInput)
      await user.clear(rightInput)
      await user.type(rightInput, '999')
      await user.keyboard('{Escape}')

      expect(rightInput).toHaveValue(20)
      expect(document.activeElement).not.toBe(rightInput)
    })
  })

  describe('link toggle', () => {
    it('calls onLinkToggle when toggle clicked', async () => {
      const user = userEvent.setup()
      const onLinkToggle = vi.fn()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} onLinkToggle={onLinkToggle} />)

      await user.click(screen.getByLabelText('Unlink slopes'))

      expect(onLinkToggle).toHaveBeenCalledTimes(1)
    })
  })

  describe('external value updates', () => {
    it('syncs display when external value changes (linked)', () => {
      const { rerender } = renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} leftValue={5} rightValue={5} />
      )

      const input = screen.getByRole('spinbutton')
      expect(input).toHaveValue(5)

      rerender(
        <TooltipProvider>
          <LinkedNumberInputs {...defaultProps} leftValue={10} rightValue={10} />
        </TooltipProvider>
      )

      expect(input).toHaveValue(10)
    })

    it('syncs display when external value changes (unlinked)', () => {
      const { rerender } = renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} linked={false} leftValue={5} rightValue={10} />
      )

      const [leftInput, rightInput] = getUnlinkedInputs()
      expect(leftInput).toHaveValue(5)
      expect(rightInput).toHaveValue(10)

      rerender(
        <TooltipProvider>
          <LinkedNumberInputs {...defaultProps} linked={false} leftValue={15} rightValue={20} />
        </TooltipProvider>
      )

      expect(leftInput).toHaveValue(15)
      expect(rightInput).toHaveValue(20)
    })
  })

  describe('min/max constraints', () => {
    it('constrains value to min on change', async () => {
      const user = userEvent.setup()
      const onLeftChange = vi.fn()
      renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} onLeftChange={onLeftChange} min={0} />
      )

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '-5')

      expect(onLeftChange).toHaveBeenLastCalledWith(0)
    })

    it('constrains value to max on change', async () => {
      const user = userEvent.setup()
      const onLeftChange = vi.fn()
      renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} onLeftChange={onLeftChange} max={10} />
      )

      const input = screen.getByRole('spinbutton')
      await user.clear(input)
      await user.type(input, '100')

      expect(onLeftChange).toHaveBeenLastCalledWith(10)
    })
  })

  describe('suffix rendering', () => {
    it('shows suffix in linked mode', () => {
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} suffix=":1" />)

      expect(screen.getByText(':1')).toBeInTheDocument()
    })

    it('shows suffix for both inputs in unlinked mode', () => {
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} linked={false} suffix=":1" />)

      expect(screen.getAllByText(':1')).toHaveLength(2)
    })
  })

  describe('selectOnFocus behavior', () => {
    it('calls select() on focus when selectOnFocus is true (linked)', async () => {
      const user = userEvent.setup()
      renderWithTooltip(<LinkedNumberInputs {...defaultProps} leftValue={123} selectOnFocus />)

      const input = screen.getByRole('spinbutton') as HTMLInputElement
      const selectSpy = vi.spyOn(input, 'select' as never)

      await user.click(input)

      expect(selectSpy).toHaveBeenCalledTimes(1)
    })

    it('does not call select() on focus when selectOnFocus is false', async () => {
      const user = userEvent.setup()
      renderWithTooltip(
        <LinkedNumberInputs {...defaultProps} leftValue={123} selectOnFocus={false} />
      )

      const input = screen.getByRole('spinbutton') as HTMLInputElement
      const selectSpy = vi.spyOn(input, 'select' as never)

      await user.click(input)

      expect(selectSpy).not.toHaveBeenCalled()
    })
  })
})
