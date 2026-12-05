import { test, expect } from '@playwright/test';
import fs from 'node:fs';

test.use({ serviceWorkers: 'block' });
test.beforeEach(({}, info) => {
  test.skip(info.config.metadata.compiledReview !== true, 'Requires explicit playwright.e31.config.ts and prepared local compiled builds.');
});
test('same-origin disable preserves structured evidence, backup, PRs and analytical readers; unfinished work fails closed', async ({ page }) => {
  const origin = 'http://127.0.0.1:5196';
  let compiledOrigin = origin;
  const disabledManifest = JSON.parse(fs.readFileSync('coverage/i7e31/audit-disabled/.vite/manifest.json', 'utf8'));
  // Switch the served compiled artifact without changing browser origin/storage.
  // This is test transport only, never an application setting or production route.
  await page.route(`${origin}/**`, async route => {
    if (compiledOrigin === origin) return route.continue();
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/src/')) {
      const asset = disabledManifest[url.pathname.slice(1)]?.file;
      if (!asset) throw new Error(`Missing compiled audit entry ${url.pathname}`);
      const body = `export * from "/${asset}"; import * as entry from "/${asset}"; export default entry.default;`;
      await route.fulfill({ status: 200, contentType: 'application/javascript', body });
      return;
    }
    const response = await route.fetch({ url: `${compiledOrigin}${url.pathname}${url.search}`, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true })).toBeEnabled();
  const prepared = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const { importIfWorkoutV2ForIsolatedTest } = await import('/src/domain/import/ifWorkoutV2.ts');
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) if (t.name !== 'app_meta') await t.clear(); });
    await db.exercises.add({ id: 'bench', name: 'Bench Press', normalizedName: 'bench press', equipmentTags: [], movementPattern: 'push', createdAt: 1 });
    await db.tracks.add({ id: 'bench', exerciseId: 'bench', displayName: 'Bench Press', trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 4, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    const imported = await importIfWorkoutV2ForIsolatedTest('IF Workout\nFormat Version: 2\nSession: Activation lifecycle\nDate: 2026-12-04\nBench Press\nwork 100x8 @2 | Verbatim é🙂\nObjective: Technique\nwork 95x8\npractice 45x5\nSession Notes:\n  retained raw notes é🙂  ', [{ exerciseIndex: 0, exerciseId: 'bench', trackId: 'bench' }], { isolatedTest: true });
    await db.sessions.add({ id: 'unfinished', startedAt: Date.now() });
    await db.sessionItems.add({ id: 'unfinished', sessionId: 'unfinished', trackId: 'bench', orderIndex: 0, createdAt: 1 });
    await repo.setOccurrenceTrainingIntent('unfinished', { objective: 'technique_development', exposure: 'productive' });
    await repo.addTrainingIntentSet({ id: 'unfinished', sessionId: 'unfinished', trackId: 'bench', setType: 'working', weight: 45, reps: 5, createdAt: 1 }, 'unfinished');
    await db.app_meta.put({ key: 'ai.coaching.protocol.v1', valueJson: JSON.stringify({ protocolVersion: 'custom', instructionText: 'Saved literal instructions é🙂\nDo not replace.', updatedAt: 1 }), updatedAt: 1 });
    return { sessionId: imported.sessionId, awards: imported.prEvaluation.hits };
  });
  expect(prepared.awards).toHaveLength(1);
  const capture = () => page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const { buildTrainingExposureContext } = await import('/src/domain/training/trainingExposureContext.ts');
    const { resolvePRCandidate } = await import('/src/domain/sets/personalRecordEligibility.ts');
    const { computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { getAICoachingProtocol } = await import('/src/domain/coaching/aiCoachingProtocol.ts');
    const tables = Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const asOf = Date.parse('2026-12-04T23:00:00Z');
    const strength = await computeStrengthIndexAt(asOf, 28);
    tables.app_meta = await db.app_meta.toArray();
    return { tables, exposure: buildTrainingExposureContext({ ...tables, asOf } as any),
      strength,
      candidates: tables.sets.map((set: any) => resolvePRCandidate({ set, track: tables.tracks.find((t: any) => t.id === set.trackId), exercises: tables.exercises, sessionItems: tables.sessionItems })),
      savedInstructions: await getAICoachingProtocol() };
  });
  const before = await capture();
  await page.goto(`/session/${prepared.sessionId}`);
  await expect(page.getByTestId('training-intent:bench')).toBeVisible();
  // Real backup download uses the public UI and existing serializer.
  await page.goto('/export');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Backup DB (JSON)', exact: true }).click();
  const download = await downloadPromise, stream = await download.createReadStream();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const backupText = Buffer.concat(chunks).toString('utf8');
  const backup = JSON.parse(backupText);
  for (const key of ['sets', 'sessionItems', 'trackPrs', 'sessions', 'app_meta']) expect(backup.tables[key]).toEqual(before.tables[key]);
  compiledOrigin = 'http://127.0.0.1:5199';
  await page.goto(`/session/${prepared.sessionId}`);
  await expect(page.getByTestId('training-intent:bench')).toHaveCount(0);
  const after = await capture();
  for (const key of Object.keys(before.tables).filter(k => k !== 'appLogs')) expect(after.tables[key], key).toEqual(before.tables[key]);
  expect(after.exposure).toEqual(before.exposure);
  expect(after.strength).toEqual(before.strength);
  expect(after.candidates).toEqual(before.candidates);
  expect(after.savedInstructions).toEqual(before.savedInstructions);
  const denied = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const w = await import('/src/domain/sets/recordingIntentWorkflow.ts');
    const v2 = await import('/src/domain/import/ifWorkoutV2.ts');
    const { finalizeGymSessionWrites } = await import('/src/finalizeSession.ts');
    const { getGymCoachReturnInstructions } = await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
    const snapshot = async () => JSON.stringify(Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()]))));
    const before = await snapshot();
    const reject = async (fn: () => Promise<unknown>) => { try { await fn(); return ''; } catch (e) { return (e as Error).message; } };
    const errors = await Promise.all([
      reject(() => w.updateRecordingSetSafely('unfinished', { completedAt: Date.now() })),
      reject(() => finalizeGymSessionWrites('unfinished')),
      reject(() => v2.importIfWorkoutV2ForIsolatedTest('', [], { isolatedTest: true })),
    ]);
    return { enabled: w.TECHNIQUE_RECORDING_ENABLED, errors, exact: before === await snapshot(), instructions: getGymCoachReturnInstructions() };
  });
  expect(denied.enabled).toBe(false);
  expect(denied.errors.every(e => e.includes('inactive'))).toBe(true);
  expect(denied.exact).toBe(true);
  expect(denied.instructions).toContain('Format Version: 1');
  // Restore the actual enabled-build backup using the disabled build validator.
  await page.evaluate(async text => { await (await import('/src/dbBackup.ts')).restoreDbFromJsonText(text); }, backupText);
  const restored = await capture();
  for (const key of Object.keys(backup.tables).filter(k => k !== 'appLogs')) expect(restored.tables[key], key).toEqual(backup.tables[key]);
  expect(restored.exposure).toEqual(before.exposure);
  // Re-enable the same compatible build; retained unfinished work can complete.
  compiledOrigin = origin;
  await page.reload();
  await page.evaluate(async () => {
    const w = await import('/src/domain/sets/recordingIntentWorkflow.ts');
    await w.updateRecordingSetSafely('unfinished', { completedAt: Date.now() });
    await (await import('/src/finalizeSession.ts')).finalizeGymSessionWrites('unfinished');
  });
  fs.writeFileSync(`coverage/i7e31/lifecycle-${test.info().project.name}.json`, JSON.stringify({ sameOrigin: true, allNonLogTablesExact: true, structuredReadersExact: true, savedInstructionsExact: true, backupRestoredInDisabledBuild: true, unfinishedFailsClosed: true, reenableRecovery: true, denied }, null, 2));
});
