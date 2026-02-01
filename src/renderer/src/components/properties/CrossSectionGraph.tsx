import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { CrossSection } from '@renderer/lib/edits/types'

export interface CrossSectionGraphProps {
  crossSection: CrossSection
  terrainCrossSection?: CrossSection | undefined
  onChange: (crossSection: CrossSection) => void
  onCommit: (crossSection: CrossSection) => void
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
  const latestCrossSectionRef = useRef<CrossSection>(crossSection)

  // Keep the ref updated with the latest prop value (useful for drag commit).
  useEffect(() => {
    latestCrossSectionRef.current = crossSection
  }, [crossSection])

  const allPoints = [...crossSection.points, ...(terrainCrossSection?.points ?? [])]

  let minOffset: number
  let maxOffset: number
  let minElev: number
  let maxElev: number

  if (allPoints.length === 0) {
    minOffset = -1
    maxOffset = 1
    minElev = 0
    maxElev = 1
  } else {
    minOffset = Number.POSITIVE_INFINITY
    maxOffset = Number.NEGATIVE_INFINITY
    minElev = Number.POSITIVE_INFINITY
    maxElev = Number.NEGATIVE_INFINITY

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
  }

  const bounds = { minOffset, maxOffset, minElev, maxElev }

  const toSvgX = (offset: number) => {
    const span = bounds.maxOffset - bounds.minOffset
    return PADDING + ((offset - bounds.minOffset) / span) * (WIDTH - PADDING * 2)
  }

  const toSvgY = (elevation: number) => {
    const span = bounds.maxElev - bounds.minElev
    return PADDING + ((bounds.maxElev - elevation) / span) * (HEIGHT - PADDING * 2)
  }

  const fromSvg = (clientX: number, clientY: number) => {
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
      bounds.maxElev - ((y - PADDING) / (HEIGHT - PADDING * 2)) * (bounds.maxElev - bounds.minElev)

    return { offset, elevation }
  }

  const handleMouseMove = (event: MouseEvent<SVGSVGElement>) => {
    if (dragIndex === null) return
    const { elevation } = fromSvg(event.clientX, event.clientY)

    const nextPoints = crossSection.points.map((point, index) =>
      index === dragIndex ? { ...point, elevation } : point
    )

    const next = { points: nextPoints }
    latestCrossSectionRef.current = next
    onChange(next)
  }

  const handleMouseUp = () => {
    if (dragIndex !== null) {
      setDragIndex(null)
      onCommit(latestCrossSectionRef.current)
    }
  }

  const handleClick = (event: MouseEvent<SVGSVGElement>) => {
    if (dragIndex !== null) return
    if ((event.target as Element).closest('circle')) return

    const { offset, elevation } = fromSvg(event.clientX, event.clientY)
    if (crossSection.points.some((p) => Math.abs(p.offset - offset) < 1e-6)) {
      return
    }

    const nextPoints = [...crossSection.points, { offset, elevation }].toSorted(
      (a, b) => a.offset - b.offset
    )

    const next = { points: nextPoints }
    latestCrossSectionRef.current = next
    onChange(next)
    onCommit(next)
  }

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
