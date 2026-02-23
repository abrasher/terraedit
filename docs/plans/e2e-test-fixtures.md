# E2E Test Fixtures Plan

## Overview

Add support for priming E2E tests with pre-built test projects, eliminating the need
for native file dialogs during test setup.

## Architecture

```
tests/fixtures/
├── projects/
│   ├── sample-project/       # Basic project for most tests
│   │   ├── project.json
│   │   ├── tile.tif          # Renamed from sample.tif
│   │   ├── tile.cog.tif      # Renamed from sample.cog.tif
│   │   └── edits.geojson     # Pre-seeded edits
│   ├── large-project/        # Future: performance tests
│   └── empty-project/        # Future: clean slate tests
└── scripts/
    └── create-test-project.sh

                    ┌─────────────────────────────┐
                    │   Playwright Test File      │
                    │   (e.g., undo-redo.spec.ts) │
                    └─────────────┬───────────────┘
                                  │
                    ┌─────────────▼───────────────┐
                    │   setupTestFixture()        │
                    │   - Create temp dir         │
                    │   - Copy fixture            │
                    └─────────────┬───────────────┘
                                  │
                    ┌─────────────▼───────────────┐
                    │   launchElectron() with     │
                    │   TERRAEDIT_PROJECTS_ROOT   │
                    └─────────────┬───────────────┘
                                  │
                    ┌─────────────▼───────────────┐
                    │   Electron Main Process     │
                    │   - Passes env to backend   │
                    └─────────────┬───────────────┘
                                  │
                    ┌─────────────▼───────────────┐
                    │   Rust Backend              │
                    │   - Uses TERRAEDIT_PROJECTS │
                    │     _ROOT for project list  │
                    └─────────────────────────────┘
```

## Implementation Checklist

### 1. Rename fixture files

- [x] Rename `tests/fixtures/projects/sample-project/sample.tif` to `tile.tif`
- [x] Rename `tests/fixtures/projects/sample-project/sample.cog.tif` to `tile.cog.tif`
- [x] Update `tests/fixtures/projects/sample-project/project.json` with new file references
- [x] Update `tests/fixtures/README.md` to reflect new names
- [x] Update `tests/fixtures/scripts/create-test-project.sh` to use new names

### 2. Update Electron main process

- [x] Modify `src/main/index.ts` to pass `TERRAEDIT_PROJECTS_ROOT` env to backend spawn

### 3. Update E2E helper (`tests/e2e/helpers/electron-test.ts`)

- [x] Add `TestFixture` interface
- [x] Add `setupTestFixture(fixtureName)` function to copy fixtures to temp dir
- [x] Update `buildLaunchOptions()` to accept optional `projectsDir` parameter
- [x] Update `launchElectron()` to accept optional `projectsDir` parameter
- [x] Add `openProjectById(window, projectId)` helper to open project via UI

### 4. Update unit tests (`tests/main/e2e-helpers.test.ts`)

- [x] Add tests for `setupTestFixture()`
- [x] Add tests for `buildLaunchOptions()` with `projectsDir`
- [ ] Add tests for `openProjectById()` (requires Playwright, tested via E2E)

### 5. Update E2E test files to use fixtures

- [x] Update `tests/e2e/undo-redo.spec.ts` (active tests)
- [x] Update `tests/e2e/app.spec.ts`
- [x] Update `tests/e2e/project-management.spec.ts`
- [x] Update `tests/e2e/map-rendering.spec.ts`
- [x] Update `tests/e2e/terrain-modification.spec.ts`
- [x] Update `tests/e2e/drawing-tools.spec.ts`
- [x] Update `tests/e2e/performance.spec.ts`
- [x] Update `tests/e2e/error-handling.spec.ts`
- [x] Update `tests/e2e/app-lifecycle.spec.ts`

### 6. Verification

- [x] Run unit tests: `npm run test:run`
- [x] Run typecheck: `npm run typecheck`
- [ ] Run E2E tests: `npm run test:e2e` (undo-redo.spec.ts should pass) - requires app build

## Key Design Decisions

1. **Use existing `TERRAEDIT_PROJECTS_ROOT` env var** - Backend already supports this
2. **Per-describe fixture isolation** - Each test file gets its own temp copy
3. **Include pre-seeded edits** - Fixtures can contain `edits.geojson` for testing
4. **Open project via UI helper** - `openProjectById()` clicks through start screen (no app changes needed)
5. **Identify projects by `project_id`** - Stable identifier for test helpers
