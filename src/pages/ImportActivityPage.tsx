import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../db';
import { detectActivityFormat } from '../domain/import/activityFormatDetection';
import { prepareActivityImport, commitActivityImport, type PreparedActivityImport, type ActivityImportOptions } from '../domain/import/activityImportAdapters';
import { parseIfWorkoutV2, type V2Binding, type importIfWorkoutV2ForIsolatedTest } from '../domain/import/ifWorkoutV2';
import { V2_ISOLATED_IMPORT_ENABLED } from '../domain/import/isolatedStructuredTrainingCapability';
import type { CardioEstimate } from '../lib/cardio/canonicalCardioActivity';
import { commitCardioImport, prepareCardioImport, type CardioImportReview } from '../lib/cardio/cardioImport';
import { deliverCompletionResult } from '../domain/coaching/completionPresentation';
import { V2BindingControls, V2WorkoutReview } from '../components/import/V2ImportReview';
import { formatParsedSetPreview } from '../domain/import/legacyWorkoutImport';
import { ActivityFormattingHelp } from '../components/ActivityFormattingHelp';
import { readableActivityDuration, readableObservedTime } from '../lib/activityImportPresentation';
import { canonicalCardioEvidence } from '../lib/cardio/cardioEvidence';
import { mesocycleFormattingInstructions } from '../domain/mesocycle/contract';
import { mapMyWalkPage, type MapMyWalkPreview } from '../domain/import/mapmywalkAdapter';
import './ImportActivityPage.css';

const formatNames = { v2: 'V2 strength workout', v1: 'V1 workout / mixed session', legacy: 'Legacy workout', 'cardio-v1': 'Dedicated cardio (V1)', mesocycle: 'IronForge mesocycle plan' };
type EstimateInput = { source: string; basis: string; enabled?: boolean };

export function mapMyWalkNextOffset(next: string, currentOrigin: string, currentOffset = -1): number | undefined {
  try {
    const url = new URL(next, currentOrigin);
    const raw = url.searchParams.get('offset');
    if (raw === null || !/^\d+$/.test(raw)) return undefined;
    const offset = Number(raw);
    return Number.isSafeInteger(offset) && offset > currentOffset ? offset : undefined;
  } catch { return undefined; }
}

export function withinMapMyWalkDateRange(date: string, start: string, end: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && (!start || date >= start) && (!end || date <= end);
}

function CardioReview({ review }: { review: CardioImportReview }) {
  const candidate = review.candidate;
  if (!candidate) return null;
  const m = candidate.measurements, evidence = review.sessionPlan?.cardioEvidence;
  const fields = [
    ['Activity Type', candidate.activityType ?? 'Not supplied'], ['Cardio Intent', candidate.cardioIntent ?? 'Not supplied'],
    ['Cardio format', candidate.cardioFormat ?? 'Not supplied'],
    ['Distance', m?.distance === undefined ? 'Not supplied' : `${m.distance} ${m.distanceUnit}`],
    ['Active duration', m?.activeDurationSeconds === undefined ? 'Not supplied' : readableActivityDuration(m.activeDurationSeconds)],
    ['Elapsed duration', m?.elapsedDurationSeconds === undefined ? 'Not supplied' : readableActivityDuration(m.elapsedDurationSeconds)],
    ['Legacy duration', m?.durationSeconds === undefined ? 'Not supplied' : readableActivityDuration(m.durationSeconds)],
    ['Average HR', m?.avgHrBpm === undefined ? 'Not supplied' : `${m.avgHrBpm} bpm`],
    ['Maximum HR', m?.maxHrBpm === undefined ? 'Not supplied' : `${m.maxHrBpm} bpm`],
    ['Elevation gain', m?.elevationGain === undefined ? 'Not supplied' : `${m.elevationGain} ${m.elevationUnit}`],
    ['Steps', m?.steps === undefined ? 'Not supplied' : `${m.steps} (${m.stepsSource ?? 'source unspecified'})`],
    ['Energy', m?.energyKcal === undefined ? 'Not supplied' : `${m.energyKcal} kcal (estimated)`],
    ['Route', [m?.routeName, m?.routeId].filter(Boolean).join(' / ') || 'Not supplied'],
  ];
  return <>
    <h4>{candidate.title}</h4><p>Activity date: {candidate.activityDate}</p>
    <dl>{fields.filter(([, value], i) => i < 2 || value !== 'Not supplied').map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {!m && <p>No measurements supplied. Duration remains unavailable.</p>}
    {m?.heartRateZones && <p>Heart-rate zones ({m.heartRateZones.source ?? 'source not supplied'}): {m.heartRateZones.zones.map(z => `Zone ${z.zone}: ${readableActivityDuration(z.seconds)}`).join('; ')}</p>}
    <h4>Timestamp evidence</h4>
    {(['start', 'end'] as const).map(key => <p key={key}>Observed {key}: {readableObservedTime(candidate.timestamps?.[key])}</p>)}
    <details><summary>Timestamp diagnostics</summary>
      {evidence?.storageAnchor && <p>Storage anchor (not observed): {new Date(evidence.storageAnchor.epochMilliseconds).toLocaleString()} ({evidence.storageAnchor.timeZone}). This is a storage fallback, not a measured start or duration.</p>}
      <pre>{JSON.stringify(candidate.timestamps ?? {}, null, 2)}</pre>
      {[...new Set(review.diagnostics.filter(d => ['local_timestamp_unresolved', 'synthetic_storage_anchor'].includes(d.code)).map(d => d.message))].map(message => <p key={message}>{message}</p>)}
    </details>
    <h4>Source and provenance</h4>
    <p>{candidate.provenance.source} · {candidate.provenance.method}</p>
    {candidate.identity ? <dl>{[['Provider', candidate.identity.provider], ['Provider workout ID', candidate.identity.providerWorkoutId], ['Identity namespace', candidate.identity.namespace]].filter(([, value]) => value !== undefined).map(([label, value]) => <div key={label}><dt>{label}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{value}</dd></div>)}</dl> : <p>External identity not supplied.</p>}
    {candidate.estimates?.map((estimate, i) => <p key={i}>Estimated {estimate.field === 'heartRateZoneSeconds' ? `HR Zone ${estimate.zone}` : estimate.field}: {estimate.source}. Basis: {estimate.calculationBasis}</p>)}
    {candidate.observations?.map((observation, i) => <p key={i} style={{ whiteSpace: 'pre-wrap' }}>{observation.text}</p>)}
  </>;
}

function DuplicateActivityReview({ id, blocked, message, diagnostics, checked, onChange }: {
  id: string; blocked: boolean; message: string; diagnostics?: string; checked: boolean; onChange: (checked: boolean) => void;
}) {
  const session = useLiveQuery(() => db.sessions.get(id), [id]);
  const evidence = session && canonicalCardioEvidence(session), m = session?.cardioMetrics;
  return <article aria-label="Existing activity duplicate review">
    <h4>{session?.templateName || 'Existing activity'}</h4><p>{message}</p>
    {session && <dl>{[
      ['Activity date', evidence?.activityDate ?? new Date(session.startedAt).toLocaleDateString()],
      ['Observed start', evidence ? readableObservedTime(evidence.observedTimestamps?.start) : 'Not established'],
      ['Activity Type', session.activityType ?? 'Not supplied'], ['Cardio Intent', session.conditioningIntent ?? 'Not supplied'],
      ['Distance', m?.distance === undefined ? 'Not supplied' : `${m.distance} ${m.distanceUnit}`],
      ['Active duration', m?.activeDurationSeconds === undefined ? 'Not supplied' : readableActivityDuration(m.activeDurationSeconds)],
      ['Elapsed duration', m?.elapsedDurationSeconds === undefined ? 'Not supplied' : readableActivityDuration(m.elapsedDurationSeconds)],
      ['Legacy duration', m?.durationSeconds === undefined ? 'Not supplied' : readableActivityDuration(m.durationSeconds)],
      ['Provider', evidence?.identity?.provider ?? m?.provider ?? 'Not supplied'],
      ['Provider workout ID', evidence?.identity?.providerWorkoutId ?? m?.providerWorkoutId ?? 'Not supplied'],
    ].filter(([, value]) => value !== 'Not supplied').map(([label, value]) => <div key={label}><dt>{label}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{value}</dd></div>)}</dl>}
    {session && !session.deletedAt && <Link to={`/session/${id}`}>View existing activity</Link>}
    {!blocked && <label className="check"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />I reviewed possible duplicate activity and confirm this is a separate activity.</label>}
    <details><summary>Duplicate diagnostics</summary><p>Session ID: {id}</p>{diagnostics && <p>{diagnostics}</p>}</details>
  </article>;
}

export default function ImportActivityPage() {
  const nav = useNavigate();
  const catalog = useLiveQuery(async () => ({ exercises: await db.exercises.toArray(), tracks: await db.tracks.toArray() }), []);
  const planning = useLiveQuery(async () => {
    const [plans, occurrences, definitions, revisions, sessions] = await Promise.all([
      db.mesocycles.toArray(), db.mesocycleOccurrences.toArray(), db.mesocycleWorkoutDefinitions.toArray(),
      db.mesocycleRevisions.toArray(), db.sessions.toArray(),
    ]);
    return { plans, occurrences, definitions, revisions, sessions };
  }, []);
  const [text, setText] = useState('');
  const [bindings, setBindings] = useState<V2Binding[]>([]);
  const [mesocycleExerciseChoices, setMesocycleExerciseChoices] = useState<Record<string, string>>({});
  const [selectedMesocycleOccurrenceId, setSelectedMesocycleOccurrenceId] = useState('');
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [aliases, setAliases] = useState<Record<string, boolean>>({});
  const [namespace, setNamespace] = useState('');
  const [estimateInputs, setEstimateInputs] = useState<Record<string, EstimateInput>>({});
  const [prepared, setPrepared] = useState<{ key: string; value: PreparedActivityImport }>();
  const [confirmed, setConfirmed] = useState(false);
  const [duplicateIds, setDuplicateIds] = useState<string[]>([]);
  const [separateExercises, setSeparateExercises] = useState(false);
  const [busy, setBusy] = useState<'preview' | 'import'>();
  const [error, setError] = useState('');
  const [mapmywalkStatus, setMapmywalkStatus] = useState<'unknown' | 'connected' | 'disconnected'>('unknown');
  const [mapmywalkBusy, setMapmywalkBusy] = useState(false);
  const [mapmywalkItems, setMapmywalkItems] = useState<Array<MapMyWalkPreview & { review?: CardioImportReview; selected: boolean }>>([]);
  const [mapmywalkDates, setMapmywalkDates] = useState(() => { const end = new Date(); const start = new Date(end.getTime() - 13 * 86400000); return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) }; });
  const [mapmywalkResult, setMapmywalkResult] = useState('');
  const [refresh, setRefresh] = useState(0);
  const sequence = useRef(0), importing = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const detection = useMemo(() => detectActivityFormat(text), [text]);
  const v2Workout = useMemo(() => {
    if (detection.format !== 'v2' || !V2_ISOLATED_IMPORT_ENABLED || detection.diagnostics.some(d => d.severity === 'error')) return;
    try { return parseIfWorkoutV2(detection.parserText); } catch { return; }
  }, [detection]);
  const estimateFields = useMemo(() => [
    ...(detection.metadata.energy !== undefined ? [{ key: 'energyKcal', label: 'Energy estimate', field: 'energyKcal' as const, required: true }] : []),
    ...(detection.metadata['steps source']?.toLowerCase() === 'estimated' ? [{ key: 'steps', label: 'Steps estimate', field: 'steps' as const, required: true }] : []),
    ...Object.keys(detection.metadata).filter(key => /^hr zone \d+$/.test(key)).map(key => ({ key, label: `${key.toUpperCase()} estimate`, field: 'heartRateZoneSeconds' as const, zone: Number(key.match(/\d+/)![0]), required: false })),
  ], [detection]);
  const estimates: CardioEstimate[] = estimateFields.filter(row => estimateInputs[row.key]?.source || estimateInputs[row.key]?.basis || estimateInputs[row.key]?.enabled).map(row => ({
    field: row.field, ...(row.field === 'heartRateZoneSeconds' ? { zone: row.zone! } : {}), status: 'estimated', source: estimateInputs[row.key]?.source ?? '', calculationBasis: estimateInputs[row.key]?.basis ?? '',
  } as CardioEstimate));
  const options: ActivityImportOptions = {
    ...(v2Workout && bindings.length === v2Workout.exercises.length && bindings.every(b => b.exerciseId && b.trackId) ? { bindings } : {}),
    mesocycleExerciseChoices,
    ...(selectedMesocycleOccurrenceId ? { selectedMesocycleOccurrenceId } : {}),
    selectedExistingByName: Object.fromEntries(Object.entries(selected).filter(([, id]) => id)), rememberAliasByName: aliases,
    ...(detection.format === 'cardio-v1' ? { cardioEvidence: { ...(namespace ? { identityNamespace: namespace } : {}), ...(estimates.length ? { estimates } : {}) } } : {}),
  };
  const key = JSON.stringify([text, bindings, options, catalog, refresh]);
  const latestKey = useRef(key); latestKey.current = key;
  const active = prepared?.key === key ? prepared.value : undefined;
  const preview = active?.preview;

  function invalidate() { sequence.current++; setConfirmed(false); setError(''); }
  function clear() {
    // Invalidate in-flight read-only preparation before clearing every input/decision.
    invalidate(); setPrepared(undefined); setBusy(undefined); setText(''); setBindings([]);
    setMesocycleExerciseChoices({});
    setSelectedMesocycleOccurrenceId('');
    setSelected({}); setAliases({}); setNamespace(''); setEstimateInputs({});
    setDuplicateIds([]); setSeparateExercises(false); setRefresh(0);
  }
  useEffect(() => {
    const version = ++sequence.current;
    setConfirmed(false); setDuplicateIds([]); setSeparateExercises(false); setError(''); setPrepared(undefined);
    if (!text.trim()) { setBusy(undefined); return; }
    setBusy('preview');
    const timer = window.setTimeout(() => {
      void prepareActivityImport(text, options).then(value => {
        if (sequence.current === version && latestKey.current === key) setPrepared({ key, value });
      }).catch(e => { if (sequence.current === version) setError((e as Error).message); })
        .finally(() => { if (sequence.current === version) setBusy(undefined); });
    }, 180);
    return () => { window.clearTimeout(timer); if (sequence.current === version) sequence.current++; };
  }, [key]);
  useEffect(() => { if (error) heading.current?.focus(); }, [error]);
  const duplicates = preview?.kind === 'cardio-v1' ? preview.review.duplicates.map(d => ({
    id: d.sessionId, blocked: ['external_identity', 'identity_conflict', 'deleted_identity'].includes(d.kind),
    text: d.kind === 'deleted_identity' ? 'This activity matches a deleted activity. Review it separately; it cannot be imported again here.'
      : d.kind === 'identity_conflict' ? 'This activity already exists with different measurements. It cannot be imported again or overwritten.'
      : d.kind === 'external_identity' ? 'This activity already exists and cannot be imported again.'
      : d.kind === 'namespace_review' ? 'The provider and workout ID match. Check whether this is a separate activity from a different provider account.'
      : 'This activity has similar recorded measurements on the same date. Review the existing activity before confirming a separate import.',
    diagnostics: `${d.reasons.join(' ')}${d.conflictingFields.length ? ` Conflicting fields: ${d.conflictingFields.join(', ')}` : ''}`,
  })) : preview && (preview.kind === 'v1' || preview.kind === 'legacy') && preview.review.duplicateSessionId ? [{ id: preview.review.duplicateSessionId, blocked: false, text: 'A similar workout already exists. Review it before confirming a separate import.', diagnostics: preview.review.duplicateSessionLabel }] : [];
  const unresolved = preview && (preview.kind === 'v1' || preview.kind === 'legacy') ? preview.review.reviewExerciseNames.filter(name => !selected[name]) : [];
  const decisionsComplete = duplicates.every(d => !d.blocked && duplicateIds.includes(d.id)) && (!unresolved.length || separateExercises);
  const visibleDiagnostics = active?.diagnostics.filter(d => !(preview?.kind === 'cardio-v1' && (
    ['local_timestamp_unresolved', 'synthetic_storage_anchor'].includes(d.code) ||
    (duplicates.length && ['external_identity', 'identity_conflict', 'deleted_identity', 'ambiguous_external_identity'].includes(d.code))
  ))) ?? [];

  async function refreshMapMyWalkStatus() {
    setMapmywalkBusy(true); setMapmywalkResult('');
    try {
      const response = await fetch('/api/mapmywalk/oauth/status', { credentials: 'include', cache: 'no-store' });
      if (response.status === 401 || response.status === 403 || response.redirected) {
        setMapmywalkStatus('disconnected');
        setMapmywalkResult('MapMyWalk authorization is required. Connect or reconnect to check the account.');
        return;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        setMapmywalkResult('Received an unexpected HTML page instead of connection status. Refresh IronForge and try again.');
        return;
      }
      if (!response.ok) {
        setMapmywalkResult(`Connection check failed (HTTP ${response.status}). Try again.`);
        return;
      }
      let body: { connected?: unknown; error?: unknown };
      try { body = await response.json(); }
      catch {
        setMapmywalkResult('Received an unexpected response instead of connection status. Refresh IronForge and try again.');
        return;
      }
      if (body.error === 'unauthorized') {
        setMapmywalkStatus('disconnected');
        setMapmywalkResult('MapMyWalk authorization is required. Connect or reconnect to check the account.');
        return;
      }
      setMapmywalkStatus(body.connected === true ? 'connected' : 'disconnected');
      setMapmywalkResult(body.connected === true ? 'MapMyWalk is connected.' : 'MapMyWalk is not connected.');
    } catch {
      setMapmywalkResult('Could not reach IronForge. Check your network connection and try again.');
    } finally { setMapmywalkBusy(false); }
  }
  async function syncMapMyWalk() {
    setMapmywalkBusy(true); setMapmywalkResult('');
    try {
      const query = new URLSearchParams({ limit: '50' });
      if (mapmywalkDates.start) query.set('start_datetime', `${mapmywalkDates.start}T00:00:00Z`);
      if (mapmywalkDates.end) query.set('end_datetime', `${mapmywalkDates.end}T23:59:59Z`);
      const pages = [];
      let lastOffset = Number(query.get('offset') ?? 0);
      for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
        const response = await fetch(`/api/mapmywalk/activities?${query}`, { credentials: 'include', cache: 'no-store' });
        if (response.status === 401) { setMapmywalkStatus('disconnected'); throw Error('Connect MapMyWalk before syncing.'); }
        if (!response.ok) throw Error('MapMyWalk sync failed.');
        const page = await response.json(); pages.push(page);
        const next = page?._links?.next?.[0]?.href;
        if (!next) break;
        const offset = mapMyWalkNextOffset(next, window.location.origin, lastOffset);
        if (offset === undefined) break;
        lastOffset = offset;
        query.set('offset', String(offset));
      }
      const items = [...new Map(pages.flatMap(page => mapMyWalkPage(page))
        .filter(item => withinMapMyWalkDateRange(item.candidate.activityDate, mapmywalkDates.start, mapmywalkDates.end))
        .map(item => [item.candidate.identity?.providerWorkoutId ?? `${item.candidate.activityDate}:${item.candidate.title}`, item])).values()];
      const reviewed = await Promise.all(items.map(async item => ({ ...item, review: await prepareCardioImport(item.candidate), selected: false })));
      setMapmywalkItems(reviewed); setMapmywalkResult(`Found ${reviewed.length} activities in the selected range. Possible and confirmed duplicates are excluded from selection.`);
      setMapmywalkStatus('connected');
    } catch (e) { setMapmywalkResult((e as Error).message); } finally { setMapmywalkBusy(false); }
  }
  async function importMapMyWalk() {
    setMapmywalkBusy(true); setMapmywalkResult('');
    try {
      const selectedItems = mapmywalkItems.filter(item => item.selected && item.review?.canCommit && item.review.duplicates.length === 0);
      let imported = 0, skipped = mapmywalkItems.filter(item => !item.review?.canCommit || (item.review?.duplicates.length ?? 0) > 0).length;
      for (const item of selectedItems) {
        await commitCardioImport(item.review!, { confirmed: true, reviewId: item.review!.reviewId, revision: item.review!.revision, acknowledgedDuplicateSessionIds: [] });
        imported++;
      }
      setMapmywalkResult(`Imported ${imported} activities. ${skipped} duplicate or invalid activities remain excluded.`);
      if (imported) setMapmywalkItems(rows => rows.map(row => ({ ...row, selected: false })));
    } catch (e) { setMapmywalkResult((e as Error).message); } finally { setMapmywalkBusy(false); }
  }

  async function commit() {
    if (!active?.canCommit || !confirmed || !decisionsComplete || busy || importing.current || prepared?.key !== latestKey.current) return;
    importing.current = true; setBusy('import'); setError('');
    try {
      const result = await commitActivityImport(active, { confirmed: true, preparationId: active.id, acknowledgedDuplicateSessionIds: duplicateIds, acceptPossibleExerciseDuplicates: separateExercises });
      if (!('sessionId' in result)) { nav('/mesocycles'); return; }
      if (preview?.kind === 'v2' && 'prEvaluation' in result) {
        const session = await db.sessions.get(result.sessionId);
        if (!session?.endedAt) throw Error('Imported activity is unavailable. Check History before retrying.');
        const v2Result = result as Awaited<ReturnType<typeof importIfWorkoutV2ForIsolatedTest>>;
        deliverCompletionResult(result.sessionId, { endedAt: session.endedAt, prEvaluation: v2Result.prEvaluation });
        nav(`/complete/${result.sessionId}`);
      } else nav(`/session/${result.sessionId}`);
    } catch (e) {
      // Reviews are single-use, including failures. Leave the paste intact and
      // require fresh preparation; never retry a potentially partial V1 write.
      setPrepared(undefined); setConfirmed(false); setError(`${(e as Error).message} Check History before retrying. Use Prepare again for a fresh review.`);
    } finally { importing.current = false; setBusy(undefined); }
  }

  return <div className="card activity-import" data-testid="import-activity">
    <h2>Import Activity</h2>
    <p className="muted">Paste one confirmed completed workout or cardio activity. Review the detected format and recorded results before saving. Do not import work already logged in Gym.</p>
    <section aria-label="MapMyWalk import" className="card">
      <h3>MapMyWalk</h3>
      <p role="status">Connection: {mapmywalkStatus === 'unknown' ? 'Not checked' : mapmywalkStatus}</p>
      <button type="button" className="btn" onClick={() => void (mapmywalkStatus === 'connected' ? refreshMapMyWalkStatus() : window.location.assign('/api/mapmywalk/oauth/start'))}>{mapmywalkStatus === 'connected' ? 'Reconnect / check connection' : 'Connect MapMyWalk'}</button>
      <button type="button" className="btn" disabled={mapmywalkBusy} onClick={() => void refreshMapMyWalkStatus()}>Check connection</button>
      <label>Start date (default: last 14 days)<input type="date" value={mapmywalkDates.start} onChange={e => setMapmywalkDates(v => ({ ...v, start: e.target.value }))} /></label>
      <label>End date (including today)<input type="date" value={mapmywalkDates.end} onChange={e => setMapmywalkDates(v => ({ ...v, end: e.target.value }))} /></label>
      <button type="button" className="btn primary" disabled={mapmywalkBusy} onClick={() => void syncMapMyWalk()}>Sync MapMyWalk</button>
      {mapmywalkResult && <p role="status">{mapmywalkResult}</p>}
      {mapmywalkItems.length > 0 && <><h4>Activity review</h4><ol>{mapmywalkItems.map((item, index) => {
        const blocked = !item.review?.canCommit || (item.review?.duplicates.length ?? 0) > 0;
        return <li key={`${item.candidate.identity?.providerWorkoutId ?? index}`}><label className="check"><input type="checkbox" disabled={blocked || mapmywalkBusy} checked={item.selected} onChange={e => setMapmywalkItems(rows => rows.map((row, i) => i === index ? { ...row, selected: e.target.checked } : row))} />{item.candidate.title} · {item.candidate.activityDate} {blocked ? '· duplicate or needs review' : ''}</label>{blocked && <p className="muted">{item.review?.diagnostics.map(d => d.message).join(' ')}</p>}</li>;
      })}</ol><button type="button" className="btn primary" disabled={mapmywalkBusy || !mapmywalkItems.some(item => item.selected)} onClick={() => void importMapMyWalk()}>Import selected</button></>}
    </section>
    <ActivityFormattingHelp />
    <details aria-label="Mesocycle formatting assistance"><summary>Mesocycle plan formatting assistance</summary>
      <p className="muted">Use a separate versioned planning document. This plan import creates a draft and never creates completed workouts or changes track defaults.</p>
      <pre style={{ whiteSpace: 'pre-wrap' }}>{mesocycleFormattingInstructions}</pre>
      <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(mesocycleFormattingInstructions)}>Copy mesocycle instructions</button>
    </details>
    <fieldset disabled={busy === 'import'}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><span>Completed activity</span><button type="button" className="btn" onClick={clear}>Clear</button></div>
      <label><textarea aria-label="Completed activity" rows={5} value={text} onChange={e => {
        invalidate(); setBindings([]); setMesocycleExerciseChoices({}); setSelectedMesocycleOccurrenceId(''); setSelected({}); setAliases({}); setNamespace(''); setEstimateInputs({}); setText(e.target.value);
      }} /></label>
      {text.trim() && <p role="status">Detected format: <strong>{detection.format ? formatNames[detection.format] : 'Unrecognized / ambiguous'}</strong>{busy === 'preview' ? ' · Preparing review…' : ''}</p>}
      {detection.format === 'cardio-v1' && <details><summary>Additional cardio source evidence</summary>
        <p className="muted">Only supply confirmed source evidence. Do not guess a provider account, estimate source or calculation basis.</p>
        <label>Provider identity namespace (optional)<input value={namespace} onChange={e => { invalidate(); setNamespace(e.target.value); }} /></label>
        {estimateFields.map(row => <div key={row.key}>
          <h4>{row.label}{row.required ? ' — source and basis required' : ' (only if estimated)'}</h4>
          <label>{row.label} source<input value={estimateInputs[row.key]?.source ?? ''} onChange={e => { invalidate(); setEstimateInputs(values => ({ ...values, [row.key]: { ...values[row.key], basis: values[row.key]?.basis ?? '', source: e.target.value } })); }} /></label>
          <label>{row.label} calculation basis<input value={estimateInputs[row.key]?.basis ?? ''} onChange={e => { invalidate(); setEstimateInputs(values => ({ ...values, [row.key]: { ...values[row.key], source: values[row.key]?.source ?? '', basis: e.target.value } })); }} /></label>
        </div>)}
      </details>}
      {visibleDiagnostics.length ? <div aria-label="Validation feedback">{visibleDiagnostics.map((d, i) => <p key={i} role={d.severity === 'error' ? 'alert' : undefined}>{d.severity === 'error' ? 'Cannot import: ' : 'Review: '}{d.message}{d.line ? ` (line ${d.line})` : ''}</p>)}</div> : null}
      {active?.diagnostics.some(d => d.code === 'v2_unavailable') && <p>Request a supported V1 completed-workout return from your coach. Your pasted text is preserved.</p>}
      {v2Workout && <V2BindingControls workout={v2Workout} catalog={catalog} bindings={bindings} disabled={busy === 'import'} onBind={(index, exerciseId, trackId) => { invalidate(); setBindings(rows => [...rows.filter(b => b.exerciseIndex !== index), { exerciseIndex: index, exerciseId, trackId }]); }} />}
      {preview && <section aria-label="Activity preview">
        <h3>Read-only preview</h3><p className="muted">Nothing has been saved.</p>
        {preview.kind === 'cardio-v1' && <CardioReview review={preview.review} />}
        {preview.kind === 'mesocycle' && <section aria-label="Mesocycle import preview">
          <h3>{preview.document.mesocycle.name}</h3>
          <p>{preview.document.mesocycle.startDate} – {preview.document.mesocycle.endDate} · {preview.document.weeks.length} weeks · Revision {preview.document.mesocycle.revision.number}</p>
          <p><strong>Objective:</strong> {preview.document.mesocycle.objective || 'Not supplied'}</p>
          <p>{preview.document.workoutDefinitions.length} workout definitions · {preview.document.scheduledOccurrences.length} scheduled workouts · {preview.document.workoutDefinitions.reduce((n, row) => n + row.exerciseOccurrences.length, 0)} exercise occurrences</p>
          {preview.duplicate && <p role="alert">This content is already imported.</p>}{preview.conflict && <p role="alert">{preview.conflict}</p>}
          {preview.issues.filter(issue => issue.code === 'ambiguous_exercise' && issue.candidates?.length).map(issue => <label key={issue.path}>Resolve {issue.message}<select aria-label={`Resolve exercise occurrence ${issue.path}`} value={mesocycleExerciseChoices[issue.path!] ?? ''} onChange={event => { invalidate(); setMesocycleExerciseChoices(current => ({ ...current, [issue.path!]: event.target.value })); }}><option value="">Choose canonical exercise</option>{issue.candidates!.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.id}</option>)}</select></label>)}
          {preview.document.weeks.map(week => <article key={week.number} className="card">
            <h4>Week {week.number}{week.type === 'recovery' ? ' · Recovery' : ''}</h4><p>{week.startDate} – {week.endDate}</p>
            {preview.document.scheduledOccurrences.filter(row => row.weekNumber === week.number).sort((a,b) => a.date.localeCompare(b.date) || a.orderIndex-b.orderIndex).map(row => {
              const def = preview.document.workoutDefinitions.find(item => item.id === row.workoutDefinitionId)!;
              return <div key={row.id}><strong>{row.date} · {def.name}</strong><ol>{def.exerciseOccurrences.slice().sort((a,b) => a.orderIndex-b.orderIndex).map(item => {
                const resolved = preview.resolvedPrescriptions.find(value => value?.scheduledOccurrenceId === row.id && value.exerciseOccurrenceId === item.id);
                const exerciseName = catalog?.exercises.find(exercise => exercise.id === item.exerciseId)?.name ?? item.exerciseName ?? 'Unresolved exercise';
                const trackName = catalog?.tracks.find(track => track.id === item.trackId)?.displayName ?? 'Unresolved track';
                return <li key={item.id}>{exerciseName} · {trackName} · {item.selection ?? 'required'}{item.notes ? ` · ${item.notes}` : ''}{resolved && <div className="muted">Effective targets: {Object.entries(resolved.prescription).filter(([key]) => key !== 'issues').map(([key,value]) => { const row = value as any; return `${key}: ${row.status === 'value' ? `${typeof row.value === 'object' ? `${row.value.value} ${row.value.unit}` : row.value} (${row.source})` : row.status};` }).join(' · ')}</div>}</li>;
              })}</ol></div>;
            })}
          </article>)}
          {preview.document.mesocycle.programmingNotes?.map((note,index) => <p key={index}>{note}</p>)}
          <p className="muted">Preview is read-only. Import creates a draft. Exercise identities and track defaults are not modified.</p>
        </section>}
        {preview.kind === 'v2' && preview.bound && <V2WorkoutReview active={preview.bound} catalog={catalog} />}
        {preview.kind === 'v2' && <section aria-label="Planned workout association">
          <h4>Planned mesocycle workout (optional)</h4>
          <p className="muted">Choose an occurrence only when this completed return belongs to it. This records a retrospective comparison against that exact revision; it does not mean the prescription was frozen before execution or create session adjustments. Leave unassigned if unsure.</p>
          <label>Associate with planned occurrence<select aria-label="Planned occurrence association (optional)" value={selectedMesocycleOccurrenceId} onChange={event => { invalidate(); setSelectedMesocycleOccurrenceId(event.target.value); }}>
            <option value="">Leave workout unassigned</option>
            {(planning?.occurrences ?? []).filter(row => ['scheduled', 'retired', 'started', 'completed', 'skipped'].includes(row.status)).sort((a,b) => a.date.localeCompare(b.date) || a.orderIndex-b.orderIndex).map(row => {
              const plan = planning?.plans.find(item => item.id === row.mesocycleId), revision = planning?.revisions.find(item => item.id === row.revisionId), definition = planning?.definitions.find(item => item.id === row.workoutDefinitionId);
              const unavailable = !!row.sessionId || !['scheduled', 'retired'].includes(row.status) || plan?.status === 'draft';
              const pending = row.sessionId ? planning?.sessions.find(item => item.id === row.sessionId && !item.endedAt) : undefined;
              return <option key={row.id} value={row.id} disabled={unavailable}>{row.date} · {plan?.name ?? 'Mesocycle'} · W{row.weekNumber} · {definition?.name ?? 'Workout'} · revision {revision?.revisionNumber ?? 'unknown'}{pending ? ' · already in progress in Gym' : plan?.status === 'draft' ? ' · draft schedule' : row.sessionId ? ' · already linked' : unavailable ? ` · ${row.status}` : ''}</option>;
            })}
          </select></label>
          {!!planning?.occurrences.some(row => row.status === 'started' && row.sessionId) && <p className="muted">A workout already in progress in Gym cannot be linked to a second imported session. If this return is the same work already recorded in Gym, do not import it.</p>}
        </section>}
        {(preview.kind === 'v1' || preview.kind === 'legacy') && <>
          <h4>{preview.parsed.programDay}</h4><p>{preview.parsed.date} · {preview.review.setCount} completed sets</p>
          <p className="muted">V1 / legacy compatibility: catalog, workout and PR writes are separate. A failure may leave a partial import. Check History before retrying. Existing time and duration fallbacks are retained.</p>
          <p>New exercises: {preview.review.newExerciseNames.join(', ') || 'None'} · New tracks: {preview.review.wouldAddTracks}</p>
          {preview.parsed.exercises.map((exercise, index) => <div key={index}><h4>{exercise.exercise}</h4>{exercise.sets.map((set, i) => <p key={i}>{formatParsedSetPreview(set)}</p>)}</div>)}
          {preview.parsed.cardioMetrics && <details><summary>Supplied cardio metadata</summary><pre>{JSON.stringify(preview.parsed.cardioMetrics, null, 2)}</pre></details>}
          {preview.parsed.sessionNotes && <p style={{ whiteSpace: 'pre-wrap' }}>{preview.parsed.sessionNotes}</p>}
          {preview.review.duplicateReviews.map(review => <div key={review.exerciseName}>
            <h4>Possible exercise duplicate: {review.exerciseName}</h4>
            {review.candidates.map(candidate => <p key={candidate.exerciseId}>{candidate.name} · {candidate.confidence} confidence · {candidate.reason} · {candidate.evidence.setCount} sets / {candidate.evidence.trackCount} tracks</p>)}
            <label>Existing exercise for {review.exerciseName}<select value={selected[review.exerciseName] ?? ''} onChange={e => { invalidate(); setSelected(rows => ({ ...rows, [review.exerciseName]: e.target.value })); setAliases(rows => ({ ...rows, [review.exerciseName]: false })); }}>
              <option value="">Create separate exercise after review</option>
              {catalog?.exercises.filter(e => !e.archivedAt && !e.mergedIntoExerciseId).map(e => <option key={e.id} value={e.id}>{e.name} · {e.id}</option>)}
            </select></label>
            {selected[review.exerciseName] && <label className="check"><input type="checkbox" checked={!!aliases[review.exerciseName]} onChange={e => { invalidate(); setAliases(rows => ({ ...rows, [review.exerciseName]: e.target.checked })); }} />Remember this name as an alias</label>}
          </div>)}
          {!!unresolved.length && <label className="check"><input type="checkbox" checked={separateExercises} onChange={e => { setConfirmed(false); setSeparateExercises(e.target.checked); }} />I reviewed possible exercise matches and want separate exercises for unresolved names.</label>}
        </>}
        {!!duplicates.length && <div><h4>Duplicate review</h4>{duplicates.map(d => <DuplicateActivityReview key={d.id} id={d.id} blocked={duplicates.some(row => row.blocked)} message={d.text} diagnostics={d.diagnostics} checked={duplicateIds.includes(d.id)} onChange={checked => { setConfirmed(false); setDuplicateIds(ids => checked ? [...ids, d.id] : ids.filter(id => id !== d.id)); }} />)}</div>}
        {active?.canCommit && <><label className="check"><input type="checkbox" checked={confirmed} disabled={!decisionsComplete || !!busy} onChange={e => setConfirmed(e.target.checked)} />{preview?.kind === 'mesocycle' ? 'I confirm the reviewed plan, calendar, exercise bindings and prescriptions.' : selectedMesocycleOccurrenceId ? 'I confirm the completed workout and explicitly associate it with the selected mesocycle revision.' : 'I confirm the detected format, bindings where required, and completed activity preview.'}</label>
          <button className="btn primary" disabled={!confirmed || !decisionsComplete || !!busy} onClick={() => void commit()}>{busy === 'import' ? 'Importing…' : preview?.kind === 'mesocycle' ? 'Import draft mesocycle' : 'Import activity'}</button></>}
      </section>}
      {text.trim() && <button className="btn" disabled={!!busy} onClick={() => { invalidate(); setRefresh(value => value + 1); }}>Prepare again</button>}
    </fieldset>
    {error && <div role="alert"><h3 ref={heading} tabIndex={-1}>Import not completed</h3><p>{error}</p></div>}
  </div>;
}
