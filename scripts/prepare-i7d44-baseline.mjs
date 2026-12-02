import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'coverage/i7d44-baseline';
fs.mkdirSync(directory, { recursive: true });
for (const file of ['prs.ts', 'progression.ts']) {
  const source = execFileSync('git', ['show', `1b216e6:src/${file}`], { encoding: 'utf8' });
  // Only redirect relative module imports. The frozen audit calls preview only.
  const fixture = source.replace(/(['"])\.\//g, '$1/src/');
  fs.writeFileSync(`${directory}/${file}`, fixture);
  fs.writeFileSync(`${directory}/${file}.sha256`, createHash('sha256').update(source).digest('hex'));
}
execFileSync(process.execPath, ['scripts/prepare-i7d41-baseline.mjs'], { stdio: 'inherit' });
fs.mkdirSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d44-review', { recursive: true });
fs.writeFileSync(`${directory}/manifest.json`, JSON.stringify({ baselineCommit: '1b216e6', instrumentation: 'Import redirection only; frozen PR evaluation uses the committed read-only preview.' }, null, 2));
