use crate::{
    control::Control,
    sequence::{fight_sequence, shoot_sequence},
    EngineResult,
};
use serde_json::{json, Value};
fn health(v: &Value) -> Value {
    Value::Array(
        v.as_object()
            .unwrap()
            .iter()
            .map(|(w, p)| json!([w.parse::<i32>().unwrap(), p]))
            .collect(),
    )
}
pub fn calculate(input: &Value, ctl: &Control) -> EngineResult<Value> {
    if let Some(operation) = input["operation"].as_str() {
        return direct(operation, &input["data"], ctl);
    }
    let mode = input["mode"]
        .as_str()
        .ok_or("Calculator mode is required.")?;
    let indices = input["sourceindices"]
        .as_array()
        .ok_or("Source indices are required.")?;
    let result = match mode {
        "shoot" => shoot_sequence(&input["data"], ctl)?,
        "fight" => fight_sequence(&input["data"], ctl)?,
        _ => return Err("Unknown calculator mode.".into()),
    };
    let combined = &result["combined"];
    let steps = result[if mode == "shoot" { "attacks" } else { "fights" }]
        .as_array()
        .unwrap();
    if indices.len() < steps.len() {
        return Err("Missing source indices.".into());
    }
    let sections:Vec<_>=steps.iter().enumerate().map(|(i,s)|if mode=="shoot" {json!({"sourceIndex":indices[i],"attackerNormals":null,"attackerCrits":null,"normalSaves":null,"criticalSaves":null,"anyDamageProbability":null,"criticalThroughSavesProbability":null,"incrementalDamage":s["expectedDamageThisAttack"],"additionalKillProbability":s["killProbabilityThisAttack"],"standaloneExpectedDamage":s["isolated"]["expectedDamage"],"standaloneKillProbability":s["isolated"]["pkill"],"targetDeadAfter":s["combined"]["pkill"]})}else {json!({"sourceIndex":indices[i],"fighterNormals":null,"fighterCrits":null,"retaliatorNormals":null,"retaliatorCrits":null,"fighterHealthAfter":s["combined"]["expectedHealthA"],"retaliatorHealthAfter":s["combined"]["expectedHealthD"],"fighterDeadAfter":s["combined"]["pAttakerDeath"],"retaliatorDeadAfter":s["combined"]["pDefenderDeath"]})}).collect();
    let display = if mode == "shoot" {
        json!({"mode":mode,"killProbability":combined["pkill"],"expectedDamage":combined["expectedDamage"],"health":health(&combined["defenderHealthDistribution"]),"sections":sections})
    } else {
        json!({"mode":mode,"fighterDeathProbability":combined["pAttakerDeath"],"retaliatorDeathProbability":combined["pDefenderDeath"],"fighterAverageHealth":combined["expectedHealthA"],"retaliatorAverageHealth":combined["expectedHealthD"],"fighterHealth":health(&combined["attackerHealthDistribution"]),"retaliatorHealth":health(&combined["defenderHealthDistribution"]),"sections":sections})
    };
    Ok(json!({"mode":mode,"display":display,"referenceResult":result}))
}
fn direct(operation: &str, d: &Value, ctl: &Control) -> EngineResult<Value> {
    use crate::{
        fight::{FightSolver, State},
        model::*,
        protection, rolls,
    };
    let int = |k: &str| d[k].as_i64().unwrap_or(0) as i32;
    let boolean = |k: &str, default: bool| d[k].as_bool().unwrap_or(default);
    fn parse<T: serde::de::DeserializeOwned + Default>(v: &Value) -> EngineResult<T> {
        if v.is_null() {
            Ok(T::default())
        } else {
            serde_json::from_value(v.clone()).map_err(|e| e.to_string())
        }
    }
    match operation {
        "roll" => Ok(json!(rolls::generate(
            int("dice"),
            int("hit"),
            &parse::<Rules>(&d["rules"])?,
            boolean("saves", false),
            boolean("obscured", false),
            ctl
        )?)),
        "protection" => Ok(json!(protection::options(
            int("damage"),
            boolean("normal", false),
            parse(&d["protection"])?
        )
        .into_iter()
        .map(|o| json!({"damage":o.damage,"remaining":o.remaining}))
        .collect::<Vec<_>>())),
        "reduction" => {
            let r: Reduction = parse(&d["reduction"])?;
            r.validate()?;
            Ok(json!(r
                .outcomes(int("damage"), boolean("normal", false))
                .into_iter()
                .map(|(damage, p)| json!({"damage":damage,"probability":p}))
                .collect::<Vec<_>>()))
        }
        "fight" => {
            // Direct oracle strategies use FightSolver enum order, unlike Program's sequence enum.
            let strategy = |key: &str| match int(key) {
                0 => Ok(Strategy::Optimal),
                1 => Ok(Strategy::AllStrike),
                2 => Ok(Strategy::AllParry),
                _ => Err("Unknown fight strategy.".to_string()),
            };
            let mut solver = FightSolver::new(
                &parse::<Weapon>(&d["attacker"])?,
                &parse::<Weapon>(&d["defender"])?,
                strategy("attackerstrategy")?,
                strategy("defenderstrategy")?,
                parse(&d["attackerreduction"])?,
                parse(&d["defenderreduction"])?,
                boolean("preserve", true),
                boolean("bothtargets", true),
            )?;
            let state = State {
                ah: int("ah"),
                ac: int("ac"),
                dh: int("dh"),
                dc: int("dc"),
                wa: int("wa"),
                wd: int("wd"),
                turn: boolean("first", true),
                first: boolean("first", true),
                ap: parse(&d["attackerprotection"])?,
                dp: parse(&d["defenderprotection"])?,
                sa: false,
                sd: false,
                phase: 0,
            };
            Ok(json!(solver
                .solve(state, ctl)?
                .into_iter()
                .map(|(result, p)| json!({"result":result,"probability":p}))
                .collect::<Vec<_>>()))
        }
        _ => Err("Unknown oracle operation.".into()),
    }
}
