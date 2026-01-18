# Undo/Redo System Specification

## Overview

This specification defines the undo/redo system for TerraEdit's edit operations. The system provides a unified undo stack that covers geometry modifications, feature lifecycle, and layer operations.

**Parent spec**: [Edit System Data Flow](./edit-persistence.md)

## Key Decisions

- **Unified undo stack**: All undoable operations share a single history. Undo always reverts the most recent action regardless of type.
- **Frontend-orchestrated**: The undo stack lives in the frontend (React/OpenLayers). The backend has no knowledge of undo history.
- **Backend sync on undo**: Unlike pure geometry edits, undoing feature creation/deletion requires backend sync to maintain persistence consistency.
- **No persistence**: Undo history resets on application restart.

## Scope

### Undoable Operations

| Operation             | Undo Behavior                     | Backend Sync Required |
| --------------------- | --------------------------------- | --------------------- |
| Vertex move (drag)    | Restore previous geometry         | Yes (upsert)          |
| Vertex insert         | Remove vertex                     | Yes (upsert)          |
| Vertex delete         | Restore vertex                    | Yes (upsert)          |
| Feature creation      | Remove feature from map + backend | Yes (remove)          |
| Feature deletion      | Restore feature to map + backend  | Yes (upsert)          |
| Layer reorder         | Restore previous order            | Yes (set_layer_order) |
| Layer rename          | Restore previous name             | Yes (rename_layer)    |
| Enable/disable toggle | Restore previous state            | Yes (upsert)          |

### Non-Undoable Operations

- Project open/close
- COG import
- Application settings

## Architecture

### Operation Abstraction

Each undoable operation is defined as an `UndoableOperation` that encapsulates:

- The state snapshot needed for undo/redo
- How to apply the undo (restore previous state)
- How to apply the redo (restore forward state)
- What backend sync is needed

```typescript
/**
 * Base interface for all undoable operations.
 * Each operation type implements this interface with its own state shape.
 */
interface UndoableOperation<TState = unknown> {
  /** Discriminator for type narrowing */
  readonly type: string

  /** State snapshot captured when the operation was performed */
  readonly state: TState

  /** Apply undo: restore to before state. Called synchronously. */
  undo(ctx: UndoContext): void

  /** Apply redo: restore to after state. Called synchronously. */
  redo(ctx: UndoContext): void

  /** Enqueue backend sync after undo. Called after undo(). */
  syncUndo(queue: SyncQueue): void

  /** Enqueue backend sync after redo. Called after redo(). */
  syncRedo(queue: SyncQueue): void
}

/**
 * Context provided to undo/redo operations for state mutations.
 */
interface UndoContext {
  vectorSource: VectorSource // OpenLayers feature source
  store: ProjectStore // Zustand store
}
```

### Adding New Operations

To add a new undoable operation:

1. Define a state interface capturing before/after snapshots
2. Implement `UndoableOperation<TState>`
3. Register with the UndoManager (type discriminator)
4. Call `undoManager.push(operation)` when the action occurs

Example skeleton for a hypothetical "change blend distance" operation:

```typescript
interface BlendDistanceState {
  featureId: string
  before: number
  after: number
}

const blendDistanceOperation = (
  state: BlendDistanceState
): UndoableOperation<BlendDistanceState> => ({
  type: 'blend_distance',
  state,

  undo(ctx) {
    const feature = ctx.vectorSource.getFeatureById(state.featureId)
    feature.set('blend_distance', state.before)
  },

  redo(ctx) {
    const feature = ctx.vectorSource.getFeatureById(state.featureId)
    feature.set('blend_distance', state.after)
  },

  syncUndo(queue) {
    queue.enqueueFeatureSync(state.featureId)
  },

  syncRedo(queue) {
    queue.enqueueFeatureSync(state.featureId)
  },
})
```

### Built-in Operations

#### GeometryOperation

```typescript
interface GeometryState {
  featureId: string
  before: Geometry // Cloned OpenLayers Geometry
  after: Geometry
}

const geometryOperation = (state: GeometryState): UndoableOperation<GeometryState> => ({
  type: 'geometry',
  state,

  undo(ctx) {
    const feature = ctx.vectorSource.getFeatureById(state.featureId)
    feature.setGeometry(state.before.clone())
  },

  redo(ctx) {
    const feature = ctx.vectorSource.getFeatureById(state.featureId)
    feature.setGeometry(state.after.clone())
  },

  syncUndo(queue) {
    queue.enqueueFeatureSync(state.featureId)
  },
  syncRedo(queue) {
    queue.enqueueFeatureSync(state.featureId)
  },
})
```

#### FeatureCreateOperation

```typescript
interface FeatureCreateState {
  feature: EditFeature // Full snapshot for restoration
  layerName: string
  insertIndex: number // Position in layer_order
}

const featureCreateOperation = (
  state: FeatureCreateState
): UndoableOperation<FeatureCreateState> => ({
  type: 'feature_create',
  state,

  undo(ctx) {
    const featureId = state.feature.properties.id
    const feature = ctx.vectorSource.getFeatureById(featureId)
    ctx.vectorSource.removeFeature(feature)
    ctx.store.removeLayer(featureId)
  },

  redo(ctx) {
    const olFeature = convertToOLFeature(state.feature)
    ctx.vectorSource.addFeature(olFeature)
    ctx.store.insertLayer(state.feature.properties.id, state.layerName, state.insertIndex)
  },

  syncUndo(queue) {
    queue.enqueueRemove(state.feature.properties.id)
  },
  syncRedo(queue) {
    queue.enqueueFeatureSync(state.feature.properties.id)
    queue.enqueueLayerOrder()
  },
})
```

#### FeatureDeleteOperation

```typescript
interface FeatureDeleteState {
  feature: EditFeature // Full snapshot for restoration
  layerName: string
  previousIndex: number // Position before deletion
}

const featureDeleteOperation = (
  state: FeatureDeleteState
): UndoableOperation<FeatureDeleteState> => ({
  type: 'feature_delete',
  state,

  undo(ctx) {
    const olFeature = convertToOLFeature(state.feature)
    ctx.vectorSource.addFeature(olFeature)
    ctx.store.insertLayer(state.feature.properties.id, state.layerName, state.previousIndex)
  },

  redo(ctx) {
    const featureId = state.feature.properties.id
    const feature = ctx.vectorSource.getFeatureById(featureId)
    ctx.vectorSource.removeFeature(feature)
    ctx.store.removeLayer(featureId)
  },

  syncUndo(queue) {
    queue.enqueueFeatureSync(state.feature.properties.id)
    queue.enqueueLayerOrder()
  },
  syncRedo(queue) {
    queue.enqueueRemove(state.feature.properties.id)
  },
})
```

#### ReorderOperation

```typescript
interface ReorderState {
  before: string[]
  after: string[]
}

const reorderOperation = (state: ReorderState): UndoableOperation<ReorderState> => ({
  type: 'reorder',
  state,

  undo(ctx) {
    ctx.store.setLayerOrder(state.before)
  },
  redo(ctx) {
    ctx.store.setLayerOrder(state.after)
  },

  syncUndo(queue) {
    queue.enqueueLayerOrder()
  },
  syncRedo(queue) {
    queue.enqueueLayerOrder()
  },
})
```

#### RenameOperation

```typescript
interface RenameState {
  featureId: string
  before: string
  after: string
}

const renameOperation = (state: RenameState): UndoableOperation<RenameState> => ({
  type: 'rename',
  state,

  undo(ctx) {
    ctx.store.renameLayer(state.featureId, state.before)
  },
  redo(ctx) {
    ctx.store.renameLayer(state.featureId, state.after)
  },

  syncUndo(queue) {
    queue.enqueueRename(state.featureId, state.before)
  },
  syncRedo(queue) {
    queue.enqueueRename(state.featureId, state.after)
  },
})
```

#### ToggleEnabledOperation

```typescript
interface ToggleEnabledState {
  featureId: string
  before: boolean
  after: boolean
}

const toggleEnabledOperation = (
  state: ToggleEnabledState
): UndoableOperation<ToggleEnabledState> => ({
  type: 'toggle_enabled',
  state,

  undo(ctx) {
    const feature = ctx.vectorSource.getFeatureById(state.featureId)
    feature.set('enabled', state.before)
  },

  redo(ctx) {
    const feature = ctx.vectorSource.getFeatureById(state.featureId)
    feature.set('enabled', state.after)
  },

  syncUndo(queue) {
    queue.enqueueFeatureSync(state.featureId)
  },
  syncRedo(queue) {
    queue.enqueueFeatureSync(state.featureId)
  },
})
```

### UndoManager Implementation

The UndoManager holds stacks of operations and delegates to them:

```typescript
class UndoManager {
  private undoStack: UndoableOperation[] = []
  private redoStack: UndoableOperation[] = []
  private ctx: UndoContext
  private syncQueue: SyncQueue
  private isApplying = false // Re-entrancy guard

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  push(operation: UndoableOperation): void {
    if (this.isApplying) return // Ignore during undo/redo

    this.undoStack.push(operation)
    if (this.undoStack.length > MAX_STACK_SIZE) {
      this.undoStack.shift()
    }
    this.redoStack = [] // Clear redo on new action
  }

  undo(): void {
    const op = this.undoStack.pop()
    if (!op) return

    this.isApplying = true
    try {
      op.undo(this.ctx)
      op.syncUndo(this.syncQueue)
      this.redoStack.push(op)
    } finally {
      this.isApplying = false
    }
  }

  redo(): void {
    const op = this.redoStack.pop()
    if (!op) return

    this.isApplying = true
    try {
      op.redo(this.ctx)
      op.syncRedo(this.syncQueue)
      this.undoStack.push(op)
    } finally {
      this.isApplying = false
    }
  }

  clear(): void {
    this.undoStack = []
    this.redoStack = []
  }
}
```

## Backend Sync Queue

The sync queue decouples UI responsiveness from backend persistence. All backend mutations flow through a single queue that ensures ordering and coalesces redundant operations.

### Design

```typescript
interface SyncQueue {
  // Enqueue operations (called by undo/redo and edit operations)
  enqueueFeatureSync(featureId: string): void
  enqueueRemove(featureId: string): void
  enqueueLayerOrder(): void // No argument - reads from Zustand at execution time
  enqueueRename(featureId: string, name: string): void

  // Lifecycle
  flush(): Promise<void> // Process all pending, used in tests
  clear(): void // Cancel pending, called on project close
}
```

### Coalescing Rules

- **Per-feature state**: Only the latest desired state matters. If a feature is modified, then deleted, then restored via undo, the queue keeps only the final state (present + current geometry).
- **Layer order**: Multiple `enqueueLayerOrder()` calls coalesce to one. The actual order is read from Zustand at execution time, ensuring consistency with any feature adds/removes that executed first.
- **Renames**: Only the latest name per feature is sent.

### Execution

- Operations execute serially (one at a time) to maintain ordering guarantees.
- Backend responses update `edit_version` for tile cache busting.
- Serial execution ensures responses arrive in order; no stale response handling needed.

### Project Close

When a project closes:

1. Call `syncQueue.clear()` to cancel pending operations.
2. Do not wait for in-flight requests to complete.
3. Pending operations are lost (acceptable: next project open will load persisted state).

### Backend Payload Derivation

For `enqueueFeatureSync`, the actual `EditFeature` payload is serialized from the current OpenLayers feature at execution time, not at enqueue time. This ensures the backend always receives the latest state, even if multiple operations were coalesced.

## Recording Operations

Operations are recorded by calling `undoManager.push()` with a constructed operation.

### Geometry Modifications

The custom modify interaction captures geometry before/after:

```typescript
// In custom ModifyFeature interaction
onModifyStart(feature) {
  this.beforeGeometry = feature.getGeometry().clone()
}

onModifyEnd(feature) {
  const op = geometryOperation({
    featureId: feature.getId(),
    before: this.beforeGeometry,
    after: feature.getGeometry().clone(),
  })
  undoManager.push(op)
  syncQueue.enqueueFeatureSync(feature.getId())
}
```

### Feature Creation

```typescript
function createFeature(type: 'berm' | 'region', geometry: Geometry) {
  const feature = buildNewFeature(type, geometry)
  const layerName = generateDefaultName(type)

  // 1. Add to OpenLayers
  vectorSource.addFeature(feature)

  // 2. Add to Zustand
  const index = store.addLayer(feature.properties.id, layerName)

  // 3. Record operation
  const op = featureCreateOperation({
    feature: serializeFeature(feature),
    layerName,
    insertIndex: index,
  })
  undoManager.push(op)

  // 4. Sync to backend
  syncQueue.enqueueFeatureSync(feature.properties.id)
  syncQueue.enqueueLayerOrder()
}
```

### Feature Deletion

```typescript
function deleteFeature(featureId: string) {
  // 1. Capture state for undo
  const feature = vectorSource.getFeatureById(featureId)
  const featureSnapshot = serializeFeature(feature)
  const layerName = store.getLayerName(featureId)
  const index = store.getLayerIndex(featureId)

  // 2. Remove from OpenLayers
  vectorSource.removeFeature(feature)

  // 3. Remove from Zustand
  store.removeLayer(featureId)

  // 4. Record operation
  const op = featureDeleteOperation({
    feature: featureSnapshot,
    layerName,
    previousIndex: index,
  })
  undoManager.push(op)

  // 5. Sync to backend
  syncQueue.enqueueRemove(featureId)
}
```

## Error Handling

### Backend Sync Failures

If backend sync fails during undo/redo:

1. **Do not revert the UI change** - the user initiated undo, honor their intent
2. **Log the error** - for debugging
3. **Show non-blocking notification** - "Failed to sync, will retry"
4. **Queue for retry** - attempt sync on next stable point

Rationale: In a local desktop app, transient failures are rare. Prioritize UX responsiveness over strict consistency. The next successful sync will reconcile state.

### Undo Stack Corruption

If the undo stack references a feature that no longer exists (should not happen in normal operation):

1. **Skip the entry** - remove from stack
2. **Log warning** - indicates a bug
3. **Continue to next entry** - best-effort undo

### Undo Before Initial Sync Completes

If the user creates a feature and immediately undoes before the initial `upsert` reaches the backend:

1. The undo removes the feature from UI immediately.
2. The sync queue coalesces: the pending `upsert` is replaced by a `remove`.
3. Backend receives `removeEdit` for an unknown id and returns 404.
4. **Treat 404 on remove as success** - the feature doesn't exist, which is the desired state.

This avoids complex "pending create" tracking. The backend simply needs to accept that removing a non-existent edit is a no-op.

## Interaction with OpenLayers Selection

Undo/redo should preserve selection state when possible:

- **Geometry undo**: Feature remains selected
- **Feature create undo**: Selection cleared (feature removed)
- **Feature delete undo**: Restored feature becomes selected
- **Reorder/rename/toggle**: Selection unchanged

## Keyboard Shortcuts

| Shortcut             | Action |
| -------------------- | ------ |
| Ctrl+Z (Cmd+Z)       | Undo   |
| Ctrl+Y (Cmd+Shift+Z) | Redo   |

Shortcuts are handled at the application level (Electron menu + renderer listener), not by OpenLayers interactions.

## Stack Size Limits

To prevent unbounded memory growth:

- **Maximum stack size**: 100 entries (configurable via `MAX_STACK_SIZE`)
- **Eviction policy**: Drop oldest entries when limit reached
- **Memory consideration**: Feature snapshots for create/delete can be large; geometry-only entries are smaller

Stack size enforcement is handled in `UndoManager.push()` (see UndoManager Implementation above).

## Testing Requirements

### Unit Tests

- Each operation's `undo()` correctly restores previous state
- Each operation's `redo()` correctly restores forward state
- Each operation's `syncUndo()`/`syncRedo()` enqueues correct backend calls
- `canUndo`/`canRedo` reflect stack state accurately
- Stack size limit enforced
- Redo stack cleared on new action
- Re-entrancy guard prevents recording during undo/redo

### Integration Tests

- Geometry undo → backend receives correct geometry
- Feature create undo → backend receives remove call
- Feature delete undo → backend receives upsert + correct layer order
- Reorder undo → backend receives previous order
- Rapid undo/redo sequences don't corrupt state
- Undo after backend sync failure still updates UI

### E2E Tests

- Create feature → Ctrl+Z → feature removed from map
- Delete feature → Ctrl+Z → feature restored at correct position
- Drag vertex → Ctrl+Z → vertex returns to original position
- Rename layer → Ctrl+Z → original name restored
- Reorder layers → Ctrl+Z → original order restored

## Open Questions

- Should batch operations (e.g., delete multiple selected features) be a single undo entry or multiple?
- Should there be a "transaction" API for grouping multiple changes into one undo entry?
- What happens if the user triggers undo while a backend sync is in flight?

## File Structure

```
src/renderer/src/lib/
├── undo/                          # Undo system
│   ├── index.ts                   # Public exports
│   ├── types.ts                   # UndoableOperation, UndoContext, SyncQueue interfaces
│   ├── UndoManager.ts             # Stack management, push/undo/redo
│   ├── SyncQueue.ts               # Backend sync queue with coalescing
│   ├── operations/                # Operation implementations
│   │   ├── index.ts
│   │   ├── geometry.ts
│   │   ├── featureCreate.ts
│   │   ├── featureDelete.ts
│   │   ├── reorder.ts
│   │   ├── rename.ts
│   │   └── toggleEnabled.ts
│   └── triggers/                  # Event listeners that push operations
│       ├── index.ts
│       ├── geometryTrigger.ts     # Listens to ModifyFeature interaction
│       ├── featureTrigger.ts      # createFeature(), deleteFeature()
│       └── layerTrigger.ts        # reorderLayers(), renameLayer(), toggleEnabled()
│
└── interactions/                  # OpenLayers interactions (no undo knowledge)
    ├── ModifyFeature.ts           # Emits modifystart/modifyend with geometry snapshots
    └── ...
```

**Deprecates:**

- `lib/interactions/UndoRedo.ts` - geometry-only stack, replaced by `lib/undo/UndoManager.ts`
- `lib/interactions/ModifyWithUndo.ts` - replaced by `ModifyFeature.ts` + trigger
- `lib/edits/sync.ts` - per-feature debouncing, replaced by `lib/undo/SyncQueue.ts`

### Layer Separation

```
┌─────────────────────────────────────────────────────────────┐
│  OpenLayers Interactions (lib/interactions/)                │
│  - Pure OL event handling                                   │
│  - Emits: modifystart, modifyend                            │
│  - No knowledge of undo system                              │
└─────────────────────────────────────────────────────────────┘
                            │
                            │ events
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  Undo Triggers (lib/undo/triggers/)                         │
│  - Listens to OL/UI events                                  │
│  - Captures before/after state                              │
│  - Pushes operations to UndoManager                         │
└─────────────────────────────────────────────────────────────┘
                            │
                            │ push(operation)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  Undo Core (lib/undo/)                                      │
│  - UndoManager, SyncQueue, Operations                       │
└─────────────────────────────────────────────────────────────┘
```

### ModifyFeature Interaction

The `ModifyFeature` interaction emits events but has no undo knowledge:

```typescript
interface ModifyStartEvent {
  feature: Feature<Geometry>
  geometry: Geometry // Cloned at emission time
}

interface ModifyEndEvent {
  feature: Feature<Geometry>
  beforeGeometry: Geometry // Cloned, captured at modifystart
  afterGeometry: Geometry // Cloned at emission time
}
```

**Cloning rule**: The interaction clones geometries at the boundary (when emitting events). Triggers store them directly without re-cloning.

### Triggers

**Geometry trigger** (`lib/undo/triggers/geometryTrigger.ts`):

- Listens to `ModifyFeature` interaction events
- On `modifyend`: pushes `geometryOperation` to UndoManager

**Feature lifecycle triggers** (`lib/undo/triggers/featureTrigger.ts`):

- React-level functions called by UI actions (not OL interactions)
- `createFeature()`: adds to OL + Zustand, pushes `featureCreateOperation`
- `deleteFeature()`: removes from OL + Zustand, pushes `featureDeleteOperation`

**Layer triggers** (`lib/undo/triggers/layerTrigger.ts`):

- React-level functions for layer operations
- `reorderLayers()`, `renameLayer()`, `toggleEnabled()`

### Suppressing Recording During Undo/Redo

When `UndoManager.undo()` or `redo()` calls `setGeometry()`, the ModifyFeature interaction may fire events. Triggers must check `undoManager.isApplying` before pushing:

```typescript
// In geometryTrigger.ts
modifyFeature.on('modifyend', (e) => {
  if (undoManager.isApplying) return  // Suppress during undo/redo

  const op = geometryOperation({
    featureId: e.feature.getId(),
    before: e.beforeGeometry,
    after: e.afterGeometry,
  })
  undoManager.push(op)
  syncQueue.enqueueFeatureSync(e.feature.getId())
})
lib/interactions/ModifyWithUndo.ts
    │
    │ imports
    ▼
lib/undo/
    ├── UndoManager.ts   (to push operations)
    └── operations/geometry.ts (to create geometry operations)
```

## Migration Notes

This spec supersedes the "Frontend Undo/Redo System" section in `edit-persistence.md`. That section should be replaced with a reference to this document.

Key changes from the original design:

1. **Expanded scope**: Originally geometry-only, now covers all edit operations
2. **Backend sync on undo**: Originally "no backend round-trip", now required for feature lifecycle operations
3. **Unified stack**: Originally implied geometry-only stack, now explicitly unified
4. **Synchronous undo with background sync**: UI updates are instant; backend sync is fire-and-forget via SyncQueue
5. **Operation abstraction**: Each undoable action is encapsulated as an `UndoableOperation` with its own undo/redo/sync logic, making it easy to add new operation types
