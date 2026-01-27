import { useCallback } from 'react'
import type { CrossSection } from '@renderer/lib/edits/types'
import { Button } from '@renderer/components/ui/button'
import { NumberInput } from './inputs/NumberInput'

export interface CrossSectionTableProps {
  crossSection: CrossSection
  onChange: (crossSection: CrossSection) => void
  onCommit: () => void
}

function sortPoints(points: CrossSection['points']) {
  return [...points].sort((a, b) => a.offset - b.offset)
}

export function CrossSectionTable({ crossSection, onChange, onCommit }: CrossSectionTableProps) {
  const updatePoint = useCallback(
    (index: number, field: 'offset' | 'elevation', value: number, commit = false) => {
      const nextPoints = crossSection.points.map((point, idx) =>
        idx === index ? { ...point, [field]: value } : point
      )
      const finalPoints = commit ? sortPoints(nextPoints) : nextPoints
      onChange({ points: finalPoints })
      if (commit) onCommit()
    },
    [crossSection.points, onChange, onCommit]
  )

  const handleAddRow = useCallback(() => {
    const raw = window.prompt('Enter offset (m) for new point')
    if (!raw) return
    const offset = Number(raw)
    if (!Number.isFinite(offset)) return
    if (crossSection.points.some((p) => p.offset === offset)) return

    const nextPoints = sortPoints([...crossSection.points, { offset, elevation: 0 }])
    onChange({ points: nextPoints })
    onCommit()
  }, [crossSection.points, onChange, onCommit])

  const handleDeleteRow = useCallback(
    (index: number) => {
      const point = crossSection.points[index]
      if (!point) return
      if (point.offset === 0) return
      if (crossSection.points.length <= 2) return

      const nextPoints = crossSection.points.filter((_, idx) => idx !== index)
      onChange({ points: nextPoints })
      onCommit()
    },
    [crossSection.points, onChange, onCommit]
  )

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground text-xs font-medium">Cross-section points</span>
        <Button size="xs" variant="secondary" onClick={handleAddRow} data-testid="add-row-button">
          Add Row
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-muted-foreground">
              <th className="text-left font-medium">Offset (m)</th>
              <th className="text-left font-medium">Elevation (m)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {crossSection.points.map((point, index) => {
              const isCenterline = point.offset === 0
              return (
                <tr key={`${point.offset}-${index}`}>
                  <td className="py-1 pr-2">
                    <NumberInput
                      label={`Offset ${index}`}
                      value={point.offset}
                      onChange={
                        isCenterline ? () => {} : (value) => updatePoint(index, 'offset', value)
                      }
                      onCommit={
                        isCenterline
                          ? () => {}
                          : () => updatePoint(index, 'offset', point.offset, true)
                      }
                      step={0.5}
                      selectOnFocus={!isCenterline}
                      {...(isCenterline ? { min: 0, max: 0 } : {})}
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <NumberInput
                      label={`Elevation ${index}`}
                      value={point.elevation}
                      onChange={(value) => updatePoint(index, 'elevation', value)}
                      onCommit={() => updatePoint(index, 'elevation', point.elevation, true)}
                      step={0.1}
                      selectOnFocus
                    />
                  </td>
                  <td className="py-1 text-right">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => handleDeleteRow(index)}
                      disabled={isCenterline || crossSection.points.length <= 2}
                      data-testid={`delete-row-${index}`}
                    >
                      Delete
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
