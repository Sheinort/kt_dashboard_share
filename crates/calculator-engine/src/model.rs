use crate::EngineResult;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, hash::Hash};

// The reference deserializer ignores case for every model property.
pub fn canonicalize(value: &mut Value) {
    match value {
        Value::Object(object) => {
            let old = std::mem::take(object);
            for (key, mut value) in old {
                canonicalize(&mut value);
                object.insert(key.to_ascii_lowercase(), value);
            }
        }
        Value::Array(array) => {
            for item in array {
                canonicalize(item);
            }
        }
        _ => (),
    }
}
#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Hash)]
#[serde(default)]
pub struct Rules {
    pub basicrerolls: i32,
    pub balanced: bool,
    pub ceaseless: bool,
    pub relentless: bool,
    pub critfishrelentless: bool,
    pub lethal: i32,
    pub guidance: bool,
    pub punishing: bool,
    pub purityseals: bool,
    pub rending: bool,
    pub severe: bool,
    pub sanctifiersblaze: bool,
    pub accurate: i32,
    pub accuratecrit: i32,
    pub cover: i32,
    pub covercrit: i32,
    pub piercing: i32,
    pub piercingcrits: i32,
    pub devastating: i32,
    pub brutal: bool,
    pub shock: bool,
    pub preparry: bool,
    pub resolvefirst: bool,
    pub strikeondeath: bool,
    pub obscured: bool,
    pub ignorepiercing: bool,
}
impl Default for Rules {
    fn default() -> Self {
        Self {
            basicrerolls: 0,
            balanced: false,
            ceaseless: false,
            relentless: false,
            critfishrelentless: false,
            lethal: 6,
            guidance: false,
            punishing: false,
            purityseals: false,
            rending: false,
            severe: false,
            sanctifiersblaze: false,
            accurate: 0,
            accuratecrit: 0,
            cover: 0,
            covercrit: 0,
            piercing: 0,
            piercingcrits: 0,
            devastating: 0,
            brutal: false,
            shock: false,
            preparry: false,
            resolvefirst: false,
            strikeondeath: false,
            obscured: false,
            ignorepiercing: false,
        }
    }
}
impl Rules {
    pub fn validate(&self, saves: bool) -> EngineResult<()> {
        if !(1..=6).contains(&self.lethal) {
            return Err("Lethal must be 1–6.".into());
        }
        if [
            self.basicrerolls,
            self.accurate,
            self.accuratecrit,
            self.cover,
            self.covercrit,
            self.piercing,
            self.piercingcrits,
            self.devastating,
        ]
        .iter()
        .any(|v| *v < 0)
        {
            return Err("Rule counts must be nonnegative.".into());
        }
        if saves
            && (self.guidance
                || self.punishing
                || self.purityseals
                || self.rending
                || self.severe
                || self.sanctifiersblaze)
        {
            return Err("Attack rules are not allowed on shooting saves.".into());
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq, Hash)]
#[serde(default)]
pub struct Weapon {
    pub attack: i32,
    pub hit: i32,
    pub dmgn: i32,
    pub dmgc: i32,
    pub rules: Rules,
}
impl Weapon {
    pub fn validate_damage(&self) -> EngineResult<()> {
        if self.dmgn < 0 || self.dmgc < 0 {
            Err("Damage must be nonnegative.".into())
        } else {
            Ok(())
        }
    }
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Fighter {
    #[serde(flatten)]
    pub weapon: Weapon,
    pub wounds: i32,
    pub protection: Protection,
    pub reduction: Reduction,
}
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq, Hash)]
#[serde(default)]
pub struct Defender {
    pub defence: i32,
    pub hit: i32,
    pub wound: i32,
    pub rules: Rules,
    pub protection: Protection,
    pub reduction: Reduction,
}
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(default)]
pub struct Protection {
    #[serde(rename(serialize = "halfFirstDamage", deserialize = "halffirstdamage"))]
    pub half: bool,
    #[serde(rename(serialize = "ignoreNormalDamage", deserialize = "ignorenormaldamage"))]
    pub normal: bool,
    #[serde(rename(serialize = "ignoreAnyDamage", deserialize = "ignoreanydamage"))]
    pub any: bool,
    #[serde(rename(
        serialize = "ignoreCriticalDamage",
        deserialize = "ignorecriticaldamage"
    ))]
    pub critical: bool,
}
impl Protection {
    pub fn mask(self) -> u8 {
        self.half as u8
            | ((self.normal as u8) << 1)
            | ((self.any as u8) << 2)
            | ((self.critical as u8) << 3)
    }
    pub fn from_mask(m: u8) -> Self {
        Self {
            half: m & 1 != 0,
            normal: m & 2 != 0,
            any: m & 4 != 0,
            critical: m & 8 != 0,
        }
    }
}
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq, Hash)]
#[serde(default)]
pub struct Reduction {
    pub mode: Option<String>,
    pub threshold: i32,
    pub roll: i32,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(default)]
pub struct FightSetup {
    pub attacker: Option<Weapon>,
    pub defender: Option<Weapon>,
    pub attackerstrategy: Strategy,
    pub defenderstrategy: Strategy,
    pub attackeractsfirst: bool,
    pub attackerprotection: Option<Protection>,
    pub defenderprotection: Option<Protection>,
}
impl Default for FightSetup {
    fn default() -> Self {
        Self {
            attacker: None,
            defender: None,
            attackerstrategy: Strategy::Optimal,
            defenderstrategy: Strategy::Optimal,
            attackeractsfirst: true,
            attackerprotection: None,
            defenderprotection: None,
        }
    }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Strategy {
    #[default]
    Optimal,
    AllStrike,
    AllParry,
}
impl<'de> Deserialize<'de> for Strategy {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let v = Value::deserialize(d)?;
        match v {
            Value::String(s) => match s.to_ascii_lowercase().as_str() {
                "optimal" => Ok(Self::Optimal),
                "allstrike" => Ok(Self::AllStrike),
                "allparry" => Ok(Self::AllParry),
                _ => Err(serde::de::Error::custom("Unknown fight strategy.")),
            },
            Value::Number(n) => match n.as_i64() {
                Some(0) => Ok(Self::AllStrike),
                Some(1) => Ok(Self::AllParry),
                Some(2) => Ok(Self::Optimal),
                _ => Err(serde::de::Error::custom("Unknown fight strategy.")),
            },
            _ => Err(serde::de::Error::custom("Unknown fight strategy.")),
        }
    }
}
// Insertion order is part of floating-point accumulation and tie behavior.
#[derive(Clone)]
pub struct Ordered<K> {
    pub entries: Vec<(K, f64)>,
    index: HashMap<K, usize>,
}
impl<K: Copy + Eq + Hash> Default for Ordered<K> {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            index: HashMap::new(),
        }
    }
}
impl<K: Copy + Eq + Hash> Ordered<K> {
    pub fn take_entries(&mut self) -> Vec<(K, f64)> {
        self.index.clear();
        std::mem::take(&mut self.entries)
    }
    pub fn add(&mut self, k: K, p: f64) {
        if p == 0.0 {
            return;
        }
        if let Some(i) = self.index.get(&k) {
            self.entries[*i].1 += p;
        } else {
            self.index.insert(k, self.entries.len());
            self.entries.push((k, p));
        }
    }
}
pub fn checked_add(a: i32, b: i32) -> EngineResult<i32> {
    a.checked_add(b)
        .ok_or_else(|| "Arithmetic operation resulted in an overflow.".into())
}
pub fn checked_mul(a: i32, b: i32) -> EngineResult<i32> {
    a.checked_mul(b)
        .ok_or_else(|| "Arithmetic operation resulted in an overflow.".into())
}
