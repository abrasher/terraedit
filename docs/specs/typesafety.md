# Type Safety Specification

## Overview

TerraEdit enforces strict TypeScript type safety to prevent regressions, especially from LLM-generated code. This specification defines how type safety is achieved across the frontend, backend API boundary, and Electron IPC layer.

## Goals

- **Compile-time guarantees**: Catch type errors before runtime
- **API contract enforcement**: Frontend and backend types match exactly
- **Minimal `any`/`unknown`**: Explicit types everywhere except test mocks
- **Single source of truth**: Types flow from backend OpenAPI schema to frontend

## Architecture

### Type Flow

```text
Rust structs                    Frontend TypeScript
     │                                  ▲
     │ #[derive(ToSchema)]              │
     │ #[serde(rename_all = "camelCase")]
     ▼                                  │
OpenAPI JSON ──────────────────► Orval codegen
(openapi.json)                   (schemas + fetch functions)
```

### Three Boundaries

1. **Rust ↔ JSON**: Controlled by serde attributes
2. **OpenAPI ↔ TypeScript**: Controlled by Orval codegen
3. **Renderer ↔ Main Process**: Controlled by typed IPC

## Naming Convention

**All API property names use camelCase.**

Rust structs use snake_case internally but serialize to camelCase:

```rust
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub project_id: String,  // JSON: "projectId"
    pub updated_at: u64,     // JSON: "updatedAt"
}
```

Frontend receives camelCase directly from Orval-generated types:

```typescript
interface ProjectSummary {
  projectId: string
  updatedAt: number
}
```

## Backend Communication

### Direct HTTP (Preferred)

The renderer communicates **directly** with the Rust backend via HTTP. Orval-generated functions handle all API calls:

```typescript
import { listProjects, createProject } from '@/lib/api/generated'

const projects = await listProjects()
const result = await createProject({ data: { name, dtmPath } })
```

The `fetcher.ts` mutator makes HTTP requests directly to the backend URL.

### IPC (Electron-Only Operations)

IPC is used **only** for operations that require Electron's main process:

| Operation        | Why IPC Required                      |
| ---------------- | ------------------------------------- |
| `getBackendUrl`  | Main process owns the spawned backend |
| `showOpenDialog` | Native file dialog                    |
| `showSaveDialog` | Native file dialog                    |
| `log`            | Winston logger in main process        |
| `menuAction`     | Menu events from main → renderer      |

**Do NOT use IPC to proxy HTTP requests to the backend.** This adds latency and duplicates type definitions.

## IPC Type Safety

IPC channels are typed using `@electron-toolkit/typed-ipc`:

```typescript
// Main process
type IpcHandlers = {
  get_backend_url: () => Promise<string | null>
  'show-open-dialog': (options: OpenDialogOptions) => Promise<string | null>
}

const ipc = new IpcListener<IpcHandlers>()
ipc.handle('get_backend_url', async () => backendURL)
```

```typescript
// Preload
const emitter = new IpcEmitter<IpcHandlers>()
const api = {
  getBackendUrl: () => emitter.invoke('get_backend_url'),
}
```

Channel names and argument/return types are compile-time checked.

## TypeScript Configuration

### Strict Settings

```json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitAny": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true
  }
}
```

**`noUncheckedIndexedAccess`**: Array indexing returns `T | undefined`. Use `.at()` or default values:

```typescript
const arr = [1, 2, 3]
const first = arr[0] // number | undefined
const safe = arr[0] ?? 0 // number (with default)
const [a = 0, b = 0] = arr // Destructure with defaults
```

Note: `useState` and other tuple returns are unaffected.

### ESLint Rules

```javascript
{
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-unsafe-assignment': 'error',
  '@typescript-eslint/no-unsafe-member-access': 'error',
  '@typescript-eslint/no-unsafe-call': 'error',
  '@typescript-eslint/no-unsafe-return': 'error',
  '@typescript-eslint/no-unsafe-argument': 'error',
}
```

Test files (`*.test.ts`, `*.test.tsx`) are exempt from these rules to allow mocking.

## Orval Configuration

Orval generates plain fetch functions (not React Query hooks):

```typescript
// orval.config.ts
{
  client: 'fetch',
  override: {
    mutator: {
      path: 'src/renderer/src/lib/api/fetcher.ts',
      name: 'fetcher',
    },
  },
}
```

Generated output:

- `lib/api/generated/schemas/` - TypeScript interfaces matching OpenAPI
- `lib/api/generated/index.ts` - Typed fetch functions

## Testing

Test files may use `any`/`unknown` for mocking. This is acceptable because:

1. Mocks are isolated to test scope
2. Real code paths still enforce types
3. Strictness in tests creates maintenance burden without safety benefit

## Acceptance Criteria

- [ ] No `any` types in non-test source files
- [ ] All API calls use Orval-generated functions
- [ ] IPC limited to Electron-only operations
- [ ] `npm run typecheck` passes with strict settings
- [ ] `npm run lint` passes with strict ESLint rules
- [ ] Rust structs use `#[serde(rename_all = "camelCase")]`
- [ ] Frontend types match backend exactly (no manual transformations)
