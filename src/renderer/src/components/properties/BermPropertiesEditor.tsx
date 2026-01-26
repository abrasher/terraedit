/**
 * BermPropertiesEditor - Edit berm properties or set defaults for new berms.
 *
 * When featureId is provided: edits an existing feature with undo support
 * When featureId is null: edits default values for new berms (no undo)
 */

import { useCallback, useEffect, useState } from 'react'
import { useProjectStore } from '@renderer/stores/project'
import { setPropertyFromRegistry, setPropertiesFromRegistry } from '@renderer/lib/undo'
import { useBermProperties, formatElevations } from '@renderer/lib/properties/useBermProperties'
import { NumberInput } from './inputs/NumberInput'
import { LinkedNumberInputs } from './inputs/LinkedNumberInputs'
import { ReadOnlyField } from './ReadOnlyField'

export interface BermPropertiesEditorProps {
  /** Feature ID to edit, or null to edit defaults */
  featureId: string | null
}

export function BermPropertiesEditor({ featureId }: BermPropertiesEditorProps) {
  const [slopesLinked, setSlopesLinked] = useState(true)

  // Read values from OL feature or defaults
  const values = useBermProperties(featureId)

  // Local editing state for live preview
  const [localValues, setLocalValues] = useState(values)

  // Sync local values when external values change (e.g., from undo or selection change)
  useEffect(() => {
    setLocalValues(values)
  }, [values])

  // When unlinked and values differ, keep them unlinked
  useEffect(() => {
    if (values.leftSlope !== values.rightSlope) {
      setSlopesLinked(false)
    }
  }, [values.leftSlope, values.rightSlope])

  const handleTopWidthChange = useCallback((value: number) => {
    setLocalValues((prev) => ({ ...prev, topWidth: value }))
  }, [])

  const handleTopWidthCommit = useCallback(() => {
    if (featureId) {
      setPropertyFromRegistry(featureId, 'topWidth', localValues.topWidth)
    } else {
      useProjectStore.getState().setBermDefault('topWidth', localValues.topWidth)
    }
  }, [featureId, localValues.topWidth])

  const handleLeftSlopeChange = useCallback(
    (value: number) => {
      if (slopesLinked) {
        setLocalValues((prev) => ({ ...prev, leftSlope: value, rightSlope: value }))
      } else {
        setLocalValues((prev) => ({ ...prev, leftSlope: value }))
      }
    },
    [slopesLinked]
  )

  const handleRightSlopeChange = useCallback(
    (value: number) => {
      if (slopesLinked) {
        setLocalValues((prev) => ({ ...prev, leftSlope: value, rightSlope: value }))
      } else {
        setLocalValues((prev) => ({ ...prev, rightSlope: value }))
      }
    },
    [slopesLinked]
  )

  const handleSlopeCommit = useCallback(() => {
    if (featureId) {
      if (slopesLinked) {
        // Batch update for atomic undo
        setPropertiesFromRegistry(featureId, {
          leftSlope: localValues.leftSlope,
          rightSlope: localValues.rightSlope,
        })
      } else {
        // Individual updates (already tracked separately)
        // Check which values changed
        if (localValues.leftSlope !== values.leftSlope) {
          setPropertyFromRegistry(featureId, 'leftSlope', localValues.leftSlope)
        }
        if (localValues.rightSlope !== values.rightSlope) {
          setPropertyFromRegistry(featureId, 'rightSlope', localValues.rightSlope)
        }
      }
    } else {
      // Update defaults
      useProjectStore.getState().setBermDefault('leftSlope', localValues.leftSlope)
      useProjectStore.getState().setBermDefault('rightSlope', localValues.rightSlope)
    }
  }, [
    featureId,
    slopesLinked,
    localValues.leftSlope,
    localValues.rightSlope,
    values.leftSlope,
    values.rightSlope,
  ])

  const handleLinkToggle = useCallback(() => {
    if (!slopesLinked) {
      // When linking, set both to the left value
      const newValue = localValues.leftSlope
      setLocalValues((prev) => ({ ...prev, leftSlope: newValue, rightSlope: newValue }))
      if (featureId) {
        setPropertiesFromRegistry(featureId, {
          leftSlope: newValue,
          rightSlope: newValue,
        })
      } else {
        useProjectStore.getState().setBermDefault('leftSlope', newValue)
        useProjectStore.getState().setBermDefault('rightSlope', newValue)
      }
    }
    setSlopesLinked(!slopesLinked)
  }, [slopesLinked, localValues.leftSlope, featureId])

  return (
    <div className="space-y-4">
      <NumberInput
        label="Top Width"
        value={localValues.topWidth}
        onChange={handleTopWidthChange}
        onCommit={handleTopWidthCommit}
        suffix="m"
        min={0.1}
        step={0.5}
        selectOnFocus
      />

      <LinkedNumberInputs
        label="Slope"
        leftLabel="Left"
        rightLabel="Right"
        leftValue={localValues.leftSlope}
        rightValue={localValues.rightSlope}
        onLeftChange={handleLeftSlopeChange}
        onRightChange={handleRightSlopeChange}
        onCommit={handleSlopeCommit}
        suffix=":1"
        min={0.1}
        step={0.1}
        linked={slopesLinked}
        onLinkToggle={handleLinkToggle}
      />

      {featureId && (
        <ReadOnlyField label="Elevations" value={formatElevations(localValues.elevations)} />
      )}
    </div>
  )
}
