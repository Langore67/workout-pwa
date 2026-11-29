import type { Exercise } from '../../db';
import { buildTrainingExposureEventSource } from './trainingExposureContext';
import { buildTrainingExposureComparisons, buildTrainingExposureComparisonsFromSource, type ExposureCountDifference, type ExposurePeriodCounts, type TrainingExposureComparisons } from './trainingExposureComparisons';
import { resolvePersistedMovementTaxonomy } from './persistedMovementTaxonomy';
import type { MovementTaxonomyLaterality, MovementTaxonomyResolution } from './movementTaxonomyContract';
import type { TrainingExposureWindowKind } from './trainingExposureContext';

/** Catalog scope is explicit: these are not inferred performed-side observations. */
export function buildTrainingExposureCatalogLaterality(exercises: readonly Exercise[]) {
  return exercises.flatMap(exercise => {
    if (exercise.mergedIntoExerciseId || exercise.archivedAt || exercise.movementTaxonomy === undefined) return [];
    const resolved = resolvePersistedMovementTaxonomy(exercise.movementTaxonomy);
    if (resolved.state === 'invalid' || resolved.state === 'conflicting') return [];
    return [{ id: exercise.id, name: exercise.name, laterality: resolved.laterality.exercise }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

type ExerciseCounts = Pick<ExposurePeriodCounts, 'qualifyingSets' | 'controlSets' | 'performedSideSets' | 'controlPerformedSideSets'>;
export type TrainingExposureEvidence = {
  comparisons: TrainingExposureComparisons;
  catalogLaterality: readonly { id: string; name: string; laterality: MovementTaxonomyLaterality }[];
  exercises: readonly {
    canonicalExerciseId?: string;
    sourceExerciseId?: string;
    name: string;
    classification?: MovementTaxonomyResolution;
    origin: string;
    windows: Record<TrainingExposureWindowKind, {
      current: ExerciseCounts;
      previous: ExerciseCounts | null;
      differences: { [K in keyof ExerciseCounts]: ExposureCountDifference };
    }>;
  }[];
};

/** Export evidence only. Eligibility, identity, intent, windows, classification,
 * and all count/side accounting are delegated to the existing canonical models. */
export function buildTrainingExposureEvidence(args: Parameters<typeof buildTrainingExposureComparisons>[0]): TrainingExposureEvidence {
  const comparisons = buildTrainingExposureComparisons(args);
  const source = buildTrainingExposureEventSource(args);
  const groups = new Map<string, typeof source.events[number][]>();
  for (const event of source.events) {
    const key = event.canonicalExerciseId ? `canonical:${event.canonicalExerciseId}` : `unresolved:${event.sourceExerciseId ?? 'unknown'}`;
    const rows = groups.get(key) ?? [];
    rows.push(event); groups.set(key, rows);
  }
  const names = new Map(args.exercises.map(exercise => [exercise.id, exercise.name]));
  const pick = (c: ExposurePeriodCounts): ExerciseCounts => ({ qualifyingSets: c.qualifyingSets, controlSets: c.controlSets, performedSideSets: c.performedSideSets, controlPerformedSideSets: c.controlPerformedSideSets });
  const exercises = [...groups.values()].map(events => {
    const first = events[0];
    const periods = buildTrainingExposureComparisonsFromSource({ source: { events, completedStrengthSessions: [] }, asOf: comparisons.generatedAt, recordedHistoryStartAt: comparisons.windows.week_to_date.current.coverage.recordedHistoryStartAt });
    return {
      canonicalExerciseId: first.canonicalExerciseId, sourceExerciseId: first.sourceExerciseId,
      name: names.get(first.canonicalExerciseId ?? '') ?? names.get(first.sourceExerciseId ?? '') ?? 'Unresolved exercise',
      classification: first.movementClassification, origin: first.classificationOrigin ?? 'unresolved',
      windows: Object.fromEntries(Object.entries(periods.windows).map(([key, period]) => [key, {
        current: pick(period.current.observedCounts), previous: period.previous ? pick(period.previous.observedCounts) : null,
        differences: { qualifyingSets: period.counts.qualifyingSets, controlSets: period.counts.controlSets, performedSideSets: period.counts.performedSideSets, controlPerformedSideSets: period.counts.controlPerformedSideSets },
      }])) as TrainingExposureEvidence['exercises'][number]['windows'],
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || (a.canonicalExerciseId ?? a.sourceExerciseId ?? '').localeCompare(b.canonicalExerciseId ?? b.sourceExerciseId ?? ''));
  return { comparisons, catalogLaterality: buildTrainingExposureCatalogLaterality(args.exercises), exercises };
}
