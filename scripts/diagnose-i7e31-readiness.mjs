import fs from 'node:fs';
import { webkit } from '@playwright/test';
import assert from 'node:assert/strict';

// Separate stage diagnostic; never replaces the original 180-second combined
// restore/Handoff/V2 acceptance test or overwrites its original failure evidence.
const phase = process.argv[2] ?? 'before';
assert(['before', 'after'].includes(phase));
const output = `coverage/i7e31/readiness-${phase}-webkit.json`;
if (fs.existsSync(output)) throw new Error('Preserve existing diagnostic evidence; select a new explicit diagnostic artifact.');
const browser = await webkit.launch();
const events = [];
const started = Date.now();
const context = await browser.newContext({ timezoneId: 'America/New_York', serviceWorkers: 'block' });
await context.addInitScript(() => {
  localStorage.setItem('IRONFORGE_DEBUG_COACH_DASHBOARD', '1');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__diagnosticCopy = text; } } });
});
const page = await context.newPage();
page.on('console', async msg => {
  if (msg.text().includes('[coach-dashboard]')) events.push({ ms: Date.now() - started, args: await Promise.all(msg.args().map(a => a.jsonValue().catch(() => null))) });
});
page.on('pageerror', e => events.push({ ms: Date.now() - started, error: e.message }));
try {
  await page.goto('http://127.0.0.1:5198/export');
  page.once('dialog', d => d.accept());
  await Promise.all([page.waitForEvent('load', { timeout: 180000 }), page.locator('input[type=file][accept="application/json"]').setInputFiles('coverage/i7e31/enabled/review/historical.json')]);
  events.push({ stage: 'public restore/reload completed', ms: Date.now() - started });
  const readyStarted = Date.now();
  await page.goto('http://127.0.0.1:5198/');
  await page.waitForFunction(() => document.body.textContent.includes('timed out') || [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Copy Gym Coach Handoff' && !b.disabled), undefined, { timeout: 180000 });
  events.push({ body: (await page.locator('body').innerText()).split('\n').filter(s => /timed out|unavailable/i.test(s)), ready: await page.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).isEnabled() });
  if (phase === 'after') {
    const card = page.getByTestId('gym-coach-handoff');
    await card.getByRole('button', { name: 'Copy Gym Coach Handoff', exact: true }).click();
    await card.getByRole('button', { name: 'Advanced / Preview', exact: true }).click();
    const copied = await page.evaluate(() => window.__diagnosticCopy);
    assert.equal(copied, await card.getByLabel('Gym Coach Handoff preview').inputValue());
    assert(copied.includes('encoding=structured_compact_2'));
    assert(copied.includes('Verbatim é🙂'));
    assert(copied.trimEnd().endsWith('test 100x3\n```'));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) assert(copied.includes(`phone-historical-probe-${i}-${j}`));
    events.push({ stage: 'complete historical copy equals preview', readinessAndCopyMs: Date.now() - readyStarted, characters: copied.length, all18SourceRows: true, unicodeAndTailExact: true, combinedAcceptanceTestReplaced: false });
  }
} catch (e) { events.push({ error: e.message }); process.exitCode = 1; }
finally {
  fs.writeFileSync(output, JSON.stringify(events, null, 2));
  console.log(JSON.stringify(events));
  await browser.close();
}
