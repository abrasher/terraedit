import WebGLTileLayer from 'ol/layer/WebGLTile'
import DataTileSource from 'ol/source/DataTile'
import type Map from 'ol/Map'
import type TileGrid from 'ol/tilegrid/TileGrid'

import { loadTile } from '@renderer/lib/tile-loader'

import type { StyleVariables, TileLayerPair } from './types'
import { createElevationStyle, createHillshadedElevationStyle } from './styles'
import type { HillshadeStyleOptions } from './styles'

export interface TileLayerManagerConfig {
  map: Map
  tileGrid: TileGrid
  projection: string
  projectId: string
  elevationRange: [number, number]
  serverZByOlZ: number[]
  initialTerrainVersion: string
  hillshadeEnabled: boolean
  hillshadeStyleOptions?: HillshadeStyleOptions
  /** Applied via layer.updateStyleVariables (e.g. sun params). */
  hillshadeStyleVariables?: Record<string, number>
  /** For tests: provide fakes instead of OL classes. */
  pairFactory?: (terrainVersion: string) => TileLayerPair
  onSwapError?: (error: Error) => void
}

type DisposableLayer = WebGLTileLayer & { dispose?: () => void }
type DisposableSource = DataTileSource & { dispose?: () => void }

export interface WaitForViewportTilesResult {
  started: number
  errors: number
}

export async function waitForViewportTiles(
  source: Pick<DisposableSource, 'on' | 'un'>,
  map: Pick<Map, 'renderSync'>,
  timeoutMs: number = 10_000
): Promise<WaitForViewportTilesResult> {
  const started = new Set<string>()
  const finished = new Set<string>()
  let errors = 0

  const keyFor = (e: unknown): string => {
    const coord = (e as { tile?: { tileCoord?: number[] } })?.tile?.tileCoord
    if (Array.isArray(coord) && coord.length >= 3) return `${coord[0]}/${coord[1]}/${coord[2]}`
    return String(coord ?? '')
  }

  return await new Promise((resolve, reject) => {
    let resolved = false

    let noStartTimer: ReturnType<typeof setTimeout> | null = null
    let watchdog: ReturnType<typeof setTimeout> | null = null

    const cleanup = () => {
      source.un('tileloadstart', onStart)
      source.un('tileloadend', onEnd)
      source.un('tileloaderror', onError)
      if (noStartTimer) globalThis.clearTimeout(noStartTimer)
      if (watchdog) globalThis.clearTimeout(watchdog)
    }

    const maybeResolve = () => {
      if (resolved) return
      if (started.size > 0 && finished.size >= started.size) {
        resolved = true
        cleanup()
        resolve({ started: started.size, errors })
      }
    }

    const onStart = (e: unknown) => {
      started.add(keyFor(e))
    }

    const onEnd = (e: unknown) => {
      finished.add(keyFor(e))
      maybeResolve()
    }

    const onError = (e: unknown) => {
      errors++
      finished.add(keyFor(e))
      maybeResolve()
    }

    source.on('tileloadstart', onStart)
    source.on('tileloadend', onEnd)
    source.on('tileloaderror', onError)

    // Kick the render loop once to ensure tile requests are initiated.
    map.renderSync?.()

    noStartTimer = globalThis.setTimeout(() => {
      if (resolved) return
      if (started.size === 0) {
        resolved = true
        cleanup()
        resolve({ started: 0, errors: 0 })
      }
    }, 100)

    watchdog = globalThis.setTimeout(() => {
      if (resolved) return
      cleanup()
      reject(new Error(`Tile load timeout after ${timeoutMs}ms`))
    }, timeoutMs)
  })
}

export class TileLayerManager {
  private readonly config: TileLayerManagerConfig

  private current: TileLayerPair | null = null
  private pending: TileLayerPair | null = null

  private currentTerrainVersion: string
  private isSwapping = false
  private queuedVersion: string | null = null
  private hillshadeEnabled: boolean
  private hillshadeStyleOptions: HillshadeStyleOptions | undefined
  private hillshadeStyleVariables: Record<string, number> | undefined
  private colorStyleVariables: StyleVariables | undefined
  private disposed = false

  constructor(config: TileLayerManagerConfig) {
    this.config = config
    this.currentTerrainVersion = config.initialTerrainVersion
    this.hillshadeEnabled = config.hillshadeEnabled
    this.hillshadeStyleOptions = config.hillshadeStyleOptions
    this.hillshadeStyleVariables = config.hillshadeStyleVariables
  }

  initialize(): void {
    if (this.disposed) return
    if (this.current) return

    const pair = this.createLayerPair(this.currentTerrainVersion)
    this.current = pair

    this.setPairZIndex(pair, 0)
    this.applyHillshadeVisibility(pair)
    this.addPairToMap(pair)
  }

  getIsSwapping(): boolean {
    return this.isSwapping
  }

  getColorLayer(): WebGLTileLayer | null {
    return this.current?.color ?? null
  }

  getHillshadeLayer(): WebGLTileLayer | null {
    return this.current?.hillshade ?? null
  }

  getDataSource(): DataTileSource | null {
    return this.current?.source ?? null
  }

  setHillshadeEnabled(enabled: boolean): void {
    this.hillshadeEnabled = enabled
    if (this.current) this.applyHillshadeVisibility(this.current)
    if (this.pending) this.applyHillshadeVisibility(this.pending)
  }

  setHillshadeStyleVariables(vars: Record<string, number>): void {
    this.hillshadeStyleVariables = vars
    const apply = (pair: TileLayerPair) => {
      try {
        pair.hillshade.updateStyleVariables(vars)
      } catch {
        // ignore
      }
    }

    if (this.current) apply(this.current)
    if (this.pending) apply(this.pending)
  }

  updateStyleVariables(vars: StyleVariables): void {
    this.colorStyleVariables = vars
    const apply = (pair: TileLayerPair) => {
      pair.color.updateStyleVariables(vars)
      pair.hillshade.updateStyleVariables(vars)
    }

    if (this.current) apply(this.current)
    if (this.pending) apply(this.pending)
  }

  async updateTerrainVersion(version: string): Promise<void> {
    if (this.disposed) return
    if (!this.current) this.initialize()
    if (!this.current) return
    if (version === this.currentTerrainVersion) return

    if (this.isSwapping) {
      this.queuedVersion = version
      return
    }

    this.isSwapping = true
    const start = performance.now()

    try {
      await this.performSwap(version)
      const elapsed = Math.round(performance.now() - start)
      console.log(`[TileLayerManager] swap ok v=${version} (${elapsed}ms)`) // debug timing
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e))
      console.warn('[TileLayerManager] swap failed:', err)
      this.abortPendingSwap()
      this.config.onSwapError?.(err)
    } finally {
      this.isSwapping = false

      if (this.queuedVersion !== null && this.queuedVersion !== this.currentTerrainVersion) {
        const queued = this.queuedVersion
        this.queuedVersion = null
        await this.updateTerrainVersion(queued)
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

  private async performSwap(version: string): Promise<void> {
    if (!this.current) return

    const pending = this.createLayerPair(version)
    this.pending = pending
    this.applyHillshadeVisibility(pending)

    // Keep new layers above old layers during crossfade.
    this.setPairZIndex(pending, 2)
    pending.color.setOpacity(0)
    pending.hillshade.setOpacity(0)
    this.addPairToMap(pending)

    const waitResult = await waitForViewportTiles(pending.source, this.config.map, 10_000)
    if (waitResult.errors > 0) {
      throw new Error(`Tile load error during swap (errors=${waitResult.errors})`)
    }

    const old = this.current

    // Commit swap.
    this.removePairFromMap(old)
    this.disposePair(old)

    pending.color.setOpacity(1)
    pending.hillshade.setOpacity(1)
    this.setPairZIndex(pending, 0)

    this.current = pending
    this.pending = null
    this.currentTerrainVersion = version
  }

  private abortPendingSwap(): void {
    if (!this.pending) return

    const pending = this.pending
    this.pending = null

    this.removePairFromMap(pending)
    this.disposePair(pending)

    if (this.current) {
      this.current.color.setOpacity(1)
      this.current.hillshade.setOpacity(1)
      this.applyHillshadeVisibility(this.current)
      if (this.hillshadeStyleVariables) {
        try {
          this.current.hillshade.updateStyleVariables(this.hillshadeStyleVariables)
        } catch {
          // ignore
        }
      }
    }
  }

  private createLayerPair(terrainVersion: string): TileLayerPair {
    if (this.config.pairFactory) return this.config.pairFactory(terrainVersion)

    const { tileGrid, projection, projectId, elevationRange, serverZByOlZ } = this.config
    const [minElev, maxElev] = elevationRange

    const tileLoader = async (z: number, x: number, y: number) => {
      const serverZ = serverZByOlZ[z]
      if (serverZ === undefined) throw new Error(`Invalid zoom level: ${z}`)

      return await loadTile({
        z: serverZ,
        x,
        y,
        projectId,
        terrainVersion,
      })
    }

    const source = new DataTileSource({
      loader: tileLoader,
      tileGrid,
      projection,
      bandCount: 1,
      interpolate: false,
      wrapX: false,
      transition: 0,
    })

    const colorStyle = createElevationStyle(minElev, maxElev)
    const hillshadeStyle = createHillshadedElevationStyle(
      minElev,
      maxElev,
      this.hillshadeStyleOptions
    )

    const color = new WebGLTileLayer({
      source,
      style: colorStyle,
      visible: !this.hillshadeEnabled,
    })

    const hillshade = new WebGLTileLayer({
      source,
      style: hillshadeStyle,
      visible: this.hillshadeEnabled,
    })

    if (this.hillshadeStyleVariables) {
      try {
        hillshade.updateStyleVariables(this.hillshadeStyleVariables)
      } catch {
        // ignore
      }
    }

    // Apply current color ramp style variables if set (preserves viewport-adjusted range)
    if (this.colorStyleVariables) {
      try {
        color.updateStyleVariables(this.colorStyleVariables)
        hillshade.updateStyleVariables(this.colorStyleVariables)
      } catch {
        // ignore
      }
    }

    return { color, hillshade, source }
  }

  private applyHillshadeVisibility(pair: TileLayerPair): void {
    pair.color.setVisible(!this.hillshadeEnabled)
    pair.hillshade.setVisible(this.hillshadeEnabled)
  }

  private setPairZIndex(pair: TileLayerPair, base: number): void {
    pair.color.setZIndex(base)
    pair.hillshade.setZIndex(base + 1)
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
    ;(pair.color as DisposableLayer).dispose?.()
    ;(pair.hillshade as DisposableLayer).dispose?.()
    ;(pair.source as DisposableSource).dispose?.()
  }
}
