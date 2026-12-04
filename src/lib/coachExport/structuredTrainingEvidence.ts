import type { TrainingIntentRecords } from '../../domain/sets/persistedTrainingIntent';
import { canonicalTrainingExerciseId } from '../../domain/sets/persistedTrainingIntent';
import { resolveCanonicalPerformedTrainingContext } from '../../domain/sets/canonicalPerformedTrainingContext';
import { decideTrainingEligibility } from '../../domain/sets/techniqueTrainingContract';
import { hasStructuredStrengthIntent, resolveStrengthSignalIntentEligibility } from '../../domain/strength/strengthSignalIntentEligibility';
import { strengthComparisonGroup } from '../../domain/strength/comparableTrainingContext';
import { resolvePRCandidate, ordinaryPRAwardCompatibility } from '../../domain/sets/personalRecordEligibility';
import { buildTrainingExposureEventSource } from '../../domain/training/trainingExposureContext';
import type { TrainingExposureEvidence } from '../../domain/training/trainingExposureEvidence';
import { V2_ISOLATED_IMPORT_ENABLED } from '../../domain/import/isolatedStructuredTrainingCapability';
import { v2LoadMeaning } from '../../domain/import/ifWorkoutV2Measurements';
import type { RecentSessionNoteEvidence } from '../../domain/coaching/recentSessionNotes';
import type { SetEntry } from '../../db';

type Source = TrainingIntentRecords & { asOf: number };
const retained = ['week_to_date', 'previous_complete_week', 'rolling_14_days', 'rolling_28_days', 'rolling_90_days'] as const;
const measured = ['weight', 'reps', 'seconds', 'distance', 'distanceUnit', 'rir', 'setType'] as const;

/** Factual export adapter only. No eligibility, metric, identity or intent rule is
 * implemented here. All decisions come from the existing canonical consumers. */
export function buildStructuredTrainingEvidence(source: Source, exposure: TrainingExposureEvidence, notes: readonly RecentSessionNoteEvidence[]) {
  if (!V2_ISOLATED_IMPORT_ENABLED) return undefined;
  const sessions = new Map(source.sessions.filter(s => !s.deletedAt && Number.isFinite(s.endedAt) && Number(s.endedAt) <= source.asOf).map(s => [s.id, s]));
  const periods = retained.flatMap(kind => [exposure.comparisons.windows[kind].current, exposure.comparisons.windows[kind].previous]).filter(p => p !== null);
  const candidates = source.sets.filter(set => {
    if (set.deletedAt || !sessions.has(set.sessionId) || !hasStructuredStrengthIntent(set, source.sessionItems)) return false;
    const at = Number(set.completedAt ?? sessions.get(set.sessionId)!.endedAt);
    return Number.isFinite(at) && periods.some(p => at >= p.boundary.startAt && (p.boundary.endExclusive ? at < p.boundary.endAt : at <= p.boundary.endAt));
  }).sort((a,b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  if (!candidates.length) return undefined; // Legacy-only evidence and frozen view models stay literally unchanged.
  const events = new Map(buildTrainingExposureEventSource(source).events.map(event => [event.setId,event]));
  const tracks = new Map(source.tracks.map(t => [t.id,t]));
  const rows = candidates.map(set => {
    const session = sessions.get(set.sessionId)!;
    const track = tracks.get(set.trackId);
    let exerciseId: string | undefined;
    try { if (track) exerciseId = canonicalTrainingExerciseId(track,source.exercises); } catch { /* Report unresolved facts, never repair identity. */ }
    const exercise = source.exercises.find(e => e.id === exerciseId);
    const context = track ? resolveCanonicalPerformedTrainingContext({set,track,exerciseId:exerciseId ?? '',sessionItems:source.sessionItems}) : undefined;
    const decision = context ? decideTrainingEligibility(context.resolution) : undefined;
    const pr = track ? resolvePRCandidate({set,track,exercises:source.exercises,sessionItems:source.sessionItems}) : undefined;
    const snapshot = set.trainingIntent?.snapshot;
    const event = events.get(set.id);
    const loadMeaning = exercise ? v2LoadMeaning({fields:set},exercise) : 'unresolved';
    const strength = track && exercise ? resolveStrengthSignalIntentEligibility({set,track,exercise,exercises:source.exercises,sessionItems:source.sessionItems}) : undefined;
    return {
      setId:set.id,
      session:{id:session.id,name:session.templateName ?? null,startedAt:session.startedAt,endedAt:session.endedAt,endedAtIso:new Date(Number(session.endedAt)).toJSON()},
      identity:{trackId:set.trackId,sourceExerciseId:track?.exerciseId ?? null,canonicalExerciseId:exerciseId ?? null,exerciseName:exercise?.name ?? null,trackingMode:track?.trackingMode ?? null,metricMode:exercise?.metricMode ?? null},
      completedAt:set.completedAt ?? null,
      measurement:Object.fromEntries(measured.filter(key => set[key] !== undefined).map(key => [key,set[key]])) as Pick<SetEntry, typeof measured[number]>,
      loadMeaning,
      // Human observations are transmitted once through the existing 21-day raw
      // observation architecture. Never expand that scope or re-interpret prose.
      rawObservationRefs:notes.filter(n => n.setId === set.id || (n.sourceKind === 'session_note' && n.sessionId === set.sessionId)).map(n => n.evidenceId),
      provenance:{occurrenceId:set.trainingIntent?.occurrenceId ?? null,createdAt:set.createdAt,snapshot:snapshot ? {capturedAt:snapshot.capturedAt ?? null,operation:snapshot.operation ?? null,exerciseId:snapshot.context?.exerciseId ?? null,setType:snapshot.context?.set?.setType ?? null,track:snapshot.context?.track ?? null,performedExercise:snapshot.context?.performedExercise ?? null,setOverride:snapshot.context?.setOverride ?? null} : null},
      context:context ? {source:context.source,state:context.resolution.state,objective:context.resolution.objective,exposure:context.resolution.exposure ?? null,executionStandard:context.resolution.executionStandard,provenance:context.resolution.provenance,issues:context.resolution.issues} : null,
      eligibility:{
        intent:decision ? {qualifyingExposure:decision.qualifyingExposure,ordinaryStrengthComparison:decision.standardStrengthComparison,reasons:decision.reasons} : null,
        exposureEvent:event ? {kind:event.kind,at:event.at,canonicalExerciseId:event.canonicalExerciseId ?? null} : null,
        strengthSignalMeasurementCandidate:strength ? {eligible:strength.eligible,reasons:strength.reasons} : {eligible:false,reasons:['unresolved_track_or_exercise']},
        comparisonGroup:exerciseId && context?.source === 'structured' ? strengthComparisonGroup({exerciseId,structured:true,executionStandard:context.resolution.executionStandard}) : null,
        prCandidate:pr ? {eligible:pr.eligible,reasons:pr.reasons} : {eligible:false,reasons:['missing_track']},
        prCohortSupport:pr ? ordinaryPRAwardCompatibility(pr,[]) : {compatible:false,reasons:['missing_track']},
      },
    };
  });
  return structuredClone({version:'structured_training_v1' as const,scope:'daily_5_windows_current_and_previous' as const,generatedAt:source.asOf,rows});
}
export type StructuredTrainingEvidence = NonNullable<ReturnType<typeof buildStructuredTrainingEvidence>>;
