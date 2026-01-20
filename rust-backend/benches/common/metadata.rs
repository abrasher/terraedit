//! Benchmark run metadata collection and serialization.

use serde::Serialize;
use std::fs;
use std::path::Path;
use std::process::Command;

use super::edit_generator::BERM_MATRIX_CAP;
use super::fixtures::cog_fixture_path;

/// Metadata about a benchmark run.
#[derive(Debug, Clone, Serialize)]
pub struct BenchmarkMetadata {
    /// Unique identifier for this run (timestamp_sha)
    pub run_id: String,
    /// ISO 8601 UTC timestamp
    pub timestamp: String,
    /// Full git commit SHA
    pub git_commit: String,
    /// Short git commit SHA (7 chars)
    pub git_short: String,
    /// Whether the working tree has uncommitted changes
    pub git_dirty: bool,
    /// Current branch name (if available)
    pub git_branch: Option<String>,
    /// Machine hostname
    pub hostname: String,
    /// Operating system
    pub os: String,
    /// Number of CPU cores
    pub cpu_cores: usize,
    /// Rust compiler version
    pub rust_version: String,
    /// Path to COG fixture used
    pub cog_path: String,
    /// Canonical tile coordinates (z, x, y)
    pub canonical_tile: (usize, u32, u32),
    /// Berm matrix CAP value
    pub berm_matrix_cap: u32,
}

impl BenchmarkMetadata {
    /// Collect metadata about the current environment.
    pub fn collect(canonical_tile: (usize, u32, u32)) -> Self {
        let timestamp = chrono_timestamp();
        let (git_commit, git_short, git_dirty, git_branch) = git_info();
        let run_id = format!(
            "{}_{}",
            timestamp.replace([':', '-', 'T', 'Z'], ""),
            &git_short
        );

        Self {
            run_id,
            timestamp,
            git_commit,
            git_short,
            git_dirty,
            git_branch,
            hostname: hostname(),
            os: std::env::consts::OS.to_string(),
            cpu_cores: num_cpus::get(),
            rust_version: rust_version(),
            cog_path: cog_fixture_path().display().to_string(),
            canonical_tile,
            berm_matrix_cap: BERM_MATRIX_CAP,
        }
    }

    /// Write metadata to a JSON file in the results directory.
    pub fn write_to_file(&self, results_dir: &Path) -> std::io::Result<std::path::PathBuf> {
        // Ensure results directory exists
        fs::create_dir_all(results_dir)?;

        // Create filename: {timestamp}_{git_short}.json
        let filename = format!(
            "{}_{}.json",
            self.timestamp.replace([':', '-', 'T', 'Z'], ""),
            self.git_short
        );
        let path = results_dir.join(filename);

        let json = serde_json::to_string_pretty(self)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

        fs::write(&path, json)?;

        Ok(path)
    }
}

/// Get current UTC timestamp in ISO 8601 format.
fn chrono_timestamp() -> String {
    // Use std::time for simplicity (avoid chrono dependency)
    // Format: YYYY-MM-DDTHH:MM:SSZ
    let now = std::time::SystemTime::now();
    let duration = now.duration_since(std::time::UNIX_EPOCH).unwrap();
    let secs = duration.as_secs();

    // Calculate date/time components (simplified, not handling leap seconds)
    let days_since_epoch = secs / 86400;
    let time_of_day = secs % 86400;

    let hours = time_of_day / 3600;
    let minutes = (time_of_day % 3600) / 60;
    let seconds = time_of_day % 60;

    // Calculate year, month, day from days since epoch (1970-01-01)
    let (year, month, day) = days_to_ymd(days_since_epoch as i64);

    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, month, day, hours, minutes, seconds
    )
}

/// Convert days since epoch to (year, month, day).
fn days_to_ymd(days: i64) -> (i32, u32, u32) {
    // Simplified algorithm (not 100% accurate for edge cases but good enough for metadata)
    let mut remaining = days;
    let mut year = 1970i32;

    loop {
        let days_in_year = if is_leap_year(year) { 366 } else { 365 };
        if remaining < days_in_year {
            break;
        }
        remaining -= days_in_year;
        year += 1;
    }

    let days_in_months = if is_leap_year(year) {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };

    let mut month = 1u32;
    for days_in_month in days_in_months {
        if remaining < days_in_month {
            break;
        }
        remaining -= days_in_month;
        month += 1;
    }

    let day = (remaining + 1) as u32;

    (year, month, day)
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

/// Get git information from the repository.
fn git_info() -> (String, String, bool, Option<String>) {
    let commit =
        run_command("git", &["rev-parse", "HEAD"]).unwrap_or_else(|| "unknown".to_string());

    let short = if commit.len() >= 7 {
        commit[..7].to_string()
    } else {
        commit.clone()
    };

    let dirty = run_command("git", &["status", "--porcelain"])
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    let branch = run_command("git", &["branch", "--show-current"]);

    (commit, short, dirty, branch)
}

/// Get the machine hostname.
fn hostname() -> String {
    run_command("hostname", &[]).unwrap_or_else(|| "unknown".to_string())
}

/// Get Rust compiler version.
fn rust_version() -> String {
    run_command("rustc", &["--version"]).unwrap_or_else(|| "unknown".to_string())
}

/// Run a command and return stdout as a trimmed string.
fn run_command(cmd: &str, args: &[&str]) -> Option<String> {
    Command::new(cmd)
        .args(args)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::BenchmarkMetadata;
    use std::fs;

    #[test]
    fn test_metadata_collect() {
        let metadata = BenchmarkMetadata::collect((0, 0, 0));

        assert!(!metadata.run_id.is_empty());
        assert!(!metadata.timestamp.is_empty());
        assert!(!metadata.git_commit.is_empty());
        assert!(!metadata.git_short.is_empty());
        assert!(metadata.cpu_cores > 0);
        assert_eq!(metadata.canonical_tile, (0, 0, 0));
        assert_eq!(metadata.berm_matrix_cap, BERM_MATRIX_CAP);
    }

    #[test]
    fn test_metadata_write() {
        let dir = tempdir().unwrap();
        let metadata = BenchmarkMetadata::collect((0, 0, 0));

        let path = metadata.write_to_file(dir.path()).unwrap();

        assert!(path.exists());
        assert!(path.extension().map(|e| e == "json").unwrap_or(false));

        let contents = fs::read_to_string(&path).unwrap();
        assert!(contents.contains("run_id"));
        assert!(contents.contains("timestamp"));
    }

    #[test]
    fn test_timestamp_format() {
        let ts = chrono_timestamp();
        // Should be in format: YYYY-MM-DDTHH:MM:SSZ
        assert!(ts.contains('T'));
        assert!(ts.ends_with('Z'));
        assert_eq!(ts.len(), 20);
    }
}
