import { test, expect } from '@playwright/test';

test('direct V2 screen, storage, preference and URL attempts cannot activate the interface', async ({ page }) => {
  const production = process.env.IRONFORGE_E22_PRODUCTION_URL;
  const base = production ?? '';
  await page.addInitScript(() => {
    localStorage.setItem('VITE_E2E', '1');
    localStorage.setItem('techniqueEnabled', 'true');
    localStorage.setItem('V2_ISOLATED_IMPORT_ENABLED', 'true');
  });
  await page.goto(`${base}/?VITE_E2E=1&technique=1&formatVersion=2`);
  // WebKit can list a database before the application's schema upgrade commits.
  // Wait for the actual store before attempting the same preference-bypass probe.
  await page.waitForFunction(async () => {
    if (!(await indexedDB.databases()).some(db => db.name === 'workout_mvp_db')) return false;
    return new Promise<boolean>((resolve, reject) => {
      const request = indexedDB.open('workout_mvp_db');
      request.onsuccess = () => { const ready = request.result.objectStoreNames.contains('app_meta'); request.result.close(); resolve(ready); };
      request.onerror = () => reject(request.error);
    });
  });
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('workout_mvp_db'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('app_meta', 'readwrite');
      tx.objectStore('app_meta').put({ key: 'techniqueEnabled', valueJson: 'true', updatedAt: Date.now() });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    }); db.close();
  });
  await page.goto(`${base}/import-workout-v2?VITE_E2E=1&formatVersion=2`);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('isolated-v2-import')).toHaveCount(0);
  await expect(page.getByTestId('v2-formatting-help')).toHaveCount(0);
  await expect(page.getByTestId('isolated-return-help')).toHaveCount(0);
  await page.getByRole('button', { name: /^More/ }).click();
  await expect(page.getByRole('link', { name: 'Import V2 workout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Paste Workout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Import Activity', exact: true })).toBeVisible();
  if (!production) {
    const gate = await page.evaluate(async () => {
      const v2 = await import('/src/domain/import/ifWorkoutV2.ts');
      try { await v2.importIfWorkoutV2ForIsolatedTest('', [], { isolatedTest: true }); return 'activated'; }
      catch (e) { return (e as Error).message; }
    });
    expect(gate).toContain('inactive');
  }
});
