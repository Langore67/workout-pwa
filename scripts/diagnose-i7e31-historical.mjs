import fs from 'node:fs';
import { chromium, webkit } from '@playwright/test';

// Measure the accepted pre-change compiled build using the identical historical
// phone fixture and 180-second readiness bound. This records a diagnosis, not a
// passing replacement for the enabled-build acceptance assertion.
const engine = process.argv[2] ?? 'chromium';
if (!['chromium', 'webkit'].includes(engine)) throw new Error('Choose chromium or webkit.');
const browser = await ({ chromium, webkit }[engine]).launch();
let stage = 'restore/reload';
try {
  const context = await browser.newContext({ timezoneId: 'America/New_York', serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:5204/export');
  page.once('dialog', d => d.accept());
  await Promise.all([page.waitForEvent('load'), page.locator('input[type=file][accept="application/json"]').setInputFiles('coverage/i7e31/enabled/review/historical.json')]);
  const startedAt = Date.now();
  stage = 'Start Handoff readiness';
  await page.goto('http://127.0.0.1:5204/');
  let ready = false, error;
  try {
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Copy Gym Coach Handoff' && !b.disabled)
      || document.body.textContent?.includes('buildCoachExportMetrics timed out'), undefined, { timeout: 180000 });
    ready = await page.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).isEnabled();
  } catch (e) { error = e.message; }
  const result = { engine, build: 'accepted 47a2627 pre-change disabled production artifact', fixture: 'same historical.json as enabled clean-build checks', readinessBoundMs: 180000,
    ready, elapsedMs: Date.now() - startedAt, errors, error,
    displayedErrors: (await page.locator('body').innerText()).split('\n').filter(line => /timed out|unavailable/i.test(line)),
    interpretation: ready ? 'Accepted baseline became ready; enabled-build failure requires further isolation.' : 'Accepted baseline also failed the same readiness bound; this does not close enabled/physical acceptance.' };
  fs.writeFileSync(`coverage/i7e31/historical-baseline-diagnosis-${engine}.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  const result = { engine, status: 'inconclusive', stage, error: error.message,
    interpretation: 'Diagnostic setup/readiness did not complete; this is not a passing baseline reproduction.' };
  fs.writeFileSync(`coverage/i7e31/historical-baseline-diagnosis-${engine}.json`, JSON.stringify(result, null, 2));
  console.error(JSON.stringify(result)); process.exitCode = 1;
} finally { await browser.close(); }
