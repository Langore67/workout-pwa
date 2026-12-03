import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const DIR = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review';
export const V1_MEASUREMENTS = [
  'work 132.5x12 @2.5', 'work BWx8', 'work BW+25x8 @2', 'work BW-40x8 @3', 'work -40x8', 'work 0x12', 'work Barx12',
  'work x12', 'work 30s', 'work 1.5 min', 'work BWx30s', 'work BWx1.5min', 'work 50x30s', 'work 50x1.5min',
  'work BWx20m', 'work 50x20m', 'work 50x0.02km', 'conditioning 0.25 miles', 'conditioning duration 01:30',
  'warmup 45x10', 'technique 95x10', 'corrective BWx12', 'diagnostic BWx12', 'rehab BWx12', 'test 95x10',
  'drop 95x10', 'failure 95x10', 'practice 45x10', 'work 25x10/side @1.5 | side observation',
  'work 0x0', 'work BWx0s', 'work BWx0m', 'work 95x10 @-1', 'work BWx2kg', 'cardio unstructured human observation',
];
test('V1 measurement inventory and exact committed parser parity', async ({ page }, info) => {
  await page.route('**/__measurement-inventory', r => r.fulfill({ contentType: 'text/html', body: '<html>Inventory</html>' }));
  await page.goto('/__measurement-inventory');
  const rows = await page.evaluate(async lines => {
    const runtime = (await import('/@react-refresh')).default;
    runtime.injectIntoGlobalHook(window);
    (window as any).$RefreshReg$ = () => {};
    (window as any).$RefreshSig$ = () => (type: unknown) => type;
    (window as any).__vite_plugin_react_preamble_installed__ = true;
    const baseline = await import('/coverage/i7e1-baseline/PasteWorkoutPage.tsx');
    const current = await import('/src/pages/PasteWorkoutPage.tsx');
    return lines.map(line => {
      const text = `IF Workout\nFormat Version: 1\nSession: Inventory\nDate: 2026-11-26\nBench Press\n${line}`;
      return { line, baseline: baseline.parseWorkoutText(text), current: current.parseWorkoutText(text) };
    });
  }, V1_MEASUREMENTS);
  for (const row of rows) expect(row.current, row.line).toEqual(row.baseline);
  fs.writeFileSync(`${DIR}/v1-parser-inventory-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});
