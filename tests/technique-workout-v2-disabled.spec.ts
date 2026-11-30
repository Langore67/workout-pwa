import { test, expect } from '@playwright/test';

test('ordinary production-style server cannot activate V2 import', async ({ page }) => {
  await page.route('**/__v2-disabled', r => r.fulfill({ contentType: 'text/html', body: '<html>Inactive capability</html>' }));
  await page.goto('/__v2-disabled');
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const { V2_ISOLATED_IMPORT_ENABLED, importIfWorkoutV2ForIsolatedTest } = await import('/src/domain/import/ifWorkoutV2.ts');
    if (V2_ISOLATED_IMPORT_ENABLED) return { e2e: true };
    await db.open();
    const records = async () => JSON.stringify(await Promise.all(db.tables.map(t => t.toArray())));
    const before = await records();
    let error = '';
    try { await importIfWorkoutV2ForIsolatedTest('IF Workout\nFormat Version: 2', [], { isolatedTest: true }); }
    catch (e) { error = (e as Error).message; }
    return { e2e: false, error, unchanged: before === await records() };
  });
  test.skip(result.e2e, 'Use an ordinary non-E2E server for the negative build-capability check.');
  expect(result.error).toContain('inactive');
  expect(result.unchanged).toBe(true);
});
