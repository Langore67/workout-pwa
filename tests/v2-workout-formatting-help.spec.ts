import { test, expect } from '@playwright/test';
import { IRONFORGE_FORMATTING_HELP_PROMPT } from '../src/domain/import/ironForgeFormattingHelp';

async function captureClipboard(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    (window as any).__formatCopies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { (window as any).__formatCopies.push(text); },
    } });
  });
}

test('enabled V2 help starts collapsed and exposes a separately collapsible complete prompt', async ({ page }) => {
  await page.goto('/import-workout-v2');
  const help = page.getByTestId('v2-formatting-help');
  await expect(help).toBeVisible();
  await expect(help).not.toHaveAttribute('open', '');
  const copy = help.getByRole('button', { name: 'Copy V2 formatting instructions', exact: true });
  await expect(copy).toBeHidden();
  await help.locator('summary').first().click();
  await expect(copy).toBeVisible();
  const preview = help.getByLabel('V2 formatting instructions', { exact: true });
  await expect(preview).toBeHidden();
  await help.getByText('View complete V2 instructions', { exact: true }).click();
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute('readonly', '');
  await help.getByText('View complete V2 instructions', { exact: true }).click();
  await expect(preview).toBeHidden();
  await help.locator('summary').first().click();
  await expect(copy).toBeHidden();
});

test('copied prompt and actual Handoff share the exact full canonical contract and examples', async ({ page }) => {
  await captureClipboard(page);
  await page.goto('/import-workout-v2');
  const expected = await page.evaluate(async () => {
    const instructions = await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
    return { contract: instructions.getGymCoachReturnInstructions(), prompt: instructions.getV2WorkoutFormattingPrompt(), examples: instructions.ISOLATED_V2_RETURN_EXAMPLES };
  });
  const help = page.getByTestId('v2-formatting-help');
  await help.locator('summary').first().click();
  await help.getByRole('button', { name: 'Copy V2 formatting instructions', exact: true }).click();
  await expect(help.getByRole('status')).toHaveText('V2 formatting instructions copied.');
  await help.getByText('View complete V2 instructions', { exact: true }).click();
  expect(await help.getByLabel('V2 formatting instructions', { exact: true }).inputValue()).toBe(expected.prompt);
  expect(await page.evaluate(() => (window as any).__formatCopies)).toEqual([expected.prompt]);
  const [guidance, ...contractParts] = expected.prompt.split('\n\n');
  expect(guidance).toContain('confirmed completed workout results already established in this conversation');
  expect(guidance).toContain("user's latest explicit corrections");
  expect(guidance).toContain('Do not ask again for information already confirmed');
  expect(guidance).toContain('one completed workout in the required V2 plain-text code block');
  expect(guidance).toContain('Never fabricate missing measurements or intent');
  expect(contractParts.join('\n\n')).toBe(expected.contract);
  expect(expected.prompt.match(/^```text$/gm)).toHaveLength(2);
  expect(expected.prompt.match(/^```$/gm)).toHaveLength(2);
  for (const example of expected.examples) expect(expected.prompt).toContain('```text\n' + example + '\n```');
  expect(expected.prompt.endsWith(expected.examples[1] + '\n```')).toBe(true);
  expect(expected.prompt).not.toMatch(/IronForge Coach Export|COACH CONTEXT|TODAY\n|TODAY-SPECIFIC USER NOTE/);
  await page.goto('/');
  const card = page.getByTestId('gym-coach-handoff');
  await expect(card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true })).toBeEnabled();
  await card.getByRole('button', { name: 'Advanced / Preview', exact: true }).click();
  const handoff = await card.getByLabel('Gym Coach Handoff preview').inputValue();
  expect(handoff.endsWith(expected.contract + '\n')).toBe(true);
  expect(handoff.split(expected.contract)).toHaveLength(2);
});

test('clipboard fallback copies the complete selected prompt', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Clipboard denied'); } } });
    document.execCommand = (command: string) => {
      const selected = document.activeElement as HTMLTextAreaElement;
      (window as any).__fallbackCopy = { command, text: selected.value.slice(selected.selectionStart, selected.selectionEnd) };
      return true;
    };
  });
  await page.goto('/import-workout-v2');
  const help = page.getByTestId('v2-formatting-help');
  await help.locator('summary').first().click();
  await help.getByRole('button', { name: 'Copy V2 formatting instructions', exact: true }).click();
  await expect(help.getByRole('status')).toHaveText('V2 formatting instructions copied.');
  await help.getByText('View complete V2 instructions', { exact: true }).click();
  expect(await page.evaluate(() => (window as any).__fallbackCopy)).toEqual({ command: 'copy', text: await help.getByLabel('V2 formatting instructions', { exact: true }).inputValue() });
});

test('copy failure offers manual copying and a successful retry clears the error without changing input or records', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__denyFormatCopy = true;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { if ((window as any).__denyFormatCopy) throw new Error('Clipboard denied'); } } });
    document.execCommand = () => false;
  });
  await page.goto('/import-workout-v2');
  const input = page.getByRole('textbox', { name: 'Completed V2 workout', exact: true });
  await input.fill('IF Workout\nFormat Version: 2\nSession: Existing draft');
  const records = () => page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    return db.transaction('r', db.tables, async () => Object.fromEntries(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()]))));
  });
  // E2E application seeding is asynchronous; compare only after its transaction
  // commits, so fixture initialization is not mistaken for a clipboard write.
  await page.waitForFunction(async () => (await (await import('/src/db.ts')).db.templates.count()) > 0);
  const before = await records();
  const help = page.getByTestId('v2-formatting-help');
  await help.locator('summary').first().click();
  const button = help.getByRole('button', { name: 'Copy V2 formatting instructions', exact: true });
  await button.click();
  await expect(help.getByRole('alert')).toHaveText('Copy failed. Expand the complete instructions below and copy them manually.');
  await expect(help.getByRole('status')).toHaveCount(0);
  await help.getByText('View complete V2 instructions', { exact: true }).click();
  await expect(help.getByLabel('V2 formatting instructions', { exact: true })).toBeVisible();
  await page.evaluate(() => { (window as any).__denyFormatCopy = false; });
  await button.click();
  await expect(help.getByRole('status')).toHaveText('V2 formatting instructions copied.');
  await expect(help.getByRole('alert')).toHaveCount(0);
  await expect(input).toHaveValue('IF Workout\nFormat Version: 2\nSession: Existing draft');
  expect(await records()).toEqual(before);
});

for (const width of [320, 390]) test(`mobile ${width}px: readable instructions, reachable controls and no document overflow`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await captureClipboard(page);
  await page.goto('/import-workout-v2');
  const help = page.getByTestId('v2-formatting-help');
  await help.locator('summary').first().click();
  const button = help.getByRole('button', { name: 'Copy V2 formatting instructions', exact: true });
  const bounds = await button.boundingBox();
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
  await button.click();
  await expect(help.getByRole('status')).toHaveText('V2 formatting instructions copied.');
  await help.getByText('View complete V2 instructions', { exact: true }).click();
  const preview = help.getByLabel('V2 formatting instructions', { exact: true });
  await expect(preview).toBeVisible();
  expect(await preview.evaluate(el => getComputedStyle(el).fontSize)).toBe('16px');
  expect(await preview.inputValue()).toMatch(/test 100x3\n```$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`v2-formatting-help-${width}.png`), fullPage: true });
});

test('V1 assistance retains its original collapsed interface and exact shared prompt', async ({ page }) => {
  await captureClipboard(page);
  await page.goto('/paste-workout');
  const help = page.locator('details').filter({ has: page.getByText('Need help formatting a workout?', { exact: true }) });
  await expect(help).not.toHaveAttribute('open', '');
  await help.locator('summary').click();
  expect(await help.locator('pre').textContent()).toBe(IRONFORGE_FORMATTING_HELP_PROMPT);
  await help.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(help.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__formatCopies)).toEqual([IRONFORGE_FORMATTING_HELP_PROMPT]);
  await expect(page.getByRole('button', { name: 'Copy V2 formatting instructions', exact: true })).toHaveCount(0);
});
