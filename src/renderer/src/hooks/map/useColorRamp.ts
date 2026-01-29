import { useCallback, useEffect, useRef } from 'react'
import type Map from 'ol/Map'
import type WebGLTileLayer from 'ol/layer/WebGLTile'

import { getViewportElevationStats } from '@renderer/lib/map-utils'
import type { StyleVariables } from '@renderer/lib/map/types'
import { useProjectStore } from '@renderer/stores/project'

export interface UseColorRampProps {
  map: Map | null
  colorLayer: WebGLTileLayer | null
  elevationRange: [number, number]
  isMapInitialized: boolean
  updateStyleVariables: (vars: StyleVariables) => void
}

export interface UseColorRampResult {
  handleRefreshColorRamp: () => void
}

export function useColorRamp({
  map,
  colorLayer,
  elevationRange,
  isMapInitialized,
  updateStyleVariables,
}: UseColorRampProps): UseColorRampResult {
  const colorRampLocked = useProjectStore((s) => s.colorRampLocked)
  const setViewportElevationRange = useProjectStore((s) => s.setViewportElevationRange)
  const updateInProgressRef = useRef(false)

  const applyVars = useCallback(
    (min: number, max: number) => {
      const q1 = min + (max - min) * 0.25
      const q2 = min + (max - min) * 0.5
      const q3 = min + (max - min) * 0.75

      updateStyleVariables({ minElev: min, q1, q2, q3, maxElev: max })
    },
    [updateStyleVariables]
  )

  const computeAndApply = useCallback(
    (opts: { ignoreLock: boolean }) => {
      if (!map || !colorLayer) return
      if (!opts.ignoreLock && colorRampLocked) return
      if (updateInProgressRef.current) return
      updateInProgressRef.current = true

      try {
        const stats = getViewportElevationStats(map, colorLayer)
        if (!stats) return
        const { min, max } = stats

        if (max - min < 1) {
          const [gMin, gMax] = elevationRange
          setViewportElevationRange([gMin, gMax])
          applyVars(gMin, gMax)
          return
        }

        setViewportElevationRange([min, max])
        applyVars(min, max)
      } finally {
        updateInProgressRef.current = false
      }
    },
    [applyVars, colorLayer, colorRampLocked, elevationRange, map, setViewportElevationRange]
  )

  const handleRefreshColorRamp = useCallback(() => {
    computeAndApply({ ignoreLock: true })
  }, [computeAndApply])

  useEffect(() => {
    if (!map || !isMapInitialized) return
    const onMoveEnd = () => computeAndApply({ ignoreLock: false })

    map.on('moveend', onMoveEnd)
    const onPostRender = () => {
      map.un('postrender', onPostRender)
      computeAndApply({ ignoreLock: false })
    }
    map.once('postrender', onPostRender)

    return () => {
      map.un('moveend', onMoveEnd)
    }
  }, [computeAndApply, isMapInitialized, map])

  return { handleRefreshColorRamp }
}
