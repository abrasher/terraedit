import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Feature from 'ol/Feature'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type MapBrowserEvent from 'ol/MapBrowserEvent'
import { Point, Polygon } from 'ol/geom'
import { Select, Translate } from 'ol/interaction'
import type { SelectEvent } from 'ol/interaction/Select'
import { click } from 'ol/events/condition'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style'

import type { DrawMode } from '@renderer/components/FloatingToolbar'
import { ModifyFeature } from '@renderer/lib/interactions/ModifyFeature'
import { createGeometryTriggerHandler, setPropertyWithUndo } from '@renderer/lib/undo'
import type { UndoManager } from '@renderer/lib/undo'
import { useProjectStore } from '@renderer/stores/project'
import { sampleElevation } from '@renderer/lib/api/generated'
import type { RegionControlPoint } from '@renderer/lib/edits/types'
import { selectedEditStyle } from '@renderer/lib/map/styles'
import { useMap } from '@renderer/contexts/MapContext'

export interface UseMapInteractionsProps {
  colorLayer: WebGLTileLayer | null
  undoManager: UndoManager | null
  drawMode: DrawMode
}

export interface ControlPointEditorState {
  regionId: string
  pointId: string
  elevation: number
  coordinate: [number, number]
  pixel: [number, number]
}

interface SelectedControlPointState {
  regionId: string
  pointId: string
}

interface CopiedControlPointState {
  elevation: number
}

export interface UseMapInteractionsResult {
  cursorCoords: { x: number; y: number } | null
  cursorElevation: number | null
  controlPointEditor: ControlPointEditorState | null
  closeControlPointEditor: () => void
  setControlPointAbsoluteElevation: (value: number) => void
  setControlPointRelativeElevation: (delta: number) => void
  deleteControlPoint: () => void
}

function isValidControlPoint(value: unknown): value is RegionControlPoint {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as RegionControlPoint).id === 'string' &&
    Number.isFinite((value as RegionControlPoint).x) &&
    Number.isFinite((value as RegionControlPoint).y) &&
    Number.isFinite((value as RegionControlPoint).elevation)
  )
}

function getControlPoints(feature: Feature): RegionControlPoint[] {
  const raw = feature.get('controlPoints') as unknown
  if (!Array.isArray(raw)) return []
  return raw.filter(isValidControlPoint)
}

function makeControlPointStyle(selected: boolean): Style {
  return new Style({
    image: new CircleStyle({
      radius: selected ? 7 : 5,
      fill: new Fill({ color: selected ? '#fef08a' : '#ffffff' }),
      stroke: new Stroke({ color: '#ef4444', width: selected ? 3 : 2 }),
    }),
  })
}

function toPixelTuple(pixel: number[] | undefined): [number, number] | null {
  if (!pixel || pixel.length < 2) return null
  const x = pixel[0]
  const y = pixel[1]
  if (typeof x !== 'number' || typeof y !== 'number') return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return [x, y]
}

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest('input, textarea, [contenteditable="true"]') !== null
}

export function useMapInteractions({
  colorLayer,
  undoManager,
  drawMode,
}: UseMapInteractionsProps): UseMapInteractionsResult {
  const { map, vectorSource, vectorLayer } = useMap()
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null)
  const [cursorElevation, setCursorElevation] = useState<number | null>(null)
  const [controlPointEditor, setControlPointEditor] = useState<ControlPointEditorState | null>(null)
  const [selectedControlPoint, setSelectedControlPoint] =
    useState<SelectedControlPointState | null>(null)

  const controlPointSourceRef = useRef<VectorSource<Feature<Point>> | null>(null)
  const controlPointLayerRef = useRef<VectorLayer<VectorSource<Feature<Point>>> | null>(null)
  const controlPointEditorRef = useRef<ControlPointEditorState | null>(null)
  const selectedControlPointRef = useRef<SelectedControlPointState | null>(null)
  const copiedControlPointRef = useRef<CopiedControlPointState | null>(null)
  const cursorCoordinateRef = useRef<[number, number] | null>(null)
  const skipNextPointInsertForRegionIdRef = useRef<string | null>(null)

  const selectedLayerId = useProjectStore((state) => state.selectedLayerId)
  const layers = useProjectStore((state) => state.layers)
  const selectedLayer = selectedLayerId
    ? layers.find((layer) => layer.id === selectedLayerId)
    : null
  const selectedRegionId = selectedLayer?.type === 'region' ? selectedLayer.id : null

  const refreshControlPointFeatures = useCallback(() => {
    const source = controlPointSourceRef.current
    if (!source) return

    source.clear()

    if (!selectedRegionId) return

    const regionFeature = vectorSource.getFeatureById(selectedRegionId)
    if (!regionFeature) return

    const points = getControlPoints(regionFeature)
    const activeEditor = controlPointEditorRef.current
    const activeSelection = selectedControlPointRef.current
    let hasSelectedPoint = activeSelection === null
    for (const point of points) {
      const feature = new Feature({
        geometry: new Point([point.x, point.y]),
      })
      feature.setId(`${selectedRegionId}:${point.id}`)
      feature.set('regionId', selectedRegionId)
      feature.set('pointId', point.id)
      feature.set('elevation', point.elevation)
      const isSelected =
        activeSelection?.regionId === selectedRegionId && activeSelection?.pointId === point.id
      if (isSelected) hasSelectedPoint = true
      feature.set('selected', isSelected)
      source.addFeature(feature)
    }

    if (
      !hasSelectedPoint &&
      activeSelection !== null &&
      activeSelection.regionId === selectedRegionId
    ) {
      setSelectedControlPoint(null)
    }

    if (!activeEditor) return

    const current = points.find((point) => point.id === activeEditor.pointId)
    if (!current) {
      setControlPointEditor(null)
      return
    }

    const pixel = toPixelTuple(map?.getPixelFromCoordinate([current.x, current.y]) ?? undefined)
    setControlPointEditor((prev) => {
      if (!prev || prev.pointId !== current.id || prev.regionId !== selectedRegionId) return prev
      return {
        ...prev,
        elevation: current.elevation,
        coordinate: [current.x, current.y],
        pixel: pixel ?? prev.pixel,
      }
    })
  }, [map, selectedRegionId, vectorSource])

  const updateControlPoint = useCallback(
    (
      editor: ControlPointEditorState,
      updater: (point: RegionControlPoint) => RegionControlPoint | null
    ) => {
      if (!undoManager) return

      const regionFeature = vectorSource.getFeatureById(editor.regionId)
      if (!regionFeature) return

      const points = getControlPoints(regionFeature)
      const nextPoints = points
        .map((point) => (point.id === editor.pointId ? updater(point) : point))
        .filter((point): point is RegionControlPoint => point !== null)

      setPropertyWithUndo({
        featureId: editor.regionId,
        property: 'controlPoints',
        value: nextPoints,
        undoManager,
      })
      refreshControlPointFeatures()
    },
    [refreshControlPointFeatures, undoManager, vectorSource]
  )

  const closeControlPointEditor = useCallback(() => {
    setControlPointEditor(null)
  }, [])

  const setControlPointAbsoluteElevation = useCallback(
    (value: number) => {
      if (!Number.isFinite(value) || !controlPointEditor) return
      updateControlPoint(controlPointEditor, (point) => ({ ...point, elevation: value }))
      setControlPointEditor((prev) => (prev ? { ...prev, elevation: value } : prev))
    },
    [controlPointEditor, updateControlPoint]
  )

  const setControlPointRelativeElevation = useCallback(
    (delta: number) => {
      if (!Number.isFinite(delta) || !controlPointEditor) return
      const nextElevation = controlPointEditor.elevation + delta
      updateControlPoint(controlPointEditor, (point) => ({
        ...point,
        elevation: point.elevation + delta,
      }))
      setControlPointEditor((prev) => (prev ? { ...prev, elevation: nextElevation } : prev))
    },
    [controlPointEditor, updateControlPoint]
  )

  const deleteControlPoint = useCallback(() => {
    if (!controlPointEditor) return
    updateControlPoint(controlPointEditor, () => null)
    setSelectedControlPoint(null)
    setControlPointEditor(null)
  }, [controlPointEditor, updateControlPoint])

  useEffect(() => {
    controlPointEditorRef.current = controlPointEditor
  }, [controlPointEditor])

  useEffect(() => {
    selectedControlPointRef.current = selectedControlPoint
  }, [selectedControlPoint])

  useEffect(() => {
    if (!selectedRegionId) {
      setSelectedControlPoint(null)
      setControlPointEditor(null)
      return
    }

    setSelectedControlPoint((prev) => {
      if (!prev) return null
      return prev.regionId === selectedRegionId ? prev : null
    })
    setControlPointEditor((prev) => {
      if (!prev) return null
      return prev.regionId === selectedRegionId ? prev : null
    })
  }, [selectedRegionId])

  const select = useMemo(() => {
    return new Select({
      condition: click,
      style: selectedEditStyle,
      layers: [vectorLayer],
    })
  }, [vectorLayer])

  useEffect(() => {
    if (!map) return

    const controlPointSource = new VectorSource<Feature<Point>>()
    const controlPointLayer = new VectorLayer({
      source: controlPointSource,
      style: (feature) => {
        const selected = feature.get('selected') === true
        return makeControlPointStyle(Boolean(selected))
      },
    })
    controlPointLayer.setZIndex(20)

    controlPointSourceRef.current = controlPointSource
    controlPointLayerRef.current = controlPointLayer
    map.addLayer(controlPointLayer)

    const onSelect = (e: SelectEvent) => {
      const selected = e.selected[0]
      if (selected) {
        const id = selected.getId()
        if (typeof id === 'string') {
          const previousSelectedId = useProjectStore.getState().selectedLayerId
          const selectedType = selected.get('type') as string | undefined
          if (selectedType === 'region' && previousSelectedId !== id) {
            // Prevent the same click that changed selection from also inserting a control point.
            skipNextPointInsertForRegionIdRef.current = id
          }
          useProjectStore.getState().setSelectedLayerId(id)
        }
      } else {
        useProjectStore.getState().setSelectedLayerId(null)
        setSelectedControlPoint(null)
        setControlPointEditor(null)
      }
    }

    select.on('select', onSelect)
    map.addInteraction(select)

    const modifyFeature = new ModifyFeature({ features: select.getFeatures() })
    if (undoManager) {
      modifyFeature.onModifyEnd(createGeometryTriggerHandler(undoManager))
    }
    map.addInteraction(modifyFeature.getInteraction())

    const dragStartByFeatureId = new Map<string, [number, number]>()
    const translate = new Translate({ layers: [controlPointLayer] })

    translate.on('translatestart', (event) => {
      dragStartByFeatureId.clear()
      setControlPointEditor(null)

      event.features.forEach((feature) => {
        const geometry = feature.getGeometry()
        if (!(geometry instanceof Point)) return
        const pointId = feature.get('pointId') as string | undefined
        const regionId = feature.get('regionId') as string | undefined
        if (!pointId || !regionId) return
        dragStartByFeatureId.set(
          `${regionId}:${pointId}`,
          geometry.getCoordinates() as [number, number]
        )
      })
    })

    translate.on('translateend', (event) => {
      if (!undoManager) {
        refreshControlPointFeatures()
        return
      }

      const byRegion = new Map<string, RegionControlPoint[]>()

      event.features.forEach((feature) => {
        const geometry = feature.getGeometry()
        if (!(geometry instanceof Point)) return

        const pointId = feature.get('pointId') as string | undefined
        const regionId = feature.get('regionId') as string | undefined
        if (!pointId || !regionId) return

        const regionFeature = vectorSource.getFeatureById(regionId)
        if (!regionFeature) return

        const regionGeometry = regionFeature.getGeometry()
        if (!(regionGeometry instanceof Polygon)) return

        const candidate = geometry.getCoordinates() as [number, number]
        const inside = regionGeometry.intersectsCoordinate(candidate)
        if (!inside) {
          const startCoord = dragStartByFeatureId.get(`${regionId}:${pointId}`)
          if (startCoord) {
            geometry.setCoordinates(startCoord)
          }
          return
        }

        const currentPoints = byRegion.get(regionId) ?? getControlPoints(regionFeature)
        const nextPoints = currentPoints.map((point) =>
          point.id === pointId ? { ...point, x: candidate[0], y: candidate[1] } : point
        )
        byRegion.set(regionId, nextPoints)
      })

      for (const [regionId, nextPoints] of byRegion.entries()) {
        setPropertyWithUndo({
          featureId: regionId,
          property: 'controlPoints',
          value: nextPoints,
          undoManager,
        })
      }

      refreshControlPointFeatures()
    })

    map.addInteraction(translate)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedControlPoint(null)
        setControlPointEditor(null)
        useProjectStore.getState().setSelectedLayerId(null)
        select.getFeatures().clear()
        refreshControlPointFeatures()
        return
      }

      if (isTextEditingTarget(e.target)) {
        return
      }

      const modifierPressed = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (modifierPressed && key === 'c') {
        const selected = selectedControlPointRef.current
        if (!selected) return
        const regionFeature = vectorSource.getFeatureById(selected.regionId)
        if (!regionFeature) return
        const selectedPoint = getControlPoints(regionFeature).find((p) => p.id === selected.pointId)
        if (!selectedPoint) return

        copiedControlPointRef.current = {
          elevation: selectedPoint.elevation,
        }
        e.preventDefault()
        return
      }

      if (modifierPressed && key === 'v') {
        const copied = copiedControlPointRef.current
        if (!copied || !undoManager) return

        const targetRegionId = selectedControlPointRef.current?.regionId ?? selectedRegionId
        if (!targetRegionId) return

        const targetRegionFeature = vectorSource.getFeatureById(targetRegionId)
        if (!targetRegionFeature) return
        const targetRegionGeometry = targetRegionFeature.getGeometry()
        if (!(targetRegionGeometry instanceof Polygon)) return

        const cursorCoordinate = cursorCoordinateRef.current
        if (!cursorCoordinate) return
        if (!targetRegionGeometry.intersectsCoordinate(cursorCoordinate)) return

        const nextPoint: RegionControlPoint = {
          id: crypto.randomUUID(),
          x: cursorCoordinate[0],
          y: cursorCoordinate[1],
          elevation: copied.elevation,
        }
        const nextPoints = [...getControlPoints(targetRegionFeature), nextPoint]

        setPropertyWithUndo({
          featureId: targetRegionId,
          property: 'controlPoints',
          value: nextPoints,
          undoManager,
        })

        const pixel =
          toPixelTuple(map.getPixelFromCoordinate(cursorCoordinate) ?? undefined) ??
          ([0, 0] as [number, number])
        setSelectedControlPoint({ regionId: targetRegionId, pointId: nextPoint.id })
        setControlPointEditor({
          regionId: targetRegionId,
          pointId: nextPoint.id,
          elevation: nextPoint.elevation,
          coordinate: cursorCoordinate,
          pixel,
        })
        refreshControlPointFeatures()

        e.preventDefault()
        return
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && controlPointEditorRef.current) {
        e.preventDefault()
        const editor = controlPointEditorRef.current
        if (editor) {
          updateControlPoint(editor, () => null)
          setSelectedControlPoint(null)
          setControlPointEditor(null)
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      select.un('select', onSelect)
      map.removeLayer(controlPointLayer)
      map.removeInteraction(select)
      map.removeInteraction(modifyFeature.getInteraction())
      map.removeInteraction(translate)
      controlPointSourceRef.current = null
      controlPointLayerRef.current = null
    }
  }, [map, refreshControlPointFeatures, select, undoManager, updateControlPoint, vectorSource])

  useEffect(() => {
    refreshControlPointFeatures()
  }, [refreshControlPointFeatures, selectedRegionId])

  useEffect(() => {
    refreshControlPointFeatures()
  }, [refreshControlPointFeatures, selectedControlPoint])

  useEffect(() => {
    if (!map) return

    const handleSourceChange = () => {
      refreshControlPointFeatures()
    }

    vectorSource.on('addfeature', handleSourceChange)
    vectorSource.on('removefeature', handleSourceChange)
    vectorSource.on('changefeature', handleSourceChange)

    return () => {
      vectorSource.un('addfeature', handleSourceChange)
      vectorSource.un('removefeature', handleSourceChange)
      vectorSource.un('changefeature', handleSourceChange)
    }
  }, [map, refreshControlPointFeatures, vectorSource])

  useEffect(() => {
    if (!map) return

    const handleSingleClick = (event: MapBrowserEvent<PointerEvent>) => {
      if (drawMode !== 'none') return
      if (!selectedRegionId) return

      const controlPointLayer = controlPointLayerRef.current
      if (!controlPointLayer) return

      const clickedControlPoint = map.forEachFeatureAtPixel(event.pixel, (feature, layer) => {
        if (layer === controlPointLayer) {
          return feature as Feature<Point>
        }
        return undefined
      }) as Feature<Point> | undefined

      if (clickedControlPoint !== undefined) {
        const geometry = clickedControlPoint.getGeometry()
        const pointId = clickedControlPoint.get('pointId') as string | undefined
        const regionId = clickedControlPoint.get('regionId') as string | undefined
        const elevation = clickedControlPoint.get('elevation') as number | undefined
        const pixel = toPixelTuple(event.pixel)

        if (
          !(geometry instanceof Point) ||
          !pointId ||
          !regionId ||
          !Number.isFinite(elevation) ||
          pixel === null
        )
          return

        setSelectedControlPoint({ regionId, pointId })
        setControlPointEditor({
          regionId,
          pointId,
          elevation: elevation as number,
          coordinate: geometry.getCoordinates() as [number, number],
          pixel,
        })
        refreshControlPointFeatures()
        return
      }

      if (!undoManager) return

      const regionFeature = vectorSource.getFeatureById(selectedRegionId)
      if (!regionFeature) return

      if (skipNextPointInsertForRegionIdRef.current === selectedRegionId) {
        skipNextPointInsertForRegionIdRef.current = null
        return
      }

      const regionGeometry = regionFeature.getGeometry()
      if (!(regionGeometry instanceof Polygon)) return
      if (!regionGeometry.intersectsCoordinate(event.coordinate)) return

      const coordinate = event.coordinate as [number, number]
      const pixel = toPixelTuple(event.pixel)
      if (pixel === null) return

      void (async () => {
        try {
          const response = await sampleElevation({ x: coordinate[0], y: coordinate[1] })
          if (response.status !== 200) {
            throw new Error(`Failed to sample elevation (status ${response.status})`)
          }
          const sampledElevation = response.data.elevation
          const nextPoint: RegionControlPoint = {
            id: crypto.randomUUID(),
            x: coordinate[0],
            y: coordinate[1],
            elevation: sampledElevation,
          }

          const points = getControlPoints(regionFeature)
          const nextPoints = [...points, nextPoint]

          setPropertyWithUndo({
            featureId: selectedRegionId,
            property: 'controlPoints',
            value: nextPoints,
            undoManager,
          })

          setSelectedControlPoint({ regionId: selectedRegionId, pointId: nextPoint.id })
          setControlPointEditor({
            regionId: selectedRegionId,
            pointId: nextPoint.id,
            elevation: nextPoint.elevation,
            coordinate,
            pixel,
          })

          refreshControlPointFeatures()
        } catch (error) {
          console.warn('Failed to sample terrain elevation for control point:', error)
        }
      })()
    }

    map.on('click', handleSingleClick as (event: unknown) => void)

    return () => {
      map.un('click', handleSingleClick as (event: unknown) => void)
    }
  }, [drawMode, map, refreshControlPointFeatures, selectedRegionId, undoManager, vectorSource])

  useEffect(() => {
    if (!map || !colorLayer) return

    const handlePointerMove = (event: MapBrowserEvent<PointerEvent>) => {
      const coord = event.coordinate
      if (coord) {
        const x = coord[0]
        const y = coord[1]
        if (x !== undefined && y !== undefined) {
          setCursorCoords({ x, y })
          cursorCoordinateRef.current = [x, y]
        }
      }

      const pixel = event.pixel
      if (pixel) {
        const data = colorLayer.getData(pixel)
        if (data && 'length' in data && data.length > 0) {
          const elev = data[0]
          if (elev !== undefined && Number.isFinite(elev) && elev > -9000) setCursorElevation(elev)
          else setCursorElevation(null)
        } else {
          setCursorElevation(null)
        }
      }
    }

    const handlePointerLeave = () => {
      setCursorCoords(null)
      setCursorElevation(null)
      cursorCoordinateRef.current = null
    }

    map.on('pointermove', handlePointerMove as (event: unknown) => void)
    map.getViewport().addEventListener('pointerleave', handlePointerLeave)

    return () => {
      map.un('pointermove', handlePointerMove as (event: unknown) => void)
      map.getViewport().removeEventListener('pointerleave', handlePointerLeave)
    }
  }, [colorLayer, map])

  return {
    cursorCoords,
    cursorElevation,
    controlPointEditor,
    closeControlPointEditor,
    setControlPointAbsoluteElevation,
    setControlPointRelativeElevation,
    deleteControlPoint,
  }
}
