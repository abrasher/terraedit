use utoipa::OpenApi;

fn main() {
    let doc = rust_backend::openapi::ApiDoc::openapi();
    println!("{}", serde_json::to_string_pretty(&doc).unwrap());
}
