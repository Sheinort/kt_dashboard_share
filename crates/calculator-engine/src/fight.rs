use crate::{
    control::Control,
    model::{Ordered, Protection, Reduction, Rules, Strategy, Weapon},
    packed_cache::PackedCache,
    protection::{choices, Choices, OptionDamage, OptionTable},
    EngineResult,
};
use serde::Serialize;
use std::{cmp::Ordering, collections::HashMap, sync::Arc};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct State {
    pub ah: i32,
    pub ac: i32,
    pub dh: i32,
    pub dc: i32,
    pub wa: i32,
    pub wd: i32,
    pub turn: bool,
    pub ap: Protection,
    pub dp: Protection,
    pub sa: bool,
    pub sd: bool,
    pub phase: u8,
    pub first: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
pub struct Move {
    pub action: u8,
    pub target: u8,
}
struct Moves {
    items: [Move; 6],
    len: usize,
}
impl Default for Moves {
    fn default() -> Self {
        Self {
            items: [Move {
                action: 1,
                target: 0,
            }; 6],
            len: 0,
        }
    }
}
impl Moves {
    fn push(&mut self, item: Move) {
        self.items[self.len] = item;
        self.len += 1;
    }
}
impl IntoIterator for Moves {
    type Item = Move;
    type IntoIter = std::iter::Take<std::array::IntoIter<Move, 6>>;
    fn into_iter(self) -> Self::IntoIter {
        self.items.into_iter().take(self.len)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub attacker_wounds: i32,
    pub defender_wounds: i32,
    pub first_action: Move,
    pub remaining_attacker_protection: Protection,
    pub remaining_defender_protection: Protection,
}
pub type Distribution = Vec<(Outcome, f64)>;
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct TerminalOutcome {
    pub attacker_wounds: i32,
    pub defender_wounds: i32,
    pub attacker_protection: u8,
    pub defender_protection: u8,
}
impl TerminalOutcome {
    fn from_outcome(o: Outcome) -> Self {
        Self {
            attacker_wounds: o.attacker_wounds,
            defender_wounds: o.defender_wounds,
            attacker_protection: o.remaining_attacker_protection.mask(),
            defender_protection: o.remaining_defender_protection.mask(),
        }
    }
    pub fn outcome(self) -> Outcome {
        Outcome {
            attacker_wounds: self.attacker_wounds,
            defender_wounds: self.defender_wounds,
            first_action: Move {
                action: 0,
                target: 0,
            },
            remaining_attacker_protection: Protection::from_mask(self.attacker_protection),
            remaining_defender_protection: Protection::from_mask(self.defender_protection),
        }
    }
}
pub struct CachedDistribution {
    pub outcomes: Vec<(TerminalOutcome, f64)>,
    utility: [[f64; 3]; 2],
}
impl CachedDistribution {
    fn new(outcomes: Vec<(TerminalOutcome, f64)>) -> Arc<Self> {
        let mut utility = [[0.0; 3]; 2];
        for (o, p) in &outcomes {
            for (side, (own, enemy)) in [
                (o.attacker_wounds, o.defender_wounds),
                (o.defender_wounds, o.attacker_wounds),
            ]
            .into_iter()
            .enumerate()
            {
                utility[side][0] += category(own, enemy) as f64 * p;
                utility[side][1] -= enemy as f64 * p;
                utility[side][2] += own as f64 * p;
            }
        }
        Arc::new(Self { outcomes, utility })
    }
}
#[derive(Clone, Copy)]
struct Reactions {
    items: [(Choices, f64); 2],
    len: usize,
}
impl IntoIterator for Reactions {
    type Item = (Choices, f64);
    type IntoIter = std::iter::Take<std::array::IntoIter<Self::Item, 2>>;
    fn into_iter(self) -> Self::IntoIter {
        self.items.into_iter().take(self.len)
    }
}
pub enum Resolved {
    Deterministic(Outcome),
    Distribution(Arc<CachedDistribution>),
}
pub struct FightSolver {
    traits: [Rules; 2],
    strategies: [Strategy; 2],
    reductions: [Reduction; 2],
    stochastic: bool,
    preserve: bool,
    both_targets: bool,
    table: OptionTable,
    packed: PackedCache<Outcome>,
    wide: HashMap<State, Outcome>,
    reduced: HashMap<State, Arc<CachedDistribution>>,
    reduced_packed: PackedCache<Arc<CachedDistribution>>,
    terminals: HashMap<TerminalOutcome, Arc<CachedDistribution>>,
    merge_pool: Vec<Ordered<TerminalOutcome>>,
    reactions: Vec<Reactions>,
}
fn category(own: i32, enemy: i32) -> i32 {
    if enemy == 0 {
        if own > 0 {
            3
        } else {
            2
        }
    } else if own > 0 {
        1
    } else {
        0
    }
}
fn compare(l: Outcome, r: Outcome, a: bool) -> Ordering {
    let (lo, le, ro, re) = if a {
        (
            l.attacker_wounds,
            l.defender_wounds,
            r.attacker_wounds,
            r.defender_wounds,
        )
    } else {
        (
            l.defender_wounds,
            l.attacker_wounds,
            r.defender_wounds,
            r.attacker_wounds,
        )
    };
    let cat = category(lo, le);
    let cmp = cat.cmp(&category(ro, re));
    if cmp != Ordering::Equal {
        return cmp;
    }
    if cat == 3 {
        lo.cmp(&ro)
    } else {
        re.cmp(&le).then(lo.cmp(&ro))
    }
}
fn compare_dist(l: &CachedDistribution, r: &CachedDistribution, a: bool) -> Ordering {
    let l = l.utility[(!a) as usize];
    let r = r.utility[(!a) as usize];
    for i in 0..3 {
        if (l[i] - r[i]).abs() > 1e-12 {
            return l[i].partial_cmp(&r[i]).unwrap();
        }
    }
    Ordering::Equal
}
impl FightSolver {
    pub fn new(
        a: &Weapon,
        d: &Weapon,
        sa: Strategy,
        sd: Strategy,
        ra: Reduction,
        rd: Reduction,
        preserve: bool,
        both_targets: bool,
    ) -> EngineResult<Self> {
        a.validate_damage()?;
        d.validate_damage()?;
        ra.validate()?;
        rd.validate()?;
        if a.rules.devastating < 0 || d.rules.devastating < 0 {
            return Err("Devastating must be nonnegative.".into());
        }
        let raw = [a.dmgn, a.dmgc, d.dmgn, d.dmgc];
        let outcomes = [
            rd.outcomes(raw[0], true),
            rd.outcomes(raw[1], false),
            ra.outcomes(raw[2], true),
            ra.outcomes(raw[3], false),
        ];
        let stochastic = outcomes.iter().any(|outcomes| outcomes.len() != 1);
        let damage = if stochastic {
            raw
        } else {
            std::array::from_fn(|i| outcomes[i][0].0)
        };
        let mut reactions = Vec::new();
        if stochastic {
            for (kind, outcomes) in outcomes.iter().enumerate() {
                for mask in 0..16 {
                    let protection = Protection::from_mask(mask);
                    let mut reaction = Reactions {
                        items: [(choices(0, true, protection), 0.0); 2],
                        len: outcomes.len(),
                    };
                    for (i, (damage, probability)) in outcomes.iter().enumerate() {
                        reaction.items[i] =
                            (choices(*damage, kind & 1 == 0, protection), *probability);
                    }
                    reactions.push(reaction);
                }
            }
        }
        Ok(Self {
            traits: [a.rules.clone(), d.rules.clone()],
            strategies: [sa, sd],
            reductions: [ra, rd],
            stochastic,
            preserve,
            both_targets,
            table: OptionTable::new(&damage),
            packed: PackedCache::default(),
            wide: HashMap::new(),
            reduced: HashMap::new(),
            reduced_packed: PackedCache::default(),
            terminals: HashMap::new(),
            merge_pool: Vec::new(),
            reactions,
        })
    }
    fn reduction(&self) -> bool {
        self.reductions.iter().any(Reduction::active)
    }
    fn post_phase(&self) -> u8 {
        if self.traits[1].resolvefirst && !self.traits[0].resolvefirst {
            3
        } else {
            0
        }
    }
    fn enter(mut s: State, phase: u8) -> State {
        s.phase = phase;
        s.turn = if phase == 0 { s.first } else { phase == 1 };
        s.first = phase == 0 || s.first;
        s
    }
    fn advance(&self, mut s: State) -> State {
        match s.phase {
            1 => Self::enter(
                s,
                if self.traits[1].preparry {
                    2
                } else {
                    self.post_phase()
                },
            ),
            2 => Self::enter(s, self.post_phase()),
            3 => Self::enter(s, 0),
            _ => {
                s.turn = !s.turn;
                s
            }
        }
    }
    fn terminal(&self, s: State) -> bool {
        (s.wa == 0 && s.wd == 0)
            || (s.wa == 0 && (!self.traits[0].strikeondeath || (s.ah == 0 && s.ac == 0)))
            || (s.wd == 0 && (!self.traits[1].strikeondeath || (s.dh == 0 && s.dc == 0)))
            || (s.ah == 0 && s.ac == 0 && s.dh == 0 && s.dc == 0)
    }
    fn end(&self, s: State) -> Outcome {
        Outcome {
            attacker_wounds: s.wa,
            defender_wounds: s.wd,
            first_action: Move {
                action: 0,
                target: 0,
            },
            remaining_attacker_protection: if self.preserve {
                s.ap
            } else {
                Protection::default()
            },
            remaining_defender_protection: if self.preserve {
                s.dp
            } else {
                Protection::default()
            },
        }
    }
    fn canonical(&self, mut s: State) -> State {
        s.sa &= s.ac > 0;
        s.sd &= s.dc > 0;
        if !self.preserve {
            if s.dh == 0 && s.dc == 0 {
                s.ap = Protection::default();
            } else {
                s.ap.normal &= s.dh > 0;
                s.ap.critical &= s.dc > 0;
            }
            if s.ah == 0 && s.ac == 0 {
                s.dp = Protection::default();
            } else {
                s.dp.normal &= s.ah > 0;
                s.dp.critical &= s.ac > 0;
            }
        }
        s
    }
    fn pack(&self, s: State) -> Option<u64> {
        let s = self.canonical(s);
        if [s.ah, s.ac, s.dh, s.dc]
            .iter()
            .any(|v| !(0..=255).contains(v))
            || !(0..=1023).contains(&s.wa)
            || !(0..=1023).contains(&s.wd)
            || s.ap.mask() > 7
            || s.dp.mask() > 7
        {
            return None;
        }
        Some(
            s.ah as u64
                | (s.ac as u64) << 8
                | (s.dh as u64) << 16
                | (s.dc as u64) << 24
                | (s.wa as u64) << 32
                | (s.wd as u64) << 42
                | (s.ap.mask() as u64) << 52
                | (s.dp.mask() as u64) << 55
                | (s.sa as u64) << 58
                | (s.sd as u64) << 59
                | (s.turn as u64) << 60
                | (s.phase as u64) << 61
                | (s.first as u64) << 63,
        )
    }
    pub fn solve(&mut self, s: State, control: &Control) -> EngineResult<Distribution> {
        Ok(match self.resolve(s, control)? {
            Resolved::Deterministic(o) => vec![(o, 1.0)],
            Resolved::Distribution(d) => {
                d.outcomes.iter().map(|(o, p)| (o.outcome(), *p)).collect()
            }
        })
    }
    pub fn resolve(&mut self, mut s: State, control: &Control) -> EngineResult<Resolved> {
        if [s.ah, s.ac, s.dh, s.dc].iter().any(|v| *v < 0) {
            return Err("Dice counts must be nonnegative.".into());
        }
        s.wa = s.wa.max(0);
        s.wd = s.wd.max(0);
        if s.wa == 0 || s.wd == 0 {
            return Ok(Resolved::Deterministic(self.end(s)));
        }
        s.wa = (s.wa as i64 - self.traits[1].devastating as i64 * s.dc as i64).max(0) as i32;
        s.wd = (s.wd as i64 - self.traits[0].devastating as i64 * s.ac as i64).max(0) as i32;
        s.sa = self.traits[0].shock;
        s.sd = self.traits[1].shock;
        s.first = self.post_phase() == 3 || s.turn;
        let phase = if self.traits[0].preparry {
            1
        } else if self.traits[1].preparry {
            2
        } else {
            self.post_phase()
        };
        s = Self::enter(s, phase);
        let result = if self.reduction() {
            if !self.preserve {
                return Err("Distribution resolution requires preserveProtectionState.".into());
            }
            if self.stochastic {
                self.evaluate_reduction(s, control)
                    .map(Resolved::Distribution)
            } else {
                // The reference distribution API reports terminal first_action,
                // even when an active reduction happens to be deterministic.
                Ok(Resolved::Deterministic(Outcome {
                    first_action: Move {
                        action: 0,
                        target: 0,
                    },
                    ..self.evaluate(s, control)?
                }))
            }
        } else {
            Ok(Resolved::Deterministic(self.evaluate(s, control)?))
        };
        control.metrics.fight_cache_entries.fetch_max(
            self.packed.len() + self.wide.len() + self.reduced.len() + self.reduced_packed.len(),
            std::sync::atomic::Ordering::Relaxed,
        );
        control.metrics.stochastic_cache_entries.fetch_max(
            self.reduced.len() + self.reduced_packed.len(),
            std::sync::atomic::Ordering::Relaxed,
        );
        result
    }
    fn moves(&self, s: State) -> Moves {
        let (h, c, eh, ec, own, strategy, brutal) = if s.turn {
            (
                s.ah,
                s.ac,
                s.dh,
                s.dc,
                s.wa,
                self.strategies[0],
                self.traits[1].brutal,
            )
        } else {
            (
                s.dh,
                s.dc,
                s.ah,
                s.ac,
                s.wd,
                self.strategies[1],
                self.traits[0].brutal,
            )
        };
        let pass = Move {
            action: 1,
            target: 0,
        };
        if h == 0 && c == 0 {
            let mut out = Moves::default();
            out.push(pass);
            return out;
        }
        let strike = s.phase != 1 && s.phase != 2;
        let parry = own > 0;
        let mut out = Moves::default();
        if strategy == Strategy::Optimal {
            if strike && c > 0 {
                out.push(Move {
                    action: 2,
                    target: 0,
                });
            }
            if strike && h > 0 {
                out.push(Move {
                    action: 3,
                    target: 0,
                });
            }
            if parry && c > 0 && ec > 0 {
                out.push(Move {
                    action: 4,
                    target: 1,
                });
            }
            if parry && c > 0 && eh > 0 && (ec == 0 || self.both_targets) {
                out.push(Move {
                    action: 4,
                    target: 2,
                });
            }
            if parry && h > 0 && eh > 0 && !brutal {
                out.push(Move {
                    action: 5,
                    target: 2,
                });
            }
            if s.phase != 0 {
                out.push(pass);
            }
        } else if parry && strategy == Strategy::AllParry && c > 0 && ec > 0 {
            out.push(Move {
                action: 4,
                target: 1,
            });
        } else if parry && strategy == Strategy::AllParry && eh > 0 && (c > 0 || !brutal) {
            out.push(Move {
                action: if c > 0 { 4 } else { 5 },
                target: 2,
            });
        } else {
            out.push(if strike {
                Move {
                    action: if c > 0 { 2 } else { 3 },
                    target: 0,
                }
            } else {
                pass
            });
        }
        out
    }
    fn apply(&self, mut s: State, m: Move) -> State {
        if m.action == 1 {
            return self.advance(s);
        }
        if s.turn {
            if m.action == 4 {
                s.ac -= 1;
                if m.target == 1 {
                    s.dc -= 1;
                } else {
                    s.dh -= 1;
                }
            } else {
                s.ah -= 1;
                s.dh -= 1;
            }
        } else if m.action == 4 {
            s.dc -= 1;
            if m.target == 1 {
                s.ac -= 1;
            } else {
                s.ah -= 1;
            }
        } else {
            s.dh -= 1;
            s.ah -= 1;
        }
        self.advance(s)
    }
    fn strike(&self, mut s: State, normal: bool, o: OptionDamage) -> State {
        if s.turn {
            s.ah -= normal as i32;
            s.ac -= (!normal) as i32;
            s.wd = (s.wd - o.damage).max(0);
            s.dp = o.remaining;
            if !normal && s.sa {
                s.sa = false;
                if s.dh > 0 {
                    s.dh -= 1;
                } else if s.dc > 0 {
                    s.dc -= 1;
                }
            }
        } else {
            s.dh -= normal as i32;
            s.dc -= (!normal) as i32;
            s.wa = (s.wa - o.damage).max(0);
            s.ap = o.remaining;
            if !normal && s.sd {
                s.sd = false;
                if s.ah > 0 {
                    s.ah -= 1;
                } else if s.ac > 0 {
                    s.ac -= 1;
                }
            }
        }
        self.advance(s)
    }
    fn evaluate(&mut self, s: State, ctl: &Control) -> EngineResult<Outcome> {
        ctl.check()?;
        if self.terminal(s) {
            return Ok(self.end(s));
        }
        let packed = self.pack(s);
        let key = self.canonical(s);
        if let Some(o) = if let Some(k) = packed {
            self.packed.get(&k)
        } else {
            self.wide.get(&key)
        } {
            return Ok(*o);
        }
        let mut best: Option<Outcome> = None;
        for m in self.moves(s) {
            if best.is_some_and(|b| {
                if s.turn {
                    b.defender_wounds == 0 && b.attacker_wounds == s.wa
                } else {
                    b.attacker_wounds == 0 && b.defender_wounds == s.wd
                }
            }) {
                continue;
            }
            let candidate = if m.action != 2 && m.action != 3 {
                self.evaluate(self.apply(s, m), ctl)?
            } else {
                let normal = m.action == 3;
                let p = if s.turn { s.dp } else { s.ap };
                let kind = if s.turn { 0 } else { 2 } + (!normal) as usize;
                let mut choice = None;
                for o in self.table.choices(kind, p) {
                    let c = self.evaluate(self.strike(s, normal, o), ctl)?;
                    if choice.is_none_or(|b| compare(c, b, !s.turn) == Ordering::Greater) {
                        choice = Some(c);
                    }
                }
                choice.unwrap()
            };
            if best.is_none_or(|b| compare(candidate, b, s.turn) == Ordering::Greater) {
                best = Some(Outcome {
                    first_action: m,
                    ..candidate
                });
            }
        }
        let best = best.ok_or("Fight has no legal continuation.")?;
        if let Some(k) = packed {
            self.packed.insert(k, best);
        } else {
            self.wide.insert(key, best);
        }
        Ok(best)
    }
    fn evaluate_reduction(
        &mut self,
        s: State,
        ctl: &Control,
    ) -> EngineResult<Arc<CachedDistribution>> {
        ctl.check()?;
        if self.terminal(s) {
            let end = TerminalOutcome::from_outcome(self.end(s));
            return Ok(Arc::clone(
                self.terminals
                    .entry(end)
                    .or_insert_with(|| CachedDistribution::new(vec![(end, 1.0)])),
            ));
        }
        let s = self.canonical(s);
        let packed = self.pack(s);
        if let Some(d) = if let Some(key) = packed {
            self.reduced_packed.get(&key)
        } else {
            self.reduced.get(&s)
        } {
            return Ok(d.clone());
        }
        let mut best: Option<Arc<CachedDistribution>> = None;
        for m in self.moves(s) {
            let candidate = if m.action != 2 && m.action != 3 {
                self.evaluate_reduction(self.apply(s, m), ctl)?
            } else {
                let normal = m.action == 3;
                let p = if s.turn { s.dp } else { s.ap };
                let kind = if s.turn { 0 } else { 2 } + (!normal) as usize;
                let mut merged = self.merge_pool.pop().unwrap_or_default();
                for (choices, probability) in self.reactions[kind * 16 + p.mask() as usize] {
                    let mut choice: Option<Arc<CachedDistribution>> = None;
                    for o in choices {
                        let c = self.evaluate_reduction(self.strike(s, normal, o), ctl)?;
                        if choice
                            .as_ref()
                            .is_none_or(|b| compare_dist(&c, b, !s.turn) == Ordering::Greater)
                        {
                            choice = Some(c);
                        }
                    }
                    for (end, p) in &choice.unwrap().outcomes {
                        merged.add(*end, probability * p);
                    }
                }
                let outcomes = merged.take_entries();
                self.merge_pool.push(merged);
                CachedDistribution::new(outcomes)
            };
            if best
                .as_ref()
                .is_none_or(|b| compare_dist(&candidate, b, s.turn) == Ordering::Greater)
            {
                best = Some(candidate);
            }
        }
        let best = best.ok_or("Fight has no legal continuation.")?;
        if let Some(key) = packed {
            self.reduced_packed.insert(key, Arc::clone(&best));
        } else {
            self.reduced.insert(s, Arc::clone(&best));
        }
        Ok(best)
    }
}
