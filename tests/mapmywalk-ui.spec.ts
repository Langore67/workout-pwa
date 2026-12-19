import { test, expect } from '@playwright/test';

test('Import Activity exposes bounded MapMyWalk review controls without auto-sync', async ({ page }) => {
  await page.goto('/import-activity');
  await expect(page.getByRole('heading', { name: 'Import Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'MapMyWalk import' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync MapMyWalk' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import selected' })).toHaveCount(0);
});
