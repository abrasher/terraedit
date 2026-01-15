# OpenAPI + Orval Codegen Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Generate OpenAPI from Axum and use orval to generate TanStack Query hooks + schemas for the renderer, keeping API types in sync.

**Architecture:** Annotate Axum handlers/DTOs with `utoipa` to emit an OpenAPI schema via a small Rust binary. Generate `rust-backend/openapi.json`, check it into version control, and run orval to emit TanStack Query hooks using a custom fetcher that resolves the dynamic backend URL over IPC.

**Tech Stack:** Axum 0.7, utoipa, orval, @tanstack/react-query, Vitest.

---

### Task 1: Add OpenAPI schema generation (Rust)

**Files:**

- Modify: `rust-backend/Cargo.toml`
- Modify: `rust-backend/src/lib.rs`
- Modify: `rust-backend/src/api/dtm.rs`
- Modify: `rust-backend/src/api/projects.rs`
- Modify: `rust-backend/src/api/edits.rs`
- Modify: `rust-backend/src/cog_pipeline.rs`
- Modify: `rust-backend/src/project/schema.rs`
- Modify: `rust-backend/src/storage/edits.rs`
- Modify: `rust-backend/src/editing/mod.rs`
- Modify: `rust-backend/src/editing/coords.rs`
- Create: `rust-backend/src/openapi.rs`
- Create: `rust-backend/src/bin/openapi.rs`
- Test: `rust-backend/tests/openapi.rs`

**Step 1: Write the failing test**

```rust
use rust_backend::openapi::ApiDoc;
use utoipa::OpenApi;

#[test]
fn openapi_includes_core_paths() {
    let doc = ApiDoc::openapi();
    assert!(doc.paths.paths.contains_key("/api/projects/list"));
    assert!(doc.paths.paths.contains_key("/api/edits/upsert"));
}
```

**Step 2: Run test to verify it fails**
Run: `cd rust-backend && cargo test`
Expected: FAIL with `ApiDoc` missing

**Step 3: Write minimal implementation**

```toml
# rust-backend/Cargo.toml
utoipa = { version = "4", features = ["axum_extras", "serde_json"] }
```

```rust
// rust-backend/src/openapi.rs
use utoipa::OpenApi;

#[derive(OpenApi)]
#[openapi(
    paths(
        crate::api::dtm::dtm_metadata,
        crate::api::dtm::dtm_to_cog,
        crate::api::projects::list_projects,
        crate::api::projects::create_project,
        crate::api::projects::open_project,
        crate::api::projects::update_project,
        crate::api::edits::list_edits,
        crate::api::edits::upsert_edit,
        crate::api::edits::remove_edit,
        crate::api::edits::clear_project_edits,
        crate::api::edits::set_layer_order,
    ),
    components(
        schemas(
            crate::api::dtm::MetadataParams,
            crate::api::dtm::ConvertInput,
            crate::api::dtm::ConvertResult,
            crate::api::projects::ProjectSummary,
            crate::api::projects::CreateProjectRequest,
            crate::api::projects::OpenProjectRequest,
            crate::api::projects::ProjectOpenResponse,
            crate::api::projects::UpdateProjectRequest,
            crate::api::projects::UpdateProjectResponse,
            crate::api::edits::UpsertEditInput,
            crate::api::edits::UpsertEditResponse,
            crate::api::edits::EditVersionResponse,
            crate::api::edits::ProjectEditStateResponse,
            crate::api::edits::RemoveEditParams,
            crate::api::edits::ListEditsParams,
            crate::api::edits::ClearProjectEditsParams,
            crate::api::edits::SetLayerOrderInput,
            crate::storage::edits::EditFeature,
            crate::storage::edits::EditProperties,
            crate::storage::edits::BermProperties,
            crate::storage::edits::RegionProperties,
            crate::project::schema::ProjectJson,
            crate::project::schema::LayerEntry,
            crate::editing::ViewportContext,
            crate::editing::coords::NativeBounds,
            crate::cog_pipeline::CogMetadata,
        )
    )
)]
pub struct ApiDoc;
```

```rust
// rust-backend/src/bin/openapi.rs
use utoipa::OpenApi;

fn main() {
    let doc = rust_backend::openapi::ApiDoc::openapi();
    println!("{}", serde_json::to_string_pretty(&doc).unwrap());
}
```

**Step 4: Run test to verify it passes**
Run: `cd rust-backend && cargo test`
Expected: PASS

**Step 5: Commit**

```bash
git add rust-backend

git commit -m "feat: add openapi schema generator"
```

---

### Task 2: Add orval config + custom fetcher (renderer)

**Files:**

- Modify: `package.json`
- Create: `orval.config.ts`
- Create: `src/renderer/src/lib/api/fetcher.ts`
- Test: `src/renderer/src/lib/api/fetcher.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, it, expect, vi } from 'vitest'
import { fetcher } from './fetcher'

describe('fetcher', () => {
  it('prefixes backend base URL', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue('http://127.0.0.1:1234')
    ;(window as any).api = { getBackendUrl }
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchSpy)

    await fetcher('/api/projects/list', { method: 'GET' })

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/api/projects/list',
      expect.objectContaining({ method: 'GET' })
    )
  })
})
```

**Step 2: Run test to verify it fails**
Run: `npm run test:run`
Expected: FAIL with module not found

**Step 3: Write minimal implementation**

```ts
// src/renderer/src/lib/api/fetcher.ts
export async function fetcher<T>(url: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = await window.api.getBackendUrl()
  if (!baseUrl) throw new Error('Backend not available')

  const response = await fetch(`${baseUrl}${url}`, options)
  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || response.statusText)
  }

  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
```

```ts
// orval.config.ts
import { defineConfig } from 'orval'

export default defineConfig({
  terraedit: {
    input: 'rust-backend/openapi.json',
    output: {
      target: 'src/renderer/src/lib/api/generated/index.ts',
      schemas: 'src/renderer/src/lib/api/generated/schemas',
      client: 'react-query',
      mode: 'split',
      override: {
        mutator: {
          path: 'src/renderer/src/lib/api/fetcher.ts',
          name: 'fetcher',
        },
      },
    },
  },
})
```

**Step 4: Run test to verify it passes**
Run: `npm run test:run`
Expected: PASS

**Step 5: Commit**

```bash
git add package.json orval.config.ts src/renderer/src/lib/api/fetcher.ts

git commit -m "feat: add orval config and fetcher"
```

---

### Task 3: Generate hooks + check in OpenAPI + orval output

**Files:**

- Modify: `package.json`
- Create: `rust-backend/openapi.json`
- Create: `src/renderer/src/lib/api/generated/index.ts`
- Create: `src/renderer/src/lib/api/generated/schemas/*`
- Test: `src/renderer/src/lib/api/generated.test.ts`

**Step 1: Write the failing test**

```ts
import { describe, it, expectTypeOf } from 'vitest'
import type { useListProjects } from './generated'

describe('generated hooks', () => {
  it('exports list projects hook', () => {
    expectTypeOf(useListProjects).toBeFunction()
  })
})
```

**Step 2: Run test to verify it fails**
Run: `npm run test:run`
Expected: FAIL with module not found

**Step 3: Write minimal implementation**

```json
"scripts": {
  "gen:openapi": "cargo run --manifest-path rust-backend/Cargo.toml --bin openapi > rust-backend/openapi.json",
  "gen:api": "npm run gen:openapi && orval"
}
```

Run: `npm run gen:api`

**Step 4: Run test to verify it passes**
Run: `npm run test:run`
Expected: PASS

**Step 5: Commit**

```bash
git add rust-backend/openapi.json src/renderer/src/lib/api/generated

git commit -m "feat: generate openapi hooks"
```

---

### Task 4: Wire QueryClientProvider

**Files:**

- Create: `src/renderer/src/lib/query-client.tsx`
- Modify: `src/renderer/src/main.tsx`
- Test: `src/renderer/src/lib/query-client.test.tsx`

**Step 1: Write the failing test**

```tsx
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { useQueryClient } from '@tanstack/react-query'
import { AppQueryClientProvider } from './query-client'

const Probe = () => {
  const client = useQueryClient()
  return <div data-testid="client">{client ? 'yes' : 'no'}</div>
}

describe('AppQueryClientProvider', () => {
  it('provides a query client', () => {
    const { getByTestId } = render(
      <AppQueryClientProvider>
        <Probe />
      </AppQueryClientProvider>
    )

    expect(getByTestId('client').textContent).toBe('yes')
  })
})
```

**Step 2: Run test to verify it fails**
Run: `npm run test:run`
Expected: FAIL with module not found

**Step 3: Write minimal implementation**

```tsx
// src/renderer/src/lib/query-client.tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PropsWithChildren } from 'react'

const queryClient = new QueryClient()

export function AppQueryClientProvider({ children }: PropsWithChildren) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
```

```tsx
// src/renderer/src/main.tsx
import { AppQueryClientProvider } from './lib/query-client'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppQueryClientProvider>
      <App />
    </AppQueryClientProvider>
  </StrictMode>
)
```

**Step 4: Run test to verify it passes**
Run: `npm run test:run`
Expected: PASS

**Step 5: Commit**

```bash
git add src/renderer/src/main.tsx src/renderer/src/lib/query-client.tsx

git commit -m "feat: add query client provider"
```
