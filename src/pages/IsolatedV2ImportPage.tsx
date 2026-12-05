import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { db } from '../db';
import { V2_ISOLATED_IMPORT_ENABLED } from '../domain/import/isolatedStructuredTrainingCapability';
import { parseIfWorkoutV2, previewIfWorkoutV2, importIfWorkoutV2ForIsolatedTest, type V2Binding } from '../domain/import/ifWorkoutV2';
import { canonicalTrainingExerciseId } from '../domain/sets/persistedTrainingIntent';
import { validateV2MeasurementBinding } from '../domain/import/ifWorkoutV2Measurements';
import { deliverCompletionResult, presentationReason } from '../domain/coaching/completionPresentation';
import { recordedSetMeasurements } from '../components/RecordedSetMeasurements';
import { V2WorkoutFormattingHelp } from '../components/V2WorkoutFormattingHelp';

type Preview = Awaited<ReturnType<typeof previewIfWorkoutV2>>;
const recorded = (value: number | undefined, unit = '') => value === undefined ? 'Not recorded' : `${value}${unit}`;
function choiceLabels<T extends { id: string }>(rows: T[], label: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) { const text = label(row); groups.set(text, [...(groups.get(text) ?? []), row]); }
  return new Map(rows.map(row => {
    const text = label(row), peers = groups.get(text)!.slice().sort((a, b) => a.id.localeCompare(b.id));
    return [row.id, peers.length > 1 ? `${text} · Choice ${peers.findIndex(p => p.id === row.id) + 1}` : text];
  }));
}
const trackLabel = (track: { displayName: string; trackingMode: string; trackType: string }) => `${track.displayName} · ${track.trackType} · ${{ weightedReps: 'Load + reps', repsOnly: 'Reps', timeSeconds: 'Time', breaths: 'Breaths', checkbox: 'Completion' }[track.trackingMode] ?? track.trackingMode}`;

export default function IsolatedV2ImportPage() {
  return V2_ISOLATED_IMPORT_ENABLED ? <V2ImportForm /> : <div className="card"><p>V2 workout import is unavailable.</p></div>;
}

function V2ImportForm() {
  const nav = useNavigate();
  const catalog = useLiveQuery(async () => ({ exercises: await db.exercises.toArray(), tracks: await db.tracks.toArray() }), []);
  const [text, setText] = useState('');
  const [bindings, setBindings] = useState<V2Binding[]>([]);
  const [preview, setPreview] = useState<{ key: string; value: Preview }>();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'preview' | 'import'>();
  const request = useRef(0);
  const importing = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const parsed = useMemo(() => {
    if (!text.trim()) return {};
    try { return { workout: parseIfWorkoutV2(text) }; }
    catch (e) { return { error: (e as Error).message }; }
  }, [text]);
  const catalogKey = JSON.stringify(catalog);
  const key = JSON.stringify([text, bindings, catalogKey]);
  const latestKey = useRef(key);
  latestKey.current = key;
  const active = preview?.key === key ? preview.value : undefined;
  const exerciseChoices = catalog?.exercises.filter(e => !e.mergedIntoExerciseId) ?? [];
  const exerciseLabels = choiceLabels(exerciseChoices, e => [e.name, e.equipment].filter(Boolean).join(' · '));

  function invalidate() {
    request.current++;
    setPreview(undefined);
    setConfirmed(false);
    setError('');
  }
  useEffect(() => { invalidate(); }, [catalogKey]);
  useEffect(() => { if (active || error) resultHeading.current?.focus(); }, [active, error]);

  function compatibleTracks(index: number, exerciseId: string) {
    if (!catalog || !parsed.workout) return [];
    const exercise = catalog.exercises.find(e => e.id === exerciseId);
    if (!exercise) return [];
    return catalog.tracks.filter(track => {
      try {
        if (canonicalTrainingExerciseId(track, catalog.exercises) !== exerciseId) return false;
        for (const step of parsed.workout!.exercises[index].steps) if ('set' in step) validateV2MeasurementBinding(step.measurement, track, exercise);
        return true;
      } catch { return false; }
    });
  }
  function bind(index: number, exerciseId: string, trackId: string) {
    invalidate();
    setBindings(rows => [...rows.filter(b => b.exerciseIndex !== index), { exerciseIndex: index, exerciseId, trackId }]);
  }
  async function prepare() {
    invalidate();
    const version = request.current;
    setBusy('preview');
    try {
      const value = await previewIfWorkoutV2(text, bindings);
      if (version === request.current && latestKey.current === key) setPreview({ key, value });
    } catch (e) { if (version === request.current) setError((e as Error).message); }
    finally { setBusy(undefined); }
  }
  async function commit() {
    if (!active || !confirmed || importing.current || busy) return;
    importing.current = true;
    setBusy('import');
    setError('');
    try {
      // The existing importer repeats validation inside its atomic transaction.
      const result = await importIfWorkoutV2ForIsolatedTest(text, bindings, { isolatedTest: true });
      const session = await db.sessions.get(result.sessionId);
      if (!session?.endedAt) throw new Error('Imported session result is unavailable. Check History before retrying.');
      deliverCompletionResult(result.sessionId, { endedAt: session.endedAt, prEvaluation: result.prEvaluation });
      nav(`/complete/${result.sessionId}`);
    } catch (e) {
      setError((e as Error).message);
      setConfirmed(false);
    } finally { importing.current = false; setBusy(undefined); }
  }

  return <div className="card" data-testid="isolated-v2-import" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
    <h2>Import V2 workout</h2>
    <p className="muted">Import confirmed completed IF Workout V2 returns. Bind each exercise and track, then review before importing. Paste Workout continues to accept V1. Do not import work already logged in Gym.</p>
    <V2WorkoutFormattingHelp />
    <label style={{ display: 'grid', gap: 6 }}>
      <span>Completed V2 workout</span>
      <textarea value={text} disabled={busy === 'import'} rows={5} style={{ width: '100%', minWidth: 0, resize: 'vertical' }} onChange={e => { invalidate(); setBindings([]); setText(e.target.value); }} />
    </label>
    {parsed.error && <p role="alert">{parsed.error}</p>}
    {parsed.workout && <>
      <h3>Bind each exercise occurrence</h3>
      <p className="muted">Choose an existing canonical exercise and compatible track for every heading. Names do not bind automatically. No exercises or tracks will be created.</p>
      {parsed.workout.exercises.map((exercise, index) => {
        const binding = bindings.find(b => b.exerciseIndex === index);
        const tracks = compatibleTracks(index, binding?.exerciseId ?? '');
        const trackLabels = choiceLabels(tracks, trackLabel);
        return <fieldset key={index} style={{ minWidth: 0, margin: '12px 0', border: '1px solid var(--border)', borderRadius: 12 }} disabled={busy === 'import'}>
          <legend>{index + 1}. {exercise.name} (line {exercise.line})</legend>
          <label style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
            <span>Exercise for occurrence {index + 1}</span>
            <select style={{ width: '100%', minWidth: 0, minHeight: 44 }} value={binding?.exerciseId ?? ''} onChange={e => bind(index, e.target.value, '')}>
              <option value="">Choose exercise</option>
              {exerciseChoices.map(e => <option key={e.id} value={e.id}>{exerciseLabels.get(e.id)}</option>)}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span>Track for occurrence {index + 1}</span>
            <select style={{ width: '100%', minWidth: 0, minHeight: 44 }} value={binding?.trackId ?? ''} disabled={!binding?.exerciseId || busy === 'import'} onChange={e => bind(index, binding!.exerciseId, e.target.value)}>
              <option value="">Choose compatible track</option>
              {tracks.map(t => <option key={t.id} value={t.id}>{trackLabels.get(t.id)}</option>)}
            </select>
          </label>
          {binding?.exerciseId && <details className="v2-binding-identity"><summary>Selected binding IDs</summary><div>Exercise: <code>{binding.exerciseId}</code></div><div>Track: <code>{binding.trackId || 'Choose a track'}</code></div></details>}
          {exerciseChoices.some(e => exerciseLabels.get(e.id) !== [e.name, e.equipment].filter(Boolean).join(' · ')) && <details className="v2-binding-identity"><summary>Compare matching exercise identities</summary>{exerciseChoices.filter(e => exerciseLabels.get(e.id) !== [e.name, e.equipment].filter(Boolean).join(' · ')).map(e => <div key={e.id}>{exerciseLabels.get(e.id)}: <code>{e.id}</code></div>)}</details>}
          {tracks.some(t => trackLabels.get(t.id) !== trackLabel(t)) && <details className="v2-binding-identity"><summary>Compare matching track identities</summary>{tracks.filter(t => trackLabels.get(t.id) !== trackLabel(t)).map(t => <div key={t.id}>{trackLabels.get(t.id)}: <code>{t.id}</code></div>)}</details>}
          {binding?.exerciseId && !tracks.length && <p className="muted">No compatible numeric track exists for these measurements. Choose another exercise or correct the input.</p>}
        </fieldset>;
      })}
      <button className="btn" style={{ minHeight: 44 }} disabled={!!busy || !catalog || bindings.length !== parsed.workout.exercises.length || bindings.some(b => !b.exerciseId || !b.trackId)} onClick={() => void prepare()}>{busy === 'preview' ? 'Preparing preview…' : 'Preview completed workout'}</button>
    </>}
    {error && <div role="alert"><h3 ref={resultHeading} tabIndex={-1}>Import not completed</h3><p>{error}</p></div>}
    {active && <section aria-label="Read-only workout preview" style={{ marginTop: 20 }}>
      <h3 ref={resultHeading} tabIndex={-1}>Read-only preview</h3>
      <p><strong>{active.workout.session}</strong><br />{active.workout.date} · Start: {active.workout.start ?? '12:00 (default)'} · End: {active.workout.end ?? active.workout.start ?? '12:00 (default)'}</p>
      <p className="muted">Nothing has been saved. Record comparisons and awards are evaluated during import, not in this preview. Analytical exclusions below do not prevent importing valid recorded work.</p>
      {active.occurrences.map((occurrence, index) => <div key={index} style={{ marginTop: 16 }}>
        <h4>{index + 1}. {occurrence.exercise.name}</h4>
        <p>Bound exercise: {catalog?.exercises.find(e => e.id === occurrence.binding.exerciseId)?.name}<br />Track: {(() => { const track = catalog?.tracks.find(t => t.id === occurrence.binding.trackId); return track ? trackLabel(track) : 'Unavailable'; })()}</p>
        <details className="v2-binding-identity"><summary>Verify full binding IDs</summary><div>Exercise: <code>{occurrence.binding.exerciseId}</code></div><div>Track: <code>{occurrence.binding.trackId}</code></div></details>
        {occurrence.observations.map((observation, setIndex) => <div key={observation.line} className="v2-recorded-set">
          <strong>Set {setIndex + 1} · {recordedSetMeasurements(observation.fields)}</strong>
          {observation.loadMeaning === 'bodyweight_external_adjustment' && <div className="muted">Bodyweight external adjustment</div>}
          {observation.loadMeaning === 'assistance' && <div className="muted">Assistance magnitude: {recorded(observation.assistanceMagnitude, ' lb')}</div>}
          <p>{observation.resolution.objective === 'ordinary' ? 'Ordinary training' : observation.resolution.objective === 'technique_development' ? 'Technique development' : 'Unspecified objective'} · {observation.resolution.exposure ?? 'Unspecified exposure'}</p>
          <details><summary>All recorded measurement fields</summary>
          <div>Line {observation.line} · {observation.fields.setType}</div><dl style={{ margin: '8px 0' }}>
            {[
              ['Recorded load', recorded(observation.fields.weight, ' lb')],
              ['Load meaning', observation.loadMeaning === 'bodyweight_external_adjustment' ? 'Bodyweight external adjustment' : observation.loadMeaning === 'external_load' ? 'External load' : observation.loadMeaning === 'assistance' ? 'Assistance' : 'No load recorded'],
              ...(observation.loadMeaning === 'assistance' ? [['Assistance magnitude', recorded(observation.assistanceMagnitude, ' lb')]] : []),
              ['Repetitions', recorded(observation.fields.reps)],
              ['Duration', recorded(observation.fields.seconds, ' s')],
              ['Distance', recorded(observation.fields.distance, ` ${observation.fields.distanceUnit ?? 'm'}`)],
              ['RIR', recorded(observation.fields.rir)],
              ['Objective', observation.resolution.objective === 'ordinary' ? 'Ordinary training' : observation.resolution.objective === 'technique_development' ? 'Technique development' : 'Unspecified'],
              ['Exposure', observation.resolution.exposure ?? 'Unspecified'],
              ['Execution reference', observation.resolution.executionStandard?.kind === 'cohort' ? `${observation.resolution.executionStandard.exerciseId} / ${observation.resolution.executionStandard.cohortId}` : 'Unknown'],
            ].map(([label, value]) => <div key={label} style={{ display: 'flex', flexWrap: 'wrap', columnGap: 8 }}><dt>{label}:</dt><dd style={{ margin: 0 }}>{value}</dd></div>)}
          </dl>
          </details>
          {observation.measurement.perSide && <p>Per-side measurement</p>}
          {observation.fields.notes !== undefined && <><span>Recorded set notes</span><div style={{ whiteSpace: 'pre-wrap' }} data-testid="v2-set-notes">{observation.fields.notes}</div></>}
          <details>
            <summary style={{ minHeight: 44, cursor: 'pointer' }}>Intent provenance and analytical context</summary>
            <p className="muted">Exposure: {observation.intentEligibility.qualifyingExposure.replaceAll('_', ' ')}. Standard strength comparison: {observation.intentEligibility.standardStrengthComparison.replaceAll('_', ' ')}.</p>
            {[...new Set([...observation.prCandidate.reasons, ...observation.prCompatibility.reasons])].map(reason => <p className="muted" key={reason}>{presentationReason(reason)}</p>)}
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify({ provenance: observation.resolution.provenance, setOverride: observation.override ?? null }, null, 2)}</pre>
            <span>Original set line</span><div style={{ whiteSpace: 'pre-wrap' }}>{observation.rawLine}</div>
          </details>
        </div>)}
      </div>)}
      {active.workout.notes !== undefined && <><h4>Session notes</h4><div style={{ whiteSpace: 'pre-wrap' }} data-testid="v2-session-notes">{active.workout.notes}</div></>}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, margin: '16px 0' }}>
        <input type="checkbox" style={{ width: 20, height: 20, flexShrink: 0 }} checked={confirmed} disabled={busy === 'import'} onChange={e => setConfirmed(e.target.checked)} />
        <span>I confirm every exercise and track binding and the completed-workout preview.</span>
      </label>
      <button className="btn primary" style={{ minHeight: 44 }} disabled={!confirmed || !!busy} onClick={() => void commit()}>{busy === 'import' ? 'Importing…' : 'Import completed workout'}</button>
    </section>}
  </div>;
}
