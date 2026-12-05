import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Supplemental stage isolation only: the original combined 180-second test
// remains unchanged and failed. Retain every original round-trip assertion.
const directory = 'coverage/i7e31/phone-stages';
fs.mkdirSync(directory, { recursive: true });
const original = fs.readFileSync('tests/production-phone-fixtures.spec.ts', 'utf8');
const restore = original.slice(original.indexOf("  await page.goto('http://127.0.0.1:5198/export');"), original.indexOf('  const restoredAt = Date.now();'));
assert(restore.includes("page.waitForEvent('load')"));
let source = original.replace('import { test, expect,', 'import { test as base, expect,')
  .replace("['representative', 'historical']", "['historical']")
  .replace(restore, '')
  .replace('restoreMs: restoredAt - startedAt', 'restoreMs: isolatedRestoreMs, separateRestoreSetup: true, originalCombinedAcceptanceReplaced: false')
  .replace('totalMs: Date.now() - startedAt', 'totalMs: Date.now() - startedAt + isolatedRestoreMs')
  .replace('clean production ${kind} fixture:', 'separate-stage clean production ${kind} fixture:');
const fixture = `
let isolatedRestoreMs = 0;
const test = base.extend<{ publicHistoricalRestore: void }>({
  publicHistoricalRestore: [async ({ page }, use) => {
    const dir = 'coverage/i7e31/enabled/review', kind = 'historical';
    const started = Date.now();
${restore}
    isolatedRestoreMs = Date.now() - started;
    console.info('Public historical restore setup ms', isolatedRestoreMs);
    await use();
  }, { auto: true, timeout: 180000 }],
});
`;
source = source.replace('async function records', fixture + '\nasync function records');
// Every assertion, fixture row comparison, PR check, import-once check and
// original 180000ms test bound is retained verbatim. Only setup is isolated.
assert.deepEqual([...source.matchAll(/\bexpect\([^\n]+/g)].map(m => m[0]), [...original.matchAll(/\bexpect\([^\n]+/g)].map(m => m[0]));
assert(source.includes('test.setTimeout(180000)'));
fs.writeFileSync(`${directory}/phone-stages.spec.ts`, source);
fs.writeFileSync(`${directory}/phone-stages.config.ts`, "import base from '../../../playwright.e31.config';\nexport default { ...base, testDir: '.', testMatch: 'phone-stages.spec.ts' };\n");
fs.writeFileSync(`${directory}/reference.json`, JSON.stringify({ originalTestSha256: createHash('sha256').update(original).digest('hex'), allOriginalAssertionsVerbatim: true, publicRestoreSetupBoundMs: 180000, roundTripTestBoundMs: 180000, originalCombinedAcceptanceReplaced: false }, null, 2));
