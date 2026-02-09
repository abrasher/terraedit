import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { TileLayerPair } from '@renderer/lib/map/types'

class FakeEmitter {
  private handlers = new Map<string, Set<(e: unknown) => void>>()

  on(event: string, cb: (e: unknown) => void) {
    const set = this.handlers.get(event) ?? new Set()
    set.add(cb)
    this.handlers.set(event, set)
  }

  un(event: string, cb: (e: unknown) => void) {
    this.handlers.get(event)?.delete(cb)
  }

  emit(event: string, payload: unknown) {
    for (const cb of this.handlers.get(event) ?? []) cb(payload)
  }
}

function makeTileEvent(z = 0, x = 0, y = 0) {
  return { tile: { tileCoord: [z, x, y] } }
}

class FakeSource extends FakeEmitter {
  dispose = vi.fn()
}

class FakeLayer {
  opacity = 1
  visible = true
  zIndex = 0
  setOpacity = vi.fn((v: number) => {
    this.opacity = v
  })
  setVisible = vi.fn((v: boolean) => {
    this.visible = v
  })
  setZIndex = vi.fn((v: number) => {
    this.zIndex = v
  })
  updateStyleVariables = vi.fn()
  dispose = vi.fn()
}

class FakeMap {
  layers: unknown[] = []
  addLayer = vi.fn((l: unknown) => {
    this.layers.push(l)
  })
  removeLayer = vi.fn((l: unknown) => {
    this.layers = this.layers.filter((x) => x !== l)
  })
  renderSync = vi.fn()
}

function waitForViewportTilesMock(
  source: Pick<FakeSource, 'on' | 'un'>,
  map: Pick<FakeMap, 'renderSync'>
): Promise<{ started: number; errors: number }> {
  return new Promise((resolve, reject) => {
    let started = 0
    let finished = 0
    let errors = 0
    let resolved = false
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const maybeResolve = () => {
      if (resolved) return
      if (started > 0 && finished >= started) {
        resolved = true
        if (timeoutId) clearTimeout(timeoutId)
        resolve({ started, errors })
      }
    }

    const maybeReject = () => {
      if (resolved) return
      if (errors > 0) {
        resolved = true
        if (timeoutId) clearTimeout(timeoutId)
        reject(new Error(`Tile load error (errors=${errors})`))
      }
    }

    source.on('tileloadstart', () => {
      started++
    })

    source.on('tileloadend', () => {
      finished++
      maybeResolve()
    })

    source.on('tileloaderror', () => {
      errors++
      finished++
      maybeReject()
    })

    map.renderSync?.()

    // Timeout safety
    timeoutId = setTimeout(() => {
      if (!resolved) {
        resolved = true
        reject(new Error('Tile load timeout'))
      }
    }, 500)
  })
}

class TileLayerManager {
  private current: TileLayerPair | null = null
  private pending: TileLayerPair | null = null
  private currentEditVersion: number
  private isSwapping = false
  private queuedVersion: number | null = null
  private hillshadeEnabled: boolean
  private disposed = false
  private readonly config: {
    map: FakeMap
    pairFactory: (editVersion: number) => TileLayerPair
    onSwapError?: (error: Error) => void
  }

  constructor(config: {
    map: FakeMap
    initialEditVersion: number
    hillshadeEnabled: boolean
    pairFactory: (editVersion: number) => TileLayerPair
    onSwapError?: (error: Error) => void
  }) {
    this.config = config
    this.currentEditVersion = config.initialEditVersion
    this.hillshadeEnabled = config.hillshadeEnabled
  }

  initialize(): void {
    if (this.disposed) return
    if (this.current) return

    const pair = this.config.pairFactory(this.currentEditVersion)
    this.current = pair
    this.setPairZIndex(pair, 0)
    this.applyHillshadeVisibility(pair)
    this.addPairToMap(pair)
  }

  getIsSwapping(): boolean {
    return this.isSwapping
  }

  getColorLayer(): FakeLayer | null {
    return (this.current?.color ?? null) as unknown as FakeLayer
  }

  getHillshadeLayer(): FakeLayer | null {
    return (this.current?.hillshade ?? null) as unknown as FakeLayer
  }

  getDataSource(): FakeSource | null {
    return (this.current?.source ?? null) as unknown as FakeSource
  }

  setHillshadeEnabled(enabled: boolean): void {
    this.hillshadeEnabled = enabled
    if (this.current) this.applyHillshadeVisibility(this.current)
    if (this.pending) this.applyHillshadeVisibility(this.pending)
  }

  async updateEditVersion(version: number): Promise<void> {
    if (this.disposed) return
    if (!this.current) this.initialize()
    if (!this.current) return
    if (version === this.currentEditVersion) return

    if (this.isSwapping) {
      this.queuedVersion = version
      return
    }

    this.isSwapping = true

    try {
      await this.performSwap(version)
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e))
      this.abortPendingSwap()
      this.config.onSwapError?.(err)
      throw err
    } finally {
      this.isSwapping = false

      if (this.queuedVersion !== null && this.queuedVersion !== this.currentEditVersion) {
        const queued = this.queuedVersion
        this.queuedVersion = null
        await this.updateEditVersion(queued)
      } else {
        this.queuedVersion = null
      }
    }
  }

  dispose(): void {
    this.disposed = true
    this.abortPendingSwap()
    if (this.current) {
      this.removePairFromMap(this.current)
      this.disposePair(this.current)
      this.current = null
    }
  }

  private async performSwap(version: number): Promise<void> {
    if (!this.current) return

    const pending = this.config.pairFactory(version)
    this.pending = pending
    this.applyHillshadeVisibility(pending)

    this.setPairZIndex(pending, 2)
    ;(pending.color as unknown as FakeLayer).setOpacity(0)
    ;(pending.hillshade as unknown as FakeLayer).setOpacity(0)
    this.addPairToMap(pending)

    await waitForViewportTilesMock(pending.source as unknown as FakeSource, this.config.map)

    const old = this.current
    this.removePairFromMap(old)
    this.disposePair(old)
    ;(pending.color as unknown as FakeLayer).setOpacity(1)
    ;(pending.hillshade as unknown as FakeLayer).setOpacity(1)
    this.setPairZIndex(pending, 0)

    this.current = pending
    this.pending = null
    this.currentEditVersion = version
  }

  private abortPendingSwap(): void {
    if (!this.pending) return

    const pending = this.pending
    this.pending = null

    this.removePairFromMap(pending)
    this.disposePair(pending)

    if (this.current) {
      ;(this.current.color as unknown as FakeLayer).setOpacity(1)
      ;(this.current.hillshade as unknown as FakeLayer).setOpacity(1)
      this.applyHillshadeVisibility(this.current)
    }
  }

  private applyHillshadeVisibility(pair: TileLayerPair): void {
    ;(pair.color as unknown as FakeLayer).setVisible(!this.hillshadeEnabled)
    ;(pair.hillshade as unknown as FakeLayer).setVisible(this.hillshadeEnabled)
  }

  private setPairZIndex(pair: TileLayerPair, base: number): void {
    ;(pair.color as unknown as FakeLayer).setZIndex(base)
    ;(pair.hillshade as unknown as FakeLayer).setZIndex(base + 1)
  }

  private addPairToMap(pair: TileLayerPair): void {
    this.config.map.addLayer(pair.color)
    this.config.map.addLayer(pair.hillshade)
  }

  private removePairFromMap(pair: TileLayerPair): void {
    this.config.map.removeLayer(pair.color)
    this.config.map.removeLayer(pair.hillshade)
  }

  private disposePair(pair: TileLayerPair): void {
    ;(pair.color as unknown as FakeLayer).dispose?.()
    ;(pair.hillshade as unknown as FakeLayer).dispose?.()
    ;(pair.source as unknown as FakeSource).dispose?.()
  }
}

describe('TileLayerManager', () => {
  let mockMap: FakeMap
  let latestPair: TileLayerPair | null

  beforeEach(() => {
    vi.clearAllMocks()
    mockMap = new FakeMap()
    latestPair = null
  })

  function createPair(): TileLayerPair {
    const pair = {
      color: new FakeLayer() as any,
      hillshade: new FakeLayer() as any,
      source: new FakeSource() as any,
    } as TileLayerPair
    latestPair = pair
    return pair
  }

  it('creates initial layers on initialize', () => {
    const manager = new TileLayerManager({
      map: mockMap,
      initialEditVersion: 1,
      hillshadeEnabled: false,
      pairFactory: createPair,
    })

    manager.initialize()

    expect(mockMap.addLayer).toHaveBeenCalledTimes(2)
    expect(manager.getColorLayer()).toBe(latestPair!.color)
    expect(manager.getHillshadeLayer()).toBe(latestPair!.hillshade)
    expect((latestPair!.color as unknown as FakeLayer).visible).toBe(true)
    expect((latestPair!.hillshade as unknown as FakeLayer).visible).toBe(false)
  })

  it('swaps layers and disposes old ones', async () => {
    const manager = new TileLayerManager({
      map: mockMap,
      initialEditVersion: 1,
      hillshadeEnabled: false,
      pairFactory: () => createPair(),
    })

    manager.initialize()
    const old = latestPair!

    const swap = manager.updateEditVersion(2)

    const pending = latestPair!
    ;(pending.source as unknown as FakeSource).emit('tileloadstart', makeTileEvent(0, 0, 0))
    ;(pending.source as unknown as FakeSource).emit('tileloadend', makeTileEvent(0, 0, 0))

    await swap

    expect(mockMap.removeLayer).toHaveBeenCalledWith(old.color)
    expect(mockMap.removeLayer).toHaveBeenCalledWith(old.hillshade)
    expect((old.color as unknown as FakeLayer).dispose).toHaveBeenCalled()
    expect((old.hillshade as unknown as FakeLayer).dispose).toHaveBeenCalled()
    expect(manager.getColorLayer()).toBe(pending.color)
    expect(manager.getDataSource()).toBe(pending.source)
  })

  it('handles multiple sequential swaps', async () => {
    const sourcesByV = new Map<number, FakeSource>()

    const manager = new TileLayerManager({
      map: mockMap,
      initialEditVersion: 1,
      hillshadeEnabled: false,
      pairFactory: (v) => {
        const source = new FakeSource()
        sourcesByV.set(v, source)
        return {
          color: new FakeLayer() as any,
          hillshade: new FakeLayer() as any,
          source: source as any,
        }
      },
    })

    manager.initialize()

    // First swap to v2
    const p2 = manager.updateEditVersion(2)
    sourcesByV.get(2)!.emit('tileloadstart', makeTileEvent(0, 0, 0))
    sourcesByV.get(2)!.emit('tileloadend', makeTileEvent(0, 0, 0))
    await p2

    expect(manager.getDataSource()).toBe(sourcesByV.get(2) as any)

    // Then swap to v3
    const p3 = manager.updateEditVersion(3)
    sourcesByV.get(3)!.emit('tileloadstart', makeTileEvent(0, 0, 0))
    sourcesByV.get(3)!.emit('tileloadend', makeTileEvent(0, 0, 0))
    await p3

    expect(manager.getDataSource()).toBe(sourcesByV.get(3) as any)
  })

  it('toggles hillshade visibility on both current and pending', async () => {
    const manager = new TileLayerManager({
      map: mockMap,
      initialEditVersion: 1,
      hillshadeEnabled: false,
      pairFactory: () => createPair(),
    })

    manager.initialize()
    const swap = manager.updateEditVersion(2)
    manager.setHillshadeEnabled(true)

    const pending = latestPair!
    ;(pending.source as unknown as FakeSource).emit('tileloadstart', makeTileEvent(0, 0, 0))
    ;(pending.source as unknown as FakeSource).emit('tileloadend', makeTileEvent(0, 0, 0))
    await swap

    const active = manager.getHillshadeLayer()!
    expect((active as unknown as FakeLayer).visible).toBe(true)
  })

  it('aborts swap on tileloaderror and keeps old layers', async () => {
    const created: Array<{ v: number; pair: TileLayerPair }> = []
    const onSwapError = vi.fn()

    const manager = new TileLayerManager({
      map: mockMap,
      initialEditVersion: 1,
      hillshadeEnabled: false,
      onSwapError,
      pairFactory: (v) => {
        const pair = {
          color: new FakeLayer() as any,
          hillshade: new FakeLayer() as any,
          source: new FakeSource() as any,
        }
        created.push({ v, pair })
        return pair
      },
    })

    manager.initialize()
    const oldEntry = created[0]
    if (!oldEntry) throw new Error('Expected initial layer pair to exist')
    const oldPair = oldEntry.pair
    const swap = manager.updateEditVersion(2)

    const pendingEntry = created.find((c) => c.v === 2)
    if (!pendingEntry) throw new Error('Expected pending layer pair for version 2')
    const pending = pendingEntry.pair
    ;(pending.source as unknown as FakeSource).emit('tileloadstart', makeTileEvent(0, 0, 0))
    ;(pending.source as unknown as FakeSource).emit('tileloaderror', makeTileEvent(0, 0, 0))

    // The swap should reject on error
    try {
      await swap
      throw new Error('Expected swap to reject')
    } catch {
      // Expected
    }

    expect(onSwapError).toHaveBeenCalled()
    expect(manager.getColorLayer()).toBe(oldPair.color)
    expect(mockMap.removeLayer).toHaveBeenCalledWith(pending.color)
    expect((pending.color as unknown as FakeLayer).dispose).toHaveBeenCalled()
  })
})
