import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const commit = 'c5aa271';
fs.mkdirSync('coverage/i7d42-baseline', { recursive: true });
const source = execFileSync('git', ['show', `${commit}:src/progression.ts`], { encoding: 'utf8' })
  .replaceAll('"./db"', '"/src/db"').replaceAll('"./strength/Strength"', '"/src/strength/Strength"');
fs.writeFileSync('coverage/i7d42-baseline/progression.ts', source);
// The frozen test also checks the already accepted 12/11 historical discrepancy.
execFileSync(process.execPath, ['scripts/prepare-i7d41-baseline.mjs'], { stdio: 'inherit' });
fs.mkdirSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d42-review', { recursive: true });
