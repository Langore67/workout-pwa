import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Configure paths in a generated runner; preserve frozen source and assertions.
function required(name) {
  if (!process.env[name]) throw new Error(`Set ${name} explicitly for this private audit.`);
  return path.resolve(process.env[name]);
}
const reference = required('IRONFORGE_E31_FROZEN_REFERENCE');
const backup = required('IRONFORGE_E31_FROZEN_BACKUP');
const output = process.env.IRONFORGE_E31_FROZEN_OUTPUT
  ? path.resolve(process.env.IRONFORGE_E31_FROZEN_OUTPUT)
  : fs.mkdtempSync(path.join(os.tmpdir(), 'ironforge-frozen-'));
assert.notEqual(output, reference, 'Output must not overwrite accepted evidence.');
for (const engine of ['chromium', 'iphone']) {
  assert(fs.existsSync(path.join(reference, `after-${engine}.json`)), `Missing accepted ${engine} capture.`);
  assert(!fs.existsSync(path.join(output, `after-${engine}.json`)), 'Choose a fresh output directory.');
}
assert(fs.existsSync(backup), 'Missing explicitly selected backup.');
const originalPath = 'tests/structured-personal-records-production.spec.ts';
const original = fs.readFileSync(originalPath, 'utf8');
const baselineLine = original.split('\n').find(line => line.includes('const baseline = JSON.parse(fs.readFileSync('));
assert(baselineLine, 'Unexpected frozen runner; do not rewrite assertions.');
let runner = original.replaceAll("'./helpers/", "'../../tests/helpers/");
for (const [pattern, replacement] of [
  [/^const FILE = .*;$/m, `const FILE = ${JSON.stringify(backup)};`],
  [/^const DIRECTORY = .*;$/m, `const DIRECTORY = ${JSON.stringify(output)};`],
]) {
  assert(pattern.test(runner), 'Unexpected frozen path declaration.');
  runner = runner.replace(pattern, () => replacement);
}
runner = runner.replace(baselineLine, () => `    const baseline = JSON.parse(fs.readFileSync(${JSON.stringify(reference)} + '/after-' + info.project.name + '.json', 'utf8'));`);
const assertions = text => text.split('\n').filter(line => /\bexpect\(/.test(line));
assert.deepEqual(assertions(runner), assertions(original));
const directory = path.resolve('coverage/i7e31');
fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(`${directory}/frozen-regression.spec.ts`, runner);
fs.writeFileSync(`${directory}/frozen.config.ts`, `import base from '../../playwright.e31.config';\nexport default { ...base, testDir: ${JSON.stringify(directory)}, testMatch: 'frozen-regression.spec.ts' };\n`);
const sha = value => createHash('sha256').update(value).digest('hex');
fs.writeFileSync(`${directory}/frozen-reference-selection.json`, JSON.stringify({
  originalTest: originalPath, originalSha256: sha(original), generatedRunnerSha256: sha(runner),
  reference, backup, output, originalTestUnchanged: fs.readFileSync(originalPath, 'utf8') === original,
  changes: ['Relative helper imports', 'Explicit accepted capture, backup and fresh output paths'],
  assertionsChanged: false, thresholdsChanged: false, inputBackupChanged: false,
  acceptedReferenceSha256: Object.fromEntries(['chromium', 'iphone'].map(engine => [engine, sha(fs.readFileSync(path.join(reference, `after-${engine}.json`)))])),
}, null, 2));
