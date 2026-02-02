# Behavior Checklist (Unit Test Rewrite)

This is the source of truth for what our rewritten unit tests must protect.

Notes:

- Legacy paths below are the original `src/**` test locations.
- The legacy files now live at `test-legacy/<legacy path>`.

Rules:

- Describe behavior in terms of inputs/outputs and observable side effects.
- Avoid implementation details (no "calls setState" unless that is the behavior).
- Prefer small, focused unit behaviors. If OpenLayers is required, use `tests/ol/**`.

## Template

Copy/paste this block for each behavior:

```md
### <Behavior name>

- Legacy: <path or N/A>
- New: <path or TBD>
- Acceptance:
  - [ ] <assertion 1>
  - [ ] <assertion 2>
```

## Rewritten (New Tests Exist)

### API fetcher builds requests and surfaces errors

- Legacy: `src/renderer/src/lib/api/fetcher.test.ts`
- New: `tests/renderer/lib/api/fetcher.test.ts`
- Acceptance:
  - [ ] JSON string bodies set `Content-Type: application/json`
  - [ ] 204 responses return `{ data: undefined, status: 204 }`
  - [ ] Non-2xx JSON responses throw `HttpError` with `status`, `message`, and parsed `body`
  - [ ] Non-2xx text responses throw `HttpError` with `status`, `message`, and string `body`
  - [ ] Missing backend URL throws a clear "Backend not available" error

### fetchOkWithRetry retries and fails with a clear error

- Legacy: `src/renderer/src/lib/fetch-utils.test.ts`
- New: `tests/main/lib/fetch-utils.test.ts`
- Acceptance:
  - [ ] Returns the first ok (2xx) response without extra attempts
  - [ ] Retries up to `attempts` times and throws after the last failure
  - [ ] Error message includes URL + attempt count + HTTP status/statusText when available

### makeViewResolutions extends zoom levels safely

- Legacy: `src/renderer/src/lib/zoom-resolutions.test.ts`
- New: `tests/main/lib/zoom-resolutions.test.ts`
- Acceptance:
  - [ ] Returns `[]` for empty/invalid inputs
  - [ ] Appends extra levels by halving from the smallest native resolution
  - [ ] Floors `extraLevels` and clamps negative values to 0

### UndoManager stack semantics (push/undo/redo)

- Legacy: `src/renderer/src/lib/undo/UndoManager.test.ts`
- New: `tests/main/undo/UndoManager.test.ts`
- Acceptance:
  - [ ] `push()` increases undo depth, clears redo depth, and notifies subscribers
  - [ ] `undo()` calls op `undo(ctx)` + `syncUndo(syncQueue)` and updates `canUndo/canRedo`
  - [ ] `redo()` calls op `redo(ctx)` + `syncRedo(syncQueue)` and updates `canUndo/canRedo`
  - [ ] Re-entrancy guard: nested `push()` during undo/redo is ignored
  - [ ] Stack size is capped (oldest ops are evicted)

### OpenLayers feature id semantics (integration)

- Legacy: N/A
- New: `tests/ol/featureIdSemantics.test.ts`
- Acceptance:
  - [ ] `VectorSource.getFeatureById(id)` only works with `feature.setId(id)`
  - [ ] Setting `feature.set('id', id)` does not register an OL feature id

## Not Rewritten Yet (Placeholders)

### Backend binary path + dev existence checks

- Legacy: `src/main/backendBinary.test.ts`
- New: `tests/main/backendBinary.test.ts`
- Acceptance:
  - [x] Computes the dev backend binary path from repo root (platform-aware)
  - [x] In dev mode, checks the binary exists and surfaces fs failures
  - [x] In production mode, skips the dev existence check

### Dialog IPC handlers return selected paths or null

- Legacy: `src/main/dialog.test.ts`
- New: `tests/main/dialog.test.ts`
- Acceptance:
  - [x] Open-file returns the first selected path, or `null` on cancel
  - [x] Open-directory uses `properties: ['openDirectory']` and returns first path or `null`
  - [x] Save dialog returns `filePath`, or `null` on cancel

### Rust backend dev watcher tracks the right files

- Legacy: `src/main/watchRustBackendBinary.test.ts`
- New: `tests/main/watchRustBackendBinary.test.ts`
- Acceptance:
  - [x] Binary name is platform-aware (`.exe` on win32)
  - [x] Binary path points at `rust-backend/target/debug/<binary>`
  - [x] In Electron-Vite dev, the plugin watches both the dir and the binary

### E2E helper config and fixtures are deterministic

- Legacy: `src/test/e2e-helpers.test.ts`
- New: `tests/main/e2e-helpers.test.ts`
- Acceptance:
  - [x] Config merges overrides onto stable defaults
  - [x] Launch options include `--test-mode` and `TERRAEDIT_TEST_MODE` when enabled
  - [x] Test fixtures copy project files and cleanup removes the temp directory

### Project store state management

- Legacy: `src/renderer/src/stores/project.test.ts`
- New: `tests/renderer/stores/project.test.ts`
- Acceptance:
  - [x] selectedLayerId initializes to null, updates correctly, and clears on clearProject
  - [x] bermDefaults initializes with topWidth=5, leftSlope=2, rightSlope=2, updates via setBermDefault, and resets on clearProject
  - [x] channelDefaults initializes with width=20, mode='cut', updates via setChannelDefault, and resets on clearProject
  - [x] setLayerOrder reorders layers correctly and logs errors/warnings for unknown or dropped IDs

### Generated API surface is stable

- Legacy: `src/renderer/src/lib/api/generated.test.ts`
- New: Dropped (trivial export check - not valuable)
- Acceptance:
  - [ ] Generated client exports expected functions/types for the app to compile
  - [ ] Generated hooks/clients do not require runtime environment to import
- Rationale: This test only checked that exports exist. The TypeScript compiler already enforces this at build time.

### Channel sampling uses correct geometry and units

- Legacy: `src/renderer/src/lib/edits/channelSampling.test.ts`
- New: `tests/renderer/lib/edits/channelSampling.test.ts`
- Acceptance:
  - [x] Calls sampling endpoint for both start and end cross-sections with correct parameters
  - [x] Uses default sampleInterval of 1 when not provided
  - [x] Sets feature properties (mode, cross-sections) after successful sampling
  - [x] Propagates sampling errors

### Edit conversion produces correct GeoJSON payloads (OL integration)

- Legacy: `src/renderer/src/lib/edits/convert.test.ts`
- New: `tests/ol/lib/edits/convert.test.ts`
- Acceptance:
  - [x] Converts OL features to EditFeature with UUID generation for new features
  - [x] Preserves existing properties when provided (for updates)
  - [x] Converts EditFeature back to OL Feature with property copying and setId()
  - [x] Extracts EditFeature from OL Feature with validation of required properties
  - [x] Throws clear errors for missing geometry/properties

### Edit sync requests target the right endpoints

- Legacy: `src/renderer/src/lib/edits/sync.test.ts`
- New: `tests/renderer/lib/edits/sync.test.ts`
- Acceptance:
  - [x] getEditsSnapshot returns snapshot data from backend API
  - [x] Backend errors propagate to caller

### ModifyFeature interaction wrapper

- Legacy: `src/renderer/src/lib/interactions/ModifyFeature.test.ts`
- New: `tests/ol/lib/interactions/ModifyFeature.test.ts`
- Acceptance:
  - [x] Constructor accepts source option (creates underlying OL Modify interaction)
  - [x] Constructor accepts features option (creates underlying OL Modify interaction)
  - [x] Constructor throws if neither source nor features provided
  - [x] Constructor accepts pixelTolerance option
  - [x] getInteraction returns the underlying OL Modify interaction
  - [x] setActive/getActive control interaction active state
  - [x] onModifyStart returns unsubscribe function
  - [x] onModifyEnd returns unsubscribe function
  - [x] features option allows modifying only features in the collection
- Note: This tests the wrapper API only. Deep behavioral tests (sync triggers, geometry updates, abort handling) would require more complex OL integration setup.

### Map utils compute expected values

- Legacy: `src/renderer/src/lib/map-utils.test.ts`
- New: `tests/ol/map-utils.test.ts`
- Acceptance:
  - [x] Helper functions produce stable outputs for known inputs
  - [x] Edge cases (missing map/view/extent) fail safely

### Tile layer manager adds/removes layers predictably

- Legacy: `src/renderer/src/lib/map/tile-layer-manager.test.ts`
- New: `tests/main/lib/map/tile-layer-manager.test.ts`
- Acceptance:
  - [x] Creates and updates tile layers based on current project state
  - [x] Removes/cleans up layers when project changes or disables hillshade
  - [x] Handles tile loading errors and queuing

### Projection helpers select correct EPSG and transforms

- Legacy: `src/renderer/src/lib/projection.test.ts`
- New: `tests/ol/projection.test.ts`
- Acceptance:
  - [x] EPSG parsing/selection is correct for known project metadata
  - [x] Coordinate transforms preserve ordering and do not swap axes
  - [x] Invalid projection inputs fallback to EPSG:3857

### Tile grid math matches expected resolutions/extents

- Legacy: `src/renderer/src/lib/tile-grid.test.ts`
- New: `tests/main/lib/tile-grid.test.ts`, `tests/ol/tile-grid.test.ts`
- Acceptance:
  - [x] Tile grid derives correct origin/extents for known inputs
  - [x] Resolution arrays are ordered and stable
  - [x] Invalid inputs fail safely

### Tile loader requests and caching are correct

- Legacy: `src/renderer/src/lib/tile-loader.test.ts`
- New: `tests/renderer/lib/tile-loader.test.ts`
- Acceptance:
  - [x] Tile requests build correct URLs for z/x/y
  - [x] Errors throw clear messages including status/statusText
  - [x] Backend URL unavailability is surfaced clearly

### SyncQueue coalesces and orders backend operations

- Legacy: `src/renderer/src/lib/undo/SyncQueue.test.ts`
- New: `tests/main/undo/SyncQueue.test.ts`
- Acceptance:
  - [x] Multiple feature sync enqueues coalesce to a single upsert per feature
  - [x] Payload is derived from OL feature state at execution time (not enqueue time)
  - [x] Remove + sync ordering is respected (later sync can replace a pending remove, and vice versa)

### Undo integration stays consistent across operations

- Legacy: `src/renderer/src/lib/undo/integration.test.ts`
- New: Dropped (placeholder tests, never implemented)
- Acceptance:
  - [ ] Undo/redo changes match visible feature state in the vector source
  - [ ] Backend sync queue is flushed in the right situations
  - [ ] Edit version updates keep tiles in sync
- Rationale: Legacy file contained only `describe.skip` blocks with placeholder `expect(true).toBe(true)` tests. No actual implementation existed to port.

### Undo operations apply and serialize correctly

- Legacy: `src/renderer/src/lib/undo/operations/operations.test.ts`
- New: `tests/main/undo/operations.test.ts`
- Acceptance:
  - [x] Each operation undoes/redoes to the correct previous/next state
  - [x] Operations enqueue the correct sync actions (upsert/remove/order/rename)
  - [x] Operations do not mutate unrelated features

### Property triggers fire the right operations

- Legacy: `src/renderer/src/lib/undo/triggers/propertyTrigger.test.ts`
- New: `tests/main/undo/propertyTrigger.test.ts`
- Acceptance:
  - [x] Trigger detects meaningful property changes (and ignores no-ops)
  - [x] Trigger builds correct undo operations for changed properties
  - [x] Edge cases (missing ids/unknown props) fail safely

### Channel properties are exposed consistently

- Legacy: `src/renderer/src/lib/properties/useChannelProperties.test.ts`
- New: `tests/renderer/lib/properties/useChannelProperties.test.ts`
- Acceptance:
  - [x] Hook returns defaults (mode='cut') when featureId is null
  - [x] Hook returns properties (mode, startCrossSection, endCrossSection) from OL feature when featureId matches

### useColorRamp updates style variables from viewport stats

- Legacy: `src/renderer/src/hooks/map/useColorRamp.test.ts`
- New: `tests/renderer/hooks/map/useColorRamp.test.ts`
- Acceptance:
  - [x] handleRefreshColorRamp updates style variables with viewport min/max/q1/q2/q3
  - [x] Calls setViewportElevationRange with computed stats

### useDrawingTools manages Draw interaction lifecycle

- Legacy: `src/renderer/src/hooks/map/useDrawingTools.test.ts`
- New: `tests/renderer/hooks/map/useDrawingTools.test.ts`
- Acceptance:
  - [x] Does not recreate Draw interaction when colorLayer changes (uses ref)
  - [x] Uses latest colorLayer ref when computing berm endpoint elevations in drawend handler

### useMapInteractions wires map events

- Legacy: `src/renderer/src/hooks/map/useMapInteractions.test.ts`
- New: `tests/renderer/hooks/map/useMapInteractions.test.ts`
- Acceptance:
  - [x] Returns null cursorCoords and cursorElevation by default (no map interaction)

### useTileLayers manages TileLayerManager lifecycle

- Legacy: `src/renderer/src/hooks/map/useTileLayers.test.ts`
- New: `tests/renderer/hooks/map/useTileLayers.test.ts`
- Acceptance:
  - [x] Does not recreate TileLayerManager when hillshade settings change (uses incremental setters)
  - [x] Calls setHillshadeEnabled and setHillshadeStyleVariables when props change

### useUndoSystem initializes UndoManager registration

- Legacy: `src/renderer/src/hooks/map/useUndoSystem.test.ts`
- New: `tests/renderer/hooks/map/useUndoSystem.test.ts`
- Acceptance:
  - [x] Initializes undo system using current store getters/actions
  - [x] Calls registerUndoManager once on mount

### MapView renders and wires core map container

- Legacy: `src/renderer/src/components/MapView.test.tsx`
- New: `tests/renderer/components/MapView.test.tsx`
- Acceptance:
  - [x] Loads edits only once (guarded) using didLoadEditsRef

### SettingsSidebar shows current project/tool state

- Legacy: `src/renderer/src/components/SettingsSidebar.test.tsx`
- New: `tests/renderer/components/SettingsSidebar.test.tsx`
- Acceptance:
  - [x] Renders without crashing with expected UI elements

### StartScreen offers create/open flows

- Legacy: `src/renderer/src/components/StartScreen.test.tsx`
- New: `tests/renderer/components/StartScreen.test.tsx`
- Acceptance:
  - [x] Renders projects from the listProjects API call

### StatusBar reflects mouse/zoom/project status

- Legacy: `src/renderer/src/components/StatusBar.test.tsx`
- New: `tests/renderer/components/StatusBar.test.tsx`
- Acceptance:
  - [x] Displays elevation formatted to 2 decimal places with " m" suffix
  - [x] Shows dash (—) when no elevation data available
  - [x] Uses last known values when cursor is null
  - [x] Opens settings popover when gear icon clicked
  - [x] Toggles coordinate display via settings switches
  - [x] Shows padlock locked/unlocked state based on colorRampLocked
  - [x] Locks/unlocks elevation range when padlock clicked
  - [x] Shows/hides min/max elevation inputs based on locked state
  - [x] Commits min/max values on blur and Enter key
  - [x] Has proper accessibility attributes on all buttons
  - [x] Shows refresh button when locked and callback provided
  - [x] Calls refresh handler when refresh button clicked
  - [x] Loads settings from localStorage on mount

### ChannelPropertiesEditor updates channel edit parameters

- Legacy: `src/renderer/src/components/properties/ChannelPropertiesEditor.test.tsx`
- New: `tests/renderer/components/properties/ChannelPropertiesEditor.test.tsx`
- Acceptance:
  - [x] Switches mode with undo-backed setter
  - [x] Switches tabs and updates width input

### CrossSectionGraph renders given data and handles empty state

- Legacy: `src/renderer/src/components/properties/CrossSectionGraph.test.tsx`
- New: `tests/renderer/components/properties/CrossSectionGraph.test.tsx`
- Acceptance:
  - [x] Calls onChange during drag and onCommit on mouse up
  - [x] Adds point on click

### Cross section spreadsheet utils are consistent

- Legacy: `src/renderer/src/components/properties/crossSectionSpreadsheetUtils.test.ts`
- New: `tests/renderer/components/properties/crossSectionSpreadsheetUtils.test.ts`
- Acceptance:
  - [x] crossSectionToData preserves row order
  - [x] dataToCrossSectionUnsorted preserves row order
  - [x] normalizeCrossSectionData fills blank rows with non-zero offsets
  - [x] sortCrossSectionByOffset sorts by offset without mutating input

### LinkedNumberInputs keep values in sync

- Legacy: `src/renderer/src/components/properties/inputs/LinkedNumberInputs.test.tsx`
- New: `tests/renderer/components/properties/inputs/LinkedNumberInputs.test.tsx`
- Acceptance:
  - [x] Renders single input when linked, two inputs when unlinked
  - [x] Shows correct link/unlink icon based on state
  - [x] Updates both values when linked input changes
  - [x] Updates only the target input when unlinked input changes
  - [x] Allows clearing fields with backspace (shows invalid state)
  - [x] Does not call onChange when value is empty
  - [x] Resets to last valid value on blur when empty
  - [x] Commits valid value on blur
  - [x] Commits and blurs on Enter when valid
  - [x] Does not commit on Enter when empty
  - [x] Resets to last valid value and blurs on Escape
  - [x] Calls onLinkToggle when toggle clicked
  - [x] Syncs display when external value changes (linked/unlinked)
  - [x] Constrains value to min/max on change
  - [x] Shows suffix in linked mode and for both inputs in unlinked mode
  - [x] Calls select() on focus when selectOnFocus is true

### NumberInput allows an empty intermediate editing state

- Legacy: `src/renderer/src/components/properties/inputs/NumberInput.test.tsx`
- New: `tests/renderer/components/properties/inputs/NumberInput.test.tsx`
- Acceptance:
  - [x] Renders with label, value, suffix, and min/max/step attributes
  - [x] Allows clearing the field with backspace (leaves empty)
  - [x] Shows/removes invalid state when field is empty/valid
  - [x] Does not call onChange when value is empty
  - [x] Resets to last valid value on blur when empty
  - [x] Commits valid value on blur
  - [x] Does not commit when value unchanged
  - [x] Commits and blurs on Enter when valid
  - [x] Does not commit on Enter when empty
  - [x] Resets to last valid value and blurs on Escape
  - [x] Calls/does not call select() on focus based on selectOnFocus
  - [x] Constrains value to min/max on change
  - [x] Syncs display when external value changes (during editing or not)
  - [x] Calls onChange for each valid keystroke (live preview)

### Spreadsheet row delete is correct

- Legacy: `src/renderer/src/components/spreadsheet/__tests__/DeleteRowButton.test.tsx`
- New: `tests/renderer/components/spreadsheet/DeleteRowButton.test.tsx`
- Acceptance:
  - [x] Calls onDelete with correct row index when clicked
  - [x] Does not call onDelete when disabled (renders placeholder)
  - [x] Shows red color on hover (text-red-600, bg-red-50)
  - [x] Stops click propagation
  - [x] Renders placeholder when disabled

### Spreadsheet row insert is correct

- Legacy: `src/renderer/src/components/spreadsheet/__tests__/RowInsertButton.test.tsx`
- New: `tests/renderer/components/spreadsheet/RowInsertButton.test.tsx`
- Acceptance:
  - [x] Renders at the correct position (top, translateY)
  - [x] Shows plus button on hover (opacity 0→100)
  - [x] Hides plus button when mouse leaves
  - [x] Calls onInsert with correct row index when clicked
  - [x] Stops click propagation
  - [x] Has correct z-index for appearing above other elements
  - [x] Is accessible via aria-label

### Spreadsheet cell editing commits predictable values

- Legacy: `src/renderer/src/components/spreadsheet/__tests__/SpreadsheetCell.test.tsx`
- New: `tests/renderer/components/spreadsheet/SpreadsheetCell.test.tsx`
- Acceptance:
  - [x] Applies selected/read-only/locked/focused styling correctly
  - [x] Selected styling takes precedence over read-only styling
  - [x] Calls onSelect with rowIndex, colIndex, and shiftKey on click
  - [x] Calls/does not call onDoubleClick based on read-only/locked state
  - [x] Renders non-editing cells focusable (tabindex -1)
  - [x] Applies empty-string initialEditValue
  - [x] Uses custom renderer when provided and not editing

### Spreadsheet header actions are wired correctly

- Legacy: `src/renderer/src/components/spreadsheet/__tests__/SpreadsheetHeader.test.tsx`
- New: `tests/renderer/components/spreadsheet/SpreadsheetHeader.test.tsx`
- Acceptance:
  - [x] Renders column headers as buttons and calls onColumnClick
  - [x] Supports keyboard activation (Enter with shift, Space)

### useSpreadsheet hook manages rows and selection

- Legacy: `src/renderer/src/components/spreadsheet/__tests__/useSpreadsheet.test.ts`
- New: `tests/renderer/components/spreadsheet/useSpreadsheet.test.ts`
- Acceptance:
  - [x] Calculates maxRows and maxCols correctly (respects 8 column max)
  - [x] Selects a single cell on click
  - [x] Extends selection with shift key
  - [x] Moves focus with arrow keys (respects bounds)
  - [x] Supports Ctrl+A to select all
  - [x] Enters/does not enter edit mode on double-click based on editable
  - [x] Calls onChange when cell value changes
  - [x] Enters edit mode with F2
  - [x] Copies selection when Ctrl+C is pressed (clipboard.writeText)
  - [x] Identifies read-only columns correctly
  - [x] Locks rows based on isRowLocked callback (treats as read-only)
  - [x] Does not enter edit mode on locked rows
  - [x] Deletes a row when allowed (calls onChange, onRowDeleted, onCommit)
  - [x] Does not delete when at minRows or locked
  - [x] canDeleteRow returns correct values
  - [x] Inserts a new row at the specified index (calls onChange, onRowInserted, onCommit)
  - [x] Drag selection: starts on mouse down, extends on mouse enter, ends on mouse up
