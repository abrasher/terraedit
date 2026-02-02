import type Map from 'ol/Map'

type DisposableLike = { dispose?: () => void } | null | undefined

function safeCall(fn: (() => void) | undefined) {
  try {
    fn?.()
  } catch {
    // Best-effort cleanup: never throw from dispose.
  }
}

export function createOlHarness(): {
  registerDisposable(d: DisposableLike): void
  registerMap(map: Map): void
  dispose(): void
} {
  const disposables: Array<{ dispose?: () => void }> = []
  const maps: Map[] = []
  let isDisposed = false

  function registerDisposable(d: DisposableLike) {
    if (isDisposed || !d) return
    disposables.push(d)
  }

  function registerMap(map: Map) {
    if (isDisposed) return
    maps.push(map)
  }

  function dispose() {
    if (isDisposed) return
    isDisposed = true

    for (let i = maps.length - 1; i >= 0; i--) {
      const map = maps[i] as any

      safeCall(() => map.setTarget?.(null))
      safeCall(() => map.getLayers?.()?.clear?.())
      safeCall(() => map.getOverlays?.()?.clear?.())
      safeCall(() => map.getInteractions?.()?.clear?.())
      safeCall(() => map.getControls?.()?.clear?.())
      safeCall(() => map.dispose?.())
    }
    maps.length = 0

    for (let i = disposables.length - 1; i >= 0; i--) {
      safeCall(disposables[i]?.dispose)
    }
    disposables.length = 0
  }

  return { registerDisposable, registerMap, dispose }
}
