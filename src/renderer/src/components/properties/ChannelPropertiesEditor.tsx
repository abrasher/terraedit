import { useEffect, useState } from 'react'
import type { LineString } from 'ol/geom'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@renderer/components/ui/tabs'
import { Button } from '@renderer/components/ui/button'
import { NumberInput } from './inputs/NumberInput'
import { CrossSectionGraph } from './CrossSectionGraph'
import { Spreadsheet, type ColumnDef } from '@renderer/components/spreadsheet'
import { useChannelProperties } from '@renderer/lib/properties/useChannelProperties'
import type { CrossSection } from '@renderer/lib/edits/types'
import {
  crossSectionToData,
  dataToCrossSectionUnsorted,
  normalizeCrossSectionData,
  sortCrossSectionByOffset,
} from './crossSectionSpreadsheetUtils'
import {
  setChannelCrossSection,
  setChannelMode,
  setPropertiesFromRegistry,
} from '@renderer/lib/undo'
import { getUndoManager } from '@renderer/lib/undo'
import { sampleCrossSection } from '@renderer/lib/api/generated'
import type { SampleCrossSectionRequest } from '@renderer/lib/api/generated/schemas'

export interface ChannelPropertiesEditorProps {
  featureId: string | null
}

function crossSectionWidth(crossSection: CrossSection): number {
  if (crossSection.points.length === 0) return 0
  const maxAbs = crossSection.points.reduce((acc, p) => Math.max(acc, Math.abs(p.offset)), 0)
  return maxAbs * 2
}

// Round to 2 decimal places
function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// Column definitions for the cross-section spreadsheet
const crossSectionColumnDefs: ColumnDef[] = [
  {
    id: 'offset',
    headerName: 'Offset (m)',
    width: 90,
    kind: 'number',
    step: 0.1,
    selectOnFocus: true,
  },
  {
    id: 'elevation',
    headerName: 'Elevation (m)',
    width: 100,
    kind: 'number',
    step: 0.01,
    selectOnFocus: true,
  },
]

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

  const getCrossSection = (tab: 'start' | 'end') =>
    tab === 'start' ? localValues.startCrossSection : localValues.endCrossSection

  const getTerrainCrossSection = (tab: 'start' | 'end') =>
    tab === 'start' ? localValues.startTerrainCrossSection : localValues.endTerrainCrossSection

  const handleModeChange = (mode: 'cut' | 'fill') => {
    setLocalValues((prev) => ({ ...prev, mode }))
    if (featureId) {
      setChannelMode(featureId, mode)
    }
  }

  const handleCrossSectionChange = (tab: 'start' | 'end', next: CrossSection) => {
    setLocalValues((prev) =>
      tab === 'start' ? { ...prev, startCrossSection: next } : { ...prev, endCrossSection: next }
    )
  }

  const handleCrossSectionCommit = (tab: 'start' | 'end', next: CrossSection) => {
    if (!featureId) return

    const sorted = sortCrossSectionByOffset(next)

    // Update local state so the table only reorders after commit
    setLocalValues((prev) =>
      tab === 'start'
        ? { ...prev, startCrossSection: sorted }
        : { ...prev, endCrossSection: sorted }
    )
    setChannelCrossSection(featureId, tab, sorted)
  }

  const handleResetToTerrain = () => {
    if (!featureId) return
    const terrain =
      activeTab === 'start'
        ? localValues.startTerrainCrossSection
        : localValues.endTerrainCrossSection
    if (!terrain) return

    const property = activeTab === 'start' ? 'startCrossSection' : 'endCrossSection'
    setPropertiesFromRegistry(featureId, { [property]: terrain })
  }

  const handleResample = async () => {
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
        centerline: coords as unknown as SampleCrossSectionRequest['centerline'],
        which: activeTab,
        width,
        sampleInterval: 1,
      })
      if (response.status !== 200) {
        throw new Error(`Failed to sample cross-section (status ${response.status})`)
      }

      // Round points to 2 decimal places
      const roundPoints = (points: { offset: number; elevation: number }[]) =>
        points.map((p) => ({ offset: round2(p.offset), elevation: round2(p.elevation) }))

      const updated = { points: roundPoints(response.data.points) }
      const terrain = { points: roundPoints(response.data.terrainPoints) }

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
  }

  const modeButtons = (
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
                  onClick={() => {
                    handleResample().catch((err: unknown) => {
                      console.error('Resample failed:', err)
                    })
                  }}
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
                crossSection={sortCrossSectionByOffset(crossSection)}
                terrainCrossSection={terrain ?? undefined}
                onChange={(next) => handleCrossSectionChange(tab, next)}
                onCommit={(next) => handleCrossSectionCommit(tab, next)}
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
                <Spreadsheet
                  columnDefs={crossSectionColumnDefs}
                  data={crossSectionToData(crossSection)}
                  onChange={(data) =>
                    handleCrossSectionChange(
                      tab,
                      dataToCrossSectionUnsorted(normalizeCrossSectionData(data))
                    )
                  }
                  onCommit={(data) =>
                    handleCrossSectionCommit(
                      tab,
                      dataToCrossSectionUnsorted(normalizeCrossSectionData(data))
                    )
                  }
                  onRowDeleted={() => {
                    // Row already removed from data by Spreadsheet
                    // Just trigger commit
                  }}
                  isRowLocked={(_rowIndex, rowData) => {
                    // Lock the centerline row (offset === 0)
                    const offset = Number.parseFloat(rowData[0] ?? '')
                    return offset === 0
                  }}
                  allowRowDeletion
                  minRows={2}
                />
              )}
            </TabsContent>
          )
        })}
      </Tabs>
    </div>
  )
}
