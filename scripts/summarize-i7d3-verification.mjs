import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const directory = process.argv[2] ?? 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d3-review';
const read = file => JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
const readText = file => {
  const bytes = fs.readFileSync(file);
  return bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\r', '');
};
const diagnostics = file => {
  const raw = readText(file);
  return raw.split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(s => /^src\//.test(s))
    .map(s => s.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
};
const before = diagnostics('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d2-review/typescript-i7d2-final.txt');
const after = diagnostics('coverage/i7d3-typescript-final.txt');
const remaining = [...before], added = [];
for (const row of after) { const i = remaining.indexOf(row); if (i < 0) added.push(row); else remaining.splice(i, 1); }
const typeScript = { baselineCommit: '462eaa3', baseline: before.length, current: after.length, exactDiagnosticMultiset: !added.length && !remaining.length, added, removed: remaining };
fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(path.join(directory, 'typescript-comparison.json'), JSON.stringify(typeScript, null, 2));
const reports = {};
for (const name of ['focused-final', 'snapshot-lifecycle-final', 'frozen-initial', 'regressions', 'boundaries', 'taxonomy-period-import-pr', 'disabled', 'baseline-format-reproduction', 'baseline-alias-reproduction', 'ordinary-alias', 'intermittent-import-rerun']) {
  if (!fs.existsSync(path.join(directory, `${name}.json`))) { reports[name] = { pending: true }; continue; }
  const report = read(`${name}.json`);
  const tests = [];
  const visit = suite => { for (const spec of suite.specs ?? []) for (const test of spec.tests) tests.push({ title: spec.title, project: test.projectName, ...test }); for (const child of suite.suites ?? []) visit(child); };
  for (const suite of report.suites ?? []) visit(suite);
  reports[name] = { ...report.stats, failures: tests.filter(t => !['expected', 'skipped'].includes(t.status)).map(t => ({ title: t.title, project: t.project, status: t.status, errors: t.results.flatMap(r => r.errors ?? []).map(e => e.message) })) };
  if (name === 'focused-final' || name === 'snapshot-lifecycle-final') {
    const syntheticDirectory = path.join(directory, 'synthetic'); fs.mkdirSync(syntheticDirectory, { recursive: true });
    for (const test of tests) for (const result of test.results) for (const attachment of result.attachments ?? []) {
      if (attachment.contentType !== 'application/json') continue;
      const content = attachment.path ? fs.readFileSync(attachment.path) : Buffer.from(attachment.body, 'base64');
      JSON.parse(content.toString());
      const file = `${test.project}-${test.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 90)}-${attachment.name}`;
      fs.writeFileSync(path.join(syntheticDirectory, file), content);
    }
  }
}
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const result = read(`invariance-${engine}.json`);
  frozen[engine] = { backupSha256: result.backupSha256, sets: result.intentStats.storedSets, historicalTechnique: result.intentStats.historicalTechnique,
    historicalTechniqueQualifyingEvents: result.intentStats.historicalTechniqueQualifyingEvents,
    controlSets: result.metrics.trainingExposure.windows.allHistory.taxonomy.controlExposureCount,
    qualifyingCounts: Object.values(result.metrics.trainingExposureEvidence.comparisons.windows).map(w => w.current.observedCounts.qualifyingSets),
    currentStrength: result.current.normalizedIndex, priorStrength: result.prior.normalizedIndex, delta14d: result.current.normalizedIndex - result.prior.normalizedIndex,
    exportCharacters: result.text.length, coach: result.report.snapshot, weeklyPoints: result.trend.length,
    recordsUnchanged: result.recordsUnchanged, historicalMetadataCount: result.intentMetadataCount,
    comparisonBaseline: result.comparableAudit.baseline, allComparableEvidenceExact: result.comparableAudit.exact,
    exercisesAudited: result.comparableAudit.rows.length, scoring: result.strengthAudit.exact,
    historicalContributorPresentationPreserved: result.strengthAudit.preservedHistoricalPresentation,
    actualScoringObservations: result.strengthAudit.contributors.current.actualCount,
    displayedContributorObservations: result.strengthAudit.contributors.current.displayedCount,
    rdl: result.comparableAudit.rdl.current };
}
const gateFiles = ['src/domain/import/ifWorkoutV2.ts', 'src/domain/sets/recordingIntentWorkflow.ts'];
const gates = Object.fromEntries(gateFiles.map(file => [file, fs.readFileSync(file, 'utf8').replaceAll('\r', '') === execFileSync('git', ['show', `462eaa3:${file}`], { encoding: 'utf8' }).replaceAll('\r', '')]));
const backup = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
const summary = { slice: 'I.7.D.3', baselineCommit: '462eaa3', head: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), asOf: '2026-11-27T13:51:00.000Z', timezone: 'America/New_York', reports, typeScript, frozen,
  sourceGatesUnchanged: gates, productionActivation: false, commitsCreated: false, pushOrDeployment: false,
  finalBackupSha256: createHash('sha256').update(fs.readFileSync(backup)).digest('hex').toUpperCase(),
  artifacts: directory, limitations: ['Historical contributor discrepancy intentionally unchanged for D.4.', 'Aggregate Strength Signal still pools otherwise eligible ordinary cohorts; its direction is not a direct cohort comparison.', 'Unknown execution standards retain explicitly unverified practical comparability.', 'PR and Gym recent-best intent integration remain pending.'] };
summary.failureClassification = {
  baseline: ['Coach formatting assertion expects exercise ID and old RIR text: reproduced against committed D.2 in both engines.', 'Paste alias catalog assertion ignores automatic E2E Test Exercise: reproduced using full committed D.2 app in both engines; passes ordinary server in both.'],
  intermittent: ['iPhone non-strength import result visibility timed out at existing 5 seconds during broad suite; unchanged test passed all three serial reruns.'],
  introducedUnresolvedFailures: ['focused-final', 'snapshot-lifecycle-final', 'frozen-initial', 'regressions', 'boundaries', 'taxonomy-period-import-pr', 'disabled'].flatMap(name => reports[name].failures ?? []).filter(failure => {
    if (failure.title === 'one-off insufficient context and reps, time, and distance evidence survive Coach formatting' && reports['baseline-format-reproduction']?.unexpected === 2) return false;
    if (failure.title === 'Paste Workout reuses an existing alias match without replacing canonical exercise metadata' && reports['baseline-alias-reproduction']?.unexpected === 2 && reports['ordinary-alias']?.expected === 2) return false;
    if (failure.title === 'Paste Workout accepts non-strength intents without false no-parsed-set warnings and stores their track types' && reports['intermittent-import-rerun']?.expected === 3 && reports['intermittent-import-rerun']?.unexpected === 0) return false;
    return true;
  }).length,
  skipped: 'Eight opt-in private audits lack their separate environment paths; the dedicated D.3 frozen audit covers both engines and the full evidence.',
};
summary.productionBuild = { passed: readText('coverage/i7d3-build-final.txt').includes('dist/sw.js'), warnings: ['Existing chunk-size warning.', 'Existing Browserslist data age warning.'] };
summary.whitespace = { tracked: execFileSync('git', ['diff', '--check'], { encoding: 'utf8' }).trim() };
const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
summary.whitespace.newFiles = untracked.map(file => {
  const result = spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' });
  // --no-index may return 1 for the added content even with no whitespace errors.
  if (![0, 1].includes(result.status) || result.stdout.trim() || /trailing whitespace|new blank line|space before tab/i.test(result.stderr)) throw new Error(`Whitespace check failed: ${file}\n${result.stdout}\n${result.stderr}`);
  return { file, passed: true };
});
summary.whitespace.passed = true;
fs.copyFileSync('coverage/i7d3-baseline/manifest.json', path.join(directory, 'baseline-source-manifest.json'));
fs.writeFileSync(path.join(directory, 'completion-summary.json'), JSON.stringify(summary, null, 2));
fs.writeFileSync('docs/verification/i7d3-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ reports: Object.fromEntries(Object.entries(reports).map(([k, v]) => [k, v.pending ? 'pending' : { passed: v.expected, failed: v.unexpected, skipped: v.skipped }])), typeScript, frozen: Object.fromEntries(Object.entries(frozen).map(([k, v]) => [k, { exact: v.allComparableEvidenceExact, exportCharacters: v.exportCharacters, exercises: v.exercisesAudited }])) }, null, 2));
