import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Opt-in private evidence; never import production records into the repository.
test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
test('I.1.C frozen production priorities and exact historical invariance', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_I1C_AUDIT, 'Requires an explicit private review directory.');
  test.setTimeout(600000);
  const directory = path.resolve(process.env.IRONFORGE_I1C_AUDIT!);
  expect(path.relative(path.resolve('.'), directory).startsWith('..')).toBe(true);
  const backupPath = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
  const raw = fs.readFileSync(backupPath, 'utf8');
  expect(createHash('sha256').update(raw).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const backup = JSON.parse(raw);
  expect(backup.meta.exportedAt).toBe('2026-11-28T14:00:27.675Z');
  const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/i1-b/review-${info.project.name}.json`, 'utf8'));
  // The pre-slice report builder is served only to this disposable browser.
  const oldBuilder = execFileSync('git', ['show', 'fd2f6013815cf431467ad151f10dc83ad7971c1b:src/lib/coachReport/buildCoachReport.ts'], { encoding: 'utf8' });
  expect(oldBuilder).toContain('for (const row of metrics.weeklyVolume?.balances');
  // Strip TypeScript using the existing installed compiler, without writing files.
  const ts = await import('typescript');
  const compile = (source: string) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const js = compile(oldBuilder);
  const oldModel = execFileSync('git', ['show', 'fd2f6013815cf431467ad151f10dc83ad7971c1b:src/lib/coachDashboard/buildCoachDashboardModel.ts'], { encoding: 'utf8' });
  await page.route('**/src/lib/coachDashboard/__i1c_baseline.ts', route => route.fulfill({ contentType: 'application/javascript', body: compile(oldModel) }));
  await page.route('**/src/lib/coachReport/__i1c_baseline.ts', route => route.fulfill({ contentType: 'application/javascript', body: js }));
  page.on('pageerror', error => console.log(`I1C_AUDIT browser error: ${error.message}`));
  page.on('console', message => { if (message.text().startsWith('I1C_AUDIT')) console.log(message.text()); });
  await page.route('**/__i1c-audit', route => route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="review"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/tests/fixtures/coachVolumeRetirementHarness.tsx"></script></body></html>' }));
  await page.goto('/__i1c-audit');
  await page.waitForFunction(() => typeof (window as any).__mountVolumeReview === 'function', undefined, { timeout: 30000 });
  const result = await page.evaluate(async backup => {
    console.log('I1C_AUDIT loading modules');
    const { db } = await import('/src/db.ts');
    const { computeStrengthTrend, computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const { buildCoachReport: oldReport } = await import('/src/lib/coachReport/__i1c_baseline.ts');
    const { formatCoachReportText } = await import('/src/lib/coachReport/formatCoachReportText.ts');
    const { buildCoachDashboardModel } = await import('/src/lib/coachDashboard/buildCoachDashboardModel.ts');
    const { buildCoachDashboardModel: oldModel } = await import('/src/lib/coachDashboard/__i1c_baseline.ts');
    const { buildWeeklyVolume } = await import('/src/lib/coachExport/weeklyVolume.ts');
    const { buildTrainingExposureCardModel } = await import('/src/lib/coachDashboard/trainingExposureCardModel.ts');
    const asOf = Date.parse('2026-11-27T13:51:00Z'), now = Date.now;
    // Native WebKit IndexedDB must initialize before calculation time is frozen.
    console.log('I1C_AUDIT opening isolated database');
    await db.open();
    try {
      await db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) {
          console.log(`I1C_AUDIT restore ${table.name}`);
          await table.clear();
          const rows = backup.tables[table.name] ?? [];
          for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200));
        }
      });
      const records = async () => Object.fromEntries(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()])));
      const beforeRecords = await records();
      Date.now = () => asOf;
      console.log('I1C_AUDIT metrics');
      const metrics = await buildCoachExportMetrics();
      const beforeMetrics = JSON.stringify(metrics);
      const state = buildCoachStateFromExportMetrics(metrics), beforeState = JSON.stringify(state);
      const legacyMetrics = { ...metrics, weeklyVolume: buildWeeklyVolume({ ...backup.tables, asOf }) };
      const before = oldReport({ metrics: legacyMetrics, coachState: buildCoachStateFromExportMetrics(legacyMetrics), generatedAt: asOf });
      const after = buildCoachReport({ metrics, coachState: state, generatedAt: asOf });
      console.log('I1C_AUDIT 52-week trend');
      const trend = await computeStrengthTrend(52, 28);
      const current = await computeStrengthIndexAt(asOf, 28);
      const prior = await computeStrengthIndexAt(asOf - 14 * 86400000, 28);
      const textBefore = formatCoachReportText(before), textAfter = formatCoachReportText(after);
      const dashboard = buildCoachDashboardModel(after);
      const exposureCard = buildTrainingExposureCardModel({ ...backup.tables, asOf });
      const beforeDashboard = oldModel(before);
      (window as any).__mountVolumeReview(beforeDashboard, exposureCard, true);
      const strip = ({ programming, coachingActions, weeklyVolume, ...rest }: any) => rest;
      return {
        metrics, trend, current, prior, before: { programming: before.programming, actions: before.coachingActions },
        after: { programming: after.programming, actions: after.coachingActions }, dashboard, beforeDashboard, exposureCard, legacyMetrics,
        otherReportFieldsExact: JSON.stringify(strip(before)) === JSON.stringify(strip(after)),
        exportExact: textBefore === textAfter, textAfter,
        metricsUnchanged: beforeMetrics === JSON.stringify(metrics), stateUnchanged: beforeState === JSON.stringify(state),
        recordsUnchanged: JSON.stringify(beforeRecords) === JSON.stringify(await records()),
      };
    } finally { Date.now = now; }
  }, backup);
  expect(result.recordsUnchanged).toBe(true);
  expect(result.metricsUnchanged).toBe(true); expect(result.stateUnchanged).toBe(true);
  expect(result.otherReportFieldsExact).toBe(true); expect(result.exportExact).toBe(true);
  expect(result.trend).toEqual(baseline.trend); expect(result.trend).toHaveLength(52);
  expect(result.current).toEqual(baseline.current); expect(result.prior).toEqual(baseline.prior);
  for (const key of ['trainingExposure', 'trainingExposureEvidence', 'strengthSignal', 'anchorLifts', 'strengthComparabilityEvidence', 'comparableStrengthAssessment', 'phaseQuality', 'leanPreservation', 'coachIntelligence', 'recentExerciseProgression', 'recentSessionNoteEvidence', 'nextWorkoutFocus', 'movementCoverage']) {
    expect(result.metrics[key], key).toEqual(baseline.metrics[key]);
  }
  expect(result.before.programming.priorities.map(p => p.title)).toEqual(['Strong Pressing Bias', 'Strong Hip-Extension Bias', 'Goal Trajectory', 'Push Behind', 'Posterior Chain Ahead']);
  expect(result.after.programming.priorities.map(p => p.title)).toEqual(['Goal Trajectory']);
  expect(result.after.actions.actions.map(a => a.title)).toEqual(['Goal Trajectory']);
  expect(result.metrics.weeklyVolume).toBeUndefined();
  expect(result.legacyMetrics).toEqual(baseline.metrics);
  expect(result.before).toEqual(baseline.after);
  expect(result.textAfter).toBe(baseline.textAfter);
  expect(result.after.programming.priorities.every(p => p.category !== 'movement')).toBe(true);
  expect(result.after.actions.actions.every(a => a.category !== 'movement')).toBe(true);
  expect(result.textAfter).not.toMatch(/Restore direct glute-extension coverage|Add direct hip stability pattern exposure|Add direct core pattern exposure|Add one loaded-carry exposure/);
  fs.mkdirSync(directory, { recursive: true });
  await expect(page.getByTestId('coach-dashboard-volume')).toBeVisible();
  await page.screenshot({ path: path.join(directory, `dashboard-before-${info.project.name}.png`), fullPage: true });
  await page.evaluate(({ dashboard, exposureCard }) => (window as any).__mountVolumeReview(dashboard, exposureCard), result);
  await expect(page.getByTestId('coach-dashboard-volume')).toHaveCount(0);
  await expect(page.getByTestId('coach-dashboard-programming')).toBeVisible();
  await expect(page.getByTestId('coach-dashboard-snapshot')).not.toContainText('Movement family missing.');
  await page.getByRole('button', { name: 'View details' }).click();
  await expect(page.locator('#coach-dashboard-programming-details')).not.toContainText('Movement family missing.');
  await page.keyboard.press('Escape');
  fs.mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, `dashboard-${info.project.name}.png`), fullPage: true });
  fs.writeFileSync(path.join(directory, `review-${info.project.name}.json`), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ project: info.project.name, before: result.before, after: result.after, exactInvariance: true }));
});
