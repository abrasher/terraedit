import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { SpreadsheetHeader } from '@renderer/components/spreadsheet/SpreadsheetHeader'

describe('SpreadsheetHeader', () => {
  it('renders column headers as buttons and calls onColumnClick', () => {
    const onColumnClick = vi.fn()

    const { getByRole } = render(
      <SpreadsheetHeader
        columnWidths={[100, 100]}
        columnNames={['Offset', 'Elevation']}
        onColumnClick={onColumnClick}
        selectedColumn={null}
      />
    )

    fireEvent.click(getByRole('button', { name: 'Offset' }))
    expect(onColumnClick).toHaveBeenCalledWith(0, false)
  })

  it('supports keyboard activation for column headers', () => {
    const onColumnClick = vi.fn()

    const { getByRole } = render(
      <SpreadsheetHeader
        columnWidths={[100]}
        columnNames={['Offset']}
        onColumnClick={onColumnClick}
        selectedColumn={null}
      />
    )

    const btn = getByRole('button', { name: 'Offset' })
    fireEvent.keyDown(btn, { key: 'Enter', shiftKey: true })
    expect(onColumnClick).toHaveBeenCalledWith(0, true)

    fireEvent.keyDown(btn, { key: ' ' })
    expect(onColumnClick).toHaveBeenCalledWith(0, false)
  })
})
