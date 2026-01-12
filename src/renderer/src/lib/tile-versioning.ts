import type { TileLoadOptions } from './tile-loader'

export type GetEditVersionFn = () => number

export type TileLoaderFactoryOptions = {
  serverZByOlZ: Record<number, number>
  projectId: string
  getEditVersion: GetEditVersionFn
  loadTile: (options: TileLoadOptions) => Promise<Float32Array>
}

let debugEnabled = false

export function enableTileVersioningDebug(enabled: boolean) {
  debugEnabled = enabled
}

export function makeTileLoader({
  serverZByOlZ,
  projectId,
  getEditVersion,
  loadTile,
}: TileLoaderFactoryOptions): (z: number, x: number, y: number) => Promise<Float32Array> {
  return async (z: number, x: number, y: number) => {
    const serverZ = serverZByOlZ[z]
    if (serverZ === undefined) {
      throw new Error(`Invalid zoom level: ${z} (no mapping to server zoom)`)
    }

    const editVersion = getEditVersion()

    if (debugEnabled) {
      console.log(
        `[TileVersioning] Requesting tile OL_z=${z} (server_z=${serverZ}), x=${x}, y=${y}, projectId=${projectId}, version=${editVersion}`
      )
    }

    const data = await loadTile({
      z: serverZ,
      x,
      y,
      projectId,
      version: editVersion,
    })

    if (debugEnabled) {
      console.log(
        `[TileVersioning] Tile loaded: OL_z=${z} (server_z=${serverZ}), x=${x}, y=${y}, data length=${data.length}`
      )
    }

    return data
  }
}

export type TileSourceLike = {
  refresh?: () => void
  changed?: () => void
}

export function invalidateTileSourceForEditVersion(
  source: TileSourceLike | null | undefined,
  key: string
): void {
  if (!source) {
    console.warn('[TileVersioning] Cannot invalidate: source is null/undefined')
    return
  }

  if (debugEnabled) {
    console.log(`[TileVersioning] Invalidating tile source with key: ${key}`)
  }

  if (typeof source.refresh === 'function') {
    source.refresh()
    if (debugEnabled) {
      console.log('[TileVersioning] Called source.refresh()')
    }
  } else {
    console.warn('[TileVersioning] No refresh method found on source')
  }

  if (typeof source.changed === 'function') {
    source.changed()
    if (debugEnabled) {
      console.log('[TileVersioning] Called source.changed() to trigger redraw')
    }
  }
}

export function makeTileSourceKey(projectId: string, editVersion: number): string {
  return `${projectId}:${editVersion}`
}
