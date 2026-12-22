import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { aggregateAnalytics, aggregateOperationPerformance, buildGameTicks, decidedWinRate, rankOperations, leaderDescription, type AnalyticsBest, type AnalyticsSummary, type OperationCatalog, type TeamAnalytics } from '../domain/analytics';
import type { MatchRecord } from '../repositories/match-repository';
import { OperationChart } from './OperationChart';
import { buildActivityYears } from '../domain/activity';

const percent = (value: number | null) => value === null ? '—' : `${Math.round(value * 100)}%`;
const gameLabel = (games: number) => `${games} ${games === 1 ? 'game' : 'games'}`;

function SampleCount({ games, minimumSampleSize }: { games: number; minimumSampleSize: number }) {
  const isSmallSample = games === minimumSampleSize;
  const label = `small sample size - ${games} games`;
  return <span className={`sample-size${isSmallSample ? ' sample-size--small' : ''}`} {...(isSmallSample ? { tabIndex: 0, 'data-tooltip': label, 'aria-label': label } : {})}>{gameLabel(games)}</span>;
}

function BestInline({ items, minimumSampleSize }: { items: AnalyticsBest[]; minimumSampleSize: number }) {
  const [item] = items;
  if (!item) return <span className="best-result best-result--empty" tabIndex={0} data-tooltip={`Requires at least ${minimumSampleSize} games for this category.`}>Not enough games</span>;
  return <span className="best-result" tabIndex={0} data-tooltip={leaderDescription(item)}><span className="best-result-name">{item.name}</span><span className="best-result-score">{item.weightedScore.toFixed(1)} <small>(<SampleCount games={item.games} minimumSampleSize={minimumSampleSize} />)</small></span></span>;
}

function Rate({ stats }: { stats: Pick<TeamAnalytics, 'winRate' | 'wins' | 'draws' | 'losses'> }) {
  return <span className="rate" tabIndex={0} data-tooltip={`${stats.wins}-${stats.draws}-${stats.losses}`}>{percent(stats.winRate)}<small>{stats.wins}-{stats.draws}-{stats.losses}</small></span>;
}

function ActivityGraph({ matches }: { matches: MatchRecord[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; scrollLeft: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [yearWidth, setYearWidth] = useState(680);
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const resize = () => setYearWidth(node.clientWidth);
    resize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(resize); observer.observe(node);
    return () => observer.disconnect();
  }, [matches.length > 0]);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientWidth : 1;
      const before = scroller.scrollLeft;
      scroller.scrollLeft += delta * scale;
      if (scroller.scrollLeft !== before) event.preventDefault();
    };
    scroller.addEventListener('wheel', wheel, { passive: false });
    return () => scroller.removeEventListener('wheel', wheel);
  }, [matches.length > 0]);
  const stopDrag = () => { dragRef.current = null; setDragging(false); };
  const years = useMemo(() => buildActivityYears(matches), [matches]);
  const yearKey = years.map(value => value.year).join(',');
  useEffect(() => { const scroller = scrollRef.current; if (scroller) scroller.scrollLeft = scroller.scrollWidth; }, [yearKey, yearWidth]);
  const max = Math.max(0, ...years.flatMap(value => value.weeks.map(week => week.count)));
  const total = years.reduce((sum, value) => sum + value.total, 0);
  const intensity = (count: number) => count === 0 || max === 0 ? 0 : Math.min(4, Math.ceil(count / max * 4));
  return <section className="activity-graph" aria-labelledby="activity-heading">
    <div className="activity-heading"><h3 id="activity-heading">Game activity</h3><span>{years.length === 1 ? years[0]!.year : years.length ? years[0]!.year + '–' + years[years.length - 1]!.year : ''} · {gameLabel(total)}</span></div>
    {!years.length ? <p className="analytics-muted">No recorded activity.</p> : <div ref={scrollRef} tabIndex={0} aria-label="Scroll game activity left or right" className={`activity-scroll${dragging ? ' activity-scroll--dragging' : ''}`} onPointerDown={event => { if (event.pointerType === 'touch' || event.button !== 0) return; dragRef.current = { pointerId: event.pointerId, x: event.clientX, scrollLeft: event.currentTarget.scrollLeft }; event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); event.preventDefault(); }} onPointerMove={event => { const drag = dragRef.current; if (drag?.pointerId === event.pointerId) event.currentTarget.scrollLeft = drag.scrollLeft + drag.x - event.clientX; }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); stopDrag(); }} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}>
      <div className="activity-timeline">{years.map(value => <div className="activity-year" key={value.year} style={{ width: yearWidth, flexBasis: yearWidth }}>
        <div className="activity-months" aria-hidden="true">{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((month, i) => <span key={month}>{i === 0 ? value.year + ' ' : ''}{month}</span>)}</div>
        <div className="activity-cells" role="list" style={{ gridTemplateColumns: `repeat(${value.weeks.length}, minmax(0, 1fr))` }} aria-label={value.total + ' games played in ' + value.year + ', grouped by week'}>{value.weeks.map(week => <span className={'activity-cell activity-cell--' + intensity(week.count)} role="listitem" tabIndex={week.count ? 0 : undefined} data-tooltip={value.year + ': week of ' + week.day + ' · ' + gameLabel(week.count)} aria-label={value.year + ': week of ' + week.day + ' · ' + gameLabel(week.count)} key={week.day} />)}</div>
      </div>)}</div>
    </div>}
  </section>;
}

function BestMetricBar({ label, item, width, tone, minimumSampleSize }: { label: string; item?: AnalyticsBest; width: number; tone: string; minimumSampleSize: number }) {
  const rate = label === 'Best team' || label === 'Win rate';
  if (!item) return <div className="best-metric"><span className="best-metric-label">{label}</span><div className="best-metric-track best-metric-track--empty" tabIndex={0} data-tooltip={rate ? 'No decided games.' : 'Requires at least ' + minimumSampleSize + ' games for this category.'}><strong>{rate ? '—' : 'Not enough games'}</strong></div></div>;
  const value = item.name + ' — ' + (rate ? percent(item.weightedScore) : item.weightedScore.toFixed(1));
  return <div className="best-metric"><span className="best-metric-label">{label}</span><div className="best-metric-track" tabIndex={0} data-tooltip={label === 'Win rate' ? 'Wins / (wins + losses); draws excluded.' : (rate ? leaderDescription(item, true).replace(/(\d+(?:\.\d+)?)%/g, (_, number: string) => Math.round(Number(number)) + '%') : leaderDescription(item))} aria-label={label + ': ' + value + ', ' + gameLabel(item.games)}><span className="best-metric-fill" style={{ width: Math.max(0, Math.min(100, width)) + '%', background: tone }} /><strong className="best-metric-value">{value}</strong><small className="best-metric-sample"><SampleCount games={item.games} minimumSampleSize={minimumSampleSize} /></small></div></div>;
}

function TeamCard({ team, names, minimumSampleSize, forceExpanded, teamMatches, operationCatalog }: { team: TeamAnalytics; names: ReadonlyMap<string, string>; minimumSampleSize: number; forceExpanded: boolean; teamMatches: MatchRecord[]; operationCatalog: OperationCatalog }) {
  const [expanded, setExpanded] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const teamName = names.get(team.teamId) ?? team.teamId;
  const operations = useMemo(() => aggregateOperationPerformance(teamMatches, names, operationCatalog, false), [teamMatches, names, operationCatalog]);
  useEffect(() => { setExpanded(forceExpanded); }, [forceExpanded]);
  useEffect(() => {
    if (!forceExpanded || !rowRef.current || typeof rowRef.current.scrollIntoView !== 'function') return;
    const scroller = rowRef.current.closest('.analytics-content');
    if (!(scroller instanceof HTMLElement)) return;
    const rowBounds = rowRef.current.getBoundingClientRect();
    const scrollBounds = scroller.getBoundingClientRect();
    if (rowBounds.top < scrollBounds.top || rowBounds.bottom > scrollBounds.bottom) rowRef.current.scrollIntoView({ block: 'nearest' });
  }, [forceExpanded]);
  const toggle = () => setExpanded((value) => !value);
  return <div className={`team-card${expanded ? ' team-card--expanded' : ''}`}>
    <div ref={rowRef} className={`team-card-row${expanded ? ' team-card-row--selected' : ''}`} role="button" tabIndex={0} aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} matchups for ${teamName}`} onClick={toggle} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } }}>
      <div className="team-identity"><h3>{teamName}</h3><span>{gameLabel(team.games)} · <Rate stats={team} /></span></div>
      <div className="team-best"><strong><BestInline items={team.bestCritOp} minimumSampleSize={minimumSampleSize} /></strong></div>
      <div className="team-best"><strong><BestInline items={team.bestTacOp} minimumSampleSize={minimumSampleSize} /></strong></div>
      <div className="team-best"><strong><BestInline items={team.bestPrimary} minimumSampleSize={minimumSampleSize} /></strong></div>
      <button type="button" className="icon-button" aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Show'} matchups for ${teamName}`} data-tooltip={`${expanded ? 'Collapse' : 'Show'} matchups`} onClick={(event) => { event.stopPropagation(); toggle(); }} onKeyDown={(event) => event.stopPropagation()}>{expanded ? '−' : '+'}</button>
    </div>
    {expanded && <div className="matchup-list"><h4>MATCHUPS</h4><div className="matchup matchup-header"><span>Opponent</span><span>Win rate</span><span>Games</span><span>W–D–L</span><span>Best tac op</span><span>Best primary</span></div>{team.matchups.map((matchup) => <div className="matchup" key={matchup.opponentId}><strong>{names.get(matchup.opponentId) ?? matchup.opponentId}</strong><span>{percent(matchup.winRate)}</span><span>{matchup.games}</span><span>{matchup.wins}–{matchup.draws}–{matchup.losses}</span><small><BestInline items={matchup.bestTacOp} minimumSampleSize={minimumSampleSize} /></small><small><BestInline items={matchup.bestPrimary} minimumSampleSize={minimumSampleSize} /></small></div>)}{!team.matchups.length && <p className="analytics-muted">No matchup data.</p>}{!forceExpanded && <div className="team-operation-charts"><OperationChart title="Tac Op" data={operations.tacOp} tone="var(--c1)" chartId={`team-${team.teamId}-tac-op`} /><OperationChart title="Crit Op" data={operations.critOp} tone="var(--c2)" chartId={`team-${team.teamId}-crit-op`} /><OperationChart title="Primary" maxScore={3} data={operations.primary} tone="var(--c3)" chartId={`team-${team.teamId}-primary`} /></div>}</div>}
  </div>;
}

export const AnalyticsPanel = memo(function AnalyticsPanel({ summary: suppliedSummary, configError, names, matches, operationCatalog, selectedTeamId, loading, minimumSampleSize = 2, rankingPriorGames = 5 }: { summary: AnalyticsSummary | null; names: ReadonlyMap<string, string>; matches: MatchRecord[]; operationCatalog: OperationCatalog; selectedTeamId: string | null; loading?: boolean; minimumSampleSize?: number; rankingPriorGames?: number; configError?: string }) {
  const operations = useMemo(() => aggregateOperationPerformance(matches, names, operationCatalog, true), [matches, names, operationCatalog, selectedTeamId]);
  const summary = useMemo(() => configError ? null : suppliedSummary ?? aggregateAnalytics(matches, names, minimumSampleSize, rankingPriorGames), [configError, suppliedSummary, matches, names, minimumSampleSize, rankingPriorGames]);
  const teamMatchesById = useMemo(() => {
    const grouped = new Map<string, MatchRecord[]>();
    for (const match of matches) {
      let teamMatches = grouped.get(match.yourTeamId);
      if (!teamMatches) { teamMatches = []; grouped.set(match.yourTeamId, teamMatches); }
      teamMatches.push(match);
    }
    return grouped;
  }, [matches]);
  if (loading) return <div className="analytics-content"><p className="analytics-muted">Calculating analytics…</p></div>;
  if (!summary?.teams.length) return <div className="analytics-content"><div role="region" aria-label="Match history" /><p className="analytics-muted">{selectedTeamId ? 'No matches for the selected team.' : 'Add matches to see team analytics.'}</p></div>;

  const data = summary.teams.map(({ teamId, games, winRate }) => ({ name: names.get(teamId) ?? teamId, games, winRate: winRate === null ? null : winRate * 100, winRateLabel: percent(winRate) }));
  const maxGames = Math.max(...data.map(({ games }) => games), 0);
  const gameAxisMax = maxGames + 1.5;
  const gameTicks = buildGameTicks(maxGames);
  const overall = summary.teams.reduce((totals, team) => ({ wins: totals.wins + team.wins, draws: totals.draws + team.draws, losses: totals.losses + team.losses, games: totals.games + team.games }), { wins: 0, draws: 0, losses: 0, games: 0 });
  const selectedTeam = selectedTeamId ? summary.teams.find((team) => team.teamId === selectedTeamId) : undefined;
  const overallWinRate = decidedWinRate(overall.wins, overall.losses);
  const rankedTeams = summary.teams.filter(team => team.winRate !== null).map(team => ({ team, weightedScore: (team.wins + rankingPriorGames * (overallWinRate ?? 0)) / (team.wins + team.losses + rankingPriorGames) })).sort((a,b) => b.weightedScore - a.weightedScore || (b.team.wins + b.team.losses) - (a.team.wins + a.team.losses) || a.team.teamId.localeCompare(b.team.teamId));
  const bestTeam = selectedTeamId ? selectedTeam : rankedTeams[0]?.team;
  const teamMetric: AnalyticsBest | undefined = bestTeam?.winRate == null ? undefined : { name: names.get(bestTeam.teamId) ?? bestTeam.teamId, average: bestTeam.winRate, games: bestTeam.wins + bestTeam.losses, baseline: overallWinRate ?? 0, priorGames: rankingPriorGames, weightedScore: selectedTeamId ? bestTeam.winRate : rankedTeams[0]!.weightedScore };
  const bestCritOp = rankOperations(operations.critOp, minimumSampleSize, rankingPriorGames)[0];
  const bestTacOp = rankOperations(operations.tacOp, minimumSampleSize, rankingPriorGames)[0];
  const bestPrimary = rankOperations(operations.primary, minimumSampleSize, rankingPriorGames)[0];
  const outcomes = [{ name: 'Wins', value: overall.wins }, { name: 'Draws', value: overall.draws }, { name: 'Losses', value: overall.losses }];
  const metricLabel = selectedTeamId ? 'Win rate' : 'Best team';

  return <div className="analytics-content">
    <ActivityGraph matches={matches} />
    <div className="analytics-top-row">
      <section className="analytics-section analytics-section--match-results" aria-labelledby="match-results-heading">
        <h3 className="analytics-section-title" id="match-results-heading">Match results</h3>
        <div className="wdl-chart"><ResponsiveContainer width="100%" height={205}><PieChart><Pie data={outcomes} dataKey="value" nameKey="name" innerRadius={44} outerRadius={72} paddingAngle={1} labelLine label={({ name, value }) => `${name} ${value}`}>{outcomes.map((outcome, index) => <Cell key={outcome.name} fill={['var(--c4)', 'var(--c5)', 'var(--c6)'][index]} />)}</Pie><text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" fill="var(--c7)" fontSize="16" fontWeight="800">{percent(overallWinRate)} WR</text><text x="50%" y="60%" textAnchor="middle" dominantBaseline="middle" fill="var(--c8)" fontSize="12" fontWeight="600">{gameLabel(overall.games)}</text></PieChart></ResponsiveContainer></div>
      </section>
      <section className="analytics-section analytics-section--category-leaders" aria-labelledby="category-leaders-heading">
        <h3 className="analytics-section-title" id="category-leaders-heading">Category leaders</h3>
        <div className="best-bars"><BestMetricBar label={metricLabel} item={teamMetric} width={(teamMetric?.weightedScore ?? 0) * 100} tone="var(--c4)" minimumSampleSize={minimumSampleSize} /><BestMetricBar label="Best tac op" item={bestTacOp} width={bestTacOp ? (bestTacOp.weightedScore / 6) * 100 : 0} tone="var(--c1)" minimumSampleSize={minimumSampleSize} /><BestMetricBar label="Best crit op" item={bestCritOp} width={bestCritOp ? (bestCritOp.weightedScore / 6) * 100 : 0} tone="var(--c2)" minimumSampleSize={minimumSampleSize} /><BestMetricBar label="Best primary" item={bestPrimary} width={bestPrimary ? (bestPrimary.weightedScore / 3) * 100 : 0} tone="var(--c3)" minimumSampleSize={minimumSampleSize} /></div>
      </section>
    </div>
    {!selectedTeamId && <section className="analytics-section analytics-section--team-performance" aria-labelledby="team-performance-heading"><h3 className="analytics-section-title" id="team-performance-heading">Team performance</h3><div className="team-chart"><ResponsiveContainer width="100%" height={174}><BarChart data={data} barGap={6} margin={{ top: 14, right: 12, bottom: 14, left: 18 }}><XAxis dataKey="name" interval={0} tick={{ fill: 'var(--c9)', fontSize: 11, fontWeight: 600 }} axisLine={{ stroke: 'var(--c10)' }} tickLine={{ stroke: 'var(--c10)' }} /><YAxis yAxisId="games" type="number" domain={[0, gameAxisMax]} ticks={gameTicks} allowDecimals={false} label={{ value: 'Games', angle: -90, position: 'insideLeft', fill: 'var(--c11)', fontSize: 11 }} tick={{ fill: 'var(--c11)', fontSize: 11 }} axisLine={{ stroke: 'var(--c10)' }} tickLine={{ stroke: 'var(--c10)' }} /><YAxis yAxisId="rate" orientation="right" type="number" domain={[0, 110]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value) => `${Math.round(Number(value))}%`} label={{ value: 'Win rate', angle: 90, position: 'insideRight', fill: 'var(--c11)', fontSize: 11 }} tick={{ fill: 'var(--c11)', fontSize: 11 }} axisLine={{ stroke: 'var(--c10)' }} tickLine={{ stroke: 'var(--c10)' }} /><Legend height={20} wrapperStyle={{ color: 'var(--c9)', fontSize: 11, fontWeight: 600 }} /><Bar yAxisId="games" dataKey="games" name="Games" barSize={20} radius={0} fill="var(--c1)"><LabelList dataKey="games" position="top" fill="var(--c7)" fontSize={11} /></Bar><Bar yAxisId="rate" dataKey="winRate" name="Win rate" barSize={20} radius={0} fill="var(--c12)"><LabelList dataKey="winRateLabel" position="top" fill="var(--c7)" fontSize={11} /></Bar></BarChart></ResponsiveContainer></div></section>}
    <section className="analytics-section analytics-section--team-summary" aria-labelledby="team-summary-heading"><h3 className="analytics-section-title" id="team-summary-heading">Team summary</h3><div className="team-cards"><div className="team-card-row team-table-header" aria-hidden="true"><span>Team</span><span>Best crit op</span><span>Best tac op</span><span>Best primary</span><span /></div>{summary.teams.map((team) => <TeamCard key={team.teamId} team={team} names={names} minimumSampleSize={minimumSampleSize} forceExpanded={selectedTeamId === team.teamId} teamMatches={teamMatchesById.get(team.teamId) ?? []} operationCatalog={operationCatalog} />)}</div></section>
  </div>;
});


