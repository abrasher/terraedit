import type { CrossSection } from '@renderer/lib/edits/types'

export function crossSectionToData(cs: CrossSection): string[][] {
  return cs.points.map((p) => [p.offset.toString(), p.elevation.toString()])
}

// Preserve row order; do not sort while editing.
export function dataToCrossSectionUnsorted(data: string[][]): CrossSection {
  return {
    points: data.map((row) => ({
      offset: Number.parseFloat(row[0] ?? '0') || 0,
      elevation: Number.parseFloat(row[1] ?? '0') || 0,
    })),
  }
}

export function sortCrossSectionByOffset(cs: CrossSection): CrossSection {
  return {
    points: cs.points.toSorted((a, b) => a.offset - b.offset),
  }
}
