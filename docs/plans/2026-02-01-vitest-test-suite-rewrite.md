# Plan: Rewrite Vitest Unit Tests (Memory + Speed)

## Goal

Replace the current Vitest unit tests with a new suite that:

- does not run out of memory
- has stable memory usage across the run (no slow "ratcheting" upward)
- runs fast enough to be used in tight dev loops
- separates unit tests from OpenLayers-heavy integration tests

## Non-Goals

- No changes to Playwright E2E tests in this plan (those can be addressed later).
- No attempt to preserve the existing test files as runnable; they are reference-only.
- No broad refactors unrelated to testability (only do what unlocks clean unit tests).

## Current State (Why We Are Doing This)

Today the suite has structural problems that make memory/time worse than they should be:

- Single Vitest config (`vitest.config.ts`) runs _everything_ under `environment: 'jsdom'`, including `src/main/*` tests.
- React + `babel-plugin-react-compiler` is enabled for the entire test run.
- Many tests instantiate real OpenLayers objects without consistent cleanup.
- Global stubs/mocks are installed in `src/renderer/src/test/setup.ts` and overridden in tests inconsistently.
- `maxWorkers: 1` and `vmMemoryLimit: 4096` are band-aids masking a leaky/heavy suite.

We are intentionally starting over.

## Success Metrics

Pick numbers and enforce them.

- Runtime:
  - `npm run test:run` (new suite) completes in < 60s on a typical dev machine.
- Memory:
  - Peak RSS stays < 2.0 GB for renderer + main unit tests.
  - Peak RSS does not keep increasing as tests proceed (flat-ish after warmup).

## Strategy (High-Level)

1. Split Vitest into multiple projects (workspace):
   - renderer (jsdom)
   - main/preload/scripts (node)
   - OpenLayers integration (jsdom, isolated)
2. Build a new test harness:
   - strict cleanup
   - default fail-fast globals (e.g. fetch)
   - shared helpers for mocks
3. Rewrite unit tests to avoid OpenLayers imports entirely.
4. Keep a small, explicitly named OpenLayers integration suite, run separately.
5. Add CI + regression checks for memory/time.

---

## Phase 0: Baseline + Legacy Freeze

### Step 0.1: Capture Baseline

Run and record:

```bash
npm run test:run
node --logHeapUsage ./node_modules/.bin/vitest run
```

Record:

- runtime
- peak heap (from `--logHeapUsage`)
- whether RSS keeps climbing

### Step 0.2: Freeze Legacy Tests

Move existing test files to a legacy location so they:

- remain available as a behavior reference
- are not executed by new configs
- do not block typecheck as code changes

Recommended approach:

- Create `test-legacy/` at repo root.
- Move all existing Vitest tests into `test-legacy/` preserving relative structure.

Example:

- `src/renderer/src/lib/edits/convert.test.ts` -> `test-legacy/src/renderer/src/lib/edits/convert.test.ts`

Checklist:

- [ ] All current `*.test.*` / `*.spec.*` files moved under `test-legacy/`
- [ ] New Vitest configs do not include `test-legacy/`
- [ ] `npm run typecheck` no longer typechecks legacy tests

### Step 0.3: Create a Behavior Checklist

Create `docs/testing/behavior-checklist.md` (or similar) that lists expected behaviors (not test structure).

Rules:

- One feature/behavior per bullet
- Reference the legacy test file as the source
- Use acceptance criteria language (inputs/outputs)

---

## Phase 1: Vitest Workspace Split

Create separate Vitest projects so we stop paying jsdom/react costs for node tests, and so OL tests can be isolated.

Deliverables:

- `vitest.config.ts` (configured with `test.projects`)
- `vitest.renderer.config.ts`
- `vitest.main.config.ts`
- `vitest.ol.config.ts`
- New setup files:
  - `src/renderer/src/test/setupRenderer.ts`
  - `src/test/setupNode.ts`
  - `src/renderer/src/test/setupOlIntegration.ts`

Acceptance:

- [ ] `npm run test:renderer` runs only renderer tests under jsdom
- [ ] `npm run test:main` runs only main/preload/scripts tests under node
- [ ] `npm run test:ol` runs only OL integration tests
- [ ] `npm run test:run` runs renderer+main by default (optionally excluding OL)

Implementation details live in:

- `docs/plans/2026-02-01-vitest-workspace-split.md`

---

## Phase 2: New Harness + Guardrails

Build a minimal, predictable test harness per project.

Key rules:

- No module-scope global stubs (no `vi.stubGlobal(...)` at top-level).
- Default `fetch` should throw unless a test explicitly mocks it.
- Always restore/unstub in `afterEach`.
- No OpenLayers imports in unit tests.

Deliverables:

- Standard helper utilities under `src/test/utils/`
- Per-project setup files (renderer/node/ol)
- Documented patterns for:
  - mocking fetch
  - mocking Electron APIs
  - resetting Zustand stores
  - controlling timers/microtasks

Implementation details live in:

- `docs/plans/2026-02-01-test-harness-and-helpers.md`

---

## Phase 3: Rewrite Unit Tests (No OpenLayers)

Rewrite tests module-by-module, using fakes/ports rather than real OpenLayers objects.

Target ordering (highest ROI first):

1. Pure utilities (no React, no OL): fetch utils, projection, tile-grid, zoom
2. API/fetcher behavior (mock fetch)
3. Undo/SyncQueue behavior (ports/fakes)
4. Store logic (Zustand) and hooks (renderHook)
5. Component tests (RTL, minimal)

Implementation details live in:

- `docs/plans/2026-02-01-unit-test-rewrite-playbook.md`

---

## Phase 4: OpenLayers Integration Suite (Small + Isolated)

Maintain a small set of tests that validate our assumptions about OpenLayers.

Rules:

- These tests may import OpenLayers.
- They must have strict cleanup.
- They run in their own Vitest project.

Implementation details live in:

- `docs/plans/2026-02-01-openlayers-integration-suite.md`

---

## Phase 5: CI + Regression Protection

Add tooling so we do not regress:

- Separate CI jobs for:
  - `test:main`
  - `test:renderer`
  - `test:ol` (optional on PRs; required nightly)
- Add a simple script that runs `vitest run --logHeapUsage` and fails if memory/time exceed thresholds.

Acceptance:

- [ ] PR CI fails if unit-test memory or runtime regresses past agreed thresholds
