import { test, expect } from '@playwright/test';

const day = (delta: number) => { const date = new Date(); date.setDate(date.getDate() + delta); return date.toISOString().slice(0, 10); };
const workout = (id: string, date: string) => ({
  _links: { self: [{ id }], user: [{ id: 'synthetic-user' }], activity_type: [{ id: 'walk' }] },
  name: `Synthetic MapMyWalk ${id}`, source: 'MapMyWalk', start_datetime: `${date}T09:00:00Z`, start_locale_timezone: 'UTC',
  distance_total: 1609.344, active_time_total: 600, elapsed_time_total: 620, steps_total: 1000,
});

test('follows relative pagination through same-origin API and enforces selected date range', async ({ page }) => {
  const duplicateDate = day(-3), newDate = day(-2), outsideDate = day(-30);
  const original = { id: 'historic-mapmywalk', templateName: 'Historic synthetic walk', activityType: 'walk', startedAt: new Date(`${duplicateDate}T09:00:00Z`).getTime(), updatedAt: 1,
    cardioMetrics: { distance: 1, distanceUnit: 'mi', activeDurationSeconds: 600, provider: 'mapmywalk', providerWorkoutId: 'historic-id' },
    cardioEvidence: { version: '1.0', completed: true, activityDate: duplicateDate, identity: { provider: 'mapmywalk', canonicalProvider: 'mapmywalk', providerWorkoutId: 'historic-id', namespace: 'mapmywalk-user:synthetic-user' }, provenance: { method: 'api', source: 'MapMyWalk' } } };
  await page.route('**/__mapmywalk-pagination-seed', route => route.fulfill({ contentType: 'text/html', body: 'Synthetic MapMyWalk pagination setup' }));
  await page.goto('/__mapmywalk-pagination-seed');
  const before = await page.evaluate(async session => {
    const { db } = await import('/src/db.ts'); await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    await db.templates.add({ id: 'unrelated-sentinel', name: 'Preserve this unrelated row', createdAt: 1 });
    await db.sessions.add(session as any);
    return { session: await db.sessions.toArray(), templates: await db.templates.toArray(), otherTables: await Promise.all(db.tables.filter(t => t.name !== 'sessions').map(async t => [t.name, await t.toArray()])) };
  }, original);
  const requests: URL[] = [];
  let nextHref = '?user=synthetic-user&offset=50';
  await page.route('**/api/mapmywalk/activities*', async route => {
    const url = new URL(route.request().url()); requests.push(url);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const pageBody = offset === 0
      ? { _embedded: { workouts: [workout('historic-id', duplicateDate)] }, _links: { next: [{ href: nextHref }] }, total_count: 3 }
      : { _embedded: { workouts: [workout('new-id', newDate), workout('outside-id', outsideDate)] }, total_count: 3 };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(pageBody) });
  });
  await page.goto('/import-activity');
  await expect(page.getByRole('heading', { name: 'Import Activity', exact: true })).toBeVisible();
  const start = page.getByLabel('Start date (default: last 14 days)');
  const end = page.getByLabel('End date (including today)');
  await expect(start).toHaveValue(day(-13)); await expect(end).toHaveValue(day(0));
  await page.getByRole('button', { name: 'Sync MapMyWalk' }).click();
  await expect(page.getByText(/Found 2 activities in the selected range/)).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests.every(url => url.origin === new URL(page.url()).origin)).toBe(true);
  expect(requests[0].searchParams.get('start_datetime')).toBe(`${day(-13)}T00:00:00Z`);
  expect(requests[0].searchParams.get('end_datetime')).toBe(`${day(0)}T23:59:59Z`);
  expect(requests[1].searchParams.get('offset')).toBe('50');
  await expect(page.getByText('Synthetic MapMyWalk outside-id')).toHaveCount(0);
  const duplicateCheckbox = page.getByRole('checkbox', { name: /Synthetic MapMyWalk historic-id/ });
  const newCheckbox = page.getByRole('checkbox', { name: /Synthetic MapMyWalk new-id/ });
  await expect(duplicateCheckbox).toBeDisabled();
  await expect(newCheckbox).toBeEnabled();
  await newCheckbox.check();
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText(/Imported 1 activities/)).toBeVisible();
  const first = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return { sessions: await db.sessions.toArray(), otherTables: await Promise.all(db.tables.filter(t => t.name !== 'sessions').map(async t => [t.name, await t.toArray()])) };
  });
  expect(first.sessions).toHaveLength(2);
  expect(first.sessions.find(row => row.id === 'historic-mapmywalk')).toEqual(original);
  expect(first.otherTables).toEqual(before.otherTables);
  await page.getByRole('button', { name: 'Sync MapMyWalk' }).click();
  await expect(page.getByText(/Found 2 activities in the selected range/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Synthetic MapMyWalk new-id/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Import selected' })).toBeDisabled();
  const count = await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.count());
  expect(count).toBe(2);
  nextHref = 'https://api.mapmyfitness.com/v7.1/workout/?user=synthetic-user&offset=50';
  await page.getByRole('button', { name: 'Sync MapMyWalk' }).click();
  await expect(page.getByText(/Found 2 activities in the selected range/)).toBeVisible();
  expect(requests).toHaveLength(6);
  expect(requests.every(url => url.origin === new URL(page.url()).origin)).toBe(true);
});
