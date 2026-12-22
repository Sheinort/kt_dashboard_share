use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::State;

#[derive(Clone)]
pub struct StartupTiming {
    start: Instant,
    session_id: String,
    values: Arc<Mutex<TimingValues>>,
}

#[derive(Clone, Debug, Serialize)]
pub struct FrontendClockCalibration {
    pub milestone: String,
    pub frontend_epoch_ms: f64,
    pub native_elapsed_us: u64,
}

#[derive(Default)]
struct TimingValues {
    tauri_builder_setup_start_us: Option<u64>,
    tauri_builder_setup_complete_us: Option<u64>,
    main_webview_page_load_start_us: Option<u64>,
    main_webview_page_load_complete_us: Option<u64>,
    calculator_prewarm_requested_us: Option<u64>,
    calculator_prewarm_created_us: Option<u64>,
    calculator_prewarm_page_loaded_us: Option<u64>,
    calculator_ready_us: Option<u64>,
    calculator_first_shown_us: Option<u64>,
    application_exit_us: Option<u64>,
    frontend_clock_calibrations: Vec<FrontendClockCalibration>,
}

#[derive(Debug, Serialize)]
pub struct StartupTimingSnapshot {
    pub session_id: String,
    pub native_process_start_us: u64,
    pub tauri_builder_setup_start_us: Option<u64>,
    pub tauri_builder_setup_complete_us: Option<u64>,
    pub main_webview_page_load_start_us: Option<u64>,
    pub main_webview_page_load_complete_us: Option<u64>,
    pub calculator_prewarm_requested_us: Option<u64>,
    pub calculator_prewarm_created_us: Option<u64>,
    pub calculator_prewarm_page_loaded_us: Option<u64>,
    pub calculator_ready_us: Option<u64>,
    pub calculator_first_shown_us: Option<u64>,
    pub application_exit_us: Option<u64>,
    pub frontend_clock_calibrations: Vec<FrontendClockCalibration>,
}

impl StartupTiming {
    pub fn new() -> Self {
        Self {
            start: Instant::now(),
            session_id: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|duration| duration.as_nanos().to_string())
                .unwrap_or_else(|_| "unknown".to_owned()),
            values: Arc::new(Mutex::new(TimingValues::default())),
        }
    }

    pub fn mark(&self, milestone: &str) {
        let elapsed = self.start.elapsed().as_micros().min(u64::MAX as u128) as u64;
        let Ok(mut values) = self.values.lock() else {
            return;
        };
        Self::set_milestone(&mut values, milestone, elapsed);
    }

    fn set_milestone(values: &mut TimingValues, milestone: &str, elapsed: u64) {
        match milestone {
            "tauri-builder-setup-start" => values.tauri_builder_setup_start_us = Some(elapsed),
            "tauri-builder-setup-complete" => {
                values.tauri_builder_setup_complete_us = Some(elapsed)
            }
            "main-webview-page-load-start" => {
                values.main_webview_page_load_start_us = Some(elapsed)
            }
            "main-webview-page-load-complete" => {
                values.main_webview_page_load_complete_us = Some(elapsed)
            }
            "calculator-prewarm-requested" => {
                values.calculator_prewarm_requested_us = Some(elapsed)
            }
            "calculator-prewarm-created" => values.calculator_prewarm_created_us = Some(elapsed),
            "calculator-prewarm-page-loaded" => {
                values.calculator_prewarm_page_loaded_us = Some(elapsed)
            }
            "calculator-ready" => values.calculator_ready_us = Some(elapsed),
            "calculator-first-shown" => values.calculator_first_shown_us = Some(elapsed),
            "application-exit" => values.application_exit_us = Some(elapsed),
            _ => {}
        }
    }

    pub fn mark_with_frontend_clock(&self, milestone: &str, frontend_epoch_ms: f64) {
        let elapsed = self.start.elapsed().as_micros().min(u64::MAX as u128) as u64;
        let Ok(mut values) = self.values.lock() else {
            return;
        };
        Self::set_milestone(&mut values, milestone, elapsed);
        if values.frontend_clock_calibrations.len() < 512 {
            values
                .frontend_clock_calibrations
                .push(FrontendClockCalibration {
                    milestone: milestone.to_owned(),
                    frontend_epoch_ms,
                    native_elapsed_us: elapsed,
                });
        }
    }

    fn snapshot(&self) -> StartupTimingSnapshot {
        let values = self
            .values
            .lock()
            .map(|values| TimingValues {
                tauri_builder_setup_start_us: values.tauri_builder_setup_start_us,
                tauri_builder_setup_complete_us: values.tauri_builder_setup_complete_us,
                main_webview_page_load_start_us: values.main_webview_page_load_start_us,
                main_webview_page_load_complete_us: values.main_webview_page_load_complete_us,
                calculator_prewarm_requested_us: values.calculator_prewarm_requested_us,
                calculator_prewarm_created_us: values.calculator_prewarm_created_us,
                calculator_prewarm_page_loaded_us: values.calculator_prewarm_page_loaded_us,
                calculator_ready_us: values.calculator_ready_us,
                calculator_first_shown_us: values.calculator_first_shown_us,
                application_exit_us: values.application_exit_us,
                frontend_clock_calibrations: values.frontend_clock_calibrations.clone(),
            })
            .unwrap_or_default();
        StartupTimingSnapshot {
            session_id: self.session_id.clone(),
            native_process_start_us: 0,
            tauri_builder_setup_start_us: values.tauri_builder_setup_start_us,
            tauri_builder_setup_complete_us: values.tauri_builder_setup_complete_us,
            main_webview_page_load_start_us: values.main_webview_page_load_start_us,
            main_webview_page_load_complete_us: values.main_webview_page_load_complete_us,
            calculator_prewarm_requested_us: values.calculator_prewarm_requested_us,
            calculator_prewarm_created_us: values.calculator_prewarm_created_us,
            calculator_prewarm_page_loaded_us: values.calculator_prewarm_page_loaded_us,
            calculator_ready_us: values.calculator_ready_us,
            calculator_first_shown_us: values.calculator_first_shown_us,
            application_exit_us: values.application_exit_us,
            frontend_clock_calibrations: values.frontend_clock_calibrations,
        }
    }
}

#[tauri::command]
pub fn read_startup_timing(timing: State<'_, StartupTiming>) -> StartupTimingSnapshot {
    timing.snapshot()
}

#[tauri::command]
pub fn mark_startup_timing(
    milestone: String,
    frontend_epoch_ms: f64,
    timing: State<'_, StartupTiming>,
) {
    if frontend_epoch_ms.is_finite() {
        timing.mark_with_frontend_clock(&milestone, frontend_epoch_ms);
    }
}

#[cfg(test)]
mod tests {
    use super::StartupTiming;

    #[test]
    fn frontend_calibration_uses_a_shared_session_and_native_monotonic_clock() {
        let timing = StartupTiming::new();
        timing.mark_with_frontend_clock("calculator-ready", 1_797_000_000_000.0);
        let snapshot = timing.snapshot();

        assert!(!snapshot.session_id.is_empty());
        assert_eq!(snapshot.frontend_clock_calibrations.len(), 1);
        assert_eq!(
            snapshot.frontend_clock_calibrations[0].milestone,
            "calculator-ready"
        );
        assert_eq!(
            snapshot.frontend_clock_calibrations[0].frontend_epoch_ms,
            1_797_000_000_000.0
        );
        assert_eq!(
            snapshot.calculator_ready_us,
            Some(snapshot.frontend_clock_calibrations[0].native_elapsed_us)
        );
    }

    #[test]
    fn frontend_calibration_storage_is_bounded() {
        let timing = StartupTiming::new();
        for index in 0..600 {
            timing.mark_with_frontend_clock("calculator-ready", index as f64);
        }
        assert_eq!(timing.snapshot().frontend_clock_calibrations.len(), 512);
    }
}
