# Implementation: OpenLayers Integration Suite (Isolated)

This suite exists to validate assumptions about OpenLayers behavior without importing OpenLayers into unit tests.

## Goals

- Keep OpenLayers usage out of unit tests.
- Validate only the minimal behaviors we depend on.
- Prevent OL leaks from impacting unit tests.

## Non-Goals

- We are not re-testing OpenLayers itself.
- We are not doing map rendering correctness here (that is E2E territory).

---

## Suite Rules

1. Tests live under `tests/ol/`.
2. Tests may import `ol/*`.
3. Every test must clean up all created objects.
4. Never rely on implicit GC to reclaim OL objects.

---

## What To Test (Keep This Small)

Suggested test cases:

- Feature ID semantics:
  - `feature.setId(id)` vs `feature.set('id', id)`
  - `vectorSource.getFeatureById(id)` uses setId
- Geometry mutation semantics we rely on:
  - cloning vs shared references
- Event ordering that our code assumes (only if we truly depend on it)

Avoid:

- map rendering tests
- WebGLTileLayer heavy tests

---

## Cleanup Harness

Create a helper used by every OL test, e.g. `tests/ol/olHarness.ts`.

Suggested API:

```ts
export function createOlHarness(): {
  registerDisposable(d: { dispose?: () => void } | null | undefined): void
  registerMap(map: import('ol/Map').default): void
  dispose(): void
}
```

Cleanup responsibilities:

- If a test creates an `ol/Map`, ensure `map.setTarget(null)` on dispose.
- Remove layers/sources if created.
- Call `dispose()` where available.

Example usage:

```ts
import { afterEach } from 'vitest'
import { createOlHarness } from './olHarness'

const h = createOlHarness()

afterEach(() => {
  h.dispose()
})
```

Acceptance:

- [ ] Running `npm run test:ol` twice in a row shows similar memory usage.

---

## Running

```bash
npm run test:ol
```

Recommendation:

- Run on PRs only if stable.
- Always run nightly to detect regressions.
