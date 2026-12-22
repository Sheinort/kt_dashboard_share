use serde::Serialize;
use std::path::PathBuf;

const DEFAULT_LOOKUP_OPTIONS: &str = include_str!("../../src/domain/lookup-options.txt");

#[derive(Serialize)]
pub struct LookupOptionsFile {
    path: String,
    contents: String,
}

fn lookup_options_path(configuration_path: PathBuf) -> PathBuf {
    configuration_path.with_file_name("kill-team-options.txt")
}

#[tauri::command]
pub fn read_lookup_options(app: tauri::AppHandle) -> Result<LookupOptionsFile, String> {
    let path = lookup_options_path(crate::configuration::shared_configuration_path(&app)?);
    let contents = crate::configuration::read_or_create_with_default(&path, DEFAULT_LOOKUP_OPTIONS)
        .map_err(|error| format!("Cannot read or create {}: {error}", path.display()))?;
    Ok(LookupOptionsFile {
        path: path.to_string_lossy().into_owned(),
        contents,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn uses_the_shared_options_path_next_to_configuration() {
        assert_eq!(
            lookup_options_path(PathBuf::from("C:/Users/test/AppData/Roaming/com.georg.killteam-match-history/config.json")),
            PathBuf::from("C:/Users/test/AppData/Roaming/com.georg.killteam-match-history/kill-team-options.txt"),
        );
    }

    #[test]
    fn creates_the_default_file_once_and_keeps_user_edits() {
        let directory = tempfile::tempdir().unwrap();
        let path = lookup_options_path(directory.path().join("config.json"));
        let initial =
            crate::configuration::read_or_create_with_default(&path, DEFAULT_LOOKUP_OPTIONS)
                .unwrap();
        assert_eq!(initial, DEFAULT_LOOKUP_OPTIONS);
        let edited = "[teams]\nCustom Team\n";
        fs::write(&path, edited).unwrap();
        assert_eq!(
            crate::configuration::read_or_create_with_default(&path, DEFAULT_LOOKUP_OPTIONS)
                .unwrap(),
            edited
        );
    }
}
