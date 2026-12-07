import { test, expect } from '@playwright/test';
const titles = ['Strength Workout V2', 'Cardio Activity', 'Legacy Workout V1'];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__copies = []; (window as any).__denyCopy = false;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => {
      if ((window as any).__denyCopy) throw Error('Clipboard denied');
      (window as any).__copies.push(text);
    } } });
    document.execCommand = () => false;
  });
  await page.route('**/__formatting-seed', r => r.fulfill({ contentType: 'text/html', body: 'Synthetic formatting acceptance' }));
  await page.goto('/__formatting-seed');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    await db.templates.add({ id: 'formatting-sentinel', name: 'Synthetic sentinel', createdAt: 1 });
  });
  await page.goto('/import-activity');
});

test('one collapsed help section exposes complete independent contracts and collapses again', async ({ page }) => {
  const help = page.getByTestId('activity-formatting-help');
  await expect(help).not.toHaveAttribute('open', '');
  await expect(help.getByRole('button').first()).toBeHidden();
  await help.locator('summary').first().click();
  await expect(help.getByRole('button', { name: /Copy Formatting Instructions/ })).toHaveCount(3);
  for (const title of titles) {
    const instructions = help.getByRole('textbox', { name: `${title} formatting instructions`, exact: true });
    await expect(instructions).toBeHidden();
    await help.getByText(`View complete ${title} instructions`, { exact: true }).click();
    await expect(instructions).toBeVisible(); await expect(instructions).toHaveAttribute('readonly', '');
    await help.getByText(`View complete ${title} instructions`, { exact: true }).click();
    await expect(instructions).toBeHidden();
  }
  await help.locator('summary').first().click();
  await expect(help.getByRole('button').first()).toBeHidden();
});

test('all three clipboard outputs and inspectors equal their full authoritative sources including final examples', async ({ page }) => {
  const sources = await page.evaluate(async () => {
    const v2 = await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
    const v1 = await import('/src/domain/import/ironForgeFormattingHelp.ts');
    const cardio = await import('/src/domain/import/cardioFormattingInstructions.ts');
    return { prompts: [v2.getV2WorkoutFormattingPrompt(), cardio.CARDIO_FORMATTING_INSTRUCTIONS, v1.IRONFORGE_FORMATTING_HELP_PROMPT],
      v2Contract: v2.getGymCoachReturnInstructions(), v2Examples: v2.ISOLATED_V2_RETURN_EXAMPLES, cardioExamples: cardio.CARDIO_FORMAT_EXAMPLES };
  });
  const help = page.getByTestId('activity-formatting-help'); await help.locator('summary').first().click();
  for (let i = 0; i < titles.length; i++) {
    const title = titles[i], section = help.getByRole('region', { name: `${title} formatting help`, exact: true });
    await section.getByRole('button', { name: `${title} — Copy Formatting Instructions`, exact: true }).click();
    await expect(section.getByRole('status')).toHaveText(`${title} instructions copied.`);
    await section.getByText(`View complete ${title} instructions`, { exact: true }).click();
    expect(await section.getByRole('textbox').inputValue()).toBe(sources.prompts[i]);
  }
  expect(await page.evaluate(() => (window as any).__copies)).toEqual(sources.prompts);
  expect(sources.prompts[0]).toContain(sources.v2Contract);
  expect(sources.prompts[0].match(/^```text$/gm)).toHaveLength(2);
  for (const text of sources.v2Examples) expect(sources.prompts[0]).toContain('```text\n' + text + '\n```');
  expect(sources.prompts[0].endsWith(sources.v2Examples[1] + '\n```')).toBe(true);
  expect(sources.prompts[1].match(/^```text$/gm)).toHaveLength(3);
  for (const example of sources.cardioExamples) expect(sources.prompts[1]).toContain('```text\n' + example.text + '\n```');
  expect(sources.prompts[1].endsWith(sources.cardioExamples[2].text + '\n```')).toBe(true);
  for (const section of ['REQUIRED ENVELOPE', 'OPTIONAL CLASSIFICATIONS', 'OPTIONAL MEASUREMENTS', 'TIMESTAMPS AND DURATION', 'PROVIDER IDENTITY', 'HEART-RATE ZONES AND ESTIMATES', 'QUALITATIVE NOTES AND MISSING VALUES', 'COMPLETE ILLUSTRATIVE EXAMPLES']) expect(sources.prompts[1]).toContain(section);
  expect(sources.prompts[2].endsWith('Workout notes:\n<paste notes here>')).toBe(true);
});

test('canonical examples are accepted by their existing parsers and cardio evidence matches the contract', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { CARDIO_FORMAT_EXAMPLES, CARDIO_FORMATTING_INSTRUCTIONS } = await import('/src/domain/import/cardioFormattingInstructions.ts');
    const { detectActivityFormat } = await import('/src/domain/import/activityFormatDetection.ts');
    const { parseDedicatedCardio } = await import('/src/domain/import/cardioTextAdapter.ts');
    const { ISOLATED_V2_RETURN_EXAMPLES } = await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
    const { parseIfWorkoutV2 } = await import('/src/domain/import/ifWorkoutV2.ts');
    const v1 = await import('/src/domain/import/ironForgeFormattingHelp.ts');
    const { parseWorkoutText } = await import('/src/domain/import/legacyWorkoutImport.ts');
    const { db } = await import('/src/db.ts');
    const snapshot = () => Promise.all(db.tables.map(async t => [t.name, await t.toArray()])).then(JSON.stringify);
    const before = await snapshot();
    const candidates = CARDIO_FORMAT_EXAMPLES.map(example => parseDedicatedCardio(detectActivityFormat(example.text), example.evidence).candidate);
    const extracted = [...CARDIO_FORMATTING_INSTRUCTIONS.matchAll(/```text\n([\s\S]+?)\n```/g)].map(m => m[1]);
    return { candidates, unchanged: before === await snapshot(), examplesExact: JSON.stringify(extracted) === JSON.stringify(CARDIO_FORMAT_EXAMPLES.map(e => e.text)),
      v2: ISOLATED_V2_RETURN_EXAMPLES.map(text => parseIfWorkoutV2(text).exercises.length),
      v1: [v1.IRONFORGE_COMPLETED_WORKOUT_EXAMPLE, v1.IRONFORGE_MINIMAL_WALK_EXAMPLE, v1.IRONFORGE_EXPANDED_WALK_EXAMPLE].map(text => parseWorkoutText(text).failedLines),
    };
  });
  expect(result.unchanged).toBe(true); expect(result.examplesExact).toBe(true);
  expect(result.v2.every(count => count > 0)).toBe(true); expect(result.v1).toEqual([[], [], []]);
  expect(result.candidates[0].measurements).toBeUndefined(); expect(result.candidates[1].activityType).toBeUndefined(); expect(result.candidates[1].cardioIntent).toBeUndefined();
  expect(result.candidates[2].measurements).toMatchObject({ distance: 3.42125, distanceUnit: 'mi', activeDurationSeconds: 3600, elapsedDurationSeconds: 3794, durationSeconds: 3660, energyKcal: 401.125 });
  expect(result.candidates[2].identity).toMatchObject({ providerWorkoutId: 'Illustrative/AbC:001', namespace: 'Illustrative-account' });
  expect(result.candidates[2].estimates?.[0].field).toBe('energyKcal');
});

test('clipboard failure and recovery preserve the draft and expose complete manual copying', async ({ page }) => {
  const draft = page.getByRole('textbox', { name: 'Completed activity', exact: true }); await draft.fill('Preserve this incomplete draft');
  const help = page.getByTestId('activity-formatting-help'); await help.locator('summary').first().click();
  await page.evaluate(() => { (window as any).__denyCopy = true; });
  for (const title of titles) {
    const section = help.getByRole('region', { name: `${title} formatting help`, exact: true });
    await section.getByRole('button').click(); await expect(section.getByRole('alert')).toContainText('Copy failed');
    await section.getByText(`View complete ${title} instructions`, { exact: true }).click(); await expect(section.getByRole('textbox')).toBeVisible();
  }
  await expect(draft).toHaveValue('Preserve this incomplete draft');
  await page.evaluate(() => { (window as any).__denyCopy = false; });
  const cardio = help.getByRole('region', { name: 'Cardio Activity formatting help', exact: true });
  await cardio.getByRole('button').click(); await expect(cardio.getByRole('alert')).toHaveCount(0); await expect(cardio.getByRole('status')).toContainText('copied');
});

test('clipboard fallback selects the entire cardio contract', async ({ page }) => {
  await page.evaluate(() => {
    (window as any).__denyCopy = true;
    document.execCommand = () => { const t = document.activeElement as HTMLTextAreaElement; (window as any).__fallback = t.value.slice(t.selectionStart, t.selectionEnd); return true; };
  });
  const help = page.getByTestId('activity-formatting-help'); await help.locator('summary').first().click();
  const section = help.getByRole('region', { name: 'Cardio Activity formatting help', exact: true });
  await section.getByRole('button').click(); await expect(section.getByRole('status')).toContainText('copied');
  const expected = await page.evaluate(async () => (await import('/src/domain/import/cardioFormattingInstructions.ts')).CARDIO_FORMATTING_INSTRUCTIONS);
  expect(await page.evaluate(() => (window as any).__fallback)).toBe(expected);
});

test('Start and More point to Import Activity; historical routes and CSV remain', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Import Activity/ }).click(); await expect(page).toHaveURL(/\/import-activity$/);
  await page.getByRole('button', { name: /^More/ }).click();
  await expect(page.getByRole('link', { name: 'Import Activity', exact: true })).toHaveAttribute('href', '/import-activity');
  await expect(page.getByRole('link', { name: 'Paste Workout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Import V2 workout', exact: true })).toHaveCount(0);
  for (const [url, name] of [['/paste-workout', 'Paste Workout'], ['/import-workout-v2', 'Import V2 workout'], ['/import', 'Import CSV']]) {
    await page.goto(url); await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
});

test('expanded help and complete contracts fit 320px and 390px layouts', async ({ page }) => {
  const help = page.getByTestId('activity-formatting-help'); await help.locator('summary').first().click();
  for (const title of titles) await help.getByText(`View complete ${title} instructions`, { exact: true }).click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const button of await help.getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    for (const input of await help.getByRole('textbox').all()) { await expect(input).toHaveCSS('font-size', '16px'); expect((await input.boundingBox())!.width).toBeLessThanOrEqual(width); }
  }
});
