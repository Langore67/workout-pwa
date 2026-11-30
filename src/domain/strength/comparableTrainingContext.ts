import type { Exercise, SessionItem, SetEntry, Track } from '../../db';
import { resolveCanonicalPerformedTrainingContext, type CanonicalPerformedTrainingContext } from '../sets/canonicalPerformedTrainingContext';
import { canonicalTrainingExerciseId } from '../sets/persistedTrainingIntent';
import { compareExecutionStandards, decideTrainingEligibility, type ExecutionStandard } from '../sets/techniqueTrainingContract';
import { hasStructuredStrengthIntent } from './strengthSignalIntentEligibility';

export type StrengthComparisonIdentity = {
  exerciseId: string;
  structured: boolean;
  executionStandard: ExecutionStandard;
};

/** Consumer boundary only: classification and validation belong to D.1/B.
 * Existing consumers keep their own metric/track/role/window gates. */
export function comparableTrainingCandidate(args: {
  set: SetEntry; track: Track; exerciseId: string;
  exercises: readonly Exercise[]; sessionItems?: readonly SessionItem[];
}, existingGate: (set: SetEntry, track: Track) => boolean): {
  eligible: boolean; identity: StrengthComparisonIdentity;
  context?: CanonicalPerformedTrainingContext;
} {
  const { set, track, exerciseId } = args;
  const identity: StrengthComparisonIdentity = { exerciseId, structured: false, executionStandard: { kind: 'unknown' } };
  if (!hasStructuredStrengthIntent(set, args.sessionItems ?? [])) return { eligible: existingGate(set, track), identity };
  identity.structured = true;
  const context = resolveCanonicalPerformedTrainingContext({ ...args, sessionItems: args.sessionItems ?? [] });
  identity.executionStandard = context.resolution.executionStandard;
  const result = { eligible: false, identity, context };
  if (context.source !== 'structured' || !Number.isFinite(set.completedAt) || Number(set.completedAt) <= 0 || set.deletedAt) return result;
  try { if (canonicalTrainingExerciseId(track, args.exercises) !== exerciseId) return result; } catch { return result; }
  const decision = decideTrainingEligibility(context.resolution);
  if (decision.standardStrengthComparison === 'excluded' || context.resolution.setType !== 'working') return result;
  if (decision.standardStrengthComparison === 'legacy_rules' && context.resolution.legacy.intent !== 'working') return result;
  return { ...result, eligible: existingGate({ ...set, setType: 'working', notes: undefined }, { ...track, ...set.trainingIntent?.snapshot?.context.track } as Track) };
}

export function strengthComparisonCompatibility(a: StrengthComparisonIdentity, b: StrengthComparisonIdentity): {
  comparable: boolean; relationship: 'legacy' | 'same_recorded_cohort' | 'different_cohorts' | 'different_exercises' | 'unknown_unverified' | 'known_unknown';
} {
  if (a.exerciseId !== b.exerciseId) return { comparable: false, relationship: 'different_exercises' };
  if (!a.structured && !b.structured) return { comparable: true, relationship: 'legacy' };
  const relationship = compareExecutionStandards(a.executionStandard, b.executionStandard);
  if (relationship !== 'unknown') return { comparable: relationship === 'same_recorded_cohort', relationship };
  if (a.executionStandard.kind !== b.executionStandard.kind) return { comparable: false, relationship: 'known_unknown' };
  return { comparable: true, relationship: 'unknown_unverified' };
}

/** A key for grouping observations, never an assignment to a persisted cohort. */
export function strengthComparisonGroup(identity: StrengthComparisonIdentity): string {
  return identity.executionStandard.kind === 'cohort'
    ? JSON.stringify([identity.exerciseId, identity.executionStandard.cohortId]) : 'unknown';
}
