use crate::{
    control::Control,
    model::{checked_add, checked_mul, Ordered, Protection, Reduction},
    protection::{choices, OptionTable},
    EngineResult,
};
use std::{collections::HashMap, sync::Arc};
type DamageDist = Vec<(i32, f64)>;
pub struct ShootSolver {
    normal: i32,
    critical: i32,
    p: Protection,
    table: OptionTable,
    saves: Vec<Option<i32>>,
    damage: Vec<Option<i32>>,
    wide_saves: HashMap<(i32, i32, i32, i32), i32>,
    wide_damage: HashMap<(i32, i32, u8), i32>,
}
impl ShootSolver {
    pub fn new(normal: i32, critical: i32, p: Protection) -> Self {
        Self {
            normal,
            critical,
            p,
            table: OptionTable::new(&[normal, critical]),
            saves: vec![None; 4096],
            damage: vec![None; 1024],
            wide_saves: HashMap::new(),
            wide_damage: HashMap::new(),
        }
    }
    pub fn calculate(
        &mut self,
        h: i32,
        c: i32,
        n: i32,
        k: i32,
        ctl: &Control,
    ) -> EngineResult<i32> {
        ctl.check()?;
        if h == 0 && c == 0 {
            return Ok(0);
        }
        let key = (h, c, n, k);
        let small = (h | c | n | k) < 8;
        let idx = (h | c << 3 | n << 6 | k << 9) as usize;
        if let Some(v) = if small {
            self.saves[idx]
        } else {
            self.wide_saves.get(&key).copied()
        } {
            return Ok(v);
        }
        let mut best = self.damage(h, c, self.p, ctl)?;
        if best > 0 && k > 0 {
            if h > 0 {
                best = best.min(self.calculate(h - 1, c, n, k - 1, ctl)?);
            }
            if best > 0 && c > 0 {
                best = best.min(self.calculate(h, c - 1, n, k - 1, ctl)?);
            }
        }
        if best > 0 && n > 0 && h > 0 {
            best = best.min(self.calculate(h - 1, c, n - 1, k, ctl)?);
        }
        if best > 0 && n >= 2 && c > 0 {
            best = best.min(self.calculate(h, c - 1, n - 2, k, ctl)?);
        }
        if small {
            self.saves[idx] = Some(best);
        } else {
            self.wide_saves.insert(key, best);
        }
        Ok(best)
    }
    fn damage(&mut self, h: i32, c: i32, p: Protection, ctl: &Control) -> EngineResult<i32> {
        ctl.check()?;
        if h == 0 && c == 0 {
            return Ok(0);
        }
        if p.mask() == 0 {
            return checked_add(checked_mul(h, self.normal)?, checked_mul(c, self.critical)?);
        }
        let key = (h, c, p.mask());
        let small = (h | c) < 8;
        let idx = (h | c << 3 | (p.mask() as i32) << 6) as usize;
        if let Some(v) = if small {
            self.damage[idx]
        } else {
            self.wide_damage.get(&key).copied()
        } {
            return Ok(v);
        }
        let normal = h > 0 && (c == 0 || self.normal >= self.critical);
        let mut best = i32::MAX;
        for option in self.table.choices(if normal { 0 } else { 1 }, p) {
            best = best.min(checked_add(
                option.damage,
                self.damage(
                    h - normal as i32,
                    c - (!normal) as i32,
                    option.remaining,
                    ctl,
                )?,
            )?);
        }
        if small {
            self.damage[idx] = Some(best);
        } else {
            self.wide_damage.insert(key, best);
        }
        Ok(best)
    }
}
pub struct ReducedShootSolver {
    normal: i32,
    critical: i32,
    p: Protection,
    r: Reduction,
    en: f64,
    ec: f64,
    saves: HashMap<(i32, i32, i32, i32), Arc<DamageDistribution>>,
    damage: HashMap<(i32, i32, u8), Arc<DamageDistribution>>,
}
struct DamageDistribution {
    outcomes: DamageDist,
    mean: f64,
    mass: f64,
    max: i32,
}
impl DamageDistribution {
    fn new(outcomes: DamageDist) -> Arc<Self> {
        Arc::new(Self {
            mean: mean(&outcomes),
            mass: outcomes.iter().map(|(_, p)| p).sum(),
            max: outcomes.iter().map(|(d, _)| *d).max().unwrap_or(0),
            outcomes,
        })
    }
}
struct Shifted {
    base: Arc<DamageDistribution>,
    shift: i32,
}
impl Shifted {
    fn estimate(&self) -> (f64, f64) {
        let value = self.base.mean + self.shift as f64 * self.base.mass;
        // Conservative summation/product error bound. Near ties use the exact
        // original shifted sum, including wide integer-damage inputs.
        let bound = f64::EPSILON
            * (8 * self.base.outcomes.len() + 16) as f64
            * (self.base.max as f64 + self.shift as f64 + 1.0)
            * self.base.mass.max(1.0);
        (value, bound)
    }
    fn exact_mean(&self) -> f64 {
        self.base
            .outcomes
            .iter()
            .map(|(d, p)| (*d + self.shift) as f64 * p)
            .sum()
    }
    fn better(&self, other: &Self) -> bool {
        let (value, bound) = self.estimate();
        let (previous, previous_bound) = other.estimate();
        if value - previous < -1e-12 - bound - previous_bound {
            true
        } else if value - previous > -1e-12 + bound + previous_bound {
            false
        } else {
            self.exact_mean() < other.exact_mean() - 1e-12
        }
    }
}
fn mean(d: &DamageDist) -> f64 {
    d.iter().map(|(d, p)| *d as f64 * p).sum()
}
impl ReducedShootSolver {
    pub fn new(normal: i32, critical: i32, p: Protection, r: Reduction) -> Self {
        let en = mean(&r.outcomes(normal, true));
        let ec = mean(&r.outcomes(critical, false));
        Self {
            normal,
            critical,
            p,
            r,
            en,
            ec,
            saves: HashMap::new(),
            damage: HashMap::new(),
        }
    }
    pub fn calculate(
        &mut self,
        h: i32,
        c: i32,
        n: i32,
        k: i32,
        ctl: &Control,
    ) -> EngineResult<DamageDist> {
        Ok(self.calculate_cached(h, c, n, k, ctl)?.outcomes.clone())
    }
    fn calculate_cached(
        &mut self,
        h: i32,
        c: i32,
        n: i32,
        k: i32,
        ctl: &Control,
    ) -> EngineResult<Arc<DamageDistribution>> {
        ctl.check()?;
        let key = (h, c, n, k);
        if let Some(v) = self.saves.get(&key) {
            return Ok(v.clone());
        }
        let mut best = self.damage(h, c, self.p, ctl)?;
        let candidates = [
            (k > 0 && h > 0).then(|| (h - 1, c, n, k - 1)),
            (k > 0 && c > 0).then(|| (h, c - 1, n, k - 1)),
            (n > 0 && h > 0).then(|| (h - 1, c, n - 1, k)),
            (n >= 2 && c > 0).then(|| (h, c - 1, n - 2, k)),
        ];
        for (h, c, n, k) in candidates.into_iter().flatten() {
            let candidate = self.calculate_cached(h, c, n, k, ctl)?;
            if candidate.mean < best.mean - 1e-12 {
                best = candidate;
            }
        }
        self.saves.insert(key, best.clone());
        Ok(best)
    }
    fn damage(
        &mut self,
        h: i32,
        c: i32,
        p: Protection,
        ctl: &Control,
    ) -> EngineResult<Arc<DamageDistribution>> {
        ctl.check()?;
        if h == 0 && c == 0 {
            return Ok(DamageDistribution::new(vec![(0, 1.0)]));
        }
        let key = (h, c, p.mask());
        if let Some(v) = self.damage.get(&key) {
            return Ok(v.clone());
        }
        let normal = h > 0 && (c == 0 || self.en >= self.ec);
        let mut merged = Ordered::default();
        for (d, probability) in self
            .r
            .outcomes(if normal { self.normal } else { self.critical }, normal)
        {
            let mut best: Option<Shifted> = None;
            for option in choices(d, normal, p) {
                let base = self.damage(
                    h - normal as i32,
                    c - (!normal) as i32,
                    option.remaining,
                    ctl,
                )?;
                // Losing alternatives still undergo the original overflow check.
                checked_add(base.max, option.damage)?;
                ctl.metrics
                    .shoot_shift_candidates
                    .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let candidate = Shifted {
                    base,
                    shift: option.damage,
                };
                if best.as_ref().is_none_or(|b| candidate.better(b)) {
                    best = Some(candidate);
                }
            }
            let best = best.unwrap();
            ctl.metrics
                .shoot_shift_winners
                .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            for (damage, p) in &best.base.outcomes {
                merged.add(checked_add(*damage, best.shift)?, probability * p);
            }
        }
        let result = DamageDistribution::new(merged.entries);
        self.damage.insert(key, Arc::clone(&result));
        Ok(result)
    }
}
pub fn unprotected(
    mut h: i32,
    mut c: i32,
    mut n: i32,
    mut k: i32,
    normal: i32,
    critical: i32,
) -> i32 {
    while k > 0 && (h > 0 || c > 0) {
        if c > 0 && (critical >= normal || h == 0) {
            c -= 1;
        } else {
            h -= 1;
        }
        k -= 1;
    }
    if n % 2 == 1 && h > 0 {
        h -= 1;
        n -= 1;
    }
    while n >= 2 && (h > 0 || c > 0) {
        let block = 2.min(h);
        if c > 0 && (h == 0 || critical >= block.wrapping_mul(normal)) {
            c -= 1;
            n -= 2;
        } else {
            h -= block;
            n -= block;
        }
    }
    if n > 0 && h > 0 {
        h -= 1;
    }
    h.wrapping_mul(normal)
        .wrapping_add(c.wrapping_mul(critical))
}

#[cfg(test)]
mod numeric_tests {
    use super::*;
    #[test]
    fn equivalent_large_shifted_distributions_do_not_change_tie_order() {
        for seed in 1..129 {
            let weights: Vec<f64> = (0..8).map(|i| ((seed * (i + 3)) % 17 + 1) as f64).collect();
            let mass: f64 = weights.iter().sum();
            let a = Shifted {
                base: DamageDistribution::new(
                    weights
                        .iter()
                        .enumerate()
                        .map(|(i, p)| (i32::MAX - 64 + i as i32, p / mass))
                        .collect(),
                ),
                shift: 16,
            };
            let b = Shifted {
                base: DamageDistribution::new(
                    weights
                        .iter()
                        .enumerate()
                        .map(|(i, p)| (i32::MAX - 56 + i as i32, p / mass))
                        .collect(),
                ),
                shift: 8,
            };
            assert_eq!(a.exact_mean(), b.exact_mean());
            assert!(!a.better(&b));
            assert!(!b.better(&a));
        }
    }
}
