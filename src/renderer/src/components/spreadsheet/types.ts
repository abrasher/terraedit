import type { ReactNode } from 'react'

export interface ColumnDef {
  id: string
  headerName: string
  field?: string
  width?: number
  editable?: boolean
  kind?: 'text' | 'number'
  min?: number
  max?: number
  step?: number
  selectOnFocus?: boolean
  cellRenderer?: (value: string, rowData: string[]) => ReactNode
}

export interface SpreadsheetProps {
  columnDefs: ColumnDef[]
  data: string[][]
  onChange?: (data: string[][]) => void
  onCommit?: (data: string[][]) => void
  onRowInserted?: (atRowIndex: number) => void
  onRowDeleted?: (atRowIndex: number) => void
  isRowLocked?: (rowIndex: number, rowData: string[]) => boolean
  allowRowDeletion?: boolean
  minRows?: number
  maxHeight?: number | string
}
