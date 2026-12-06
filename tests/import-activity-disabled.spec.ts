import { test, expect } from '@playwright/test';
import { CARDIO_FORMATTING_INSTRUCTIONS } from '../src/domain/import/cardioFormattingInstructions';
import { IRONFORGE_FORMATTING_HELP_PROMPT } from '../src/domain/import/ironForgeFormattingHelp';
import { getV2WorkoutFormattingPrompt } from '../src/domain/coaching/isolatedWorkoutReturnInstructions';

test.skip(process.env.IRONFORGE_ACTIVITY_DISABLED_BUILD !== '1', 'Run against the explicit compiled gate-disabled acceptance build.');
const header = 'IF Workout\nFormat Version: 1\nSession: SYNTHETIC disabled-gate import\nDate: 2026-12-06\n';

test('compiled gate-off build keeps shared importing available and rejects V2 without fallback', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__contractCopies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).__contractCopies.push(text); } } });
  });
  await page.goto('/import-activity');
  await expect(page.getByRole('heading', { name: 'Import Activity', exact: true })).toBeVisible();
  const help = page.getByTestId('activity-formatting-help');
  await help.locator('summary').first().click();
  await expect(help.getByRole('button', { name: /Copy Formatting Instructions/ })).toHaveCount(3);
  await expect(help).toContainText('V2 import is unavailable in this build');
  const prompts = [getV2WorkoutFormattingPrompt(), CARDIO_FORMATTING_INSTRUCTIONS, IRONFORGE_FORMATTING_HELP_PROMPT];
  for (const [i, title] of ['Strength Workout V2', 'Cardio Activity', 'Legacy Workout V1'].entries()) {
    await help.getByRole('button', { name: `${title} — Copy Formatting Instructions`, exact: true }).click();
    await help.getByText(`View complete ${title} instructions`, { exact: true }).click();
    await expect(help.getByRole('textbox', { name: `${title} formatting instructions`, exact: true })).toHaveValue(prompts[i]);
  }
  expect(await page.evaluate(() => (window as any).__contractCopies)).toEqual(prompts);
  await help.locator('summary').first().click();
  const input = page.getByRole('textbox', { name: 'Completed activity', exact: true });
  const text = header.replace('Version: 1', 'Version: 2') + 'Synthetic Press\nwork 95x8';
  await input.fill(text);
  await expect(page.getByRole('status')).toContainText('V2 strength workout');
  await expect(page.getByRole('alert')).toContainText('structured training is disabled');
  await expect(input).toHaveValue(text);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import activity', exact: true })).toHaveCount(0);
  await input.fill(header + 'Synthetic Press\nwork 95x8');
  await expect(page.getByRole('status')).toContainText('V1 workout');
  await expect(page.getByRole('checkbox', { name: /^I confirm/ })).toBeEnabled();
  await input.fill(header.replace('IF Workout\nFormat Version: 1\n', '') + 'Synthetic Press\nwork 95x8');
  await expect(page.getByRole('status')).toContainText('Legacy workout');
  await expect(page.getByRole('checkbox', { name: /^I confirm/ })).toBeEnabled();
  await input.fill(header + 'Activity Type: Walk\nIntent: Recovery');
  await expect(page.getByRole('status')).toContainText('Dedicated cardio');
  await page.getByRole('checkbox', { name: /^I confirm/ }).check();
  await page.getByRole('button', { name: 'Import activity', exact: true }).click();
  await expect(page).toHaveURL(/\/session\//);
  await expect(page.getByTestId('session-title')).toContainText('SYNTHETIC disabled-gate import');
  await page.goto('/history'); await expect(page.getByText('SYNTHETIC disabled-gate import', { exact: true }).first()).toBeVisible();
  await page.goto('/paste-workout'); await expect(page.getByRole('heading', { name: 'Paste Workout', exact: true })).toBeVisible();
  await page.goto('/import'); await expect(page.getByRole('heading', { name: 'Import CSV', exact: true })).toBeVisible();
});
