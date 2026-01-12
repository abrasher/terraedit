import { useCallback, useEffect, useRef, useState } from 'react'
import { Settings, Lock, LockOpen, RefreshCw } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useProjectStore } from '@renderer/stores/project'
import { Button } from '@renderer/components/ui/button'
import { Switch } from '@renderer/components/ui/switch'
import { Label } from '@renderer/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@renderer/components/ui/tooltip'

const STORAGE_KEY = 'terraEditStatusBar'

interface StatusBarSettings {
  showCoordinates: boolean
  showElevation: boolean
  showVersion: boolean
  offsetX: number
}

const defaultSettings: StatusBarSettings = {
  showCoordinates: false,
  showElevation: true,
  showVersion: true,
  offsetX: 100,
}

function loadSettings(): StatusBarSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      return { ...defaultSettings, ...JSON.parse(stored) }
    }
  } catch (e) {
    console.warn('Failed to load status bar settings:', e)
  }
  return defaultSettings
}

function saveSettings(settings: StatusBarSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch (e) {
    console.warn('Failed to save status bar settings:', e)
  }
}

interface StatusBarProps {
  cursorCoords: { x: number; y: number } | null
  cursorElevation: number | null
  onRefreshColorRamp?: () => void
}

export function StatusBar({ cursorCoords, cursorElevation, onRefreshColorRamp }: StatusBarProps) {
  const [settings, setSettings] = useState<StatusBarSettings>(loadSettings)
  const [isDragging, setIsDragging] = useState(false)
  const [dragStartX, setDragStartX] = useState(0)
  const [localMin, setLocalMin] = useState('')
  const [localMax, setLocalMax] = useState('')
  const barRef = useRef<HTMLDivElement>(null)
  const lastCoordsRef = useRef<{ x: number; y: number } | null>(null)
  const lastElevationRef = useRef<number | null>(null)

  // Store state
  const editVersion = useProjectStore((state) => state.editVersion)
  const colorRampLocked = useProjectStore((state) => state.colorRampLocked)
  const lockedElevationRange = useProjectStore((state) => state.lockedElevationRange)
  const viewportElevationRange = useProjectStore((state) => state.viewportElevationRange)
  const setColorRampLocked = useProjectStore((state) => state.setColorRampLocked)
  const setLockedElevationRange = useProjectStore((state) => state.setLockedElevationRange)

  // Update refs with last known valid values
  useEffect(() => {
    if (cursorCoords) {
      lastCoordsRef.current = cursorCoords
    }
    if (cursorElevation !== null) {
      lastElevationRef.current = cursorElevation
    }
  }, [cursorCoords, cursorElevation])

  // Use last known values for display (prevents UI from jiggling)
  const displayCoords = cursorCoords ?? lastCoordsRef.current
  const displayElevation = cursorElevation ?? lastElevationRef.current

  // Initialize local min/max from locked range
  useEffect(() => {
    if (lockedElevationRange) {
      setLocalMin(lockedElevationRange[0].toFixed(2))
      setLocalMax(lockedElevationRange[1].toFixed(2))
    }
  }, [lockedElevationRange])

  // Settings persistence
  const updateSettings = useCallback((updates: Partial<StatusBarSettings>) => {
    setSettings((prev) => {
      const newSettings = { ...prev, ...updates }
      saveSettings(newSettings)
      return newSettings
    })
  }, [])

  // Lock toggle handler
  const handleLockToggle = useCallback(() => {
    if (colorRampLocked) {
      // Unlock
      setColorRampLocked(false)
      setLockedElevationRange(null)
    } else {
      // Lock - capture current viewport range
      if (viewportElevationRange) {
        setLockedElevationRange(viewportElevationRange)
        setColorRampLocked(true)
      }
    }
  }, [colorRampLocked, viewportElevationRange, setColorRampLocked, setLockedElevationRange])

  // Commit min/max values
  const commitValues = useCallback(() => {
    const min = parseFloat(localMin)
    const max = parseFloat(localMax)
    if (isFinite(min) && isFinite(max) && min < max) {
      setLockedElevationRange([min, max])
    } else if (lockedElevationRange) {
      // Reset to previous valid values if invalid
      setLocalMin(lockedElevationRange[0].toFixed(2))
      setLocalMax(lockedElevationRange[1].toFixed(2))
    }
  }, [localMin, localMax, lockedElevationRange, setLockedElevationRange])

  // Drag handlers
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Don't start drag if clicking on interactive elements
      const target = e.target as HTMLElement
      if (
        target.closest('button') ||
        target.closest('input') ||
        target.closest('[data-slot="popover-content"]')
      ) {
        return
      }

      e.currentTarget.setPointerCapture(e.pointerId)
      setIsDragging(true)
      setDragStartX(e.clientX - settings.offsetX)
    },
    [settings.offsetX]
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isDragging || !barRef.current) return

      const barWidth = barRef.current.offsetWidth
      const viewportWidth = window.innerWidth

      // Constrain to viewport bounds
      const maxOffset = viewportWidth - barWidth
      const minOffset = 0

      const newOffset = e.clientX - dragStartX
      const clampedOffset = Math.max(minOffset, Math.min(maxOffset, newOffset))

      setSettings((prev) => ({ ...prev, offsetX: clampedOffset }))
    },
    [isDragging, dragStartX]
  )

  const handlePointerUp = useCallback(() => {
    if (isDragging) {
      setIsDragging(false)
      saveSettings(settings)
    }
  }, [isDragging, settings])

  const lockTooltip = colorRampLocked ? 'Unlock elevation range' : 'Lock elevation range'

  return (
    <TooltipProvider delayDuration={300}>
      <div
        ref={barRef}
        data-testid="status-bar"
        className={cn(
          'fixed bottom-0 z-20',
          'flex h-8 items-center gap-3',
          'rounded-t-md border border-b-0 border-slate-800',
          'bg-slate-900/95 font-mono text-xs text-slate-400',
          'shadow-lg backdrop-blur-sm',
          'select-none',
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        )}
        style={{
          left: `${settings.offsetX}px`,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Settings gear icon */}
        <Popover>
          <Tooltip>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-6 w-6 text-slate-400 hover:text-slate-200"
                  aria-label="Display settings"
                  data-testid="status-bar-settings-button"
                >
                  <Settings className="h-4 w-4" />
                </Button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">Display settings</TooltipContent>
          </Tooltip>
          <PopoverContent align="start" className="w-44 p-3" side="top" sideOffset={8}>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="toggle-coords" className="text-xs font-normal">
                  Coordinates
                </Label>
                <Switch
                  id="toggle-coords"
                  size="sm"
                  checked={settings.showCoordinates}
                  onCheckedChange={(checked) => updateSettings({ showCoordinates: checked })}
                  data-testid="toggle-coordinates"
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="toggle-elev" className="text-xs font-normal">
                  Elevation
                </Label>
                <Switch
                  id="toggle-elev"
                  size="sm"
                  checked={settings.showElevation}
                  onCheckedChange={(checked) => updateSettings({ showElevation: checked })}
                  data-testid="toggle-elevation"
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="toggle-version" className="text-xs font-normal">
                  Version
                </Label>
                <Switch
                  id="toggle-version"
                  size="sm"
                  checked={settings.showVersion}
                  onCheckedChange={(checked) => updateSettings({ showVersion: checked })}
                  data-testid="toggle-version"
                />
              </div>
            </div>
          </PopoverContent>
        </Popover>

        {/* Separator */}
        <div className="h-4 w-px shrink-0 bg-slate-700" />

        {/* Display items - single line */}
        <div className="flex items-center gap-3 whitespace-nowrap">
          {settings.showVersion && (
            <span data-testid="status-version" className="shrink-0 text-slate-500">
              v{editVersion ?? 0}
            </span>
          )}
          {(settings.showCoordinates || settings.showElevation) && displayCoords && (
            <span
              data-testid="status-coordinates"
              className="inline-flex items-center gap-2 whitespace-nowrap"
            >
              {settings.showCoordinates && (
                <span className="whitespace-nowrap">
                  X: {displayCoords.x.toFixed(2)} Y: {displayCoords.y.toFixed(2)}
                </span>
              )}
              {settings.showCoordinates && settings.showElevation && (
                <span className="shrink-0 text-slate-600">|</span>
              )}
              {settings.showElevation &&
                (displayElevation !== null ? (
                  <span className="whitespace-nowrap">{displayElevation.toFixed(2)} m</span>
                ) : (
                  <span className="whitespace-nowrap text-slate-600">—</span>
                ))}
            </span>
          )}
        </div>

        {/* Spacer */}
        <div className="min-w-0 flex-1" />

        {/* Elevation lock controls - LOCK MIN MAX order */}
        <div className="flex shrink-0 items-center">
          {/* Padlock button - first, always in same position */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className={cn(
                  'h-6 w-6 shrink-0',
                  colorRampLocked
                    ? 'text-blue-400 hover:text-blue-300'
                    : 'text-slate-400 hover:text-slate-200'
                )}
                onClick={handleLockToggle}
                aria-label={lockTooltip}
                data-testid="elevation-lock-button"
              >
                {colorRampLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">{lockTooltip}</TooltipContent>
          </Tooltip>

          {/* Refresh button - only when locked */}
          {colorRampLocked && onRefreshColorRamp && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-6 w-6 shrink-0 text-slate-400 hover:text-slate-200"
                  onClick={onRefreshColorRamp}
                  aria-label="Refresh elevation range"
                  data-testid="refresh-elevation-button"
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Refresh elevation range</TooltipContent>
            </Tooltip>
          )}

          {/* Min/Max inputs - slide in from right when locked */}
          <div
            className={cn(
              'flex items-center gap-2 overflow-hidden transition-all duration-200 ease-out',
              colorRampLocked
                ? 'ml-2 max-w-[200px] opacity-100'
                : 'pointer-events-none max-w-0 opacity-0'
            )}
          >
            <input
              type="number"
              className="w-16 shrink-0 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300 focus:border-slate-600 focus:outline-none"
              value={localMin}
              onChange={(e) => setLocalMin(e.target.value)}
              onBlur={commitValues}
              onKeyDown={(e) => e.key === 'Enter' && commitValues()}
              aria-label="Minimum elevation"
              data-testid="min-elevation-input"
            />
            <span className="shrink-0 text-slate-600">—</span>
            <input
              type="number"
              className="w-16 shrink-0 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300 focus:border-slate-600 focus:outline-none"
              value={localMax}
              onChange={(e) => setLocalMax(e.target.value)}
              onBlur={commitValues}
              onKeyDown={(e) => e.key === 'Enter' && commitValues()}
              aria-label="Maximum elevation"
              data-testid="max-elevation-input"
            />
          </div>
        </div>
      </div>
    </TooltipProvider>
  )
}
