import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { ConfigurationRepository } from '../repositories/configuration-repository';
import type { LookupRepository } from '../repositories/lookup-repository';
import type { MatchRecord, MatchRepository } from '../repositories/match-repository';
import type { LookupKind, LookupValue } from '../domain/lookups';
import { type AnalyticsSummary, type OperationCatalog } from '../domain/analytics';
import { compareMatchHistory, displayMatchDate, primaryCategoryLabels } from '../domain/match';
import type { StartupRepository } from '../repositories/startup-repository';
import { OperationCharts } from './OperationCharts';
import { cancelCalculatorPrewarm, installDashboardShutdownCoordinator, toggleCalculatorWindow, scheduleCalculatorPrewarm } from './calculator-window';
import { downloadPerformanceTrace, isPerformanceTracingEnabled, performanceMark } from '../infrastructure/performance';
import { makeDashboardSnapshot, readDashboardSnapshot, writeDashboardSnapshot, type DashboardSnapshotV2 } from './dashboard-snapshot';
import { filterMatches, sortMatches, type HistoryColumn, type HistorySort } from '../domain/history-view';
import pencilIcon from '../assets/icons/pencil.svg?no-inline';
const GuidedHelp = lazy(() => import('./GuidedHelp'));

type StartupState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'preview' } | { kind: 'error'; message: string };
type Lookups = Record<LookupKind, LookupValue[]>;
type LookupResourceState = { repository: LookupRepository | null; status: 'loading' | 'ready' | 'error' | 'preview'; active: LookupValue[]; all: LookupValue[]; error: string };
function useLookupResource(repository: LookupRepository | null, kind: LookupKind) {
  const [attempt, setAttempt] = useState(0);
  const [stored, setStored] = useState<LookupResourceState>({ repository, status: repository ? 'loading' : 'preview', active: [], all: [], error: '' });
  const visible = stored.repository === repository ? stored : { repository, status: repository ? 'loading' as const : 'preview' as const, active: [], all: [], error: '' };
  useEffect(() => {
    if (!repository) { setStored({ repository, status: 'preview', active: [], all: [], error: '' }); return; }
    let current = true;
    setStored((previous) => ({ repository, status: 'loading', active: previous.repository === repository ? previous.active : [], all: previous.repository === repository ? previous.all : [], error: '' }));
    void repository.list(kind, true).then((all) => {
      if (!current) return;
      setStored({ repository, status: 'ready', active: all.filter((item) => item.active), all, error: '' });
    }, (error: unknown) => {
      if (!current) return;
      setStored((previous) => ({ repository, status: 'error', active: previous.repository === repository ? previous.active : [], all: previous.repository === repository ? previous.all : [], error: error instanceof Error ? error.message : String(error) }));
    });
    return () => { current = false; };
  }, [repository, kind, attempt]);
  return { ...visible, retry: () => setAttempt((value) => value + 1) };
}

type ErrorBoundaryProps = { children: React.ReactNode };
type ErrorBoundaryState = { error: string; revision: number };
class DashboardErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: '', revision: 0 };
  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  render() {
    if (this.state.error) return <main className="app-shell"><div className="notice notice--error" role="alert"><strong>Dashboard could not be displayed.</strong><p>{this.state.error}</p><button type="button" onClick={() => this.setState((state) => ({ error: '', revision: state.revision + 1 }))}>Reload dashboard</button></div></main>;
    return <div key={this.state.revision}>{this.props.children}</div>;
  }
}
const AppForm = lazy(() => import('./MatchForm'));
const MatchDialog = lazy(() => import('./MatchDialog'));
const DashboardTooltip = lazy(() => import('./Tooltip'));

type MatchMutation = { kind: 'create' | 'update'; record: MatchRecord } | { kind: 'delete'; id: string } | { kind: 'restore'; record: MatchRecord };

type AnalyticsPanelProps = {
  summary: AnalyticsSummary | null;
  names: ReadonlyMap<string, string>;
  matches: MatchRecord[];
  operationCatalog: OperationCatalog;
  selectedTeamId: string | null;
  minimumSampleSize: number;
  rankingPriorGames: number;
  loading?: boolean;
};

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

const DeferredAnalyticsPanel = lazy(async () => {
  performanceMark('analytics-module-requested');
  const module = await import('./AnalyticsPanel');
  performanceMark('analytics-module-evaluated');
  return { default: module.AnalyticsPanel };
});

function AnalyticsLoadingShell({ selectedTeamId = null }: { selectedTeamId?: string | null }) {
  return <div className="analytics-content" aria-busy="true">
    <h3>Game activity</h3>
    <h3>Match results</h3>
    <h3>Category leaders</h3>
    {!selectedTeamId && <h3>Team performance</h3>}
    <h3>Team summary</h3>
    <p className="analytics-muted">Loading analytics…</p>
  </div>;
}

function AnalyticsBoundary(props: Omit<AnalyticsPanelProps, 'summary' | 'loading'> & { historyCommitted: boolean; configError: string }) {
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (!props.historyCommitted || requested) return;
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    const load = () => { if (!cancelled) { performanceMark('analytics-load-scheduled'); setRequested(true); } };
    const idleWindow = window as IdleWindow;
    if (idleWindow.requestIdleCallback) idle = idleWindow.requestIdleCallback(load, { timeout: 1200 });
    else load();
    return () => {
      cancelled = true;
      if (timeout !== undefined) clearTimeout(timeout);
      if (idle !== undefined) idleWindow.cancelIdleCallback?.(idle);
    };
  }, [props.historyCommitted, requested]);

  if (!requested) return <><div role="region" aria-label="Match history" /><AnalyticsLoadingShell selectedTeamId={props.selectedTeamId} /></>;
  return <LoadedAnalytics {...props} />;
}

function LoadedAnalytics(props: Omit<AnalyticsPanelProps, 'summary' | 'loading'> & { configError: string }) {
  return <Suspense fallback={<AnalyticsLoadingShell selectedTeamId={props.selectedTeamId} />}><DeferredAnalyticsPanel summary={null} configError={props.configError} names={props.names} matches={props.matches} operationCatalog={props.operationCatalog} selectedTeamId={props.selectedTeamId} minimumSampleSize={props.minimumSampleSize} rankingPriorGames={props.rankingPriorGames} /></Suspense>;
}

function teamsForMatches(matches: MatchRecord[], names: ReadonlyMap<string, string>): Array<{ id: string; name: string }> {
  return [...new Set(matches.map((match) => match.yourTeamId))].map((id) => ({ id, name: names.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name));
}

function MatchHistoryPanel({ matchSearch, onSearchChange, matches, allMatchesCount, truncatedCache, notesFromCache, names, lookups, operationCatalog, repository, refreshing, onMutation, onDelete }: { matchSearch: string; onSearchChange: (value: string) => void; matches: MatchRecord[]; allMatchesCount: number; truncatedCache: boolean; notesFromCache: boolean; names: ReadonlyMap<string, string>; lookups: Lookups; operationCatalog: OperationCatalog; repository: MatchRepository | null; refreshing: boolean; onMutation: (mutation: MatchMutation) => Promise<void> | void; onDelete: (record: MatchRecord) => Promise<void> | void }) {
  const [sort, setSort] = useState<HistorySort | null>(null);
  const openAdd = () => { if (!form && repository) setForm({}); };
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState<{ id?: string; match?: MatchRecord } | null>(null);
  const visibleMatches = useMemo(() => sortMatches(matches, sort, names), [matches, sort, names]);
  const setColumn = (column: HistoryColumn) => setSort(current => current?.column !== column ? { column, direction: 'desc' } : current.direction === 'desc' ? { column, direction: 'asc' } : null);
  const toggleExpanded = (id: string) => setExpanded((current) => current === id ? null : id);
  return <section className="panel history-panel">
    <div className="panel-heading">
      <div className="history-title"><h2>Match history</h2><span className="section-label">{truncatedCache ? `${matches.length} cached of ${allMatchesCount} recorded games` : `${matches.length}${matches.length !== allMatchesCount ? ` of ${allMatchesCount}` : ''} recorded games`}</span><span className="refreshing-indicator" aria-hidden={!refreshing}>{refreshing ? 'Refreshing…' : ' '}</span></div>
      <label className="history-search"><span className="visually-hidden">Search match history</span><input aria-label="Search match history" placeholder="Search teams, opponents, maps, ops…" value={matchSearch} onChange={(event) => onSearchChange(event.target.value)} /></label>
      <button className="add-match-button" type="button" aria-label="Add match" disabled={!repository} onClick={openAdd}><span aria-hidden="true">+</span> Add match</button>
    </div>
    {form && repository && <Suspense fallback={<p role="status">Loading match form…</p>}>{form.id ? <AppForm repository={repository} lookups={lookups} names={names} initial={form.match} editId={form.id} onClose={() => setForm(null)} onSaved={(record, kind) => { setForm(null); return onMutation({ kind, record }); }} onDeleted={(record) => { setForm(null); return onDelete(record); }} />
 : <MatchDialog onClose={() => setForm(null)}><AppForm repository={repository} lookups={lookups} names={names} initial={form.match} editId={form.id} onClose={() => setForm(null)} onSaved={(record, kind) => { setForm(null); return onMutation({ kind, record }); }} onDeleted={(record) => { setForm(null); return onDelete(record); }} />
</MatchDialog>}</Suspense>}
    {(!form || !form.id) && <><div className="match-list">
        <div className="match-row match-header">{([['result','Result'],['score','Score'],['team','Team'],['opponent','Opponent'],['map','Map'],['primary','Primary'],['tac','Tac op'],['crit','Crit op'],['kill','Kill op'],['date','Date']] as [HistoryColumn,string][]).map(([column,label]) => <button key={column} type="button" aria-label={'Sort by ' + label} onClick={() => setColumn(column)}>{label}{sort?.column === column && <span className="history-sort-arrow" aria-hidden="true">{sort.direction === 'desc' ? '↓' : '↑'}</span>}</button>)}<span /></div>
        {visibleMatches.map((match) => <div className={`match-entry${expanded === match.id ? ' match-entry--expanded' : ''}`} key={match.id}>
          <div className={`match-row${expanded === match.id ? ' match-row--selected' : ''}`} role="button" tabIndex={0} aria-expanded={expanded === match.id} aria-label={`${expanded === match.id ? 'Collapse' : 'Expand'} match details for ${names.get(match.yourTeamId) ?? match.yourTeamId}`} onClick={() => toggleExpanded(match.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleExpanded(match.id); } }}>
            <span className={`result result--${match.calculated.result.toLowerCase()}`}>{match.calculated.result}</span><strong>{match.calculated.yourScore}–{match.opponentScore}</strong><span className="team-cell">{names.get(match.yourTeamId) ?? match.yourTeamId}</span><span className="opponent-cell">{names.get(match.opponentTeamId) ?? match.opponentTeamId}</span><span className="map-cell">{names.get(match.mapId) ?? match.mapId}</span><span className="history-op-cell"><span>{primaryCategoryLabels[match.primaryCategory]}</span><b>{match.calculated.primaryScore}</b></span><span className="history-op-cell"><span>{names.get(match.tacOpId) ?? match.tacOpId}</span><b>{match.tacOpScore}</b></span><span className="history-op-cell"><span>{names.get(match.critOpId) ?? match.critOpId}</span><b>{match.critOpScore}</b></span><span>{match.killOpScore}</span><span className="match-date-cell">{match.matchDate ? match.matchDate.slice(5).replace('-','/') : '—'}</span>
            <button className="icon-button" type="button" aria-label="Edit match" onClick={(event) => { event.stopPropagation(); setForm({ id: match.id, match }); }} onKeyDown={(event) => event.stopPropagation()}><span className="match-history-edit-icon" aria-hidden="true" style={{ maskImage: `url("${pencilIcon}")`, WebkitMaskImage: `url("${pencilIcon}")` }} /></button>
          </div>
          {expanded === match.id && <div className="match-details"><div className="match-facts"><span>Date</span><strong>{displayMatchDate(match.matchDate)}</strong><span>Opponent / player</span><strong>{match.opponentName ?? 'Unknown'}</strong></div><div className="match-notes"><span>Notes</span><strong className="detail-notes">{notesFromCache ? 'Notes load from the database after startup.' : match.notes || 'No notes'}</strong></div></div>}
        </div>)}
      </div><OperationCharts matches={matches} names={names} operationCatalog={operationCatalog} includeZero /></>}
  </section>;
}

type DashboardProps = { startupRepository: StartupRepository | null; configurationRepository?: ConfigurationRepository | null; matchRepository?: MatchRepository | null; lookupRepository?: LookupRepository | null };

function insertMatchHistory(matches: MatchRecord[], record: MatchRecord): MatchRecord[] {
  const withoutPrevious = matches.filter((match) => match.id !== record.id);
  let low = 0;
  let high = withoutPrevious.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (compareMatchHistory(withoutPrevious[middle]!, record) <= 0) low = middle + 1;
    else high = middle;
  }
  return [...withoutPrevious.slice(0, low), record, ...withoutPrevious.slice(low)];
}

function useSnapshotWriteScheduler() {
  const pending = useRef<(() => DashboardSnapshotV2) | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const schedule = useCallback((buildSnapshot: () => DashboardSnapshotV2) => {
    pending.current = buildSnapshot;
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const build = pending.current;
      pending.current = undefined;
      if (build) writeDashboardSnapshot(build());
    }, 100);
  }, []);
  useEffect(() => () => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    pending.current = undefined;
  }, []);
  return schedule;
}

function DashboardApp({ startupRepository, configurationRepository = null, matchRepository = null, lookupRepository = null }: DashboardProps) {
  useEffect(() => { performanceMark('dashboard-first-react-commit'); }, []);
  const [tooltipsRequested, setTooltipsRequested] = useState(false);
  const [snapshot] = useState<DashboardSnapshotV2 | null>(() => readDashboardSnapshot());
  const scheduleSnapshotWrite = useSnapshotWriteScheduler();
  const [startup, setStartup] = useState<StartupState>(startupRepository ? { kind: 'loading' } : { kind: 'preview' });
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [matchAttempt, setMatchAttempt] = useState(0);
  const [calculatorOpenError, setCalculatorOpenError] = useState('');
  const [dashboardCloseError, setDashboardCloseError] = useState('');
  const teamLookup = useLookupResource(lookupRepository, 'team');
  const mapLookup = useLookupResource(lookupRepository, 'map');
  const critLookup = useLookupResource(lookupRepository, 'critOp');
  const tacLookup = useLookupResource(lookupRepository, 'tacOp');
  const primaryLookup = useLookupResource(lookupRepository, 'primary');
  const lookupResources = [teamLookup, mapLookup, critLookup, tacLookup, primaryLookup];
  const lookups: Lookups = { team: teamLookup.active, map: mapLookup.active, critOp: critLookup.active, tacOp: tacLookup.active, primary: primaryLookup.active };
  const [matches, setMatches] = useState<MatchRecord[]>(() => snapshot?.matches ?? []);
  const [configMinimum, setConfigMinimum] = useState(snapshot?.analyticsMinimumSampleSize ?? 2);
  const [configState, setConfigState] = useState<{ repository: ConfigurationRepository | null; status: 'loading' | 'ready' | 'error'; error: string }>({ repository: configurationRepository, status: configurationRepository ? 'loading' : 'ready', error: '' });
  const configStatus = configState.repository === configurationRepository ? configState.status : configurationRepository ? 'loading' : 'ready';
  const configError = configState.repository === configurationRepository && configState.status === 'error' ? configState.error : '';
  const [teamFilter, setTeamFilter] = useState('');
  const [matchSearch, setMatchSearch] = useState('');
  const [rankingPriorGames, setRankingPriorGames] = useState(5);
  const [loadError, setLoadError] = useState('');
  const [matchState, setMatchState] = useState<{ repository: MatchRepository | null; attempt: number; status: 'loading' | 'ready' | 'error' | 'preview'; error: string }>({ repository: matchRepository, attempt: matchAttempt, status: matchRepository ? 'loading' : 'preview', error: '' });
  const matchStatus = matchState.repository === matchRepository && matchState.attempt === matchAttempt ? matchState.status : matchRepository ? 'loading' : 'preview';
  const authoritativeMatchesLoaded = matchStatus === 'ready';
  const matchError = matchState.repository === matchRepository && matchState.attempt === matchAttempt && matchState.status === 'error' ? matchState.error : '';
  const [refreshing, setRefreshing] = useState(Boolean(snapshot) || Boolean(matchRepository));
  const [authoritativeRefresh, setAuthoritativeRefresh] = useState(0);
  const [historyCommitted, setHistoryCommitted] = useState(Boolean(snapshot));
  const snapshotNames = useMemo(() => new Map(snapshot?.names ?? []), [snapshot]);
  const latestMatches = useRef(matches);
  latestMatches.current = matches;
  const matchRequest = useRef(0);
  const historyCommitMarked = useRef(false);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    void installDashboardShutdownCoordinator((error) => {
      if (active) setDashboardCloseError(error instanceof Error ? error.message : String(error));
    }).then((unlisten) => { if (active) stop = unlisten; else unlisten(); }, (error: unknown) => {
      if (active) setDashboardCloseError(error instanceof Error ? error.message : String(error));
    });
    return () => { active = false; stop?.(); };
  }, []);
  const lastMatchRepository = useRef(matchRepository);
  const revalidationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!startupRepository) return;
    let active = true;
    setStartup({ kind: 'loading' });
    performanceMark('dashboard-startup-connect-start');
    void startupRepository.connect().then(() => {
      if (!active) return;
      performanceMark('dashboard-startup-connect-end');
      setStartup({ kind: 'ready' });
    }, (error: unknown) => {
      if (active) {
        performanceMark('dashboard-startup-connect-error');
        setStartup({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    });
    return () => { active = false; };
  }, [startupRepository, startupAttempt]);

  const applyAuthoritativeMatches = (records: MatchRecord[]) => {
    latestMatches.current = records;
    setMatches(records);
    setRefreshing(false);
    setMatchState({ repository: matchRepository, attempt: matchAttempt, status: 'ready', error: '' });
    setAuthoritativeRefresh((value) => value + 1);
    performanceMark('dashboard-authoritative-rows-committed', { matches: records.length });
  };

  const revalidateMatches = () => {
    if (!matchRepository) return;
    const repository = matchRepository;
    const attempt = matchAttempt;
    const requestId = ++matchRequest.current;
    performanceMark('dashboard-match-query-start');
    void matchRepository.list().then((records) => {
      if (requestId !== matchRequest.current || repository !== matchRepository || attempt !== matchAttempt) return;
      performanceMark('dashboard-match-query-end', { matches: records.length });
      if (repository === matchRepository && attempt === matchAttempt) applyAuthoritativeMatches(records);
    }, (error: unknown) => {
      if (requestId !== matchRequest.current || repository !== matchRepository || attempt !== matchAttempt) return;
      setRefreshing(false);
      if (repository === matchRepository && attempt === matchAttempt) setMatchState({ repository, attempt, status: 'error', error: error instanceof Error ? error.message : String(error) });
      performanceMark('dashboard-match-query-error');
    });
  };
  const revalidationAction = useRef(revalidateMatches);
  revalidationAction.current = revalidateMatches;
  const scheduleRevalidation = () => {
    if (revalidationTimer.current !== undefined) clearTimeout(revalidationTimer.current);
    revalidationTimer.current = setTimeout(() => {
      revalidationTimer.current = undefined;
      revalidationAction.current();
    }, 0);
  };

  useEffect(() => {
    if (!matchRepository) {
      setRefreshing(false);
      setMatchState({ repository: null, attempt: matchAttempt, status: 'preview', error: '' });
      return;
    }
    if (lastMatchRepository.current !== matchRepository) {
      const cached = snapshot?.matches ?? [];
      latestMatches.current = cached;
      setMatches(cached);
      lastMatchRepository.current = matchRepository;
    }
    setRefreshing(true);
    setMatchState({ repository: matchRepository, attempt: matchAttempt, status: 'loading', error: '' });
    revalidateMatches();
    return () => {
      matchRequest.current += 1;
      if (revalidationTimer.current !== undefined) clearTimeout(revalidationTimer.current);
    };
  }, [matchRepository, matchAttempt]);

  useEffect(() => {
    if (!configurationRepository) { setConfigState({ repository: null, status: 'ready', error: '' }); return; }
    let current = true;
    setConfigState({ repository: configurationRepository, status: 'loading', error: '' });
    void configurationRepository.load().then((config) => {
      if (!current) return;
      setConfigMinimum(config.analytics.minimumSampleSize);
      setRankingPriorGames(config.analytics.rankingPriorGames ?? 5);
      setConfigState({ repository: configurationRepository, status: 'ready', error: '' });
    }, (error: unknown) => {
      if (current) setConfigState({ repository: configurationRepository, status: 'error', error: error instanceof Error ? error.message : String(error) });
    });
    return () => { current = false; };
  }, [configurationRepository]);

  useEffect(() => {
    if (historyCommitMarked.current) return;
    if (!snapshot && matchRepository && matchStatus !== 'ready') return;
    historyCommitMarked.current = true;
    performanceMark('dashboard-history-commit', { cached: Boolean(snapshot), matches: matches.length });
    setHistoryCommitted(true);
  }, [matchStatus, matchRepository, matches.length, snapshot]);

  useEffect(() => {
    if (!historyCommitted) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => { if (!cancelled) void scheduleCalculatorPrewarm(); };
    const idleWindow = window as IdleWindow;
    let idle: number | undefined;
    if (idleWindow.requestIdleCallback) idle = idleWindow.requestIdleCallback(schedule, { timeout: 1800 });
    else timer = setTimeout(schedule, 0);
    const cancel = () => { cancelled = true; cancelCalculatorPrewarm(); };
    window.addEventListener('pointerdown', cancel, { once: true });
    window.addEventListener('keydown', cancel, { once: true });
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (idle !== undefined) idleWindow.cancelIdleCallback?.(idle);
      window.removeEventListener('pointerdown', cancel);
      window.removeEventListener('keydown', cancel);
    };
  }, [historyCommitted]);

  const historicalLookups = lookupResources.flatMap((resource) => resource.all);
  const names = useMemo(() => new Map([...snapshotNames.entries(), ...historicalLookups.map((item) => [item.id, item.name] as [string, string])]), [snapshotNames, teamLookup.all, mapLookup.all, critLookup.all, tacLookup.all, primaryLookup.all]);
  // SQLite, the validated snapshot, and local mutation application all keep
  // this collection in the shared history order.
  const orderedMatches = matches;
  const teamMatches = useMemo(() => filterMatches(orderedMatches, names, teamFilter, matchSearch), [orderedMatches, names, teamFilter, matchSearch]);
  const availableTeams = useMemo(() => {
    const fresh = teamsForMatches(matches, names);
    if (matchStatus === 'ready') return fresh;
    return fresh.length ? fresh : snapshot?.availableTeams ?? [];
  }, [matches, names, snapshot, matchStatus]);
  const operationCatalog = useMemo<OperationCatalog>(() => ({ tacOp: lookups.tacOp, critOp: lookups.critOp, primary: Object.entries(primaryCategoryLabels).map(([id, name]) => ({ id, name })) }), [lookups.tacOp]);
  useEffect(() => {
    if (!authoritativeMatchesLoaded) return;
    const timer = setTimeout(() => {
      scheduleSnapshotWrite(() => makeDashboardSnapshot(latestMatches.current, names, teamsForMatches(latestMatches.current, names), configMinimum, new Date().toISOString(), true));
    }, 0);
    return () => clearTimeout(timer);
  }, [authoritativeMatchesLoaded, authoritativeRefresh, configMinimum, lookups, names, scheduleSnapshotWrite]);

  const applyMutation = (mutation: MatchMutation, options: { cache?: boolean; revalidate?: boolean } = {}): void => {
    const { cache = true, revalidate = true } = options;
    ++matchRequest.current;
    const next = mutation.kind === 'delete'
      ? latestMatches.current.filter((match) => match.id !== mutation.id)
      : mutation.kind === 'restore' || mutation.kind === 'update' || mutation.kind === 'create'
        ? insertMatchHistory(latestMatches.current, mutation.record)
        : latestMatches.current;
    latestMatches.current = next;
    setMatches(next);
    setRefreshing(false);
    performanceMark('dashboard-match-mutation-committed', { kind: mutation.kind, matches: next.length });
    if (cache) scheduleSnapshotWrite(() => makeDashboardSnapshot(latestMatches.current, names, teamsForMatches(latestMatches.current, names), configMinimum, new Date().toISOString(), true));
    // Revalidate in the background for database-side timestamps/triggers and any
    // concurrent edits; the visible row does not wait for this round trip.
    if (revalidate) scheduleRevalidation();
  };

  const deleteMatch = async (record: MatchRecord): Promise<void> => {
    // Remove the row before the bridge round trip. The prior snapshot remains
    // intact until persistence succeeds, so a failed delete can be restored.
    applyMutation({ kind: 'delete', id: record.id }, { cache: false, revalidate: false });
    try {
      if (!matchRepository || !await matchRepository.delete(record.id)) throw new Error('This match no longer exists.');
      performanceMark('dashboard-match-delete-persisted', { id: record.id });
      scheduleSnapshotWrite(() => makeDashboardSnapshot(latestMatches.current, names, teamsForMatches(latestMatches.current, names), configMinimum, new Date().toISOString(), true));
      setLoadError('');
      scheduleRevalidation();
    } catch (error: unknown) {
      performanceMark('dashboard-match-delete-rollback', { id: record.id });
      applyMutation({ kind: 'restore', record }, { cache: true, revalidate: false });
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    if (teamFilter && !availableTeams.some((team) => team.id === teamFilter)) setTeamFilter('');
  }, [availableTeams, teamFilter]);

  useEffect(() => {
    if (authoritativeMatchesLoaded) performanceMark('dashboard-data-ready', { matches: matches.length });
  }, [authoritativeMatchesLoaded, matches.length]);

  const statusText = { loading: 'Opening local storage…', ready: 'Local storage ready', preview: 'Browser preview', error: 'Local storage unavailable' }[startup.kind];
  const analyticsSummary = `${teamFilter ? (names.get(teamFilter) ?? teamFilter).toUpperCase() : 'ALL TEAMS'} · ${teamMatches.length} ${teamMatches.length === 1 ? 'GAME' : 'GAMES'}`;
  const truncatedCache = Boolean(snapshot?.truncated && (matchStatus === 'loading' || matchStatus === 'error'));
  const historyCount = truncatedCache ? snapshot!.totalMatches : matches.length;

  return <div className="app-shell" onPointerDownCapture={() => { document.documentElement.dataset.tooltipInput = 'pointer'; }} onKeyDownCapture={() => { document.documentElement.dataset.tooltipInput = 'keyboard'; }} onPointerOverCapture={() => setTooltipsRequested(true)} onFocusCapture={() => setTooltipsRequested(true)}>{tooltipsRequested && <Suspense fallback={null}><DashboardTooltip /></Suspense>}
    <Suspense fallback={null}><GuidedHelp surface="dashboard" /></Suspense>
    <span className="visually-hidden" role="status">{statusText}</span>
    <div className="visually-hidden" aria-live="polite">{teamFilter ? `Showing ${names.get(teamFilter) ?? teamFilter} matches and analytics.` : 'Showing all teams and matches.'}</div>
    {startup.kind === 'error' && <div className="notice notice--error" role="alert">{startup.message}<button type="button" onClick={() => setStartupAttempt((value) => value + 1)}>Retry</button></div>}
    {startup.kind === 'preview' && <p className="notice">Open the desktop app to use local storage. This browser preview shows the application layout.</p>}
    {loadError && <p className="notice notice--error" role="alert">{loadError}</p>}
    {calculatorOpenError && <p className="notice notice--error" role="alert">Calculator window action failed: {calculatorOpenError}<button type="button" onClick={() => setCalculatorOpenError('')}>Dismiss</button></p>}
    {dashboardCloseError && <p className="notice notice--error" role="alert">Dashboard close was cancelled because calculator data was not saved: {dashboardCloseError}<button type="button" onClick={() => setDashboardCloseError('')}>Dismiss</button></p>}
    {matchError && <div className="notice notice--error" role="alert"><strong>Match history could not be refreshed.</strong><p>{snapshot ? `Showing cached ${snapshot.matches.length}${snapshot.truncated ? ` of ${snapshot.totalMatches}` : ''} game records; they may be stale.` : matchError}</p>{snapshot && <details><summary>Load error details</summary><p>{matchError}</p></details>}<button type="button" onClick={() => setMatchAttempt((value) => value + 1)}>Retry match history</button></div>}
    {matchStatus === 'loading' && snapshot && <p className="notice" role="status">Showing cached {snapshot.matches.length}{snapshot.truncated ? ` of ${snapshot.totalMatches}` : ''} game records while match history refreshes.</p>}
    {lookupResources.some((resource) => resource.status === 'error') && <div className="notice notice--error" role="alert"><strong>Some reference names could not be refreshed.</strong><p>Cached names remain available. Retry each lookup independently.</p>{lookupResources.map((resource, index) => resource.status === 'error' && <p key={index}>{(['team', 'map', 'critOp', 'tacOp', 'primary'] as const)[index]}: {resource.error} <button type="button" onClick={resource.retry}>Retry {(['team', 'map', 'critOp', 'tacOp', 'primary'] as const)[index]} lookup</button></p>)}</div>}
    {lookupResources.some((resource) => resource.status === 'loading') && <span className="visually-hidden" role="status">Refreshing lookup names…</span>}
    <main className="dashboard">
      <MatchHistoryPanel matchSearch={matchSearch} onSearchChange={setMatchSearch} matches={teamMatches} allMatchesCount={historyCount} truncatedCache={truncatedCache} notesFromCache={Boolean(snapshot) && !authoritativeMatchesLoaded} names={names} lookups={lookups} operationCatalog={operationCatalog} repository={matchRepository} refreshing={refreshing} onMutation={applyMutation} onDelete={deleteMatch} />
      <aside className="panel analytics-panel">
        <div className="panel-heading"><h2>Analytics</h2><span className="analytics-summary" aria-live="polite">{analyticsSummary}</span><label className="team-filter"><span className="visually-hidden">Team</span><select id="analytics-team-filter" aria-label="Filter analytics and match history by team" value={teamFilter} onChange={(event) => setTeamFilter(event.target.value)}><option value="">All teams</option>{availableTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label><button className="calculator-button" type="button" aria-label="Calculator" onClick={() => { setCalculatorOpenError(''); void toggleCalculatorWindow().catch((error: unknown) => setCalculatorOpenError(error instanceof Error ? error.message : String(error))); }}><span className="calculator-button-icon" aria-hidden="true" /> Calculator</button>{isPerformanceTracingEnabled() && <button type="button" onClick={() => void downloadPerformanceTrace('dashboard')}>Export performance trace</button>}</div>
        {configurationRepository && !configError && <span className="visually-hidden">Best results require at least {configMinimum} {configMinimum === 1 ? 'game' : 'games'} per objective or primary category.</span>}
        {configurationRepository && configStatus === 'loading' && <p className="configuration-status" role="status">Loading analytics settings… Match history remains available.</p>}
        {configurationRepository && configError && <div className="notice notice--error configuration-error" role="alert"><div><strong>Analytics settings need attention.</strong><p>Best results are unavailable until the configuration is corrected. Match history remains available.</p><pre>{configError}</pre></div></div>}
        {matchStatus === 'ready' && snapshot?.truncated && <p className="notice">Analytics include all {matches.length} authoritative games.</p>}
        {matchError && snapshot?.truncated && <p className="notice" role="status">Analytics use {matches.length} cached games until the complete history can be refreshed.</p>}
        <AnalyticsBoundary historyCommitted={historyCommitted} configError={configError} names={names} matches={teamMatches} operationCatalog={operationCatalog} selectedTeamId={teamFilter || null} minimumSampleSize={configMinimum} rankingPriorGames={rankingPriorGames} />
      </aside>
    </main>
    <footer>Preview build <span aria-hidden="true">·</span> Local match history</footer>
  </div>;
}

export function App(props: DashboardProps) {
  return <DashboardErrorBoundary><DashboardApp {...props} /></DashboardErrorBoundary>;
}

