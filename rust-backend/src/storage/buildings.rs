use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const BUILDINGS_SCHEMA_VERSION_V1: u32 = 1;
pub const DEFAULT_BUILDING_HEIGHT_M: f64 = 5.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoredBuildingRecord {
    pub building_id: String,
    pub enabled: bool,
    pub source_height_m: Option<f64>,
    pub height_m: f64,
    pub height_overridden: bool,
    pub base_ground_m: f64,
    pub roof_elevation_m: f64,
    pub geometry_hash: String,
    pub geometry: serde_json::Value,
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub source_import_id: Option<String>,
    pub source_feature_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoredBuildingsSettings {
    pub schema_version: u32,
    pub default_height_m: f64,
    pub layer_locked: bool,
    pub buildings_version: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoredImportGroupOverride {
    pub group_id: String,
    pub height_override_m: f64,
}

impl Default for StoredBuildingsSettings {
    fn default() -> Self {
        Self {
            schema_version: BUILDINGS_SCHEMA_VERSION_V1,
            default_height_m: DEFAULT_BUILDING_HEIGHT_M,
            layer_locked: false,
            buildings_version: 0,
        }
    }
}

pub fn buildings_path(project_dir: impl AsRef<Path>) -> PathBuf {
    project_dir.as_ref().join("buildings.gpkg")
}

fn open_connection(path: &Path) -> Result<Connection, String> {
    Connection::open(path).map_err(|e| format!("open buildings db {}: {}", path.display(), e))
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS buildings (
          building_id TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL,
          source_height_m REAL,
          height_m REAL NOT NULL,
          height_overridden INTEGER NOT NULL,
          base_ground_m REAL NOT NULL,
          roof_elevation_m REAL NOT NULL,
          geometry_hash TEXT NOT NULL UNIQUE,
          geometry_json TEXT NOT NULL,
          min_x REAL NOT NULL,
          min_y REAL NOT NULL,
          max_x REAL NOT NULL,
          max_y REAL NOT NULL,
          created_at_ms INTEGER NOT NULL,
          updated_at_ms INTEGER NOT NULL,
          source_import_id TEXT,
          source_feature_id TEXT
        );

        CREATE TABLE IF NOT EXISTS buildings_settings (
          singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
          schema_version INTEGER NOT NULL,
          default_height_m REAL NOT NULL,
          layer_locked INTEGER NOT NULL,
          buildings_version INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_buildings_bounds
          ON buildings(min_x, max_x, min_y, max_y);

        CREATE INDEX IF NOT EXISTS idx_buildings_geometry_hash
          ON buildings(geometry_hash);

        CREATE TABLE IF NOT EXISTS building_import_group_overrides (
          group_id TEXT PRIMARY KEY,
          height_override_m REAL NOT NULL
        );
        ",
    )
    .map_err(|e| format!("init buildings schema: {}", e))?;

    let inserted = conn
        .execute(
            "INSERT OR IGNORE INTO buildings_settings (
                singleton_id,
                schema_version,
                default_height_m,
                layer_locked,
                buildings_version
             ) VALUES (1, ?, ?, 0, 0)",
            params![
                BUILDINGS_SCHEMA_VERSION_V1 as i64,
                DEFAULT_BUILDING_HEIGHT_M
            ],
        )
        .map_err(|e| format!("seed buildings_settings: {}", e))?;

    if inserted > 0 {
        log::info!("Initialized buildings_settings defaults");
    }

    Ok(())
}

pub fn ensure_buildings_db(project_dir: impl AsRef<Path>) -> Result<PathBuf, String> {
    let project_dir = project_dir.as_ref();
    fs::create_dir_all(project_dir).map_err(|e| {
        format!(
            "ensure_buildings_db: create project dir {}: {}",
            project_dir.display(),
            e
        )
    })?;

    let path = buildings_path(project_dir);
    let conn = open_connection(&path)?;
    init_schema(&conn)?;
    Ok(path)
}

pub fn load_buildings_data(
    project_dir: impl AsRef<Path>,
) -> Result<
    (
        StoredBuildingsSettings,
        Vec<StoredBuildingRecord>,
        Vec<StoredImportGroupOverride>,
    ),
    String,
> {
    let path = ensure_buildings_db(project_dir)?;
    let conn = open_connection(&path)?;

    let settings = conn
        .query_row(
            "SELECT schema_version, default_height_m, layer_locked, buildings_version
             FROM buildings_settings WHERE singleton_id = 1",
            [],
            |row| {
                Ok(StoredBuildingsSettings {
                    schema_version: row.get::<_, i64>(0)? as u32,
                    default_height_m: row.get(1)?,
                    layer_locked: row.get::<_, i64>(2)? != 0,
                    buildings_version: row.get::<_, i64>(3)? as u64,
                })
            },
        )
        .map_err(|e| format!("load buildings settings from {}: {}", path.display(), e))?;

    let mut stmt = conn
        .prepare(
            "SELECT
                building_id,
                enabled,
                source_height_m,
                height_m,
                height_overridden,
                base_ground_m,
                roof_elevation_m,
                geometry_hash,
                geometry_json,
                min_x,
                min_y,
                max_x,
                max_y,
                created_at_ms,
                updated_at_ms,
                source_import_id,
                source_feature_id
             FROM buildings",
        )
        .map_err(|e| {
            format!(
                "prepare load buildings query from {}: {}",
                path.display(),
                e
            )
        })?;

    let rows = stmt
        .query_map([], |row| {
            let geometry_json: String = row.get(8)?;
            let geometry: serde_json::Value =
                serde_json::from_str(&geometry_json).map_err(|_| rusqlite::Error::InvalidQuery)?;

            Ok(StoredBuildingRecord {
                building_id: row.get(0)?,
                enabled: row.get::<_, i64>(1)? != 0,
                source_height_m: row.get(2)?,
                height_m: row.get(3)?,
                height_overridden: row.get::<_, i64>(4)? != 0,
                base_ground_m: row.get(5)?,
                roof_elevation_m: row.get(6)?,
                geometry_hash: row.get(7)?,
                geometry,
                min_x: row.get(9)?,
                min_y: row.get(10)?,
                max_x: row.get(11)?,
                max_y: row.get(12)?,
                created_at_ms: row.get::<_, i64>(13)? as u64,
                updated_at_ms: row.get::<_, i64>(14)? as u64,
                source_import_id: row.get(15)?,
                source_feature_id: row.get(16)?,
            })
        })
        .map_err(|e| format!("query buildings from {}: {}", path.display(), e))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| format!("decode buildings row from {}: {}", path.display(), e))?);
    }

    let mut group_stmt = conn
        .prepare(
            "SELECT group_id, height_override_m
             FROM building_import_group_overrides",
        )
        .map_err(|e| {
            format!(
                "prepare load group overrides query from {}: {}",
                path.display(),
                e
            )
        })?;

    let group_rows = group_stmt
        .query_map([], |row| {
            Ok(StoredImportGroupOverride {
                group_id: row.get(0)?,
                height_override_m: row.get(1)?,
            })
        })
        .map_err(|e| format!("query group overrides from {}: {}", path.display(), e))?;

    let mut group_overrides = Vec::new();
    for row in group_rows {
        group_overrides.push(
            row.map_err(|e| format!("decode group override row from {}: {}", path.display(), e))?,
        );
    }

    Ok((settings, out, group_overrides))
}

pub fn save_buildings_data(
    project_dir: impl AsRef<Path>,
    settings: &StoredBuildingsSettings,
    records: &[StoredBuildingRecord],
    group_overrides: &[StoredImportGroupOverride],
) -> Result<(), String> {
    let path = ensure_buildings_db(project_dir)?;
    let mut conn = open_connection(&path)?;

    let tx = conn
        .transaction()
        .map_err(|e| format!("begin buildings save transaction {}: {}", path.display(), e))?;

    tx.execute(
        "UPDATE buildings_settings
         SET schema_version = ?, default_height_m = ?, layer_locked = ?, buildings_version = ?
         WHERE singleton_id = 1",
        params![
            settings.schema_version as i64,
            settings.default_height_m,
            if settings.layer_locked { 1 } else { 0 },
            settings.buildings_version as i64,
        ],
    )
    .map_err(|e| format!("update buildings_settings {}: {}", path.display(), e))?;

    tx.execute("DELETE FROM buildings", [])
        .map_err(|e| format!("clear buildings {}: {}", path.display(), e))?;

    tx.execute("DELETE FROM building_import_group_overrides", [])
        .map_err(|e| format!("clear group overrides {}: {}", path.display(), e))?;

    {
        let mut insert_stmt = tx
            .prepare(
                "INSERT INTO buildings (
                    building_id,
                    enabled,
                    source_height_m,
                    height_m,
                    height_overridden,
                    base_ground_m,
                    roof_elevation_m,
                    geometry_hash,
                    geometry_json,
                    min_x,
                    min_y,
                    max_x,
                    max_y,
                    created_at_ms,
                    updated_at_ms,
                    source_import_id,
                    source_feature_id
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| format!("prepare buildings insert {}: {}", path.display(), e))?;

        for record in records {
            let geometry_json = serde_json::to_string(&record.geometry).map_err(|e| {
                format!("serialize building geometry {}: {}", record.building_id, e)
            })?;
            insert_stmt
                .execute(params![
                    record.building_id,
                    if record.enabled { 1 } else { 0 },
                    record.source_height_m,
                    record.height_m,
                    if record.height_overridden { 1 } else { 0 },
                    record.base_ground_m,
                    record.roof_elevation_m,
                    record.geometry_hash,
                    geometry_json,
                    record.min_x,
                    record.min_y,
                    record.max_x,
                    record.max_y,
                    record.created_at_ms as i64,
                    record.updated_at_ms as i64,
                    record.source_import_id,
                    record.source_feature_id,
                ])
                .map_err(|e| format!("insert building {}: {}", record.building_id, e))?;
        }
    }

    {
        let mut group_insert_stmt = tx
            .prepare(
                "INSERT INTO building_import_group_overrides (
                    group_id,
                    height_override_m
                 ) VALUES (?, ?)",
            )
            .map_err(|e| format!("prepare group override insert {}: {}", path.display(), e))?;

        for group_override in group_overrides {
            group_insert_stmt
                .execute(params![
                    group_override.group_id,
                    group_override.height_override_m,
                ])
                .map_err(|e| format!("insert group override {}: {}", group_override.group_id, e))?;
        }
    }

    tx.commit()
        .map_err(|e| format!("commit buildings save {}: {}", path.display(), e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_and_roundtrips_data() {
        let temp = tempfile::tempdir().expect("tempdir");
        let project_dir = temp.path().join("p1");

        let path = ensure_buildings_db(&project_dir).expect("ensure db");
        assert!(path.ends_with("buildings.gpkg"));

        let mut settings = StoredBuildingsSettings::default();
        settings.layer_locked = true;
        settings.buildings_version = 9;

        let records = vec![StoredBuildingRecord {
            building_id: "b1".to_string(),
            enabled: true,
            source_height_m: Some(4.0),
            height_m: 5.0,
            height_overridden: false,
            base_ground_m: 100.0,
            roof_elevation_m: 105.0,
            geometry_hash: "abc".to_string(),
            geometry: serde_json::json!({
                "type": "Polygon",
                "coordinates": [[[0.0,0.0],[1.0,0.0],[1.0,1.0],[0.0,0.0]]]
            }),
            min_x: 0.0,
            min_y: 0.0,
            max_x: 1.0,
            max_y: 1.0,
            created_at_ms: 1,
            updated_at_ms: 2,
            source_import_id: Some("imp-1".to_string()),
            source_feature_id: Some("feat-1".to_string()),
        }];

        let group_overrides = vec![StoredImportGroupOverride {
            group_id: "imp-1".to_string(),
            height_override_m: 8.5,
        }];

        save_buildings_data(&project_dir, &settings, &records, &group_overrides)
            .expect("save buildings");

        let (loaded_settings, loaded_records, loaded_group_overrides) =
            load_buildings_data(&project_dir).expect("load buildings");
        assert_eq!(loaded_settings, settings);
        assert_eq!(loaded_records, records);
        assert_eq!(loaded_group_overrides, group_overrides);
    }
}
