export type RuleTileSize = 'small' | 'medium' | 'large';

const RULE_TILE_SIZES: Readonly<Record<string, RuleTileSize>> = {
  guidance: 'small', punishing: 'small', severe: 'small', lethalThreshold: 'large',
  rending: 'small', brutal: 'small', shock: 'small',
  puritySeals: 'small', sanctifiersBlaze: 'medium', plaguesPoison: 'medium', ignorePiercing: 'medium',
  reduceDamage: 'medium', fightFirst: 'medium', parryFirst: 'medium',
  strikeOnDeath: 'medium', saveParry: 'medium',
  plusOneFirstStrikeDamage: 'large', halveFirstReceivedDamage: 'medium',
  ignoreFirstNormalDamage: 'medium', ignoreAnyDamage: 'medium',
};

export function ruleTileSize(id: string): RuleTileSize { return RULE_TILE_SIZES[id] ?? 'large'; }

/** Pack in semantic order, adding each next tile to the current row whenever it fits. */
export function packRuleRows<T extends { id: string }>(rules: readonly T[]): T[][] {
  const rows: T[][] = [];
  let row: T[] = [];
  let used = 0;
  const width = (rule: T) => {
    switch (ruleTileSize(rule.id)) {
      case 'small': return 1 / 3;
      case 'medium': return 1 / 2;
      case 'large': return 1;
    }
  };
  for (const rule of rules) {
    const nextWidth = width(rule);
    if (row.length && used + nextWidth > 1 + Number.EPSILON) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(rule);
    used += nextWidth;
  }
  if (row.length) rows.push(row);
  return rows;
}

const CORE_RULE_ORDER = ['severe', 'rending', 'punishing', 'lethalThreshold', 'brutal', 'shock'];
export const CORE_RULE_IDS = new Set(CORE_RULE_ORDER);
/** Category and availability are independent: Blaze is an available Special rule. */
export function groupRuleRows<T extends { id: string }>(rules: readonly T[], unavailable: ReadonlySet<string>): { category: 'Core' | 'Common' | 'Special'; rows: T[][] }[] {
  const isSpecial = (rule: T) => unavailable.has(rule.id) || rule.id === 'sanctifiersBlaze';
  const core = rules.filter(rule => CORE_RULE_IDS.has(rule.id) && !isSpecial(rule)).sort((a, b) => CORE_RULE_ORDER.indexOf(a.id) - CORE_RULE_ORDER.indexOf(b.id));
  const common = rules.filter(rule => !CORE_RULE_IDS.has(rule.id) && !isSpecial(rule));
  const special = rules.filter(isSpecial);
  return [
    ...(core.length ? [{ category: 'Core' as const, rows: packRuleRows(core) }] : []),
    ...(common.length ? [{ category: 'Common' as const, rows: packRuleRows(common) }] : []),
    ...(special.length ? [{ category: 'Special' as const, rows: packRuleRows(special) }] : []),
  ];
}

/** Closest tile center in the adjacent row; stable order breaks ties. */
export function nextRuleInRow(rows: readonly (readonly { id: string }[])[], currentId: string, direction: -1 | 1, center: (id: string) => number): string {
  const rowIndex = rows.findIndex(row => row.some(rule => rule.id === currentId));
  const target = rows[rowIndex + direction];
  if (rowIndex < 0 || !target?.length) return currentId;
  const currentCenter = center(currentId);
  return target.reduce((best, rule) => Math.abs(center(rule.id) - currentCenter) < Math.abs(center(best.id) - currentCenter) ? rule : best).id;
}
