# Implementation: Vitest Workspace Split (Renderer/Main/OL)

This document is a step-by-step guide to splitting our current single Vitest config into three projects.

## Goal

- Renderer tests run in `jsdom`.
- Main/preload/scripts tests run in `node`.
- OpenLayers integration tests run in a dedicated, isolated project.

## Why

- Running node tests in jsdom is expensive and unnecessary.
- OpenLayers-heavy tests need isolation to prevent memory leaks from taking down unit tests.

---

## Step 1: Choose Where New Tests Will Live

To support "rewrite from scratch" without fighting existing files:

- New tests live under `tests/`.
- Legacy tests are moved under `test-legacy/` (Phase 0).

Recommended structure:

```text
tests/
  main/
    **/*.test.ts
  renderer/
    **/*.test.ts
    **/*.test.tsx
  ol/
    **/*.test.ts
```

Notes:

- `tests/ol` is for OpenLayers integration tests only.
- Unit tests should not import OpenLayers.

---

## Step 2: Configure Projects (Vitest 4)

Vitest 4 uses `test.projects` (not `vitest.workspace.ts`).

Update `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: ['./vitest.main.config.ts', './vitest.renderer.config.ts', './vitest.ol.config.ts'],
  },
})
```

Then you can select projects with `--project`:

- Unit tests: `--project main --project renderer`
- All tests (including OL): run without `--project`

---

## Step 3: Add `vitest.main.config.ts` (Node Environment)

Create `vitest.main.config.ts`:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'main',
    environment: 'node',
    globals: true,
    setupFiles: ['./src/test/setupNode.ts'],
    include: ['tests/main/**/*.{test,spec}.ts'],
    exclude: ['node_modules', 'dist', 'out', '.git', '.cache', 'build', 'test-legacy'],
  },
})
```

Guidelines:

- Do not include React plugin here.
- Keep this config minimal.

---

## Step 4: Add `vitest.renderer.config.ts` (JSDOM + React)

Create `vitest.renderer.config.ts`:

```ts
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: ['babel-plugin-react-compiler'],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': new URL('src/renderer/src', import.meta.url).pathname,
      '@renderer': new URL('src/renderer/src', import.meta.url).pathname,
    },
  },
  test: {
    name: 'renderer',
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/renderer/src/test/setupRenderer.ts'],
    include: ['tests/renderer/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', 'dist', 'out', '.git', '.cache', 'build', 'test-legacy'],
  },
})
```

Notes:

- Keep renderer-only DOM shims in `setupRenderer.ts`.
- Do not install Electron mocks in node tests.

---

## Step 5: Add `vitest.ol.config.ts` (Isolated OL Integration)

Create `vitest.ol.config.ts`:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: 'ol',
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/renderer/src/test/setupOlIntegration.ts'],
    include: ['tests/ol/**/*.{test,spec}.ts'],
    exclude: ['node_modules', 'dist', 'out', '.git', '.cache', 'build', 'test-legacy'],

    // This suite is allowed to be slower/heavier.
    // Start conservative; relax later if stable.
    maxWorkers: 1,
  },
})
```

---

## Step 6: Add Setup Files

### 6.1 `src/test/setupNode.ts`

Create `src/test/setupNode.ts`:

```ts
import { afterEach, beforeEach, vi } from 'vitest'

beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('fetch called without mock')
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
```

Notes:

- Keep this file tiny.
- If a node test needs `process.env`, it must restore it.

### 6.2 `src/renderer/src/test/setupRenderer.ts`

Create `src/renderer/src/test/setupRenderer.ts`:

```ts
import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom'

beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('fetch called without mock')
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
```

Notes:

- Do not install `window.api` / Electron mocks here by default.
- Only add DOM polyfills that are truly needed across many renderer tests.

### 6.3 `src/renderer/src/test/setupOlIntegration.ts`

Create `src/renderer/src/test/setupOlIntegration.ts`:

```ts
import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom'

beforeEach(() => {
  // Polyfill ResizeObserver (OpenLayers commonly touches it)
  ;(globalThis as any).ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any

  vi.stubGlobal('fetch', () => {
    throw new Error('fetch called without mock')
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
```

---

## Step 7: Update `package.json` Scripts

Update scripts to use project filters:

- `test`: `vitest --project main --project renderer`
- `test:run`: `vitest run --project main --project renderer`
- `test:run:all`: `vitest run`
- Add:
  - `test:main`: `vitest run -c vitest.main.config.ts`
  - `test:renderer`: `vitest run -c vitest.renderer.config.ts`
  - `test:ol`: `vitest run -c vitest.ol.config.ts`

---

## Step 8: Verification

Run:

```bash
npm run test:main
npm run test:renderer
npm run test:ol
```

Acceptance:

- [ ] Node tests do not have `document` / `window`.
- [ ] Renderer tests have DOM + jest-dom matchers.
- [ ] OL tests run in isolation and do not affect unit tests.

Troubleshooting:

- If alias imports fail in renderer tests, ensure `resolve.alias` is set in `vitest.renderer.config.ts`.
- If a test accidentally calls `fetch`, the default stub should throw; add a mock in that test.
