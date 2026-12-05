import React, { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type SetEntry } from '../db';
import { TECHNIQUE_RECORDING_ENABLED, intentOccurrence, requireTechniqueRecording } from '../domain/sets/recordingIntentWorkflow';
import { canonicalTrainingExerciseId, resolveStoredTrainingIntent } from '../domain/sets/persistedTrainingIntent';
import { correctCompletedTrainingIntentSelection, patchTrainingSetMeasurements, setOccurrenceTrainingIntent, setTrainingIntentOverride } from '../domain/sets/trainingIntentRepository';
import type { TechniqueDesignation } from '../domain/sets/techniqueTrainingContract';
import { recordedSetMeasurements } from './RecordedSetMeasurements';

type Choice = 'inherit' | 'ordinary' | 'technique' | 'practice';
const objectiveText = (value?: string) => value === 'ordinary' ? 'Ordinary training' : value === 'technique_development' ? 'Technique development' : 'Objective unspecified';
const exposureText = (value?: string) => value === 'productive' ? 'Productive work' : value === 'practice' ? 'Practice' : value === 'control' ? 'Control work' : value === 'conditioning' ? 'Conditioning' : value === 'test' ? 'Test' : 'Exposure unspecified';
const executionText = (value?: TechniqueDesignation['executionStandard']) => value?.kind === 'cohort' ? `Execution cohort ${value.cohortId}` : 'Execution standard unknown';
function overrideFor(set: SetEntry, choice: Choice): TechniqueDesignation | undefined {
  const executionStandard = set.trainingIntent?.override?.executionStandard;
  const result: TechniqueDesignation = executionStandard ? { executionStandard } : {};
  if (choice !== 'inherit') Object.assign(result, { objective: choice === 'ordinary' ? 'ordinary' : 'technique_development', exposure: choice === 'practice' ? 'practice' : 'productive' });
  return Object.keys(result).length ? result : undefined;
}
function choiceFor(set: SetEntry): Choice {
  const o = set.trainingIntent?.override;
  return o?.exposure === 'practice' ? 'practice' : o?.objective === 'ordinary' ? 'ordinary' : o?.objective === 'technique_development' ? 'technique' : 'inherit';
}
const options = <><option value="inherit">Use exercise default</option><option value="ordinary">Ordinary productive work</option><option value="technique">Productive technique</option><option value="practice">Technique practice</option></>;
const correctionLabel = { inherit: 'Use current exercise default', ordinary: 'Ordinary productive work', technique: 'Productive technique', practice: 'Technique practice' };

/** Entire control is absent from ordinary production builds, not CSS-hidden. */
export default function TrainingIntentControls(props: { sessionId: string; trackId: string; historical?: boolean }) {
  return TECHNIQUE_RECORDING_ENABLED ? <IntentControls {...props} /> : null;
}
function IntentControls({ sessionId, trackId, historical = false }: { sessionId: string; trackId: string; historical?: boolean }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [correctionAnchor, setCorrectionAnchor] = useState('');
  const correctionRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string[]>([]), [correction, setCorrection] = useState<Choice>('inherit');
  const data = useLiveQuery(async () => {
    const items = (await db.sessionItems.where('sessionId').equals(sessionId).toArray()).filter(i => i.trackId === trackId);
    const sets = (await db.sets.where('sessionId').equals(sessionId).sortBy('createdAt')).filter(s => s.trackId === trackId && !s.deletedAt);
    const track = await db.tracks.get(trackId), exercises = await db.exercises.toArray();
    return { items, sets, track, exercises };
  }, [sessionId, trackId]);
  async function act(operation: () => Promise<unknown>) {
    setError(''); setStatus(''); setBusy(true);
    try { requireTechniqueRecording(); await operation(); return true; } catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  if (!data?.track) return null;
  const item = data.items[0], ambiguous = data.items.length > 1;
  const objective = item?.trainingIntent?.designation.objective;
  const objectiveLabel = objective === 'technique_development' ? 'technique' : objective === 'ordinary' ? 'ordinary' : 'legacy';
  const selectedIndex = data.sets.reduce((last, set, index) => selected.includes(set.id) ? index : last, -1);
  const anchorIndex = data.sets.findIndex(s => s.id === correctionAnchor);
  const correctionIndex = selectedIndex >= 0 ? selectedIndex : anchorIndex >= 0 ? anchorIndex : data.sets.length - 1;
  function keepCorrectionVisible() {
    const element = correctionRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect(), viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0, bottom = top + (viewport?.height ?? innerHeight);
    if (rect.top < top + 60 || rect.bottom > bottom - 24) element.scrollIntoView({ block: 'center' });
  }
  const correctionControls = data.sets.some(s => s.completedAt) ? (<div ref={correctionRef} data-testid="historical-correction-controls" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <label>Correction for selected completed sets <select aria-label="Historical correction intent" disabled={busy} onFocus={keepCorrectionVisible} value={correction} style={{ minHeight: 44, maxWidth: '100%' }} onChange={e => setCorrection(e.target.value as Choice)}>{options}</select></label>
        <button type="button" className="btn small" style={{ minHeight: 44 }} disabled={busy || !selected.length || ambiguous} onClick={async () => {
          const ids = [...selected], choice = correction;
          const numbers = data.sets.map((set, index) => ids.includes(set.id) ? index + 1 : null).filter(n => n !== null).join(', ');
          if (!window.confirm(`Explicit historical correction of ${ids.length} selected completed set(s) (set ${numbers}) to ${correctionLabel[choice]}. Other sets and measurements will not change. Continue?`)) { setError(''); setStatus('Historical correction cancelled. Nothing changed.'); return; }
          const saved = await act(() => db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.templateItems], async () => {
            const occurrence = await intentOccurrence(sessionId, trackId, true);
            await correctCompletedTrainingIntentSelection(occurrence!.id, ids, set => overrideFor(set, choice));
          }));
          if (saved) { setCorrectionAnchor(data.sets.filter(s => ids.includes(s.id)).slice(-1)[0]?.id ?? ''); setSelected([]); setStatus(`Historical correction saved for ${ids.length} completed set(s).`); }
        }}>{busy ? 'Saving…' : `Correct ${selected.length} selected set(s)`}</button>
        {error && <p role="alert" style={{ flexBasis: '100%' }}>{error}</p>}
        {status && <p role="status" style={{ flexBasis: '100%' }}>{status}</p>}
      </div>) : null;
  return <section className="training-intent-controls" data-testid={`training-intent:${trackId}`} aria-busy={busy} style={{ marginTop: 10, minWidth: 0, maxWidth: historical ? '100%' : 'min(100%, calc(100vw - 56px))', overflowWrap: 'anywhere' }}>
    <details className="prospective-intent" open={!historical}><summary>Future set defaults</summary>
    <label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      Default for future sets <select aria-label="Default for future sets" value={objectiveLabel} disabled={busy || ambiguous} style={{ minHeight: 44, maxWidth: '100%' }} onChange={e => {
        const value = e.target.value;
        void act(() => db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.templateItems], async () => {
          const occurrence = await intentOccurrence(sessionId, trackId, true);
          await setOccurrenceTrainingIntent(occurrence!.id, { objective: value === 'technique' ? 'technique_development' : 'ordinary', exposure: 'productive', ...(occurrence?.trainingIntent?.designation.executionStandard ? { executionStandard: occurrence.trainingIntent.designation.executionStandard } : {}) });
        }));
      }}><option value="legacy" disabled>{objective === 'unspecified' ? 'Explicitly unspecified' : 'Legacy / unspecified'}</option><option value="ordinary">Ordinary training</option><option value="technique">Technique development</option></select>
    </label>
    <small className="muted">Defaults apply to future sets only. Completed work keeps its recorded context.</small>
    </details>
    {ambiguous && <p role="alert">Multiple occurrences: explicit occurrence selection is required before editing intent.</p>}
    <details open={historical && data.sets.some(s => s.trainingIntent) ? true : undefined} style={{ marginTop: 6 }}><summary style={{ minHeight: 44, cursor: 'pointer' }}>Set intent{historical ? ' and historical corrections' : ' and exceptions'}</summary>
      <details><summary>Analytical limitations</summary><p className="muted">Qualifying productive technique can count toward Training Exposure. Technique development, practice and control work stay outside ordinary strength and PR evidence.</p></details>
      {data.sets.map((set, index) => {
        let description = '', standard = 'Execution equivalence unknown; matching load and reps do not verify it.';
        const completed = Boolean(set.completedAt || set.trainingIntent?.snapshot);
        try {
          const viewItem = item ?? { id: 'legacy-view-only', sessionId, trackId, orderIndex: 0, createdAt: 0 };
          const r = resolveStoredTrainingIntent(set, viewItem, data.track!, canonicalTrainingExerciseId(data.track!, data.exercises));
          description = r.state === 'legacy' ? `Legacy ${r.legacy.intent}${r.legacy.intent === 'technique' ? ' practice/control' : ''} · objective unspecified`
            : `${objectiveText(r.objective)} · ${exposureText(r.exposure)}`;
          if (r.state !== 'legacy') description += ` · ${r.provenance.objective === 'set_override' ? 'Set override' : r.provenance.objective === 'performed_exercise' ? completed ? 'Recorded exercise default' : 'Exercise default' : 'Historical objective'} · ${r.provenance.exposure === 'set_override' ? 'Exposure override' : r.provenance.exposure === 'performed_exercise' ? completed ? 'Recorded exposure default' : 'Exposure default' : 'Historical exposure'}`;
          standard = r.executionStandard.kind === 'cohort' ? `Execution cohort ${r.executionStandard.cohortId} · exercise ${r.executionStandard.exerciseId}. Different cohorts are separate comparison evidence.` : standard;
          if (r.provenance.executionStandard === 'set_override') standard += ' · Recorded execution override';
          else if (r.provenance.executionStandard === 'performed_exercise') standard += completed ? ' · Recorded execution default' : ' · Execution default';
        } catch (e) { description = `Invalid intent: ${(e as Error).message}`; }
        return <React.Fragment key={set.id}><div data-testid={`intent-set:${set.id}`} style={{ borderTop: '1px solid var(--line)', padding: '8px 0', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {completed && <label style={{ minHeight: 44, display: 'flex', alignItems: 'center', gap: 5 }}><input type="checkbox" disabled={busy || ambiguous} aria-label={`Select set ${index + 1} for correction`} checked={selected.includes(set.id)} onChange={e => { setStatus(''); setSelected(ids => e.target.checked ? [...ids, set.id] : ids.filter(id => id !== set.id)); }} />Set {index + 1}</label>}
            {!completed && <span>Set {index + 1}</span>}
            {historical && <strong className="recorded-set-measurements">{recordedSetMeasurements(set, data.track!.trackingMode)}</strong>}
            {!completed && <select aria-label={`Set ${index + 1} intent override`} value={choiceFor(set)} disabled={busy || ambiguous} style={{ minHeight: 44, maxWidth: '100%' }} onChange={e => { const choice = e.target.value as Choice; void act(() => db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.templateItems], async () => { const occurrence = await intentOccurrence(sessionId, trackId, true); await setTrainingIntentOverride(set.id, occurrence!.id, overrideFor(set, choice)); })); }}>{options}</select>}
          </div>
          <div data-testid={`effective-intent:${set.id}`}>
            <div>{completed ? 'Recorded evidence: ' : 'Pending set: '}{description.split(' · ').slice(0, 2).join(' · ')}</div>
            <details className="recorded-intent-details"><summary>Evidence details</summary>
              <div className="muted">{description}</div><small className="muted">{standard}{set.trainingIntent?.snapshot?.operation === 'explicit_correction' ? ' · Explicit historical correction' : ''}</small>
          {set.trainingIntent?.snapshot && <details><summary style={{ minHeight: 44 }}>Recorded defaults and overrides</summary>
            <div className="muted">Recorded exercise default: {objectiveText(set.trainingIntent.snapshot.context.performedExercise?.objective)} · {exposureText(set.trainingIntent.snapshot.context.performedExercise?.exposure)} · {executionText(set.trainingIntent.snapshot.context.performedExercise?.executionStandard)}</div>
            <div className="muted">Recorded set override: {set.trainingIntent.snapshot.context.setOverride ? `${set.trainingIntent.snapshot.context.setOverride.objective ? objectiveText(set.trainingIntent.snapshot.context.setOverride.objective) : 'Use recorded objective default'} · ${set.trainingIntent.snapshot.context.setOverride.exposure ? exposureText(set.trainingIntent.snapshot.context.setOverride.exposure) : 'Use recorded exposure default'} · ${set.trainingIntent.snapshot.context.setOverride.executionStandard ? executionText(set.trainingIntent.snapshot.context.setOverride.executionStandard) : 'Use recorded execution default'}` : 'None'}</div>
          </details>}
          {historical && <details><summary style={{ minHeight: 44 }}>Edit set {index + 1} measurements and observation</summary><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {(['weight', 'reps', 'rir'] as const).map(key => <label key={`${set.id}:${key}:${set[key]}`} style={{ display: 'grid', gap: 3 }}>{key === 'weight' ? 'Load' : key === 'rir' ? 'RIR' : 'Reps'}<input aria-label={`Set ${index + 1} ${key}`} type="number" min="0" step="any" defaultValue={set[key] ?? ''} style={{ width: 80, minHeight: 44 }} onBlur={e => { const raw = e.target.value; void act(() => patchTrainingSetMeasurements(set.id, { [key]: raw === '' ? undefined : Number(raw) })); }} /></label>)}
            <label style={{ display: 'grid', width: '100%' }}>Observation<textarea aria-label={`Set ${index + 1} observation`} defaultValue={set.notes ?? ''} style={{ width: '100%', boxSizing: 'border-box' }} onBlur={e => { const notes = e.target.value; void act(() => patchTrainingSetMeasurements(set.id, { notes })); }} /></label>
          </div></details>}
            </details>
          </div>
        </div>{index === correctionIndex && correctionControls}</React.Fragment>;
      })}

    </details>
    {!correctionControls && error && <p role="alert">{error}</p>}
    {!correctionControls && status && <p role="status">{status}</p>}
  </section>;
}
