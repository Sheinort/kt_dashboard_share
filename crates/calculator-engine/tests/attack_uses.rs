use calculator_engine::{calculate_json, control::Control};
use serde_json::{json, Value};

fn calculate(mode: &str, data: Value, count: usize) -> Value {
    let input = json!({"mode": mode, "sourceIndices": vec![0; count], "data":data});
    serde_json::from_str(&calculate_json(&input.to_string(), &Control::default()).unwrap()).unwrap()
}
fn weapon() -> Value {
    json!({"attack":1,"hit":6,"dmgN":4,"dmgC":4,"rules":{"accurate":1}})
}
fn shoot(grants: Vec<Value>) -> Value {
    calculate(
        "shoot",
        json!({"Attackers":vec![weapon(); grants.len()],"Defender":{"defence":0,"hit":4,"wound":50,"protection":grants[0]},"ProtectionGrants":grants}),
        3,
    )
}
fn damage(result: &Value) -> f64 {
    result["display"]["expectedDamage"].as_f64().unwrap()
}

#[test]
fn shooting_repeated_uses_share_each_protection() {
    for (protection, expected) in [
        (json!({"halfFirstDamage":true}), 10.0),
        (json!({"ignoreNormalDamage":true}), 8.0),
        (json!({"ignoreAnyDamage":true}), 8.0),
        (
            json!({"halfFirstDamage":true,"ignoreNormalDamage":true}),
            6.0,
        ),
        (
            json!({"halfFirstDamage":true,"ignoreNormalDamage":true,"ignoreAnyDamage":true}),
            2.0,
        ),
    ] {
        assert_eq!(
            damage(&shoot(vec![protection, json!({}), json!({})])),
            expected
        );
    }
}

#[test]
fn new_rows_refresh_listed_effects_but_omissions_carry_remaining_state() {
    assert_eq!(
        damage(&shoot(vec![json!({"halfFirstDamage":true}); 3])),
        6.0
    );
    assert_eq!(
        damage(&shoot(vec![json!({"ignoreNormalDamage":true}); 3])),
        0.0
    );
    assert_eq!(
        damage(&shoot(vec![json!({"ignoreAnyDamage":true}); 3])),
        0.0
    );
    assert_eq!(
        damage(&shoot(vec![
            json!({"ignoreNormalDamage":true}),
            json!({}),
            json!({"ignoreNormalDamage":true})
        ])),
        4.0
    );
}

#[test]
fn misses_do_not_spend_protection_and_unused_refresh_does_not_stack() {
    let no_attack = json!({"attack":0,"hit":6,"dmgN":4,"dmgC":4});
    let result = calculate(
        "shoot",
        json!({"Attackers":[no_attack,weapon(),weapon()],"Defender":{"defence":0,"hit":4,"wound":20},"ProtectionGrants":[{"ignoreAnyDamage":true},{"ignoreAnyDamage":true},{}]}),
        3,
    );
    assert_eq!(damage(&result), 4.0);
}

#[test]
fn probabilistic_health_and_protection_remain_correlated() {
    let random = json!({"attack":1,"hit":4,"dmgN":4,"dmgC":4});
    let result = calculate(
        "shoot",
        json!({"Attackers":[random,weapon()],"Defender":{"defence":0,"hit":4,"wound":20},"ProtectionGrants":[{"ignoreAnyDamage":true},{}]}),
        2,
    );
    assert!((damage(&result) - 2.0).abs() < 1e-12);
    let states = result["referenceResult"]["combined"]["states"]
        .as_array()
        .unwrap();
    assert!(states
        .iter()
        .all(|state| state["defenderProtection"]["ignoreAnyDamage"] == false));
    assert!(
        (states
            .iter()
            .map(|state| state["probability"].as_f64().unwrap())
            .sum::<f64>()
            - 1.0)
            .abs()
            < 1e-12
    );
}

#[test]
fn zero_damage_and_ineligible_criticals_preserve_normal_ignore() {
    let critical = json!({"attack":1,"hit":6,"dmgN":4,"dmgC":4,"rules":{"accurateCrit":1}});
    let zero = json!({"attack":1,"hit":6,"dmgN":0,"dmgC":0,"rules":{"accurate":1}});
    let result = calculate(
        "shoot",
        json!({"Attackers":[zero,critical,weapon()],"Defender":{"defence":0,"hit":4,"wound":20},"ProtectionGrants":[{"ignoreNormalDamage":true},{},{}]}),
        3,
    );
    assert_eq!(damage(&result), 4.0);
}

#[test]
fn reduction_and_halving_carry_through_rolled_branches() {
    for (roll, expected) in [(0, 8.0), (4, 9.0)] {
        let result = calculate(
            "shoot",
            json!({"Attackers":vec![weapon();3],"Defender":{"defence":0,"hit":4,"wound":50,"reduction":{"mode":"all","threshold":3,"roll":roll}},"ProtectionGrants":[{"halfFirstDamage":true},{},{}]}),
            3,
        );
        assert!((damage(&result) - expected).abs() < 1e-12);
    }
}

#[test]
fn devastating_kills_leave_protection_intact_and_stop_later_uses() {
    let a =
        json!({"attack":1,"hit":6,"dmgN":4,"dmgC":4,"rules":{"accurateCrit":1,"devastating":4}});
    let result = calculate(
        "shoot",
        json!({"Attackers":[a,weapon()],"Defender":{"defence":0,"hit":4,"wound":3},"ProtectionGrants":[{"halfFirstDamage":true,"ignoreAnyDamage":true},{}]}),
        2,
    );
    assert_eq!(
        result["referenceResult"]["attacks"][1]["expectedDamageThisAttack"],
        0.0
    );
    assert_eq!(
        result["referenceResult"]["combined"]["states"][0]["defenderProtection"]["halfFirstDamage"],
        true
    );
    assert_eq!(
        result["referenceResult"]["combined"]["states"][0]["defenderProtection"]["ignoreAnyDamage"],
        true
    );
}

#[test]
fn fight_grants_refresh_at_boundaries_only() {
    for (grants, health) in [
        (
            vec![json!({"halfFirstDamage":true}), json!({}), json!({})],
            40.0,
        ),
        (vec![json!({"halfFirstDamage":true}); 3], 44.0),
        (
            vec![json!({"ignoreAnyDamage":true}), json!({}), json!({})],
            42.0,
        ),
        (vec![json!({"ignoreAnyDamage":true}); 3], 50.0),
    ] {
        let fights: Vec<_> = grants.into_iter().map(|grant| json!({"Attacker":weapon(),"Defender":{"attack":0,"hit":4,"dmgN":0,"dmgC":0},"attackerStrategy":"AllStrike","defenderStrategy":"AllStrike","defenderProtection":grant})).collect();
        let result = calculate(
            "fight",
            json!({"Attacker":{"wounds":50},"Defender":{"wounds":50},"Fights":fights}),
            3,
        );
        assert_eq!(result["display"]["retaliatorAverageHealth"], health);
    }
}

#[test]
fn invalid_grant_length_is_rejected() {
    let input = json!({"mode":"shoot","sourceIndices":[0],"data":{"Attackers":[weapon()],"Defender":{"wound":8},"ProtectionGrants":[]}});
    assert!(calculate_json(&input.to_string(), &Control::default())
        .unwrap_err()
        .contains("grants"));
}
