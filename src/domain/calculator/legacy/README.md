# Legacy TypeScript calculator code

The files in this directory contain the retired TypeScript calculation
implementation. Legacy-focused tests still exercise some of its functions, and
some of its result types remain referenced by calculator response/UI type
contracts. The running calculator does not use these functions to calculate
results or fall back to them when an input is unavailable.

The active probability engine is the shared Rust implementation in
[calculator-engine crate](../../../../crates/calculator-engine): desktop
requests run through Tauri, and browser requests run its WASM build in a Web
Worker. UI-to-engine input mapping is in
[reference adapter](../reference-adapter.ts); despite its historical name,
that adapter maps inputs to the active Rust engine contract. Unsupported inputs
produce errors rather than switching to this legacy implementation.
