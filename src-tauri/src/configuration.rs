use serde::Serialize;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::Manager;

const DEFAULT_CONFIGURATION: &str = include_str!("../../src/domain/default-config.json");

#[derive(Serialize)]
pub struct ConfigurationFile {
    path: String,
    contents: String,
}

pub(crate) fn read_or_create(path: &Path) -> std::io::Result<String> {
    read_or_create_with_default(path, DEFAULT_CONFIGURATION)
}

pub(crate) fn read_or_create_with_default(
    path: &Path,
    default_contents: &str,
) -> std::io::Result<String> {
    match fs::read_to_string(path) {
        Ok(contents) => return Ok(contents),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let directory = path.parent().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Missing configuration directory",
        )
    })?;
    fs::create_dir_all(directory)?;
    // Publish a complete file without overwriting another instance's configuration.
    let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
    temporary.write_all(default_contents.as_bytes())?;
    temporary.as_file().sync_all()?;
    match temporary.persist_noclobber(path) {
        Ok(_) => {}
        Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error.error),
    }
    fs::read_to_string(path)
}

pub(crate) fn shared_config_path(config_root: &Path, identifier: &str) -> PathBuf {
    let namespace = if identifier.ends_with(".rewrite-test") {
        "com.georg.killteam-match-history.rewrite-test"
    } else {
        "com.georg.killteam-match-history"
    };
    config_root.join(namespace).join("config.json")
}

pub fn shared_configuration_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = app
        .path()
        .config_dir()
        .map_err(|error| format!("Cannot locate the shared configuration directory: {error}"))?;
    Ok(shared_config_path(&root, app.config().identifier.as_str()))
}

#[tauri::command]
pub fn read_configuration(app: tauri::AppHandle) -> Result<ConfigurationFile, String> {
    let path = shared_configuration_path(&app)?;
    let contents = read_or_create(&path)
        .map_err(|error| format!("Cannot read or create {}: {error}", path.display()))?;
    Ok(ConfigurationFile {
        path: path.to_string_lossy().into_owned(),
        contents,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dashboard_and_calculator_share_configuration_while_qa_is_isolated() {
        let root = Path::new("C:/Users/test/AppData/Roaming");
        assert_eq!(
            shared_config_path(root, "com.georg.killteam-match-history"),
            shared_config_path(root, "com.georg.killteam-calculator"),
        );
        assert_ne!(
            shared_config_path(root, "com.georg.killteam-match-history.rewrite-test"),
            shared_config_path(root, "com.georg.killteam-match-history"),
        );
    }

    #[test]
    fn creates_defaults_and_preserves_subsequent_edits() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("nested/config.json");
        assert_eq!(read_or_create(&path).unwrap(), DEFAULT_CONFIGURATION);
        let edited = r#"{"analytics":{"minimumSampleSize":5}}"#;
        fs::write(&path, edited).unwrap();
        assert_eq!(read_or_create(&path).unwrap(), edited);
    }

    #[test]
    fn does_not_replace_invalid_or_empty_existing_files() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        for invalid in ["", "{broken", r#"{"analytics":{"minimumSampleSize":0}}"#] {
            fs::write(&path, invalid).unwrap();
            assert_eq!(read_or_create(&path).unwrap(), invalid);
        }
    }

    #[test]
    fn concurrent_first_reads_see_complete_configuration() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        std::thread::scope(|scope| {
            let handles: Vec<_> = (0..8)
                .map(|_| scope.spawn(|| read_or_create(&path)))
                .collect();
            for handle in handles {
                assert_eq!(handle.join().unwrap().unwrap(), DEFAULT_CONFIGURATION);
            }
        });
    }

    #[test]
    fn reports_filesystem_errors_without_defaulting() {
        let directory = tempfile::tempdir().unwrap();
        assert!(read_or_create(directory.path()).is_err());
    }
}
