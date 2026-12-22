use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::Path,
    sync::Mutex,
};
use tauri::{Emitter, Manager};

const DEFAULT_SETTINGS: &str = include_str!("../../src/domain/settings/default-settings.json");
const THEME_DIRECTORY: &str = "themes";
const SETTINGS_CHANGED_EVENT: &str = "ui-settings-changed";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UiSettings {
    theme_id: String,
    layout_mode: LayoutMode,
    rule_presentation: RulePresentation,
    #[serde(default)]
    stepper_buttons: Option<bool>,
    bindings: Bindings,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum LayoutMode {
    Desktop,
    Mobile,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum RulePresentation {
    List,
    Buttons,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Bindings {
    common: CommonBindings,
    dashboard: DashboardBindings,
    calculator: CalculatorBindings,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CommonBindings {
    step_up_modifier: Modifier,
    step_down_modifier: Modifier,
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Modifier {
    Ctrl,
    Alt,
    Shift,
    Meta,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DashboardBindings {
    add_match: String,
    open_calculator: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CalculatorBindings {
    new_tab: String,
}

#[derive(serde::Serialize)]
pub struct SettingsFile {
    path: String,
    contents: String,
}

#[derive(serde::Serialize)]
pub struct UserThemeFile {
    id: String,
    contents: String,
}

pub struct SharedSettingsWatcher {
    _watcher: Mutex<RecommendedWatcher>,
}

fn validate_shortcut(value: &str) -> bool {
    if value.len() > 64 || value.trim() != value {
        return false;
    }
    let parts: Vec<_> = value.split('+').collect();
    if parts.len() < 2
        || parts
            .iter()
            .any(|part| part.is_empty() || part.trim() != *part)
    {
        return false;
    }
    let mut modifiers = std::collections::HashSet::new();
    for modifier in &parts[..parts.len() - 1] {
        let normalized = modifier.to_ascii_lowercase();
        if !["ctrl", "alt", "shift", "meta"].contains(&normalized.as_str())
            || !modifiers.insert(normalized)
        {
            return false;
        }
    }
    let key = parts[parts.len() - 1].to_ascii_lowercase();
    ![
        "escape",
        "esc",
        "tab",
        "arrowup",
        "arrowdown",
        "arrowleft",
        "arrowright",
        "home",
        "end",
        "pageup",
        "pagedown",
    ]
    .contains(&key.as_str())
}

fn validate_settings(contents: &str) -> Result<Value, String> {
    if contents.len() > 64 * 1024 {
        return Err("Settings are larger than the supported size.".to_string());
    }
    let settings: UiSettings =
        serde_json::from_str(contents).map_err(|error| format!("Invalid settings: {error}"))?;
    if settings.theme_id.is_empty() || settings.theme_id.len() > 128 {
        return Err("Invalid settings: themeId must contain 1–128 characters.".to_string());
    }
    if settings.bindings.common.step_up_modifier == settings.bindings.common.step_down_modifier {
        return Err(
            "Invalid settings: the increase and decrease gestures must use different modifiers."
                .to_string(),
        );
    }
    let _ = (
        &settings.layout_mode,
        &settings.rule_presentation,
        &settings.stepper_buttons,
    );
    if !validate_shortcut(&settings.bindings.dashboard.add_match)
        || !validate_shortcut(&settings.bindings.dashboard.open_calculator)
        || !validate_shortcut(&settings.bindings.calculator.new_tab)
    {
        return Err(
            "Invalid settings: keyboard shortcuts must include a supported modifier and a key."
                .to_string(),
        );
    }
    if settings.bindings.dashboard.add_match == settings.bindings.dashboard.open_calculator {
        return Err("Invalid settings: dashboard shortcuts cannot conflict.".to_string());
    }
    serde_json::from_str(contents).map_err(|error| format!("Invalid settings: {error}"))
}

fn atomic_replace(path: &Path, contents: &[u8]) -> std::io::Result<()> {
    let directory = path.parent().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Missing settings directory",
        )
    })?;
    let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
    temporary.write_all(contents)?;
    temporary.as_file().sync_all()?;
    temporary.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn merge_settings_into_configuration(path: &Path, settings: Value) -> Result<(), String> {
    let directory = path
        .parent()
        .ok_or_else(|| "Missing settings directory".to_string())?;
    fs::create_dir_all(directory)
        .map_err(|error| format!("Cannot create {}: {error}", directory.display()))?;
    let lock_path = path.with_extension("json.lock");
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)
        .map_err(|error| format!("Cannot open settings lock {}: {error}", lock_path.display()))?;
    lock.lock()
        .map_err(|error| format!("Cannot lock shared settings: {error}"))?;

    let result = (|| {
        let contents = fs::read_to_string(path)
            .map_err(|error| format!("Cannot read {}: {error}", path.display()))?;
        let mut configuration: Value = serde_json::from_str(&contents).map_err(|error| {
            format!(
                "Cannot update invalid configuration {}: {error}",
                path.display()
            )
        })?;
        let root: &mut Map<String, Value> = configuration.as_object_mut().ok_or_else(|| {
            format!(
                "Cannot update invalid configuration {}: expected a JSON object.",
                path.display()
            )
        })?;
        root.insert("uiSettings".to_string(), settings);
        let serialized = serde_json::to_vec_pretty(&configuration)
            .map_err(|error| format!("Cannot serialize shared settings: {error}"))?;
        atomic_replace(path, &serialized)
            .map_err(|error| format!("Cannot save shared settings to {}: {error}", path.display()))
    })();
    let _ = File::unlock(&lock);
    result
}

fn ensure_theme_template(directory: &Path) -> Result<(), String> {
    let path = directory.join("_template.json");
    if path.exists() {
        return Ok(());
    }
    let mut temporary = tempfile::NamedTempFile::new_in(directory).map_err(|error| {
        format!(
            "Cannot create theme template in {}: {error}",
            directory.display()
        )
    })?;
    temporary
        .write_all(include_str!("theme-template.json").as_bytes())
        .map_err(|error| format!("Cannot write theme template {}: {error}", path.display()))?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| format!("Cannot save theme template {}: {error}", path.display()))?;
    match temporary.persist_noclobber(&path) {
        Ok(_) => Ok(()),
        Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(format!(
            "Cannot create theme template {}: {}",
            path.display(),
            error.error
        )),
    }
}

fn read_theme_files(directory: &Path) -> Result<Vec<UserThemeFile>, String> {
    fs::create_dir_all(directory).map_err(|error| {
        format!(
            "Cannot create theme directory {}: {error}",
            directory.display()
        )
    })?;
    let entries = fs::read_dir(directory).map_err(|error| {
        format!(
            "Cannot read theme directory {}: {error}",
            directory.display()
        )
    })?;
    let mut themes = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| {
            format!(
                "Cannot read theme directory {}: {error}",
                directory.display()
            )
        })?;
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file()
            || entry
                .path()
                .extension()
                .is_none_or(|extension| !extension.eq_ignore_ascii_case("json"))
        {
            continue;
        }
        let entry_path = entry.path();
        let Some(id) = entry_path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .map(str::to_owned)
        else {
            continue;
        };
        if id == "_template"
            || id.is_empty()
            || id.len() > 64
            || !id.chars().all(|character| {
                character.is_ascii_alphanumeric() || character == '-' || character == '_'
            })
        {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.len() > 256 * 1024 {
            continue;
        }
        let Ok(contents) = fs::read_to_string(entry_path) else {
            continue;
        };
        themes.push(UserThemeFile { id, contents });
    }
    themes.sort_by(|left, right| left.id.cmp(&right.id));
    Ok(themes)
}

pub fn start_file_watcher(app: &tauri::AppHandle) -> Result<(), String> {
    let path = super::configuration::shared_configuration_path(app)?;
    let directory = path
        .parent()
        .ok_or_else(|| "Missing shared settings directory".to_string())?
        .to_path_buf();
    fs::create_dir_all(&directory).map_err(|error| {
        format!(
            "Cannot create shared settings directory {}: {error}",
            directory.display()
        )
    })?;
    let target = path.clone();
    let handle = app.clone();
    let watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
        let Ok(event) = result else { return };
        if event.paths.iter().any(|changed| changed == &target) {
            let _ = handle.emit(SETTINGS_CHANGED_EVENT, ());
        }
    })
    .map_err(|error| format!("Cannot watch shared settings: {error}"))?;
    let mut watcher = watcher;
    watcher
        .watch(&directory, RecursiveMode::NonRecursive)
        .map_err(|error| format!("Cannot watch {}: {error}", directory.display()))?;
    app.manage(SharedSettingsWatcher {
        _watcher: Mutex::new(watcher),
    });
    Ok(())
}

#[tauri::command]
pub fn read_ui_settings(app: tauri::AppHandle) -> Result<SettingsFile, String> {
    let path = super::configuration::shared_configuration_path(&app)?;
    let contents = super::configuration::read_or_create(&path)
        .map_err(|error| format!("Cannot read or create {}: {error}", path.display()))?;
    let configuration: Value = serde_json::from_str(&contents)
        .map_err(|error| format!("{}: invalid JSON: {error}", path.display()))?;
    let settings = configuration.get("uiSettings").cloned().unwrap_or_else(|| {
        serde_json::from_str(DEFAULT_SETTINGS).expect("compiled settings defaults are valid")
    });
    let contents = serde_json::to_string(&settings)
        .map_err(|error| format!("Cannot serialize settings from {}: {error}", path.display()))?;
    Ok(SettingsFile {
        path: path.to_string_lossy().into_owned(),
        contents,
    })
}

#[tauri::command]
pub fn write_ui_settings(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let settings = validate_settings(&contents)?;
    let path = super::configuration::shared_configuration_path(&app)?;
    super::configuration::read_or_create(&path)
        .map_err(|error| format!("Cannot read or create {}: {error}", path.display()))?;
    merge_settings_into_configuration(&path, settings)?;
    let _ = app.emit(SETTINGS_CHANGED_EVENT, ());
    Ok(())
}

#[tauri::command]
pub fn list_ui_themes(app: tauri::AppHandle) -> Result<Vec<UserThemeFile>, String> {
    let config = super::configuration::shared_configuration_path(&app)?;
    let directory = config
        .parent()
        .ok_or_else(|| "Missing shared settings directory".to_string())?
        .join(THEME_DIRECTORY);
    fs::create_dir_all(&directory).map_err(|error| {
        format!(
            "Cannot create theme directory {}: {error}",
            directory.display()
        )
    })?;
    ensure_theme_template(&directory)?;
    read_theme_files(&directory)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn validates_default_shortcuts_and_rejects_conflicts() {
        assert!(validate_settings(DEFAULT_SETTINGS).is_ok());
        assert!(!validate_shortcut("Ctrl+Tab"));
        assert!(!validate_shortcut("Alt+ArrowDown"));
        let conflicting = DEFAULT_SETTINGS.replace(
            "\"stepDownModifier\": \"alt\"",
            "\"stepDownModifier\": \"ctrl\"",
        );
        assert!(validate_settings(&conflicting).is_err());
        let conflicting_dashboard = DEFAULT_SETTINGS.replace(
            "\"openCalculator\": \"Ctrl+R\"",
            "\"openCalculator\": \"Ctrl+N\"",
        );
        assert!(validate_settings(&conflicting_dashboard).is_err());
    }

    #[test]
    fn accepts_legacy_and_explicit_stepper_preferences() {
        let mut settings: Value = serde_json::from_str(DEFAULT_SETTINGS).unwrap();
        settings.as_object_mut().unwrap().remove("stepperButtons");
        assert!(validate_settings(&settings.to_string()).is_ok());
        for value in [Value::Null, Value::Bool(true), Value::Bool(false)] {
            settings["stepperButtons"] = value;
            assert!(validate_settings(&settings.to_string()).is_ok());
        }
        settings["stepperButtons"] = Value::String("enabled".into());
        assert!(validate_settings(&settings.to_string()).is_err());
    }

    #[test]
    fn updates_settings_atomically_without_discarding_analytics_configuration() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("config.json");
        fs::write(
            &path,
            r#"{"analytics":{"minimumSampleSize":3,"rankingPriorGames":8}}"#,
        )
        .unwrap();
        let settings: Value = serde_json::from_str(DEFAULT_SETTINGS).unwrap();
        merge_settings_into_configuration(&path, settings).unwrap();
        let result: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!(result["analytics"]["minimumSampleSize"], 3);
        assert_eq!(result["analytics"]["rankingPriorGames"], 8);
        assert_eq!(result["uiSettings"]["themeId"], "dark");
    }

    #[test]
    fn invalid_configuration_is_never_replaced_by_a_settings_write() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("config.json");
        fs::write(&path, "{broken").unwrap();
        let settings: Value = serde_json::from_str(DEFAULT_SETTINGS).unwrap();
        assert!(merge_settings_into_configuration(&path, settings).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "{broken");
    }

    #[test]
    fn creates_a_full_palette_template_without_listing_it_as_a_theme() {
        let directory = tempdir().unwrap();
        ensure_theme_template(directory.path()).unwrap();
        let template: Value = serde_json::from_str(
            &fs::read_to_string(directory.path().join("_template.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(template["colors"].as_object().unwrap().len(), 194);
        assert_eq!(
            template["colors"]["--native-dashboard"],
            template["colors"]["--c157"]
        );
        assert!(read_theme_files(directory.path()).unwrap().is_empty());
    }

    #[test]
    fn theme_directory_lists_only_json_files_and_ignores_invalid_names() {
        let directory = tempdir().unwrap();
        fs::write(directory.path().join("ocean.json"), "{}").unwrap();
        fs::write(directory.path().join("readme.txt"), "ignore").unwrap();
        fs::write(directory.path().join("not a theme.json"), "{}").unwrap();
        fs::write(directory.path().join("unreadable.json"), [0xff, 0xfe]).unwrap();
        let files = read_theme_files(directory.path()).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].id, "ocean");
    }
}
