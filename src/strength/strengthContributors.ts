import { scoreStrengthSignalObservations, type StrengthSignalCalculationEvidence, type StrengthSignalScoredObservation } from './Strength';
import type { Exercise, Session, SessionItem, SetEntry, Track } from '../db';

export type StrengthContributorMovement = 'push' | 'pull' | 'squat' | 'hinge';
export type StrengthContributorItem = { label: string; score: number };
export type StrengthContributorMap = Record<StrengthContributorMovement, StrengthContributorItem[]>;
export type StrengthContributorSource = {
  sessionItems?: SessionItem[]; sessions: Session[]; sets: SetEntry[];
  tracks: Track[]; exercises: Exercise[];
};

function defaultFormatLabel(value: string) {
  return value.replace(/\s+[—-]\s*hypertrophy\b/gi, '').replace(/\s+/g, ' ').trim();
}

/** Presentation of the associated calculation's admitted observations only.
 * No eligibility, timestamp, identity, load or role inference belongs here.
 * Keep the existing call shape; external time/bodyweight cannot override the ledger.
 */
export function buildStrengthPatternContributors(
  source: StrengthContributorSource | null,
  _bodyweight: number,
  options?: {
    nowMs?: number;
    formatLabel?: (value: string) => string;
    scoringEvidence?: StrengthSignalCalculationEvidence;
    onIncludedSet?: (setId: string) => void;
  }
): StrengthContributorMap {
  const result: StrengthContributorMap = { squat: [], hinge: [], push: [], pull: [] };
  const evidence = options?.scoringEvidence;
  if (!source || !evidence) return result;
  const exercises = new Map(source.exercises.map(exercise => [exercise.id, exercise]));
  const groups = new Map<string, StrengthSignalScoredObservation[]>();
  for (const observation of evidence.observations) {
    const key = JSON.stringify([observation.pattern, observation.exerciseId]);
    const group = groups.get(key) ?? [];
    group.push(observation);
    groups.set(key, group);
    options?.onIncludedSet?.(observation.setId);
  }
  const formatLabel = options?.formatLabel ?? defaultFormatLabel;
  for (const observations of groups.values()) {
    const { exerciseId, pattern } = observations[0];
    const components = scoreStrengthSignalObservations(pattern, observations, evidence.bodyweight);
    result[pattern].push({
      label: formatLabel(exercises.get(exerciseId)?.name ?? exerciseId),
      score: Math.round(components.normalized * 100) / 100,
    });
  }
  for (const rows of Object.values(result)) rows.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return result;
}
