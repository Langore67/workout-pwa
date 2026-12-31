import type { Exercise, MesocycleOccurrence, MesocycleRevision, Session, SessionItem, SetEntry, Track } from '../../db';
import { resolveCanonicalPerformedTrainingContext } from '../sets/canonicalPerformedTrainingContext';
import { canonicalTrainingExerciseId } from '../sets/persistedTrainingIntent';
import { resolveStrengthSignalIntentEligibility } from '../strength/strengthSignalIntentEligibility';
import { comparableTrainingCandidate } from '../strength/comparableTrainingContext';
import { resolvePRCandidate } from '../sets/personalRecordEligibility';
import { buildTrainingExposureEventSource } from './trainingExposureContext';
import { buildTrainingExposureEvidence } from './trainingExposureEvidence';
import { buildStructuredTrainingEvidence } from '../../lib/coachExport/structuredTrainingEvidence';
import { V2_ISOLATED_IMPORT_ENABLED } from '../import/isolatedStructuredTrainingCapability';
import { resolvePerformedSetIntent } from '../sets/performedSetIntent';

export type EvidenceDisposition = 'eligible' | 'aggregate_only' | 'excluded' | 'not_evaluated' | 'unresolved';
export type SetEvidenceReconciliation = {
  sessionId: string; sessionDate: number | null; setId: string; exerciseId: string | null; exerciseName: string;
  trackId: string; trackName: string; side: 'left' | 'right' | 'unilateral_identity' | 'unspecified'; setType: string;
  measurement: Record<string, unknown>; measurementAssessment: { state: 'not_evaluated'; metricMode: string | null; reason: string }; intent: { source: string; objective: string | null; exposure: string | null; provenance: unknown; issues: string[] };
  occurrence: { id: string | null; exerciseOccurrenceId: string | null; sessionItemId: string | null; revisionId: string | null; state: 'linked' | 'missing' | 'ambiguous' | 'invalid' };
  timestamp: { storedCreatedAt: number | null; storedCompletedAt: number | null; sessionEndedAt: number | null; consumerEffectiveAt: number | null; effectiveTimeBasis: 'set_completedAt' | 'session_endedAt_fallback' | 'unavailable'; provenance: 'inherited_from_session' | 'unknown' | 'unavailable'; limitation: string };
  eligibility: { trainingExposure: EvidenceDisposition; structuredEvidence: EvidenceDisposition; strengthSignal: EvidenceDisposition; comparableStrength: EvidenceDisposition; personalRecord: EvidenceDisposition; finalDailyExport: EvidenceDisposition };
  reasons: Record<string, string[]>;
};
export type TrainingEvidenceReconciliation = {
  version: 'training_evidence_reconciliation_v1'; scope: { sessionId: string; sessionDate: number | null; asOf: number; population: 'all persisted set rows for selected session' };
  counts: { persistedSets: number; warmups: number; workingSets: number; otherSetClassifications: number; trainingExposureQualifyingSets: number; structuredEvidenceRows: number; comparableStrengthQualifyingSets: number; unresolvedOrAmbiguousEvidence: number };
  rows: SetEvidenceReconciliation[];
  limitations: string[];
};

const measurementKeys = ['weight', 'reps', 'seconds', 'distance', 'distanceUnit', 'rir'] as const;
const hasStructured = (set: SetEntry, items: readonly SessionItem[]) => set.trainingIntent !== undefined || items.some(i => i.sessionId === set.sessionId && i.trackId === set.trackId && i.trainingIntent !== undefined);

/** Read-only projection over persisted rows and existing consumer contracts. It does not write or infer intent. */
export function reconcileTrainingEvidenceForSession(args: {
  session: Session; sets: readonly SetEntry[]; tracks: readonly Track[]; exercises: readonly Exercise[];
  sessionItems: readonly SessionItem[]; occurrences?: readonly MesocycleOccurrence[]; revisions?: readonly MesocycleRevision[]; asOf: number;
}): TrainingEvidenceReconciliation {
  const { session } = args;
  const selected = args.sets.filter(s => s.sessionId === session.id).slice().sort((a,b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const tracks = new Map(args.tracks.map(t => [t.id, t]));
  const exercises = new Map(args.exercises.map(e => [e.id, e]));
  const exposureSource = buildTrainingExposureEventSource({ sessions: [session], sets: selected, tracks: args.tracks, exercises: args.exercises, sessionItems: args.sessionItems, asOf: args.asOf });
  const exposureEvidence = buildTrainingExposureEvidence({ sessions: [session], sets: selected, tracks: args.tracks, exercises: args.exercises, sessionItems: args.sessionItems, asOf: args.asOf });
  const structured = buildStructuredTrainingEvidence({ sessions: [session], sets: selected, tracks: args.tracks, exercises: args.exercises, sessionItems: args.sessionItems, asOf: args.asOf }, exposureEvidence, []);
  const structuredIds = new Set(structured?.rows.map(row => row.setId) ?? []);
  const retainedWindows = ['week_to_date', 'previous_complete_week', 'rolling_14_days', 'rolling_28_days', 'rolling_90_days'] as const;
  const inDailyExposureScope = (at: number) => retainedWindows.some(key => {
    const window = exposureEvidence.comparisons.windows[key];
    return [window.current, window.previous].some(period => !!period && at >= period.boundary.startAt && (period.boundary.endExclusive ? at < period.boundary.endAt : at <= period.boundary.endAt));
  });
  const occurrencesById = new Map((args.occurrences ?? []).map(o => [o.id, o]));
  const revisionsById = new Map((args.revisions ?? []).map(r => [r.id, r]));
  const rows = selected.map(set => {
    const track = tracks.get(set.trackId);
    let exercise: Exercise | undefined;
    if (track) {
      try { exercise = exercises.get(canonicalTrainingExerciseId(track, args.exercises)); }
      catch { exercise = undefined; }
    }
    const items = args.sessionItems.filter(i => i.sessionId === set.sessionId && i.trackId === set.trackId);
    const structuredPresent = hasStructured(set, args.sessionItems);
    const context = track && exercise ? resolveCanonicalPerformedTrainingContext({ set, track, exerciseId: exercise.id, sessionItems: args.sessionItems }) : undefined;
    const event = exposureSource.events.find(e => e.setId === set.id);
    const strength = track && exercise ? resolveStrengthSignalIntentEligibility({ set, track, exercise, sessionItems: args.sessionItems, exercises: args.exercises }) : undefined;
    const comparison = track && exercise ? comparableTrainingCandidate({ set, track, exerciseId: exercise.id, exercises: args.exercises, sessionItems: args.sessionItems }, candidate => resolvePerformedSetIntent(candidate, track) === 'working' && Number.isFinite(candidate.completedAt) && !candidate.deletedAt) : undefined;
    const pr = track ? resolvePRCandidate({ set, track, exercises: args.exercises, sessionItems: args.sessionItems }) : undefined;
    const occurrenceId = session.plannedOccurrenceId;
    const matchingOccurrence = occurrenceId ? occurrencesById.get(occurrenceId) : undefined;
    const matchingRevision = matchingOccurrence ? revisionsById.get(matchingOccurrence.revisionId) : undefined;
    const intentOccurrenceState = context?.source === 'invalid_structured' ? 'invalid' : null;
    const itemReferenceId = set.sessionItemId ?? set.trainingIntent?.occurrenceId;
    const matchingItem = itemReferenceId ? args.sessionItems.find(i => i.id === itemReferenceId && i.sessionId === session.id) : items.length === 1 ? items[0] : undefined;
    const occurrenceState: TrainingEvidenceReconciliation['rows'][number]['occurrence']['state'] = intentOccurrenceState
      ?? (occurrenceId ? (matchingOccurrence && (!args.revisions || matchingRevision) ? 'linked' : 'invalid')
        : !itemReferenceId && items.filter(i => i.plannedExerciseOccurrenceId).length > 1 ? 'ambiguous' : 'missing');
    const warmup = set.setType === 'warmup';
    const meaningfulReasons: Record<string, string[]> = {
      trainingExposure: event ? event.kind === 'control' ? ['control_exposure_counted_separately_from_qualifying_total'] : ['included_by_existing_training_exposure_event_source'] : [set.deletedAt ? 'deleted_set' : warmup ? 'warmup_existing_exclusion' : structuredPresent && context?.source === 'invalid_structured' ? 'invalid_structured_context' : !session.endedAt || session.endedAt > args.asOf ? 'session_not_completed_as_of' : !track ? 'missing_track' : 'existing_event_source_gate'],
      structuredEvidence: structuredIds.has(set.id) ? ['included_by_existing_daily_structured_evidence_projection'] : [!structuredPresent ? 'legacy_without_structured_intent' : !V2_ISOLATED_IMPORT_ENABLED ? 'structured_feature_gated' : set.deletedAt ? 'deleted_set' : context?.source === 'invalid_structured' ? 'invalid_structured_context' : !session.endedAt || session.endedAt > args.asOf ? 'session_not_completed_as_of' : 'outside_daily_retained_windows'],
      strengthSignal: strength?.eligible ? [] : (strength?.reasons ?? ['unresolved_track_or_exercise']),
      comparableStrength: comparison?.eligible ? ['eligible_candidate; aggregation_and_cohort_ranking_not_evaluated'] : [comparison ? (comparison.context?.source === 'invalid_structured' ? 'invalid_or_ambiguous_structured_context' : 'existing_comparable_candidate_gate') : 'unresolved_track_or_exercise'],
      personalRecord: pr?.reasons ?? ['not_evaluated'],
      finalDailyExport: structuredIds.has(set.id) ? ['structured_row_available_to_daily_export_formatter'] : event && inDailyExposureScope(event.at) ? ['included_in_daily_training_exposure_aggregate_only'] : ['outside_daily_export_reporting_windows_or_scope'],
    };
    const disposition = (eligible: boolean | undefined, unknown = false): EvidenceDisposition => eligible ? 'eligible' : unknown ? 'unresolved' : 'excluded';
    const provenance = context?.resolution.provenance;
    const row: SetEvidenceReconciliation = {
      sessionId: session.id, sessionDate: Number.isFinite(session.endedAt) ? Number(session.endedAt) : null, setId: set.id,
      exerciseId: exercise?.id ?? null, exerciseName: exercise?.name ?? 'Unresolved exercise', trackId: set.trackId, trackName: track?.displayName ?? 'Unresolved track',
      side: explicitSide(exercise?.name), setType: String(set.setType ?? 'unknown'),
      measurement: Object.fromEntries(measurementKeys.filter(key => set[key] !== undefined).map(key => [key, set[key]])),
      measurementAssessment: { state: 'not_evaluated', metricMode: exercise?.metricMode ?? null, reason: 'This reconciliation reports persisted fields and reused consumer gates; it does not invent a general metric-payload compatibility rule.' },
      intent: { source: context?.source ?? 'unavailable', objective: context?.resolution.objective ?? null, exposure: context?.resolution.exposure ?? null, provenance: provenance ?? null, issues: context?.resolution.issues.map(issue => issue.code) ?? ['missing_track_or_exercise'] },
      occurrence: { id: occurrenceId ?? null, exerciseOccurrenceId: matchingItem?.plannedExerciseOccurrenceId ?? null, sessionItemId: matchingItem?.id ?? set.sessionItemId ?? null, revisionId: matchingOccurrence?.revisionId ?? session.mesocycleRevisionId ?? null, state: occurrenceState },
      timestamp: {
        storedCreatedAt: Number.isFinite(set.createdAt) ? Number(set.createdAt) : null,
        storedCompletedAt: Number.isFinite(set.completedAt) ? Number(set.completedAt) : null,
        sessionEndedAt: Number.isFinite(session.endedAt) ? Number(session.endedAt) : null,
        consumerEffectiveAt: Number.isFinite(set.completedAt) ? Number(set.completedAt) : Number.isFinite(session.endedAt) ? Number(session.endedAt) : null,
        effectiveTimeBasis: Number.isFinite(set.completedAt) ? 'set_completedAt' : Number.isFinite(session.endedAt) ? 'session_endedAt_fallback' : 'unavailable',
        provenance: Number.isFinite(set.completedAt) ? 'unknown' : Number.isFinite(session.endedAt) ? 'inherited_from_session' : 'unavailable',
        limitation: 'The persisted contract does not retain source-level timestamp provenance; set completedAt is not asserted to be physical execution time, and session fallback means only that a consumer uses session evidence.',
      },
      eligibility: {
        trainingExposure: disposition(event !== undefined && event.kind !== 'control', !warmup && !!structuredPresent && context?.source !== 'structured'),
        structuredEvidence: disposition(structuredIds.has(set.id), !!structuredPresent && context?.source === 'invalid_structured'),
        strengthSignal: disposition(strength?.eligible, !!structuredPresent && strength?.context?.source !== 'structured'),
        comparableStrength: disposition(comparison?.eligible, !!structuredPresent && comparison?.context?.source !== 'structured'),
        personalRecord: disposition(pr?.eligible, !!structuredPresent && pr?.context?.source !== 'structured'),
        finalDailyExport: structuredIds.has(set.id) ? 'eligible' : event && inDailyExposureScope(event.at) ? 'aggregate_only' : 'excluded',
      }, reasons: meaningfulReasons,
    };
    return row;
  });
  const unresolved = rows.filter(r => r.occurrence.state === 'ambiguous' || r.occurrence.state === 'invalid' || r.intent.source === 'invalid_structured' || r.exerciseId === null || r.trackName === 'Unresolved track').length;
  return {
    version: 'training_evidence_reconciliation_v1', scope: { sessionId: session.id, sessionDate: Number.isFinite(session.endedAt) ? Number(session.endedAt) : null, asOf: args.asOf, population: 'all persisted set rows for selected session' },
    counts: { persistedSets: rows.length, warmups: rows.filter(r => r.setType === 'warmup').length, workingSets: rows.filter(r => r.setType === 'working').length, otherSetClassifications: rows.filter(r => !['warmup','working'].includes(r.setType)).length, trainingExposureQualifyingSets: rows.filter(r => r.eligibility.trainingExposure === 'eligible').length, structuredEvidenceRows: structuredIds.size, comparableStrengthQualifyingSets: rows.filter(r => r.eligibility.comparableStrength === 'eligible').length, unresolvedOrAmbiguousEvidence: unresolved },
    rows, limitations: ['Eligibility is not a claim that a set contributed to a ranked or aggregated metric.', 'PR eligibility is a candidate decision; award/cohort compatibility and historical comparison are separate.', 'Training Exposure totals are the selected session population, not the daily report windows.', 'No records are written or repaired.'],
  };
}

/** Side is reported only when the canonical identity names it explicitly. */
function explicitSide(name?: string): SetEvidenceReconciliation['side'] {
  if (!name) return 'unspecified';
  if (/(^|\W)left($|\W)/i.test(name)) return 'left';
  if (/(^|\W)right($|\W)/i.test(name)) return 'right';
  if (/(^|\W)unilateral($|\W)/i.test(name)) return 'unilateral_identity';
  return 'unspecified';
}
