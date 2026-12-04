import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off', screenshot: 'off' });
const asOf = Date.parse('2026-11-27T13:51:00.000Z');
const at = (date: string) => Date.parse(date);
function fixture() {
  const tax = (pattern: string, exerciseLaterality = 'bilateral') => ({ taxonomyVersion: '1.1.0', disposition: 'pattern', pattern, exerciseLaterality, provenance: 'reviewed_catalog_mapping' });
  const exercises = [
    { id: 'bench', name: 'Bench', movementPattern: 'push', movementTaxonomy: tax('horizontal_push') },
    { id: 'curl', name: 'Curl', movementPattern: 'pull', movementTaxonomy: { ...tax(''), disposition: 'accessory', pattern: undefined } },
    { id: 'broad', name: 'Legacy Pull', movementPattern: 'pull' },
    { id: 'scap', name: 'Scapular Pull-Up', movementTaxonomy: tax('vertical_pull') },
    { id: 'core', name: 'Plank', movementTaxonomy: tax('core', 'unknown') },
    { id: 'glute', name: 'Bridge', movementTaxonomy: tax('glute_extension') },
    { id: 'step', name: 'Step Up - Left', movementTaxonomy: tax('lunge', 'unilateral') },
  ].map(e => ({ normalizedName: e.name.toLowerCase(), createdAt: 1, equipmentTags: [], ...e }));
  const tracks = exercises.map(e => ({ id: e.id, exerciseId: e.id, displayName: e.name, trackType: e.id === 'scap' ? 'corrective' : 'strength' }));
  const sessions = [
    { id: 'floor', startedAt: at('2026-01-01T12:00:00Z'), endedAt: at('2026-01-01T13:00:00Z') },
    { id: 'now', startedAt: at('2026-11-26T12:00:00Z'), endedAt: at('2026-11-26T13:00:00Z') },
    { id: 'prior', startedAt: at('2026-11-09T12:00:00Z'), endedAt: at('2026-11-09T13:00:00Z') },
  ];
  const sets = exercises.map(e => ({ id: e.id, sessionId: 'now', trackId: e.id, reps: 8, setType: 'working', completedAt: sessions[1].endedAt }));
  sets.push({ ...sets[0], id: 'bench-two' });
  sets.push({ ...sets[0], id: 'prior', sessionId: 'prior', completedAt: sessions[2].endedAt });
  return { sessions, sets, tracks, exercises, asOf };
}
async function boot(page: Page) {
  await page.route('**/__training-exposure-card', route => route.fulfill({ contentType: 'text/html', body: '<html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;</script><script type="module" src="/tests/fixtures/trainingExposureCardHarness.tsx"></script></html>' }));
  await page.goto('/__training-exposure-card');
  await page.waitForFunction(() => typeof (window as any).__buildExposure === 'function');
}
async function mount(page: Page, args = fixture()) {
  const result = await page.evaluate(args => (window as any).__buildExposure(args), args);
  await expect(page.getByTestId('exposure-summary-sets')).toBeVisible();
  expect(result.unchanged).toBe(true);
  return result.model;
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('defaults, all six windows, current/delta counts, zero patterns and family independence', async ({ page }) => {
  await boot(page); const model = await mount(page);
  await expect(page.getByLabel('Training Exposure period')).toHaveValue('rolling_14_days');
  await expect(page.getByRole('button', { name: 'Patterns', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('exposure-movement-horizontal_push')).toHaveText(/Horizontal push2\+1/);
  await expect(page.getByTestId('exposure-movement-carry')).toHaveText(/Carry00/);
  await expect(page.locator('.exposure-bar-row')).toHaveCount(12);
  const keys = ['week_to_date', 'previous_complete_week', 'rolling_14_days', 'rolling_28_days', 'rolling_90_days', 'all_history'];
  for (const key of keys) {
    await page.getByLabel('Training Exposure period').selectOption(key);
    const c = model.comparisons.windows[key];
    await expect(page.getByTestId('exposure-summary-sets').locator('strong')).toHaveText(String(c.current.observedCounts.qualifyingSets));
    await expect(page.getByTestId('exposure-summary-sessions').locator('strong')).toHaveText(String(c.current.observedCounts.qualifyingStrengthSessions));
    if (key === 'all_history') await expect(page.locator('.exposure-change')).toHaveCount(0);
    else await expect(page.getByTestId('exposure-summary-sets')).toContainText(`${c.counts.qualifyingSets.difference < 0 ? '−' + Math.abs(c.counts.qualifyingSets.difference) : c.counts.qualifyingSets.difference > 0 ? '+' + c.counts.qualifyingSets.difference : '0'} vs previous`);
  }
  await page.getByLabel('Training Exposure period').selectOption('rolling_14_days');
  await page.getByRole('button', { name: 'Families', exact: true }).click();
  await expect(page.getByTestId('exposure-movement-push')).toHaveText(/Push2\+1/);
  await expect(page.getByTestId('exposure-movement-pull')).toHaveText(/Pull00/); // broad-only and accessory are excluded
  await expect(page.getByTestId('exposure-movement-core')).toHaveText(/Core1\+1/);
  await expect(page.getByTestId('exposure-movement-glute_extension')).toHaveText(/Glute extension1\+1/);
  await expect(page.locator('.exposure-bar-row')).toHaveCount(10);
  await noOverflow(page);
});

test('native period select reserves its full text height for all six labels at mobile widths', async ({ page }, testInfo) => {
  await boot(page); await mount(page);
  const select = page.getByLabel('Training Exposure period');
  const options = await select.locator('option').evaluateAll(options => options.map(option => ({ value: (option as HTMLOptionElement).value, text: option.textContent })));
  expect(options).toHaveLength(6);
  const originalViewport = page.viewportSize()!;
  for (const width of [originalViewport.width, 390, 320]) {
    await page.setViewportSize({ width, height: originalViewport.height });
    for (const option of options) {
      await select.selectOption(option.value);
      await expect(select).toHaveValue(option.value);
      const metrics = await select.evaluate(element => {
        const style = getComputedStyle(element);
        return { height: element.getBoundingClientRect().height, paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, boxSizing: style.boxSizing, fontSize: style.fontSize, appearance: style.getPropertyValue('appearance'), selectedText: (element as HTMLSelectElement).selectedOptions[0].text };
      });
      expect(metrics).toMatchObject({ height: 44, paddingTop: '0px', paddingBottom: '0px', boxSizing: 'border-box', fontSize: '16px', selectedText: option.text });
      expect(metrics.appearance).not.toBe('none'); // Keep the native picker and arrows.
      await noOverflow(page);
    }
  }
  await testInfo.attach('native-select-320px', { body: await select.screenshot(), contentType: 'image/png' });
});

test('classification, provenance, laterality, exact-boundary information and focus return', async ({ page }) => {
  await boot(page); await mount(page);
  await expect(page.getByRole('img', { name: /Distribution of 7 qualifying sets/ })).toBeVisible();
  await expect(page.getByTestId('exposure-broad-limitation')).toHaveText('Current period contains 1 broad-only set, limiting movement-pattern comparisons.');
  await expect(page.getByTestId('exposure-summary-sessions')).toContainText('Strength sessions');
  await expect(page.getByTestId('exposure-summary-sets')).toContainText('Qualifying sets');
  await expect(page.getByTestId('exposure-summary-controls')).toContainText('Control sets');
  await expect(page.locator('.exposure-separate')).not.toContainText('Control sets');
  await expect(page.getByTestId('exposure-movement-anti_rotation')).toContainText('Anti-rotation');
  await page.getByText('Classification & laterality details', { exact: true }).click();
  await expect(page.getByRole('row', { name: /Valid classification/ })).toContainText('7 / 7');
  await expect(page.getByRole('row', { name: /Reviewed persisted taxonomy/ })).toContainText('6 / 7');
  await expect(page.getByRole('row', { name: /Broad-only evidence/ })).toContainText('1 / 7');
  await expect(page.locator('.exposure-details')).toContainText('Side-specific qualifying sets: 1 current');
  await page.getByText('Persisted catalog laterality', { exact: true }).click();
  await expect(page.locator('.exposure-details')).toContainText('Bench: bilateral');
  await expect(page.locator('.exposure-details')).toContainText('Step Up - Left: unilateral');
  await expect(page.locator('.exposure-details')).toContainText('Plank: unknown');
  const info = page.getByRole('button', { name: 'Training Exposure information', exact: true });
  await info.click();
  const dialog = page.getByRole('dialog', { name: 'Training Exposure information' });
  await expect(dialog).toBeVisible(); await expect(dialog).toContainText('America/New_York');
  await expect(dialog).toContainText('end inclusive');
  await page.keyboard.press('Escape'); await expect(info).toBeFocused();
  await noOverflow(page);
});

test('period-specific broad-only messages preserve unavailable and all-history distinctions', async ({ page }) => {
  await boot(page); const model = await mount(page);
  const message = page.getByTestId('exposure-broad-limitation');
  const window = model.comparisons.windows.rolling_14_days;
  // Presentation-only variants; canonical count calculations are tested separately.
  window.previous.observedCounts.accounting.broad_only = 3;
  await page.evaluate(model => (globalThis as any).__mountExposure({ model }), model);
  await expect(message).toHaveText('Current period contains 1 broad-only set; previous period contains 3 broad-only sets, limiting movement-pattern comparisons.');
  window.current.observedCounts.accounting.broad_only = 0;
  await page.evaluate(model => (globalThis as any).__mountExposure({ model }), model);
  await expect(message).toHaveText('Previous period contains 3 broad-only sets, limiting movement-pattern comparisons.');
  window.previous.coverage.state = 'partial_history'; window.availability = 'insufficient_history';
  await page.evaluate(model => (globalThis as any).__mountExposure({ model }), model);
  await expect(message).toContainText('3 broad-only sets in recorded history');
  await expect(message).toContainText('comparisons are unavailable');
  window.previous.observedCounts.accounting.broad_only = 0;
  await page.evaluate(model => (globalThis as any).__mountExposure({ model }), model);
  await expect(message).toHaveCount(0);
  await page.getByLabel('Training Exposure period').selectOption('all_history');
  await expect(message).toHaveText('Current period contains 1 broad-only set, limiting movement-pattern specificity.');
});

test('loading, error, empty, partial-history, zero changes and drop/failure terminology', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => (window as any).__mountExposure({ model: null, loading: true }));
  await expect(page.getByRole('status')).toHaveText('Loading Training Exposure…');
  await page.evaluate(() => (window as any).__mountExposure({ model: null, error: 'Read failed' }));
  await expect(page.getByRole('status')).toContainText('unavailable');
  const data = fixture(); data.sets = [];
  await mount(page, data);
  await expect(page.getByText('No qualifying strength sets recorded in this period.')).toBeVisible();
  await expect(page.getByTestId('exposure-summary-sets')).toContainText('0 vs previous');
  await mount(page, { ...data, sessions: [] });
  await expect(page.getByTestId('exposure-summary-sets')).toContainText('Comparison unavailable');
  const partial = fixture(); partial.sessions = partial.sessions.filter(s => s.id === 'now'); partial.sets = partial.sets.filter(s => s.sessionId === 'now');
  await mount(page, partial);
  await expect(page.getByTestId('exposure-summary-sets')).toContainText('Comparison unavailable');
  await expect(page.locator('.exposure-notice').first()).toContainText('current-period history is partial');
  const drops = fixture(); drops.sets.push({ ...drops.sets[0], id: 'drop', setType: 'drop' }, { ...drops.sets[0], id: 'failure', setType: 'failure' });
  await mount(page, drops);
  await expect(page.getByTestId('exposure-summary-sets')).toContainText('Qualifying sets');
  await expect(page.getByTestId('exposure-summary-sets')).not.toContainText('Qualifying working sets');
  await expect(page.getByText(/7 working · 1 drop · 1 failure sets/)).toBeVisible();
  await noOverflow(page);
});

test('verified production default, six periods, canonical invariance and review screenshots', async ({ page }, testInfo) => {
  test.skip(!process.env.IRONFORGE_EXPOSURE_BACKUP || !process.env.IRONFORGE_EXPOSURE_SCREENSHOTS, 'Requires private production audit paths.');
  const backupPath = path.resolve(process.env.IRONFORGE_EXPOSURE_BACKUP!);
  const directory = path.resolve(process.env.IRONFORGE_EXPOSURE_SCREENSHOTS!);
  for (const target of [backupPath, directory]) expect(path.relative(path.resolve('.'), target).startsWith('..')).toBe(true);
  const text = fs.readFileSync(backupPath, 'utf8');
  expect(createHash('sha256').update(text).digest('hex').toUpperCase()).toBe('2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
  const backup = JSON.parse(text);
  await boot(page); const model = await mount(page, { ...backup.tables, asOf });
  const card = page.getByTestId('coach-dashboard-training-exposure');
  for (const [key, n, delta] of [['sessions', 6, '−3'], ['sets', 152, '−54'], ['controls', 35, '−1']]) {
    await expect(page.getByTestId(`exposure-summary-${key}`).locator('strong')).toHaveText(String(n));
    await expect(page.getByTestId(`exposure-summary-${key}`)).toContainText(`${delta} vs previous`);
  }
  for (const [key, n, delta] of [['horizontal_push', 38, '+10'], ['horizontal_pull', 7, '+2'], ['vertical_push', 7, '+7'], ['vertical_pull', 35, '−1'], ['squat', 6, '+6'], ['hinge', 5, '+5'], ['lunge', 22, '+14']]) {
    await expect(page.getByTestId(`exposure-movement-${key}`)).toContainText(String(n));
    await expect(page.getByTestId(`exposure-movement-${key}`)).toContainText(String(delta));
  }
  await expect(page.getByRole('img', { name: /120 specific patterns, 0 broad-only, 32 accessories, 0 unclassified/ })).toBeVisible();
  await expect(page.locator('.exposure-completeness')).toHaveText('152 / 152 valid classifications100% reviewed taxonomy · 120 specific-pattern sets');
  await expect(page.getByTestId('exposure-broad-limitation')).toHaveText('Previous period contains 49 broad-only sets, limiting movement-pattern comparisons.');
  const positiveColor = await page.getByLabel('Horizontal push change', { exact: true }).evaluate(element => getComputedStyle(element).color);
  const negativeColor = await page.getByLabel('Vertical pull change', { exact: true }).evaluate(element => getComputedStyle(element).color);
  expect(positiveColor).toBe(negativeColor);
  fs.mkdirSync(directory, { recursive: true });
  const height = await card.evaluate(element => element.getBoundingClientRect().height);
  fs.writeFileSync(path.join(directory, `card-height-${testInfo.project.name}.json`), JSON.stringify({ viewport: page.viewportSize(), height }));
  await card.screenshot({ path: path.join(directory, `training-exposure-${testInfo.project.name}.png`) });
  await page.getByText('Classification & laterality details', { exact: true }).click();
  await expect(page.getByRole('row', { name: /^Valid classification/ })).toContainText('152 / 152');
  await expect(page.getByRole('row', { name: /^Valid classification/ })).toContainText('206 / 206');
  await expect(page.getByRole('row', { name: /^Reviewed persisted taxonomy/ })).toContainText('157 / 206');
  await card.screenshot({ path: path.join(directory, `training-exposure-details-${testInfo.project.name}.png`) });
  await page.getByText('Classification & laterality details', { exact: true }).click();
  for (const [key, c] of Object.entries(model.comparisons.windows) as Array<[string, any]>) {
    await page.getByLabel('Training Exposure period').selectOption(key);
    await expect(page.getByTestId('exposure-summary-sets').locator('strong')).toHaveText(String(c.current.observedCounts.qualifyingSets));
    await expect(page.getByTestId('exposure-summary-controls').locator('strong')).toHaveText(String(c.current.observedCounts.controlSets));
    await expect(page.getByTestId('exposure-summary-sessions').locator('strong')).toHaveText(String(c.current.observedCounts.qualifyingStrengthSessions));
    for (const [pattern, n] of Object.entries(c.current.observedCounts.specificPatterns)) {
      await expect(page.getByTestId(`exposure-movement-${pattern}`).locator('strong')).toHaveText(String(n));
      if (key !== 'all_history') {
        const delta = c.counts.specificPatterns[pattern].difference;
        const expected = delta === null ? '—' : delta < 0 ? `−${Math.abs(delta)}` : delta > 0 ? `+${delta}` : '0';
        await expect(page.getByTestId(`exposure-movement-${pattern}`).locator(':scope > span')).toHaveText(expected);
      }
    }
    await noOverflow(page);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await noOverflow(page);
});
