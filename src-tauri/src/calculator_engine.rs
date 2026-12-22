use calculator_engine::control::Control;
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::Manager;

struct Job {
    control: Control,
    active: bool,
    created: Instant,
}
#[derive(Default)]
pub struct CalculatorJobs(Mutex<HashMap<String, Job>>);
impl CalculatorJobs {
    pub fn cancel_all(&self) {
        if let Ok(jobs) = self.0.lock() {
            for job in jobs.values() {
                job.control.cancel();
            }
        }
    }
    fn register(&self, token: &str) -> Result<Control, String> {
        let mut jobs = self.0.lock().map_err(|e| e.to_string())?;
        jobs.retain(|_, j| j.active || j.created.elapsed() < Duration::from_secs(30));
        if jobs.get(token).is_some_and(|j| j.active) {
            return Err("Calculator token is already active.".into());
        }
        if jobs.values().filter(|j| j.active).count() >= 2 {
            return Err("Calculator is busy stopping earlier work. Try again.".into());
        }
        let job = jobs.entry(token.into()).or_insert_with(|| Job {
            control: Control::with_deadline(Duration::from_secs(60)),
            active: false,
            created: Instant::now(),
        });
        job.active = true;
        Ok(job.control.clone())
    }
    fn cancel(&self, token: String) {
        if let Ok(mut jobs) = self.0.lock() {
            jobs.retain(|_, j| j.active || j.created.elapsed() < Duration::from_secs(30));
            if let Some(job) = jobs.get(&token) {
                job.control.cancel();
                return;
            }
            // Preserve bounded early-cancel tombstones without an unbounded queue.
            if jobs.values().filter(|j| !j.active).count() >= 64 {
                if let Some(oldest) = jobs
                    .iter()
                    .filter(|(_, j)| !j.active)
                    .min_by_key(|(_, j)| j.created)
                    .map(|(k, _)| k.clone())
                {
                    jobs.remove(&oldest);
                }
            }
            let control = Control::with_deadline(Duration::from_secs(60));
            control.cancel();
            jobs.insert(
                token,
                Job {
                    control,
                    active: false,
                    created: Instant::now(),
                },
            );
        }
    }
}
#[tauri::command]
pub fn cancel_calculation(token: String, jobs: tauri::State<'_, CalculatorJobs>) {
    jobs.cancel(token);
}
#[tauri::command]
pub async fn calculate_engine(
    app: tauri::AppHandle,
    token: String,
    request: String,
) -> Result<String, String> {
    if request.len() > 100_000 {
        return Err("Calculator request too large.".into());
    }
    let control = app.state::<CalculatorJobs>().register(&token)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        calculator_engine::calculate_wire_json(&request, &control)
    })
    .await
    .map_err(|e| e.to_string());
    if let Ok(mut jobs) = app.state::<CalculatorJobs>().0.lock() {
        jobs.remove(&token);
    }
    result?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn early_cancel_and_recovery() {
        let jobs = CalculatorJobs::default();
        jobs.cancel("early".into());
        assert!(jobs.register("early").unwrap().check().is_err());
        jobs.0.lock().unwrap().remove("early");
        assert!(jobs.register("next").unwrap().check().is_ok());
    }
    #[test]
    fn bounded_admission_and_shutdown() {
        let jobs = CalculatorJobs::default();
        let a = jobs.register("a").unwrap();
        jobs.register("b").unwrap();
        assert!(jobs.register("c").is_err());
        jobs.cancel_all();
        assert!(a.check().is_err());
    }
    #[test]
    fn early_cancel_storage_is_bounded() {
        let jobs = CalculatorJobs::default();
        for i in 0..1000 {
            jobs.cancel(i.to_string());
        }
        assert_eq!(jobs.0.lock().unwrap().len(), 64);
    }
}
