# AGENTS.md

TerraEdit is a desktop non-destructive DTM editor where vector terrain edits are persisted and composited into raster tiles at request time.

## Folder Structure

- `src/main/`, `src/preload/`, `src/renderer/src/`: Electron main/preload and React renderer.
- `rust-backend/src/`: Rust services for projects, edits, buildings, and tile rendering.
- `docs/specs/`: specs; `docs/plans/`: implementation plans linked to specs.
- `tests/` (including `tests/e2e/` and `tests/fixtures/`): unit, integration, and E2E coverage.

## NPM Scripts

- Never run `npm run dev` or `npm run dev:server`; assume they are already running.
- `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format:check`: core quality/build checks.
- `npm run test:run`, `npm run test:e2e`, `npm run test:all`: unit, E2E, and full test runs.
- `npm run build:rust`, `npm run build:rust:release`: backend builds.
- `npm run gen:openapi`, `npm run gen:api`: regenerate OpenAPI schema and frontend API client/types.

## Spec and Plan Workflow

- Write/update the spec first in `docs/specs/` (scope, decisions, acceptance criteria).
- Then write an implementation plan in `docs/plans/` that links to that spec before coding.

## Software Stack

- Electron, React 19, TypeScript, OpenLayers 10, Zustand + Zundo, Tailwind CSS 4, and Rust (Axum, Tokio, GDAL, rusqlite).

## Data Flow

- User edit in renderer -> OpenLayers/Zustand update -> Orval-generated HTTP call -> Rust persists and increments `edit_version` -> renderer reloads `/tiles/{z}/{x}/{y}` with cache busting.

## Generated API Rules

- Never manually edit `src/renderer/src/lib/api/generated/`.
- If backend endpoints or API types change, run `npm run gen:api` and commit regenerated output.

## Key Docs

- State/data flow: `docs/specs/edit-persistence.md`
- Undo/redo: `docs/specs/edit-undo-redo.md`
- Feature status map: `docs/feature-map.md`
