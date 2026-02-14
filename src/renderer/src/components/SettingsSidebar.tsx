import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { Label } from '@renderer/components/ui/label'
import { Slider } from '@renderer/components/ui/slider'
import { Separator } from '@renderer/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { EditLayersPanel } from './EditLayersPanel'
import { PropertiesPanel } from './PropertiesPanel'
import { BuildingsPanel } from './BuildingsPanel'
import type { DrawMode } from './FloatingToolbar'
import { useProjectStore, type HillshadeParams } from '@renderer/stores/project'

interface SliderRowProps {
  id: string
  label: string
  value: number
  displayValue: string
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}

function SliderRow({ id, label, value, displayValue, min, max, step, onChange }: SliderRowProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id} className="text-xs">
          {label}
        </Label>
        <span className="text-muted-foreground text-xs tabular-nums">{displayValue}</span>
      </div>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([v]) => {
          if (v !== undefined) onChange(v)
        }}
      />
    </div>
  )
}

interface SettingsSidebarProps {
  drawMode: DrawMode
  onDrawModeChange: (mode: DrawMode) => void
  onError: (title: string, message: string) => void
}

export function SettingsSidebar({ drawMode, onDrawModeChange, onError }: SettingsSidebarProps) {
  const [isOpen, setIsOpen] = useState(true)

  const hillshadeParams = useProjectStore((state) => state.hillshadeParams)
  const setHillshadeParams = useProjectStore((state) => state.setHillshadeParams)
  const viewportStats = useProjectStore((state) => state.viewportStats)

  const handleToggle = () => {
    setIsOpen(!isOpen)
  }

  const updateParam = <K extends keyof HillshadeParams>(key: K, value: HillshadeParams[K]) => {
    setHillshadeParams({ ...hillshadeParams, [key]: value })
  }

  return (
    <div
      className={cn(
        'fixed top-0 right-0 z-10 flex transition-transform duration-200',
        !isOpen && 'translate-x-[calc(100%-32px)]'
      )}
    >
      <button
        type="button"
        className={cn(
          'border-border/70 h-24 w-8 shrink-0 cursor-pointer self-start rounded-none border-y border-l px-0 transition-colors duration-200',
          isOpen
            ? 'bg-card text-foreground hover:bg-muted'
            : 'bg-background/95 text-muted-foreground hover:bg-card hover:text-foreground'
        )}
        onClick={handleToggle}
        aria-label={isOpen ? 'Collapse settings' : 'Expand settings'}
        aria-expanded={isOpen}
      >
        <span className="flex h-full w-full flex-col items-center justify-between py-2">
          <div className="shrink-0 pt-1">
            {isOpen ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </div>
          <div className="flex flex-1 items-center justify-center pb-1">
            <span className="-rotate-90 text-[10px] font-bold tracking-widest whitespace-nowrap uppercase">
              settings
            </span>
          </div>
        </span>
      </button>

      <div className="bg-background/95 border-border/70 flex w-72 flex-col rounded-none border shadow-lg backdrop-blur">
        <Tabs defaultValue="edits" className="flex flex-col">
          <TabsList
            variant="line"
            className="border-border/70 w-full shrink-0 justify-start rounded-none border-b px-2"
          >
            <TabsTrigger value="edits" className="text-xs">
              Edits
            </TabsTrigger>
            <TabsTrigger value="buildings" className="text-xs">
              Buildings
            </TabsTrigger>
            <TabsTrigger value="terrain" className="text-xs">
              Terrain
            </TabsTrigger>
            <TabsTrigger value="debug" className="text-xs">
              Debug
            </TabsTrigger>
          </TabsList>

          <div className="flex flex-1 overflow-hidden">
            <TabsContent value="edits" className="m-0 flex flex-col overflow-hidden p-0">
              <div className="border-border/70 flex items-center justify-between border-b px-3 py-2">
                <h3 className="text-sm font-medium">Layers</h3>
              </div>
              <div className="max-h-48 overflow-auto">
                <EditLayersPanel />
              </div>

              <Separator />

              <div className="border-border/70 flex items-center justify-between border-b px-3 py-2">
                <h3 className="text-sm font-medium">Properties</h3>
              </div>
              <div className="flex-1 overflow-auto">
                <PropertiesPanel />
              </div>
            </TabsContent>

            <TabsContent value="buildings" className="m-0 flex flex-col overflow-hidden p-0">
              <BuildingsPanel
                drawMode={drawMode}
                onDrawModeChange={onDrawModeChange}
                onError={onError}
              />
            </TabsContent>

            <TabsContent value="terrain" className="m-0 space-y-3 p-3">
              <SliderRow
                id="sun-elevation"
                label="Sun Elevation"
                value={hillshadeParams.sunEl}
                displayValue={`${hillshadeParams.sunEl}°`}
                min={0}
                max={90}
                step={1}
                onChange={(v) => updateParam('sunEl', v)}
              />
              <SliderRow
                id="sun-azimuth"
                label="Sun Azimuth"
                value={hillshadeParams.sunAz}
                displayValue={`${hillshadeParams.sunAz}°`}
                min={0}
                max={360}
                step={1}
                onChange={(v) => updateParam('sunAz', v)}
              />
              <SliderRow
                id="vertical-exaggeration"
                label="Vertical Exaggeration"
                value={hillshadeParams.vert}
                displayValue={`${hillshadeParams.vert.toFixed(1)}×`}
                min={1}
                max={5}
                step={0.1}
                onChange={(v) => updateParam('vert', v)}
              />
              <SliderRow
                id="ambient"
                label="Ambient"
                value={hillshadeParams.ambient}
                displayValue={hillshadeParams.ambient.toFixed(2)}
                min={0}
                max={0.6}
                step={0.01}
                onChange={(v) => updateParam('ambient', v)}
              />
            </TabsContent>

            <TabsContent value="debug" className="m-0 p-3">
              <div className="space-y-3">
                <div className="bg-muted/30 rounded-md border p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Min Elevation</span>
                    <span className="font-mono tabular-nums">
                      {viewportStats ? `${viewportStats.min.toFixed(2)} m` : '—'}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Max Elevation</span>
                    <span className="font-mono tabular-nums">
                      {viewportStats ? `${viewportStats.max.toFixed(2)} m` : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </div>
  )
}
