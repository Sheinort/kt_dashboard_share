use calculator_engine::{calculate_json, control::Control};
use serde_json::json;
#[test]
fn dispatch_depends_on_applicable_outcomes_not_just_the_reduction_flag() {
    for (normal, critical, mode, roll, stochastic) in [
        (4, 5, "all", 0, false),
        (4, 5, "all", 4, true),
        (2, 1, "all", 4, false),
        (2, 6, "normal", 4, false),
    ] {
        let control = Control::default();
        let request = json!({"operation":"fight","data":{"ah":1,"ac":1,"dh":1,"dc":1,"wa":8,"wd":8,"attacker":{"dmgN":normal,"dmgC":critical},"defender":{"dmgN":normal,"dmgC":critical},"attackerReduction":{"mode":mode,"threshold":3,"roll":roll},"defenderReduction":{"mode":mode,"threshold":3,"roll":roll}}});
        calculate_json(&request.to_string(), &control).unwrap();
        let metrics = control.metrics.snapshot();
        assert!(metrics["fightSolverCacheEntriesPeak"].as_u64().unwrap() > 0);
        assert_eq!(
            metrics["stochasticSolverCacheEntriesPeak"]
                .as_u64()
                .unwrap()
                > 0,
            stochastic
        );
    }
}
