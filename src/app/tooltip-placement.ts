type Rect = { left: number; right: number; top: number; bottom: number; width: number; height: number };
type Position = { left: number; top: number };
type Size = Pick<Rect, 'width' | 'height'>;
type Viewport = { width: number; height: number };
function clearPosition(candidates: Position[], size: Size, viewport: Viewport, obstacles: Rect[]): Position | null {
  const clear = (p: Position) => p.left >= 8 && p.top >= 8 && p.left + size.width <= viewport.width - 8 && p.top + size.height <= viewport.height - 8 && obstacles.every(r => p.left + size.width <= r.left - 4 || p.left >= r.right + 4 || p.top + size.height <= r.top - 4 || p.top >= r.bottom + 4);
  return candidates.find(clear) ?? null;
}
/** Prefer right, left, above, below without covering active entry controls. */
export function tooltipPosition(rect: Rect, size: Size, viewport: Viewport): Position;
export function tooltipPosition(rect: Rect, size: Size, viewport: Viewport, obstacles: Rect[]): Position | null;
export function tooltipPosition(rect: Rect, size: Size, viewport: Viewport, obstacles: Rect[] = []): Position | null {
  const margin = 8, gap = 6;
  const clamp = (value: number, maximum: number) => Math.max(margin, Math.min(value, maximum - margin));
  const y = clamp(rect.top + (rect.height - size.height) / 2, viewport.height - size.height);
  const x = clamp(rect.left + (rect.width - size.width) / 2, viewport.width - size.width);
  const candidates: Position[] = [];
  if (rect.right + gap + size.width <= viewport.width - margin) candidates.push({ left: rect.right + gap, top: y });
  if (rect.left - gap - size.width >= margin) candidates.push({ left: rect.left - gap - size.width, top: y });
  if (rect.top - gap - size.height >= margin) candidates.push({ left: x, top: rect.top - gap - size.height });
  candidates.push({ left: x, top: clamp(rect.bottom + gap, viewport.height - size.height) });
  if (!obstacles.length) return candidates[0]!;
  const shifted = candidates.flatMap(p => obstacles.flatMap(r => [{ left: p.left, top: r.top - size.height - gap }, { left: p.left, top: r.bottom + gap }, { left: r.left - size.width - gap, top: p.top }, { left: r.right + gap, top: p.top }]));
  return clearPosition([...candidates, ...shifted], size, viewport, obstacles);
}
/** Health pointer help stays beside the cursor; hide if both sides cover entry UI. */
export function cursorTooltipPosition(point: { x: number; y: number }, size: Size, viewport: Viewport): Position;
export function cursorTooltipPosition(point: { x: number; y: number }, size: Size, viewport: Viewport, obstacles: Rect[]): Position | null;
export function cursorTooltipPosition(point: { x: number; y: number }, size: Size, viewport: Viewport, obstacles: Rect[] = []): Position | null {
  const margin = 8, gap = 12;
  const top = Math.max(margin, Math.min(point.y - size.height / 2, viewport.height - size.height - margin));
  const right = { left: point.x + gap, top }, left = { left: point.x - gap - size.width, top };
  if (obstacles.length) return clearPosition([right, left], size, viewport, obstacles);
  const p = right.left + size.width <= viewport.width - margin ? right : left;
  return { left: Math.max(margin, Math.min(p.left, viewport.width - size.width - margin)), top };
}
