import { useEffect, useRef, useCallback } from 'react'
import { IDockviewPanelProps } from 'dockview'
import type { Map } from 'ol'
import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { MapPanelContent } from './MapPanelContent'

interface MapPanelParams {
  project: ProjectOpenResponse
  onBackToStart: () => void
}

export function MapPanel(props: IDockviewPanelProps<MapPanelParams>) {
  const { api, params } = props
  const { project, onBackToStart } = params
  const mapRef = useRef<Map | null>(null)
  const resizeTimeoutRef = useRef<number | undefined>(undefined)

  const handleResize = useCallback(() => {
    // Throttle resize calls to 150ms
    if (resizeTimeoutRef.current) {
      clearTimeout(resizeTimeoutRef.current)
    }
    resizeTimeoutRef.current = window.setTimeout(() => {
      mapRef.current?.updateSize()
    }, 150)
  }, [])

  useEffect(() => {
    // Subscribe to dimension changes
    const dimDisposable = api.onDidDimensionsChange(() => {
      handleResize()
    })

    // Subscribe to visibility changes
    const visDisposable = api.onDidVisibilityChange(({ isVisible }) => {
      if (isVisible) {
        // Immediate resize when becoming visible
        mapRef.current?.updateSize()
      }
    })

    return () => {
      dimDisposable.dispose()
      visDisposable.dispose()
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current)
      }
    }
  }, [api, handleResize])

  return (
    <div data-testid="map-view" className="relative h-full w-full">
      <MapPanelContent project={project} onBackToStart={onBackToStart} mapRef={mapRef} />
    </div>
  )
}
