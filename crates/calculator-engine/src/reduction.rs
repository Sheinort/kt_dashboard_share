use crate::{model::Reduction, EngineResult};
impl Reduction {
    pub fn active(&self) -> bool {
        matches!(self.mode.as_deref(), Some("all" | "normal"))
    }
    pub fn validate(&self) -> EngineResult<()> {
        if !matches!(self.mode.as_deref(), None | Some("none" | "all" | "normal")) {
            return Err("Unknown damage reduction mode.".into());
        }
        if self.active()
            && (!(2..=4).contains(&self.threshold)
                || (self.roll != 0 && !(2..=6).contains(&self.roll)))
        {
            return Err("Invalid damage reduction threshold or roll.".into());
        }
        Ok(())
    }
    pub fn outcomes(&self, damage: i32, normal: bool) -> Vec<(i32, f64)> {
        if !self.active()
            || damage < self.threshold
            || (self.mode.as_deref() == Some("normal") && !normal)
        {
            vec![(damage, 1.0)]
        } else if self.roll == 0 {
            vec![(damage - 1, 1.0)]
        } else {
            vec![
                (damage - 1, (7 - self.roll) as f64 / 6.0),
                (damage, (self.roll - 1) as f64 / 6.0),
            ]
        }
    }
}
