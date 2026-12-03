import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'coverage/i7d43-baseline';
fs.mkdirSync(directory, { recursive: true });
const source = execFileSync('git', ['show', '721168c:src/prs.ts'], { encoding: 'utf8' });
const fixture = source.replaceAll("'./db'", "'/src/db'").replaceAll('"./strength/Strength"', '"/src/strength/Strength"').replaceAll('"./domain/trackingMode"', '"/src/domain/trackingMode"')
  .replace('sessionId: string): Promise<PRHit[]>', 'sessionId: string, options: { onCandidateSet?: (id: string) => void; onProposedRecord?: (row: TrackPRs) => void } = {}): Promise<PRHit[]>')
  .replace('for (const s of rows) {', 'for (const s of rows) { options.onCandidateSet?.(s.id);')
  .replace('await db.trackPrs.put(updated);', 'options.onProposedRecord?.(updated); // read-only baseline observation');
fs.writeFileSync(`${directory}/prs.ts`, fixture);
const progression = execFileSync('git', ['show', '721168c:src/progression.ts'], { encoding: 'utf8' })
  .replaceAll('"./db"', '"/src/db"').replaceAll('"./strength/Strength"', '"/src/strength/Strength"')
  .replaceAll("'./domain/strength/gymStrengthReference'", "'/src/domain/strength/gymStrengthReference'");
fs.writeFileSync(`${directory}/progression.ts`, progression);
fs.writeFileSync(`${directory}/manifest.json`, JSON.stringify({ baselineCommit: '721168c', sourceSha256: createHash('sha256').update(source).digest('hex'), instrumentation: 'Redirect imports, observe candidates/proposed records and suppress writes; metric and comparison logic unchanged.' }, null, 2));
// Frozen fixture also retains D.4.1's accepted identity reconciliation evidence.
execFileSync(process.execPath, ['scripts/prepare-i7d41-baseline.mjs'], { stdio: 'inherit' });
fs.mkdirSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d43-review', { recursive: true });
