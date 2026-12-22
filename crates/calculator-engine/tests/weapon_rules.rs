use calculator_engine::{calculate_json, control::Control, model::Rules, rolls::generate};
use serde_json::{json, Value};

fn critical(damage: i32) -> Value {
    json!({"attack":1,"hit":6,"dmgN":0,"dmgC":damage,
        "rules":{"accurateCrit":1,"sanctifiersBlaze":true}})
}
fn shoot(attackers: Vec<Value>, defender: Value, grants: Option<Vec<Value>>) -> Value {
    let count = attackers.len();
    let mut data = json!({"Attackers":attackers,"Defender":defender});
    if let Some(grants) = grants {
        data["ProtectionGrants"] = json!(grants);
    }
    let input = json!({"mode":"shoot","sourceIndices":vec![0;count],"data":data});
    serde_json::from_str(&calculate_json(&input.to_string(), &Control::default()).unwrap()).unwrap()
}
fn defender() -> Value {
    json!({"defence":0,"hit":4,"wound":40})
}
fn damage(result: &Value) -> f64 {
    result["display"]["expectedDamage"].as_f64().unwrap()
}
fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() < 1e-10, "{actual} != {expected}");
}

#[test]
fn punishing_converts_only_one_failure_and_severe_does_not_enable_it() {
    let rules = Rules {
        punishing: true,
        severe: true,
        accurate: 1,
        ..Rules::default()
    };
    let rolls = generate(2, 6, &rules, false, false, &Control::default()).unwrap();
    // A retained normal and failed die become one Severe critical, still with a failure.
    close(
        rolls
            .iter()
            .filter(|r| r.crits == 1 && r.hits == 0 && r.fails == 1)
            .map(|r| r.probability)
            .sum(),
        5.0 / 6.0,
    );
    let rules = Rules {
        punishing: true,
        accuratecrit: 1,
        ..Rules::default()
    };
    let rolls = generate(3, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.crits == 1 && r.hits == 1 && r.fails == 1)
            .map(|r| r.probability)
            .sum(),
        25.0 / 36.0,
    );
}

#[test]
fn guidance_converts_a_post_reroll_miss_or_upgrades_a_hit_when_none_remain() {
    let rules = Rules {
        guidance: true,
        ..Rules::default()
    };
    let rolls = generate(1, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|roll| roll.fails == 0 && roll.hits == 1 && roll.crits == 0)
            .map(|roll| roll.probability)
            .sum(),
        5.0 / 6.0,
    );
    close(
        rolls
            .iter()
            .filter(|roll| roll.crits == 1)
            .map(|roll| roll.probability)
            .sum(),
        1.0 / 6.0,
    );

    let rules = Rules {
        guidance: true,
        accurate: 1,
        ..Rules::default()
    };
    let rolls = generate(1, 4, &rules, false, false, &Control::default()).unwrap();
    assert_eq!(rolls.len(), 1);
    assert_eq!((rolls[0].fails, rolls[0].hits, rolls[0].crits), (0, 0, 1));

    let rules = Rules {
        guidance: true,
        basicrerolls: 1,
        ..Rules::default()
    };
    let rolls = generate(1, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|roll| roll.hits == 1 && roll.crits == 0)
            .map(|roll| roll.probability)
            .sum(),
        25.0 / 36.0,
    );
    close(
        rolls
            .iter()
            .filter(|roll| roll.crits == 1)
            .map(|roll| roll.probability)
            .sum(),
        11.0 / 36.0,
    );

    let rolls = generate(1, 4, &rules, false, true, &Control::default()).unwrap();
    assert!(rolls.iter().all(|roll| roll.crits == 0));
    assert!(generate(
        1,
        4,
        &Rules {
            guidance: true,
            ..Rules::default()
        },
        true,
        false,
        &Control::default(),
    )
    .is_err());
}

#[test]
fn blaze_is_uniform_d3_once_even_with_multiple_criticals() {
    let result = shoot(vec![critical(3)], defender(), None);
    close(damage(&result), 5.0);
    let health = &result["referenceResult"]["combined"]["defenderHealthDistribution"];
    assert_eq!(health.as_object().unwrap().len(), 3);
    for h in [34, 35, 36] {
        close(health[h.to_string()].as_f64().unwrap(), 1.0 / 3.0);
    }
    let mut attack = critical(3);
    attack["attack"] = json!(2);
    attack["rules"]["accurateCrit"] = json!(2);
    close(damage(&shoot(vec![attack], defender(), None)), 8.0);
}

#[test]
fn blaze_is_consumed_once_across_repeated_and_separate_attacks() {
    for grants in [None, Some(vec![json!({}); 3])] {
        close(
            damage(&shoot(vec![critical(3); 3], defender(), grants)),
            11.0,
        );
    }
    // Consumption is branch-local, not a global flag shared between rolled outcomes.
    let mut random = critical(3);
    random["rules"]
        .as_object_mut()
        .unwrap()
        .remove("accurateCrit");
    close(
        damage(&shoot(
            vec![random; 2],
            defender(),
            Some(vec![json!({}); 2]),
        )),
        29.0 / 18.0,
    );
}

#[test]
fn normal_saved_ignored_and_zero_damage_criticals_do_not_trigger_blaze() {
    let mut normal = critical(3);
    normal["dmgN"] = json!(3);
    normal["rules"]["accurateCrit"] = json!(0);
    normal["rules"]["accurate"] = json!(1);
    close(damage(&shoot(vec![normal], defender(), None)), 3.0);
    close(
        damage(&shoot(vec![critical(0), critical(3)], defender(), None)),
        5.0,
    );
    let mut saved = defender();
    saved["defence"] = json!(1);
    saved["rules"] = json!({"coverCrit":1});
    close(damage(&shoot(vec![critical(3)], saved, None)), 0.0);
    close(
        damage(&shoot(
            vec![critical(3); 2],
            defender(),
            Some(vec![json!({"ignoreAnyDamage":true}), json!({})]),
        )),
        5.0,
    );
}

#[test]
fn reduction_and_halving_affect_critical_damage_but_not_the_d3_bonus() {
    let mut reduced = defender();
    reduced["reduction"] = json!({"mode":"all","threshold":2,"roll":0});
    close(damage(&shoot(vec![critical(3)], reduced, None)), 4.0);
    close(
        damage(&shoot(
            vec![critical(3)],
            defender(),
            Some(vec![json!({"halfFirstDamage":true})]),
        )),
        4.0,
    );
}

#[test]
fn saves_include_blaze_when_choosing_which_hit_to_block() {
    let mut attack = critical(3);
    attack["attack"] = json!(2);
    attack["dmgN"] = json!(4);
    attack["rules"]["accurate"] = json!(1);
    let mut saved = defender();
    saved["defence"] = json!(1);
    saved["rules"] = json!({"coverCrit":1});
    close(damage(&shoot(vec![attack], saved, None)), 4.0);
}

#[test]
fn purity_seals_discards_one_failure_and_converts_one_only_after_rerolls() {
    for (basicrerolls, relentless, expected) in [
        (0, false, 25.0 / 36.0),
        (1, false, 125.0 / 216.0),
        (0, true, 625.0 / 1296.0),
    ] {
        let rules = Rules {
            purityseals: true,
            basicrerolls,
            relentless,
            ..Rules::default()
        };
        let rolls = generate(2, 6, &rules, false, false, &Control::default()).unwrap();
        close(
            rolls
                .iter()
                .filter(|r| r.hits == 1 && r.crits == 0 && r.fails == 0 && r.discarded == 1)
                .map(|r| r.probability)
                .sum(),
            expected,
        );
        close(rolls.iter().map(|r| r.probability).sum(), 1.0);
        assert!(rolls
            .iter()
            .all(|r| r.hits + r.crits + r.fails + r.discarded == 2));
    }
    let rules = Rules {
        purityseals: true,
        ..Rules::default()
    };
    let rolls = generate(1, 6, &rules, false, false, &Control::default()).unwrap();
    assert!(rolls.iter().all(|r| r.discarded == 0));
    close(
        rolls
            .iter()
            .filter(|r| r.fails == 1)
            .map(|r| r.probability)
            .sum(),
        5.0 / 6.0,
    );
    let rolls = generate(9, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.hits == 1 && r.crits == 0 && r.fails == 7 && r.discarded == 1)
            .map(|r| r.probability)
            .sum(),
        (5.0f64 / 6.0).powi(9),
    );
    assert!(rolls
        .iter()
        .all(|r| r.discarded <= 1 && r.hits + r.crits + r.fails + r.discarded == 9));
    close(rolls.iter().map(|r| r.probability).sum(), 1.0);
}

#[test]
fn purity_seals_runs_after_punishing_and_before_rending_and_severe() {
    let rules = Rules {
        purityseals: true,
        punishing: true,
        accuratecrit: 1,
        ..Rules::default()
    };
    let rolls = generate(3, 6, &rules, false, false, &Control::default()).unwrap();
    assert!(rolls.iter().all(|r| r.discarded == 0));
    let rolls = generate(4, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.hits == 2 && r.crits == 1 && r.discarded == 1 && r.fails == 0)
            .map(|r| r.probability)
            .sum(),
        125.0 / 216.0,
    );
    let rules = Rules {
        purityseals: true,
        severe: true,
        ..Rules::default()
    };
    let rolls = generate(2, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.crits == 1 && r.hits == 0 && r.discarded == 1 && r.fails == 0)
            .map(|r| r.probability)
            .sum(),
        25.0 / 36.0,
    );
    let rules = Rules {
        purityseals: true,
        rending: true,
        accuratecrit: 1,
        ..Rules::default()
    };
    let rolls = generate(3, 6, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.crits == 2 && r.hits == 0 && r.discarded == 1 && r.fails == 0)
            .map(|r| r.probability)
            .sum(),
        25.0 / 36.0,
    );
}

#[test]
fn purity_seals_and_obscured_can_discard_two_dice_without_losing_probability() {
    let rules = Rules {
        purityseals: true,
        ..Rules::default()
    };
    let rolls = generate(2, 6, &rules, false, true, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.discarded == 2 && r.hits == 0 && r.crits == 0 && r.fails == 0)
            .map(|r| r.probability)
            .sum(),
        25.0 / 36.0,
    );
    close(rolls.iter().map(|r| r.probability).sum(), 1.0);
    assert!(rolls
        .iter()
        .all(|r| r.hits + r.crits + r.fails + r.discarded == 2));
    assert!(generate(2, 6, &rules, true, false, &Control::default()).is_err());
}

#[test]
fn crit_fishing_rerolls_normals_and_failures_once_and_respects_lethal() {
    for (lethal, expected_crit, expected_hit, expected_fail) in [
        (6, 11.0 / 36.0, 5.0 / 18.0, 5.0 / 12.0),
        (5, 5.0 / 9.0, 1.0 / 9.0, 1.0 / 3.0),
    ] {
        let rules = Rules {
            critfishrelentless: true,
            lethal,
            ..Rules::default()
        };
        for saves in [false, true] {
            let rolls = generate(1, 4, &rules, saves, false, &Control::default()).unwrap();
            close(
                rolls.iter().map(|r| r.crits as f64 * r.probability).sum(),
                expected_crit,
            );
            close(
                rolls.iter().map(|r| r.hits as f64 * r.probability).sum(),
                expected_hit,
            );
            close(
                rolls.iter().map(|r| r.fails as f64 * r.probability).sum(),
                expected_fail,
            );
            close(rolls.iter().map(|r| r.probability).sum(), 1.0);
        }
    }
}

#[test]
fn crit_fishing_keeps_automatic_results_and_does_not_stack_rerolls() {
    let rules = Rules {
        critfishrelentless: true,
        accurate: 1,
        ..Rules::default()
    };
    let rolls = generate(1, 4, &rules, false, false, &Control::default()).unwrap();
    assert_eq!(rolls.len(), 1);
    assert_eq!(rolls[0].hits, 1);
    assert_eq!(rolls[0].crits, 0);
    let rules = Rules {
        critfishrelentless: true,
        accuratecrit: 1,
        ..Rules::default()
    };
    let rolls = generate(2, 4, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls.iter().map(|r| r.crits as f64 * r.probability).sum(),
        1.0 + 11.0 / 36.0,
    );
    let rules = Rules {
        critfishrelentless: true,
        cover: 1,
        ..Rules::default()
    };
    let rolls = generate(1, 4, &rules, true, false, &Control::default()).unwrap();
    assert_eq!(rolls.len(), 1);
    assert_eq!(rolls[0].hits, 1);
    let rules = Rules {
        critfishrelentless: true,
        relentless: true,
        ceaseless: true,
        balanced: true,
        basicrerolls: 36,
        ..Rules::default()
    };
    for dice in [2, 9] {
        let rolls = generate(dice, 4, &rules, false, false, &Control::default()).unwrap();
        close(
            rolls.iter().map(|r| r.crits as f64 * r.probability).sum(),
            dice as f64 * 11.0 / 36.0,
        );
        close(rolls.iter().map(|r| r.probability).sum(), 1.0);
        assert!(rolls
            .iter()
            .all(|r| r.fails + r.hits + r.crits + r.discarded == dice));
    }
}

#[test]
fn crit_fishing_finishes_before_purity_seals_and_obscured_still_suppresses_crits() {
    let rules = Rules {
        critfishrelentless: true,
        purityseals: true,
        ..Rules::default()
    };
    let rolls = generate(2, 4, &rules, false, false, &Control::default()).unwrap();
    close(
        rolls
            .iter()
            .filter(|r| r.discarded == 1 && r.crits == 0 && r.hits == 1 && r.fails == 0)
            .map(|r| r.probability)
            .sum(),
        25.0 / 144.0,
    );
    let rules = Rules {
        critfishrelentless: true,
        ..Rules::default()
    };
    let rolls = generate(2, 4, &rules, false, true, &Control::default()).unwrap();
    assert!(rolls.iter().all(|r| r.crits == 0));
    close(
        rolls
            .iter()
            .filter(|r| r.fails == 2)
            .map(|r| r.probability)
            .sum(),
        0.25,
    );
    close(rolls.iter().map(|r| r.probability).sum(), 1.0);
}
