use rust_backend::openapi::ApiDoc;
use utoipa::OpenApi;

// TODO: Re-enable after edit-persistence spec implementation
#[test]
#[ignore]
fn openapi_includes_core_paths() {
    let doc = ApiDoc::openapi();
    assert!(doc.paths.paths.contains_key("/api/projects/list"));
    assert!(doc.paths.paths.contains_key("/api/edits/upsert"));
}

// TODO: Re-enable after edit-persistence spec implementation
#[test]
#[ignore]
fn writes_openapi_json() {
    let temp_dir = tempfile::tempdir().unwrap();
    let path = temp_dir.path().join("openapi.json");

    rust_backend::openapi::write_openapi_json(&path).unwrap();

    let contents = std::fs::read_to_string(path).unwrap();
    let json: serde_json::Value = serde_json::from_str(&contents).unwrap();
    let paths = json.get("paths").and_then(|value| value.as_object()).unwrap();

    assert!(paths.contains_key("/api/projects/list"));
}
