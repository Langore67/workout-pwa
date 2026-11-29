import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
const asOf = Date.parse('2026-11-27T13:51:00.000Z');
async function boot(page: Page) {
  await page.route('**/__exposure-export-audit', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated export audit</html>' }));
  await page.goto('/__exposure-export-audit');
}
function fixture() {
  const tax = (disposition: string, pattern?: string) => ({ taxonomyVersion: '1.1.0', disposition, ...(pattern ? { pattern } : {}), exerciseLaterality: 'unilateral', provenance: 'reviewed_catalog_mapping' });
  const exercises = [
    { id: 'press', name: 'Press', movementPattern: 'push', movementTaxonomy: tax('pattern', 'horizontal_push') },
    { id: 'curl', name: 'Curl', movementPattern: 'pull', movementTaxonomy: tax('accessory') },
    { id: 'broad', name: 'Legacy Pull', movementPattern: 'pull' },
    { id: 'core', name: 'Core', movementTaxonomy: tax('pattern', 'core') },
    { id: 'scap', name: 'Scapular Pull-Up', movementTaxonomy: tax('pattern', 'vertical_pull') },
  ];
  const sessions = [{ id: 'floor', startedAt: Date.parse('2026-01-01'), endedAt: Date.parse('2026-01-02') }, { id: 'now', startedAt: asOf - 86400000, endedAt: asOf - 86400000 + 1000 }];
  const tracks = exercises.map(e => ({ id: e.id, exerciseId: e.id, displayName: e.name, trackType: e.id === 'scap' ? 'corrective' : 'strength' }));
  const sets = exercises.map(e => ({ id: e.id, sessionId: 'now', trackId: e.id, completedAt: sessions[1].endedAt, setType: 'working', reps: 8, unilateralSide: 'left' }));
  return { exercises, sessions, tracks, sets, asOf };
}

test('export shares dashboard counts, preserves pattern/family separation and intent, provenance and laterality', async ({ page }) => {
  await boot(page);
  const result = await page.evaluate(async args => {
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { buildTrainingExposureCardModel } = await import('/src/lib/coachDashboard/trainingExposureCardModel.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const evidence = buildTrainingExposureEvidence(args as any);
    return { evidence, dashboard: buildTrainingExposureCardModel(args as any), text: formatTrainingExposureEvidence(evidence).join('\n'), repeat: formatTrainingExposureEvidence(buildTrainingExposureEvidence(args as any)).join('\n') };
  }, fixture());
  expect(result.evidence.comparisons).toEqual(result.dashboard.comparisons);
  expect(result.evidence.catalogLaterality).toEqual(result.dashboard.catalogLaterality);
  expect(result.text).toBe(result.repeat);
  const p = result.evidence.comparisons.windows.rolling_14_days;
  expect(p.current.observedCounts.qualifyingSets).toBe(4);
  expect(p.current.observedCounts.controlSets).toBe(1);
  expect(p.current.observedCounts.performedSideSets).toBe(0); // Unilateral catalog metadata does not infer performed sides.
  expect(p.current.observedCounts.familyRollups.pull).toBe(0);
  expect(p.current.observedCounts.specificPatterns.core).toBe(1);
  expect(result.text).toContain('| Anti-rotation [specificPatterns.anti_rotation] | .');
  expect(result.text).toContain('Alternate movement-family roll-ups (not additional exposure)');
  expect(result.text).toContain('Reviewed catalog mapping');
  expect(result.text).toContain('Scapular Pull-Up');
  expect(result.evidence.exercises.find(e => e.canonicalExerciseId === 'scap')!.windows.rolling_14_days.current).toMatchObject({ qualifyingSets: 0, controlSets: 1 });
  for (const p of Object.values(result.evidence.comparisons.windows)) for (const side of ['current', 'previous'] as const) {
    const counts = p[side]?.observedCounts;
    if (!counts) continue;
    expect(Object.values(counts.accounting).reduce((a, b) => a + b, 0)).toBe(counts.qualifyingSets);
    expect(Object.values(counts.controlAccounting).reduce((a, b) => a + b, 0)).toBe(counts.controlSets);
    const exercises = result.evidence.exercises.map(e => e.windows[p.kind][side]);
    expect(exercises.reduce((sum, e) => sum + (e?.qualifyingSets ?? 0), 0)).toBe(counts.qualifyingSets);
    expect(exercises.reduce((sum, e) => sum + (e?.controlSets ?? 0), 0)).toBe(counts.controlSets);
  }
});

test('empty, partial history and unknown identities never become measured zero comparisons', async ({ page }) => {
  await boot(page);
  const result = await page.evaluate(async args => {
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const render = (data: any) => formatTrainingExposureEvidence(buildTrainingExposureEvidence(data)).join('\n');
    return { empty: render({ ...args, sessions: [], sets: [] }), partial: render({ ...args, sessions: args.sessions.slice(1) }) };
  }, fixture());
  expect(result.empty).toContain('~0/~0/-');
  expect(result.empty).toContain('ALL = all history (no preceding comparison)');
  expect(result.partial).toContain('partial_history');
  expect(result.partial).toContain('~4/~0/-');
  expect(result.partial).toContain('Broad-only family evidence');
});

test('classification limitations, merges and drop/failure accounting remain canonical', async ({ page }) => {
  await boot(page);
  const result = await page.evaluate(async args => {
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const data: any = args;
    const add = (id: string, metadata: any, setType = 'working') => {
      data.exercises.push({ id, name: id, ...metadata });
      data.tracks.push({ id, exerciseId: id, displayName: id, trackType: 'strength' });
      data.sets.push({ ...data.sets[0], id, trackId: id, setType });
    };
    add('missing', {});
    add('invalid', { movementPattern: 'invalid-family' });
    add('conflicting', { movementTaxonomy: { ...data.exercises[0].movementTaxonomy, family: 'pull' } });
    add('unsupported', { movementTaxonomy: { taxonomyVersion: '1.1.0', disposition: 'unsupported', exerciseLaterality: 'unknown', provenance: 'reviewed_catalog_mapping' } });
    add('merged', { mergedIntoExerciseId: 'press' }, 'drop');
    data.sets.push({ ...data.sets[0], id: 'failure', setType: 'failure' });
    data.tracks.push({ id: 'orphan', exerciseId: 'unavailable', displayName: 'Unavailable identity', trackType: 'strength' });
    data.sets.push({ ...data.sets[0], id: 'orphan', trackId: 'orphan' });
    const evidence = buildTrainingExposureEvidence(data);
    return { evidence, text: formatTrainingExposureEvidence(evidence).join('\n') };
  }, fixture());
  const c = result.evidence.comparisons.windows.rolling_14_days.current.observedCounts;
  expect(c.accounting).toMatchObject({ missing: 1, invalid: 1, conflicting: 1, unsupported: 1, unresolved_identity: 1 });
  expect(c).toMatchObject({ qualifyingSets: 11, workingSets: 9, dropSets: 1, failureSets: 1, controlSets: 1 });
  expect(result.evidence.exercises.find(e => e.canonicalExerciseId === 'press')!.windows.rolling_14_days.current.qualifyingSets).toBe(3);
  expect(result.evidence.exercises.some(e => e.canonicalExerciseId === 'merged')).toBe(false);
  expect(result.text).toContain('"Unresolved exercise"');
  expect(result.text).toContain('Accounting: Conflicting [accounting.conflicting]');
});

test('private production export: six windows, full historical invariance and review artifacts', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_EXPORT_AUDIT, 'Requires explicit private production audit output directory.');
  test.setTimeout(600000);
  const directory = path.resolve(process.env.IRONFORGE_EXPORT_AUDIT!);
  const backupPath = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
  const baselinePath = `C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/e2-approved/integration-${info.project.name}-audit.json`;
  expect(path.relative(path.resolve('.'), directory).startsWith('..')).toBe(true);
  const raw = fs.readFileSync(backupPath, 'utf8');
  expect(createHash('sha256').update(raw).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const backup = JSON.parse(raw);
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')).baseline;
  await boot(page);
  page.on('console', message => { if (message.text().startsWith('EXPOSURE_AUDIT')) console.log(message.text()); });
  const result = await page.evaluate(async ({ backup, asOf }) => {
    const { db } = await import('/src/db.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { formatCoachExportText } = await import('/src/lib/coachExport/formatCoachExportText.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const { buildTrainingExposureCardModel } = await import('/src/lib/coachDashboard/trainingExposureCardModel.ts');
    const { computeStrengthTrend, computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    // Open native IndexedDB before freezing calculation time; WebKit database
    // initialization is outside the frozen historical calculation contract.
    console.log('EXPOSURE_AUDIT opening isolated database');
    await db.open();
    const now = Date.now;
    try {
      console.log('EXPOSURE_AUDIT restoring isolated backup');
      await db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) { console.log(`EXPOSURE_AUDIT restoring ${table.name}`); await table.clear(); const rows = backup.tables[table.name] ?? []; for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200)); }
      });
      const records = async () => JSON.stringify(await Promise.all(db.tables.map(table => table.toArray())));
      const before = await records();
      Date.now = () => asOf;
      console.log('EXPOSURE_AUDIT building live metrics');
      const metrics = await buildCoachExportMetrics();
      console.log('EXPOSURE_AUDIT metrics complete');
      const state = buildCoachStateFromExportMetrics(metrics);
      const report = buildCoachReport({ metrics, coachState: state, generatedAt: asOf });
      const legacyMetrics = { ...metrics, trainingExposureEvidence: undefined };
      const legacyState = buildCoachStateFromExportMetrics(legacyMetrics);
      const legacyReport = buildCoachReport({ metrics: legacyMetrics, coachState: legacyState, generatedAt: asOf });
      const stripState = ({ trainingExposureEvidence, export: _export, ...rest }: any) => rest;
      const stripReport = ({ trainingExposureEvidence, ...rest }: any) => rest;
      console.log('EXPOSURE_AUDIT historical series');
      const trend = await computeStrengthTrend(52, 28);
      console.log('EXPOSURE_AUDIT historical series complete');
      return { metrics, text: formatCoachExportText(metrics), legacyText: formatCoachExportText(legacyMetrics), excerpt: formatTrainingExposureEvidence(metrics.trainingExposureEvidence!).join('\n'),
        dashboard: buildTrainingExposureCardModel({ ...backup.tables, asOf }), trend, current: await computeStrengthIndexAt(asOf, 28), prior: await computeStrengthIndexAt(asOf - 14 * 86400000, 28),
        recordsUnchanged: before === await records(), stateUnchanged: JSON.stringify(stripState(state)) === JSON.stringify(stripState(legacyState)), reportUnchanged: JSON.stringify(stripReport(report)) === JSON.stringify(stripReport(legacyReport)) };
    } finally { Date.now = now; }
  }, { backup, asOf });
  expect(result.recordsUnchanged).toBe(true);
  expect(result.stateUnchanged).toBe(true); expect(result.reportUnchanged).toBe(true);
  expect(result.trend).toEqual(baseline.trend); expect(result.current).toEqual(baseline.current); expect(result.prior).toEqual(baseline.prior);
  const { trainingExposureEvidence, ...metrics } = result.metrics;
  expect(metrics).toEqual(baseline.metrics);
  expect(trainingExposureEvidence!.comparisons).toEqual(result.dashboard.comparisons);
  expect(trainingExposureEvidence!.catalogLaterality).toEqual(result.dashboard.catalogLaterality);
  const windows = Object.values(trainingExposureEvidence!.comparisons.windows);
  const expected = [[18, 134, -116], [134, 95, 39], [152, 206, -54], [358, 334, 24], [1213, 878, 335], [3120, null, null]];
  windows.forEach((p, i) => {
    expect(p.counts.qualifyingSets).toEqual({ current: expected[i][0], previous: expected[i][1], difference: expected[i][2] });
    for (const side of ['current', 'previous'] as const) {
      const counts = p[side]?.observedCounts; if (!counts) continue;
      expect(Object.values(counts.accounting).reduce((a, b) => a + b, 0)).toBe(counts.qualifyingSets);
      expect(Object.values(counts.controlAccounting).reduce((a, b) => a + b, 0)).toBe(counts.controlSets);
      expect(counts.workingSets + counts.dropSets + counts.failureSets).toBe(counts.qualifyingSets);
      expect(trainingExposureEvidence!.exercises.reduce((sum, e) => sum + (e.windows[p.kind][side]?.qualifyingSets ?? 0), 0)).toBe(counts.qualifyingSets);
      expect(trainingExposureEvidence!.exercises.reduce((sum, e) => sum + (e.windows[p.kind][side]?.controlSets ?? 0), 0)).toBe(counts.controlSets);
    }
  });
  const p = windows[2];
  for (const [key, current, previous] of [['horizontal_push', 38, 28], ['horizontal_pull', 7, 5], ['vertical_push', 7, 0], ['vertical_pull', 35, 36], ['squat', 6, 0], ['hinge', 5, 0], ['lunge', 22, 8]] as const) expect(p.counts.specificPatterns[key]).toEqual({ current, previous, difference: current - previous });
  expect(p.counts.qualifyingStrengthSessions).toEqual({ current: 6, previous: 9, difference: -3 });
  expect(p.current.observedCounts.completeness).toMatchObject({ classified: 152, reviewedPersisted: 152, denominator: 152 });
  expect(p.previous!.observedCounts.completeness).toMatchObject({ classified: 206, reviewedPersisted: 157, denominator: 206 });
  const section = (text: string) => text.slice(text.indexOf('\nTraining Exposure\n') + 1, text.indexOf('\nAerobic Base Exposure\n'));
  const outside = (text: string) => text.replace(section(text), '').replace(/^- (?:Valid Training Exposure classification|Movement classification):?.*$/gm, '');
  // The only unrelated-section edit is the canonical completeness summary line.
  expect(outside(result.text)).toBe(outside(result.legacyText));
  const oldSection = section(result.legacyText), newSection = section(result.text);
  const size = (text: string) => ({ characters: text.length, bytesUtf8: Buffer.byteLength(text), lines: text.split('\n').length });
  const sizes = { beforeSection: size(oldSection), afterSection: size(newSection), beforeExport: size(result.legacyText), afterExport: size(result.text), standaloneExcerpt: size(result.excerpt) };
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `gym-coach-export-${info.project.name}.txt`), result.text);
  fs.writeFileSync(path.join(directory, `training-exposure-${info.project.name}.txt`), result.excerpt);
  fs.writeFileSync(path.join(directory, `verification-${info.project.name}.json`), JSON.stringify({ sizes, comparisons: trainingExposureEvidence!.comparisons, exactHistoricalInvariance: true, recordsUnchanged: result.recordsUnchanged }, null, 2));
  fs.writeFileSync(path.join(directory, `capture-${info.project.name}.json`), JSON.stringify(result));
  console.log(JSON.stringify({ project: info.project.name, sizes }));
});

test('private frozen production report formatting preserves unrelated sections and raw observations', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_EXPORT_AUDIT, 'Requires private frozen baseline and output paths.');
  const directory = path.resolve(process.env.IRONFORGE_EXPORT_AUDIT!);
  expect(path.relative(path.resolve('.'), directory).startsWith('..')).toBe(true);
  const raw = fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json', 'utf8');
  expect(createHash('sha256').update(raw).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const backup = JSON.parse(raw);
  const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/e2-approved/integration-${info.project.name}-audit.json`, 'utf8')).baseline;
  await boot(page);
  const result = await page.evaluate(async ({ tables, metrics, asOf }) => {
    const { buildTrainingExposureEvidence } = await import('/src/domain/training/trainingExposureEvidence.ts');
    const { buildTrainingExposureCardModel } = await import('/src/lib/coachDashboard/trainingExposureCardModel.ts');
    const { formatCoachExportText } = await import('/src/lib/coachExport/formatCoachExportText.ts');
    const { formatTrainingExposureEvidence } = await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const evidence = buildTrainingExposureEvidence({ ...tables, asOf });
    return { evidence, dashboard: buildTrainingExposureCardModel({ ...tables, asOf }), text: formatCoachExportText({ ...metrics, trainingExposureEvidence: evidence }), oldText: formatCoachExportText(metrics), excerpt: formatTrainingExposureEvidence(evidence).join('\n') };
  }, { tables: backup.tables, metrics: baseline.metrics, asOf });
  expect(result.evidence.comparisons).toEqual(result.dashboard.comparisons);
  expect(result.evidence.catalogLaterality).toEqual(result.dashboard.catalogLaterality);
  expect(result.oldText).toBe(baseline.exportText);
  const section = (text: string) => text.slice(text.indexOf('\nTraining Exposure\n') + 1, text.indexOf('\nAerobic Base Exposure\n'));
  const outside = (text: string) => text.replace(section(text), '').replace(/^- (?:Valid Training Exposure classification|Movement classification):?.*$/gm, '');
  expect(outside(result.text)).toBe(outside(baseline.exportText));
  const size = (text: string) => ({ characters: text.length, bytesUtf8: Buffer.byteLength(text), lines: text.split('\n').length });
  const sizes = { beforeSection: size(section(baseline.exportText)), afterSection: size(section(result.text)), beforeExport: size(baseline.exportText), afterExport: size(result.text), standaloneExcerpt: size(result.excerpt) };
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `gym-coach-export-final-${info.project.name}.txt`), result.text);
  fs.writeFileSync(path.join(directory, `training-exposure-final-${info.project.name}.txt`), result.excerpt);
  fs.writeFileSync(path.join(directory, `final-sizes-${info.project.name}.json`), JSON.stringify(sizes, null, 2));
  console.log(JSON.stringify({ project: info.project.name, sizes }));
});
