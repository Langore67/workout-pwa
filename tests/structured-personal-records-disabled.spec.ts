import { test, expect } from '@playwright/test';
test('production-style server cannot enable structured PR awards through the explicit isolated option', async ({ page }) => {
  await page.route('**/__pr-disabled', route => route.fulfill({ contentType: 'text/html', body: '<html>Inactive PR capability</html>' }));
  await page.goto('/__pr-disabled');
  const r = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); const prs = await import('/src/prs.ts');
    const { TECHNIQUE_RECORDING_ENABLED } = await import('/src/domain/sets/recordingIntentWorkflow.ts');
    if (TECHNIQUE_RECORDING_ENABLED) return { e2e: true };
    await db.open(); const before = JSON.stringify(await db.trackPrs.toArray()); let error = '';
    try { await prs.computeAndStorePRsForSession('no-session', { isolatedStructuredAwards: true }); } catch (e) { error = (e as Error).message; }
    return { e2e: false, error, unchanged: before === JSON.stringify(await db.trackPrs.toArray()) };
  });
  test.skip(r.e2e, 'Requires an ordinary non-E2E server.'); expect(r.error).toContain('inactive'); expect(r.unchanged).toBe(true);
});
