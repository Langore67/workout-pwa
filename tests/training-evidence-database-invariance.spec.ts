import { expect, test } from '@playwright/test';

const SESSION_ID = 'ifb043-database-invariance-session';

test('generating and copying reconciliation leaves every persisted synthetic database row unchanged', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__ifb043CopiedText = text; } },
    });
  });
  await page.goto('/dev');
  await expect(page.getByRole('heading', { name: 'DEV Diagnostics' })).toBeVisible();
  await page.evaluate(async sessionId => {
    const { db } = await import('/src/db.ts');
    await db.open();
    const at = Date.parse('2026-12-30T17:00:00.000Z');
    await db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) await table.clear();
      await db.exercises.add({ id: 'ifb043-exercise', name: 'Synthetic Row', normalizedName: 'synthetic row', metricMode: 'reps', movementPattern: 'pull', equipmentTags: [], createdAt: 1 } as any);
      await db.tracks.add({ id: 'ifb043-track', exerciseId: 'ifb043-exercise', displayName: 'Synthetic Row', trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 8, repMax: 12, restSecondsDefault: 90, createdAt: 1 } as any);
      await db.sessions.add({ id: sessionId, startedAt: at - 3600000, endedAt: at, templateName: 'Synthetic DB invariance' } as any);
      await db.sessionItems.add({ id: 'ifb043-session-item', sessionId, trackId: 'ifb043-track', orderIndex: 0, createdAt: at - 30000 } as any);
      await db.sets.add({ id: 'ifb043-set', sessionId, sessionItemId: 'ifb043-session-item', trackId: 'ifb043-track', createdAt: at - 10000, completedAt: at, setType: 'working', weight: 40, reps: 8 } as any);
    });
  }, SESSION_ID);

  await expect(page.locator('select').first().locator(`option[value="${SESSION_ID}"]`)).toHaveCount(1);
  await page.locator('select').first().selectOption(SESSION_ID);
  await expect(page.locator('select').first()).toHaveValue(SESSION_ID);
  const persistedBefore = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return JSON.stringify(await Promise.all(db.tables.map(async table => [table.name, (await table.toArray()).slice().sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))])));
  });

  await page.getByRole('button', { name: 'Reconcile session evidence' }).click();
  const reportText = await page.getByRole('textbox', { name: 'Training evidence reconciliation JSON' }).inputValue();
  const report = JSON.parse(reportText);
  expect(report.counts).toMatchObject({ persistedSets: 1, workingSets: 1, trainingExposureQualifyingSets: 1 });
  expect(report.rows[0].setId).toBe('ifb043-set');

  await page.getByRole('button', { name: 'Copy reconciliation JSON' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__ifb043CopiedText)).toBe(reportText);
  const persistedAfter = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return JSON.stringify(await Promise.all(db.tables.map(async table => [table.name, (await table.toArray()).slice().sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))])));
  });
  expect(persistedAfter).toBe(persistedBefore);
});
