# TerraEdit Roadmap

This document captures the current product roadmap for TerraEdit.

Principles:

- Performance is always the top priority (tile rendering and UI responsiveness).
- TerraEdit is optimized for HEC-RAS / hydraulic modeling workflows.
- Terrain branching and dynamic edit dependencies are core features; design the architecture around them.

## Architecture & Performance (Always Priority)

### Tile Rendering

- Stop terrain flashing on edit (double-buffer tile layers):
  - Add a new tile layer for the updated `editVersion`.
  - Wait for tiles in the viewport (or a threshold) to load.
  - Swap visibility/remove the old layer.
- Incremental tile invalidation:
  - Invalidate only tiles whose bounds intersect changed edits (avoid global refresh).
- Caching of tile edits:
  - Cache compiled edits / per-tile edit sessions.
  - Cache intermediate results for branched terrains (base -> derived).
- Performance benchmarking:
  - Track tile render latency (p50/p95), cache hit rate, and memory.
  - Establish baseline datasets and regression checks.

### Branching Terrains (Core)

- Terrain branching:
  - Create Terrain B derived from Terrain A.
  - If Terrain A updates, dependent terrains update deterministically.
  - Only one terrain is active at a time (optionally two for comparison view).
- Cached base + edits on top:
  - Cache the base terrain state for a branch, then apply incremental edits.
  - Prefer a high-performance approach; fall back to lazy evaluation only if needed.
- Edit dependencies / dynamic elevations:
  - Allow an edit parameter (e.g., target elevation) to reference upstream terrain or another edit output.
  - Example: a T-shaped berm where the vertical berm's top is "dynamic" based on the horizontal berm.
  - Define dependency graphs and invalidation rules.

### UI Performance

- Keep interactions fast under large edit counts:
  - Virtualize large lists (layers, cross-sections).
  - Avoid re-render cascades (stable selectors, memoization).
  - Use throttling/debouncing where appropriate.
- Offload heavy work:
  - Move expensive computations to Rust backend or Web Workers where practical.

## Channel Editor

### Channel Wizard (Designer)

- A wizard/designer to generate channel edits from parametric shapes:
  - Trapezoid
  - V-channel
  - Rectangular
  - Compound shapes (e.g., low-flow + overbank benches)
- Visual preview and sensible defaults.
- Output integrates with the existing channel cross-section model.

### Cross-Section Editing Improvements

- Better cross-section table:
  - Spreadsheet-like editing behavior using TanStack Table + custom cell editors.
  - Fast keyboard navigation, copy/paste, fill handle (where feasible).
  - Strong validation and clear error states.
- Better cross-section graph editor:
  - Smooth dragging, snapping, zoom/pan.
  - Add/remove points with good affordances.
  - Clear separation of terrain (sampled) vs edited profile.

### Multiple Cross-Sections Along Path

- Support multiple cross-sections along the channel centerline.
- UX for managing cross-sections:
  - Add at stations along the path.
  - List view with stationing and quick jump.
  - Map markers/handles for cross-section locations.
- Interpolation across multiple cross-sections:
  - Define rules for differing widths and point counts.
  - Keep performance predictable.

## Analysis & Visualization

### Cross-Section Profiles Anywhere

- Draw an arbitrary profile line and generate an elevation profile.
- Show original vs edited terrain profiles.
- Export profile data (CSV/JSON).

### Comparison View

- Compare two terrain states:
  - Slider (wipe) or side-by-side.
  - Support comparing branches/snapshots.
- Difference visualization:
  - Cut/fill heat map.
  - Optional contours of difference.

### Measurement & Reporting

- Cut/fill volume calculation:
  - Per edit and total.
  - Reporting by layer and by grouped operations.
- Measurement tools:
  - Distance
  - Area
  - Slope
- Elevation query:
  - Click to read elevation (original and edited).

## Hydraulic Structures

- Weirs / dams / levees:
  - Crest profile.
  - Side slopes.
  - Hydraulic semantics and metadata.
- Bridge / roadway:
  - Deck geometry and alignment.
  - Piers into terrain.
  - Abutments and approach grading.

## Area-Based Edits

### Control Points Surface (TIN)

- Add control points within an area.
- Generate a surface via TIN (or similar) and apply to the terrain.
- Good UX for editing points and constraints.

### Bathymetric Lake Editor

- Define lake boundary.
- Define bathymetry:
  - Depth contours, or
  - Parametric bowl, or
  - Control points.
- Smooth shoreline transition.

### Grading / Cut-Fill Areas

- Define target surfaces:
  - Constant elevation
  - Plane/slope
  - Multi-plane pads
- Optional cut/fill balancing constraints.

### Terrain Filters

- Define area filters for model stability:
  - Smoothing
  - Spike/outlier flattening
  - Noise removal
- Clear visualization of filtered areas.

## Other Edit Types

- Push/pull terrain editor (interactive sculpting).
- Houses / structures:
  - Place houses/footprints and integrate with terrain.
  - Pads/foundations as needed.

## Export & Integration

- Export edited terrain:
  - GeoTIFF export (full extent or clipped).
  - Preserve projection/resolution.
- HEC-RAS integration:
  - Export terrain in compatible formats.
  - Export geometry where applicable (cross-sections, breaklines).
  - Consider import of existing HEC-RAS geometry as follow-on.

## General Components & UX

- Spreadsheet-quality table component (built on TanStack Table):
  - Reusable for cross-sections, control points, and future editors.
- Better layer editor:
  - Grouping/folders.
  - Bulk operations.
  - Better drag-and-drop.
- Snapshots:
  - Named terrain states.
  - Fast switching.
  - Works alongside branching (lighter-weight checkpoints).

## Known Fixes

- Stop terrain flashing when edits are made (tile layer swap / double-buffering).
