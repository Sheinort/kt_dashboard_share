//! Lossless postorder JSON DAG. References can only point to earlier nodes.
use crate::{control::Control, EngineResult};
use serde_json::{json, Value};
use std::collections::HashMap;

pub fn encode(value: &Value, control: &Control) -> EngineResult<Value> {
    struct Encoder<'a> {
        control: &'a Control,
        shapes: Vec<Vec<String>>,
        shape_index: HashMap<Vec<String>, usize>,
        nodes: Vec<Value>,
        node_index: HashMap<Vec<u8>, usize>,
    }
    impl Encoder<'_> {
        fn atom(&mut self, value: &Value) -> EngineResult<Value> {
            self.control.check()?;
            let node = match value {
                Value::Array(values) => {
                    let atoms = values
                        .iter()
                        .map(|v| self.atom(v))
                        .collect::<EngineResult<Vec<_>>>()?;
                    json!([-1, atoms])
                }
                Value::Object(values) => {
                    let keys: Vec<_> = values.keys().cloned().collect();
                    let shape = if let Some(index) = self.shape_index.get(&keys) {
                        *index
                    } else {
                        let index = self.shapes.len();
                        self.shapes.push(keys.clone());
                        self.shape_index.insert(keys, index);
                        index
                    };
                    let atoms = values
                        .values()
                        .map(|v| self.atom(v))
                        .collect::<EngineResult<Vec<_>>>()?;
                    json!([shape, atoms])
                }
                _ => return Ok(value.clone()),
            };
            let signature = serde_json::to_vec(&node).map_err(|e| e.to_string())?;
            let index = if let Some(index) = self.node_index.get(&signature) {
                *index
            } else {
                let index = self.nodes.len();
                self.nodes.push(node);
                self.node_index.insert(signature, index);
                index
            };
            Ok(json!([index]))
        }
    }
    let mut encoder = Encoder {
        control,
        shapes: vec![],
        shape_index: HashMap::new(),
        nodes: vec![],
        node_index: HashMap::new(),
    };
    let root = encoder.atom(value)?;
    Ok(json!({"wireVersion": 1, "shapes": encoder.shapes, "nodes": encoder.nodes, "root": root}))
}
