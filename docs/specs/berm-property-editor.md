# Berm Property Editor Specification

## Overview

Add a PropertiesPanel that allows users to modify berm parameters (topWidth, slopes) after drawing, and set defaults for new berms before drawing.

## Goals

- Edit berm parameters post-draw (topWidth, leftSlope, rightSlope) with full undo/redo support
- Set default parameters for new berms when nothing is selected
- Extensible architecture for future edit types (10+ planned)
- Consistent with existing architecture: OL feature as source of truth, undo system for all mutations

## Non-Goals

- Editing elevations (read-only for now - sampled from terrain)
- Region property editing (future work, but architecture supports it)
- Persisted defaults (session-only for initial implementation)
- Tool-aware defaults (always shows berm defaults when nothing selected)

## Design Decisions

### Property Change Undo Support

All property edits must be undoable. This follows the existing undo system patterns:

1. **`propertyChangeOperation`** - New operation type storing `{ featureId, property, before, after }`
2. **`setPropertyWithUndo` trigger** - Applies change to OL feature, records operation, enqueues sync
3. **Batch support** - `setPropertiesWithUndo` for linked slopes (single undo entry for multiple properties)

This matches existing operations like `toggleEnabledOperation` and `renameOperation`.

### Selection State

`selectedLayerId: string | null` stored in Zustand project store.

Selection sources:

- Clicking a layer row in EditLayersPanel
- Clicking a feature on the map (via existing Select interaction)
- Escape key clears selection
- Deleting selected layer clears selection

Visual feedback:

- Selected row in EditLayersPanel gets `bg-accent` highlight
- Selected feature on map gets distinct stroke style

This follows the edit persistence spec: Zustand is source of truth for UI state, OpenLayers uses it for rendering decisions.

### PropertiesPanel Behavior

| selectedLayerId | Panel shows                      |
| --------------- | -------------------------------- |
| null            | Defaults editor for new berms    |
| berm layer ID   | BermPropertiesEditor for feature |
| region layer ID | Placeholder (future)             |

The panel lives inside SettingsSidebar's "Edits" tab, below the layers list.

### Data Access Pattern

**No generic `useFeatureProperties` hook.** Instead:

1. **Read**: `useBermProperties(featureId)` hook reads from OL feature (via registry) or defaults store
2. **Write**: Explicit `setPropertyWithUndo()` / `setPropertiesWithUndo()` trigger calls on commit

This approach:

- Integrates cleanly with existing undo system
- Makes undo semantics explicit (commit on blur/Enter, not on every keystroke)
- Avoids inventing new patterns (uses existing registry, triggers, operations)

### Live Preview vs Undo Recording

The editor maintains local state for live preview:

```typescript
// Local state for immediate feedback
const [localValues, setLocalValues] = useState(values)

// On input change: update local state (map updates immediately)
onChange={(v) => setLocalValues(prev => ({ ...prev, topWidth: v }))}

// On commit (blur/Enter): record undo and sync
onCommit={() => setPropertyFromRegistry(featureId, 'topWidth', localValues.topWidth)}
```

This gives responsive feedback while creating discrete undo entries.

### Berm Properties Editor UI

```
+----------------------------------+
| Properties                       |
+----------------------------------+
| Berm: [Layer Name]               |  <- or "Defaults for new berms"
|                                  |
| Top Width                        |
| +-------------+                  |
| |     5       | m                |
| +-------------+                  |
|                                  |
| Slope              [link icon]   |  <- linked by default
| +-------------+                  |
| |     2       | :1               |
| +-------------+                  |
|                                  |
| (when unlinked:)                 |
| Left Slope                       |
| +-------------+                  |
| |     2       | :1               |
| +-------------+                  |
| Right Slope                      |
| +-------------+                  |
| |     2       | :1               |
| +-------------+                  |
|                                  |
| Elevations (read-only)           |
| Start: 1523.4m  End: 1518.2m     |
+----------------------------------+
```

Input behavior:

- Number inputs with labels and suffixes
- Slopes show as `[value] :1` to indicate H:V ratio
- Link toggle for slopes - linked by default, changes both together
- Commit on Enter or blur (not debounced per-keystroke)
- Validation: topWidth > 0, slopes > 0
- Linked slope changes create single undo entry via `setPropertiesWithUndo`

### Defaults Handling

Session-only defaults stored in Zustand:

```typescript
bermDefaults: {
  topWidth: number // default: 5
  leftSlope: number // default: 2
  rightSlope: number // default: 2
}
```

When `selectedLayerId` is null, the editor reads/writes from `bermDefaults` instead of OL feature. No undo support needed for defaults (session-only, low-stakes).

Defaults are applied in `createFeature()` trigger when creating new berms.

Future roadmap:

- Per-project defaults with persistence
- Tool-aware defaults (show region defaults when polygon tool selected)

## File Structure

```text
src/renderer/src/
  components/
    PropertiesPanel.tsx              # Routes to correct editor based on selection
    properties/
      BermPropertiesEditor.tsx       # Berm-specific UI
      inputs/
        NumberInput.tsx              # Label + input + suffix + onCommit
        LinkedNumberInputs.tsx       # Two inputs with link toggle
      ReadOnlyField.tsx              # For elevations display
    EditLayersPanel.tsx              # Add: selection on click, highlight
    SettingsSidebar.tsx              # Add: PropertiesPanel in Edits tab
  stores/
    project.ts                       # Add: selectedLayerId, bermDefaults
  lib/
    properties/
      useBermProperties.ts           # Read from OL feature or defaults
    undo/
      types.ts                       # Add: PropertyChangeState
      operations/
        propertyChange.ts            # Property change operation
      triggers/
        propertyTrigger.ts           # setPropertyWithUndo, setPropertiesWithUndo
```

## Integration Points

### Undo System

New files following existing patterns:

- `propertyChangeOperation` parallels `toggleEnabledOperation`
- `setPropertyWithUndo` trigger parallels `toggleLayerEnabled` trigger
- Exports added to `operations/index.ts`, `triggers/index.ts`, `lib/undo/index.ts`

### EditLayersPanel

- Add click handler: `onClick={() => setSelectedLayerId(layer.id)}`
- Add highlight: `className={cn(..., selectedLayerId === layer.id && 'bg-accent')}`
- Clear selection on delete if deleted layer was selected

### MapView

- Wire existing `Select` interaction to update `selectedLayerId`
- Add Escape key handler to clear selection
- Update style function to highlight selected feature (read `selectedLayerId` from store)

### SettingsSidebar

- Add `<PropertiesPanel />` below `<EditLayersPanel />` in Edits tab
- Separated by `<Separator />`

### Feature Creation (featureTrigger.ts)

- In `createFeature()`, apply `bermDefaults` from store to OL feature properties
- Overrides the hardcoded `DEFAULT_BERM_PROPERTIES` values

## Testing Requirements

Unit tests:

- `propertyChangeOperation`: undo/redo restore correct values, sync enqueued
- `setPropertyWithUndo`: updates OL feature, pushes operation, enqueues sync
- `setPropertiesWithUndo`: batch changes create single undo entry
- `useBermProperties`: reads from OL feature when featureId provided, defaults otherwise
- Selection state updates in project store
- Defaults applied to new features

Integration tests:

- Select layer in panel -> PropertiesPanel shows correct editor with values
- Edit property -> undo -> value reverts
- Edit linked slopes -> single undo reverts both
- Edit defaults -> create new berm -> uses updated defaults

E2E tests:

- Draw berm -> select it -> change topWidth -> verify tile updates
- Change topWidth -> Cmd+Z -> verify value reverts
- Set default slope -> draw new berm -> verify it uses new default
- Click feature on map -> verify selection updates and properties show
