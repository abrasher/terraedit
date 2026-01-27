import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LineString } from 'ol/geom'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@renderer/components/ui/tabs'
import { Button } from '@renderer/components/ui/button'
import { NumberInput } from './inputs/NumberInput'
import { CrossSectionGraph } from './CrossSectionGraph'
import { CrossSectionTable } from './CrossSectionTable'
import { useChannelProperties } from '@renderer/lib/properties/useChannelProperties'
import type { CrossSection } from '@renderer/lib/edits/types'
import {
  setChannelCrossSection,
  setChannelMode,
  setPropertiesFromRegistry,
} from '@renderer/lib/undo'
import { getUndoManager } from '@renderer/lib/undo'
import { sampleCrossSection } from '@renderer/lib/api/generated'

export interface ChannelPropertiesEditorProps {
  featureId: string | null
}

function crossSectionWidth(crossSection: CrossSection): number {
  if (crossSection.points.length === 0) return 0
  const maxAbs = crossSection.points.reduce((acc, p) => Math.max(acc, Math.abs(p.offset)), 0)
  return maxAbs * 2
}

export function ChannelPropertiesEditor({ featureId }: ChannelPropertiesEditorProps) {
  const values = useChannelProperties(featureId)
  const [activeTab, setActiveTab] = useState<'start' | 'end'>('start')
  const [localValues, setLocalValues] = useState(values)
  const [startWidth, setStartWidth] = useState(crossSectionWidth(values.startCrossSection))
  const [endWidth, setEndWidth] = useState(crossSectionWidth(values.endCrossSection))
  const [tableOpen, setTableOpen] = useState(false)

  useEffect(() => {
    setLocalValues(values)
    setStartWidth(crossSectionWidth(values.startCrossSection))
    setEndWidth(crossSectionWidth(values.endCrossSection))
  }, [values])

  const getCrossSection = useCallback(
    (tab: 'start' | 'end') =>
      tab === 'start' ? localValues.startCrossSection : localValues.endCrossSection,
    [localValues.endCrossSection, localValues.startCrossSection]
  )

  const getTerrainCrossSection = useCallback(
    (tab: 'start' | 'end') =>
      tab === 'start' ? localValues.startTerrainCrossSection : localValues.endTerrainCrossSection,
    [localValues.endTerrainCrossSection, localValues.startTerrainCrossSection]
  )

  const handleModeChange = useCallback(
    (mode: 'cut' | 'fill') => {
      setLocalValues((prev) => ({ ...prev, mode }))
      if (featureId) {
        setChannelMode(featureId, mode)
      }
    },
    [featureId]
  )

  const handleCrossSectionChange = useCallback(
    (next: CrossSection) => {
      setLocalValues((prev) =>
        activeTab === 'start'
          ? { ...prev, startCrossSection: next }
          : { ...prev, endCrossSection: next }
      )
    },
    [activeTab]
  )

  const handleCrossSectionCommit = useCallback(() => {
    if (!featureId) return
    const current =
      activeTab === 'start' ? localValues.startCrossSection : localValues.endCrossSection
    setChannelCrossSection(featureId, activeTab, current)
  }, [activeTab, featureId, localValues.endCrossSection, localValues.startCrossSection])

  const handleResetToTerrain = useCallback(() => {
    if (!featureId) return
    const terrain =
      activeTab === 'start'
        ? localValues.startTerrainCrossSection
        : localValues.endTerrainCrossSection
    if (!terrain) return

    const property = activeTab === 'start' ? 'startCrossSection' : 'endCrossSection'
    setPropertiesFromRegistry(featureId, { [property]: terrain })
  }, [
    activeTab,
    featureId,
    localValues.endTerrainCrossSection,
    localValues.startTerrainCrossSection,
  ])

  const handleResample = useCallback(async () => {
    if (!featureId) return
    try {
      const undoManager = getUndoManager()
      const vectorSource = undoManager?.getContext().vectorSource
      const feature = vectorSource?.getFeatureById(featureId)
      if (!feature) return

      const geometry = feature.getGeometry()
      if (!geometry || geometry.getType() !== 'LineString') return
      const coords = (geometry as LineString).getCoordinates()

      const width = activeTab === 'start' ? startWidth : endWidth
      const response = await sampleCrossSection({
        centerline: coords,
        which: activeTab,
        width,
        sampleInterval: 1,
      })

      const updated = { points: response.data.points }
      const terrain = { points: response.data.terrainPoints }

      if (activeTab === 'start') {
        setLocalValues((prev) => ({
          ...prev,
          startCrossSection: updated,
          startTerrainCrossSection: terrain,
        }))
        setPropertiesFromRegistry(featureId, {
          startCrossSection: updated,
          startTerrainCrossSection: terrain,
        })
      } else {
        setLocalValues((prev) => ({
          ...prev,
          endCrossSection: updated,
          endTerrainCrossSection: terrain,
        }))
        setPropertiesFromRegistry(featureId, {
          endCrossSection: updated,
          endTerrainCrossSection: terrain,
        })
      }
    } catch (error) {
      console.error('[ChannelPropertiesEditor] Failed to resample cross-section', error)
    }
  }, [activeTab, endWidth, featureId, startWidth])

  const modeButtons = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <Button
          size="xs"
          variant={localValues.mode === 'cut' ? 'default' : 'secondary'}
          onClick={() => handleModeChange('cut')}
          data-testid="mode-cut"
        >
          Cut
        </Button>
        <Button
          size="xs"
          variant={localValues.mode === 'fill' ? 'default' : 'secondary'}
          onClick={() => handleModeChange('fill')}
          data-testid="mode-fill"
        >
          Fill
        </Button>
      </div>
    ),
    [handleModeChange, localValues.mode]
  )

  if (!featureId) {
    return <p className="text-muted-foreground text-sm">Select a channel to edit properties.</p>
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground text-xs font-medium">Mode</span>
        {modeButtons}
      </div>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'start' | 'end')}>
        <TabsList className="grid grid-cols-2">
          <TabsTrigger value="start">Start</TabsTrigger>
          <TabsTrigger value="end">End</TabsTrigger>
        </TabsList>

        {(['start', 'end'] as const).map((tab) => {
          const crossSection = getCrossSection(tab)
          const terrain = getTerrainCrossSection(tab)

          return (
            <TabsContent key={tab} value={tab} className="space-y-3">
              <div className="flex items-end gap-2">
                <NumberInput
                  label="Width"
                  value={tab === 'start' ? startWidth : endWidth}
                  onChange={(value) =>
                    tab === 'start' ? setStartWidth(value) : setEndWidth(value)
                  }
                  onCommit={() => undefined}
                  min={1}
                  step={0.5}
                  suffix="m"
                />
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={handleResample}
                  data-testid="resample"
                >
                  Resample
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={handleResetToTerrain}
                  data-testid="reset-terrain"
                >
                  Reset to terrain
                </Button>
              </div>

              <CrossSectionGraph
                crossSection={crossSection}
                terrainCrossSection={terrain ?? undefined}
                onChange={handleCrossSectionChange}
                onCommit={handleCrossSectionCommit}
              />

              <Button
                size="xs"
                variant="ghost"
                onClick={() => setTableOpen((prev) => !prev)}
                data-testid="toggle-table"
              >
                {tableOpen ? 'Hide Table' : 'Show Table'}
              </Button>

              {tableOpen && (
                <CrossSectionTable
                  crossSection={crossSection}
                  onChange={handleCrossSectionChange}
                  onCommit={handleCrossSectionCommit}
                />
              )}
            </TabsContent>
          )
        })}
      </Tabs>
    </div>
  )
}
