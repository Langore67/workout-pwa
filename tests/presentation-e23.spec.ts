import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const DIR = process.env.IRONFORGE_E23_PRESENTATION_DIRECTORY ?? 'coverage/i7e23';
const before = process.env.I7E23_BEFORE === '1';
test.beforeEach(async ({ page }) => {
  fs.mkdirSync(DIR, { recursive: true });
  await page.route('**/__presentation', r => r.fulfill({ contentType: 'text/html', body: 'Disposable presentation fixture' }));
  await page.goto('/__presentation');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
    await db.exercises.add({ id: 'bench', name: 'Bench Press', normalizedName: 'bench press', equipmentTags: [], createdAt: 1 });
    await db.tracks.add({ id: 'bench', exerciseId: 'bench', displayName: 'Bench Press', trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 4, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    await db.sessions.add({ id: 'source', startedAt: 1, endedAt: 10 });
    await db.sets.add({ id: 'source', sessionId: 'source', trackId: 'bench', setType: 'working', weight: 80, reps: 12, createdAt: 5 });
    await (await import('/src/prs.ts')).computeAndStorePRsForSession('source');
    await db.sessions.add({ id: 'probe', templateName: 'Load-only probe', startedAt: Date.now() - 3600000 });
    await db.sessionItems.add({ id: 'probe', sessionId: 'probe', trackId: 'bench', orderIndex: 0, createdAt: 1 });
    await repo.setOccurrenceTrainingIntent('probe', { objective: 'ordinary', exposure: 'productive' });
    await repo.addTrainingIntentSet({ id: 'probe', sessionId: 'probe', trackId: 'bench', setType: 'working', weight: 90, reps: 4, rir: 2, createdAt: Date.now() - 1000, completedAt: Date.now() - 1000 }, 'probe');
  });
});

test('load-only committed award and responsive before-after evidence', async ({ page }, info) => {
  await page.goto('/gym/probe');
  await expect(page.getByTestId('training-intent:bench')).toBeVisible();
  await page.getByText('Set intent and exceptions', { exact: true }).click();
  const layouts = [];
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    layouts.push(await page.evaluate(() => ({ width: innerWidth, pageWidth: document.documentElement.scrollWidth, controlRight: document.querySelector('[data-testid="training-intent:bench"]')!.getBoundingClientRect().right })));
    await page.screenshot({ path: `${DIR}/${before ? 'before' : 'after'}-gym-${width}-${info.project.name}.png`, fullPage: true });
  }
  await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page).toHaveURL(/\/complete\/probe/);
  await expect(page.getByText(before ? 'Weight: 90 × 4' : 'Load: 90 × 4', { exact: true })).toBeVisible();
  if (!before) {
    await expect(page.getByTestId('committed-pr-awards').getByText(/^Volume:/)).toHaveCount(0);
    await expect(page.getByTestId('committed-pr-awards').getByText(/^Estimated 1RM \(cap/)).toHaveCount(0);
  }
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return { record: await db.trackPrs.get('bench'), session: await db.sessions.get('probe') };
  });
  expect(JSON.parse(result.session!.prsJson!)[0].hits).toEqual(['weight']);
  expect(result.record).toMatchObject({ bestVolumeValue: 960, bestE1RMValue: 112, bestWeightValue: 90, bestVolumeSessionId: 'source', bestE1RMSessionId: 'source' });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    if (!before) await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `${DIR}/${before ? 'before' : 'after'}-complete-${width}-${info.project.name}.png`, fullPage: true });
  }
  fs.writeFileSync(`${DIR}/${before ? 'before' : 'after'}-probe-${info.project.name}.json`, JSON.stringify({ layouts, result }, null, 2));
  if (!before) {
    await page.getByText('PR check details', { exact: true }).click();
    const checks = page.getByTestId('completion-checks');
    await expect(checks).toContainText('Load: Award committed');
    await expect(checks).toContainText('Volume: Checked; no improvement');
    await expect(checks).toContainText('Estimated 1RM: Checked; no improvement');
    await page.reload();
    await expect(page.getByTestId('session-complete-ready')).toBeVisible();
    await expect(page.getByText('Load: 90 × 4', { exact: true })).toBeVisible();
    await expect(page.getByTestId('completion-checks')).toHaveCount(0);
    await page.goto('/gym/probe');
    await page.getByRole('button', { name: /Finish Session/i }).last().click();
    await expect(page.getByTestId('session-complete-ready')).toBeVisible();
    await expect(page.getByText('Load: 90 × 4', { exact: true })).toBeVisible();
    await expect(page.getByTestId('completion-checks')).toHaveCount(0);
  }
});

for (const kind of ['source-limited', 'cohort', 'technique', 'practice', 'assisted']) test(`${kind} completion disclosures use canonical reasons`, async ({ page }, info) => {
  test.skip(before, 'After-only acceptance');
  await page.evaluate(async kind => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    if (kind === 'source-limited') {
      await db.trackPrs.update('bench', { bestVolumeSessionId: 'missing-source' });
      await repo.patchTrainingSetMeasurements('probe', { weight: 70 });
    } else if (kind === 'assisted') await db.exercises.update('bench', { name: 'Assisted Pull Up' });
    else await repo.correctCompletedTrainingIntent('probe', 'probe', kind === 'cohort'
      ? { executionStandard: { kind: 'cohort', exerciseId: 'bench', cohortId: 'controlled-A' } }
      : { objective: 'technique_development', exposure: kind === 'practice' ? 'practice' : 'productive' });
  }, kind);
  await page.goto('/gym/probe');
  await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page.getByTestId('session-complete-ready')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Committed PR awards' })).toHaveCount(0);
  await page.getByText('PR check details', { exact: true }).click();
  const checks = page.getByTestId('completion-checks');
  await expect(checks).toContainText(kind === 'source-limited' ? 'Volume: Check unavailable' : kind === 'cohort' ? 'cannot retain separate execution cohorts' : kind === 'assisted' ? 'Assisted-load PR checks are not supported' : 'outside ordinary PR evidence');
  if (kind === 'source-limited') {
    await expect(checks).toContainText('Load: Checked; no improvement');
    await expect(checks).toContainText('historical reconciliation is required');
  }
  await expect(checks.getByRole('alert')).toHaveCount(0);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `${DIR}/${kind}-${width}-${info.project.name}.png`, fullPage: true });
  }
});

test('contextual help stays outside copied evidence and fits mobile widths', async ({ page }, info) => {
  test.skip(before, 'After-only acceptance');
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).__copied = text; } } }));
  await page.route('**/__presentation-help', r => r.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/tests/fixtures/presentationE23Harness.tsx"></script>' }));
  await page.goto('/__presentation-help');
  const handoff = page.getByTestId('gym-coach-handoff');
  await expect(handoff.getByRole('button', { name: 'Copy Gym Coach Handoff' })).toBeEnabled();
  await page.getByText('About the V2 workout return', { exact: true }).click();
  await expect(page.getByTestId('isolated-return-help').getByRole('link', { name: 'Import V2 workout' })).toHaveAttribute('href', '/import-workout-v2');
  await page.getByText('How to read strength evidence', { exact: true }).click();
  const help = page.getByTestId('strength-evidence-help');
  for (const text of ['aggregate direction', 'historical best', 'Stale evidence', 'Unknown execution', 'Different recorded execution cohorts', 'reconciliation']) await expect(help).toContainText(text);
  await handoff.getByRole('button', { name: 'Copy Gym Coach Handoff' }).click();
  const copied = await page.evaluate(() => (window as any).__copied);
  expect(copied).toContain('Literal test evidence');
  expect(copied).not.toContain('A dedicated V2 binding and preview interface is not available yet');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `${DIR}/help-${width}-${info.project.name}.png`, fullPage: true });
  }
  const summary = help.locator('summary');
  await summary.focus(); await expect(summary).toBeFocused();
  await page.keyboard.press('Enter'); await expect(help).not.toHaveAttribute('open');
});

test('recorded evidence and recorded defaults stay distinct from the future selector', async ({ page }) => {
  test.skip(before, 'After-only acceptance');
  await page.goto('/gym/probe');
  const control = page.getByTestId('training-intent:bench');
  await control.getByLabel('Default for future sets', { exact: true }).selectOption('technique');
  await control.getByText('Set intent and exceptions', { exact: true }).click();
  await expect(control.getByTestId('effective-intent:probe')).toContainText('Recorded evidence: Ordinary training');
  await expect(control.getByTestId('effective-intent:probe')).toContainText('Recorded exercise default');
  await control.getByTestId('effective-intent:probe').getByText('Evidence details', { exact: true }).click();
  await control.getByText('Recorded defaults and overrides', { exact: true }).click();
  await expect(control).toContainText('Recorded exercise default: Ordinary training');
  await expect(control).toContainText('Recorded set override: None');
  await expect(control.getByLabel('Default for future sets', { exact: true })).toHaveValue('technique');
  await page.reload();
  await expect(control.getByLabel('Default for future sets', { exact: true })).toHaveValue('technique');
  await control.getByText('Set intent and exceptions', { exact: true }).click();
  await expect(control.getByTestId('effective-intent:probe')).toContainText('Recorded evidence: Ordinary training');
});

for (const kind of ['rep-cap', 'zero-first', 'mixed']) test(`${kind}: completion status follows authoritative metric scoring`, async ({ page }, info) => {
  test.skip(process.env.IRONFORGE_ARCHIVED_MODULE_AUDIT !== '1', 'Requires explicitly prepared archived comparison modules.');
  test.skip(before, 'After-only acceptance');
  await page.evaluate(async kind => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    await repo.patchTrainingSetMeasurements('probe', { weight: kind === 'zero-first' ? 0 : 100, reps: kind === 'zero-first' ? 1 : 21 });
    if (kind === 'zero-first') await db.trackPrs.delete('bench');
    if (kind === 'mixed') await repo.addTrainingIntentSet({ id: 'scored', sessionId: 'probe', trackId: 'bench', setType: 'working', weight: 90, reps: 4, rir: 2, createdAt: Date.now(), completedAt: Date.now() }, 'probe');
  }, kind);
  const previews = await page.evaluate(async () => {
    const current = await import('/src/prs.ts');
    const baseline = await import('/coverage/i7e23-baseline/prs.ts');
    const originalNow = Date.now, at = Date.now();
    Date.now = () => at;
    try {
      const { metricOutcomes, ...canonical } = await current.previewPRsForSession('probe');
      return { canonical, baseline: await baseline.previewPRsForSession('probe'), metricOutcomes };
    } finally { Date.now = originalNow; }
  });
  expect(previews.canonical).toEqual(previews.baseline);
  page.on('dialog', async dialog => { const message = dialog.message(); await dialog.dismiss(); throw new Error(`Unexpected completion dialog: ${message}`); });
  await page.goto('/gym/probe');
  await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page.getByTestId('session-complete-ready')).toBeVisible();
  await page.getByText('PR check details', { exact: true }).click();
  const checks = page.getByTestId('completion-checks');
  await expect(checks).toContainText(`Estimated 1RM: ${kind === 'mixed' ? 'Checked; no improvement' : 'Not scored'}`);
  if (kind !== 'mixed') await expect(checks).not.toContainText('Estimated 1RM: Checked; no improvement');
  await expect(page.getByTestId('committed-pr-awards').getByText(/^Estimated 1RM/)).toHaveCount(0);
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const { getCompletionResult } = await import('/src/domain/coaching/completionPresentation.ts');
    const session = (await db.sessions.get('probe'))!;
    return { evaluation: getCompletionResult('probe', session.endedAt), session, record: await db.trackPrs.get('bench') };
  });
  expect(result.evaluation?.metricOutcomes?.find(r => r.metric === 'e1rm')?.status).toBe(kind === 'mixed' ? 'evaluated' : 'unscored');
  expect(result.evaluation?.comparisons.find(r => r.metric === 'e1rm')?.compatible).toBe(true);
  expect(JSON.parse(result.session.prsJson!)[0].hits).toEqual(['volume', 'weight']);
  expect(result.record?.bestE1RMValue).toBe(kind === 'zero-first' ? undefined : 112);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `${DIR}/correction-${kind}-${width}-${info.project.name}.png`, fullPage: true });
  }
  fs.writeFileSync(`${DIR}/correction-${kind}-${info.project.name}.json`, JSON.stringify(result, null, 2));
});
