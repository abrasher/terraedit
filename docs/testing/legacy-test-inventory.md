# Legacy Vitest Test Inventory

These are the original Vitest test paths that were moved out of `src/**`.

They now live at:

- `test-legacy/<original path>`

Example:

- original: `src/renderer/src/lib/api/fetcher.test.ts`
- now: `test-legacy/src/renderer/src/lib/api/fetcher.test.ts`

These legacy tests are reference-only during the rewrite.

## Main/Node-ish

- `src/main/backendBinary.test.ts`
- `src/main/dialog.test.ts`
- `src/main/watchRustBackendBinary.test.ts`
- `src/test/e2e-helpers.test.ts`

## Renderer

Stores:

- `src/renderer/src/stores/project.test.ts`

Lib:

- `src/renderer/src/lib/api/fetcher.test.ts`
- `src/renderer/src/lib/api/generated.test.ts`
- `src/renderer/src/lib/edits/channelSampling.test.ts`
- `src/renderer/src/lib/edits/convert.test.ts`
- `src/renderer/src/lib/edits/sync.test.ts`
- `src/renderer/src/lib/fetch-utils.test.ts`
- `src/renderer/src/lib/interactions/ModifyFeature.test.ts`
- `src/renderer/src/lib/map-utils.test.ts`
- `src/renderer/src/lib/map/tile-layer-manager.test.ts`
- `src/renderer/src/lib/projection.test.ts`
- `src/renderer/src/lib/tile-grid.test.ts`
- `src/renderer/src/lib/tile-loader.test.ts`
- `src/renderer/src/lib/undo/SyncQueue.test.ts`
- `src/renderer/src/lib/undo/UndoManager.test.ts`
- `src/renderer/src/lib/undo/integration.test.ts`
- `src/renderer/src/lib/undo/operations/operations.test.ts`
- `src/renderer/src/lib/undo/triggers/propertyTrigger.test.ts`
- `src/renderer/src/lib/zoom-resolutions.test.ts`
- `src/renderer/src/lib/properties/useChannelProperties.test.ts`

Hooks:

- `src/renderer/src/hooks/map/useColorRamp.test.ts`
- `src/renderer/src/hooks/map/useDrawingTools.test.ts`
- `src/renderer/src/hooks/map/useMapInteractions.test.ts`
- `src/renderer/src/hooks/map/useTileLayers.test.ts`
- `src/renderer/src/hooks/map/useUndoSystem.test.ts`

Components:

- `src/renderer/src/components/MapView.test.tsx`
- `src/renderer/src/components/SettingsSidebar.test.tsx`
- `src/renderer/src/components/StartScreen.test.tsx`
- `src/renderer/src/components/StatusBar.test.tsx`
- `src/renderer/src/components/properties/ChannelPropertiesEditor.test.tsx`
- `src/renderer/src/components/properties/CrossSectionGraph.test.tsx`
- `src/renderer/src/components/properties/crossSectionSpreadsheetUtils.test.ts`
- `src/renderer/src/components/properties/inputs/LinkedNumberInputs.test.tsx`
- `src/renderer/src/components/properties/inputs/NumberInput.test.tsx`

Spreadsheet:

- `src/renderer/src/components/spreadsheet/__tests__/DeleteRowButton.test.tsx`
- `src/renderer/src/components/spreadsheet/__tests__/RowInsertButton.test.tsx`
- `src/renderer/src/components/spreadsheet/__tests__/SpreadsheetCell.test.tsx`
- `src/renderer/src/components/spreadsheet/__tests__/SpreadsheetHeader.test.tsx`
- `src/renderer/src/components/spreadsheet/__tests__/useSpreadsheet.test.ts`

## Notes

- Playwright tests under `e2e/*.spec.ts` are not part of this inventory.
