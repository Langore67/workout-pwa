import type { CanonicalCardioActivity } from '../../lib/cardio/canonicalCardioActivity';

type Link = { id?: string; href?: string };
type Workout = {
  _links?: { self?: Link[]; user?: Link[]; activity_type?: Link[] };
  name?: string; source?: string; start_datetime?: string; start_locale_timezone?: string;
  created_datetime?: string; updated_datetime?: string;
  distance_total?: number; active_time_total?: number; elapsed_time_total?: number;
  speed_avg?: number; speed_max?: number; metabolic_energy_total?: number; steps_total?: number;
  activity_type?: string;
};
export type MapMyWalkPage = { _embedded?: { workouts?: Workout[] }; _links?: { next?: Link[] }; total_count?: number };
export type MapMyWalkPreview = { candidate: CanonicalCardioActivity; providerUpdatedAt?: string; createdAt?: string };

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const idFrom = (links?: Link[]) => links?.find(link => typeof link.id === 'string' && link.id.trim())?.id?.trim();
const activityType = (workout: Workout) => {
  const text = [workout.activity_type, workout.name, workout.source].filter(Boolean).join(' ').toLowerCase();
  return /\bwalk(?:ing)?\b/.test(text) ? 'walk' as const : undefined;
};
export function mapMyWalkWorkout(workout: Workout): MapMyWalkPreview | undefined {
  const start = typeof workout.start_datetime === 'string' && workout.start_datetime ? workout.start_datetime : undefined;
  if (!start || !/^\d{4}-\d{2}-\d{2}/.test(start)) return undefined;
  const measurements = {
    ...(finite(workout.distance_total) ? { distance: workout.distance_total / 1609.344, distanceUnit: 'mi' as const } : {}),
    ...(finite(workout.active_time_total) ? { activeDurationSeconds: workout.active_time_total } : {}),
    ...(finite(workout.elapsed_time_total) ? { elapsedDurationSeconds: workout.elapsed_time_total } : {}),
    ...(finite(workout.steps_total) ? { steps: Math.round(workout.steps_total), stepsSource: 'recorded' as const } : {}),
    ...(finite(workout.metabolic_energy_total) ? { energyKcal: workout.metabolic_energy_total } : {}),
  };
  const providerWorkoutId = idFrom(workout._links?.self);
  const namespace = idFrom(workout._links?.user);
  const candidate: CanonicalCardioActivity = {
    candidateVersion: '1.0', title: workout.name?.trim() || 'MapMyWalk activity', activityDate: start.slice(0, 10),
    ...(activityType(workout) ? { activityType: activityType(workout) } : {}),
    ...(Object.keys(measurements).length ? { measurements } : {}),
    timestamps: { start: { kind: 'instant', value: start, ...(workout.start_locale_timezone ? { timeZone: workout.start_locale_timezone } : {}) } },
    ...(providerWorkoutId ? { identity: { provider: 'mapmywalk', providerWorkoutId, ...(namespace ? { namespace: `mapmywalk-user:${namespace}` } : {}) } } : {}),
    provenance: { method: 'api', source: workout.source?.trim() || 'MapMyWalk v7.1' },
    observations: [workout.created_datetime, workout.updated_datetime].filter(Boolean).map((value, index) => ({ text: `${index ? 'Provider updated' : 'Provider created'}: ${value}`, confirmed: true as const, source: 'MapMyWalk v7.1' })),
  };
  return { candidate, ...(workout.updated_datetime ? { providerUpdatedAt: workout.updated_datetime } : {}), ...(workout.created_datetime ? { createdAt: workout.created_datetime } : {}) };
}
export function mapMyWalkPage(page: MapMyWalkPage): MapMyWalkPreview[] {
  return (page._embedded?.workouts ?? []).map(mapMyWalkWorkout).filter((value): value is MapMyWalkPreview => !!value)
    .sort((a, b) => b.candidate.timestamps!.start!.value.localeCompare(a.candidate.timestamps!.start!.value));
}
