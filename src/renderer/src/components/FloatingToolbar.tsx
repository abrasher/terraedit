import {
  FolderOpen,
  MousePointer2,
  Minus,
  Pentagon,
  Mountain,
  LocateFixed,
  Waves,
} from 'lucide-react'
import { Toggle } from '@renderer/components/ui/toggle'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@renderer/components/ui/tooltip'
import { Separator } from '@renderer/components/ui/separator'
import { cn } from '@renderer/lib/utils'

export type DrawMode = 'none' | 'polygon' | 'linestring' | 'channel'

interface FloatingToolbarProps {
  isLoading: boolean
  hasDTM: boolean
  canZoomToBerm: boolean
  drawMode: DrawMode
  isHillshadeEnabled: boolean
  onOpenDTM: () => void
  onZoomToBerm: () => void
  onDrawModeChange: (mode: DrawMode) => void
  onHillshadeToggle: () => void
}

interface ToolButtonProps {
  icon: React.ReactNode
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  'data-testid'?: string
}

function ToolButton({
  icon,
  label,
  pressed = false,
  disabled = false,
  onClick,
  'data-testid': testId,
}: ToolButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Toggle
          data-testid={testId}
          pressed={pressed}
          onPressedChange={() => onClick()}
          disabled={disabled}
          size="sm"
          className={cn(
            'h-9 w-9 rounded-none p-0 transition-all',
            'hover:bg-accent/80',
            'data-[state=on]:bg-primary data-[state=on]:text-primary-foreground',
            disabled && 'cursor-not-allowed opacity-40 hover:bg-transparent'
          )}
          aria-label={label}
        >
          {icon}
        </Toggle>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  )
}

export function FloatingToolbar({
  isLoading,
  hasDTM,
  canZoomToBerm,
  drawMode,
  isHillshadeEnabled,
  onOpenDTM,
  onZoomToBerm,
  onDrawModeChange,
  onHillshadeToggle,
}: FloatingToolbarProps) {
  return (
    <TooltipProvider delayDuration={300}>
      <div
        data-testid="floating-toolbar"
        className="border-border/40 bg-background/95 supports-[backdrop-filter]:bg-background/90 absolute top-0 left-0 z-20 flex flex-col items-stretch overflow-hidden rounded-lg border shadow-xl backdrop-blur-sm"
      >
        <ToolButton
          data-testid="back-to-projects-button"
          icon={<FolderOpen className="h-5 w-5" />}
          label={isLoading ? 'Loading...' : 'Projects'}
          disabled={isLoading}
          onClick={onOpenDTM}
        />

        <Separator orientation="horizontal" className="w-full" />

        <ToolButton
          data-testid="draw-tool-button"
          icon={<MousePointer2 className="h-5 w-5" />}
          label="Select"
          pressed={drawMode === 'none'}
          disabled={!hasDTM}
          onClick={() => onDrawModeChange('none')}
        />

        <ToolButton
          data-testid="berm-tool-button"
          icon={<Minus className="h-5 w-5" />}
          label="Draw Berm"
          pressed={drawMode === 'linestring'}
          disabled={!hasDTM}
          onClick={() => onDrawModeChange('linestring')}
        />

        <ToolButton
          data-testid="channel-tool-button"
          icon={<Waves className="h-5 w-5" />}
          label="Draw Channel"
          pressed={drawMode === 'channel'}
          disabled={!hasDTM}
          onClick={() => onDrawModeChange('channel')}
        />

        <ToolButton
          data-testid="polygon-tool-button"
          icon={<Pentagon className="h-5 w-5" />}
          label="Draw Area"
          pressed={drawMode === 'polygon'}
          disabled={!hasDTM}
          onClick={() => onDrawModeChange('polygon')}
        />

        <Separator orientation="horizontal" className="w-full" />

        <ToolButton
          data-testid="zoom-to-berm-button"
          icon={<LocateFixed className="h-5 w-5" />}
          label="Zoom to Berm"
          pressed={false}
          disabled={!canZoomToBerm}
          onClick={onZoomToBerm}
        />

        <ToolButton
          data-testid="hillshade-toggle"
          icon={<Mountain className="h-5 w-5" />}
          label="Hillshade"
          pressed={isHillshadeEnabled}
          disabled={!hasDTM}
          onClick={onHillshadeToggle}
        />
      </div>
    </TooltipProvider>
  )
}
