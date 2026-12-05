import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { dryRunMaintenanceScript } from '../src/domain/maintenance/dryRunMaintenanceScript';

// Separate current-data audit. Never changes the frozen historical fixture,
// projects taxonomy into a backup, or runs maintenance against any database.
test('post-maintenance backup is already satisfied and capability activation preserves historical analytical evidence', async ({ browser }, info) => {
  test.skip(!process.env.IRONFORGE_E31_POST_MAINTENANCE_BACKUP, 'Requires a fresh exported production backup after the approved maintenance.');
  test.setTimeout(900000);
  const file = process.env.IRONFORGE_E31_POST_MAINTENANCE_BACKUP!;
  const bytes = fs.readFileSync(file), backup = JSON.parse(bytes.toString('utf8'));
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex').toUpperCase();
  const artifact = JSON.parse(fs.readFileSync('maintenance/carry-pallof-taxonomy-2026-12-04.approved.json', 'utf8'));
  expect(sha(bytes)).not.toBe(artifact.sourceBackup.sha256);
  expect(Date.parse(backup.meta.exportedAt)).toBeGreaterThan(Date.parse(artifact.sourceBackup.exportedAt));
  const dryRun = await dryRunMaintenanceScript({ name: backup.meta.dbName, verno: 19, table: name => ({
    get: async key => backup.tables[name]?.find((row: any) => row.id === key), count: async () => backup.tables[name]?.length ?? 0,
  }) }, artifact);
  expect(dryRun).toMatchObject({ wouldChangeCount: 0, alreadySatisfiedCount: 12, conflictCount: 0, invalidCount: 0, notFoundCount: 0 });
  expect(dryRun.preconditionErrors).toEqual([]);
  const captures: any[] = [];
  for (const [variant, port] of [['disabled', 5199], ['enabled', 5196]] as const) {
    const context = await browser.newContext({ timezoneId: 'America/New_York', serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      await page.route('**/__post-maintenance', route => route.fulfill({ contentType: 'text/html', body: 'Disposable current-backup audit' }));
      await page.goto(`http://127.0.0.1:${port}/__post-maintenance`);
      const capture = await page.evaluate(async backup => {
        const { db } = await import('/src/db.ts');
        const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
        const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
        const { computeStrengthTrend, computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
        const { buildTrainingExposureContext } = await import('/src/domain/training/trainingExposureContext.ts');
        const { previewPRsForSession } = await import('/src/prs.ts');
        const { V2_ISOLATED_IMPORT_ENABLED } = await import('/src/domain/import/isolatedStructuredTrainingCapability.ts');
        const originalNow = Date.now, asOf = Date.parse(backup.meta.exportedAt);
        Date.now = () => asOf;
        try {
          await restoreDbFromJsonText(JSON.stringify(backup));
          const records = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
          const before = await records();
          const metrics = await buildCoachExportMetrics();
          const trend = await computeStrengthTrend(52, 28);
          const current = await computeStrengthIndexAt(asOf, 28);
          const prior = await computeStrengthIndexAt(asOf - 14 * 86400000, 28);
          const exposure = buildTrainingExposureContext({ ...backup.tables, asOf });
          const prPreviews = [];
          for (const session of backup.tables.sessions) prPreviews.push({ sessionId: session.id, result: await previewPRsForSession(session.id) });
          return { enabled: V2_ISOLATED_IMPORT_ENABLED, metrics, trend, current, prior, exposure, prPreviews,
            recordCounts: Object.fromEntries(Object.entries(before).map(([name, rows]) => [name, (rows as any[]).length])),
            exactAfterRestore: Object.keys(backup.tables).filter(k => k !== 'appLogs').every(k => JSON.stringify(before[k]) === JSON.stringify(backup.tables[k])),
            recordsUnchangedByReaders: JSON.stringify(before) === JSON.stringify(await records()) };
        } finally { Date.now = originalNow; }
      }, backup);
      expect(capture.enabled).toBe(variant === 'enabled');
      expect(capture.exactAfterRestore).toBe(true);
      expect(capture.recordsUnchangedByReaders).toBe(true);
      captures.push(capture);
    } finally { await context.close(); }
  }
  const [{ enabled: _off, ...disabled }, { enabled: _on, ...enabled }] = captures;
  expect(enabled).toEqual(disabled);
  expect(sha(fs.readFileSync(file))).toBe(sha(bytes));
  fs.writeFileSync(`coverage/i7e31/post-maintenance-${info.project.name}.json`, JSON.stringify({ backupSha256: sha(bytes), exportedAt: backup.meta.exportedAt, maintenanceAlreadySatisfied: 12, recordsUnchanged: true, analyticalEvidenceExact: true, capture: enabled }, null, 2));
});
