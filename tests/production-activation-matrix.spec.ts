import { test, expect } from '@playwright/test';
import fs from 'node:fs';

test.use({ serviceWorkers: 'block' });
test.beforeEach(({}, info) => {
  test.skip(info.config.metadata.compiledReview !== true, 'Requires explicit playwright.e31.config.ts and prepared local compiled builds.');
});
for (const [variant, port, enabled] of [['disabled', 5203, false], ['missing', 5201, false], ['enabled', 5198, true], ['e2e-only', 5202, false]] as const) {
  test(`compiled ${variant}: entry points, instructions, V1, seed isolation and no runtime bypass`, async ({ page }) => {
    await page.addInitScript(() => {
      for (const key of ['VITE_E2E', 'VITE_STRUCTURED_TRAINING_ENABLED', 'V2_ISOLATED_IMPORT_ENABLED']) localStorage.setItem(key, '1');
    });
    const origin = `http://127.0.0.1:${port}`;
    await page.goto(`${origin}/?VITE_STRUCTURED_TRAINING_ENABLED=1&VITE_E2E=1`);
    await expect(page.getByTestId('gym-coach-handoff')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.__db)).toBeUndefined();
    const seeded = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('workout_mvp_db'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const read = (name: string) => new Promise<any[]>((resolve, reject) => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      const exercises = await read('exercises'), templates = await read('templates');
      db.close(); return [...exercises, ...templates].filter(r => ['Test Exercise', 'E2E Template'].includes(r.name));
    });
    expect(seeded).toEqual([]);
    const help = page.getByTestId('isolated-return-help');
    await expect(help).toHaveCount(enabled ? 1 : 0);
    await page.getByRole('button', { name: 'Advanced / Preview', exact: true }).click();
    const preview = page.getByLabel('Gym Coach Handoff preview');
    await expect(preview).not.toHaveValue('');
    const handoff = await preview.inputValue();
    expect(handoff.includes('IF WORKOUT VERSION 2 RETURN CONTRACT')).toBe(enabled);
    if (!enabled) expect(handoff).toContain('Format Version: 1');
    expect(handoff).not.toContain('DEV/E2E only');
    await page.goto(`${origin}/import-workout-v2`);
    if (enabled) await expect(page.getByRole('heading', { name: 'Import V2 workout', exact: true })).toBeVisible();
    else await expect(page).toHaveURL(`${origin}/`);
    await page.goto(`${origin}/paste-workout`);
    await expect(page.getByRole('heading', { name: /Paste Workout/ }).first()).toBeVisible();
    // A clean production artifact cannot serve the supplemental audit entry.
    expect((await page.request.get(`${origin}/src/domain/import/ifWorkoutV2.ts`)).status()).toBe(404);
    fs.mkdirSync('coverage/i7e31/matrix', { recursive: true });
    fs.writeFileSync(`coverage/i7e31/matrix/${variant}-${test.info().project.name}.json`, JSON.stringify({ variant, enabled, noE2ESeeds: true, runtimeBypassAbsent: true, v1SurfacePresent: true, cleanArtifact: true }));
  });
}
