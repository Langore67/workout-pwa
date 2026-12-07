import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import { db } from '../db';
import { V2_ISOLATED_IMPORT_ENABLED } from '../domain/import/isolatedStructuredTrainingCapability';
import { parseIfWorkoutV2, previewIfWorkoutV2, importIfWorkoutV2ForIsolatedTest, type V2Binding } from '../domain/import/ifWorkoutV2';
import { deliverCompletionResult } from '../domain/coaching/completionPresentation';
import { V2BindingControls, V2WorkoutReview } from '../components/import/V2ImportReview';
import { V2WorkoutFormattingHelp } from '../components/V2WorkoutFormattingHelp';

type Preview = Awaited<ReturnType<typeof previewIfWorkoutV2>>;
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

  function invalidate() {
    request.current++;
    setPreview(undefined);
    setConfirmed(false);
    setError('');
  }
  useEffect(() => { invalidate(); }, [catalogKey]);
  useEffect(() => { if (active || error) resultHeading.current?.focus(); }, [active, error]);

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
      <V2BindingControls workout={parsed.workout} catalog={catalog} bindings={bindings} disabled={busy === 'import'} onBind={bind} />
      <button className="btn" style={{ minHeight: 44 }} disabled={!!busy || !catalog || bindings.length !== parsed.workout.exercises.length || bindings.some(b => !b.exerciseId || !b.trackId)} onClick={() => void prepare()}>{busy === 'preview' ? 'Preparing preview…' : 'Preview completed workout'}</button>
    </>}
    {error && <div role="alert"><h3 ref={resultHeading} tabIndex={-1}>Import not completed</h3><p>{error}</p></div>}
    {active && <section aria-label="Read-only workout preview" style={{ marginTop: 20 }}>
      <h3 ref={resultHeading} tabIndex={-1}>Read-only preview</h3>
      <V2WorkoutReview active={active} catalog={catalog} />
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, margin: '16px 0' }}>
        <input type="checkbox" style={{ width: 20, height: 20, flexShrink: 0 }} checked={confirmed} disabled={busy === 'import'} onChange={e => setConfirmed(e.target.checked)} />
        <span>I confirm every exercise and track binding and the completed-workout preview.</span>
      </label>
      <button className="btn primary" style={{ minHeight: 44 }} disabled={!confirmed || !!busy} onClick={() => void commit()}>{busy === 'import' ? 'Importing…' : 'Import completed workout'}</button>
    </section>}
  </div>;
}
