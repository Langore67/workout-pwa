import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type SetEntry } from '../db';
import { TECHNIQUE_RECORDING_ENABLED, intentOccurrence, requireTechniqueRecording } from '../domain/sets/recordingIntentWorkflow';
import { canonicalTrainingExerciseId, resolveStoredTrainingIntent } from '../domain/sets/persistedTrainingIntent';
import { correctCompletedTrainingIntentSelection, patchTrainingSetMeasurements, setOccurrenceTrainingIntent, setTrainingIntentOverride } from '../domain/sets/trainingIntentRepository';
import type { TechniqueDesignation } from '../domain/sets/techniqueTrainingContract';

type Choice = 'inherit' | 'ordinary' | 'technique' | 'practice';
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
const options = <><option value="inherit">Inherit exercise objective</option><option value="ordinary">Ordinary productive work</option><option value="technique">Technique productive work</option><option value="practice">Technique practice</option></>;

/** Entire control is absent from ordinary production builds, not CSS-hidden. */
export default function TrainingIntentControls(props: { sessionId: string; trackId: string; historical?: boolean }) {
  return TECHNIQUE_RECORDING_ENABLED ? <IntentControls {...props} /> : null;
}
function IntentControls({ sessionId, trackId, historical = false }: { sessionId: string; trackId: string; historical?: boolean }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]), [correction, setCorrection] = useState<Choice>('inherit');
  const data = useLiveQuery(async () => {
    const items = (await db.sessionItems.where('sessionId').equals(sessionId).toArray()).filter(i => i.trackId === trackId);
    const sets = (await db.sets.where('sessionId').equals(sessionId).sortBy('createdAt')).filter(s => s.trackId === trackId && !s.deletedAt);
    const track = await db.tracks.get(trackId), exercises = await db.exercises.toArray();
    return { items, sets, track, exercises };
  }, [sessionId, trackId]);
  async function act(operation: () => Promise<unknown>) {
    setError(''); setBusy(true);
    try { requireTechniqueRecording(); await operation(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (!data?.track) return null;
  const item = data.items[0], ambiguous = data.items.length > 1;
  const objective = item?.trainingIntent?.designation.objective;
  const objectiveLabel = objective === 'technique_development' ? 'technique' : objective === 'ordinary' ? 'ordinary' : 'legacy';
  return <section data-testid={`training-intent:${trackId}`} style={{ marginTop: 10, maxWidth: 'min(100%, calc(100vw - 56px))', minWidth: 0, overflowWrap: 'anywhere' }}>
    <label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      Exercise objective <select aria-label="Exercise objective" value={objectiveLabel} disabled={busy || ambiguous} style={{ minHeight: 44, maxWidth: '100%' }} onChange={e => {
        const value = e.target.value;
        void act(() => db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.templateItems], async () => {
          const occurrence = await intentOccurrence(sessionId, trackId, true);
          await setOccurrenceTrainingIntent(occurrence!.id, { objective: value === 'technique' ? 'technique_development' : 'ordinary', exposure: 'productive', ...(occurrence?.trainingIntent?.designation.executionStandard ? { executionStandard: occurrence.trainingIntent.designation.executionStandard } : {}) });
        }));
      }}><option value="legacy" disabled>{objective === 'unspecified' ? 'Explicitly unspecified' : 'Legacy / unspecified'}</option><option value="ordinary">Ordinary training</option><option value="technique">Technique development</option></select>
    </label>
    <small className="muted">Defaults apply to future sets only. Completed work keeps its recorded context.</small>
    {ambiguous && <p role="alert">Multiple occurrences: explicit occurrence selection is required before editing intent.</p>}
    <details style={{ marginTop: 6 }}><summary style={{ minHeight: 44, cursor: 'pointer' }}>Set intent{historical ? ' and historical corrections' : ' and exceptions'}</summary>
      {data.sets.map((set, index) => {
        let description = '', standard = 'Execution standard unknown';
        try {
          const viewItem = item ?? { id: 'legacy-view-only', sessionId, trackId, orderIndex: 0, createdAt: 0 };
          const r = resolveStoredTrainingIntent(set, viewItem, data.track!, canonicalTrainingExerciseId(data.track!, data.exercises));
          description = r.state === 'legacy' ? `Legacy ${r.legacy.intent}${r.legacy.intent === 'technique' ? ' practice/control' : ''} · objective unspecified`
            : `${r.objective === 'technique_development' ? 'Technique development' : r.objective} · ${r.exposure} · ${r.provenance.objective === 'set_override' ? 'set override' : 'inherited exercise objective'}`;
          standard = r.executionStandard.kind === 'cohort' ? `Execution cohort ${r.executionStandard.cohortId} · exercise ${r.executionStandard.exerciseId}` : standard;
        } catch (e) { description = `Invalid intent: ${(e as Error).message}`; }
        const completed = Boolean(set.completedAt || set.trainingIntent?.snapshot);
        return <div key={set.id} data-testid={`intent-set:${set.id}`} style={{ borderTop: '1px solid var(--line)', padding: '8px 0', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {completed && <label style={{ minHeight: 44, display: 'flex', alignItems: 'center', gap: 5 }}><input type="checkbox" aria-label={`Select set ${index + 1} for correction`} checked={selected.includes(set.id)} onChange={e => setSelected(ids => e.target.checked ? [...ids, set.id] : ids.filter(id => id !== set.id))} />Set {index + 1}</label>}
            {!completed && <span>Set {index + 1}</span>}
            {!completed && <select aria-label={`Set ${index + 1} intent override`} value={choiceFor(set)} disabled={busy || ambiguous} style={{ minHeight: 44, maxWidth: '100%' }} onChange={e => { const choice = e.target.value as Choice; void act(() => db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.templateItems], async () => { const occurrence = await intentOccurrence(sessionId, trackId, true); await setTrainingIntentOverride(set.id, occurrence!.id, overrideFor(set, choice)); })); }}>{options}</select>}
          </div>
          <div data-testid={`effective-intent:${set.id}`}>{description}</div><small className="muted">{standard}{set.trainingIntent?.snapshot?.operation === 'explicit_correction' ? ' · Explicit historical correction' : ''}</small>
          {historical && <details><summary style={{ minHeight: 44 }}>Edit set {index + 1} measurements and observation</summary><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {(['weight', 'reps', 'rir'] as const).map(key => <label key={`${set.id}:${key}:${set[key]}`} style={{ display: 'grid', gap: 3 }}>{key === 'weight' ? 'Load' : key === 'rir' ? 'RIR' : 'Reps'}<input aria-label={`Set ${index + 1} ${key}`} type="number" min="0" step="any" defaultValue={set[key] ?? ''} style={{ width: 80, minHeight: 44 }} onBlur={e => { const raw = e.target.value; void act(() => patchTrainingSetMeasurements(set.id, { [key]: raw === '' ? undefined : Number(raw) })); }} /></label>)}
            <label style={{ display: 'grid', width: '100%' }}>Observation<textarea aria-label={`Set ${index + 1} observation`} defaultValue={set.notes ?? ''} style={{ width: '100%', boxSizing: 'border-box' }} onBlur={e => { const notes = e.target.value; void act(() => patchTrainingSetMeasurements(set.id, { notes })); }} /></label>
          </div></details>}
        </div>;
      })}
      {data.sets.some(s => s.completedAt) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <label>Correction for selected completed sets <select aria-label="Historical correction intent" value={correction} style={{ minHeight: 44, maxWidth: '100%' }} onChange={e => setCorrection(e.target.value as Choice)}>{options}</select></label>
        <button type="button" className="btn small" disabled={busy || !selected.length || ambiguous} onClick={() => {
          if (!window.confirm(`Explicit historical correction of ${selected.length} selected completed set(s). Other sets and measurements will not change. Continue?`)) return;
          void act(() => db.transaction('rw', [db.exercises, db.tracks, db.sessions, db.sessionItems, db.sets, db.templateItems], async () => {
            const occurrence = await intentOccurrence(sessionId, trackId, true);
            await correctCompletedTrainingIntentSelection(occurrence!.id, selected, set => overrideFor(set, correction)); setSelected([]);
          }));
        }}>Correct {selected.length} selected set(s)</button>
      </div>}
    </details>
    {error && <p role="alert">{error}</p>}
  </section>;
}
