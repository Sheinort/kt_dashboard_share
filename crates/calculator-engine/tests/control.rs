use calculator_engine::{calculate_json, control::Control};
use std::time::{Duration, Instant};
#[test]
fn early_cancellation_and_deadline_fail_without_partial_results() {
    let cancelled = Control::default();
    cancelled.cancel();
    assert!(calculate_json("{}", &cancelled)
        .unwrap_err()
        .contains("cancelled"));
    let deadline = Control::with_deadline(Duration::ZERO);
    assert!(calculate_json("{}", &deadline)
        .unwrap_err()
        .contains("timed out"));
}
#[test]
fn cancellation_interrupts_recursive_work_and_next_request_recovers() {
    let request = include_str!("../../../docs/performance/fixtures/rewrite-corpus.json");
    let fixtures: serde_json::Value = serde_json::from_str(request).unwrap();
    let expensive = fixtures
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == "fight-protected-three")
        .or_else(|| {
            fixtures.as_array().unwrap().iter().find(|c| {
                c["request"]["mode"] == "fight"
                    && c["request"]["data"]["Fights"]
                        .as_array()
                        .is_some_and(|a| a.len() == 3)
            })
        })
        .unwrap()["request"]
        .to_string();
    let control = Control::default();
    let worker_control = control.clone();
    let started = Instant::now();
    let handle = std::thread::spawn(move || calculate_json(&expensive, &worker_control));
    std::thread::sleep(Duration::from_millis(2));
    control.cancel();
    let result = handle.join().unwrap();
    assert!(result.unwrap_err().contains("cancelled"));
    assert!(started.elapsed() < Duration::from_secs(2));
    assert!(calculate_json(
        r#"{"mode":"shoot","sourceIndices":[],"data":{"Defender":{"wound":8},"Attackers":[]}}"#,
        &Control::default()
    )
    .is_ok());
}
