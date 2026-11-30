import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
test('technique contract and storage preserve frozen production evidence and all records', async ({ page }, info) => {
  const auditDirectory = process.env.IRONFORGE_I7D3_AUDIT ?? process.env.IRONFORGE_I7D2_AUDIT ?? process.env.IRONFORGE_I7D1_AUDIT ?? process.env.IRONFORGE_I7C3_AUDIT ?? process.env.IRONFORGE_I7C2_AUDIT ?? process.env.IRONFORGE_I7C1_AUDIT ?? process.env.IRONFORGE_I7B_AUDIT;
  test.skip(!auditDirectory, 'Opt-in private production-backup audit.');
  test.setTimeout(900000);
  const directory = path.resolve(auditDirectory!);
  expect(path.relative(process.cwd(), directory).startsWith('..')).toBe(true);
  const file = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
  const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex').toUpperCase();
  const expectedHash = '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39';
  const raw = fs.readFileSync(file, 'utf8');
  expect(hash(raw)).toBe(expectedHash);
  const baselineFile = process.env.IRONFORGE_I7D3_AUDIT
    ? `C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d2-review/invariance-${info.project.name}.json`
    : process.env.IRONFORGE_I7D2_AUDIT
    ? `C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d1-review/invariance-${info.project.name}.json`
    : process.env.IRONFORGE_I7D1_AUDIT
    ? `C:/Users/jeffa/AppData/Local/Temp/ironforge-i7c3-review/invariance-${info.project.name}.json`
    : process.env.IRONFORGE_I7C3_AUDIT
    ? `C:/Users/jeffa/AppData/Local/Temp/ironforge-i7c2-review/invariance-${info.project.name}.json`
    : process.env.IRONFORGE_I7C2_AUDIT
    ? `C:/Users/jeffa/AppData/Local/Temp/ironforge-i7c1-review/invariance-${info.project.name}.json`
    : process.env.IRONFORGE_I7C1_AUDIT
    ? `C:/Users/jeffa/AppData/Local/Temp/ironforge-i7b-review/invariance-${info.project.name}.json`
    : `C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/i1-e/comparison-${info.project.name}.json`;
  const baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  // No app startup, live DB, PR recomputation or historical metadata mutation.
  await page.route('**/__i7b-audit', route => route.fulfill({ contentType: 'text/html', body: '<html><body>Isolated contract audit</body></html>' }));
  await page.routeWebSocket('**/*', () => {});
  page.on('console', message => { if (message.text().startsWith('I7B')) console.log(message.text()); });
  await page.goto('/__i7b-audit');
  const result = await page.evaluate(async backup => {
    const { db } = await import('/src/db.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const { formatCoachReportText } = await import('/src/lib/coachReport/formatCoachReportText.ts');
    const { computeStrengthTrend, computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildTrainingExposureEventSource } = await import('/src/domain/training/trainingExposureContext.ts');
    const { resolvePerformedSetIntent } = await import('/src/domain/sets/performedSetIntent.ts');
    const { assertTrainingIntentRecords } = await import('/src/domain/sets/persistedTrainingIntent.ts');
    assertTrainingIntentRecords({ ...backup.tables, sessionItems: backup.tables.sessionItems ?? [] });
    await db.open();
    await db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) {
        console.log(`I7B restore ${table.name}`);
        await table.clear();
        const rows = backup.tables[table.name] ?? [];
        for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200));
      }
    });
    const records = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const originalRecords = JSON.stringify(await records());
    const intentMetadataCount = (await db.sets.toArray()).filter(s => s.trainingIntent !== undefined).length
      + (await db.sessionItems.toArray()).filter(i => i.trainingIntent !== undefined).length;
    const originalInput = JSON.stringify(backup.tables);
    const input = { ...backup.tables, asOf: Date.parse('2026-11-27T13:51:00.000Z') };
    const tracks = new Map(input.tracks.map((t: any) => [t.id, t]));
    const sourceBefore = buildTrainingExposureEventSource(input);
    const contract = await import('/src/domain/sets/techniqueTrainingContract.ts');
    const resolutions = input.sets.map((set: any) => {
      const track: any = tracks.get(set.trackId);
      return contract.resolvePerformedTrainingContract({ exerciseId: track?.exerciseId ?? 'unresolved', set, track });
    });
    const historicalTechnique = resolutions.filter((r: any) => r.legacy.intent === 'technique');
    const techniqueIds = new Set(input.sets.filter((_: any, i: number) => resolutions[i].legacy.intent === 'technique').map((s: any) => s.id));
    const sourceAfter = buildTrainingExposureEventSource(input);
    const legacyIntentsEqual = resolutions.every((r: any, i: number) => r.legacy.intent === resolvePerformedSetIntent(input.sets[i], tracks.get(input.sets[i].trackId) as any));
    const intentStats = {
      storedSets: input.sets.length, historicalTechnique: historicalTechnique.length,
      historicalTechniqueQualifyingCandidates: historicalTechnique.filter((r: any) => contract.decideTrainingEligibility(r).qualifyingExposure !== 'excluded').length,
      historicalTechniqueQualifyingEvents: sourceAfter.events.filter(e => techniqueIds.has(e.setId) && e.kind !== 'control').length,
      legacyIntentsEqual, eventSourceEqual: JSON.stringify(sourceBefore) === JSON.stringify(sourceAfter),
      inputUnchanged: JSON.stringify(backup.tables) === originalInput,
    };
    const now = Date.now;
    Date.now = () => input.asOf;
    try {
      console.log('I7B metrics');
      const metrics = await buildCoachExportMetrics();
      const state = buildCoachStateFromExportMetrics(metrics);
      const report = buildCoachReport({ metrics, coachState: state, generatedAt: input.asOf });
      console.log('I7B 52-week strength trend');
      const comparableAudit = backup.__comparableAudit
        ? await (await import('/tests/helpers/comparableStrengthAudit.ts')).auditFrozenComparableStrength(input)
        : undefined;
      const strengthAudit = backup.__strengthAudit
        ? await (await import('/tests/helpers/strengthSignalAudit.ts')).auditFrozenStrengthSignal(input)
        : undefined;
      return { comparableAudit, strengthAudit, legacyEventShapeUnchanged: sourceAfter.events.every(e => !('trainingContext' in e)), intentStats, intentMetadataCount, schemaVersion: db.verno, metrics, state, report, text: formatCoachReportText(report),
        trend: strengthAudit?.trend ?? await computeStrengthTrend(52, 28), current: strengthAudit?.current ?? await computeStrengthIndexAt(input.asOf, 28),
        prior: strengthAudit?.prior ?? await computeStrengthIndexAt(input.asOf - 14 * 86400000, 28),
        recordsUnchanged: JSON.stringify(await records()) === originalRecords };
    } finally { Date.now = now; }
  }, { ...JSON.parse(raw), __strengthAudit: !!(process.env.IRONFORGE_I7D2_AUDIT || process.env.IRONFORGE_I7D3_AUDIT), __comparableAudit: !!process.env.IRONFORGE_I7D3_AUDIT });
  for (const key of ['metrics', 'state', 'report', 'trend', 'current', 'prior'] as const) expect(JSON.stringify(result[key]), key).toBe(JSON.stringify(baseline[key]));
  expect(result.text).toBe(baseline.text);
  expect(result.text).toHaveLength(102275);
  expect(result.trend).toHaveLength(52);
  expect(result.current.normalizedIndex).toBe(5.328475006325869);
  if (process.env.IRONFORGE_I7D2_AUDIT || process.env.IRONFORGE_I7D3_AUDIT) {
    expect(result.prior.normalizedIndex).toBe(9.764967901141615);
    expect(result.current.normalizedIndex - result.prior.normalizedIndex).toBe(-4.436492894815746);
    expect(result.strengthAudit!.exact).toEqual({ trend: true, current: true, prior: true, calculationInputs: true });
    expect(result.strengthAudit!.preservedHistoricalPresentation).toBe(true);
  }
  if (process.env.IRONFORGE_I7D3_AUDIT) {
    expect(result.comparableAudit?.exact).toBe(true);
    expect(result.comparableAudit?.rdl?.current).toMatchObject({ direction: 'lower', bestRecentObservation: { load: 135, reps: 12, rir: 3, e1RM: 189 } });
    expect(result.comparableAudit?.rdl?.current?.recentObservations[0]).toMatchObject({ load: 125, reps: 12, rir: 2, e1RM: 175 });
    expect(result.strengthAudit).toEqual(baseline.strengthAudit);
  }
  expect(result.report.snapshot).toMatchObject({ status: 'Watch', confidence: 'Moderate' });
  expect(result.legacyEventShapeUnchanged).toBe(true);
  expect(result.recordsUnchanged).toBe(true);
  expect(result.intentMetadataCount).toBe(0);
  expect(result.schemaVersion).toBe(19);
  expect(result.intentStats).toEqual({ storedSets: 5608, historicalTechnique: 89, historicalTechniqueQualifyingCandidates: 0, historicalTechniqueQualifyingEvents: 0, legacyIntentsEqual: true, eventSourceEqual: true, inputUnchanged: true });
  expect(Object.values(result.metrics.trainingExposureEvidence!.comparisons.windows).map(w => w.current.observedCounts.qualifyingSets)).toEqual([18, 134, 152, 358, 1213, 3120]);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `invariance-${info.project.name}.json`), JSON.stringify({ backupSha256: expectedHash, ...result }, null, 2));
  expect(hash(fs.readFileSync(file))).toBe(expectedHash);
});
