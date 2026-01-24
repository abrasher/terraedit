# Type Safety Improvements Task

## Context

This branch implements strict TypeScript type safety to prevent regressions from LLM-generated code. The codebase is an Electron + React + Rust terrain editor.

## Key Documents

- **Spec**: [docs/specs/typesafety.md](docs/specs/typesafety.md) - Defines how type safety is achieved
- **Plan**: [docs/plans/2026-01-23-typesafety-improvements.md](docs/plans/2026-01-23-typesafety-improvements.md) - Step-by-step implementation
- **Architecture**: [CLAUDE.md](CLAUDE.md) - Overall codebase architecture

## Critical Architecture Understanding

### Backend Communication

The renderer should communicate **directly** with the Rust backend via HTTP:

```
Renderer → Orval fetch functions → HTTP → Rust Backend (Axum)
```

**NOT** through IPC proxy:

```
Renderer → window.api → IPC → Main Process → HTTP → Rust Backend  ❌ WRONG
```

### What IPC Is For

IPC should **only** be used for Electron-specific operations:

- `getBackendUrl()` - Get the dynamic backend port
- `showOpenDialog()` / `showSaveDialog()` - Native file dialogs
- `log()` - Winston logger in main process
- Menu events (main → renderer)

### Current Problem

The codebase has two parallel paths:

1. `window.api.*` methods that proxy through IPC (OLD - remove)
2. Orval-generated functions that call HTTP directly (CORRECT - use these)

## First Step: Verify camelCase Approach

Before implementing, verify that Rust `#[serde(rename_all = "camelCase")]` correctly generates camelCase in OpenAPI:

1. Add to one struct in `rust-backend/src/api/projects.rs`:

   ```rust
   #[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
   #[serde(rename_all = "camelCase")]
   pub struct ProjectSummary { ... }
   ```

2. Run `npm run gen:openapi`

3. Check `rust-backend/openapi.json` for `projectId` (not `project_id`)

4. If it works, proceed with full plan

## Implementation Order

1. **Enable strict TS/ESLint** - Establish baseline of errors
2. **Rust camelCase** - Backend outputs camelCase JSON
3. **Remove TanStack Query** - Use Orval plain fetch functions
4. **Typed IPC** - Only for Electron operations
5. **Migrate to Orval** - Replace `window.api.*` with Orval functions
6. **Fix remaining errors** - Clean up any type issues

## Key Files to Modify

### Rust (Phase 2)

- `rust-backend/src/api/projects.rs`
- `rust-backend/src/api/edits.rs`
- `rust-backend/src/api/dtm.rs`
- `rust-backend/src/cog_pipeline.rs`
- `rust-backend/src/storage/edits.rs`
- `rust-backend/src/project/schema.rs`

### TypeScript Config (Phase 1)

- `tsconfig.web.json`
- `eslint.config.mjs`

### Electron (Phase 4)

- `src/main/index.ts` - Remove HTTP proxy handlers, add typed IPC
- `src/preload/index.ts` - Simplify to Electron-only operations
- `src/preload/index.d.ts` - Update Window.api type

### Renderer (Phase 5)

- Delete `src/renderer/src/lib/projects/api.ts`
- `src/renderer/src/lib/undo/SyncQueue.ts` - Use Orval functions
- `src/renderer/src/components/StartScreen.tsx` - Replace useListProjects
- Various files using `window.api.*`

## Test Commands

```bash
npm run typecheck     # TypeScript errors
npm run lint          # ESLint errors
npm run test:run      # Unit tests
npm run gen:api       # Regenerate Orval types
```

## Notes

- Test files (`*.test.ts`) are exempt from strict `any` rules
- `useState` destructuring is NOT affected by `noUncheckedIndexedAccess`
- Array destructuring IS affected - use `?? default` or `.at()`
- Keep `#[serde(rename = "type")]` for GeoJSON `type` field (must be lowercase)
