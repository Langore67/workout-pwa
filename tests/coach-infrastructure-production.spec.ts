import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
test('I.1.E frozen retained evidence, reports, records and presentation are invariant', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_I1E_AUDIT, 'Opt-in private production audit.');
  test.setTimeout(900000);
  const directory = path.resolve(process.env.IRONFORGE_I1E_AUDIT!);
  expect(path.relative(path.resolve('.'), directory).startsWith('..')).toBe(true);
  const backupPath = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
  const raw = fs.readFileSync(backupPath, 'utf8');
  const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex').toUpperCase();
  const expectedHash = '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39';
  expect(hash(raw)).toBe(expectedHash);
  const sourceDiffHash = () => hash(execFileSync('git', ['diff', '--', 'src']));
  const originalSourceHash = sourceDiffHash();
  const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/i1-d/review-${info.project.name}.json`, 'utf8'));
  const commit = '7ddd0c6';
  const ts = await import('typescript');
  // Baseline adapters are served from committed Git history only to this test.
  // No retired calculation engine is kept in production or recalculated here.
  for (const [directory, filename, exported] of [
    ['coachState', 'buildCoachState', 'state'], ['coachReport', 'buildCoachReport', 'report'],
  ]) {
    const source = execFileSync('git', ['show', `${commit}:src/lib/${directory}/${filename}.ts`], { encoding: 'utf8' });
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
      .replace(/from "(\.[^"\n]+)"/g, (statement, specifier) => {
        const base = path.posix.normalize(path.posix.join(`/src/lib/${directory}`, specifier));
        const ext = path.extname(base) ? '' : ['.ts', '.tsx'].find(ext => fs.existsSync(path.join(process.cwd(), base.slice(1) + ext))) ?? '';
        return `from "${base}${ext}"`;
      });
    await page.route(`**/__i1e_${exported}.js*`, route => route.fulfill({ contentType: 'application/javascript', body: js }));
  }
  await page.route('**/__i1e-review', route => route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="review"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/tests/fixtures/coachInfrastructureReviewHarness.tsx"></script></body></html>' }));
  page.on('console', m => { if (m.text().startsWith('I1E') || m.type() === 'error') console.log(m.text()); });
  // This is a frozen diagnostic, not a hot-reloading development session.
  // Keep Vite's socket isolated while independently checking source immutability.
  await page.routeWebSocket('**/*', () => {});
  await page.goto('/__i1e-review');
  await page.waitForFunction(() => typeof (window as any).__mountInfrastructureDashboard === 'function');
  const result = await page.evaluate(async ({ backup, baselineMetrics }) => {
    const { db } = await import('/src/db.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const { buildCoachStateFromExportMetrics: oldState } = await import('/src/lib/coachState/__i1e_state.js');
    const { buildCoachReport: oldReport } = await import('/src/lib/coachReport/__i1e_report.js');
    const { formatCoachReportText } = await import('/src/lib/coachReport/formatCoachReportText.ts');
    const { computeStrengthTrend, computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildCoachDashboardModel } = await import('/src/lib/coachDashboard/buildCoachDashboardModel.ts');
    const { buildTrainingExposureCardModel } = await import('/src/lib/coachDashboard/trainingExposureCardModel.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) {
        console.log(`I1E restore ${table.name}`);
        await table.clear(); const rows = backup.tables[table.name] ?? [];
        for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200));
      }
    });
    const records = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const original = JSON.stringify(await records()), now = Date.now, asOf = Date.parse('2026-11-27T13:51:00Z');
    Date.now = () => asOf;
    try {
      console.log('I1E metrics');
      const metrics = await buildCoachExportMetrics(), state = buildCoachStateFromExportMetrics(metrics);
      const beforeState = oldState(baselineMetrics);
      const before = oldReport({ metrics: baselineMetrics, coachState: beforeState, generatedAt: asOf });
      const report = buildCoachReport({ metrics, coachState: state, generatedAt: asOf });
      console.log('I1E 52-week trend');
      return { metrics, state, beforeState, before, report, dashboard: buildCoachDashboardModel(report),
        exposureCard: buildTrainingExposureCardModel({ ...backup.tables, asOf }),
        trend: await computeStrengthTrend(52, 28), current: await computeStrengthIndexAt(asOf, 28),
        prior: await computeStrengthIndexAt(asOf - 14 * 86400000, 28), text: formatCoachReportText(report),
        recordsUnchanged: original === JSON.stringify(await records()) };
    } finally { Date.now = now; }
  }, { backup: JSON.parse(raw), baselineMetrics: baseline.metrics });
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `comparison-${info.project.name}.json`), JSON.stringify(result, null, 2));
  const retainedMetrics = (m: any) => {
    const c = structuredClone(m); delete c.weeklyVolume; delete c.movementCoverage;
    if (c.programmingContext) delete c.programmingContext.coverage;
    return c;
  };
  const retainedState = (s: any) => {
    const c = structuredClone(s); delete c.trainingVolume; delete c.movementCoverage;
    if (c.programmingContext) delete c.programmingContext.coverage;
    if (c.export?.sourceMetrics) c.export.sourceMetrics = retainedMetrics(c.export.sourceMetrics);
    return c;
  };
  const retainedReport = (r: any) => {
    const c = structuredClone(r); delete c.weeklyVolume;
    if (c.programmingContext) delete c.programmingContext.coverage;
    if (c.exportOnly) { delete c.exportOnly.movementCoverage; delete c.exportOnly.movementIntelligence; }
    return c;
  };
  expect(JSON.stringify(result.metrics)).toBe(JSON.stringify(retainedMetrics(baseline.metrics)));
  expect(JSON.stringify(result.state)).toBe(JSON.stringify(retainedState(result.beforeState)));
  expect(JSON.stringify(result.report)).toBe(JSON.stringify(retainedReport(result.before)));
  expect(result.text).toBe(baseline.textAfter);
  expect(result.trend).toEqual(baseline.trend); expect(result.trend).toHaveLength(52);
  expect(result.current).toEqual(baseline.current); expect(result.prior).toEqual(baseline.prior);
  expect(result.current.normalizedIndex).toBe(5.328475006325869);
  expect(result.recordsUnchanged).toBe(true);
  expect(result.report.snapshot.status).toBe('Watch'); expect(result.report.snapshot.confidence).toBe('Moderate');
  expect(result.report.programming.overallStatus).toBe('Medium Focus');
  expect(result.report.programming.priorities.map(p => p.title)).toEqual(['Goal Trajectory']);
  expect(Object.values(result.metrics.trainingExposureEvidence.comparisons.windows).map((w: any) => w.current.observedCounts.qualifyingSets)).toEqual([18, 134, 152, 358, 1213, 3120]);
  await page.evaluate(({ dashboard, exposureCard }) => (window as any).__mountInfrastructureDashboard(dashboard, exposureCard), result);
  await expect(page.getByTestId('coach-dashboard-training-exposure')).toBeVisible();
  await expect(page.getByTestId('coach-dashboard-volume')).toHaveCount(0);
  await page.screenshot({ path: path.join(directory, `dashboard-${info.project.name}.png`), fullPage: true });
  await page.evaluate(() => (window as any).__mountInfrastructurePerformance());
  await expect(page.getByText('Movement Breakdown', { exact: true })).toBeVisible({ timeout: 180000 });
  await expect(page.getByRole('button', { name: 'Squat', exact: true }).locator('..')).toContainText('3.37');
  await expect(page.getByText('Pull is leading while Squat is lagging.', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(directory, `performance-${info.project.name}.png`), fullPage: true });
  expect(hash(fs.readFileSync(backupPath))).toBe(expectedHash);
  expect(sourceDiffHash()).toBe(originalSourceHash);
});
