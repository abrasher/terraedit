# Test Fixtures

This directory contains test data used by E2E tests to avoid relying on native file dialogs.

## Structure

```
tests/fixtures/
├── legacy/
│   └── test-dtm.tif                # Legacy single-raster fixture
├── projects/
│   └── sample-project/              # Small test project for basic E2E tests
│       ├── project.json             # Project metadata
│       ├── tile.tif                 # Small DTM GeoTIFF (512x512)
│       ├── tile.cog.tif             # Pre-converted COG
│       └── edits.geojson            # Sample edits GeoJSON
└── scripts/
    └── create-test-project.sh       # Helper script to generate fixtures
```

## Sample Project Specifications

- **Size**: 2000x2000 pixels
- **Bounds**: UTM extent (612000, 4845000) to (613000, 4846000)
- **Elevation Range**: 159-176 meters
- **CRS**: EPSG:26917 (NAD83 / UTM zone 17N)
- **File Size**: ~16MB uncompressed

## Usage in Tests

Tests can load pre-built projects using the test API:

```typescript
await window.testAPI?.loadTestProject('sample-project')
```

This copies the fixture to the user data directory and opens it, bypassing native dialogs.

## Creating New Fixtures

Run the helper script to generate a new test project:

```bash
./tests/fixtures/scripts/create-test-project.sh
```

This will:

1. Generate a synthetic DTM with realistic elevation data
2. Convert to COG format
3. Create project metadata
4. Add sample edits for testing

## Fixture Characteristics

### sample-project

- **Purpose**: Basic rendering, drawing tools, undo/redo tests
- **Edits**: 3 pre-defined edits (1 berm, 1 cut, 1 fill region)
- **Layers**: Edit layer ordering test data
- **Performance**: Fast rendering (<100ms per tile)
