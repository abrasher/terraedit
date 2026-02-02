# Testing (Vitest)

This repo uses a split Vitest workspace so tests stay fast and predictable.

Legacy Vitest tests were moved under `test-legacy/` and are reference-only.

## Where tests go

- `tests/main/**`
  - Node environment.
  - Electron main-process code and pure, non-DOM utilities.

- `tests/renderer/**`
  - jsdom environment.
  - Renderer React + browser-like unit tests.
  - No OpenLayers runtime imports.

- `tests/ol/**`
  - jsdom environment, OpenLayers allowed.
  - Use this for OL behavior and cleanup-sensitive integration-ish tests.

## Commands

- `npm run test` - watch main + renderer unit tests
- `npm run test:run` - run main + renderer unit tests once
- `npm run test:run:all` - run main + renderer + ol once
- `npm run test:main` - run Node-only tests
- `npm run test:renderer` - run renderer jsdom tests
- `npm run test:ol` - run OL integration suite

## House rules (please follow these)

- No `ol/*` imports in unit tests.
  - If you need OpenLayers classes, write the test under `tests/ol/`.

- Fetch is fail-fast.
  - In all suites, `fetch` is stubbed to throw by default.
  - If your code calls `fetch`, you must mock it.

- Always clean up.
  - Prefer `try/finally` for anything that patches globals.
  - If you call `vi.useFakeTimers()`, always call `vi.useRealTimers()`.

Concrete example:

```ts
import { mockFetchOnceJson } from '@/test/utils/mockFetch'

it('calls the backend', async () => {
  const restoreFetch = mockFetchOnceJson({ ok: true })
  try {
    // ... call code that uses fetch ...
  } finally {
    restoreFetch()
  }
})
```

## Planning + rewrite guides

Start here:

- `docs/plans/2026-02-01-vitest-test-suite-rewrite.md`

Supporting implementation docs:

- `docs/plans/2026-02-01-vitest-workspace-split.md`
- `docs/plans/2026-02-01-test-harness-and-helpers.md`
- `docs/plans/2026-02-01-unit-test-rewrite-playbook.md`
- `docs/plans/2026-02-01-openlayers-integration-suite.md`

Inventory + checklists:

- `docs/testing/legacy-test-inventory.md`
- `docs/testing/behavior-checklist.md`
