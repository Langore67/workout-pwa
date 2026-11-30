import type { Exercise, SessionItem, SetEntry, Track } from '../../db';
import { resolveCanonicalPerformedTrainingContext, type CanonicalPerformedTrainingContext } from '../sets/canonicalPerformedTrainingContext';
import { canonicalTrainingExerciseId } from '../sets/persistedTrainingIntent';
import { decideTrainingEligibility } from '../sets/techniqueTrainingContract';
import { isSetEligibleForStrengthSignal } from './strengthSignalFilter';

export function hasStructuredStrengthIntent(set: SetEntry, items: readonly SessionItem[]): boolean {
  return set.trainingIntent !== undefined || items.some(i => i.sessionId === set.sessionId
    && i.trackId === set.trackId && i.trainingIntent !== undefined);
}

/** Aggregate Strength Signal only. The legacy filter is also used by anchors;
 * changing it would silently activate consumers reserved for later slices. */
export function resolveStrengthSignalIntentEligibility(args: {
  set: SetEntry; track: Track; exercise: Exercise;
  sessionItems: readonly SessionItem[]; exercises: readonly Exercise[];
}): { eligible: boolean; context?: CanonicalPerformedTrainingContext; reasons: string[] } {
  const { set, track, exercise, sessionItems, exercises } = args;
  if (!hasStructuredStrengthIntent(set, sessionItems)) {
    return { eligible: isSetEligibleForStrengthSignal(args), reasons: [] };
  }
  const context = resolveCanonicalPerformedTrainingContext({ set, track, exerciseId: exercise.id, sessionItems });
  const excluded = (reason: string) => ({ eligible: false, context, reasons: [reason] });
  if (context.source !== 'structured') return excluded('invalid_structured_context');
  if (!Number.isFinite(set.completedAt) || Number(set.completedAt) <= 0 || set.deletedAt) return excluded('incomplete_or_deleted');
  try {
    if (canonicalTrainingExerciseId(track, exercises) !== exercise.id) return excluded('canonical_identity_conflict');
  } catch { return excluded('unresolved_canonical_identity'); }
  const decision = decideTrainingEligibility(context.resolution);
  if (decision.standardStrengthComparison === 'excluded' || context.resolution.setType !== 'working') {
    return { eligible: false, context, reasons: decision.reasons };
  }
  if (decision.standardStrengthComparison === 'legacy_rules' && context.resolution.legacy.intent !== 'working') {
    return excluded('unspecified_objective_legacy_exclusion');
  }
  // Apply the unchanged non-intent gates to the validated frozen intent. Exact
  // legacy tokens/current defaults must not override an explicit set objective.
  const effectiveTrack = { ...track, ...set.trainingIntent?.snapshot?.context.track };
  const eligible = isSetEligibleForStrengthSignal({
    set: { ...set, setType: 'working', notes: undefined }, track: effectiveTrack, exercise,
  });
  return { eligible, context, reasons: eligible ? decision.reasons : ['existing_strength_gate'] };
}
