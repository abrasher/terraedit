type ResetFn = () => void

const resets = new Set<ResetFn>()

export function registerStoreReset(reset: ResetFn): void {
  resets.add(reset)
}

export function resetAllStores(): void {
  for (const reset of resets) reset()
}
