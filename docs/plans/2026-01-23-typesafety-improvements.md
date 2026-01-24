# Type Safety Improvements Implementation Plan

**Date**: 2026-01-23  
**Spec**: [docs/specs/typesafety.md](../specs/typesafety.md)  
**Branch**: `typesafety-improvements`

## Overview

This plan implements strict TypeScript type safety across the codebase by:

1. Enabling strict TypeScript/ESLint settings
2. Migrating Rust API to camelCase JSON output
3. Removing TanStack Query in favor of Orval plain fetch functions
4. Adding typed IPC for Electron-only operations
5. Eliminating `any`/`unknown` from non-test code

## Pre-Implementation Test

Before full implementation, verify the Rust camelCase approach works:

### Test Steps

1. Add `#[serde(rename_all = "camelCase")]` to `ProjectSummary` in `rust-backend/src/api/projects.rs`
2. Run `npm run gen:openapi`
3. Verify `rust-backend/openapi.json` shows `projectId` not `project_id`
4. Run `npm run gen:api`
5. Verify generated TypeScript has camelCase properties

If this works, proceed with full implementation.

---

## Phase 1: Enable Strict TypeScript/ESLint

### 1.1 Update tsconfig.web.json

Add to `compilerOptions`:

```json
{
  "noImplicitAny": true,
  "noUncheckedIndexedAccess": true,
  "exactOptionalPropertyTypes": true
}
```

### 1.2 Update eslint.config.mjs

Add strict rules:

```javascript
{
  rules: {
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-unsafe-assignment': 'error',
    '@typescript-eslint/no-unsafe-member-access': 'error',
    '@typescript-eslint/no-unsafe-call': 'error',
    '@typescript-eslint/no-unsafe-return': 'error',
    '@typescript-eslint/no-unsafe-argument': 'error',
  }
}
```

Add test file exceptions:

```javascript
{
  files: ['**/*.test.ts', '**/*.test.tsx', 'e2e/**/*.ts'],
  rules: {
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/no-unsafe-assignment': 'off',
    '@typescript-eslint/no-unsafe-member-access': 'off',
    '@typescript-eslint/no-unsafe-call': 'off',
    '@typescript-eslint/no-unsafe-return': 'off',
    '@typescript-eslint/no-unsafe-argument': 'off',
  }
}
```

### 1.3 Run Baseline Check

```bash
npm run typecheck 2>&1 | tee typecheck-baseline.txt
npm run lint 2>&1 | tee lint-baseline.txt
```

Document the number of errors to fix.

---

## Phase 2: Rust camelCase Migration

### 2.1 API Structs to Update

Add `#[serde(rename_all = "camelCase")]` to all structs in:

| File               | Structs                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `api/projects.rs`  | `ProjectSummary`, `CreateProjectRequest`, `OpenProjectRequest`, `ProjectOpenResponse`, `UpdateProjectRequest`, `UpdateProjectResponse` |
| `api/edits.rs`     | `UpsertEditInput`, `RemoveEditInput`, `SetLayerOrderInput`, `RenameLayerInput`, `EditsSnapshot`                                        |
| `api/dtm.rs`       | `ConvertInput`, `ConvertResult`, `MetadataQuery`                                                                                       |
| `cog_pipeline.rs`  | `CogMetadata`                                                                                                                          |
| `storage/edits.rs` | `EditFeatureProperties`, `BermProperties`, `RegionProperties`, `EditsGeoJson`                                                          |

### 2.2 Remove Explicit Rename Attributes

After adding `rename_all = "camelCase"` to containers, **remove** individual `#[serde(rename = "...")]` attributes that were preserving snake_case.

Files with explicit renames to remove:

- `project/schema.rs` - many fields
- `storage/edits.rs` - many fields

**Exception**: Keep `#[serde(rename = "type")]` for GeoJSON `type` field - this must stay lowercase per GeoJSON spec.

### 2.3 Regenerate Types

```bash
npm run gen:api
```

### 2.4 Update Frontend Code

After regeneration, update code to use new camelCase property names:

- `project_id` → `projectId`
- `updated_at` → `updatedAt`
- `cog_path` → `cogPath`
- `edit_version` → `editVersion`
- `layer_order` → `layerOrder`
- `layer_names` → `layerNames`
- etc.

---

## Phase 3: Remove TanStack Query

### 3.1 Update Orval Config

Change `orval.config.ts`:

```typescript
client: 'fetch',  // was 'react-query'
```

### 3.2 Regenerate

```bash
npm run gen:api
```

### 3.3 Remove TanStack Query

```bash
npm uninstall @tanstack/react-query
```

Delete:

- `src/renderer/src/lib/query-client.tsx`
- `QueryClientProvider` wrapper in `main.tsx`

### 3.4 Update StartScreen.tsx

Replace `useListProjects()` hook with direct function call:

```typescript
const [projects, setProjects] = useState<ProjectSummary[]>([])
const [isLoading, setIsLoading] = useState(true)
const [error, setError] = useState<Error | null>(null)

useEffect(() => {
  listProjects()
    .then(setProjects)
    .catch(setError)
    .finally(() => setIsLoading(false))
}, [])
```

---

## Phase 4: Typed IPC

### 4.1 Install Package

```bash
npm install @electron-toolkit/typed-ipc
```

### 4.2 Update Main Process (src/main/index.ts)

Add inline IPC type definitions:

```typescript
import { IpcListener, IpcEmitter } from '@electron-toolkit/typed-ipc/main'

type IpcHandlers = {
  get_backend_url: () => Promise<string | null>
  'show-open-dialog': (options: Electron.OpenDialogOptions) => Promise<string | null>
  'show-save-dialog': (options: Electron.SaveDialogOptions) => Promise<string | null>
  log: (level: 'error' | 'warn' | 'info' | 'debug', message: string, meta?: object) => Promise<void>
}

type IpcMainEvents = {
  'menu-action': [action: string]
}
```

Replace `ipcMain.handle()` calls with typed listener.

**Remove** all IPC handlers that proxy to backend HTTP endpoints:

- `api/projects/list`
- `api/projects/create`
- `api/projects/open`
- `api/projects/update`
- `edits/snapshot`
- `edits/upsert`
- `edits/remove`
- `edits/set_layer_order`
- `edits/rename_layer`
- `edits/clear`
- `api/cog/convert`
- `api/dtm/metadata`

These should use Orval functions with direct HTTP instead.

### 4.3 Update Preload (src/preload/index.ts)

```typescript
import { IpcEmitter, IpcListener } from '@electron-toolkit/typed-ipc/renderer'

// Same type definitions as main (inline)
type IpcHandlers = {
  /* ... */
}
type IpcMainEvents = {
  /* ... */
}

const emitter = new IpcEmitter<IpcHandlers>()
const listener = new IpcListener<IpcMainEvents>()

const api = {
  getBackendUrl: () => emitter.invoke('get_backend_url'),
  showOpenDialog: (options) => emitter.invoke('show-open-dialog', options),
  showSaveDialog: (options) => emitter.invoke('show-save-dialog', options),
  log: (level, message, meta) => emitter.invoke('log', level, message, meta),
}
```

**Remove** all the backend-proxying methods from the API surface.

### 4.4 Update Type Declaration (src/preload/index.d.ts)

Update `Window.api` interface to only include Electron-only operations.

---

## Phase 5: Migrate Renderer Code to Orval Functions

### 5.1 Delete Manual API Wrappers

Delete `src/renderer/src/lib/projects/api.ts` - Orval functions replace it.

### 5.2 Update Imports Throughout Codebase

Replace:

```typescript
import { listProjects, createProject } from '@/lib/projects/api'
```

With:

```typescript
import { listProjects, createProject } from '@/lib/api/generated'
```

### 5.3 Update SyncQueue.ts

Replace `window.api.*` calls with Orval functions:

```typescript
// Before
const snapshot = await window.api.upsertEdit(editFeature, layerName)

// After
import { upsertEdit } from '@/lib/api/generated'
const snapshot = await upsertEdit({ data: { feature: editFeature, layerName } })
```

### 5.4 Update Other Files

Search for remaining `window.api` usages and migrate to Orval where appropriate.

---

## Phase 6: Fix Remaining Type Errors

### 6.1 Run Checks

```bash
npm run typecheck
npm run lint
```

### 6.2 Common Fixes

| Pattern                    | Fix                                      |
| -------------------------- | ---------------------------------------- |
| `(window as any).electron` | Use typed `window.electron` from preload |
| `as unknown as { ... }`    | Remove - Orval types should match        |
| `metadata: null as any`    | Use proper type or `null`                |
| Array index access         | Use `.at()` or `?? defaultValue`         |

### 6.3 OpenLayers Type Issues

`lib/interactions/ModifyFeature.ts` has OpenLayers typing issues. Options:

- Add type assertions with comments explaining why
- Create helper functions that encapsulate the assertions
- File issue with OpenLayers if types are incorrect

---

## Verification

### Final Checks

```bash
npm run typecheck   # Must pass
npm run lint        # Must pass
npm run test:run    # Must pass
npm run dev         # Manual smoke test
```

### Acceptance Criteria

- [ ] `npm run typecheck` passes with strict settings
- [ ] `npm run lint` passes with no-any rules
- [ ] No `any` in non-test source files (grep to verify)
- [ ] All API calls use Orval functions (no `window.api` for HTTP)
- [ ] IPC handlers only for Electron operations
- [ ] Backend JSON uses camelCase
- [ ] Frontend types match backend exactly

---

## Rollback Plan

If issues arise:

1. Revert to main branch
2. Cherry-pick individual phases that worked
3. Document what failed for future attempt

---

## Estimated Effort

| Phase                    | Effort |
| ------------------------ | ------ |
| 1. Strict settings       | 30 min |
| 2. Rust camelCase        | 2 hr   |
| 3. Remove TanStack Query | 30 min |
| 4. Typed IPC             | 1.5 hr |
| 5. Migrate to Orval      | 1.5 hr |
| 6. Fix remaining errors  | 2 hr   |

**Total: ~8 hours**
