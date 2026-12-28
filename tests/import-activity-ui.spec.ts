import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const mapMyWalkFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/mapmywalk-v71-page.json', import.meta.url), 'utf8'));
const output = reviewOutputDirectory('IRONFORGE_ACTIVITY_SCREENSHOTS', 'ironforge-activity-ui');
const header = 'IF Workout\nFormat Version: 1\nSession: SYNTHETIC shared import\nDate: 2026-12-06\n';
const v1 = header + 'Synthetic Press\nwork 95x8 @2';
const cardio = header + 'Activity Type: Walk\nIntent: Recovery\nDistance: 1.25 mi\nActive Duration: 20:00\nElapsed Duration: 22:30\nDuration: 21:00\nSource: Synthetic watch';
const confirm = (page: Page) => page.getByRole('checkbox', { name: /^I confirm the detected format/ });
const importButton = (page: Page) => page.getByRole('button', { name: 'Import activity', exact: true });
async function paste(page: Page, text: string) {
  await expect(page.getByRole('heading', { name: 'Import Activity', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Completed activity', exact: true }).fill(text);
  await expect(page.getByRole('region', { name: 'Activity preview' })).toBeVisible();
}
async function saved(page: Page) { await expect(page).toHaveURL(/\/(session|complete)\//); }

test.beforeEach(async ({ page }) => {
  await page.route('**/__activity-ui-seed', route => route.fulfill({ contentType: 'text/html', body: 'Synthetic activity UI fixtures' }));
  await page.goto('/__activity-ui-seed');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    // Prevent asynchronous application E2E defaults from racing these fixtures.
    await db.templates.add({ id: 'ui-sentinel', name: 'Synthetic fixture sentinel', createdAt: 1 });
    for (const [id, name] of [['press', 'Synthetic Press'], ['row', 'Seated Cable Row']]) {
      await db.exercises.add({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1 });
      await db.tracks.add({ id, exerciseId: id, displayName: name, trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 4, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    }
  });
  await page.goto('/import-activity');
  await expect(page.getByRole('heading', { name: 'Import Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Completed activity', exact: true })).toHaveCount(1);
});

for (const [name, text, detected] of [
  ['V1', v1, 'V1 workout / mixed session'],
  ['legacy', v1.replace('IF Workout\nFormat Version: 1\n', ''), 'Legacy workout'],
  ['mixed V1', v1 + '\nWalk\nconditioning duration 15 min\nDistance: 1 mi', 'V1 workout / mixed session'],
  ['dedicated cardio', cardio, 'Dedicated cardio (V1)'],
  ['metadata-only cardio', header + 'Activity Type: Walk', 'Dedicated cardio (V1)'],
] as const) test(`shared paste imports ${name} and exposes the saved activity in History`, async ({ page }) => {
  await paste(page, text);
  await expect(page.locator('p[role="status"]').filter({ hasText: 'Detected format:' })).toContainText(detected);
  await expect(importButton(page)).toBeDisabled();
  if (name.includes('cardio')) await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(confirm(page)).toBeEnabled(); await confirm(page).check(); await importButton(page).click(); await saved(page);
  await page.goto('/history');
  await expect(page.getByText('SYNTHETIC shared import', { exact: true }).first()).toBeVisible();
});

test('V2 bindings, structured intent and confirmation use the shared interface', async ({ page }) => {
  await paste(page, v1.replace('Version: 1', 'Version: 2').replace('work 95x8 @2', 'Objective: Technique\nwork 95x8 @2') + '\nSeated Cable Row\nwork 50x10');
  await expect(page.locator('p[role="status"]').filter({ hasText: 'Detected format:' })).toContainText('V2 strength workout');
  for (const [index, id] of [[1, 'press'], [2, 'row']] as const) {
    await page.getByRole('combobox', { name: `Exercise for occurrence ${index}`, exact: true }).selectOption(id);
    await page.getByRole('combobox', { name: `Track for occurrence ${index}`, exact: true }).selectOption(id);
  }
  await expect(page.getByRole('region', { name: 'Activity preview' })).toContainText('Technique development');
  await expect(confirm(page)).toBeEnabled(); await confirm(page).check();
  await page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).selectOption('');
  await expect(importButton(page)).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).selectOption('press');
  await expect(confirm(page)).not.toBeChecked();
  await confirm(page).check(); await importButton(page).click(); await saved(page);
  const rows = await page.evaluate(async () => (await import('/src/db.ts')).db.sets.toArray());
  expect(rows).toHaveLength(2); expect(rows.every(set => set.trainingIntent?.snapshot?.operation === 'completion')).toBe(true);
  await page.goto('/history'); await expect(page.getByText('SYNTHETIC shared import', { exact: true }).first()).toBeVisible();
});

test('invalid input keeps the exact paste and never falls back or writes', async ({ page }) => {
  const text = v1.replace('Version: 1', 'Version: 2').replace('work 95x8 @2', 'work malformed');
  await page.getByRole('textbox', { name: 'Completed activity', exact: true }).fill(text);
  await expect(page.getByRole('alert')).toContainText('Cannot import');
  await expect(page.locator('p[role="status"]').filter({ hasText: 'Detected format:' })).toContainText('V2 strength workout');
  await expect(page.getByRole('textbox', { name: 'Completed activity', exact: true })).toHaveValue(text);
  await expect(importButton(page)).toHaveCount(0);
  expect(await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.count())).toBe(0);
});

test('text/classification changes invalidate confirmation and stale asynchronous previews', async ({ page }) => {
  await paste(page, cardio); await confirm(page).check();
  const changed = cardio.replace('Recovery', 'Fitness');
  await page.getByRole('textbox', { name: 'Completed activity', exact: true }).fill(changed);
  await expect(confirm(page)).not.toBeChecked(); await expect(page.getByRole('region', { name: 'Activity preview' })).toContainText('fitness');
  await page.getByRole('textbox', { name: 'Completed activity', exact: true }).fill(cardio + '\nPower: 99 watts');
  await expect(page.getByRole('alert')).toContainText('Unsupported field'); await expect(importButton(page)).toHaveCount(0);
});

test('duplicate decisions invalidate confirmation; reviewed separate same-day walks are saved independently', async ({ page }) => {
  await paste(page, cardio); await confirm(page).check(); await importButton(page).click(); await saved(page);
  await page.goto('/import-activity'); await paste(page, cardio);
  const duplicate = page.getByRole('checkbox', { name: /^I reviewed possible duplicate/ });
  await expect(duplicate).toBeVisible(); await expect(confirm(page)).toBeDisabled();
  await duplicate.check(); await confirm(page).check(); await duplicate.uncheck(); await expect(confirm(page)).not.toBeChecked();
  await duplicate.check(); await confirm(page).check(); await importButton(page).click(); await saved(page);
  expect(await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.count())).toBe(2);
});

test('V1 possible exercise matches preserve existing-exercise selection and alias review', async ({ page }) => {
  await page.evaluate(async () => { await (await import('/src/db.ts')).db.exercises.update('row', { name: 'Lat Pulldown', normalizedName: 'lat pulldown' }); });
  await paste(page, header + 'Lat Pull Down\nwork 50x10');
  await expect(page.getByRole('heading', { name: 'Possible exercise duplicate: Lat Pull Down' })).toBeVisible();
  await expect(confirm(page)).toBeDisabled();
  await page.getByRole('combobox', { name: 'Existing exercise for Lat Pull Down' }).selectOption('row');
  await expect(confirm(page)).toBeEnabled();
  await page.getByRole('combobox', { name: 'Existing exercise for Lat Pull Down' }).selectOption('');
  await expect(confirm(page)).toBeDisabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Existing exercise for Lat Pull Down' }).selectOption('row');
  await page.getByRole('checkbox', { name: 'Remember this name as an alias' }).check();
  await expect(confirm(page)).toBeEnabled(); await confirm(page).check(); await importButton(page).click(); await saved(page);
  const row = await page.evaluate(async () => (await import('/src/db.ts')).db.exercises.get('row'));
  expect(row?.aliases).toContain('Lat Pull Down');
});

test('cardio source evidence, estimates and timestamp review remain separate from bindings', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Completed activity', exact: true }).fill(cardio + '\nEnergy: 20 kcal\nProvider: MapMyWalk\nProvider Workout ID: Synthetic/001\nStart: 08:00');
  await expect(page.getByRole('alert').first()).toContainText('calculation basis');
  await page.getByText('Additional cardio source evidence', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Provider identity namespace (optional)' }).fill('Synthetic-account');
  await page.getByRole('textbox', { name: 'Energy estimate source', exact: true }).fill('Synthetic watch');
  await page.getByRole('textbox', { name: 'Energy estimate calculation basis', exact: true }).fill('Explicit device energy model');
  const preview = page.getByRole('region', { name: 'Activity preview' });
  await expect(preview).toContainText('Observed start: Dec 6, 2026, 8:00:00 AM (local time)');
  await expect(preview.getByText(/Storage anchor \(not observed\)/)).toBeHidden();
  await preview.getByText('Timestamp diagnostics', { exact: true }).click();
  await expect(preview).toContainText('Storage anchor (not observed)');
  for (const expected of ['Active duration', 'Elapsed duration', 'Legacy duration', 'Activity Type', 'Cardio Intent', 'Explicit device energy model', 'Synthetic/001']) await expect(preview).toContainText(expected);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await confirm(page).check(); await importButton(page).click(); await saved(page);
});

test('stale database preparation reports failure without changing or losing the paste', async ({ page }) => {
  await paste(page, v1); await confirm(page).check();
  await page.evaluate(async () => { await (await import('/src/db.ts')).db.sessions.add({ id: 'other-activity', startedAt: 1 }); });
  await importButton(page).click();
  await expect(page.getByRole('alert')).toContainText('Database changed');
  await expect(page.getByRole('textbox', { name: 'Completed activity', exact: true })).toHaveValue(v1);
  await expect(page.getByRole('button', { name: 'Prepare again' })).toBeEnabled();
});

test('old V1, V2 and CSV routes remain available', async ({ page }) => {
  for (const [route, heading] of [['/paste-workout', 'Paste Workout'], ['/import-workout-v2', 'Import V2 workout'], ['/import', 'Import CSV']] as const) {
    await page.goto(route); await expect(page.getByRole('heading', { name: heading, exact: typeof heading === 'string' })).toBeVisible();
  }
});

test('duration and timestamp review is readable, concise and rejects invalid duration', async ({ page }) => {
  await paste(page, cardio.replace('20:00', '43:00').replace('22:30', '1:00:00').replace('21:00', '58:00') + '\nStart: 15:00\nEnd: 16:00');
  const preview = page.getByRole('region', { name: 'Activity preview' });
  for (const [label, value] of [['Active duration', '43:00'], ['Elapsed duration', '1:00:00'], ['Legacy duration', '58:00']]) {
    await expect(preview.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) })).toContainText(value);
  }
  await expect(preview).toContainText('3:00:00 PM (local time)');
  await expect(preview).toContainText('4:00:00 PM (local time)');
  await expect(page.getByText('Local clock evidence is retained without inventing an offset or resolving daylight-saving ambiguity.', { exact: true })).toHaveCount(1);
  await expect(page.getByText(/Local clock evidence is retained/)).toBeHidden();
  await confirm(page).check();
  await page.getByRole('textbox', { name: 'Completed activity', exact: true }).fill(cardio.replace('20:00', '43:99'));
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(importButton(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.count())).toBe(0);
});

test('same-day same-name walks retain identity and sort by observed local starts, not shared anchors', async ({ page }) => {
  const ids: Record<string, string> = {};
  for (const [time, intent] of [['15:00', 'Recovery'], ['07:00', 'Fitness'], ['17:00', 'Fitness']]) {
    await page.goto('/import-activity');
    await paste(page, cardio.replace('Recovery', intent) + `\nStart: ${time}`);
    const duplicate = page.getByRole('checkbox', { name: /^I reviewed possible duplicate/ });
    if (Object.keys(ids).length) {
      const review = page.getByRole('article', { name: 'Existing activity duplicate review' });
      const reviewText = (await review.allTextContents()).join(' ');
      const expectedExisting = time === '07:00'
        ? ['SYNTHETIC shared import', '2026-12-06', '3:00:00 PM', 'walk', 'recovery', '1.25 mi', '20:00']
        : ['SYNTHETIC shared import', '2026-12-06', '3:00:00 PM', 'walk', 'recovery', '7:00:00 AM', 'walk', 'fitness', '1.25 mi', '20:00'];
      for (const detail of expectedExisting) expect(reviewText).toContain(detail);
      await expect(confirm(page)).toBeDisabled();
      for (const checkbox of await duplicate.all()) await checkbox.check();
    }
    await confirm(page).check(); await importButton(page).click(); await saved(page);
    ids[time] = page.url().split('/').pop()!;
  }
  const rows = await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.toArray());
  expect(rows).toHaveLength(3); expect(new Set(rows.map(row => row.startedAt)).size).toBe(1);
  expect(rows.every(row => row.cardioEvidence?.storageAnchor?.observed === false)).toBe(true);
  await page.goto('/history');
  await expect(page.locator('[data-testid^="history-template:"]')).toHaveCount(3);
  expect(await page.locator('[data-testid^="history-template:"]').evaluateAll(elements => elements.map(el => el.getAttribute('data-testid')))).toEqual(['17:00', '15:00', '07:00'].map(time => 'history-template:' + ids[time]));
});

test('confirmed provider duplicates block import without override and link to the existing activity', async ({ page }) => {
  const text = cardio + '\nProvider: MapMyWalk\nProvider Workout ID: SYNTHETIC/Opaque:001\nStart: 07:00';
  async function supplyNamespace() {
    await page.getByText('Additional cardio source evidence', { exact: true }).click();
    await page.getByRole('textbox', { name: 'Provider identity namespace (optional)' }).fill('Synthetic-account');
  }
  await paste(page, text); await supplyNamespace(); await expect(confirm(page)).toBeEnabled();
  await confirm(page).check(); await importButton(page).click(); await saved(page);
  const savedUrl = page.url();
  await page.goto('/import-activity'); await paste(page, text); await supplyNamespace();
  await expect(page.getByText('This activity already exists and cannot be imported again.', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0); await expect(importButton(page)).toHaveCount(0);
  const review = page.getByRole('article', { name: 'Existing activity duplicate review' });
  for (const value of ['7:00:00 AM', 'MapMyWalk', 'SYNTHETIC/Opaque:001']) await expect(review).toContainText(value);
  await expect(review.getByText(/Session ID:/)).toBeHidden();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await review.getByRole('link', { name: 'View existing activity' }).click(); await expect(page).toHaveURL(savedUrl);
  expect(await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.count())).toBe(1);
});

test('Clear resets evidence, duplicate decisions, confirmations, bindings and pending previews without writes', async ({ page }) => {
  await paste(page, cardio); await confirm(page).check(); await importButton(page).click(); await saved(page);
  const before = await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.toArray());
  await page.goto('/import-activity');
  const input = page.getByRole('textbox', { name: 'Completed activity', exact: true });
  async function clearAndVerify() {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(input).toHaveValue('');
    await expect(page.getByRole('region', { name: 'Activity preview' })).toHaveCount(0);
    await expect(page.locator('p[role="status"]').filter({ hasText: 'Detected format:' })).toHaveCount(0); await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0); await expect(page.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByText('Additional cardio source evidence', { exact: true })).toHaveCount(0);
    await expect(importButton(page)).toHaveCount(0);
  }
  const rich = cardio + '\nEnergy: 20 kcal\nProvider: MapMyWalk\nProvider Workout ID: SYNTHETIC/Rich';
  await input.fill(rich);
  await page.getByText('Additional cardio source evidence', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Provider identity namespace (optional)' }).fill('Synthetic-account');
  await page.getByRole('textbox', { name: 'Energy estimate source', exact: true }).fill('Synthetic device');
  await page.getByRole('textbox', { name: 'Energy estimate calculation basis', exact: true }).fill('Confirmed device model');
  const duplicate = page.getByRole('checkbox', { name: /^I reviewed possible duplicate/ });
  await duplicate.check(); await confirm(page).check(); await clearAndVerify();
  await input.fill(rich); await page.getByText('Additional cardio source evidence', { exact: true }).click();
  for (const name of ['Provider identity namespace (optional)', 'Energy estimate source', 'Energy estimate calculation basis']) await expect(page.getByRole('textbox', { name, exact: true })).toHaveValue('');
  await expect(page.getByRole('alert').first()).toBeVisible(); await clearAndVerify();
  await paste(page, cardio); await expect(duplicate).not.toBeChecked(); await expect(confirm(page)).toBeDisabled(); await clearAndVerify();
  await input.fill(v1.replace('Version: 1', 'Version: 2'));
  await page.getByRole('combobox', { name: 'Exercise for occurrence 1', exact: true }).selectOption('press');
  await page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).selectOption('press');
  await expect(confirm(page)).toBeEnabled(); await confirm(page).check(); await clearAndVerify();
  await input.fill(v1.replace('Version: 1', 'Version: 2'));
  await expect(page.getByRole('combobox', { name: 'Exercise for occurrence 1', exact: true })).toHaveValue('');
  await expect(importButton(page)).toHaveCount(0); await clearAndVerify();
  // Clear while preparation is pending, then switch formats; late work cannot repopulate it.
  await input.fill(cardio); await clearAndVerify(); await input.fill(v1);
  await expect(page.locator('p[role="status"]').filter({ hasText: 'Detected format:' })).toContainText('V1 workout'); await expect(confirm(page)).toBeEnabled();
  expect(await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.toArray())).toEqual(before);
});

test('MapMyWalk connection check reports an expired or unauthorized session', async ({ page }) => {
  await page.route('**/api/mapmywalk/oauth/status', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) }));
  await page.getByRole('button', { name: 'Check connection', exact: true }).click();
  await expect(page.getByText('MapMyWalk authorization is required. Connect or reconnect to check the account.', { exact: true })).toBeVisible();
  await expect(page.getByText('Connection: disconnected', { exact: true })).toBeVisible();
});

test('MapMyWalk connection check treats an authorization redirect as disconnected', async ({ page }) => {
  await page.evaluate(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (String(input).includes('/api/mapmywalk/oauth/status')) {
        const response = new Response('<!doctype html><title>Sign in</title>', { headers: { 'content-type': 'text/html' } });
        Object.defineProperty(response, 'redirected', { value: true });
        return response;
      }
      return originalFetch(input, init);
    };
  });
  await page.getByRole('button', { name: 'Check connection', exact: true }).click();
  await expect(page.getByText('MapMyWalk authorization is required. Connect or reconnect to check the account.', { exact: true })).toBeVisible();
});

test('MapMyWalk connection check displays a successful connection result', async ({ page }) => {
  await page.route('**/api/mapmywalk/oauth/status', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ connected: true }) }));
  await page.getByRole('button', { name: 'Check connection', exact: true }).click();
  await expect(page.getByText('MapMyWalk is connected.', { exact: true })).toBeVisible();
  await expect(page.getByText('Connection: connected', { exact: true })).toBeVisible();
});

test('MapMyWalk connection check explains an HTML navigation-fallback response', async ({ page }) => {
  await page.route('**/api/mapmywalk/oauth/status', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>IronForge</title>' }));
  await page.getByRole('button', { name: 'Check connection', exact: true }).click();
  await expect(page.getByText('Received an unexpected HTML page instead of connection status. Refresh IronForge and try again.', { exact: true })).toBeVisible();
});

test('MapMyWalk connection check explains network failures', async ({ page }) => {
  await page.route('**/api/mapmywalk/oauth/status', route => route.abort('failed'));
  await page.getByRole('button', { name: 'Check connection', exact: true }).click();
  await expect(page.getByText('Could not reach IronForge. Check your network connection and try again.', { exact: true })).toBeVisible();
});

test('MapMyWalk blocks selection when any legacy duplicate findings exist', async ({ page }) => {
  const providerPage = structuredClone(mapMyWalkFixture);
  providerPage._embedded.workouts[0].start_datetime = '2026-11-12T13:30:00Z';
  providerPage._embedded.workouts[0].aggregates.distance_total = 3910;
  await page.route('**/api/mapmywalk/activities*', route => route.fulfill({ json: providerPage }));
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    for (const [index, durationSeconds] of [4800, 5500].entries()) await db.sessions.add({
      id: `synthetic-legacy-duplicate-${index}`, templateName: 'Legacy Walk', activityType: 'walk',
      startedAt: new Date('2026-11-12T08:00:00').getTime(), cardioMetrics: { distance: 3.91, distanceUnit: 'km', durationSeconds },
    } as any);
  });
  await page.getByLabel('Start date (default: last 14 days)').fill('2026-11-12');
  await page.getByLabel('End date (including today)').fill('2026-11-12');
  await page.getByRole('button', { name: 'Sync MapMyWalk', exact: true }).click();
  const checkbox = page.getByRole('checkbox').first();
  await expect(checkbox).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Import selected', exact: true })).toBeDisabled();
});

test('History display ordering is deterministic for unknown or incomparable clocks and preserves historical ordering', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { compareHistoryActivities, readableActivityDuration } = await import('/src/lib/activityImportPresentation.ts');
    const legacy = [{ id: 'older', startedAt: 10 }, { id: 'newer', startedAt: 20 }];
    const canonical = (id: string, start?: any) => ({ id, startedAt: 1796576400000, cardioEvidence: { version: '1.0' as const, completed: true as const, activityDate: '2026-12-06', provenance: { method: 'text' as const, source: 'Synthetic' }, ...(start ? { observedTimestamps: { start } } : {}) } });
    const rows = [canonical('unknown-b'), canonical('local-7', { kind: 'local', value: '2026-12-06T07:00:00' }), canonical('unknown-a'), canonical('other-zone', { kind: 'local', value: '2026-12-06T19:00:00', timeZone: 'Pacific/Honolulu' }), canonical('local-17', { kind: 'local', value: '2026-12-06T17:00:00' })];
    return { legacy: legacy.sort(compareHistoryActivities).map(r => r.id), forward: rows.slice().sort(compareHistoryActivities).map(r => r.id), reverse: rows.slice().reverse().sort(compareHistoryActivities).map(r => r.id), fractional: readableActivityDuration(2580.125) };
  });
  expect(result.legacy).toEqual(['newer', 'older']); expect(result.forward).toEqual(result.reverse);
  expect(result.forward.indexOf('local-17')).toBeLessThan(result.forward.indexOf('local-7'));
  expect(result.forward.slice(-2)).toEqual(['unknown-a', 'unknown-b']); expect(result.fractional).toBe('43:00.125');
});

test('Clear resets V1 exercise resolution, remembered alias and separate-exercise decisions', async ({ page }) => {
  await page.evaluate(async () => { await (await import('/src/db.ts')).db.exercises.update('row', { name: 'Lat Pulldown', normalizedName: 'lat pulldown' }); });
  const text = header + 'Lat Pull Down\nwork 50x10';
  const select = page.getByRole('combobox', { name: 'Existing exercise for Lat Pull Down' });
  const separate = page.getByRole('checkbox', { name: /^I reviewed possible exercise matches/ });
  await paste(page, text); await separate.check(); await confirm(page).check();
  await select.selectOption('row');
  await page.getByRole('checkbox', { name: 'Remember this name as an alias' }).check();
  await expect(confirm(page)).toBeEnabled(); await confirm(page).check();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(select).toHaveCount(0); await expect(separate).toHaveCount(0);
  await paste(page, text); await expect(select).toHaveValue('');
  await expect(separate).not.toBeChecked(); await expect(confirm(page)).toBeDisabled();
  await select.selectOption('row');
  await expect(page.getByRole('checkbox', { name: 'Remember this name as an alias' })).not.toBeChecked();
  const row = await page.evaluate(async () => (await import('/src/db.ts')).db.exercises.get('row'));
  expect(row?.aliases ?? []).toEqual([]);
  expect(await page.evaluate(async () => (await import('/src/db.ts')).db.sessions.count())).toBe(0);
});

test('320px and 390px layouts are readable with accessible controls and synthetic screenshots', async ({ page }, info) => {
  await paste(page, cardio);
  await expect(confirm(page)).toBeEnabled();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const textbox = page.getByRole('textbox', { name: 'Completed activity', exact: true });
    const bounds = await textbox.boundingBox(); expect(bounds!.width).toBeLessThanOrEqual(width);
    const buttonBounds = await importButton(page).boundingBox(); expect(buttonBounds!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => scrollTo(0, 0));
    fs.mkdirSync(output, { recursive: true }); await page.screenshot({ path: path.join(output, `cardio-${width}-${info.project.name}.png`), fullPage: true });
  }
});
