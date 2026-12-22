use calculator_engine::{calculate_json, control::Control};
use serde_json::Value;
fn request(name: &str) -> Value {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../docs/performance/engine-review-benchmarks.json");
    let cases: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    cases["results"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["name"] == name)
        .unwrap()["request"]
        .clone()
}
#[test]
fn separately_constructed_equivalent_profiles_share_preparation() {
    for (name, hits) in [
        ("shoot-5-identical-protected", 4),
        ("fight-3-identical-protected", 2),
    ] {
        let control = Control::default();
        calculate_json(&request(name).to_string(), &control).unwrap();
        let metrics = control.metrics.snapshot();
        assert_eq!(metrics["preparationMisses"], 1, "{name}");
        assert_eq!(metrics["preparationHits"], hits, "{name}");
        assert!(metrics["rollRetainedBytesEstimate"].as_u64().unwrap() > 0);
    }
}
#[test]
fn mixed_damage_and_protection_do_not_collide() {
    let mut input = request("shoot-5-identical-protected");
    input["data"]["Attackers"][1]["dmgN"] = Value::from(7);
    let control = Control::default();
    calculate_json(&input.to_string(), &control).unwrap();
    let metrics = control.metrics.snapshot();
    assert_eq!(metrics["preparationMisses"], 2);
    assert_eq!(metrics["preparationHits"], 3);
    assert!(metrics["rollHits"].as_u64().unwrap() > 0);
}
