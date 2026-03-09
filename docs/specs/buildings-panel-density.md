# Buildings Map-First UX and Import Groups Spec

**Status**: In progress  
**Date**: 2026-02-27

## Problem

Imported datasets can contain hundreds to thousands of footprints. A per-footprint sidebar card model does not scale and overwhelms the panel.

## Goals

1. Move per-building editing to map-click contextual popup.
2. Replace per-footprint sidebar listing with import-set grouping.
3. Implement deterministic height resolution priority:
   - building-level override,
   - import-group override,
   - source/imported height,
   - project default height fallback.
4. Preserve existing mutation semantics and undo integration.

## UX Decisions

1. Sidebar `Buildings` tab shows `Import Sets` (one row per `source_import_id`) plus a `Manual` row for drawn buildings.
2. Import set rows expose aggregate stats and group-level height override controls.
3. Map click on a footprint opens a popup editor near the selected geometry.
4. Popup contains per-building actions:
   - enabled toggle,
   - set building override height,
   - clear building override,
   - remove footprint.
5. The sidebar does not render all footprints by default.

## Data and API Decisions

1. Backend exposes import-group summaries for panel rendering.
2. Backend persists import-group override heights keyed by group id.
3. Backend exposes mutation to set/clear group override height.
4. Backend exposes mutation to clear building-level override.
5. Import pipeline no longer marks imported rows as building-overridden by default.

## Acceptance Criteria

1. Importing 1000+ buildings keeps sidebar size bounded by import-group count, not footprint count.
2. Clicking a building on map opens a popup and supports edit/toggle/remove actions.
3. Height precedence is applied exactly in this order:
   - building override,
   - group override,
   - import/source height,
   - default height.
4. Clearing a building override returns that building to inherited precedence resolution.
5. Group override updates all non-building-overridden footprints in that group.
6. Typecheck and backend tests pass.
