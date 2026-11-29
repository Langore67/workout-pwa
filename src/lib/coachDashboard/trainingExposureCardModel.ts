import { db, type Exercise } from '../../db';
import { buildTrainingExposureComparisons, type ExposurePeriodCounts, type TrainingExposureComparisons } from '../../domain/training/trainingExposureComparisons';
import { resolvePersistedMovementTaxonomy } from '../../domain/training/persistedMovementTaxonomy';
import type { MovementTaxonomyLaterality } from '../../domain/training/movementTaxonomyContract';

export type TrainingExposureCardModel = {
  comparisons: TrainingExposureComparisons;
  /** Catalog metadata, deliberately not represented as performed-set evidence. */
  catalogLaterality: readonly { id: string; name: string; laterality: MovementTaxonomyLaterality }[];
};

/** Presentation grouping of canonical totals only; never reclassifies sets. */
export function trainingExposureDistribution(counts: ExposurePeriodCounts) {
  return [
    { key: 'pattern', name: 'Specific patterns', count: counts.accounting.pattern },
    { key: 'broad', name: 'Broad-only', count: counts.accounting.broad_only },
    { key: 'accessory', name: 'Accessories', count: counts.accounting.accessory },
    { key: 'limitations', name: 'Unclassified', count: counts.qualifyingSets - counts.accounting.pattern - counts.accounting.broad_only - counts.accounting.accessory },
  ];
}

export function legacyClassificationCount(counts?: ExposurePeriodCounts) {
  return (counts?.provenance.legacy_broad_metadata ?? 0) + (counts?.provenance.legacy_name_fallback ?? 0);
}

export function buildTrainingExposureCardModel(args: Parameters<typeof buildTrainingExposureComparisons>[0]): TrainingExposureCardModel {
  return {
    comparisons: buildTrainingExposureComparisons(args),
    catalogLaterality: args.exercises.flatMap((exercise: Exercise) => {
      if (exercise.mergedIntoExerciseId || exercise.archivedAt || exercise.movementTaxonomy === undefined) return [];
      const resolved = resolvePersistedMovementTaxonomy(exercise.movementTaxonomy);
      if (resolved.state === 'invalid' || resolved.state === 'conflicting') return [];
      return [{ id: exercise.id, name: exercise.name, laterality: resolved.laterality.exercise }];
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Dashboard-only read: does not add fields to Coach Export or change its formatting. */
export async function loadTrainingExposureCardModel(asOf: number): Promise<TrainingExposureCardModel> {
  const [sessions, sets, tracks, exercises] = await db.transaction('r', [db.sessions, db.sets, db.tracks, db.exercises], () =>
    Promise.all([db.sessions.toArray(), db.sets.toArray(), db.tracks.toArray(), db.exercises.toArray()]));
  return buildTrainingExposureCardModel({ sessions, sets, tracks, exercises, asOf });
}
