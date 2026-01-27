/**
 * PropertiesPanel - Routes to the correct editor based on selection state.
 *
 * | selectedLayerId | Panel shows                      |
 * | --------------- | -------------------------------- |
 * | null            | Defaults editor for new berms    |
 * | berm layer ID   | BermPropertiesEditor for feature |
 * | region layer ID | Placeholder (future)             |
 */

import { useProjectStore } from '@renderer/stores/project'
import { BermPropertiesEditor } from './properties/BermPropertiesEditor'
import { ChannelPropertiesEditor } from './properties/ChannelPropertiesEditor'

export function PropertiesPanel() {
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId)
  const layers = useProjectStore((s) => s.layers)

  // Get the selected layer info
  const selectedLayer = selectedLayerId ? layers.find((l) => l.id === selectedLayerId) : null
  const selectedLayerType = selectedLayer?.type ?? null
  const selectedLayerName = selectedLayer?.name ?? null

  // Determine header text
  const header = selectedLayerId
    ? `${selectedLayerType === 'berm' ? 'Berm' : selectedLayerType === 'channel' ? 'Channel' : 'Region'}: ${selectedLayerName}`
    : 'Defaults for new berms'

  return (
    <div className="p-3">
      <h4 className="text-muted-foreground mb-3 text-xs font-medium">{header}</h4>

      {/* Show berm editor for berms or defaults (no selection) */}
      {(!selectedLayerId || selectedLayerType === 'berm') && (
        <BermPropertiesEditor featureId={selectedLayerId} />
      )}

      {/* Placeholder for regions */}
      {selectedLayerType === 'region' && (
        <p className="text-muted-foreground text-sm">Region property editing coming soon.</p>
      )}

      {selectedLayerType === 'channel' && (
        <ChannelPropertiesEditor featureId={selectedLayerId} />
      )}
    </div>
  )
}
