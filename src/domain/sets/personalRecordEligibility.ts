import type { Exercise, SessionItem, SetEntry, Track } from '../../db';
import { isStrengthTrackType } from '../trackingMode';
import { canonicalTrainingExerciseId } from './persistedTrainingIntent';
import { resolveCanonicalPerformedTrainingContext, type CanonicalPerformedTrainingContext } from './canonicalPerformedTrainingContext';
import { hasStructuredStrengthIntent } from '../strength/strengthSignalIntentEligibility';
import { strengthComparisonCompatibility, type StrengthComparisonIdentity } from '../strength/comparableTrainingContext';
import { isExplicitlyAssistedBodyweightExerciseName } from '../../strength/Strength';

export type PRCandidateDecision = {
  setId: string; trackId: string; structured: boolean; eligible: boolean;
  reasons: string[]; identity?: StrengthComparisonIdentity; context?: CanonicalPerformedTrainingContext;
};

/** Original PR-specific gates, deliberately distinct from Strength Signal.
 * Metadata-free completion, note, role and payload behavior remains unchanged. */
export function legacyPRCandidate(set: SetEntry, track: Pick<Track, 'trackingMode'> & { trackType: unknown }): boolean {
  return set.setType === 'working' && typeof set.weight === 'number' && typeof set.reps === 'number'
    && isStrengthTrackType(track.trackType) && track.trackingMode === 'weightedReps';
}

/** Prospective PR consumer policy. Intent meaning belongs exclusively to D.1/B;
 * PR metric calculation and existing-record comparison stay in prs.ts. */
export function resolvePRCandidate(args: {
  set: SetEntry; track: Track; exercises: readonly Exercise[]; sessionItems: readonly SessionItem[];
}): PRCandidateDecision {
  const { set, track } = args;
  const structured = hasStructuredStrengthIntent(set, args.sessionItems);
  const result: PRCandidateDecision = { setId: set.id, trackId: set.trackId, structured, eligible: false, reasons: [] };
  if (!structured) return { ...result, eligible: legacyPRCandidate(set, track), reasons: ['legacy_pr_rules'] };
  let exerciseId: string;
  try { exerciseId = canonicalTrainingExerciseId(track, args.exercises); }
  catch { return { ...result, reasons: ['unresolved_canonical_exercise'] }; }
  const context = resolveCanonicalPerformedTrainingContext({ ...args, exerciseId });
  result.context = context;
  result.identity = { exerciseId, structured: true, executionStandard: context.resolution.executionStandard };
  const exclude = (reason: string) => ({ ...result, reasons: [reason] });
  if (context.source !== 'structured') return exclude('invalid_structured_context');
  if (!Number.isFinite(set.completedAt) || Number(set.completedAt) <= 0 || set.deletedAt) return exclude('incomplete_or_deleted');
  const r = context.resolution;
  if (r.state !== 'resolved' && r.state !== 'legacy') return exclude('invalid_effective_classification');
  // No new drop/failure or test policy: this engine only supports stored working.
  if (r.setType !== 'working' || set.setType !== 'working') return exclude('existing_pr_set_type_gate');
  if (r.objective === 'technique_development') return exclude('technique_not_ordinary_pr');
  if (r.exposure !== 'productive' && !(r.state === 'legacy' && !r.exposure)) return exclude('nonproductive_not_ordinary_pr');
  if (r.objective === 'unspecified' && r.legacy.intent !== 'working') return exclude('unspecified_legacy_intent_exclusion');
  if (!legacyPRCandidate(set, { ...track, ...set.trainingIntent?.snapshot?.context.track })) return exclude('existing_pr_track_or_metric_gate');
  if (!Number.isFinite(set.weight) || Number(set.weight) < 0 || !Number.isFinite(set.reps) || Number(set.reps) <= 0) return exclude('unsupported_structured_pr_measurement');
  const exercise = args.exercises.find(exercise => exercise.id === exerciseId);
  if (isExplicitlyAssistedBodyweightExerciseName(exercise?.name ?? '')) return exclude('assisted_pr_metric_policy_unresolved');
  return { ...result, eligible: true, reasons: ['ordinary_pr_candidate'] };
}

/** The current trackPrs schema cannot retain a cohort on a newly awarded record.
 * Even a same-cohort observation cannot initialize a cohort-specific registry. */
export function ordinaryPRAwardCompatibility(candidate: PRCandidateDecision, sources: readonly PRCandidateDecision[]): { compatible: boolean; reasons: string[] } {
  if (!candidate.structured) return { compatible: true, reasons: ['legacy_pr_comparison'] };
  if (!candidate.eligible || !candidate.identity) return { compatible: false, reasons: candidate.reasons };
  if (candidate.identity.executionStandard.kind === 'cohort') return { compatible: false, reasons: ['track_pr_cannot_preserve_execution_cohort'] };
  for (const source of sources) {
    if (source.structured && (!source.eligible || !source.identity)) return { compatible: false, reasons: ['pr_source_requires_historical_reconciliation'] };
    const identity: StrengthComparisonIdentity = source.identity ?? { exerciseId: candidate.identity.exerciseId, structured: false, executionStandard: { kind: 'unknown' } };
    const relation = strengthComparisonCompatibility(candidate.identity, identity);
    if (!relation.comparable) return { compatible: false, reasons: [relation.relationship] };
  }
  return { compatible: true, reasons: ['execution_standard_equivalence_unverified'] };
}
