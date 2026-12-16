import { expect, test, type Page } from '@playwright/test';

const unique = `IF Preview ${Date.now().toString(36)}`;

async function waitForStart(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('gym-coach-handoff')).toBeVisible();
  await expect(page.getByTestId('gym-coach-handoff')).toContainText('Coach context current', { timeout: 45_000 });
  await expect(page.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true })).toBeEnabled();
}

async function guardDatabaseWrites(page: Page) {
  await page.evaluate(() => {
    const prototype = IDBDatabase.prototype;
    const original = prototype.transaction;
    (window as any).__previewDbWriteAttempts = 0;
    (window as any).__denyPreviewDbWrites = true;
    prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      const mode = typeof args[1] === 'string' ? args[1] : (args[1] as IDBTransactionOptions | undefined)?.mode ?? 'readonly';
      if ((window as any).__denyPreviewDbWrites && mode !== 'readonly') {
        (window as any).__previewDbWriteAttempts += 1;
        throw new Error(`Unexpected ${mode} transaction during export acceptance`);
      }
      return original.apply(this, args as any);
    };
  });
}

async function copiedHandoff(page: Page) {
  await guardDatabaseWrites(page);
  const handoff = page.getByTestId('gym-coach-handoff');
  await handoff.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).click();
  await expect(handoff.getByRole('status')).toContainText('Gym Coach Handoff copied');
  const advanced = handoff.getByRole('button', { name: 'Advanced / Preview' });
  if (await advanced.count()) await advanced.click();
  const text = await handoff.getByLabel('Gym Coach Handoff preview').inputValue();
  expect(text).toContain('IF WORKOUT VERSION 2 RETURN CONTRACT');
  expect(await page.evaluate(() => (window as any).__previewCopied)).toBe(text);
  const writeAttempts = await page.evaluate(() => {
    (window as any).__denyPreviewDbWrites = false;
    return (window as any).__previewDbWriteAttempts ?? 0;
  });
  expect(writeAttempts).toBe(0);
  return text;
}

function plannedSection(text: string) {
  return text.match(/Planned Workout Templates\n[\s\S]*?\n\n/)?.[0] ?? '';
}

async function createTemplateThroughUi(page: Page, name: string, exercises: string[]) {
  await page.getByRole('link', { name: 'Templates', exact: true }).click();
  page.once('dialog', dialog => dialog.accept(name));
  await page.getByRole('button', { name: 'New Template', exact: true }).click();
  const dialog = page.locator('.modal-card').filter({ hasText: `Edit: ${name}` });
  await expect(dialog.getByText(`Edit: ${name}`)).toBeVisible();
  for (const [index, exercise] of exercises.entries()) {
    const search = dialog.getByPlaceholder(/Search exercises/i);
    await search.fill(exercise);
    await dialog.getByRole('button', { name: 'Add', exact: true }).first().click();
    const exerciseList = dialog.locator('.card').filter({ hasText: 'Exercises in this template' });
    await expect(exerciseList.getByText(exercise, { exact: true })).toBeVisible();
    await expect(dialog.getByText(`${index + 1} exercise(s)`, { exact: true })).toBeVisible();
  }
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('.card').filter({ hasText: name }).last()).toContainText(`${exercises.length} exercise(s)`);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__previewCopied = text; } },
    });
  });
});

test('Preview Scenario A: an isolated empty browser context exports no templates', async ({ page }) => {
  await waitForStart(page);
  expect(new URL(page.url()).origin).toBe('https://b72dd5e4.workout-pwa-968.pages.dev');
  const handoff = await copiedHandoff(page);
  expect(plannedSection(handoff)).toContain('Templates: none.');
  expect(await page.evaluate(() => (window as any).__previewCopied)).toBe(handoff);
});

test('Preview Scenarios B–F: UI creation, fresh handoff, archive, reload, parity and evidence isolation', async ({ page }) => {
  await waitForStart(page);
  expect(new URL(page.url()).origin).toBe('https://b72dd5e4.workout-pwa-968.pages.dev');
  const before = await copiedHandoff(page);
  expect(plannedSection(before)).toContain('Templates: none.');

  const m1 = `${unique} M1`;
  const exerciseA = `${unique} Squat`;
  const exerciseB = `${unique} Row`;
  await createTemplateThroughUi(page, m1, [exerciseA, exerciseB]);
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await waitForStart(page);
  const afterM1 = await copiedHandoff(page);
  const sectionM1 = plannedSection(afterM1);
  expect(sectionM1).toContain(m1);
  expect(sectionM1).toContain(exerciseA);
  expect(sectionM1).toContain(exerciseB);
  expect(sectionM1.indexOf(exerciseA)).toBeLessThan(sectionM1.indexOf(exerciseB));
  expect(sectionM1).toContain('"workingSets":3');
  expect(sectionM1).toContain('"repMin":3');
  expect(sectionM1).toContain('"repMax":6');
  const itemRows = sectionM1.split('\n').filter(line => line.startsWith('Item ')).map(line => JSON.parse(line.slice(5)));
  expect(itemRows).toHaveLength(2);
  expect(itemRows.map((item: any) => item.exerciseName)).toEqual([exerciseA, exerciseB]);
  expect(itemRows.every((item: any) => item.canonicalExerciseId && item.trackId)).toBe(true);
  expect(new Set(itemRows.map((item: any) => item.canonicalExerciseId)).size).toBe(2);

  const m2 = `${unique} M2`;
  const exerciseC = `${unique} Press`;
  await createTemplateThroughUi(page, m2, [exerciseC]);
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await waitForStart(page);
  const afterM2 = await copiedHandoff(page);
  expect(plannedSection(afterM2)).toContain(m1);
  expect(plannedSection(afterM2)).toContain(m2);
  expect(plannedSection(afterM2)).toContain(exerciseC);

  await page.getByRole('link', { name: 'Templates', exact: true }).click();
  const m2Card = page.getByText(m2, { exact: true }).locator('xpath=ancestor::div[contains(@class,"card")][1]');
  await m2Card.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await waitForStart(page);
  const afterArchive = await copiedHandoff(page);
  expect(plannedSection(afterArchive)).toContain(m1);
  expect(plannedSection(afterArchive)).not.toContain(m2);

  await page.reload();
  await waitForStart(page);
  const afterReload = await copiedHandoff(page);
  expect(plannedSection(afterReload)).toContain(m1);
  expect(plannedSection(afterReload)).toContain(exerciseA);
  expect(plannedSection(afterReload)).toContain(exerciseB);
  expect(plannedSection(afterReload)).not.toContain(m2);

  await page.getByRole('link', { name: 'Progress', exact: true }).click();
  await page.getByRole('button', { name: 'Copy Coach Export', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__previewCopied ?? '')).toContain(m1);
  const progressExport = await page.evaluate(() => (window as any).__previewCopied as string);
  await waitForStart(page);
  const startExport = await copiedHandoff(page);
  expect(plannedSection(progressExport)).toBe(plannedSection(startExport));
  const handoff = page.getByTestId('gym-coach-handoff');
  await handoff.getByRole('button', { name: 'Copy Coaching Instructions', exact: true }).click();
  await expect(handoff.getByRole('status')).toContainText('Coaching instructions copied');
  const instructions = await page.evaluate(() => (window as any).__previewCopied as string);
  expect(instructions).toContain('# IRONFORGE COACHING PROTOCOL V2.0');
  expect(instructions).not.toMatch(/Planned Workout Templates|IronForge Coach Export|Gym Coach Handoff/);

  // The only persisted writes in this flow are the intentional template,
  // exercise and track creations and M2 archive through their UI controls.
  // Completed-session/sets/PR evidence must remain absent in this fresh context.
  const evidenceCounts = await page.evaluate(async () => {
    const request = indexedDB.open('workout_mvp_db');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const storeNames = ['sessions', 'sets', 'trackPrs'];
    const counts = await Promise.all(storeNames.map(name => new Promise<number>((resolve, reject) => {
      if (!db.objectStoreNames.contains(name)) return resolve(0);
      const tx = db.transaction(name, 'readonly');
      const count = tx.objectStore(name).count();
      count.onsuccess = () => resolve(count.result);
      count.onerror = () => reject(count.error);
    })));
    db.close();
    return Object.fromEntries(storeNames.map((name, index) => [name, counts[index]]));
  });
  expect(evidenceCounts).toEqual({ sessions: 0, sets: 0, trackPrs: 0 });
});
