import { db, type SetEntry } from '../../db';
import { canonicalTrainingExerciseId } from '../sets/persistedTrainingIntent';
import { resolveCanonicalPerformedTrainingContext } from '../sets/canonicalPerformedTrainingContext';
import { decideTrainingEligibility } from '../sets/techniqueTrainingContract';
import { comparableTrainingCandidate, strengthComparisonCompatibility, type StrengthComparisonIdentity } from './comparableTrainingContext';
import { hasStructuredStrengthIntent } from './strengthSignalIntentEligibility';

/** Gym consumer boundary. Existing metric, track and time gates stay with callers.
 * An occurrence is a prospective target, never assigned a historical cohort. */
export async function compatibleGymReferenceSets<T extends SetEntry>(
  trackId: string, sets: readonly T[], targetSessionId?: string,
): Promise<{ sets: T[]; limitations: string[] }> {
  const items = await db.sessionItems.toArray();
  const targetItems = items.filter(item => item.sessionId === targetSessionId && item.trackId === trackId);
  const structuredTarget = targetItems.some(item => item.trainingIntent !== undefined);
  if (!structuredTarget && !sets.some(set => hasStructuredStrengthIntent(set, items))) {
    return { sets: [...sets], limitations: [] }; // exact metadata-free compatibility
  }
  const [track, exercises] = await Promise.all([db.tracks.get(trackId), db.exercises.toArray()]);
  if (!track) return { sets: [], limitations: ['No canonical exercise identity.'] };
  let exerciseId: string;
  try { exerciseId = canonicalTrainingExerciseId(track, exercises); }
  catch { return { sets: [], limitations: ['No canonical exercise identity.'] }; }
  const target: StrengthComparisonIdentity = { exerciseId, structured: structuredTarget, executionStandard: { kind: 'unknown' } };
  if (structuredTarget) {
    const context = resolveCanonicalPerformedTrainingContext({
      set: { id: 'prospective-gym-reference', sessionId: targetSessionId!, trackId, setType: 'working', createdAt: 0 } as SetEntry,
      track, exerciseId, sessionItems: targetItems,
    });
    const decision = decideTrainingEligibility(context.resolution);
    if (context.source !== 'structured' || decision.standardStrengthComparison === 'excluded'
      || (decision.standardStrengthComparison === 'legacy_rules' && context.resolution.legacy.intent !== 'working')) {
      return { sets: [], limitations: ['No ordinary strength recommendation for this performed objective or invalid context.'] };
    }
    target.executionStandard = context.resolution.executionStandard;
  }
  const limitations = new Set<string>();
  const eligible = sets.filter(set => {
    const candidate = comparableTrainingCandidate({ set, track, exerciseId, exercises, sessionItems: items }, () => true);
    if (!candidate.eligible) return false;
    const relation = strengthComparisonCompatibility(target, candidate.identity);
    if (!relation.comparable) { limitations.add(relation.relationship === 'different_cohorts' ? 'Other historical observations excluded: different recorded execution cohorts.' : 'Other historical observations excluded: known and unknown execution standards are not directly comparable.'); return false; }
    if (relation.relationship === 'unknown_unverified') limitations.add('Execution-standard equivalence unverified.');
    return true;
  });
  if (!eligible.length) limitations.add('No compatible ordinary strength observation.');
  return { sets: eligible, limitations: [...limitations].sort() };
}
