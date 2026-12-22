//! Shooting with branch-local remaining protections and explicit row grants.
use crate::{control::Control, model::*, protection::choices, rolls, EngineResult};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap},
    sync::Arc,
};

// The high bit carries sequence-wide Blaze consumption independently of protections.
const BLAZE_SPENT: u8 = 16;
type Damage = Vec<((i32, u8, bool), f64)>;
type SavesKey = (i32, i32, i32, i32, u8);
type DamageKey = (i32, i32, u8, bool);

struct Solver {
    normal: i32,
    critical: i32,
    reduction: Reduction,
    normal_mean: f64,
    critical_mean: f64,
    blaze: bool,
    saves: HashMap<SavesKey, Arc<Damage>>,
    damage: HashMap<DamageKey, Arc<Damage>>,
}
fn mean(outcomes: &Damage) -> f64 {
    outcomes
        .iter()
        .map(|((damage, _, blaze), p)| (*damage as f64 + if *blaze { 2.0 } else { 0.0 }) * p)
        .sum()
}
impl Solver {
    fn new(normal: i32, critical: i32, reduction: Reduction, blaze: bool) -> Self {
        let reduced_mean = |damage, normal| {
            reduction
                .outcomes(damage, normal)
                .iter()
                .map(|(d, p)| *d as f64 * p)
                .sum()
        };
        Self {
            normal,
            critical,
            blaze,
            normal_mean: reduced_mean(normal, true),
            critical_mean: reduced_mean(critical, false),
            reduction,
            saves: HashMap::new(),
            damage: HashMap::new(),
        }
    }
    fn resolve(
        &mut self,
        h: i32,
        c: i32,
        n: i32,
        k: i32,
        p: u8,
        ctl: &Control,
    ) -> EngineResult<Arc<Damage>> {
        ctl.check()?;
        let key = (h, c, n, k, p);
        if let Some(result) = self.saves.get(&key) {
            return Ok(Arc::clone(result));
        }
        let mut best = self.damage(h, c, p, false, ctl)?;
        for candidate in [
            (k > 0 && h > 0).then(|| (h - 1, c, n, k - 1)),
            (k > 0 && c > 0).then(|| (h, c - 1, n, k - 1)),
            (n > 0 && h > 0).then(|| (h - 1, c, n - 1, k)),
            (n >= 2 && c > 0).then(|| (h, c - 1, n - 2, k)),
        ]
        .into_iter()
        .flatten()
        {
            let other = self.resolve(candidate.0, candidate.1, candidate.2, candidate.3, p, ctl)?;
            if mean(&other) < mean(&best) - 1e-12 {
                best = other;
            }
        }
        self.saves.insert(key, Arc::clone(&best));
        Ok(best)
    }
    fn damage(
        &mut self,
        h: i32,
        c: i32,
        p: u8,
        blaze_triggered: bool,
        ctl: &Control,
    ) -> EngineResult<Arc<Damage>> {
        ctl.check()?;
        if h == 0 && c == 0 {
            return Ok(Arc::new(vec![((0, p, blaze_triggered), 1.0)]));
        }
        let key = (h, c, p, blaze_triggered);
        if let Some(result) = self.damage.get(&key) {
            return Ok(Arc::clone(result));
        }
        let normal = h > 0 && (c == 0 || self.normal_mean >= self.critical_mean);
        let mut merged = Ordered::default();
        for (damage, probability) in self
            .reduction
            .outcomes(if normal { self.normal } else { self.critical }, normal)
        {
            let mut best: Option<Damage> = None;
            for option in choices(damage, normal, Protection::from_mask(p)) {
                let base = self.damage(
                    h - normal as i32,
                    c - (!normal) as i32,
                    option.remaining.mask() | (p & BLAZE_SPENT),
                    blaze_triggered || (self.blaze && !normal && option.damage > 0),
                    ctl,
                )?;
                let shifted = base
                    .iter()
                    .map(|((d, remaining, blaze), probability)| {
                        Ok((
                            (
                                checked_add(*d, option.damage)?,
                                *remaining,
                                *blaze || (self.blaze && !normal && option.damage > 0),
                            ),
                            *probability,
                        ))
                    })
                    .collect::<EngineResult<Damage>>()?;
                if best
                    .as_ref()
                    .is_none_or(|old| mean(&shifted) < mean(old) - 1e-12)
                {
                    best = Some(shifted);
                }
            }
            for (outcome, p) in best.unwrap() {
                merged.add(outcome, probability * p);
            }
        }
        let result = Arc::new(merged.entries);
        self.damage.insert(key, Arc::clone(&result));
        Ok(result)
    }
}

struct Prepared {
    outcomes: Vec<((i32, i32, u8), f64)>,
}
impl Prepared {
    fn new(
        a: &Weapon,
        d: &Defender,
        incoming: u8,
        rolls: &mut rolls::RollCache,
        ctl: &Control,
    ) -> EngineResult<Self> {
        a.validate_damage()?;
        d.rules.validate(true)?;
        d.reduction.validate()?;
        if !(0..=255).contains(&d.defence) || !(1..=6).contains(&d.hit) {
            return Err("Invalid defence dice or save threshold.".into());
        }
        let attacks = rolls.generate(a.attack, a.hit, &a.rules, false, d.rules.obscured, ctl)?;
        let mut saves = HashMap::new();
        let mut solver = Solver::new(
            a.dmgn,
            a.dmgc,
            d.reduction.clone(),
            a.rules.sanctifiersblaze && incoming & BLAZE_SPENT == 0,
        );
        let mut outcomes = Ordered::default();
        for attack in attacks.iter() {
            ctl.check()?;
            let devastating = checked_mul(a.rules.devastating, attack.crits)?;
            if devastating >= d.wound {
                outcomes.add((devastating, 0, incoming), attack.probability);
                continue;
            }
            let piercing = if d.rules.ignorepiercing {
                0
            } else {
                a.rules.piercing.max(if attack.crits > 0 {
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
                for ((damage, remaining, blaze), p) in solver
                    .resolve(
                        attack.hits,
                        attack.crits,
                        save.hits,
                        save.crits,
                        incoming,
                        ctl,
                    )?
                    .iter()
                {
                    let probability = attack.probability * save.probability * p;
                    if *blaze {
                        for bonus in 1..=3 {
                            outcomes.add(
                                (
                                    devastating,
                                    checked_add(*damage, bonus)?,
                                    *remaining | BLAZE_SPENT,
                                ),
                                probability / 3.0,
                            );
                        }
                    } else {
                        outcomes.add((devastating, *damage, *remaining), probability);
                    }
                }
            }
        }
        Ok(Self {
            outcomes: outcomes.entries,
        })
    }
    fn resolve(
        &self,
        wounds: i32,
        incoming: u8,
        ctl: &Control,
    ) -> EngineResult<Vec<((i32, u8, i32), f64)>> {
        let mut ending = Ordered::default();
        for ((devastating, normal, remaining), p) in &self.outcomes {
            ctl.check()?;
            let bypass_kill = *devastating >= wounds;
            let damage = if bypass_kill {
                *devastating
            } else {
                checked_add(*devastating, *normal)?
            };
            ending.add(
                (
                    (wounds - damage).max(0),
                    if bypass_kill { incoming } else { *remaining },
                    damage,
                ),
                *p,
            );
        }
        Ok(ending.entries)
    }
}

fn summary(current: &BTreeMap<(i32, u8), f64>, damage: f64, scale: f64) -> Value {
    let mut health = BTreeMap::<i32, f64>::new();
    for ((wounds, _), p) in current {
        *health.entry(*wounds).or_default() += p * scale;
    }
    let mut value = crate::sequence::shoot_summary(health, damage);
    value["states"] = json!(current.iter().map(|((wounds, protection), p)| json!({"defenderWounds":wounds,"defenderProtection":Protection::from_mask(*protection),"probability":p*scale})).collect::<Vec<_>>());
    value
}

pub fn sequence(
    attackers: &[Weapon],
    defender: &Defender,
    defenders: Option<&[Defender]>,
    grants: &[Protection],
    ctl: &Control,
) -> EngineResult<Value> {
    if grants.len() != attackers.len() {
        return Err("Protection grants must match attack executions.".into());
    }
    let wounds = defender.wound.max(0);
    let mut current = BTreeMap::from([((wounds, 0u8), 1.0)]);
    let mut combined = summary(&current, 0.0, 1.0);
    let mut steps = Vec::new();
    let mut total = 0.0;
    let mut prepared = HashMap::<(Weapon, Defender, u8), Prepared>::new();
    let mut rolls = rolls::RollCache::default();
    for (index, attacker) in attackers.iter().enumerate() {
        ctl.check()?;
        let d = defenders.map(|values| &values[index]).unwrap_or(defender);
        let grant = grants[index].mask();
        let mut prepare = |mask: u8| -> EngineResult<()> {
            let key = (attacker.clone(), d.clone(), mask);
            if !prepared.contains_key(&key) {
                prepared.insert(key, Prepared::new(attacker, d, mask, &mut rolls, ctl)?);
                ctl.metrics
                    .preparation_misses
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            } else {
                ctl.metrics
                    .preparation_hits
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            }
            Ok(())
        };
        let alone_mask = d.protection.mask();
        prepare(alone_mask)?;
        for ((w, mask), _) in &current {
            if *w > 0 {
                prepare(*mask | grant)?;
            }
        }
        let alone = prepared[&(attacker.clone(), d.clone(), alone_mask)]
            .resolve(wounds, alone_mask, ctl)?;
        let mut alone_states = BTreeMap::new();
        let mut alone_damage = 0.0;
        for ((w, mask, damage), p) in alone {
            *alone_states.entry((w, mask)).or_default() += p;
            alone_damage += damage as f64 * p;
        }
        let isolated = summary(&alone_states, alone_damage, 1.0);
        let mut ending = BTreeMap::new();
        let (mut occurs, mut kills, mut damage) = (0.0, 0.0, 0.0);
        for ((w, mask), p) in &current {
            if *w == 0 {
                continue;
            }
            occurs += p;
            let incoming = *mask | grant;
            for ((w, remaining, dealt), probability) in
                prepared[&(attacker.clone(), d.clone(), incoming)].resolve(*w, incoming, ctl)?
            {
                let probability = p * probability;
                *ending.entry((w, remaining)).or_default() += probability;
                damage += dealt as f64 * probability;
                if w == 0 {
                    kills += probability;
                }
            }
        }
        let conditional = if occurs > 0.0 {
            summary(&ending, damage / occurs, 1.0 / occurs)
        } else {
            Value::Null
        };
        for ((w, mask), p) in &current {
            if *w == 0 {
                *ending.entry((*w, *mask)).or_default() += p;
            }
        }
        current = ending;
        total += damage;
        combined = summary(&current, total, 1.0);
        steps.push(json!({"attackNumber":index+1,"isolated":isolated,"probabilityAttackOccurs":occurs,"killProbabilityThisAttack":kills,"expectedDamageThisAttack":damage,"whenAttackOccurs":conditional,"combined":combined}));
    }
    Ok(json!({"attacks":steps,"combined":combined}))
}
