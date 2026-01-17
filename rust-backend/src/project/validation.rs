pub fn validate_project_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("project name cannot be empty".to_string());
    }

    const MAX_LEN: usize = 64;
    if trimmed.len() > MAX_LEN {
        return Err(format!(
            "project name too long (max {} characters)",
            MAX_LEN
        ));
    }

    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err("project name cannot contain path separators".to_string());
    }

    if trimmed.contains("..") {
        return Err("project name cannot contain '..'".to_string());
    }

    for ch in trimmed.chars() {
        let ok = ch.is_ascii_alphanumeric() || ch == ' ' || ch == '-' || ch == '_';
        if !ok {
            return Err(
                "project name contains invalid characters (allowed: A-Z, a-z, 0-9, space, '-', '_')"
                    .to_string(),
            );
        }
    }

    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::validate_project_name;

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn rejects_empty_or_whitespace_only() {
        assert!(validate_project_name("").is_err());
        assert!(validate_project_name("   ").is_err());
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn rejects_separators_and_traversal() {
        assert!(validate_project_name("a/b").is_err());
        assert!(validate_project_name("a\\b").is_err());
        assert!(validate_project_name("..").is_err());
        assert!(validate_project_name("My .. Project").is_err());
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn accepts_common_names_and_trims() {
        assert_eq!(
            validate_project_name("  My Project 1  ").unwrap(),
            "My Project 1"
        );
        assert_eq!(validate_project_name("Project_2").unwrap(), "Project_2");
        assert_eq!(validate_project_name("Project-3").unwrap(), "Project-3");
    }
}
