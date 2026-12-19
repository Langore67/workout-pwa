import { test, expect } from '@playwright/test';
import { mapMyWalkPage } from '../src/domain/import/mapmywalkAdapter';

const workout = (id: string, start: string, extra = {}) => ({
  _links: { self: [{ id }], user: [{ id: 'user-1' }], activity_type: [{ id: 'walk' }] },
  name: `Walk ${id}`, source: 'MapMyWalk', start_datetime: start, start_locale_timezone: 'America/New_York',
  created_datetime: '2026-12-01T12:00:00Z', updated_datetime: '2026-12-02T12:00:00Z',
  distance_total: 1609.344, active_time_total: 600, elapsed_time_total: 630,
  metabolic_energy_total: 100, steps_total: 1000, ...extra,
});

test('maps documented MapMyWalk v7.1 fields without inventing unsupported metrics', () => {
  const rows = mapMyWalkPage({ total_count: 2, _embedded: { workouts: [workout('old', '2026-12-01T08:00:00-05:00'), workout('new', '2026-12-02T08:00:00-05:00', { speed_avg: 1.2, speed_max: 2 })] } });
  expect(rows.map(row => row.candidate.identity?.providerWorkoutId)).toEqual(['new', 'old']);
  expect(rows[0].candidate.measurements).toMatchObject({ distance: 1, distanceUnit: 'mi', activeDurationSeconds: 600, elapsedDurationSeconds: 630, steps: 1000, energyKcal: 100 });
  expect(rows[0].candidate.measurements).not.toHaveProperty('avgSpeed');
  expect(rows[0].candidate.activityType).toBe('walk');
  expect(rows[0].candidate.timestamps?.start).toMatchObject({ kind: 'instant', timeZone: 'America/New_York' });
});

test('missing measurements remain absent', () => {
  const [row] = mapMyWalkPage({ _embedded: { workouts: [workout('missing', '2026-12-03T08:00:00Z', { distance_total: undefined, steps_total: undefined, metabolic_energy_total: undefined })] } });
  expect(row.candidate.measurements).toEqual({ activeDurationSeconds: 600, elapsedDurationSeconds: 630 });
});
