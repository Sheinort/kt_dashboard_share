/** Add equal width to each control only when a packed row is at least 60% full. */
export function filledRuleWidths(widths: readonly number[], available: number, gap: number): number[] {
  const result = [...widths];
  let start = 0;
  let used = 0;
  const finishRow = (end: number) => {
    const remaining = available - used;
    if (remaining >= 0 && remaining <= available * 0.4) {
      const extra = remaining / (end - start);
      for (let i = start; i < end; i++) result[i] = widths[i]! + extra;
    }
  };
  widths.forEach((width, index) => {
    const next = used + (index > start ? gap : 0) + width;
    if (index > start && next > available + 0.5) {
      finishRow(index);
      start = index;
      used = width;
    } else used = next;
  });
  if (widths.length) finishRow(widths.length);
  return result;
}
