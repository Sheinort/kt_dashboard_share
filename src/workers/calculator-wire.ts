/** Lossless JSON DAG boundary. Historical full responses remain accepted. */
export function decodeCalculatorWire(input: unknown): unknown {
  if (!input || typeof input !== 'object' || !('wireVersion' in input)) return input;
  const fail = (): never => { throw new Error('Invalid calculator wire response.'); };
  const wire = input as Record<string, unknown>;
  if (wire.wireVersion !== 1 || !Array.isArray(wire.shapes) || !Array.isArray(wire.nodes)) return fail();
  const shapes = wire.shapes.map((shape: unknown) => {
    if (!Array.isArray(shape) || !shape.every(k => typeof k === 'string') || new Set(shape).size !== shape.length) return fail();
    return shape as string[];
  });
  const decoded: unknown[] = [];
  const atom = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      if (value.length !== 1 || !Number.isInteger(value[0]) || value[0] < 0 || value[0] >= decoded.length) return fail();
      return decoded[value[0]];
    }
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value;
    return fail();
  };
  for (const node of wire.nodes) {
    if (!Array.isArray(node) || node.length !== 2 || !Number.isInteger(node[0]) || !Array.isArray(node[1])) return fail();
    const [shape, values] = node as [number, unknown[]];
    if (shape === -1) decoded.push(values.map(atom));
    else {
      const keys = shapes[shape];
      if (!keys || keys.length !== values.length) return fail();
      decoded.push(Object.fromEntries(keys.map((key, i) => [key, atom(values[i])])));
    }
  }
  return atom(wire.root);
}
