import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const original = file => execFileSync('git', ['show', `47a2627:${file}`], { encoding: 'utf8' });
const directory = 'coverage/i7e31/dashboard-baseline';
fs.mkdirSync(directory, { recursive: true });
const page = original('src/pages/StartPage.tsx');
fs.writeFileSync(`${directory}/StartPage.tsx`, page.replace(/(["'])\.\.\//g, '$1../../../src/'));
const source = original('tests/start-coach-dashboard.spec.ts');
const route = `
test.beforeEach(async ({ page }) => {
  await page.route('**/src/pages/StartPage.tsx', async route => {
    const response = await route.fetch({ url: 'http://127.0.0.1:5210/coverage/i7e31/dashboard-baseline/StartPage.tsx' });
    await route.fulfill({ response });
  });
});
`;
fs.writeFileSync(`${directory}/baseline.spec.ts`, source.replaceAll('"./helpers/', '"../../../tests/helpers/').replaceAll('"../src/', '"../../../src/') + route);
fs.writeFileSync(`${directory}/baseline.config.ts`, `import base from '../../../playwright.e31.config';\nexport default { ...base, testDir: '.', testMatch: 'baseline.spec.ts' };\n`);
const sha = value => createHash('sha256').update(value).digest('hex');
fs.writeFileSync(`${directory}/reference.json`, JSON.stringify({ commit: '47a2627', originalPageSha256: sha(page), originalTestSha256: sha(source), changedAssertions: false, purpose: 'Reproduce unrelated Learnings expectation against accepted StartPage without changing workspace source or frozen evidence.' }, null, 2));
