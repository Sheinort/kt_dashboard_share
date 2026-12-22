use crate::model::Protection;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OptionDamage {
    pub damage: i32,
    pub remaining: Protection,
}
#[derive(Clone, Copy)]
pub struct Choices {
    items: [OptionDamage; 3],
    len: usize,
}
impl Choices {
    fn new(item: OptionDamage) -> Self {
        Self {
            items: [item; 3],
            len: 1,
        }
    }
    fn push(&mut self, item: OptionDamage) {
        self.items[self.len] = item;
        self.len += 1;
    }
    pub fn as_slice(&self) -> &[OptionDamage] {
        &self.items[..self.len]
    }
}
impl IntoIterator for Choices {
    type Item = OptionDamage;
    type IntoIter = std::iter::Take<std::array::IntoIter<OptionDamage, 3>>;
    fn into_iter(self) -> Self::IntoIter {
        self.items.into_iter().take(self.len)
    }
}
pub fn options(damage: i32, normal: bool, p: Protection) -> Vec<OptionDamage> {
    choices(damage, normal, p).into_iter().collect()
}
pub fn choices(damage: i32, normal: bool, p: Protection) -> Choices {
    if damage <= 0 {
        return Choices::new(OptionDamage {
            damage: 0,
            remaining: p,
        });
    }
    let mut out = Choices::new(if p.half {
        OptionDamage {
            damage: damage / 2 + damage % 2,
            remaining: Protection { half: false, ..p },
        }
    } else {
        OptionDamage {
            damage,
            remaining: p,
        }
    });
    if normal && p.normal {
        out.push(OptionDamage {
            damage: 0,
            remaining: Protection { normal: false, ..p },
        });
    }
    if !normal && p.critical {
        out.push(OptionDamage {
            damage: 0,
            remaining: Protection {
                critical: false,
                ..p
            },
        });
    }
    if p.any {
        out.push(OptionDamage {
            damage: 0,
            remaining: Protection { any: false, ..p },
        });
    }
    out
}
pub struct OptionTable(Vec<Choices>);
impl OptionTable {
    pub fn new(damages: &[i32]) -> Self {
        Self(
            damages
                .iter()
                .enumerate()
                .flat_map(|(i, d)| {
                    (0..16).map(move |m| choices(*d, i & 1 == 0, Protection::from_mask(m)))
                })
                .collect(),
        )
    }
    pub fn get(&self, kind: usize, p: Protection) -> &[OptionDamage] {
        self.0[kind * 16 + p.mask() as usize].as_slice()
    }
    pub fn choices(&self, kind: usize, p: Protection) -> Choices {
        self.0[kind * 16 + p.mask() as usize]
    }
}
