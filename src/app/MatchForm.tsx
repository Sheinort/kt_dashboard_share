import CalculatorDialog, { requestCalculatorDialog } from './CalculatorDialog';
import {useMemo,useRef,useState} from 'react';
import type React from 'react';
import type {MatchRecord,MatchRepository} from '../repositories/match-repository';
import type {LookupKind,LookupValue} from '../domain/lookups';
import {calculateMatchScore} from '../domain/match';
import {validateMatchForm} from '../domain/match-form';
import type {MatchField} from '../domain/match-form';
import {performanceMark} from '../infrastructure/performance';
import {AutocompleteLookup} from './AutocompleteLookup';
type Lookups = Record<LookupKind,LookupValue[]>;
const score = (value: string) => value.trim() === '' ? NaN : Number(value.trim());
type FormState = Record<string, string> & { matchDate: string; yourTeamId: string; opponentTeamId: string; opponentName: string; mapId: string; opponentScore: string; critOpId: string; critOpScore: string; tacOpId: string; tacOpScore: string; killOpScore: string; primaryCategory: string; notes: string };

export default function AppForm({ repository, lookups, names, initial, editId, onClose, onSaved, onDeleted }: { repository: MatchRepository; lookups: Lookups; names: ReadonlyMap<string, string>; initial?: MatchRecord; editId?: string; onClose: () => void; onSaved: (record: MatchRecord, kind: 'create' | 'update') => Promise<void> | void; onDeleted: (record: MatchRecord) => Promise<void> | void }) {
  const [values, setValues] = useState<FormState>(() => ({ matchDate: initial?.matchDate ?? '', yourTeamId: initial?.yourTeamId ?? '', opponentTeamId: initial?.opponentTeamId ?? '', opponentName: initial?.opponentName ?? '', mapId: initial?.mapId ?? '', opponentScore: initial ? String(initial.opponentScore) : '', critOpId: initial?.critOpId ?? '', critOpScore: initial ? String(initial.critOpScore) : '', tacOpId: initial?.tacOpId ?? '', tacOpScore: initial ? String(initial.tacOpScore) : '', killOpScore: initial ? String(initial.killOpScore) : '', primaryCategory: initial?.primaryCategory ?? 'tacOp', notes: initial?.notes ?? '' }));
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<MatchField, string>>>({});
  const [saving, setSaving] = useState(false);
  const submitInFlight = useRef(false);
  const update = (key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => { const next = { ...current }; delete next[key as MatchField]; return next; });
    setError('');
  };
  const preview = useMemo(() => {
    const crit = score(values.critOpScore), tac = score(values.tacOpScore), kill = score(values.killOpScore), opp = score(values.opponentScore);
    try {
      const calculated = calculateMatchScore({ critOpScore: crit, tacOpScore: tac, killOpScore: kill, opponentScore: opp, primaryCategory: values.primaryCategory as 'critOp' | 'tacOp' | 'killOp' });
      return { total: calculated.yourScore, primary: calculated.primaryScore, margin: calculated.margin, result: calculated.result };
    } catch { return null; }
  }, [values]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitInFlight.current) return;
    const validation = validateMatchForm(values);
    if (!validation.success) {
      setFieldErrors(validation.errors);
      setError(validation.firstInvalidField ? validation.errors[validation.firstInvalidField] ?? 'Complete the highlighted fields.' : 'Complete the required fields.');
      if (validation.firstInvalidField) document.getElementById(`match-${validation.firstInvalidField}`)?.focus();
      return;
    }
    submitInFlight.current = true;
    setSaving(true);
    setFieldErrors({});
    setError('');
    try {
      performanceMark('dashboard-match-mutation-persist-start', { kind: editId ? 'update' : 'create' });
      const saved = editId ? await repository.update(editId, validation.data) : await repository.create(validation.data);
      performanceMark('dashboard-match-mutation-persist-end', { kind: editId ? 'update' : 'create', id: saved.id });
      await onSaved(saved, editId ? 'update' : 'create');
    } catch (caught) {
      performanceMark('dashboard-match-mutation-persist-error', { kind: editId ? 'update' : 'create' });
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      submitInFlight.current = false;
      setSaving(false);
    }
  };
  const remove = async () => {
    if (submitInFlight.current || !editId || !await requestCalculatorDialog('Delete this match? This cannot be undone.')) return;
    submitInFlight.current = true;
    setSaving(true);
    try {
      if (!initial) throw new Error('This match is no longer available.');
      await onDeleted(initial);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      submitInFlight.current = false;
      setSaving(false);
    }
  };
  const advance = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); if (!saving) onClose(); return; }
    if (event.key !== 'Enter' || event.shiftKey || (event.target as HTMLElement).tagName === 'BUTTON') return;
    event.preventDefault();
    const controls = [...(event.currentTarget as HTMLFormElement).querySelectorAll<HTMLElement>('input, select, textarea, button[type="submit"]')];
    const next = controls.indexOf(event.target as HTMLElement) + 1;
    controls[next]?.focus();
  };
  const select = (key: string, options: LookupValue[]) => {
    const id = values[key] ?? '';
    const selectedLabel = id && !options.some((option) => option.id === id) ? names.get(id) : undefined;
    return <AutocompleteLookup id={`match-${key}`} value={id} options={options} selectedLabel={selectedLabel} onChange={(value) => update(key, value)} />;
  };
  const field = (key: string, label: string, control: React.ReactNode) => <label className={`form-field${key === 'notes' ? ' form-field--wide' : ''}`}><span>{label}</span>{control}{fieldErrors[key as MatchField] && <small className="field-error" role="alert">{fieldErrors[key as MatchField]}</small>}</label>;
  return <><CalculatorDialog /><form className="match-form" onSubmit={submit} onKeyDown={advance} aria-busy={saving}><div className="form-heading"><div><p className="eyebrow">{editId ? 'Edit record' : 'New record'}</p><h2>{editId ? 'Edit match' : 'Add match'}</h2></div>{editId && <button type="button" className="icon-button" onClick={onClose} aria-label="Close form" disabled={saving}>×</button>}</div>{error && <p className="field-error" role="alert">{error}</p>}<div className="form-grid">{field('matchDate', 'Date', <input id="match-matchDate" type="date" value={values.matchDate} onChange={(event) => update('matchDate', event.target.value)} />)}{field('yourTeamId', 'Your team', select('yourTeamId', lookups.team))}{field('opponentTeamId', 'Opponent team', select('opponentTeamId', lookups.team))}{field('opponentName', 'Opponent / player', <input id="match-opponentName" value={values.opponentName} onChange={(event) => update('opponentName', event.target.value)} />)}{field('mapId', 'Map', select('mapId', lookups.map))}{field('opponentScore', 'Opponent score', <input id="match-opponentScore" inputMode="numeric" value={values.opponentScore} onChange={(event) => update('opponentScore', event.target.value)} />)}{field('critOpId', 'Crit Op', select('critOpId', lookups.critOp))}{field('critOpScore', 'Crit Op score', <input id="match-critOpScore" inputMode="numeric" value={values.critOpScore} onChange={(event) => update('critOpScore', event.target.value)} />)}{field('tacOpId', 'Tac Op', select('tacOpId', lookups.tacOp))}{field('tacOpScore', 'Tac Op score', <input id="match-tacOpScore" inputMode="numeric" value={values.tacOpScore} onChange={(event) => update('tacOpScore', event.target.value)} />)}{field('killOpScore', 'Kill Op score', <input id="match-killOpScore" inputMode="numeric" value={values.killOpScore} onChange={(event) => update('killOpScore', event.target.value)} />)}{field('primaryCategory', 'Primary category', <select id="match-primaryCategory" value={values.primaryCategory} onChange={(event) => update('primaryCategory', event.target.value)}><option value="critOp">Crit Op</option><option value="tacOp">Tac Op</option><option value="killOp">Kill Op</option></select>)}<div className="score-preview"><span>Your score <strong>{preview?.total ?? '—'}</strong></span><span>Primary <strong>{preview?.primary ?? '—'}</strong></span><span>Margin <strong>{preview?.margin ?? '—'}</strong></span><span>Result <strong>{preview?.result ?? '—'}</strong></span></div>{field('notes', 'Notes', <textarea id="match-notes" rows={3} value={values.notes} onChange={(event) => update('notes', event.target.value)} />)}</div><div className="form-actions"><button id="match-confirm" className="primary-button" type="submit" disabled={saving}>Confirm</button><button type="button" onClick={onClose} disabled={saving}>Cancel</button>{editId && <button type="button" className="danger-button" onClick={() => void remove()} disabled={saving}>Delete</button>}</div></form></>;
}

