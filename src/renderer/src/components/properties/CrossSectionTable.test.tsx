import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import { CrossSectionTable } from './CrossSectionTable'

describe('CrossSectionTable', () => {
  it('updates value on edit and commit', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const onCommit = vi.fn()

    render(
      <CrossSectionTable
        crossSection={{
          points: [
            { offset: -1, elevation: 10 },
            { offset: 0, elevation: 8 },
            { offset: 1, elevation: 12 },
          ],
        }}
        onChange={onChange}
        onCommit={onCommit}
      />
    )

    const elevationInput = screen.getByLabelText('Elevation 1')
    await user.clear(elevationInput)
    await user.type(elevationInput, '9')
    await user.keyboard('{Enter}')

    expect(onChange).toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalled()
  })

  it('adds row via prompt', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const onCommit = vi.fn()
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('2')

    render(
      <CrossSectionTable
        crossSection={{
          points: [
            { offset: -1, elevation: 10 },
            { offset: 0, elevation: 8 },
          ],
        }}
        onChange={onChange}
        onCommit={onCommit}
      />
    )

    await user.click(screen.getByTestId('add-row-button'))

    expect(onChange).toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalled()
    promptSpy.mockRestore()
  })

  it('deletes row when allowed', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const onCommit = vi.fn()

    render(
      <CrossSectionTable
        crossSection={{
          points: [
            { offset: -1, elevation: 10 },
            { offset: 0, elevation: 8 },
            { offset: 1, elevation: 12 },
          ],
        }}
        onChange={onChange}
        onCommit={onCommit}
      />
    )

    await user.click(screen.getByTestId('delete-row-0'))

    expect(onChange).toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalled()
  })
})
