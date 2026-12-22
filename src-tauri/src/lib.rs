mod calculator_engine;
mod configuration;
mod lookup_options;
mod migrations;
mod shared_settings;
mod startup_timing;

use tauri::{webview::PageLoadEvent, Manager};

pub fn run() {
    let mut context = tauri::generate_context!();
    // Explicit opt-in release QA profile; ordinary launches use the unchanged
    // identifiers and storage. Tests must never modify a user's database.
    if std::env::args().any(|arg| arg == "--engine-test-profile") {
        context.config_mut().identifier.push_str(".rewrite-test");
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
        }
    }
    let startup_timing = startup_timing::StartupTiming::new();
    startup_timing.mark("tauri-builder-setup-start");
    let setup_timing = startup_timing.clone();
    let page_timing = startup_timing.clone();
    let app = tauri::Builder::default()
        .manage(startup_timing.clone())
        .manage(calculator_engine::CalculatorJobs::default())
        .invoke_handler(tauri::generate_handler![
            configuration::read_configuration,
            lookup_options::read_lookup_options,
            shared_settings::read_ui_settings,
            shared_settings::write_ui_settings,
            shared_settings::list_ui_themes,
            calculator_engine::calculate_engine,
            calculator_engine::cancel_calculation,
            startup_timing::read_startup_timing,
            startup_timing::mark_startup_timing
        ])
        .on_page_load(move |webview, payload| {
            let is_calculator = webview.label() == "calculator";
            match payload.event() {
                PageLoadEvent::Started if is_calculator => {
                    page_timing.mark("calculator-prewarm-page-load-start")
                }
                PageLoadEvent::Finished if is_calculator => {
                    page_timing.mark("calculator-prewarm-page-loaded")
                }
                PageLoadEvent::Started => page_timing.mark("main-webview-page-load-start"),
                PageLoadEvent::Finished => page_timing.mark("main-webview-page-load-complete"),
            }
        })
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:kill-team.db", migrations::all())
                .build(),
        )
        .setup(move |app| {
            shared_settings::start_file_watcher(app.handle()).map_err(std::io::Error::other)?;
            setup_timing.mark("tauri-builder-setup-complete");
            Ok(())
        })
        .build(context)
        .expect("Failed to build Kill Team Match History");
    let exit_timing = startup_timing.clone();
    app.run(move |app_handle, event| match event {
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { .. },
            ..
        } if is_dashboard_window(&label) => {
            // A retained embedded calculator prevents the normal last-window
            // exit path when the dashboard is closed.
            app_handle.exit(0);
        }
        tauri::RunEvent::ExitRequested { .. } => {
            app_handle
                .state::<calculator_engine::CalculatorJobs>()
                .cancel_all();
            exit_timing.mark("application-exit");
            if let Some(calculator) = app_handle.get_webview_window("calculator") {
                let _ = calculator.destroy();
            }
        }
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { .. },
            ..
        } if label == "calculator" => {
            app_handle
                .state::<calculator_engine::CalculatorJobs>()
                .cancel_all();
        }
        _ => {}
    });
}

fn is_dashboard_window(label: &str) -> bool {
    label == "main"
}

/// Entry point for the calculator-only executable. The selected Tauri config
/// supplies the calculator window as the app's only startup window.
pub fn run_calculator() {
    run();
}

#[cfg(test)]
mod tests {
    use super::is_dashboard_window;

    #[test]
    fn only_the_dashboard_window_owns_session_exit() {
        assert!(is_dashboard_window("main"));
        assert!(!is_dashboard_window("calculator"));
    }
}
