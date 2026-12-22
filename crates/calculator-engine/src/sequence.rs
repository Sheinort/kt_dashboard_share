use crate::{
    control::Control,
    fight::{FightSolver, Resolved, State},
    model::*,
    rolls::{self, Roll},
    shoot::{unprotected, ReducedShootSolver, ShootSolver},
    EngineResult,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::{atomic::Ordering, Arc};
type Health = BTreeMap<i32, f64>;
fn add(health: &mut Health, w: i32, p: f64) {
    if p != 0.0 {
        *health.entry(w).or_default() += p;
    }
}
pub(crate) fn shoot_summary(health: Health, damage: f64) -> Value {
    json!({"pkill":health.get(&0).copied().unwrap_or(0.0),"expectedDamage":damage,"expectedHealthD":health.iter().map(|(h,p)|*h as f64*p).sum::<f64>(),"defenderHealthDistribution":health})
}
#[derive(Deserialize)]
#[serde(default)]
struct ShootData {
    attackers: Vec<Weapon>,
    defender: Defender,
    defenders: Option<Vec<Defender>>,
    protectiongrants: Option<Vec<Protection>>,
}
impl Default for ShootData {
    fn default() -> Self {
        Self {
            attackers: Vec::new(),
            defender: Defender::default(),
            defenders: None,
            protectiongrants: None,
        }
    }
}
struct PreparedShoot {
    starting_wounds: i32,
    outcomes: Vec<((i32, i32), f64)>,
    cache: HashMap<i32, Value>,
}
impl PreparedShoot {
    fn new(
        a: &Weapon,
        d: &Defender,
        rolls: &mut rolls::RollCache,
        ctl: &Control,
    ) -> EngineResult<Self> {
        a.validate_damage()?;
        d.rules.validate(true)?;
        d.reduction.validate()?;
        if !(0..=255).contains(&d.defence) || !(1..=6).contains(&d.hit) {
            return Err("Invalid defence dice or save threshold.".into());
        }
        let ar = rolls.generate(a.attack, a.hit, &a.rules, false, d.rules.obscured, ctl)?;
        let mut saves = HashMap::new();
        let mut solver = ShootSolver::new(a.dmgn, a.dmgc, d.protection);
        let mut reduced =
            ReducedShootSolver::new(a.dmgn, a.dmgc, d.protection, d.reduction.clone());
        let mut result = Ordered::default();
        if d.wound > 0 {
            for roll in ar.iter() {
                ctl.check()?;
                let devastating = checked_mul(a.rules.devastating, roll.crits)?;
                if devastating >= d.wound {
                    result.add((devastating, 0), roll.probability);
                    continue;
                }
                let piercing = if d.rules.ignorepiercing {
                    0
                } else {
                    a.rules.piercing.max(if roll.crits > 0 {
                        a.rules.piercingcrits
                    } else {
                        0
                    })
                };
                let dice = (d.defence - piercing).max(0);
                if !saves.contains_key(&dice) {
                    saves.insert(
                        dice,
                        rolls.generate(dice, d.hit, &d.rules, true, false, ctl)?,
                    );
                }
                for save in saves[&dice].iter() {
                    let p = roll.probability * save.probability;
                    if d.reduction.active() {
                        for (damage, probability) in
                            reduced.calculate(roll.hits, roll.crits, save.hits, save.crits, ctl)?
                        {
                            result.add((devastating, damage), p * probability);
                        }
                    } else {
                        let damage = if d.protection.mask() != 0 {
                            solver.calculate(roll.hits, roll.crits, save.hits, save.crits, ctl)?
                        } else {
                            unprotected(
                                roll.hits, roll.crits, save.hits, save.crits, a.dmgn, a.dmgc,
                            )
                        };
                        result.add((devastating, damage), p);
                    }
                }
            }
        }
        Ok(Self {
            starting_wounds: d.wound.max(0),
            outcomes: result.entries,
            cache: HashMap::new(),
        })
    }
    fn resolve(&mut self, w: i32, ctl: &Control) -> EngineResult<Value> {
        if w < 0 || w > self.starting_wounds {
            return Err("Wounds are outside the prepared attack's range.".into());
        }
        if let Some(result) = self.cache.get(&w) {
            return Ok(result.clone());
        }
        let mut health = Health::new();
        let mut expected = 0.0;
        if w == 0 {
            add(&mut health, 0, 1.0);
        } else {
            for ((devastating, normal), p) in &self.outcomes {
                ctl.check()?;
                let damage = if *devastating >= w {
                    *devastating
                } else {
                    checked_add(*devastating, *normal)?
                };
                let ending_wounds = w.wrapping_sub(damage).max(0);
                if self.starting_wounds <= 4096 && ending_wounds > self.starting_wounds {
                    return Err("Health accumulation exceeded the reference's dense range.".into());
                }
                add(&mut health, ending_wounds, *p);
                expected += damage as f64 * p;
            }
        }
        let result = shoot_summary(health, expected);
        self.cache.insert(w, result.clone());
        Ok(result)
    }
}
pub fn shoot_sequence(input: &Value, ctl: &Control) -> EngineResult<Value> {
    let data: ShootData = serde_json::from_value(input.clone()).map_err(|e| e.to_string())?;
    if let Some(ds) = &data.defenders {
        if ds.len() != data.attackers.len() || ds.iter().any(|d| d.wound != data.defender.wound) {
            return Err(
                "Per-attack defenders must match the attackers and share starting wounds.".into(),
            );
        }
    }
    if let Some(grants) = &data.protectiongrants {
        return crate::shoot_sequence::sequence(
            &data.attackers,
            &data.defender,
            data.defenders.as_deref(),
            grants,
            ctl,
        );
    }
    if data.attackers.iter().any(|a| a.rules.sanctifiersblaze) {
        let grants = data
            .attackers
            .iter()
            .enumerate()
            .map(|(i, _)| {
                data.defenders
                    .as_ref()
                    .map(|ds| ds[i].protection)
                    .unwrap_or(data.defender.protection)
            })
            .collect::<Vec<_>>();
        return crate::shoot_sequence::sequence(
            &data.attackers,
            &data.defender,
            data.defenders.as_deref(),
            &grants,
            ctl,
        );
    }
    let wounds = data.defender.wound.max(0);
    let mut current = Health::from([(wounds, 1.0)]);
    let mut combined = shoot_summary(current.clone(), 0.0);
    let mut steps = Vec::new();
    let mut total = 0.0;
    let mut prepared = HashMap::new();
    let mut rolls = rolls::RollCache::default();
    for (i, a) in data.attackers.iter().enumerate() {
        ctl.check()?;
        let d = data
            .defenders
            .as_ref()
            .map(|ds| &ds[i])
            .unwrap_or(&data.defender);
        let key = (a.clone(), d.clone());
        if !prepared.contains_key(&key) {
            let prep = PreparedShoot::new(a, d, &mut rolls, ctl)?;
            prepared.insert(key.clone(), prep);
            ctl.metrics
                .preparation_misses
                .fetch_add(1, Ordering::Relaxed);
        } else {
            ctl.metrics.preparation_hits.fetch_add(1, Ordering::Relaxed);
        }
        let prep = prepared.get_mut(&key).unwrap();
        let isolated = prep.resolve(wounds, ctl)?;
        let mut ending = Health::new();
        let (mut occurs, mut kills, mut damage) = (0.0, 0.0, 0.0);
        for (w, p) in &current {
            if *w == 0 {
                continue;
            }
            occurs += p;
            let result = prep.resolve(*w, ctl)?;
            kills += p * number(&result, "pkill");
            damage += p * number(&result, "expectedDamage");
            for (key, value) in result["defenderHealthDistribution"].as_object().unwrap() {
                add(
                    &mut ending,
                    key.parse().unwrap(),
                    p * value.as_f64().unwrap(),
                );
            }
        }
        let conditional = if occurs > 0.0 {
            shoot_summary(
                ending.iter().map(|(w, p)| (*w, p / occurs)).collect(),
                damage / occurs,
            )
        } else {
            Value::Null
        };
        add(&mut ending, 0, current.get(&0).copied().unwrap_or(0.0));
        current = ending;
        total += damage;
        combined = shoot_summary(current.clone(), total);
        steps.push(json!({"attackNumber":i+1,"isolated":isolated,"probabilityAttackOccurs":occurs,"killProbabilityThisAttack":kills,"expectedDamageThisAttack":damage,"whenAttackOccurs":conditional,"combined":combined}));
    }
    Ok(json!({"attacks":steps,"combined":combined}))
}
pub fn number(v: &Value, key: &str) -> f64 {
    v[key].as_f64().unwrap()
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct End {
    wa: i32,
    wd: i32,
    ap: u8,
    dp: u8,
}
#[derive(Deserialize)]
#[serde(default)]
struct FightData {
    attacker: Fighter,
    defender: Fighter,
    fights: Vec<FightSetup>,
}
impl Default for FightData {
    fn default() -> Self {
        Self {
            attacker: Fighter::default(),
            defender: Fighter::default(),
            fights: Vec::new(),
        }
    }
}
struct PreparedFight {
    ar: Arc<Vec<Roll>>,
    dr: Arc<Vec<Roll>>,
    solver: FightSolver,
    first: bool,
    cache: HashMap<End, Vec<(End, f64)>>,
}
impl PreparedFight {
    fn new(
        a: &Weapon,
        d: &Weapon,
        setup: &FightSetup,
        ra: &Reduction,
        rd: &Reduction,
        rolls: &mut rolls::RollCache,
        ctl: &Control,
    ) -> EngineResult<Self> {
        Ok(Self {
            ar: rolls.generate(a.attack, a.hit, &a.rules, false, false, ctl)?,
            dr: rolls.generate(d.attack, d.hit, &d.rules, false, false, ctl)?,
            solver: FightSolver::new(
                a,
                d,
                setup.attackerstrategy,
                setup.defenderstrategy,
                ra.clone(),
                rd.clone(),
                true,
                true,
            )?,
            first: setup.attackeractsfirst,
            cache: HashMap::new(),
        })
    }
    fn resolve(&mut self, start: End, ctl: &Control) -> EngineResult<Vec<(End, f64)>> {
        if let Some(v) = self.cache.get(&start) {
            return Ok(v.clone());
        }
        if start.wa == 0 || start.wd == 0 {
            return Ok(vec![(start, 1.0)]);
        }
        let mut ending = Ordered::default();
        for a in self.ar.iter() {
            for d in self.dr.iter() {
                ctl.check()?;
                let p = a.probability * d.probability;
                if p == 0.0 {
                    continue;
                }
                let state = State {
                    ah: a.hits,
                    ac: a.crits,
                    dh: d.hits,
                    dc: d.crits,
                    wa: start.wa,
                    wd: start.wd,
                    ap: Protection::from_mask(start.ap),
                    dp: Protection::from_mask(start.dp),
                    turn: self.first,
                    sa: false,
                    sd: false,
                    phase: 0,
                    first: self.first,
                };
                let mut accumulate = |r: crate::fight::Outcome, probability: f64| {
                    ending.add(
                        End {
                            wa: r.attacker_wounds,
                            wd: r.defender_wounds,
                            ap: r.remaining_attacker_protection.mask(),
                            dp: r.remaining_defender_protection.mask(),
                        },
                        p * probability,
                    );
                };
                match self.solver.resolve(state, ctl)? {
                    Resolved::Deterministic(r) => accumulate(r, 1.0),
                    Resolved::Distribution(d) => {
                        for (r, probability) in &d.outcomes {
                            accumulate(r.outcome(), *probability);
                        }
                    }
                }
            }
        }
        self.cache.insert(start, ending.entries.clone());
        Ok(ending.entries)
    }
}
fn fight_summary(outcomes: &[(End, f64)], scale: f64) -> Value {
    let (mut ah, mut dh) = (Health::new(), Health::new());
    let mut joint = BTreeMap::<(i32, i32), f64>::new();
    let mut states = outcomes.to_vec();
    let (mut da, mut dd, mut ma, mut md) = (0.0, 0.0, 0.0, 0.0);
    for (s, p) in outcomes {
        let p = p * scale;
        add(&mut ah, s.wa, p);
        add(&mut dh, s.wd, p);
        *joint.entry((s.wa, s.wd)).or_default() += p;
        if s.wa == 0 {
            da += p;
        }
        if s.wd == 0 {
            dd += p;
        }
        ma += s.wa as f64 * p;
        md += s.wd as f64 * p;
    }
    states.sort_by_key(|(s, _)| (s.wa, s.wd, s.ap, s.dp));
    json!({"pAttakerDeath":da,"pDefenderDeath":dd,"expectedHealthA":ma,"expectedHealthD":md,"attackerHealthDistribution":ah,"defenderHealthDistribution":dh,
        "jointHealthDistribution":joint.into_iter().map(|((wa,wd),p)|json!({"attackerWounds":wa,"defenderWounds":wd,"probability":p})).collect::<Vec<_>>(),
        "states":states.into_iter().map(|(s,p)|json!({"attackerWounds":s.wa,"defenderWounds":s.wd,"attackerProtection":Protection::from_mask(s.ap),"defenderProtection":Protection::from_mask(s.dp),"probability":p*scale})).collect::<Vec<_>>()})
}
pub fn fight_sequence(input: &Value, ctl: &Control) -> EngineResult<Value> {
    let data: FightData = serde_json::from_value(input.clone()).map_err(|e| e.to_string())?;
    data.attacker.reduction.validate()?;
    data.defender.reduction.validate()?;
    let initial = End {
        wa: data.attacker.wounds.max(0),
        wd: data.defender.wounds.max(0),
        ap: data.attacker.protection.mask(),
        dp: data.defender.protection.mask(),
    };
    let mut current = vec![(initial, 1.0)];
    let mut combined = fight_summary(&current, 1.0);
    let mut steps = Vec::new();
    let mut prepared = HashMap::new();
    let mut rolls = rolls::RollCache::default();
    for (i, setup) in data.fights.iter().enumerate() {
        ctl.check()?;
        let a = setup.attacker.as_ref().unwrap_or(&data.attacker.weapon);
        let d = setup.defender.as_ref().unwrap_or(&data.defender.weapon);
        let key = (
            a.clone(),
            d.clone(),
            data.attacker.reduction.clone(),
            data.defender.reduction.clone(),
            data.attacker.protection,
            data.defender.protection,
            setup.attackerstrategy,
            setup.defenderstrategy,
            setup.attackeractsfirst,
        );
        if !prepared.contains_key(&key) {
            prepared.insert(
                key.clone(),
                PreparedFight::new(
                    setup.attacker.as_ref().unwrap_or(&data.attacker.weapon),
                    setup.defender.as_ref().unwrap_or(&data.defender.weapon),
                    setup,
                    &data.attacker.reduction,
                    &data.defender.reduction,
                    &mut rolls,
                    ctl,
                )?,
            );
            ctl.metrics
                .preparation_misses
                .fetch_add(1, Ordering::Relaxed);
        } else {
            ctl.metrics.preparation_hits.fetch_add(1, Ordering::Relaxed);
        }
        let prep = prepared.get_mut(&key).unwrap();
        let isolated = fight_summary(&prep.resolve(initial, ctl)?, 1.0);
        let mut ending = Ordered::default();
        let (mut occurs, mut da, mut dd) = (0.0, 0.0, 0.0);
        for (start, p) in &current {
            if start.wa == 0 || start.wd == 0 {
                continue;
            }
            occurs += p;
            let mut refreshed = *start;
            refreshed.ap |= setup.attackerprotection.unwrap_or_default().mask();
            refreshed.dp |= setup.defenderprotection.unwrap_or_default().mask();
            for (end, probability) in prep.resolve(refreshed, ctl)? {
                let probability = p * probability;
                ending.add(end, probability);
                if end.wa == 0 {
                    da += probability;
                }
                if end.wd == 0 {
                    dd += probability;
                }
            }
        }
        let conditional = if occurs > 0.0 {
            fight_summary(&ending.entries, 1.0 / occurs)
        } else {
            Value::Null
        };
        for (start, p) in &current {
            if start.wa == 0 || start.wd == 0 {
                ending.add(*start, *p);
            }
        }
        current = ending.entries;
        combined = fight_summary(&current, 1.0);
        steps.push(json!({"fightNumber":i+1,"isolated":isolated,"probabilityFightOccurs":occurs,"attackerDeathProbabilityThisFight":da,"defenderDeathProbabilityThisFight":dd,"whenFightOccurs":conditional,"combined":combined}));
    }
    Ok(json!({"fights":steps,"combined":combined}))
}
