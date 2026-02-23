# COG Pipeline Fix Plan (Predictor)

- [x] Add regression test that opens pipeline output via `TileServerState` and verifies decoded f32 tiles look sane
- [x] Add fixture comparison test: pipeline output matches `tests/fixtures/projects/sample-project/tile.cog.tif` (sampled pixels)
- [x] Add metadata assertion test: pipeline output has no TIFF predictor (`gdalinfo` contains no `PREDICTOR=`)
- [x] Fix pipeline: remove `-co PREDICTOR=3` from `rust-backend/src/cog_pipeline.rs`
- [x] Fix pipeline: remove `-co PREDICTOR=3` from `rust-backend/src/processing/cog_pipeline.rs`
- [x] Regenerate `tests/fixtures/projects/sample-project/tile.cog.tif` (no predictor)
- [x] Run `cargo test` (rust-backend)
