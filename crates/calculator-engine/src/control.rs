use crate::EngineResult;
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc,
};
#[cfg(not(target_arch = "wasm32"))]
use std::time::{Duration, Instant};

#[derive(Clone)]
pub struct Control {
    pub cancelled: Arc<AtomicBool>,
    pub metrics: Arc<Metrics>,
    #[cfg(not(target_arch = "wasm32"))]
    deadline: Option<Instant>,
}
impl Default for Control {
    fn default() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
            metrics: Arc::new(Metrics::default()),
            #[cfg(not(target_arch = "wasm32"))]
            deadline: None,
        }
    }
}
#[derive(Default)]
pub struct Metrics {
    pub preparation_hits: AtomicUsize,
    pub preparation_misses: AtomicUsize,
    pub roll_hits: AtomicUsize,
    pub roll_misses: AtomicUsize,
    pub roll_bytes: AtomicUsize,
    pub fight_cache_entries: AtomicUsize,
    pub stochastic_cache_entries: AtomicUsize,
    pub shoot_shift_candidates: AtomicUsize,
    pub shoot_shift_winners: AtomicUsize,
}
impl Metrics {
    pub fn snapshot(&self) -> serde_json::Value {
        serde_json::json!({
            "preparationHits": self.preparation_hits.load(Ordering::Relaxed),
            "preparationMisses": self.preparation_misses.load(Ordering::Relaxed),
            "rollHits": self.roll_hits.load(Ordering::Relaxed),
            "rollMisses": self.roll_misses.load(Ordering::Relaxed),
            "rollRetainedBytesEstimate": self.roll_bytes.load(Ordering::Relaxed),
            "fightSolverCacheEntriesPeak": self.fight_cache_entries.load(Ordering::Relaxed),
            "stochasticSolverCacheEntriesPeak": self.stochastic_cache_entries.load(Ordering::Relaxed),
            "reducedShootShiftCandidates": self.shoot_shift_candidates.load(Ordering::Relaxed),
            "reducedShootSelectedShifts": self.shoot_shift_winners.load(Ordering::Relaxed)
        })
    }
}
impl Control {
    #[cfg(not(target_arch = "wasm32"))]
    pub fn with_deadline(duration: Duration) -> Self {
        Self {
            deadline: Some(Instant::now() + duration),
            ..Self::default()
        }
    }
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }
    pub fn check(&self) -> EngineResult<()> {
        if self.cancelled.load(Ordering::Relaxed) {
            return Err("Calculation cancelled.".into());
        }
        #[cfg(not(target_arch = "wasm32"))]
        if self.deadline.is_some_and(|d| Instant::now() >= d) {
            return Err("Calculation timed out.".into());
        }
        Ok(())
    }
}
