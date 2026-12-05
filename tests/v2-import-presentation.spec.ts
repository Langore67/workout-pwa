import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const DIR = reviewOutputDirectory('IRONFORGE_V2_PRESENTATION_DIRECTORY', 'ironforge-v2-presentation');
const header = 'IF Workout\nFormat Version: 2\nSession: V2 presentation probe\nDate: 2026-12-04\nStart: 08:00\nEnd: 09:00\n';
async function tables(page: Page) {
  return page.evaluate(async () => { const { db } = await import('/src/db.ts'); return Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()]))); });
}
async function bind(page: Page, index = 1, id = 'bench') {
  await page.getByRole('combobox', { name: `Exercise for occurrence ${index}`, exact: true }).selectOption(id);
  await page.getByRole('combobox', { name: `Track for occurrence ${index}`, exact: true }).selectOption(id);
}
async function preview(page: Page) {
  await page.getByRole('button', { name: 'Preview completed workout', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Read-only preview', exact: true })).toBeVisible();
}
test.beforeEach(async ({ page }) => {
  fs.mkdirSync(DIR, { recursive: true });
  await page.route('**/__v2-presentation', r => r.fulfill({ contentType: 'text/html', body: 'Disposable V2 presentation fixture' }));
  await page.goto('/__v2-presentation');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
    for (const [id, name, metricMode, trackingMode] of [
      ['bench', 'Bench Press', 'reps', 'weightedReps'], ['assisted', 'Assisted Pull Up', 'reps', 'weightedReps'],
      ['plank', 'Plank', 'time', 'timeSeconds'], ['walk', 'Walk', 'distance', 'timeSeconds'],
    ] as const) {
      await db.exercises.add({ id, name, metricMode, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1 });
      await db.tracks.add({ id, exerciseId: id, displayName: name, trackType: 'hypertrophy', trackingMode, warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 4, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    }
    await db.sessions.add({ id: 'source', startedAt: 1, endedAt: 10 });
    await db.sets.add({ id: 'source', sessionId: 'source', trackId: 'bench', setType: 'working', weight: 80, reps: 12, createdAt: 5 });
    await (await import('/src/prs.ts')).computeAndStorePRsForSession('source');
  });
  await page.goto('/import-workout-v2');
  await expect(page.getByRole('heading', { name: 'Import V2 workout' })).toBeVisible();
});

test('explicit bindings, read-only preview, invalidation and mobile measurements', async ({ page }, info) => {
  const text = header + 'Returned heading\nwork 0x4 @0 | verbatim 雪  \nObjective: Technique\nwork 95x6\npractice 45x5\nAssisted return\nwork BW-40x8 @2\nTimed return\nwork duration 01:30\nDistance return\nwork 1km\nSession Notes:\n  raw session note 雪  \nObjective: Ordinary';
  const before = await tables(page);
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(text);
  await expect(page.getByRole('button', { name: 'Preview completed workout', exact: true })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Exercise for occurrence 1', exact: true })).toHaveValue('');
  await bind(page);
  await bind(page, 2, 'assisted');
  await bind(page, 3, 'plank');
  await bind(page, 4, 'walk');
  await preview(page);
  const section = page.getByRole('region', { name: 'Read-only workout preview' });
  await expect(section).toContainText('Recorded load:0 lb');
  await expect(section).toContainText('RIR:0');
  await expect(section).toContainText('RIR:Not recorded');
  await expect(section).toContainText('Assistance magnitude:40 lb');
  await expect(section).toContainText('Recorded load:-40 lb');
  await expect(section).toContainText('Duration:90 s');
  await expect(section).toContainText('Distance:1000 m');
  await expect(section).toContainText('Technique development');
  await expect(page.getByTestId('v2-set-notes').first()).toHaveText('verbatim 雪  ');
  expect(await page.getByTestId('v2-session-notes').textContent()).toBe('  raw session note 雪  \nObjective: Ordinary');
  await section.getByText('Intent provenance and analytical context', { exact: true }).nth(1).click();
  await expect(section).toContainText('Technique development stays outside ordinary PR evidence.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await tables(page)).toEqual(before);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${DIR}/preview-${width}-${info.project.name}.png`, fullPage: true });
  }
  fs.writeFileSync(`${DIR}/read-only-${info.project.name}.json`, JSON.stringify({ allTablesExact: true, missingAndZeroDistinct: true, rawNotesExact: true, widths: [320, 390] }));
});

test('input and binding changes invalidate preview and confirmation', async ({ page }) => {
  const text = header + 'Returned heading\nwork 90x4';
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(text);
  await bind(page); await preview(page);
  const section = page.getByRole('region', { name: 'Read-only workout preview' });
  await page.getByRole('checkbox').check();
  await page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).selectOption('');
  await expect(section).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).selectOption('bench');
  await expect(section).toHaveCount(0);
  await preview(page);
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await page.getByRole('checkbox').check();
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(text + ' | changed');
  await expect(section).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Exercise for occurrence 1', exact: true })).toHaveValue('');
});

for (const [name, measurement, e1rm] of [['load-only', '90x4 @2', 'Checked; no improvement'], ['capped', '100x21', 'Not scored']] as const) test(`${name}: import uses committed awards and authoritative metric results`, async ({ page }, info) => {
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(header + 'Bench return\nwork ' + measurement);
  await bind(page); await preview(page);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Import completed workout', exact: true }).click();
  await expect(page.getByTestId('session-complete-ready')).toBeVisible();
  const awards = page.getByTestId('committed-pr-awards');
  await expect(awards).toContainText(name === 'load-only' ? 'Load: 90 × 4' : 'Load: 100 × 21');
  await expect(awards.getByText(/^Estimated 1RM/)).toHaveCount(0);
  if (name === 'load-only') await expect(awards.getByText(/^Volume:/)).toHaveCount(0);
  await page.getByText('PR check details', { exact: true }).click();
  await expect(page.getByTestId('completion-checks')).toContainText('Estimated 1RM: ' + e1rm);
  const result = await tables(page);
  expect(result.trackPrs.find((r: any) => r.trackId === 'bench').bestE1RMValue).toBe(112);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `${DIR}/${name}-${width}-${info.project.name}.png`, fullPage: true });
  }
  await page.reload();
  await expect(awards).toBeVisible();
  await expect(page.getByTestId('completion-checks')).toHaveCount(0);
  fs.writeFileSync(`${DIR}/${name}-${info.project.name}.json`, JSON.stringify(result));
});

test('validation errors and incompatible tracks never save records', async ({ page }) => {
  const before = await tables(page);
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(header + 'Returned heading\nwork 90x0');
  await expect(page.getByRole('alert')).toContainText('positive');
  await expect(page.getByRole('button', { name: 'Preview completed workout', exact: true })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(header + 'Returned heading\nwork 90x4');
  await page.getByRole('combobox', { name: 'Exercise for occurrence 1', exact: true }).selectOption('plank');
  await expect(page.getByRole('combobox', { name: 'Track for occurrence 1', exact: true }).locator('option')).toHaveCount(1);
  await expect(page.getByText('No compatible numeric track exists', { exact: false })).toBeVisible();
  await bind(page); await preview(page);
  await page.evaluate(async () => { const { db } = await import('/src/db.ts'); await db.tracks.update('bench', { trackingMode: 'checkbox' }); });
  await expect(page.getByRole('region', { name: 'Read-only workout preview' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview completed workout', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('no supported numeric');
  await page.evaluate(async () => { const { db } = await import('/src/db.ts'); await db.tracks.update('bench', { trackingMode: 'weightedReps' }); });
  expect(await tables(page)).toEqual(before);
});

test('execution references and overrides remain factual; exclusions stay neutral', async ({ page }, info) => {
  const text = header + 'Bench return\nObjective: Technique\nExecution: {"kind":"cohort","exerciseId":"bench","cohortId":"explicit-A"}\nwork 95x6\nwork 45x5 ; Intent: {"objective":"ordinary","executionStandard":{"kind":"unknown"},"exposure":"control"}';
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(text);
  await bind(page); await preview(page);
  const section = page.getByRole('region', { name: 'Read-only workout preview' });
  await expect(section).toContainText('Execution reference:bench / explicit-A');
  await expect(section).toContainText('Execution reference:Unknown');
  await section.getByText('Intent provenance and analytical context', { exact: true }).last().click();
  await expect(section).toContainText('set_override');
  await expect(section).toContainText('Practice and control work stay outside ordinary PR evidence.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => innerWidth));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${DIR}/execution-reference-${info.project.name}.png`, fullPage: true });
});

test('failed transaction rolls back, retry succeeds and duplicate is refused', async ({ page }, info) => {
  const text = header + 'Bench return\nwork 90x4\nwork 90x3';
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(text);
  await bind(page); await preview(page);
  const before = await tables(page);
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const add = db.sets.add.bind(db.sets); let calls = 0;
    db.sets.add = (...args: Parameters<typeof add>) => { if (++calls === 2) { db.sets.add = add; throw new Error('Synthetic storage failure'); } return add(...args); };
  });
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Import completed workout', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Synthetic storage failure');
  expect(await tables(page)).toEqual(before);
  await expect(page.getByTestId('session-complete-ready')).toHaveCount(0);
  await expect(page.getByTestId('committed-pr-awards')).toHaveCount(0);
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await page.screenshot({ path: `${DIR}/rollback-${info.project.name}.png`, fullPage: true });
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Import completed workout', exact: true }).click();
  await expect(page.getByTestId('session-complete-ready')).toBeVisible();
  const after = await tables(page);
  await page.goto('/import-workout-v2');
  await page.getByRole('textbox', { name: 'Completed V2 workout', exact: true }).fill(text);
  await bind(page); await preview(page); await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Import completed workout', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Duplicate session');
  expect(await tables(page)).toEqual(after);
  fs.writeFileSync(`${DIR}/transaction-${info.project.name}.json`, JSON.stringify({ rollbackExact: true, retryCommitted: true, duplicateUnchanged: true, failedTransactionNoSuccess: true }));
});

test('handoff link is outside copied evidence and public V1 is separate', async ({ page }) => {
  await page.goto('/');
  const help = page.getByTestId('isolated-return-help');
  await help.getByText('About the V2 workout return', { exact: true }).click();
  await help.getByRole('link', { name: 'Import V2 workout' }).click();
  await expect(page.getByTestId('isolated-v2-import')).toBeVisible();
  await page.goto('/paste-workout');
  await expect(page.getByTestId('isolated-v2-import')).toHaveCount(0);
});
