import { test, expect } from '@playwright/test';
test('production-style server cannot enable structured PR awards through the explicit isolated option', async ({ page }) => {
  await page.route('**/__pr-disabled*', route => route.fulfill({ contentType: 'text/html', body: '<html>Inactive PR capability</html>' }));
  await page.goto('/__pr-disabled?VITE_E2E=1&structuredAwards=true');
  const r = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); const prs = await import('/src/prs.ts');
    const { TECHNIQUE_RECORDING_ENABLED } = await import('/src/domain/sets/recordingIntentWorkflow.ts');
    if (TECHNIQUE_RECORDING_ENABLED) return { e2e: true };
    localStorage.setItem('VITE_E2E', '1'); localStorage.setItem('structuredAwards', 'true');
    await db.open();
    await db.app_meta.bulkPut(['VITE_E2E', 'structuredAwards', 'techniqueRecording'].map(key => ({ key, valueJson: 'true', updatedAt: 1 })));
    const before = JSON.stringify(await Promise.all(db.tables.map(t => t.toArray()))); const errors: string[] = [];
    for (const options of [{ isolatedStructuredAwards: true }, { structuredWorkflow: 'gym' }, { structuredWorkflow: 'v2Import' }] as const) {
      try { await prs.computeAndStorePRsForSession('no-session', options as any); } catch (e) { errors.push((e as Error).message); }
    }
    return { e2e: false, errors, unchanged: before === JSON.stringify(await Promise.all(db.tables.map(t => t.toArray()))) };
  });
  test.skip(r.e2e, 'Requires an ordinary non-E2E server.'); expect(r.errors).toHaveLength(3); expect(r.errors!.every(e => e.includes('inactive'))).toBe(true); expect(r.unchanged).toBe(true);
});
