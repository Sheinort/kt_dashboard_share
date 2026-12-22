use crate::{
    control::Control,
    model::{Ordered, Rules},
    EngineResult,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{atomic::Ordering, Arc},
};

#[derive(Default)]
pub struct RollCache(HashMap<(i32, i32, Rules, bool, bool), Arc<Vec<Roll>>>);
impl RollCache {
    pub fn generate(
        &mut self,
        dice: i32,
        hit: i32,
        rules: &Rules,
        saves: bool,
        obscured: bool,
        control: &Control,
    ) -> EngineResult<Arc<Vec<Roll>>> {
        control.check()?;
        let key = (dice, hit, rules.clone(), saves, obscured);
        if let Some(rolls) = self.0.get(&key) {
            control.metrics.roll_hits.fetch_add(1, Ordering::Relaxed);
            return Ok(Arc::clone(rolls));
        }
        let rolls = Arc::new(generate(dice, hit, rules, saves, obscured, control)?);
        control.metrics.roll_misses.fetch_add(1, Ordering::Relaxed);
        control.metrics.roll_bytes.fetch_add(
            rolls.capacity() * std::mem::size_of::<Roll>() + std::mem::size_of_val(&key),
            Ordering::Relaxed,
        );
        self.0.insert(key, Arc::clone(&rolls));
        Ok(rolls)
    }
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Roll {
    pub fails: i32,
    pub hits: i32,
    pub crits: i32,
    pub probability: f64,
    pub discarded: i32,
}
fn rerolls(fails: i32, largest: i32, r: &Rules) -> i32 {
    if r.relentless {
        fails
    } else {
        (fails as i64).min(largest as i64 + r.basicrerolls as i64 + r.balanced as i64) as i32
    }
}
fn choose(n: i32, k: i32) -> f64 {
    let k = k.min(n - k);
    let mut result = 1.0;
    for i in 1..=k {
        result *= (n - k + i) as f64 / i as f64;
    }
    result
}
fn classify(dice: i32, mut h: i32, mut c: i32, r: &Rules, o: bool) -> (i32, i32, i32) {
    // Guidance checks the post-reroll pool before the other post-roll conversions.
    if r.guidance {
        if dice - h - c > 0 {
            h += 1;
        } else if !o && h > 0 {
            h -= 1;
            c += 1;
        }
    }
    if r.punishing && c > 0 && dice - h - c > 0 {
        h += 1;
    }
    let purity_discarded = if r.purityseals && dice - h - c >= 2 {
        h += 1;
        1
    } else {
        0
    };
    if r.rending && c > 0 && h > 0 {
        h -= 1;
        c += 1;
    }
    if !o && r.severe && c == 0 && h > 0 {
        h -= 1;
        c += 1;
    }
    let discarded = if o && h > 0 { 1 } else { 0 };
    (h - discarded, c, discarded + purity_discarded)
}
fn faces(
    face: i32,
    remaining: i32,
    h: i32,
    c: i32,
    largest: i32,
    weight: f64,
    rolled: i32,
    hit: i32,
    r: &Rules,
    o: bool,
    initial: &mut Ordered<(i32, i32, i32)>,
    control: &Control,
) -> EngineResult<()> {
    control.check()?;
    for count in (if face == 6 { remaining } else { 0 })..=remaining {
        let (mut nh, mut nc, mut nl) = (h, c, largest);
        if face >= r.lethal && !o {
            nc += count;
        } else if face >= hit || face >= r.lethal {
            nh += count;
        } else {
            nl = nl.max(count);
        }
        let w = weight * choose(remaining, count);
        if face < 6 {
            faces(
                face + 1,
                remaining - count,
                nh,
                nc,
                nl,
                w,
                rolled,
                hit,
                r,
                o,
                initial,
                control,
            )?;
        } else {
            initial.add(
                (nh, nc, rerolls(rolled - nh - nc, nl, r)),
                w * (1.0f64 / 6.0).powi(rolled),
            );
        }
    }
    Ok(())
}
pub fn generate(
    dice: i32,
    hit: i32,
    r: &Rules,
    saves: bool,
    o: bool,
    control: &Control,
) -> EngineResult<Vec<Roll>> {
    control.check()?;
    r.validate(saves)?;
    if !(0..=255).contains(&dice) || !(1..=6).contains(&hit) {
        return Err("Invalid dice count or hit threshold.".into());
    }
    if saves && o {
        return Err("Obscured affects attack dice, not save dice.".into());
    }
    let mut ac = dice.min(if saves { r.covercrit } else { r.accuratecrit });
    let mut ah = (dice - ac).min(if saves { r.cover } else { r.accurate });
    let rolled = dice - ah - ac;
    if o {
        ah += ac;
        ac = 0;
    }
    let (mut ff, mut hf, mut cf) = (0, 0, 0);
    for f in 1..=6 {
        if f >= r.lethal && !o {
            cf += 1;
        } else if f >= hit || f >= r.lethal {
            hf += 1;
        } else {
            ff += 1;
        }
    }
    if dice <= 8 {
        return small(dice, rolled, hit, r, o, ah, ac, ff, hf, cf, control);
    }
    let mut fresh: Vec<Vec<Roll>> = Vec::new();
    // Wide reference distributions are independently generated for each count.
    for count in 0..=rolled {
        let mut current = Ordered::default();
        current.add((0, 0), 1.0);
        for _ in 0..count {
            control.check()?;
            let mut next = Ordered::default();
            for ((h, c), p) in current.entries {
                if ff > 0 {
                    next.add((h, c), p * ff as f64 / 6.0);
                }
                if hf > 0 {
                    next.add((h + 1, c), p * hf as f64 / 6.0);
                }
                if cf > 0 {
                    next.add((h, c + 1), p * cf as f64 / 6.0);
                }
            }
            current = next;
        }
        fresh.push(
            current
                .entries
                .into_iter()
                .map(|((h, c), p)| Roll {
                    fails: count - h - c,
                    hits: h,
                    crits: c,
                    probability: p,
                    discarded: 0,
                })
                .collect(),
        );
    }
    let mut initial = Ordered::default();
    if r.ceaseless && !r.relentless && !r.critfishrelentless {
        faces(
            1,
            rolled,
            0,
            0,
            0,
            1.0,
            rolled,
            hit,
            r,
            o,
            &mut initial,
            control,
        )?;
    } else {
        for roll in &fresh[rolled as usize] {
            initial.add(
                (
                    if r.critfishrelentless { 0 } else { roll.hits },
                    roll.crits,
                    if r.critfishrelentless {
                        rolled - roll.crits
                    } else {
                        rerolls(roll.fails, 0, r)
                    },
                ),
                roll.probability,
            );
        }
    }
    let mut final_dist = Ordered::default();
    for ((h, c, rr), p) in initial.entries {
        control.check()?;
        for roll in &fresh[rr as usize] {
            final_dist.add(
                classify(dice, ah + h + roll.hits, ac + c + roll.crits, r, o),
                p * roll.probability,
            );
        }
    }
    let mut result: Vec<_> = final_dist
        .entries
        .into_iter()
        .map(|((h, c, d), p)| Roll {
            fails: dice - h - c - d,
            hits: h,
            crits: c,
            probability: p,
            discarded: d,
        })
        .collect();
    result.sort_by_key(|v| (v.fails, v.hits));
    Ok(result)
}
fn small(
    dice: i32,
    rolled: i32,
    hit: i32,
    r: &Rules,
    o: bool,
    ah: i32,
    ac: i32,
    ff: i32,
    hf: i32,
    cf: i32,
    control: &Control,
) -> EngineResult<Vec<Roll>> {
    let n = rolled as usize;
    let side = n + 1;
    let mut fresh = vec![vec![1.0]];
    for count in 1..=n {
        let w = count + 1;
        let mut table = vec![0.0; w * w];
        let prev = &fresh[count - 1];
        for h in 0..count {
            for c in 0..count - h {
                let p = prev[h * count + c];
                if p == 0.0 {
                    continue;
                }
                table[h * w + c] += p * ff as f64 / 6.0;
                table[(h + 1) * w + c] += p * hf as f64 / 6.0;
                table[h * w + c + 1] += p * cf as f64 / 6.0;
            }
        }
        fresh.push(table);
    }
    let mut initial = vec![0.0; side * side * side];
    if r.ceaseless && !r.relentless && !r.critfishrelentless {
        let mut counts = Ordered::default();
        faces(
            1,
            rolled,
            0,
            0,
            0,
            1.0,
            rolled,
            hit,
            r,
            o,
            &mut counts,
            control,
        )?;
        for ((h, c, rr), p) in counts.entries {
            initial[(h as usize * side + c as usize) * side + rr as usize] = p;
        }
    } else {
        for h in 0..=n {
            for c in 0..=n - h {
                let rr = if r.critfishrelentless {
                    n - c
                } else {
                    rerolls((n - h - c) as i32, 0, r) as usize
                };
                let retained_hits = if r.critfishrelentless { 0 } else { h };
                initial[(retained_hits * side + c) * side + rr] += fresh[n][h * side + c];
            }
        }
    }
    let fs = dice as usize + 1;
    let discard_states = if r.purityseals { 3 } else { 2 };
    let mut final_dist = vec![0.0; fs * fs * discard_states];
    for h in 0..=n {
        control.check()?;
        for c in 0..=n - h {
            for rr in 0..=n - h - c {
                let p = initial[(h * side + c) * side + rr];
                if p == 0.0 {
                    continue;
                }
                for rh in 0..=rr {
                    for rc in 0..=rr - rh {
                        let probability = p * fresh[rr][rh * (rr + 1) + rc];
                        if probability == 0.0 {
                            continue;
                        }
                        let (hits, crits, discarded) = classify(
                            dice,
                            ah + h as i32 + rh as i32,
                            ac + c as i32 + rc as i32,
                            r,
                            o,
                        );
                        final_dist[(hits as usize * fs + crits as usize) * discard_states
                            + discarded as usize] += probability;
                    }
                }
            }
        }
    }
    let mut result = Vec::new();
    for fails in 0..=dice {
        for hits in 0..=dice - fails {
            for discarded in 0..discard_states as i32 {
                let crits = dice - fails - hits - discarded;
                if crits < 0 {
                    continue;
                }
                let p = final_dist
                    [(hits as usize * fs + crits as usize) * discard_states + discarded as usize];
                if p > 0.0 {
                    result.push(Roll {
                        fails,
                        hits,
                        crits,
                        probability: p,
                        discarded,
                    });
                }
            }
        }
    }
    Ok(result)
}
