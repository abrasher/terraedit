import { IDockviewPanelProps } from 'dockview'
import { Label } from '@renderer/components/ui/label'
import { Slider } from '@renderer/components/ui/slider'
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

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function TerrainPanel(_props: IDockviewPanelProps) {
  const hillshadeParams = useProjectStore((state) => state.hillshadeParams)
  const setHillshadeParams = useProjectStore((state) => state.setHillshadeParams)

  const updateParam = <K extends keyof HillshadeParams>(key: K, value: HillshadeParams[K]) => {
    setHillshadeParams({ ...hillshadeParams, [key]: value })
  }

  return (
    <div className="space-y-3 p-3">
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
    </div>
  )
}
