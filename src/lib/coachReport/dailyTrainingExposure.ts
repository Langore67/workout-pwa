import type { TrainingExposureEvidence } from '../../domain/training/trainingExposureEvidence';
import type { CoachReport } from './coachReportTypes';

export const DAILY_EXPOSURE_SCOPE = 'daily_5_windows_v1' as const;
export const DAILY_EXPOSURE_WINDOWS = ['week_to_date', 'previous_complete_week', 'rolling_14_days', 'rolling_28_days', 'rolling_90_days'] as const;
type DailyWindow = typeof DAILY_EXPOSURE_WINDOWS[number];
type Exercise = TrainingExposureEvidence['exercises'][number];
export type DailyTrainingExposureEvidence = {
  scope: typeof DAILY_EXPOSURE_SCOPE;
  comparisons: Omit<TrainingExposureEvidence['comparisons'], 'windows'> & {
    windows: Pick<TrainingExposureEvidence['comparisons']['windows'], DailyWindow>;
  };
  exercises: readonly (Omit<Exercise, 'windows'> & { windows: Pick<Exercise['windows'], DailyWindow> })[];
  catalogLaterality: TrainingExposureEvidence['catalogLaterality'];
};
const measures = ['qualifyingSets', 'controlSets', 'performedSideSets', 'controlPerformedSideSets'] as const;

/** An unavailable comparison is not measured zero. Exclude only provably irrelevant rows. */
export function retainDailyExposureExercise(row: Exercise): boolean {
  if (!row.canonicalExerciseId) return true;
  for (const kind of DAILY_EXPOSURE_WINDOWS) {
    const period = row.windows[kind];
    if (!period?.current || !period.previous) return true;
    for (const key of measures) {
      const difference = period.differences?.[key];
      if (period.current[key] !== 0 || period.previous[key] !== 0 ||
          !difference || difference.current !== 0 || difference.previous !== 0 || difference.difference !== 0) return true;
    }
  }
  return false;
}

/** Read-only presentation projection; all populations and period boundaries are copied,
 * never recalculated from the selected exercise rows. Canonical evidence stays complete. */
export function projectDailyTrainingExposure(evidence: TrainingExposureEvidence, report?: CoachReport): DailyTrainingExposureEvidence {
  const pick = <T>(windows: Record<DailyWindow, T>): Record<DailyWindow, T> =>
    Object.fromEntries(DAILY_EXPOSURE_WINDOWS.map(kind => [kind, windows[kind]])) as Record<DailyWindow, T>;
  const exercises = evidence.exercises.filter(retainDailyExposureExercise);
  const catalogIds = new Set(exercises.flatMap(row => [row.canonicalExerciseId, row.sourceExerciseId]).filter(Boolean));
  const context = report?.programmingContext;
  for (const row of [...(context?.exerciseProgression ?? []), ...(context?.strengthGoalProgress ?? [])]) {
    if (row.exerciseId) catalogIds.add(row.exerciseId);
  }
  // Some existing programming surfaces carry only explicit exercise names. Preserve
  // metadata for every exact catalog match, without resolving/merging identities or
  // using names to select performed-evidence rows.
  const catalogNames = new Set([
    ...(context?.strength?.anchors ?? []).map(row => row.exerciseName),
    ...(context?.trainingRoles ?? []).flatMap(row => row.exercises),
    report?.performance?.anchor?.currentMovement?.exerciseName,
  ].filter(Boolean));
  return structuredClone({
    scope: DAILY_EXPOSURE_SCOPE,
    comparisons: { ...evidence.comparisons, windows: pick(evidence.comparisons.windows) },
    exercises: exercises.map(row => ({ ...row, windows: pick(row.windows) })),
    catalogLaterality: evidence.catalogLaterality.filter(row => catalogIds.has(row.id) || catalogNames.has(row.name)),
  });
}
