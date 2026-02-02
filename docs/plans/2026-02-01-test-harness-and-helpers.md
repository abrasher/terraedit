# Implementation: Test Harness + Helpers

This document defines the rules and utilities for the new test suite.

## Goals

- Tests should be isolated (no shared global state).
- Tests should fail fast when they accidentally do real work (network, timers, etc).
- Test helpers should be reusable and consistent.

## Non-Goals

- We are not building a custom test framework.
- We are not trying to mock all of Electron/OpenLayers globally.

---

## Global Rules (Enforce In Review)

1. No module-scope global stubs.
   - Bad: `vi.stubGlobal('fetch', ...)` at the top of a test file.
   - Good: create a helper and call it inside `beforeEach`/the test.
2. Every test file must clean up.
   - Use `afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })` in setup files.
3. Default `fetch` throws.
   - If code calls `fetch`, the test must explicitly mock it.
4. Unit tests do not import OpenLayers.
   - If the behavior is OL-dependent, write it in `tests/ol`.

---

## Setup Files (What They Should/Should Not Do)

### Node setup (`src/test/setupNode.ts`)

Should:

- reset mocks and globals after every test
- keep environment minimal

Should not:

- import React Testing Library
- import jest-dom
- install DOM polyfills

### Renderer setup (`src/renderer/src/test/setupRenderer.ts`)

Should:

- install jest-dom matchers
- run `cleanup()` after every test
- set safe defaults for `fetch`

Should not:

- install Electron/global `window.api` mocks by default

### OL integration setup (`src/renderer/src/test/setupOlIntegration.ts`)

Should:

- install minimal polyfills OL needs (ResizeObserver)
- keep `fetch` fail-fast
- avoid heavy global mocks

---

## Helper Utilities (Create Under `src/test/utils/`)

### 1) Fetch mocking

Create `src/test/utils/mockFetch.ts`.

Requirements:

- A helper that installs a temporary fetch mock and returns a restore function.
- A helper to build `Response` objects.

Suggested API:

```ts
export type FetchCall = {
  input: RequestInfo | URL
  init?: RequestInit
}

export function mockFetchOnceJson(data: unknown, init?: { status?: number }): () => void
export function mockFetch(fn: (call: FetchCall) => Promise<Response> | Response): () => void
```

Acceptance:

- [ ] Tests can mock a single request or multiple requests deterministically.
- [ ] Tests can assert on calls without relying on global state.

### 2) Zustand store reset

Create `src/test/utils/resetStores.ts`.

Requirements:

- Provide a single function that resets all Zustand stores to their initial state.
- Must be callable from `beforeEach`.

Suggested API:

```ts
export function resetAllStores(): void
```

Acceptance:

- [ ] No test order dependence due to store state.

### 3) Electron API mocks (renderer-only)

Create `src/test/utils/mockElectronApi.ts`.

Requirements:

- Provide a helper to install a minimal `window.api`.
- Return restore function.
- Must be opt-in (called by tests that need it).

Suggested API:

```ts
export function installMockWindowApi(overrides?: Partial<Window['api']>): () => void
```

Note:

- The actual `Window` type likely differs; use repo-local types.

### 4) Microtask/timer control

If we need it, create `src/test/utils/flush.ts`:

```ts
export async function flushMicrotasks(): Promise<void>
```

Implementation can be:

```ts
await new Promise((r) => queueMicrotask(r))
```

---

## Example Patterns

### Pattern: Fail-fast fetch

```ts
import { mockFetchOnceJson } from '@/test/utils/mockFetch'

it('calls backend endpoint', async () => {
  const restore = mockFetchOnceJson({ ok: true })
  try {
    // call code
  } finally {
    restore()
  }
})
```

### Pattern: Reset stores

```ts
import { beforeEach } from 'vitest'
import { resetAllStores } from '@/test/utils/resetStores'

beforeEach(() => {
  resetAllStores()
})
```

---

## Review Checklist

- [ ] No OpenLayers imports in unit tests
- [ ] No module-scope global stubs
- [ ] Uses shared helpers (`mockFetch`, store reset, etc.)
- [ ] Cleanup is guaranteed (works even if assertions fail)
