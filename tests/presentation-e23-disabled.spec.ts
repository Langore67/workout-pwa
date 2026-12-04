import { test, expect } from '@playwright/test';

test('ordinary direct calls cannot deliver isolated completion context', async ({ page }) => {
  await page.route('**/__completion-disabled*', r => r.fulfill({ contentType: 'text/html', body: 'Inactive completion presentation' }));
  await page.goto('/__completion-disabled?VITE_E2E=1&technique=1');
  const result = await page.evaluate(async () => {
    localStorage.setItem('VITE_E2E', '1'); localStorage.setItem('techniqueEnabled', 'true');
    const { V2_ISOLATED_IMPORT_ENABLED } = await import('/src/domain/import/isolatedStructuredTrainingCapability.ts');
    const { deliverCompletionResult, getCompletionResult } = await import('/src/domain/coaching/completionPresentation.ts');
    deliverCompletionResult('forged', { endedAt: 10, prEvaluation: { candidates: [], comparisons: [], hits: [], proposedRecords: [] } });
    return { enabled: V2_ISOLATED_IMPORT_ENABLED, delivered: getCompletionResult('forged', 10) !== undefined };
  });
  expect(result).toEqual({ enabled: false, delivered: false });
});
