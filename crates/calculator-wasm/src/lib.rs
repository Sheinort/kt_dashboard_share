// A small ownership ABI avoids a JavaScript-specific dependency in the core.
// Each allocated buffer has an exact length and must be freed exactly once.
#[no_mangle]
pub extern "C" fn engine_alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()) as *mut u8
}
/// # Safety
/// `pointer` must be an engine-owned buffer of precisely `length` bytes.
#[no_mangle]
pub unsafe extern "C" fn engine_free(pointer: *mut u8, length: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
        pointer, length,
    )));
}
/// # Safety
/// The input must point to a readable buffer of `length` bytes in WASM memory.
/// The low 32 bits of the result are the output pointer; high bits are its length.
#[no_mangle]
pub unsafe extern "C" fn engine_calculate(pointer: *const u8, length: usize) -> u64 {
    calculate(pointer, length, true)
}
/// # Safety
/// Same owned-buffer contract as `engine_calculate`; full JSON for differential tooling.
#[no_mangle]
pub unsafe extern "C" fn engine_calculate_full(pointer: *const u8, length: usize) -> u64 {
    calculate(pointer, length, false)
}
unsafe fn calculate(pointer: *const u8, length: usize, wire: bool) -> u64 {
    let input = std::str::from_utf8(std::slice::from_raw_parts(pointer, length));
    let result = input.map_err(|e| e.to_string()).and_then(|input| {
        if wire {
            calculator_engine::calculate_wire_json(input, &Default::default())
        } else {
            calculator_engine::calculate_json(input, &Default::default())
        }
    });
    let text = result.unwrap_or_else(|error| serde_json::json!({"error":error}).to_string());
    let bytes = text.into_bytes().into_boxed_slice();
    let length = bytes.len() as u64;
    let pointer = Box::into_raw(bytes) as *mut u8 as u64;
    pointer | length << 32
}
