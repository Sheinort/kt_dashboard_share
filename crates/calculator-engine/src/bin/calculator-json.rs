use std::alloc::{GlobalAlloc, Layout, System};
use std::io::{self, BufRead};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
static PROFILE: AtomicBool = AtomicBool::new(false);
static ALLOCATIONS: AtomicUsize = AtomicUsize::new(0);
static ALLOCATED: AtomicUsize = AtomicUsize::new(0);
static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);
struct ProfilingAllocator;
fn allocated(size: usize) {
    ALLOCATIONS.fetch_add(1, Ordering::Relaxed);
    ALLOCATED.fetch_add(size, Ordering::Relaxed);
    let live = LIVE.fetch_add(size, Ordering::Relaxed) + size;
    PEAK.fetch_max(live, Ordering::Relaxed);
}
fn freed(size: usize) {
    let _ = LIVE.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |v| {
        Some(v.saturating_sub(size))
    });
}
unsafe impl GlobalAlloc for ProfilingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let pointer = System.alloc(layout);
        if !pointer.is_null() && PROFILE.load(Ordering::Relaxed) {
            allocated(layout.size());
        }
        pointer
    }
    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        if PROFILE.load(Ordering::Relaxed) {
            freed(layout.size());
        }
        System.dealloc(pointer, layout);
    }
    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let output = System.realloc(pointer, layout, size);
        if !output.is_null() && PROFILE.load(Ordering::Relaxed) {
            freed(layout.size());
            allocated(size);
        }
        output
    }
}
#[global_allocator]
static ALLOCATOR: ProfilingAllocator = ProfilingAllocator;
fn main() {
    let metrics = std::env::args().any(|arg| arg == "--metrics");
    let wire = std::env::args().any(|arg| arg == "--wire");
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        for counter in [&ALLOCATIONS, &ALLOCATED, &LIVE, &PEAK] {
            counter.store(0, Ordering::Relaxed);
        }
        PROFILE.store(metrics, Ordering::Relaxed);
        let control = calculator_engine::control::Control::default();
        let result = if wire {
            calculator_engine::calculate_wire_json(&line, &control)
        } else {
            calculator_engine::calculate_json(&line, &control)
        };
        PROFILE.store(false, Ordering::Relaxed);
        match result {
            Ok(result) => println!("{result}"),
            Err(error) => println!("{}", serde_json::json!({"error":error})),
        }
        if metrics {
            let mut snapshot = control.metrics.snapshot();
            snapshot["nativeAllocations"] = ALLOCATIONS.load(Ordering::Relaxed).into();
            snapshot["nativeAllocatedBytes"] = ALLOCATED.load(Ordering::Relaxed).into();
            snapshot["nativePeakLiveBytes"] = PEAK.load(Ordering::Relaxed).into();
            eprintln!("{snapshot}");
        }
    }
}
