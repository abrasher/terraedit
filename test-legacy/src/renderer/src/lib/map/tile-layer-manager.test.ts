import { describe, it, expect, vi } from 'vitest'

import { TileLayerManager } from './tile-layer-manager'
import type { TileLayerPair } from './types'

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

describe('TileLayerManager', () => {
  it('creates initial layers on initialize', () => {
    const map = new FakeMap()
    let latestPair: TileLayerPair | null = null

    const manager = new TileLayerManager({
      map: map as any,
      tileGrid: {} as any,
      projection: 'EPSG:1234',
      projectId: 'p1',
      elevationRange: [0, 10],
      serverZByOlZ: [0],
      initialEditVersion: 1,
      hillshadeEnabled: false,
      pairFactory: () => {
        const pair = {
          color: new FakeLayer() as any,
          hillshade: new FakeLayer() as any,
          source: new FakeSource() as any,
        }
        latestPair = pair
        return pair
      },
    })

    manager.initialize()

    expect(map.addLayer).toHaveBeenCalledTimes(2)
    expect(manager.getColorLayer()).toBe(latestPair!.color)
    expect(manager.getHillshadeLayer()).toBe(latestPair!.hillshade)
    expect((latestPair!.color as any as FakeLayer).setVisible).toHaveBeenCalledWith(true)
    expect((latestPair!.hillshade as any as FakeLayer).setVisible).toHaveBeenCalledWith(false)
  })

  it('swaps layers without disposing old until after crossfade', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: any) => {
      cb(1000)
      return 1 as any
    })

    const map = new FakeMap()
    const created: Array<{ v: number; pair: TileLayerPair }> = []

    const manager = new TileLayerManager({
      map: map as any,
      tileGrid: {} as any,
      projection: 'EPSG:1234',
      projectId: 'p1',
      elevationRange: [0, 10],
      serverZByOlZ: [0],
      initialEditVersion: 1,
      hillshadeEnabled: false,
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
    const old = created[0]!.pair

    const swap = manager.updateEditVersion(2)

    // pending pair created and added
    expect(created.some((c) => c.v === 2)).toBe(true)
    expect(map.addLayer).toHaveBeenCalledTimes(4)

    // Simulate viewport tiles starting and completing.
    const pending = created.find((c) => c.v === 2)!.pair
    ;(pending.source as any as FakeSource).emit('tileloadstart', makeTileEvent(0, 0, 0))
    ;(pending.source as any as FakeSource).emit('tileloadend', makeTileEvent(0, 0, 0))

    await swap

    expect(map.removeLayer).toHaveBeenCalledWith(old.color)
    expect(map.removeLayer).toHaveBeenCalledWith(old.hillshade)
    expect((old.color as any as FakeLayer).dispose).toHaveBeenCalled()
    expect((old.hillshade as any as FakeLayer).dispose).toHaveBeenCalled()
    expect(manager.getColorLayer()).toBe(pending.color)
    expect(manager.getDataSource()).toBe(pending.source)

    vi.restoreAllMocks()
  })

  it('queues rapid version changes and ends on the latest', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: any) => {
      cb(1000)
      return 1 as any
    })

    const map = new FakeMap()
    const sourcesByV = new Map<number, FakeSource>()

    const manager = new TileLayerManager({
      map: map as any,
      tileGrid: {} as any,
      projection: 'EPSG:1234',
      projectId: 'p1',
      elevationRange: [0, 10],
      serverZByOlZ: [0],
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

    const p2 = manager.updateEditVersion(2)
    const p3 = manager.updateEditVersion(3)

    // Complete v2 tiles so swap can finish, then v3 should run.
    sourcesByV.get(2)!.emit('tileloadstart', makeTileEvent(0, 0, 0))
    sourcesByV.get(2)!.emit('tileloadend', makeTileEvent(0, 0, 0))
    await p2

    sourcesByV.get(3)!.emit('tileloadstart', makeTileEvent(0, 0, 0))
    sourcesByV.get(3)!.emit('tileloadend', makeTileEvent(0, 0, 0))
    await p3

    expect(manager.getDataSource()).toBe(sourcesByV.get(3) as any)
    vi.restoreAllMocks()
  })

  it('toggles hillshade visibility on both current and pending', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: any) => {
      cb(1000)
      return 1 as any
    })

    const map = new FakeMap()
    const created: TileLayerPair[] = []

    const manager = new TileLayerManager({
      map: map as any,
      tileGrid: {} as any,
      projection: 'EPSG:1234',
      projectId: 'p1',
      elevationRange: [0, 10],
      serverZByOlZ: [0],
      initialEditVersion: 1,
      hillshadeEnabled: false,
      pairFactory: () => {
        const pair = {
          color: new FakeLayer() as any,
          hillshade: new FakeLayer() as any,
          source: new FakeSource() as any,
        }
        created.push(pair)
        return pair
      },
    })

    manager.initialize()
    const swap = manager.updateEditVersion(2)
    manager.setHillshadeEnabled(true)

    const pending = created[1]!
    ;(pending.source as any as FakeSource).emit('tileloadstart', makeTileEvent(0, 0, 0))
    ;(pending.source as any as FakeSource).emit('tileloadend', makeTileEvent(0, 0, 0))
    await swap

    const active = manager.getHillshadeLayer() as any as FakeLayer
    expect(active.visible).toBe(true)
    vi.restoreAllMocks()
  })

  it('aborts swap on tileloaderror and keeps old layers', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: any) => {
      cb(1000)
      return 1 as any
    })

    const map = new FakeMap()
    const created: Array<{ v: number; pair: TileLayerPair }> = []
    const onSwapError = vi.fn()

    const manager = new TileLayerManager({
      map: map as any,
      tileGrid: {} as any,
      projection: 'EPSG:1234',
      projectId: 'p1',
      elevationRange: [0, 10],
      serverZByOlZ: [0],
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
    const oldPair = created[0]!.pair
    const swap = manager.updateEditVersion(2)

    const pending = created.find((c) => c.v === 2)!.pair
    ;(pending.source as any as FakeSource).emit('tileloadstart', makeTileEvent(0, 0, 0))
    ;(pending.source as any as FakeSource).emit('tileloaderror', makeTileEvent(0, 0, 0))
    await swap

    expect(onSwapError).toHaveBeenCalled()
    expect(manager.getColorLayer()).toBe(oldPair.color)
    // Pending removed and disposed.
    expect(map.removeLayer).toHaveBeenCalledWith(pending.color)
    expect((pending.color as any as FakeLayer).dispose).toHaveBeenCalled()

    vi.restoreAllMocks()
  })
})
