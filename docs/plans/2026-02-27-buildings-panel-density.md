# Plan: Map-First Buildings UX + Import Groups

Spec: `docs/specs/buildings-panel-density.md`

## Implementation Steps

1. Add backend effective-height resolver implementing precedence:
   - building override,
   - group override,
   - source/import height,
   - default fallback.
2. Add backend persistence and APIs for import-group summaries and group override mutation.
3. Add backend API to clear building-level override.
4. Regenerate frontend API client/types.
5. Replace sidebar footprint list with `Import Sets` grouped UI.
6. Add map-popup inspector for selected building with per-building actions.
7. Validate typecheck and backend tests.

## Validation

1. Import a large shapefile and verify sidebar shows only import groups.
2. Click map footprint and verify popup supports set/clear override, toggle, remove.
3. Verify height precedence transitions by toggling building and group overrides.
4. Verify clearing building override falls back to group override or import height.
