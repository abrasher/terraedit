# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Documentation

- [Feature Map](docs/feature-map.md) - Overview of implemented and planned features

## Project Overview

TerraEdit is a Digital Terrain Model (DTM) editor built with Electron, React, and Rust. It uses a hybrid architecture for high-performance non-destructive terrain editing.

## Architecture

### Three-Process Model

1. **Electron Main Process** (`src/main/`)
   - Spawns and manages Rust backend HTTP server
   - Handles native file dialogs, menus, and window management
   - Exposes Electron-only IPC handlers (dialogs, backend URL, logging, menu events)
   - Manages backend lifecycle (startup, graceful shutdown)

2. **React Renderer Process** (`src/renderer/`)
   - React 19 with TypeScript
   - OpenLayers for WebGL map rendering
   - MapContext for distributing map instance to hooks
   - Zustand + Zundo for state management with undo/redo
   - Communicates with main process via IPC bridge (`window.api`) for Electron-only operations

3. **Rust Backend HTTP Server** (`rust-backend/`)
   - Axum HTTP server on dynamic port (OS-assigned)
   - GDAL for raster processing and COG conversion
   - Filesystem-based JSON storage for metadata and edits
   - Real-time tile rendering with edit application

### Data Flow

```
User draws edit → Zustand store → Orval fetch → Rust backend API
                                                            ↓
User pans map → OpenLayers tile request ← Rust tile server ← Apply edits on-the-fly
```

**Critical**: The Rust backend port is **dynamically assigned** at startup. Main process detects it from stdout and provides via `get_backend_url` IPC handler.

## Development Commands

### Setup

```bash
npm install
```

Requires GDAL development libraries:

- macOS: `brew install gdal`
- Linux: `apt-get install libgdal-dev`

### Development

```bash
npm run dev           # Start integrated dev environment with hot reload
```

This runs an integrated development environment with:

- **Rust backend hot-reload**: Auto-rebuilds on `.rs` file changes using cargo-watch
- **Electron auto-restart**: Restarts when Rust backend binary changes
- **Vite HMR**: Hot module replacement for React renderer changes (no full restart)

#### Prerequisites

Install cargo-watch for Rust hot-reload:

```bash
cargo install cargo-watch
```

#### How the Dev Workflow Works

1. Run `npm run dev` and `npm run dev:rust` in separate terminals
2. `cargo-watch` monitors Rust source files and triggers rebuilds
3. electron-vite restarts Electron when the compiled Rust binary changes
4. React/TypeScript changes use Vite's HMR (no full restart needed)

**All changes are applied automatically** - just save your files and see the results.

#### Manual Development Commands

```bash
npm run build:rust              # Build Rust backend once
npm run dev:rust                # Continuous rebuilds (debug)
cd rust-backend && cargo test   # Run Rust unit tests
```

### Build Rust Backend

```bash
cd rust-backend
cargo build              # Debug build (for development)
cargo build --release    # Release build (for production)
cargo test               # Run Rust unit tests
```

### Testing

```bash
# Frontend unit tests (Vitest + React Testing Library)
npm test                 # Watch mode
npm run test:run        # Run once
npm run test:ui         # Vitest UI
npm run test:coverage   # With coverage report

# E2E tests (Playwright)
npm run test:e2e        # Headless mode
npm run test:e2e:ui     # Playwright UI with debugging

# Run all tests
npm run test:all        # Unit + E2E
```

**Test Mode**: E2E tests use `--test-mode` flag which enables test-specific IPC handlers (`test:load-project`, `test:kill-backend`) and returns mock paths for file dialogs.

### Code Quality

```bash
npm run lint            # ESLint (auto-fix)
npm run format          # Prettier
npm run format:check    # Check formatting
npm run typecheck       # TypeScript (node + web configs)
```

### Building for Distribution

```bash
npm run build           # Build frontend + typecheck
npm run build:mac       # macOS universal (arm64 + x64)
npm run build:win       # Windows
npm run build:linux     # Linux
```

Output: `dist/TerraEdit-*.dmg` or platform-specific installer.

## Key Technologies

### Frontend

- **React 19** with React Compiler (babel plugin)
- **OpenLayers 10** - WebGL tile rendering
- **Zustand** - Global state management
- **Zundo** - Undo/redo middleware (temporal store)
- **Tailwind CSS 4** via Vite plugin
- **Radix UI / shadcn** - Component primitives

### Backend (Rust)

- **Axum 0.7** - HTTP framework
- **GDAL** (via georust/gdal) - Raster processing, COG conversion
- **Tokio** - Async runtime
- **Filesystem (JSON)** - Project metadata and edit storage via `project.json` and `edits.geojson`
- **image** crate - Pixel manipulation

## Project Structure

```
src/
├── main/           # Electron main process (Node.js)
│   ├── index.ts    # Backend lifecycle, IPC handlers, menu
│   └── logger.ts   # Winston logger
├── preload/        # Context bridge (IPC API exposed to renderer)
│   └── index.ts
└── renderer/       # React app
    ├── components/ # UI components (MapView.tsx, MapContent.tsx)
    ├── contexts/   # React contexts (MapContext.tsx)
    ├── hooks/map/  # Map-related hooks
    ├── lib/        # Utilities, API clients
    └── stores/     # Zustand stores (project.ts)

rust-backend/
├── src/
│   ├── api/           # Axum route handlers
│   ├── processing/    # COG conversion, hillshade
│   ├── project/       # Project manager, paths, validation
│   ├── storage/       # JSON persistence and GeoJSON handling
│   ├── editing/       # Edit compilation and application
│   │   ├── model.rs   # CompiledEdit types (Berm, Region)
│   │   ├── patch.rs   # Raster patching logic
│   │   └── coords.rs  # Spatial bounds, utilities
│   ├── tile_server/   # Tile rendering
│   ├── main.rs        # HTTP server entry point
│   └── lib.rs
└── Cargo.toml
```

## State Management

### Zustand Store (`src/renderer/src/stores/project.ts`)

**State is split**:

- **Non-undoable**: `projectId`, `cogPath`, `epsg`, `hillshadeEnabled`, `editVersion`
- **Undoable** (via Zundo): `layers`, `editsById`

**Pattern**:

```typescript
const upsertEdit = useProjectStore((state) => state.upsertEdit)
const undo = useUndoWithSync() // Syncs to backend after undo
```

**Critical**: Edit operations must sync to backend. Use hooks like `useUndoWithSync()` which call `syncEditsToBackend()` after state changes.

## MapContext Pattern

Map-related hooks access the OpenLayers map instance via React Context rather than receiving it as a prop.

**Key files**:

- `src/renderer/src/contexts/MapContext.tsx` - Provides `MapProvider`, `useMap()`, `useMapOptional()`
- `src/renderer/src/components/MapContent.tsx` - `useMapContent()` orchestrates all map-dependent hooks

**Context value** (`MapContextValue`):

- `map` - OpenLayers Map instance
- `tileGrid` - TileGrid for COG resolutions
- `serverZByOlZ` - Server zoom level mapping
- `vectorSource` - VectorSource for edit features
- `vectorLayer` - VectorLayer for rendering edits

**Pattern**:

```typescript
// Inside a component wrapped by MapProvider:
const { map, vectorSource } = useMap()

// Hooks use useMap() internally - no need to pass map as prop:
const { colorLayer } = useTileLayers({ projectId, projection, ... })
const { cursorCoords } = useMapInteractions({ colorLayer, undoManager })
```

**Structure**:

1. `useMapInitialization` creates the map and related objects
2. When ready, `MapView` wraps content in `<MapProvider value={{ map, tileGrid, ... }}>`
3. `useMapContent()` inside the provider calls all map-dependent hooks

## IPC Communication

### From Renderer to Main

```typescript
// Defined in src/preload/index.ts, used via window.api
window.api.getBackendUrl()
window.api.showOpenDialog(options)
window.api.log('info', 'message')
```

### From Main to Renderer

```typescript
// Menu actions (src/main/index.ts)
focusedWindow.webContents.send('menu-action', 'undo')
```

Renderer listens via `useEffect`:

```typescript
const unsubscribe = window.api.onMenuAction((action) => {
  // handle action
})
// cleanup: unsubscribe()
```

## Rust Backend API

**Base URL**: Dynamically assigned, retrieved via `get_backend_url` IPC.

### Key Endpoints

| Endpoint                     | Method | Purpose                              |
| ---------------------------- | ------ | ------------------------------------ |
| `/api/dtm/convert`           | POST   | Convert GeoTIFF to COG               |
| `/api/dtm/metadata`          | GET    | Read GeoTIFF metadata (EPSG, extent) |
| `/api/projects/create`       | POST   | Create new project                   |
| `/api/projects/open`         | POST   | Open existing project                |
| `/api/edits/list`            | GET    | List project edits                   |
| `/api/edits/upsert`          | POST   | Add or update edit                   |
| `/api/edits/remove`          | POST   | Delete edit                          |
| `/api/edits/set_layer_order` | POST   | Reorder edit layers                  |
| `/tiles/{z}/{x}/{y}`         | GET    | Render tile with edits applied       |
| `/api/shutdown`              | POST   | Graceful shutdown                    |

## Terrain Editing System

### Edit Types (`rust-backend/src/editing/model.rs`)

1. **Berm** (LineString)
   - Centerline + elevation profile
   - Top width, left/right slopes
   - Applied as elevation buffer around line
   - **TODO**: Slope rendering (currently flat buffer)

2. **Region** (Polygon)
   - Outer ring + holes
   - **Absolute mode**: Set elevation to fixed value
   - **Relative mode**: Offset by delta
   - Edge blending via `blend_distance` parameter

### Edit Application (`rust-backend/src/editing/patch.rs`)

Edits applied **chronologically** by `created_at`. Later edits override earlier for same pixel.

**Optimization**: `EditSession.relevant_edits()` filters by spatial bounds - only processes edits that intersect tile.

**Critical**: All geometry coordinates are in **native CRS** (DTM projection), not Web Mercator.

## Common Patterns

### Adding a New IPC Handler

1. Define types in `src/types/api.ts`
2. Implement handler in `src/main/index.ts` via `IpcListener.handle()`
3. Expose in `src/preload/index.ts` via `IpcEmitter.invoke()`
4. Use in renderer via `window.api.*`

### Backend Development

When modifying Rust backend:

1. Make changes in `rust-backend/src/`
2. Run `cargo build` (or `cargo build --release`)
3. Restart `npm run dev` to use new binary
4. Check logs in Electron DevTools console

**Logging**: Backend logs to stdout/stderr, captured by main process and forwarded to Winston logger.

### Test Development

**Unit tests**: Place next to source file as `*.test.ts` or `*.test.tsx`

**E2E tests**: Use `e2e/*.spec.ts` with Playwright Electron mode

**Test fixtures**: Store in `test-fixtures/` for E2E, loaded via `test:load-project` IPC handler

## Path Aliases

Both TypeScript configs use:

```typescript
'@' | '@renderer' → 'src/renderer/src'
```

## Security

Renderer process runs in **sandbox mode** with:

- `contextIsolation: true`
- `nodeIntegration: false`
- `webSecurity: true`

All Node.js APIs accessed via preload context bridge (`window.api`, `window.testAPI`).

## Performance Considerations

- **Tile caching**: OpenLayers caches tiles client-side
- **Edit versioning**: `editVersion` parameter invalidates tile cache when edits change
- **Spatial filtering**: Only edits intersecting tile bounds are checked
- **COG format**: Enables efficient partial reads for tiled access

## Troubleshooting

### Backend fails to start

1. Check `rust-backend/target/debug/rust-backend` exists
2. Verify GDAL installed: `gdalinfo --version`
3. Check Electron DevTools console for backend stderr

### Tiles not rendering

1. Verify COG conversion succeeded (check project directory for `.cog.tif`)
2. Check Network tab in DevTools for 404s on `/tiles/{z}/{x}/{y}`
3. Ensure `editVersion` is being updated after edits

### Type errors after changes

```bash
npm run typecheck        # Check both node and web configs
npm run typecheck:node   # Main + preload
npm run typecheck:web    # Renderer only
```
