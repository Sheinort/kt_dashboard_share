pub mod control;
pub mod fight;
pub mod model;
mod packed_cache;
pub mod presentation;
pub mod protection;
pub mod reduction;
pub mod rolls;
pub mod sequence;
pub mod shoot;
mod shoot_sequence;
pub mod wire;

pub type EngineResult<T> = Result<T, String>;
pub fn calculate_json(request: &str, control: &control::Control) -> EngineResult<String> {
    serde_json::to_string(&calculate_value(request, control)?).map_err(|e| e.to_string())
}
pub fn calculate_wire_json(request: &str, control: &control::Control) -> EngineResult<String> {
    let output = wire::encode(&calculate_value(request, control)?, control)?;
    control.check()?;
    serde_json::to_string(&output).map_err(|e| e.to_string())
}
fn calculate_value(request: &str, control: &control::Control) -> EngineResult<serde_json::Value> {
    control.check()?;
    let mut input: serde_json::Value = serde_json::from_str(request).map_err(|e| e.to_string())?;
    model::canonicalize(&mut input);
    let output = presentation::calculate(&input, control)?;
    control.check()?;
    Ok(output)
}
