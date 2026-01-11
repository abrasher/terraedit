import { useProjectStore } from '@/stores/project'

/**
 * ElevationRampStatus - Display and control color ramp state
 * Shows current elevation range and provides lock/unlock toggle
 */
export default function ElevationRampStatus() {
  const {
    colorRampLocked,
    viewportElevationRange,
    lockedElevationRange,
    setColorRampLocked,
    setLockedElevationRange,
  } = useProjectStore()

  const handleToggle = () => {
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
  }

  const displayRange = colorRampLocked && lockedElevationRange
    ? `${Math.round(lockedElevationRange[0])}-${Math.round(lockedElevationRange[1])}m`
    : 'Auto'

  const icon = colorRampLocked ? '🔒' : '🔓'
  const tooltip = colorRampLocked ? 'Unlock color ramp' : 'Lock color ramp'

  return (
    <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm rounded-lg shadow-lg px-4 py-2 flex items-center gap-3">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
        Elevation: {displayRange}
      </span>
      <button
        onClick={handleToggle}
        title={tooltip}
        className="text-lg hover:scale-110 transition-transform focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
        aria-label={tooltip}
      >
        {icon}
      </button>
    </div>
  )
}
