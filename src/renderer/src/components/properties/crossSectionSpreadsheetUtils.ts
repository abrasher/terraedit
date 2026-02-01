import type { CrossSection } from '@renderer/lib/edits/types'

export function crossSectionToData(cs: CrossSection): string[][] {
  return cs.points.map((p) => [p.offset.toString(), p.elevation.toString()])
}

function parseFiniteNumber(s: string | undefined): number | null {
  const trimmed = s?.trim() ?? ''
  if (trimmed === '') return null
  const n = Number.parseFloat(trimmed)
  return Number.isFinite(n) ? n : null
}

function isEffectivelyZero(n: number): boolean {
  return Math.abs(n) < 1e-9
}

export function normalizeCrossSectionData(
  data: string[][],
  options?: {
    offsetStep?: number
    defaultElevation?: number
  }
): string[][] {
  const offsetStep = options?.offsetStep ?? 0.1
  const defaultElevation = options?.defaultElevation ?? 0

  const rows = data.map((row) => [row[0] ?? '', row[1] ?? ''])

  const usedOffsets = new Set<number>()
  for (const row of rows) {
    const n = parseFiniteNumber(row[0])
    if (n !== null && !isEffectivelyZero(n)) {
      usedOffsets.add(n)
    } else if (n !== null && isEffectivelyZero(n)) {
      usedOffsets.add(0)
    }
  }

  const findPrevOffset = (idx: number): number | null => {
    for (let i = idx - 1; i >= 0; i--) {
      const n = parseFiniteNumber(rows[i]?.[0])
      if (n !== null) return isEffectivelyZero(n) ? 0 : n
    }
    return null
  }

  const findNextOffset = (idx: number): number | null => {
    for (let i = idx + 1; i < rows.length; i++) {
      const n = parseFiniteNumber(rows[i]?.[0])
      if (n !== null) return isEffectivelyZero(n) ? 0 : n
    }
    return null
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row) continue

    const offset = parseFiniteNumber(row[0])
    if (offset === null) {
      const prev = findPrevOffset(i)
      const next = findNextOffset(i)

      let candidate: number
      if (prev !== null && next !== null) {
        candidate = prev + (next - prev) / 2
        // Avoid generating a duplicate centerline point when straddling 0.
        if (isEffectivelyZero(candidate)) {
          candidate = prev + (next - prev) / 4
        }
      } else if (prev !== null) {
        candidate = prev + offsetStep
      } else if (next === null) {
        candidate = offsetStep
      } else {
        candidate = next - offsetStep
      }

      if (!Number.isFinite(candidate)) candidate = offsetStep
      if (isEffectivelyZero(candidate)) candidate = offsetStep

      const direction = candidate >= 0 ? 1 : -1
      while (isEffectivelyZero(candidate) || usedOffsets.has(candidate)) {
        candidate = candidate + direction * offsetStep
      }

      usedOffsets.add(candidate)
      row[0] = String(candidate)
    }

    const elevation = parseFiniteNumber(row[1])
    if (elevation === null) {
      row[1] = String(defaultElevation)
    }
  }

  return rows
}

// Preserve row order; do not sort while editing.
export function dataToCrossSectionUnsorted(data: string[][]): CrossSection {
  return {
    points: data.map((row) => ({
      offset: Number.parseFloat(row[0] ?? '0'),
      elevation: Number.parseFloat(row[1] ?? '0'),
    })),
  }
}

export function sortCrossSectionByOffset(cs: CrossSection): CrossSection {
  return {
    points: cs.points.toSorted((a, b) => a.offset - b.offset),
  }
}
