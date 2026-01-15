# TerraEdit - Digital Terrain Model Editor

A non-destructive Digital Terrain Model (DTM) editor using COG (Cloud Optimized GeoTIFF) for high-performance rendering and editing. Built with Electron + React + Rust.

## Architecture

TerraEdit uses a hybrid architecture:

- **Frontend**: React + TypeScript + OpenLayers (WebGL)
- **Backend**: Rust HTTP server (Axum) + GDAL
- **IPC**: Electron main process spawns and manages Rust backend
- **Storage**: Local filesystem + Zustand state management

### Data Flow

```
User selects .tif file
  ↓
Electron shows native dialog (main process)
  ↓
Rust backend converts to COG via GDAL
  ↓
OpenLayers WebGLTileLayer requests tiles
  ↓
Rust backend applies edits on-the-fly
  ↓
Modified tiles rendered in browser
```

## Development Setup

### Prerequisites

- Node.js 18+
- Rust 1.70+ with cargo
- GDAL development libraries (macOS: `brew install gdal`)

### Install Dependencies

```bash
cd electron-app
npm install
```

### Development

```bash
npm run dev
```

This starts an integrated development environment with:

- **Rust backend hot-reload**: Auto-rebuilds on `.rs` file changes
- **Electron auto-restart**: Restarts when Rust backend binary changes
- **Vite HMR**: Hot module replacement for React renderer changes

#### Prerequisites

Install cargo-watch for Rust hot-reload:

```bash
cargo install cargo-watch
```

#### How It Works

1. `cargo-watch` monitors Rust source files and triggers rebuilds
2. `chokidar` watches the compiled Rust binary for changes
3. When the binary updates, Electron automatically restarts
4. React/TypeScript changes use Vite's HMR (no full restart needed)

All changes are applied automatically - just save your files and see the results.

### Development (Backend Separate)

Run the Rust backend and Electron/Vite in separate terminals (or WezTerm split panes) on a fixed port:

```bash
npm run dev:separate
```

This script picks an open port, runs `cargo run` with `TERRAEDIT_BACKEND_PORT`, and runs `npm run dev` with the same env var. When `TERRAEDIT_BACKEND_PORT` is set, the Electron main process will not spawn the backend and will wait until it becomes available.

### Build for Distribution

```bash
# macOS (universal: arm64 + x64)
npm run build:mac

# Windows
npm run build:win

# Linux
npm run build:linux
```

Output:

- `dist/TerraEdit-1.0.0.dmg` (macOS installer)
- `dist/TerraEdit-1.0.0.dmg.blockmap` (auto-update metadata)

## Project Structure

```
electron-app/
├── build/              # Icons, entitlements, installer resources
├── e2e/               # Playwright E2E tests
├── rust-backend/       # Rust HTTP server
│   ├── src/
│   │   ├── commands/   # API endpoints
│   │   ├── editing/    # Edit application logic
│   │   └── tile_server/# Tile rendering
│   └── target/        # Compiled binaries
├── src/
│   ├── main/          # Electron main process
│   ├── preload/       # Context bridge
│   └── renderer/     # React frontend
│       ├── components/
│       ├── lib/       # Utilities, API clients
│       └── stores/   # Zustand state
└── electron-builder.yml  # Packaging config
```

## Key Technologies

### Frontend

- **React 19** - UI framework
- **OpenLayers** - WebGL map rendering
- **Zustand** - Global state management
- **Zundo** - Undo/redo middleware
- **Tailwind CSS** - Styling
- **Radix UI** - Component primitives

### Backend (Rust)

- **Axum** - HTTP server framework
- **GDAL** - Raster processing
- **Tokio** - Async runtime

## API

### Rust Backend Endpoints

| Endpoint                     | Method | Description            |
| ---------------------------- | ------ | ---------------------- |
| `/api/dtm/convert`           | POST   | Convert DTM to COG     |
| `/api/dtm/metadata`          | GET    | Get GeoTIFF metadata   |
| `/api/projects/list`         | GET    | List all projects      |
| `/api/projects/create`       | POST   | Create new project     |
| `/api/projects/open`         | POST   | Open existing project  |
| `/api/edits/list`            | GET    | List project edits     |
| `/api/edits/upsert`          | POST   | Add/update edit        |
| `/api/edits/remove`          | POST   | Remove edit            |
| `/api/edits/clear`           | POST   | Clear all edits        |
| `/api/edits/set_layer_order` | POST   | Set edit layer order   |
| `/tiles/{z}/{x}/{y}`         | GET    | Render tile with edits |
| `/api/health`                | GET    | Health check           |
| `/api/shutdown`              | POST   | Graceful shutdown      |

### Electron IPC

| Channel            | Direction       | Purpose              |
| ------------------ | --------------- | -------------------- |
| `get_backend_url`  | Renderer → Main | Get Rust backend URL |
| `show-open-dialog` | Renderer → Main | Open file picker     |
| `show-save-dialog` | Renderer → Main | Save file picker     |
| `menu-action`      | Main → Renderer | Handle menu clicks   |

## Testing

### Unit Tests (Vitest)

```bash
npm test                # Watch mode
npm run test:run       # Run once
npm run test:ui        # UI mode
npm run test:coverage  # With coverage
```

### E2E Tests (Playwright)

```bash
npm run test:e2e       # Run E2E tests
npm run test:e2e:ui    # Playwright UI mode
```

E2E tests use Playwright's Electron mode to test the full application flow.

## Build Artifacts

### macOS Bundle

- **Target**: `dist/TerraEdit-1.0.0.dmg`
- **Architecture**: Universal binary (arm64 + x64)
- **Size**: ~80-100 MB
- **Includes**: Electron runtime + Rust backend + OpenLayers + GDAL libs

### Package Contents

```
TerraEdit.app/
├── Contents/
│   ├── MacOS/
│   │   └── TerraEdit          # Electron executable
│   ├── Resources/
│   │   ├── app.asar          # Frontend code
│   │   └── rust-backend/     # Rust HTTP server
│   └── Info.plist
```

## Troubleshooting

### Rust backend fails to start

1. Check GDAL is installed: `gdalinfo --version`
2. Verify backend binary exists: `ls rust-backend/target/debug/rust-backend`
3. Check backend logs in Electron DevTools console

### Tiles not rendering

1. Open DevTools → Console to check for errors
2. Verify COG conversion completed successfully
3. Check Network tab for failed tile requests

### Build fails with code signing errors

For development builds, code signing is disabled in `electron-builder.yml`:

```yaml
mac:
  notarize: false
```

For production, configure:

```yaml
mac:
  identity: 'Developer ID Application: Your Name'
  provisioningProfile: 'path/to/profile.provisionprofile'
```

## Performance

- **Tile load time**: < 50ms (cached), < 150ms (uncached)
- **Startup time**: < 3 seconds (includes Rust backend spawn)
- **Memory usage**: ~200 MB idle, ~500 MB with large DTM
- **Edit application**: On-the-fly, no re-processing of source

## Contributing

See `AGENTS.md` in parent directory for code style and testing requirements.

## License

[Your License Here]
