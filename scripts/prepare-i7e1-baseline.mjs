import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'coverage/i7e1-baseline';
fs.mkdirSync(directory, { recursive: true });
const files = { 'prs.ts': 'src/prs.ts', 'progression.ts': 'src/progression.ts', 'PasteWorkoutPage.tsx': 'src/pages/PasteWorkoutPage.tsx' };
const manifest = { baselineCommit: '40dc138', instrumentation: 'Import redirection only; no persisted baseline PR evaluation.', files: {} };
for (const [name, path] of Object.entries(files)) {
  const source = execFileSync('git', ['show', `40dc138:${path}`], { encoding: 'utf8' });
  const fixture = source.replace(/(['"])\.\.?\//g, '$1/src/');
  fs.writeFileSync(`${directory}/${name}`, fixture);
  manifest.files[path] = createHash('sha256').update(source).digest('hex');
}
execFileSync(process.execPath, ['scripts/prepare-i7d41-baseline.mjs'], { stdio: 'inherit' });
fs.writeFileSync(`${directory}/manifest.json`, JSON.stringify(manifest, null, 2));
fs.mkdirSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review', { recursive: true });
