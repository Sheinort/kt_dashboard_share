import { describe, expect, it } from 'vitest';
import { aggregateAnalytics, aggregateOperationPerformance, decidedWinRate, formatWinRate, rankOperations } from '../src/domain/analytics';
import { buildActivityYears } from '../src/domain/activity';
import { filterMatches, sortMatches } from '../src/domain/history-view';
import { createDefaultCalculatorTab, duplicateCalculatorTab } from '../src/domain/calculator/defaults';
import { autoTabName, displayResultTab, originKey, reconcileProfileOrigins, refreshSavedOrigin, weaponDisplayName } from '../src/domain/calculator/profile-identity';
import { calculatorInputKey } from '../src/domain/calculator/input-key';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import type { CalculatorWeapon } from '../src/domain/calculator/types';
import type { MatchRecord } from '../src/repositories/match-repository';

function match(id: string, date: string | null, primaryScore = 2): MatchRecord {
  return { id, matchDate: date, yourTeamId: 'a', opponentTeamId: 'b', opponentName: 'Player', mapId: 'map', opponentScore: 10, critOpId: 'crit', critOpScore: 3, tacOpId: 'tac', tacOpScore: 5, killOpScore: 2, primaryCategory: 'tacOp', notes: '', createdAt: '2026-01-01T12:00:00Z', updatedAt: '2026-01-01T12:00:00Z', calculated: { yourScore: 12, primaryScore, margin: 2, result: 'WIN' } };
}
const names = new Map([['a','Sanctifiers'], ['b','Corsairs'], ['map','Volkus'], ['tac','Martyrs']]);

describe('approved UI data contracts', () => {
  it('keeps automatic titles, stats, and profile names on separate lines with unnamed fallbacks', () => {
    const tab = createDefaultCalculatorTab('names');
    expect(autoTabName(tab)).toBe('Shoot\n4 4+ 3/4 - 8w 4+\nUnnamed - Unnamed');
    tab.autoNameNumber = 2;
    tab.shoot.attacks[0]!.attacker.weaponName = 'Bolt rifle';
    tab.shoot.attacks[0]!.target.targetName = 'Marine';
    expect(autoTabName(tab)).toBe('Shoot 2\n4 4+ 3/4 - 8w 4+\nBolt rifle - Marine');
    tab.mode = 'fight';
    tab.fight.fights[0]!.fighter.weaponName = 'Sword';
    tab.fight.fights[0]!.retaliator.weaponName = '   ';
    expect(autoTabName(tab)).toBe('Fight 2\n8w 4 4+ 3/4 - 8w 4 4+ 3/4\nSword - Unnamed');
  });
  it('excludes draws from rates, retains them in totals, and distinguishes no decided games', () => {
    const draw = match('draw', null); draw.calculated.result = 'DRAW';
    const stats = aggregateAnalytics([match('win', null), draw], names, 2).teams[0]!;
    expect(stats).toMatchObject({ games: 2, wins: 1, draws: 1, winRate: 1 });
    expect(decidedWinRate(0,0)).toBeNull();
    expect(formatWinRate(null)).toBe('—');
    expect(formatWinRate(2/3)).toBe('66.67%');
  });
  it('uses shrinkage to rank eligible operations without changing their ordinary average', () => {
    const data = [{id:'small',name:'Small',average:6,games:2}, {id:'large',name:'Large',average:5,games:100}, {id:'low',name:'Low',average:0,games:1000}, {id:'unused',name:'Unused',average:0,games:0}];
    const ranked = rankOperations(data,2,5);
    const baseline = 512/1102;
    expect(ranked[0]!.name).toBe('Large');
    expect(ranked[1]!.weightedScore).toBeCloseTo((12+5*baseline)/7);
    expect(ranked[1]!.average).toBe(6);
    expect(data[0]!.average).toBe(6);
    expect(() => aggregateAnalytics([],names,2,Infinity)).toThrow();
  });
  it('averages per-match calculated Primary while retaining raw category scores', () => {
    const rows = [match('one',null,3),match('two',null,1)];
    const ops = aggregateOperationPerformance(rows,names,{tacOp:[],critOp:[],primary:[]});
    expect(ops.primary[0]!.average).toBe(2);
    expect(ops.tacOp[0]!.average).toBe(5);
  });
  it('combines name search and team scope, sorts copies, and puts missing dates last', () => {
    const rows = [match('old','2024-01-01'),match('new','2026-01-01'),match('missing',null)];
    const other = {...match('other','2025-01-01'),yourTeamId:'c'};
    expect(filterMatches([...rows,other],names,'a',' vOlKuS ')).toHaveLength(3);
    expect(filterMatches(rows,names,'a','Corsairs')).toHaveLength(3);
    expect(filterMatches(rows,names,'a','absent')).toEqual([]);
    expect(sortMatches(rows,{column:'date',direction:'desc'},names).map(row=>row.id)).toEqual(['new','old','missing']);
    expect(sortMatches(rows,{column:'date',direction:'asc'},names).map(row=>row.id)).toEqual(['old','new','missing']);
    expect(rows.map(row=>row.id)).toEqual(['old','new','missing']);
  });
  it('creates only recorded years and counts boundary/leap-day games exactly once', () => {
    const years = buildActivityYears([match('a','2024-02-29'),match('b','2024-12-31'),match('c','2026-01-01'),match('d','2026-12-31')]);
    expect(years.map(value=>value.year)).toEqual([2024,2026]);
    expect(years.map(value=>value.total)).toEqual([2,2]);
    expect(years.flatMap(value=>value.weeks).reduce((total,week)=>total+week.count,0)).toBe(4);
  });
});

describe('automatic names and saved-profile identity', () => {
  const make = () => {
    const tab = createDefaultCalculatorTab('tab');
    tab.shoot.attacks[0]!.attacker.weaponName = 'Bolt';
    const profile = structuredClone(tab.shoot.attacks[0]!.attacker);
    const weapon: CalculatorWeapon = {id:'weapon',name:'Bolt',nameKey:'bolt',mode:'shoot',profile,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
    return {tab:reconcileProfileOrigins(tab,tab,[weapon]),weapon};
  };
  it('marks combat edits with a trailing star, restores the name, and never changes the library', () => {
    const {tab,weapon}=make();
    const key=originKey('shoot','attack-1','attacker');
    const edited=structuredClone(tab); edited.shoot.attacks[0]!.attacker.attack=5;
    expect(autoTabName(edited)).toContain('Bolt*');
    expect(weapon.profile.attack).toBe(4);
    edited.shoot.attacks[0]!.attacker.attack=4;
    expect(weaponDisplayName(edited.shoot.attacks[0]!.attacker,edited.profileOrigins![key])).toBe('Bolt');
  });
  it('keeps metadata out of engine identity and retains the completed snapshot label', () => {
    const {tab}=make(); const key=calculatorInputKey(tab);
    const renamed={...tab,name:'Manual',nameSource:'manual' as const};
    expect(calculatorInputKey(renamed)).toBe(key);
    const edited=structuredClone(tab); edited.shoot.attacks[0]!.attacker.attack=5;
    expect(displayResultTab(tab).shoot.attacks[0]!.attacker.weaponName).toBe('Bolt');
    expect(displayResultTab(edited).shoot.attacks[0]!.attacker.weaponName).toBe('Bolt*');
  });
  it('round-trips origins and freezes legacy names without changing engine data', () => {
    const {tab}=make(); expect(calculatorTabSchema.parse(tab).profileOrigins).toEqual(tab.profileOrigins);
    const {nameSource:_source,...legacy}=tab;
    expect(calculatorTabSchema.parse({...legacy,name:'My legacy tab'}).nameSource).toBe('manual');
    const copy=duplicateCalculatorTab(tab,'copy','ignored');
    expect(copy.name).toBe(autoTabName(copy));
    expect(copy.profileOrigins![originKey('shoot',copy.shoot.attacks[0]!.id,'attacker')]).toEqual(tab.profileOrigins![originKey('shoot','attack-1','attacker')]);
  });
  it('refreshes the baseline on explicit save and uses the first enabled pair', () => {
    const {tab,weapon}=make(); tab.shoot.attacks[0]!.attacker.attack=5;
    const saved={...weapon,profile:structuredClone(tab.shoot.attacks[0]!.attacker)};
    const refreshed=refreshSavedOrigin(tab,saved);
    expect(autoTabName(refreshed)).toContain('Bolt -');
    expect(autoTabName(refreshed)).not.toContain('Bolt*');
    refreshed.shoot.attacks.push({...structuredClone(refreshed.shoot.attacks[0]!),id:'second',attacker:{...refreshed.shoot.attacks[0]!.attacker,weaponName:'Second'}});
    refreshed.shoot.attacks[0]!.enabled=false;
    expect(autoTabName(refreshed)).toContain('Second -');
  });
});
