import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const output = reviewOutputDirectory('IRONFORGE_ACTIVITY_SCREENSHOTS', 'ironforge-activity-ui');
const header = 'IF Workout\nFormat Version: 1\nSession: SYNTHETIC shared import\nDate: 2026-12-06\n';
const v1 = header + 'Synthetic Press\nwork 95x8 @2';
const cardio = header + 'Activity Type: Walk\nIntent: Recovery\nDistance: 1.25 mi\nActive Duration: 20:00\nElapsed Duration: 22:30\nDuration: 21:00\nSource: Synthetic watch';
const confirm = (page: Page) => page.getByRole('checkbox', { name: /^I confirm the detected format/ });
const importButton = (page: Page) => page.getByRole('button', { name: 'Import activity', exact: true });
async function paste(page: Page, text: string) {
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
  await expect(page.getByRole('status')).toContainText(detected);
  await expect(importButton(page)).toBeDisabled();
  if (name.includes('cardio')) await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(confirm(page)).toBeEnabled(); await confirm(page).check(); await importButton(page).click(); await saved(page);
  await page.goto('/history');
  await expect(page.getByText('SYNTHETIC shared import', { exact: true }).first()).toBeVisible();
});

test('V2 bindings, structured intent and confirmation use the shared interface', async ({ page }) => {
  await paste(page, v1.replace('Version: 1', 'Version: 2').replace('work 95x8 @2', 'Objective: Technique\nwork 95x8 @2') + '\nSeated Cable Row\nwork 50x10');
  await expect(page.getByRole('status')).toContainText('V2 strength workout');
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
  await expect(page.getByRole('status')).toContainText('V2 strength workout');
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
  await expect(preview).toContainText('Storage anchor (not observed)'); await expect(preview).toContainText('Observed start: 2026-12-06T08:00:00 (local)');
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
