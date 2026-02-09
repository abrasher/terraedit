export function makeViewResolutions(nativeResolutions: number[], extraLevels = 5): number[] {
  if (!Array.isArray(nativeResolutions) || nativeResolutions.length === 0) {
    return []
  }

  const out = nativeResolutions.slice()

  const smallest = out.at(-1)
  if (smallest === undefined || !Number.isFinite(smallest) || smallest <= 0) {
    return out
  }

  const levels = Number.isFinite(extraLevels) ? Math.max(0, Math.floor(extraLevels)) : 0
  for (let i = 1; i <= levels; i++) {
    out.push(smallest / 2 ** i)
  }

  return out
}
