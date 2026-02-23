#!/bin/bash
# Creates test fixtures for E2E tests
# Requires: GDAL (gdal_create, gdal_translate)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR/../projects/sample-project"

echo "Creating test project fixtures in $PROJECT_DIR"

# Check for GDAL
if ! command -v gdal_create &> /dev/null && ! command -v gdal-config &> /dev/null; then
    echo "Warning: GDAL not found. Skipping GeoTIFF generation."
    echo "Install GDAL with: brew install gdal (macOS) or apt-get install gdal-bin (Linux)"
    echo ""
    echo "For testing purposes, you can:"
    echo "1. Manually create a small DTM GeoTIFF and place it at: $PROJECT_DIR/tile.tif"
    echo "2. Or use an existing DTM file from your projects"
    exit 1
fi

# Create sample DTM (2000x2000, elevation range ~159-176m)
echo "Generating synthetic DTM (2000x2000 pixels)..."

# Use Python with numpy and rasterio if available (better synthetic data)
if command -v python3 &> /dev/null && python3 -c "import numpy, rasterio" 2>/dev/null; then
    export PROJECT_DIR
    python3 << 'PYTHON_SCRIPT'
import os
import numpy as np
import rasterio
from rasterio.transform import from_bounds

# Generate synthetic elevation data (gradient with noise)
width, height = 2000, 2000
x = np.linspace(0, 1, width)
y = np.linspace(0, 1, height)
X, Y = np.meshgrid(x, y)

# Create elevation: base gradient + sinusoidal pattern + noise
base = 166.0
gradient = 6.0 * (X + Y) / 2  # Gentle slope
pattern = 3.0 * np.sin(X * np.pi * 3) * np.sin(Y * np.pi * 3)  # Undulations
noise = np.random.normal(0, 1.5, (height, width))  # Random variation

elevation = base + gradient + pattern + noise
elevation = np.clip(elevation, 159, 176).astype(np.float32)

# Define georeferencing
bounds = (612000, 4845000, 613000, 4846000)  # Matches project.json
transform = from_bounds(*bounds, width, height)

# Write GeoTIFF
output_path = os.path.join(os.environ['PROJECT_DIR'], 'tile.tif')
with rasterio.open(
    output_path,
    'w',
    driver='GTiff',
    height=height,
    width=width,
    count=1,
    dtype=elevation.dtype,
    crs='EPSG:26917',
    transform=transform,
    compress='deflate'
) as dst:
    dst.write(elevation, 1)

print(f"Created {output_path}")
print(f"  Size: {width}x{height}")
print(f"  Elevation range: {elevation.min():.1f} - {elevation.max():.1f}m")
PYTHON_SCRIPT

else
    echo "Python with numpy/rasterio not available. Attempting GDAL fallback..."

    # Fallback: Create a simple gradient using GDAL
    gdal_create -of GTiff \
        -a_srs EPSG:26917 \
        -a_ullr 612000 4846000 613000 4845000 \
        -outsize 2000 2000 \
        -ot Float32 \
        -burn 166 \
        "$PROJECT_DIR/tile.tif"

    echo "Created basic DTM (constant elevation). For better test data, install Python with:"
    echo "  pip install numpy rasterio"
fi

# Convert to COG (Cloud Optimized GeoTIFF)
echo "Converting to COG format..."
gdal_translate \
    -of COG \
    -co COMPRESS=DEFLATE \
    -co TILING_SCHEME=GoogleMapsCompatible \
    "$PROJECT_DIR/tile.tif" \
    "$PROJECT_DIR/tile.cog.tif"

echo ""
echo "✅ Test fixtures created successfully!"
echo ""
echo "Files created:"
ls -lh "$PROJECT_DIR"
echo ""
echo "To use in E2E tests:"
echo "  await window.electronAPI.loadTestProject('sample-project')"
