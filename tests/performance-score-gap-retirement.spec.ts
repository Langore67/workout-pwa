import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
async function boot(page: Page) {
  await page.route('**/__i1d-review', route => route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="review"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/tests/fixtures/performanceScoreGapHarness.tsx"></script></body></html>' }));
  await page.goto('/__i1d-review');
  await page.waitForFunction(() => typeof (window as any).__mountPerformanceReview === 'function');
}

for (const [name, scores] of Object.entries({ equal: [4, 4, 4, 4], small: [4, 4.1, 4.2, 4.3],
  large: [3.37, 5.92, 5.63, 6.39], zeros: [0, 0, 0, 0], missing: [],
  pullTrailing: [8, 6, 5, 1], pushTrailing: [8, 6, 1, 5], hingeTrailing: [8, 1, 6, 5], single: [2] })) {
  test(`factual scores without score-gap advice: ${name}`, async ({ page }) => {
    await boot(page);
    const items = scores.map((score, i) => ({ movement: ['squat', 'hinge', 'push', 'pull'][i], score,
      exerciseCount: 1, includedExercises: [{ label: `Contributor ${i}`, score }] }));
    await page.evaluate(items => (window as any).__mountPerformanceReview(items), items);
    await expect(page.getByText('Strength Signal', { exact: true }).first()).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/leading|lagging|Movement balance|Action:|Add 1–2|attention this week|volume or effort|Keep current balance/);
    for (const item of items) {
      const label = item.movement[0].toUpperCase() + item.movement.slice(1);
      const button = page.getByRole('button', { name: label, exact: true });
      await expect(button.locator('..')).toContainText(item.score.toFixed(2));
      await button.click();
      await expect(page.getByText(item.includedExercises[0].label, { exact: true })).toBeVisible();
    }
  });
}

test('I.1.D frozen production exact invariance and before/after Performance card', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_I1D_AUDIT, 'Opt-in private production audit.');
  test.setTimeout(900000);
  const directory = path.resolve(process.env.IRONFORGE_I1D_AUDIT!);
  expect(path.relative(path.resolve('.'), directory).startsWith('..')).toBe(true);
  const raw = fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json', 'utf8');
  expect(createHash('sha256').update(raw).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const baseline = JSON.parse(fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-e1-review/i1-c/review-${info.project.name}.json`, 'utf8'));
  const ts = await import('typescript');
  // Native baseline imports must use Vite's canonical file URLs. Extensionless
  // URLs can instantiate a second db module after the audit clock is frozen.
  const canonicalImports = (js: string) => js.replace(/from "(\/src\/[^"\n]+)"/g, (statement, specifier) => {
    if (path.extname(specifier)) return statement;
    const extension = ['.tsx', '.ts'].find(ext => fs.existsSync(path.join(process.cwd(), specifier.slice(1) + ext)));
    return extension ? `from "${specifier}${extension}"` : statement;
  });
  const source = execFileSync('git', ['show', '3806bcb80902c38769aa6a4fadf30eb1f7cb858b:src/components/performance/DashboardChartCard.tsx'], { encoding: 'utf8' });
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React } }).outputText
    .replace('import React from "react";', 'import { reviewReact as React } from "/tests/fixtures/performanceScoreGapHarness.tsx";')
    .replace('"../charts/TrendChartCard"', '"/src/components/charts/TrendChartCard.tsx"')
    .replace('"../charts/VisxTrendChartCard"', '"/src/components/charts/VisxTrendChartCard.tsx"');
  await page.route('**/__i1d_baseline.js*', route => route.fulfill({ contentType: 'application/javascript', body: js }));
  const oldPage = execFileSync('git', ['show', '3806bcb80902c38769aa6a4fadf30eb1f7cb858b:src/pages/PerformanceDashboardPage.tsx'], { encoding: 'utf8' });
  const pageJs = ts.transpileModule(oldPage, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React } }).outputText
    .replace('from "react"', 'from "/tests/fixtures/performanceScoreGapHarness.tsx"')
    .replace('from "react-router-dom"', 'from "/tests/fixtures/performanceScoreGapHarness.tsx"')
    .replaceAll('"../', '"/src/')
    .replace('"/src/components/performance/PerformanceStrengthSignalSection"', '"/src/components/performance/__i1d_baseline_section.js"')
    .replace('"/src/components/performance/DashboardChartCard"', '"/src/components/performance/__i1d_baseline.js"');
  await page.route('**/pages/__i1d_baseline.js*', route => route.fulfill({ contentType: 'application/javascript', body: canonicalImports(pageJs) }));
  const oldSection = execFileSync('git', ['show', '3806bcb80902c38769aa6a4fadf30eb1f7cb858b:src/components/performance/PerformanceStrengthSignalSection.tsx'], { encoding: 'utf8' });
  const sectionJs = ts.transpileModule(oldSection, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React } }).outputText
    .replace('import React from "react";', 'import { reviewReact as React } from "/tests/fixtures/performanceScoreGapHarness.tsx";')
    .replaceAll('"./', '"/src/components/performance/')
    .replace('"/src/components/performance/DashboardChartCard"', '"/src/components/performance/__i1d_baseline.js"');
  await page.route('**/__i1d_baseline_section.js*', route => route.fulfill({ contentType: 'application/javascript', body: canonicalImports(sectionJs) }));
  page.on('console', m => { if (m.text().startsWith('I1D')) console.log(m.text()); });
  page.on('pageerror', error => console.log(`I1D page error: ${error.message}`));
  await boot(page);
  const result = await page.evaluate(async backup => {
    const { db } = await import('/src/db.ts');
    const { computeStrengthTrend, computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildCoachExportMetrics } = await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const { buildCoachStateFromExportMetrics } = await import('/src/lib/coachState/buildCoachState.ts');
    const { buildCoachReport } = await import('/src/lib/coachReport/buildCoachReport.ts');
    const { formatCoachReportText } = await import('/src/lib/coachReport/formatCoachReportText.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) {
        console.log(`I1D restore ${table.name}`);
        await table.clear();
        const rows = backup.tables[table.name] ?? [];
        for (let i = 0; i < rows.length; i += 200) await table.bulkPut(rows.slice(i, i + 200));
      }
    });
    const records = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const before = JSON.stringify(await records());
    const now = Date.now, asOf = Date.parse('2026-11-27T13:51:00Z');
    Date.now = () => asOf;
    try {
      console.log('I1D metrics');
      const metrics = await buildCoachExportMetrics();
      const report = buildCoachReport({ metrics, coachState: buildCoachStateFromExportMetrics(metrics), generatedAt: asOf });
      console.log('I1D 52-week trend');
      return { metrics, trend: await computeStrengthTrend(52, 28), current: await computeStrengthIndexAt(asOf, 28),
        prior: await computeStrengthIndexAt(asOf - 14 * 86400000, 28), textAfter: formatCoachReportText(report),
        programming: report.programming, actions: report.coachingActions, recordsUnchanged: before === JSON.stringify(await records()) };
    } finally { Date.now = now; }
  }, JSON.parse(raw));
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `evidence-${info.project.name}.json`), JSON.stringify(result, null, 2));
  expect(result.recordsUnchanged).toBe(true);
  // I.1.E retires only transient compatibility fields from historical metrics.
  const retained = structuredClone(baseline.metrics);
  delete retained.weeklyVolume; delete retained.movementCoverage;
  if (retained.programmingContext) delete retained.programmingContext.coverage;
  expect(result.metrics).toEqual(retained);
  for (const key of ['trend', 'current', 'prior', 'textAfter']) expect(result[key], key).toEqual(baseline[key]);
  expect(result.trend).toHaveLength(52);
  expect(result.current.normalizedIndex).toBe(5.328475006325869);
  expect(result.programming).toEqual(baseline.after.programming);
  expect(result.actions).toEqual(baseline.after.actions);
  fs.mkdirSync(directory, { recursive: true });
  // The real Performance card with frozen production scores, not a rebuilt visualization.
  const items = result.current.patterns.map((value: any) => ({
    movement: value.pattern, score: value.normalized, exerciseCount: value.exerciseIds.length, includedExercises: [] }));
  expect(items.every(i => Number.isFinite(i.score))).toBe(true);
  const data = [...result.trend].reverse().map((point: any) => ({ label: point.label, value: point.normalizedIndex }));
  await page.evaluate(({ items, data }) => (window as any).__mountPerformanceReview(items, data, true), { items, data });
  await expect(page.getByText('Pull is leading while Squat is lagging.', { exact: true })).toBeVisible();
  await expect(page.getByText('Bring squat pattern volume or effort up slightly this week.', { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(directory, `performance-before-${info.project.name}.png`), fullPage: true });
  await page.evaluate(({ items, data }) => (window as any).__mountPerformanceReview(items, data), { items, data });
  await expect(page.locator('main')).not.toContainText(/leading|lagging|Action:/);
  await page.screenshot({ path: path.join(directory, `performance-${info.project.name}.png`), fullPage: true });
  await page.evaluate(() => (window as any).__mountPerformancePageReview(true));
  await expect(page.getByText('Pull is leading while Squat is lagging.', { exact: true })).toBeVisible({ timeout: 180000 });
  await page.screenshot({ path: path.join(directory, `performance-page-before-${info.project.name}.png`), fullPage: true });
  await page.evaluate(() => (window as any).__mountPerformancePageReview());
  await expect(page.getByText('Movement Breakdown', { exact: true })).toBeVisible({ timeout: 180000 });
  await expect(page.getByText('Pull is leading while Squat is lagging.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Bring squat pattern volume or effort up slightly this week.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Squat', exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(directory, `performance-page-${info.project.name}.png`), fullPage: true });
  fs.writeFileSync(path.join(directory, `review-${info.project.name}.json`), JSON.stringify({ ...result, items }, null, 2));
});
