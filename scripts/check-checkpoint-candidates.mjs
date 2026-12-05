import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Read-only index/worktree inspection. No staging, commits or private payloads.
const git = args => execFileSync('git', args, { encoding: 'utf8' });
const candidates = [...new Set(git(['ls-files', '--modified', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean))].sort();
const tracked = new Set(git(['ls-files', '-z']).split('\0').filter(Boolean));
assert.equal(git(['diff', '--cached', '--name-only']).trim(), '', 'Review requires an untouched index.');
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const archivedRoot = 'coverage/private-checkpoint-originals';
const originals = JSON.parse(fs.readFileSync(`${archivedRoot}/sha256.json`, 'utf8'));
for (const [file, hash] of Object.entries(originals)) assert.equal(sha(`${archivedRoot}/${file}`), hash, 'Archived original changed.');
const maintenance = JSON.parse(fs.readFileSync(`${archivedRoot}/docs/verification/carry-pallof-taxonomy-2026-12-04.json`, 'utf8'));
const approved = JSON.parse(fs.readFileSync(`${archivedRoot}/docs/verification/carry-pallof-taxonomy-2026-12-04.approved-validation.json`, 'utf8'));
assert.equal(sha('maintenance/carry-pallof-taxonomy-2026-12-04.candidate.json').toUpperCase(), approved.candidateSha256);
assert.equal(sha('maintenance/carry-pallof-taxonomy-2026-12-04.approved.json').toUpperCase(), approved.approvedArtifactSha256);
const privateValues = new Set([
  maintenance.sourceBackupSha256,
  ...maintenance.script.operations.map(row => row.key),
  ...maintenance.todaySets.flatMap(row => [row.id, row.trackId]),
  ...maintenance.inventory.flatMap(row => row.tracks.map(track => track.id)),
]);
const findings = [];
const patterns = [
  ['account path', /[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+/i],
  ['concrete private LAN address', /192\.168\.\d+\.\d+|\b10\.\d+\.\d+\.\d+\b/],
  ['personal export filename', /workoutapp_backup_\d/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['credential', /\b(?:sk-proj-|ghp_|github_pat_)[A-Za-z0-9_-]{15,}|AKIA[A-Z0-9]{16}/],
];
for (const file of candidates) {
  if (/\.(pem|key|pfx|p12|crt|cer)$/i.test(file) || /^(coverage|dist|test-results|playwright-report)\//.test(file)) findings.push({ file, kind: 'excluded artifact' });
  if (file.endsWith('.png')) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const [kind, pattern] of patterns) if (pattern.test(text)) findings.push({ file, kind });
  for (const value of privateValues) if (value && text.includes(value)) { findings.push({ file, kind: 'private maintenance identity or fingerprint' }); break; }
  if (file.endsWith('.mjs')) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `JavaScript syntax check failed: ${file}`);
  }
  // Check added files in full; tracked files use git diff --check below so
  // unrelated preexisting whitespace is not attributed to this checkpoint.
  if (!tracked.has(file)) {
    const check = spawnSync('git', ['diff', '--no-index', '--check', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', file], { encoding: 'utf8' });
    if (check.status > 1 || check.stdout.trim()) findings.push({ file, kind: 'whitespace' });
  }
}
execFileSync('git', ['diff', '--check'], { stdio: 'pipe' });
for (const file of ['docs/verification/i7e31-summary.json', 'docs/verification/i7e32a-summary.json']) {
  const report = JSON.parse(fs.readFileSync(file));
  for (const link of report.relatedReports) assert(fs.existsSync(path.resolve(path.dirname(file), link)), 'Broken sanitized report reference.');
}
assert.deepEqual(findings, [], 'Candidate privacy/whitespace findings: ' + JSON.stringify(findings));
const counts = {};
for (const file of candidates) {
  const category = file.startsWith('src/') ? 'applicationSource' : file.startsWith('tests/') ? 'regressionTestsAndHelpers'
    : file.startsWith('docs/') ? 'documentationAndEvidence' : 'testingInfrastructureAndExclusions';
  counts[category] = (counts[category] ?? 0) + 1;
}
const result = { candidateCount: candidates.length, counts, candidates, sensitiveFindings: 0,
  archivedOriginalsHashVerified: Object.keys(originals).length, maintenanceArtifactsHashVerified: 2,
  trackedAndUntrackedWhitespaceChecks: 'passed', javaScriptSyntaxChecks: 'passed', sanitizedReportReferences: 'resolved', indexEmpty: true };
fs.mkdirSync('coverage', { recursive: true });
fs.writeFileSync('coverage/checkpoint-candidate-review.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ...result, candidates: undefined }));
