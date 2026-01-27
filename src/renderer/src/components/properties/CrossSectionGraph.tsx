import { useCallback, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { CrossSection } from '@renderer/lib/edits/types'

export interface CrossSectionGraphProps {
  crossSection: CrossSection
  terrainCrossSection?: CrossSection | undefined
  onChange: (crossSection: CrossSection) => void
  onCommit: () => void
}

const WIDTH = 320
const HEIGHT = 180
const PADDING = 20

export function CrossSectionGraph({
  crossSection,
  terrainCrossSection,
  onChange,
  onCommit,
}: CrossSectionGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)

  const bounds = useMemo(() => {
    const allPoints = [
      ...crossSection.points,
      ...(terrainCrossSection?.points ?? []),
    ]

    if (allPoints.length === 0) {
      return {
        minOffset: -1,
        maxOffset: 1,
        minElev: 0,
        maxElev: 1,
      }
    }

    let minOffset = Number.POSITIVE_INFINITY
    let maxOffset = Number.NEGATIVE_INFINITY
    let minElev = Number.POSITIVE_INFINITY
    let maxElev = Number.NEGATIVE_INFINITY

    for (const point of allPoints) {
      minOffset = Math.min(minOffset, point.offset)
      maxOffset = Math.max(maxOffset, point.offset)
      minElev = Math.min(minElev, point.elevation)
      maxElev = Math.max(maxElev, point.elevation)
    }

    if (minOffset === maxOffset) {
      minOffset -= 1
      maxOffset += 1
    }
    if (minElev === maxElev) {
      minElev -= 1
      maxElev += 1
    }

    return { minOffset, maxOffset, minElev, maxElev }
  }, [crossSection.points, terrainCrossSection?.points])

  const toSvgX = useCallback(
    (offset: number) => {
      const span = bounds.maxOffset - bounds.minOffset
      return PADDING + ((offset - bounds.minOffset) / span) * (WIDTH - PADDING * 2)
    },
    [bounds]
  )

  const toSvgY = useCallback(
    (elevation: number) => {
      const span = bounds.maxElev - bounds.minElev
      return PADDING + ((bounds.maxElev - elevation) / span) * (HEIGHT - PADDING * 2)
    },
    [bounds]
  )

  const fromSvg = useCallback(
    (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect()
      if (!rect) {
        return { offset: 0, elevation: 0 }
      }
      const x = clientX - rect.left
      const y = clientY - rect.top

      const offset =
        bounds.minOffset +
        ((x - PADDING) / (WIDTH - PADDING * 2)) * (bounds.maxOffset - bounds.minOffset)
      const elevation =
        bounds.maxElev -
        ((y - PADDING) / (HEIGHT - PADDING * 2)) * (bounds.maxElev - bounds.minElev)

      return { offset, elevation }
    },
    [bounds]
  )

  const handleMouseMove = useCallback(
    (event: MouseEvent<SVGSVGElement>) => {
      if (dragIndex === null) return
      const { elevation } = fromSvg(event.clientX, event.clientY)

      const nextPoints = crossSection.points.map((point, index) =>
        index === dragIndex ? { ...point, elevation } : point
      )

      onChange({ points: nextPoints })
    },
    [crossSection.points, dragIndex, fromSvg, onChange]
  )

  const handleMouseUp = useCallback(() => {
    if (dragIndex !== null) {
      setDragIndex(null)
      onCommit()
    }
  }, [dragIndex, onCommit])

  const handleClick = useCallback(
    (event: MouseEvent<SVGSVGElement>) => {
      if (dragIndex !== null) return
      if ((event.target as Element).closest('circle')) return

      const { offset, elevation } = fromSvg(event.clientX, event.clientY)
      if (crossSection.points.some((p) => Math.abs(p.offset - offset) < 1e-6)) {
        return
      }

      const nextPoints = [...crossSection.points, { offset, elevation }].sort(
        (a, b) => a.offset - b.offset
      )

      onChange({ points: nextPoints })
      onCommit()
    },
    [crossSection.points, dragIndex, fromSvg, onChange, onCommit]
  )

  const terrainPath = terrainCrossSection?.points
    .map((point) => `${toSvgX(point.offset)},${toSvgY(point.elevation)}`)
    .join(' ')
  const crossSectionPath = crossSection.points
    .map((point) => `${toSvgX(point.offset)},${toSvgY(point.elevation)}`)
    .join(' ')

  return (
    <svg
      ref={svgRef}
      data-testid="cross-section-graph"
      width="100%"
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="bg-muted/20 rounded-md border"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onClick={handleClick}
    >
      {terrainPath && (
        <polyline
          points={terrainPath}
          fill="none"
          stroke="var(--muted-foreground)"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
      )}
      <polyline points={crossSectionPath} fill="none" stroke="var(--primary)" strokeWidth={2} />
      {crossSection.points.map((point, index) => (
        <circle
          key={`${point.offset}-${index}`}
          data-testid={`cross-section-point-${index}`}
          cx={toSvgX(point.offset)}
          cy={toSvgY(point.elevation)}
          r={4}
          fill="var(--primary)"
          onMouseDown={() => setDragIndex(index)}
        />
      ))}
    </svg>
  )
}
