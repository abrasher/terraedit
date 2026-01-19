# Plan: Dead Code Cleanup After Edit System Refactors

## Background

Two major refactors were completed:

- `docs/specs/edit-persistence.md` - Edit system data flow
- `docs/specs/edit-undo-redo.md` - Unified undo/redo system
- `docs/plans/2026-01-18-edit-sync-alignment.md` - Alignment implementation

These refactors introduced:

- `lib/undo/UndoManager.ts` replacing `lib/interactions/UndoRedo.ts`
- `lib/undo/SyncQueue.ts` replacing per-feature debouncing in `lib/edits/sync.ts`
- `lib/undo/undoManagerRegistry.ts` replacing `lib/interactions/undoRedoRegistry.ts`
- OpenLayers as source of truth (not Zustand `editsById`)

Significant dead code remains from the old architecture.

---

## Summary

| Category                            | Estimated Lines Removed |
| ----------------------------------- | ----------------------- |
| Delete deprecated interaction files | ~624                    |
| Trim `sync.ts` dead functions       | ~170                    |
| Trim `sync.test.ts` dead tests      | ~115                    |
| Remove deprecated store hooks       | ~52                     |
| Remove deprecated convert helper    | ~25                     |
| Delete skipped test block           | ~75                     |
| Update barrel exports               | ~8                      |
| **Total**                           | **~1,070**              |

---

## Implementation Checklist

### Step 1: Delete Deprecated Interaction Files

These files are explicitly deprecated per `docs/specs/edit-undo-redo.md` lines 639-643.

**Verification**: No imports found outside the files themselves and their tests.

- [ ] Delete `src/renderer/src/lib/interactions/UndoRedo.ts`
- [ ] Delete `src/renderer/src/lib/interactions/UndoRedo.test.ts`
- [ ] Delete `src/renderer/src/lib/interactions/ModifyWithUndo.ts`
- [ ] Delete `src/renderer/src/lib/interactions/undoRedoRegistry.ts`

---

### Step 2: Update Interactions Barrel Export

The barrel file exports the deleted modules.

**File**: `src/renderer/src/lib/interactions/index.ts`

- [ ] Replace entire contents with:

```typescript
/**
 * Custom OpenLayers interactions for TerraEdit.
 */

export { ModifyFeature, createModifyFeature, type ModifyFeatureOptions } from './ModifyFeature'
```

---

### Step 3: Update ModifyFeature Comments

Remove references to deleted files.

**File**: `src/renderer/src/lib/interactions/ModifyFeature.ts`

- [ ] Line 10: Remove reference to `ModifyWithUndo.ts`
- [ ] Line 200: Update comment that references `createModifyWithUndo`

---

### Step 4: Clean Up `sync.ts`

The new `SyncQueue` calls `window.api.*` directly. These functions are unused:

**File**: `src/renderer/src/lib/edits/sync.ts`

**Keep only**:

- `EditsSnapshot` type (lines 15-20)
- `getEditsSnapshot()` function (lines 183-185)

**Remove**:

- [ ] Lines 22-27: `syncTimers` map and `SYNC_DEBOUNCE_MS` constant
- [ ] Lines 28-67: `scheduleFeatureSync()` function
- [ ] Lines 69-93: `syncFeatureImmediately()` function
- [ ] Lines 95-104: `cancelFeatureSync()` function
- [ ] Lines 106-114: `cancelAllPendingSyncs()` function
- [ ] Lines 116-121: `hasPendingSyncs()` function
- [ ] Lines 123-133: `upsertFeatureToBackend()` internal function
- [ ] Lines 135-144: `removeFeatureFromBackend()` function
- [ ] Lines 146-155: `setLayerOrderOnBackend()` function
- [ ] Lines 157-166: `renameLayerOnBackend()` function
- [ ] Lines 168-177: `clearEditsOnBackend()` function
- [ ] Lines 187-198: `syncEditsToBackend()` deprecated stub
- [ ] Update header comment to reflect simplified purpose

---

### Step 5: Clean Up `sync.test.ts`

Remove tests for deleted functions.

**File**: `src/renderer/src/lib/edits/sync.test.ts`

- [ ] Remove imports for deleted functions (lines 12-16)
- [ ] Remove `afterEach` cleanup that uses `cancelAllPendingSyncs` (line 55)
- [ ] Remove `describe('scheduleFeatureSync', ...)` block (lines 86-130)
- [ ] Remove `describe('syncFeatureImmediately', ...)` block (lines 132-165)
- [ ] Remove `describe('cancelFeatureSync', ...)` block (lines 167-181)
- [ ] Remove `describe('cancelAllPendingSyncs', ...)` block (lines 183-198)
- [ ] Remove `describe('removeFeatureFromBackend', ...)` block (lines 212-222)
- [ ] Remove `describe('setLayerOrderOnBackend', ...)` block (lines 224-234)
- [ ] Remove `describe('renameLayerOnBackend', ...)` block (lines 236-246)
- [ ] Remove `describe('clearEditsOnBackend', ...)` block (lines 248-259)
- [ ] Keep `describe('getEditsSnapshot', ...)` block (lines 200-210)
- [ ] Update mock setup to only include what's needed

---

### Step 6: Remove Deprecated Store Hooks

These hooks are no-op stubs that warn on use. No code imports them.

**File**: `src/renderer/src/stores/project.ts`

- [ ] Remove `useUndo()` (lines 380-387)
- [ ] Remove `useRedo()` (lines 389-396)
- [ ] Remove `useCanUndo()` (lines 398-405)
- [ ] Remove `useCanRedo()` (lines 407-414)
- [ ] Remove `useUndoWithSync()` (lines 416-423)
- [ ] Remove `useRedoWithSync()` (lines 425-432)
- [ ] Remove the "Legacy Exports" section comment (line 375-378) if nothing remains

---

### Step 7: Remove Unused Store Action `setLayersFromSnapshot`

This action is defined but never called (MapView uses `applyEditsSnapshot` instead).

**File**: `src/renderer/src/stores/project.ts`

- [ ] Remove from interface (line 93)
- [ ] Remove from action exclusion type (line 132)
- [ ] Remove implementation (lines 240-248)

---

### Step 8: Remove Deprecated Convert Helper

`extractEditFeatureFromOl` is marked deprecated and unused (replaced by `editFeatureFromOlFeature`).

**File**: `src/renderer/src/lib/edits/convert.ts`

- [ ] Remove `extractEditFeatureFromOl()` function (lines 139-168)

**File**: `src/renderer/src/lib/edits/convert.test.ts`

- [ ] Remove `describe('extractEditFeatureFromOl', ...)` block (lines 243-291)
- [ ] Remove import of `extractEditFeatureFromOl` (line 16)

---

### Step 9: Remove Duplicate `ProjectLayer` Type

`ProjectLayer` is defined in `types.ts` and re-exported from `project.ts`, but never used.

**File**: `src/renderer/src/lib/edits/types.ts`

- [ ] Remove `ProjectLayer` interface (lines 57-62)

**File**: `src/renderer/src/stores/project.ts`

- [ ] Remove `export type { UILayer as ProjectLayer }` (line 378)

---

### Step 10: Delete Skipped Zundo-Era Tests

The `describe.skip('Color Ramp State', ...)` block references the old Zundo architecture.

**File**: `src/renderer/src/stores/project.test.ts`

- [ ] Delete `describe.skip('Color Ramp State', ...)` block (lines 86-160+)
- [ ] Update stale comments at lines 86-89 if any remain

---

### Step 11: Verification

Run these commands to verify nothing is broken:

- [ ] `npm run typecheck` - TypeScript compiles
- [ ] `npm test -- --run` - All tests pass
- [ ] `npm run lint` - No linting errors
- [ ] Manual smoke test:
  - [ ] Open project, loads snapshot correctly
  - [ ] Create berm feature
  - [ ] Move vertex, confirm tile updates
  - [ ] Reorder layers, confirm persistence
  - [ ] Rename layer
  - [ ] Toggle enabled
  - [ ] Cmd+Z / Cmd+Shift+Z work correctly
  - [ ] Restart app, confirm all changes persisted

---

## Files Modified Summary

### Deleted (4 files)

- `src/renderer/src/lib/interactions/UndoRedo.ts`
- `src/renderer/src/lib/interactions/UndoRedo.test.ts`
- `src/renderer/src/lib/interactions/ModifyWithUndo.ts`
- `src/renderer/src/lib/interactions/undoRedoRegistry.ts`

### Major Cleanup (3 files)

- `src/renderer/src/lib/edits/sync.ts` - Reduced to ~25 lines
- `src/renderer/src/lib/edits/sync.test.ts` - Reduced to ~50 lines
- `src/renderer/src/stores/project.ts` - Remove ~60 lines

### Minor Cleanup (4 files)

- `src/renderer/src/lib/interactions/index.ts` - Simplified exports
- `src/renderer/src/lib/interactions/ModifyFeature.ts` - Update comments
- `src/renderer/src/lib/edits/convert.ts` - Remove deprecated function
- `src/renderer/src/lib/edits/convert.test.ts` - Remove deprecated tests
- `src/renderer/src/lib/edits/types.ts` - Remove unused type
- `src/renderer/src/stores/project.test.ts` - Remove skipped tests

---

## Risks

- **Low risk**: All deletions are verified to have no inbound imports
- **Mitigation**: Run full test suite after each step
- **Rollback**: Git makes it easy to restore if needed

---

## Notes

- The `EditsSnapshot` type is duplicated between `src/types/api.ts` and `src/renderer/src/lib/edits/sync.ts`. Consider consolidating to the shared type in a future cleanup.
- After this cleanup, the `lib/interactions/` directory will only contain `ModifyFeature.ts` and `index.ts`.
