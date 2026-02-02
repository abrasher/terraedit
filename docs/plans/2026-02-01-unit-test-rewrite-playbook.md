# Playbook: Rewrite Unit Tests From Scratch

This is the implementation guide for rewriting unit tests in a way that is fast, stable, and low-memory.

## Definitions

- Unit test: no OpenLayers imports; no real DOM/WebGL objects; deterministic; fast.
- Renderer test: uses React Testing Library, jsdom.
- Main test: runs in node; tests pure logic or Node/Electron-main helpers.
- OL integration test: allowed to import OpenLayers; runs in isolated project.

---

## Step 1: Create New Test Directories

Create:

- `tests/main/`
- `tests/renderer/`
- `tests/ol/`

Rule:

- Only these directories should be included by the new Vitest configs.

---

## Step 2: Establish Naming Conventions

Use these conventions:

- `tests/main/**/*.test.ts`
- `tests/renderer/**/*.test.ts`
- `tests/renderer/**/*.test.tsx`
- `tests/ol/**/*.test.ts`

Avoid:

- `*.spec.*` unless you have a strong reason
- co-locating tests under `src/` until the rewrite is complete

---

## Step 3: Rewrite Order (Highest ROI First)

Work in this order to get fast wins and reduce flakiness:

1. Fetch + API wrappers:
   - `src/renderer/src/lib/api/fetcher.ts`
   - `src/renderer/src/lib/fetch-utils.ts`
2. Pure math/transform utilities:
   - `src/renderer/src/lib/projection.ts`
   - `src/renderer/src/lib/tile-grid.ts`
   - `src/renderer/src/lib/zoom-resolutions.ts`
3. Undo + SyncQueue:
   - `src/renderer/src/lib/undo/*`
4. Zustand store logic:
   - `src/renderer/src/stores/project.ts`
5. Hooks/components:
   - spreadsheet hooks/components
   - properties inputs

---

## Step 4: Eliminate OpenLayers From Unit Tests

### The rule

Unit tests do not import `ol/*`.

### How to do it

Introduce "ports" (interfaces) that represent only what you need.

Example: instead of unit-testing code against `VectorSource` and `Feature`, create minimal types:

```ts
export type FeatureLike = {
  getId(): string | number | undefined
  get(key: string): unknown
  set(key: string, value: unknown): void
}

export type VectorSourceLike = {
  getFeatureById(id: string): FeatureLike | null
}
```

Then:

- Update the production module to accept `VectorSourceLike` rather than `ol/source/Vector`.
- Write unit tests using in-memory fakes.
- Keep a small `tests/ol/*` integration test to ensure the adapter matches OL behavior.

Acceptance:

- [ ] Unit tests do not import OpenLayers.
- [ ] Only `tests/ol` imports OpenLayers.

---

## Step 5: Rewrite Patterns By Category

### A) Pure functions

Pattern:

- direct input/output assertions
- cover edge cases (empty, null-ish, bounds)

### B) Fetching modules

Pattern:

- default fetch throws
- tests install a mock fetch and assert:
  - URL
  - method
  - body
  - headers
  - error mapping

### C) Queues/async state machines (e.g. SyncQueue)

Pattern:

- use deterministic fakes
- avoid real timers; prefer explicit `await queue.flush()`
- test coalescing logic and error handling

### D) React hooks

Pattern:

- use `renderHook`
- reset stores between tests
- assert observable outputs and callbacks

### E) React components

Pattern:

- use RTL + `userEvent`
- prefer role/label queries
- avoid asserting Tailwind class strings
- assert behavior (aria state, text, callback)

---

## Step 6: Translate Legacy Tests Into New Behaviors

Create a mapping section in `docs/testing/behavior-checklist.md`:

- Old file path
- Behavior it intended to protect
- New test path
- Notes about improved approach (e.g. no OL)

Suggested template:

```md
### <Behavior name>

- Legacy: <path>
- New: <path>
- Acceptance:
  - [ ] ...
```

---

## Step 7: Delete Legacy Tests

Once the new suite has replaced coverage:

- Delete `test-legacy/`
- Remove any leftover references in docs

Acceptance:

- [ ] `npm run test:run` passes
- [ ] `npm run typecheck` passes
- [ ] No `test-legacy/` folder in the repo
