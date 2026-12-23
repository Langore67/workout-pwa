import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/mapmywalk-v71-page.json', import.meta.url), 'utf8'));

test.beforeEach(async ({ page }) => {
  await page.route('**/__mapmywalk-adapter', route => route.fulfill({ contentType: 'text/html', body: 'Sanitized MapMyWalk adapter test' }));
  await page.goto('/__mapmywalk-adapter');
});

test('MapMyWalk v7.1 aggregates map to canonical measurements and retain provider evidence', async ({ page }) => {
  const result = await page.evaluate(async pageData => {
    const { mapMyWalkPage } = await import('/src/domain/import/mapmywalkAdapter.ts');
    return mapMyWalkPage(pageData as any)[0];
  }, fixture);

  expect(result.candidate).toMatchObject({
    title: 'Synthetic Walk', activityDate: '2026-12-12', activityType: 'walk',
    identity: { provider: 'mapmywalk', providerWorkoutId: 'synthetic-workout-v71-001', namespace: 'mapmywalk-user:synthetic-user-v71-001' },
    provenance: { method: 'api', source: 'MapMyFitness synthetic fixture' },
    timestamps: { start: { kind: 'instant', value: '2026-12-12T13:30:00Z', timeZone: 'America/New_York' } },
    measurements: {
      distance: 2.93937025536, distanceUnit: 'km', activeDurationSeconds: 2044, elapsedDurationSeconds: 2054,
      energyKcal: 958136 / 4184, steps: 3808, avgHrBpm: 112, maxHrBpm: 136,
    },
  });
  expect(result.createdAt).toBe('2026-12-12T14:05:00Z');
  expect(result.providerUpdatedAt).toBe('2026-12-12T14:06:00Z');
  expect(result.candidate.observations).toEqual([
    { text: 'Provider created: 2026-12-12T14:05:00Z', confirmed: true, source: 'MapMyWalk v7.1' },
    { text: 'Provider updated: 2026-12-12T14:06:00Z', confirmed: true, source: 'MapMyWalk v7.1' },
  ]);
});

test('MapMyWalk adapter does not fill absent aggregate measurements', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { mapMyWalkWorkout } = await import('/src/domain/import/mapmywalkAdapter.ts');
    return mapMyWalkWorkout({
      name: 'Synthetic Walk', start_datetime: '2026-12-12T13:30:00Z',
      aggregates: { distance_total: 0, active_time_total: 0, elapsed_time_total: undefined, metabolic_energy_total: undefined, steps_total: undefined },
    } as any);
  });
  expect(result?.candidate.measurements).toBeUndefined();
  expect(result?.candidate.timestamps?.start).toEqual({ kind: 'instant', value: '2026-12-12T13:30:00Z' });
});
