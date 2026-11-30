import type { SessionItem, SetEntry, Track } from '../../db';
import { resolveStoredTrainingIntent } from './persistedTrainingIntent';
import { resolvePerformedTrainingContract, type PerformedTrainingResolution } from './techniqueTrainingContract';

/** Consumer adapter over the accepted contract, never a second intent resolver.
 * Legacy consumers deliberately continue using resolvePerformedSetIntent. */
export type CanonicalPerformedTrainingContext = {
  source: 'structured' | 'legacy' | 'unspecified_historical' | 'invalid_structured';
  resolution: PerformedTrainingResolution;
};

export function resolveCanonicalPerformedTrainingContext(args: {
  set: SetEntry; track: Track; exerciseId: string; sessionItems?: readonly SessionItem[];
}): CanonicalPerformedTrainingContext {
  const { set, track, exerciseId } = args;
  const candidates = (args.sessionItems ?? []).filter(i => i.sessionId === set.sessionId && i.trackId === set.trackId);
  const structured = set.trainingIntent !== undefined || candidates.some(i => i.trainingIntent !== undefined);
  const legacy = () => resolvePerformedTrainingContract({ exerciseId, set, track });
  if (!structured) {
    const resolution = legacy();
    return { source: resolution.legacy.provenance === 'historical_fallback' ? 'unspecified_historical' : 'legacy', resolution };
  }
  try {
    const occurrence = set.trainingIntent
      ? candidates.find(i => i.id === set.trainingIntent!.occurrenceId)
      : candidates.length === 1 ? candidates[0] : undefined;
    if (!occurrence) throw new Error('Missing or ambiguous training-intent occurrence.');
    if (set.completedAt && !set.trainingIntent?.snapshot) throw new Error('Completed intent-enabled set requires frozen context.');
    const resolution = resolveStoredTrainingIntent(set, occurrence, track, exerciseId);
    // C.1 may pin an unspecified historical context before defaults change.
    // That validated snapshot retains legacy semantics, rather than acquiring
    // the newly selected occurrence objective.
    if (resolution.state !== 'resolved' && !(resolution.state === 'legacy'
      && set.trainingIntent?.snapshot?.operation === 'preserve_before_defaults_change')) {
      throw new Error('Missing effective structured classification.');
    }
    return { source: 'structured', resolution };
  } catch (error) {
    // Preserve contract-level field diagnostics as well as storage/ownership
    // failures. This result is evidence only and can never grant eligibility.
    const snapshot = set.trainingIntent?.snapshot?.context;
    const occurrence = candidates.find(i => i.id === set.trainingIntent?.occurrenceId)
      ?? (candidates.length === 1 ? candidates[0] : undefined);
    const diagnostic = resolvePerformedTrainingContract({
      exerciseId, set: snapshot?.set ?? set, track: snapshot?.track ?? track,
      performedExercise: snapshot ? snapshot.performedExercise : occurrence?.trainingIntent?.designation,
      setOverride: snapshot ? snapshot.setOverride : set.trainingIntent?.override,
    });
    return { source: 'invalid_structured', resolution: { ...diagnostic,
      state: diagnostic.state === 'conflicting' || diagnostic.state === 'incomplete' ? diagnostic.state : 'invalid',
      issues: [...diagnostic.issues, {
      code: 'invalid_stored_training_intent', path: 'trainingIntent', message: error instanceof Error ? error.message : String(error),
    }] } };
  }
}
