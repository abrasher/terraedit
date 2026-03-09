import { useCallback, useEffect, useRef } from 'react'
import type WebGLTileLayer from 'ol/layer/WebGLTile'

import { getViewportElevationStats } from '@renderer/lib/map-utils'
import type { StyleVariables } from '@renderer/lib/map/types'
import { useProjectStore } from '@renderer/stores/project'
import { useMap } from '@renderer/contexts/MapContext'

export interface UseColorRampProps {
  colorLayer: WebGLTileLayer | null
  elevationRange: [number, number]
  updateStyleVariables: (vars: StyleVariables) => void
}

export interface UseColorRampResult {
  handleRefreshColorRamp: () => void
}

const MIN_DYNAMIC_SPAN_M = 2

export function useColorRamp({
  colorLayer,
  updateStyleVariables,
}: UseColorRampProps): UseColorRampResult {
  const { map } = useMap()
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
        let { min, max } = stats

        if (max - min < MIN_DYNAMIC_SPAN_M) {
          const mid = (min + max) / 2
          const half = MIN_DYNAMIC_SPAN_M / 2
          min = mid - half
          max = mid + half
        }

        setViewportElevationRange([min, max])
        applyVars(min, max)
      } finally {
        updateInProgressRef.current = false
      }
    },
    [
      applyVars,
      colorLayer,
      colorRampLocked,
      map,
      setViewportElevationRange,
    ]
  )

  const handleRefreshColorRamp = useCallback(() => {
    computeAndApply({ ignoreLock: true })
  }, [computeAndApply])

  useEffect(() => {
    if (!map) return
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
  }, [computeAndApply, map])

  return { handleRefreshColorRamp }
}
