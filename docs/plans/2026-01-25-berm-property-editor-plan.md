# Berm Property Editor Implementation Plan

**Design spec:** `docs/specs/berm-property-editor.md`

This plan is ordered so that foundational pieces (undo support, selection) come first, enabling the UI to be built on solid infrastructure.

## Phase 1: Property Change Undo Support

Property editing must be undoable from day one. This phase adds the operation and trigger following existing patterns.

### 1.1 Add PropertyChangeState type

**File:** `src/renderer/src/lib/undo/types.ts`

Add to `OperationType` union:

```typescript
export type OperationType =
  | 'geometry'
  | 'feature_create'
  | 'feature_delete'
  | 'reorder'
  | 'rename'
  | 'toggle_enabled'
  | 'property_change' // NEW
```

Add state type:

```typescript
/**
 * State for property change operations (e.g., topWidth, slopes).
 * Stores the property key and before/after values.
 */
export interface PropertyChangeState {
  featureId: string
  /** Property key (e.g., 'topWidth', 'leftSlope') */
  property: string
  /** Value before change */
  before: unknown
  /** Value after change */
  after: unknown
}
```

### 1.2 Create propertyChangeOperation

**File:** `src/renderer/src/lib/undo/operations/propertyChange.ts`

Follow the pattern from `toggleEnabled.ts`:

- `undo()`: Set OL feature property to `state.before`
- `redo()`: Set OL feature property to `state.after`
- `syncUndo/syncRedo()`: Call `queue.enqueueFeatureSync(state.featureId)`

Export from `operations/index.ts`.

**Tests:** `src/renderer/src/lib/undo/operations/operations.test.ts`

- Undo restores previous property value
- Redo restores new property value
- Sync queues feature sync on undo/redo

### 1.3 Create setPropertyWithUndo trigger

**File:** `src/renderer/src/lib/undo/triggers/propertyTrigger.ts`

```typescript
export interface SetPropertyOptions {
  featureId: string
  property: string
  value: unknown
  undoManager: UndoManager
}

export function setPropertyWithUndo(options: SetPropertyOptions): void {
  const { featureId, property, value, undoManager } = options
  const ctx = undoManager.getContext()

  const feature = ctx.vectorSource.getFeatureById(featureId)
  if (!feature) return

  const before = feature.get(property)
  if (before === value) return // No change

  // Apply change to OL feature
  feature.set(property, value)

  // Record operation
  const op = propertyChangeOperation({ featureId, property, before, after: value })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueFeatureSync(featureId)
}

// Registry-based convenience function
export function setPropertyFromRegistry(
  featureId: string,
  property: string,
  value: unknown
): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) return false
  setPropertyWithUndo({ featureId, property, value, undoManager })
  return true
}
```

Export from `triggers/index.ts` and `lib/undo/index.ts`.

**Tests:** `src/renderer/src/lib/undo/triggers/propertyTrigger.test.ts`

- Setting property updates OL feature
- Operation is pushed to undo stack
- Undo restores previous value
- Backend sync is enqueued

### 1.4 Add batch property change support

For linked slopes (changing both at once), add a batch variant:

```typescript
export interface SetPropertiesOptions {
  featureId: string
  properties: Record<string, unknown>
  undoManager: UndoManager
}

export function setPropertiesWithUndo(options: SetPropertiesOptions): void
```

This creates a single undo entry for multiple property changes.

**Tests:**

- Batch change creates single undo entry
- Undo restores all properties atomically

## Phase 2: Selection State

### 2.1 Add selection state to project store

**File:** `src/renderer/src/stores/project.ts`

Add to state:

```typescript
selectedLayerId: string | null
```

Add actions:

```typescript
setSelectedLayerId: (id: string | null) => void
```

Update `clearProject()` to reset selection to null.

**Tests:** `src/renderer/src/stores/project.test.ts`

- Selection state updates correctly
- Selection cleared on project clear

### 2.2 Add selection to EditLayersPanel

**File:** `src/renderer/src/components/EditLayersPanel.tsx`

- Add click handler on layer row: `onClick={() => setSelectedLayerId(layer.id)}`
- Add visual highlight: `className={cn(..., selectedLayerId === layer.id && 'bg-accent')}`
- Clear selection when deleting selected layer

**Tests:** `src/renderer/src/components/EditLayersPanel.test.tsx`

- Click layer row updates selection
- Selected row has highlight styling
- Delete selected layer clears selection

### 2.3 Add map feature selection

**File:** `src/renderer/src/components/MapView.tsx`

The map already has a `Select` interaction (line 597-598). Wire it up:

```typescript
// On select change
select.on('select', (e) => {
  const selected = e.selected[0]
  if (selected) {
    const id = selected.getId() as string
    useProjectStore.getState().setSelectedLayerId(id)
  } else {
    useProjectStore.getState().setSelectedLayerId(null)
  }
})
```

Add Escape key handler:

```typescript
useEffect(() => {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      useProjectStore.getState().setSelectedLayerId(null)
      select.getFeatures().clear()
    }
  }
  document.addEventListener('keydown', handleKeyDown)
  return () => document.removeEventListener('keydown', handleKeyDown)
}, [])
```

Update style function to highlight selected feature:

```typescript
const selectedLayerId = useProjectStore.getState().selectedLayerId
const isSelected = feature.getId() === selectedLayerId
// Use brighter stroke or different color for selected
```

**Tests:** E2E tests for map selection (unit testing OL interactions is complex)

- Click feature selects it
- Escape clears selection
- Selected feature has distinct style

## Phase 3: Defaults State

### 3.1 Add berm defaults to store

**File:** `src/renderer/src/stores/project.ts`

Add to state:

```typescript
bermDefaults: {
  topWidth: number
  leftSlope: number
  rightSlope: number
}
```

Initial values: `{ topWidth: 5, leftSlope: 2, rightSlope: 2 }` (matches `DEFAULT_BERM_PROPERTIES`)

Add action:

```typescript
setBermDefault: (key: 'topWidth' | 'leftSlope' | 'rightSlope', value: number) => void
```

**Tests:**

- Defaults initialize correctly
- Defaults update correctly
- Defaults reset on clearProject

### 3.2 Apply defaults when creating features

**File:** `src/renderer/src/lib/undo/triggers/featureTrigger.ts`

In `createFeature()`, after calling `olFeatureToEditFeature()`:

```typescript
// Apply current defaults from store (for berms)
if (type === 'berm') {
  const defaults = useProjectStore.getState().bermDefaults
  olFeature.set('topWidth', defaults.topWidth)
  olFeature.set('leftSlope', defaults.leftSlope)
  olFeature.set('rightSlope', defaults.rightSlope)
}
```

Note: `olFeatureToEditFeature` still uses `DEFAULT_BERM_PROPERTIES` for the EditFeature, but we override on the OL feature which is source of truth.

**Tests:**

- New berm uses current defaults from store
- Changing defaults affects next created berm

## Phase 4: UI Components

### 4.1 Create NumberInput component

**File:** `src/renderer/src/components/properties/inputs/NumberInput.tsx`

Props:

```typescript
interface NumberInputProps {
  label: string
  value: number
  onChange: (value: number) => void
  onCommit?: () => void // Called on blur/Enter for undo batching
  suffix?: string
  min?: number
  step?: number
}
```

Behavior:

- Controlled input with local editing state
- Calls `onChange` on every change (for live preview)
- Calls `onCommit` on blur or Enter key (for undo recording)

**Tests:**

- Renders label, value, suffix
- onChange fires on input
- onCommit fires on blur
- onCommit fires on Enter

### 4.2 Create LinkedNumberInputs component

**File:** `src/renderer/src/components/properties/inputs/LinkedNumberInputs.tsx`

Props:

```typescript
interface LinkedNumberInputsProps {
  label: string
  leftLabel: string
  rightLabel: string
  leftValue: number
  rightValue: number
  onLeftChange: (value: number) => void
  onRightChange: (value: number) => void
  onCommit?: () => void
  suffix?: string
  linked: boolean
  onLinkToggle: () => void
}
```

When linked: single input that calls both `onLeftChange` and `onRightChange`.
When unlinked: two separate NumberInputs.

**Tests:**

- Linked mode: single input updates both values
- Unlinked mode: two separate inputs
- Link toggle switches between modes

### 4.3 Create ReadOnlyField component

**File:** `src/renderer/src/components/properties/ReadOnlyField.tsx`

Simple display for elevations (read-only for now).

## Phase 5: Berm Properties Editor

### 5.1 Create BermPropertiesEditor component

**File:** `src/renderer/src/components/properties/BermPropertiesEditor.tsx`

Props:

```typescript
interface BermPropertiesEditorProps {
  featureId: string | null // null = editing defaults
}
```

Implementation:

```typescript
function BermPropertiesEditor({ featureId }: BermPropertiesEditorProps) {
  const [slopesLinked, setSlopesLinked] = useState(true)

  // Read values from OL feature or defaults
  const values = useBermProperties(featureId)

  // Local editing state for live preview
  const [localValues, setLocalValues] = useState(values)
  useEffect(() => setLocalValues(values), [values])

  const handleCommit = (property: string, value: number) => {
    if (featureId) {
      // Edit existing feature with undo support
      setPropertyFromRegistry(featureId, property, value)
    } else {
      // Update defaults (no undo needed)
      useProjectStore.getState().setBermDefault(property, value)
    }
  }

  // For linked slopes, use setPropertiesFromRegistry for atomic undo
  const handleSlopeCommit = (value: number) => {
    if (featureId && slopesLinked) {
      setPropertiesFromRegistry(featureId, { leftSlope: value, rightSlope: value })
    }
    // ... handle unlinked case
  }

  return (
    <div>
      <NumberInput
        label="Top Width"
        value={localValues.topWidth}
        onChange={(v) => setLocalValues(prev => ({ ...prev, topWidth: v }))}
        onCommit={() => handleCommit('topWidth', localValues.topWidth)}
        suffix="m"
        min={0.1}
      />
      <LinkedNumberInputs
        label="Slope"
        leftLabel="Left Slope"
        rightLabel="Right Slope"
        leftValue={localValues.leftSlope}
        rightValue={localValues.rightSlope}
        onLeftChange={(v) => setLocalValues(prev => ({ ...prev, leftSlope: v }))}
        onRightChange={(v) => setLocalValues(prev => ({ ...prev, rightSlope: v }))}
        onCommit={handleSlopeCommit}
        suffix=":1"
        linked={slopesLinked}
        onLinkToggle={() => setSlopesLinked(!slopesLinked)}
      />
      {featureId && <ReadOnlyField label="Elevations" value={formatElevations(values.elevations)} />}
    </div>
  )
}
```

### 5.2 Create useBermProperties hook

**File:** `src/renderer/src/lib/properties/useBermProperties.ts`

```typescript
function useBermProperties(featureId: string | null) {
  const defaults = useProjectStore((s) => s.bermDefaults)

  // For defaults mode
  if (!featureId) {
    return { ...defaults, elevations: null }
  }

  // For feature mode, read from OL via registry
  const undoManager = getUndoManager()
  const vectorSource = undoManager?.getContext().vectorSource
  const feature = vectorSource?.getFeatureById(featureId)

  if (!feature) {
    return { ...defaults, elevations: null }
  }

  return {
    topWidth: feature.get('topWidth') as number,
    leftSlope: feature.get('leftSlope') as number,
    rightSlope: feature.get('rightSlope') as number,
    elevations: feature.get('elevations') as number[] | null,
  }
}
```

Note: This hook reads synchronously from OL. For reactivity when properties change externally (e.g., undo), the component can subscribe to undo changes or use a refresh key.

### 5.3 Create PropertiesPanel container

**File:** `src/renderer/src/components/PropertiesPanel.tsx`

```typescript
function PropertiesPanel() {
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId)
  const selectedLayerType = useProjectStore((s) =>
    selectedLayerId ? s.getLayerType(selectedLayerId) : null
  )
  const selectedLayerName = useProjectStore((s) =>
    selectedLayerId ? s.getLayerName(selectedLayerId) : null
  )

  // Determine header text
  const header = selectedLayerId
    ? `${selectedLayerType === 'berm' ? 'Berm' : 'Region'}: ${selectedLayerName}`
    : 'Defaults for new berms'

  return (
    <div className="p-3">
      <h3 className="text-sm font-medium mb-3">{header}</h3>

      {(!selectedLayerId || selectedLayerType === 'berm') && (
        <BermPropertiesEditor featureId={selectedLayerId} />
      )}

      {selectedLayerType === 'region' && (
        <p className="text-muted-foreground text-sm">
          Region property editing coming soon.
        </p>
      )}
    </div>
  )
}
```

**Tests:**

- No selection shows defaults editor
- Berm selection shows berm editor with feature values
- Region selection shows placeholder

### 5.4 Integrate PropertiesPanel into SettingsSidebar

**File:** `src/renderer/src/components/SettingsSidebar.tsx`

Add PropertiesPanel below EditLayersPanel in the "Edits" tab:

```typescript
<TabsContent value="edits" className="m-0 flex flex-col p-0">
  <div className="flex items-center justify-between border-b px-3 py-2">
    <h3 className="text-sm font-medium">Layers</h3>
  </div>
  <EditLayersPanel />

  <Separator />

  <div className="flex items-center justify-between border-b px-3 py-2">
    <h3 className="text-sm font-medium">Properties</h3>
  </div>
  <PropertiesPanel />
</TabsContent>
```

## Phase 6: Integration & Polish

### 6.1 Verify tile refresh on property change

The existing flow should work:

1. `setPropertyWithUndo` calls `syncQueue.enqueueFeatureSync(featureId)`
2. SyncQueue calls upsert API
3. API response updates `editVersion` via `store.setEditVersion()`
4. MapView's `useEffect` on `editVersion` calls `dataSource.refresh()`

Test manually: change topWidth -> verify tiles re-render with new berm shape.

### 6.2 Handle external property changes (undo from menu)

When user triggers undo via menu (not via the editor), the BermPropertiesEditor needs to refresh. Options:

a) Subscribe to undo manager changes and increment a refresh key
b) Use a polling interval (not ideal)
c) Have undo operations dispatch a custom event

Recommend (a): Add `useEffect` that subscribes to `subscribeToChanges()` and forces re-read.

### 6.3 E2E tests

**File:** `tests/e2e/property-editor.spec.ts`

- Draw berm -> select in panel -> change topWidth -> verify tile updates
- Change topWidth -> undo -> verify value reverts
- Set default slope to 3 -> draw new berm -> verify it has slope 3
- Select berm on map -> verify properties panel shows its values

## Checkpoints

After each phase:

1. `npm run test:run` - all tests pass
2. `npm run typecheck` - no type errors
3. Manual verification in dev mode

## File Structure Summary

```
src/renderer/src/
  components/
    PropertiesPanel.tsx              # Routes to correct editor based on selection
    properties/
      BermPropertiesEditor.tsx       # Berm-specific property editing
      inputs/
        NumberInput.tsx              # Labeled number input with commit callback
        LinkedNumberInputs.tsx       # Two inputs with link toggle
      ReadOnlyField.tsx              # Display-only field
    EditLayersPanel.tsx              # Add: selection on click, highlight
    SettingsSidebar.tsx              # Add: PropertiesPanel integration
  stores/
    project.ts                       # Add: selectedLayerId, bermDefaults
  lib/
    properties/
      useBermProperties.ts           # Read berm properties from OL or defaults
    undo/
      types.ts                       # Add: PropertyChangeState
      operations/
        propertyChange.ts            # NEW: property change operation
        index.ts                     # Export propertyChangeOperation
      triggers/
        propertyTrigger.ts           # NEW: setPropertyWithUndo trigger
        index.ts                     # Export property triggers
      index.ts                       # Export new operation and triggers
```
