import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d42-review';
const text = file => { const b = fs.readFileSync(file); return b.toString(b[0] === 255 && b[1] === 254 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\r', ''); };
const read = file => JSON.parse(text(file));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const assert = (value, message) => { if (!value) throw new Error(message); };
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const current = read(`${directory}/after-${engine}.json`);
  const baseline = read(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d41-review/after-${engine}.json`);
  assert(equal(current.protectedEvidence, baseline.protectedEvidence), `${engine}: protected evidence changed`);
  for (const key of ['score', 'ledger', 'display', 'ids']) assert(equal(current[key], baseline[key]), `${engine}: ${key} changed`);
  assert(current.recordsUnchanged && current.historicalSetCount === 5608 && current.newMetadata === 0 && current.techniqueRecords === 89, 'Historical database changed');
  const actualIds = current.ledger.observations.map(row => row.setId).sort();
  assert(actualIds.length === 170 && equal(actualIds, current.ids.slice().sort()) && new Set(current.ids).size === 170, 'Contributor identities differ');
  assert(current.gymReferences.every(row => equal(row.baseline, row.current)), 'Historical Gym reference changed');
  const p = current.protectedEvidence;
  const counts = Object.values(p.metrics.trainingExposure.windows).map(window => window.taxonomy.qualifyingSetCount);
  assert(equal(counts, [18, 134, 152, 358, 1213, 3120]), 'Exposure counts changed');
  assert(p.current.normalizedIndex === 5.328475006325869 && p.prior.normalizedIndex === 9.764967901141615 && p.text.length === 102275, 'Frozen values changed');
  frozen[engine] = { protectedEvidenceExactlyEqual: true, allRestoredRecordsUnchanged: true, storedSets: 5608, historicalTechniqueRecords: 89, historicalTechniqueQualifyingExposure: 0,
    qualifyingSetCounts: counts, historicalControlExposure: p.metrics.trainingExposure.windows.allHistory.taxonomy.controlExposureCount,
    currentStrength: p.current.normalizedIndex, priorStrength: p.prior.normalizedIndex, delta14d: p.current.normalizedIndex - p.prior.normalizedIndex,
    currentScoringAndDisplayCount: actualIds.length, exactContributorIdentitiesEqual: true, weeklySnapshotsAndFullScoringLedgers: p.trend.length,
    coach: { status: p.report.snapshot.status, confidence: p.report.snapshot.confidence }, exportCharacters: p.text.length, exportExactlyEqual: true, newHistoricalMetadata: 0,
    historicalGymTracksCompared: current.gymReferences.length, nonemptyGymReferences: current.gymReferences.filter(row => row.current !== null).length, historicalGymReferencesExactlyEqual: true };
  fs.writeFileSync(`${directory}/identities-${engine}.json`, JSON.stringify({ actualIds, displayedIds: current.ids, gymReferences: current.gymReferences }, null, 2));
}
const diagnostics = file => text(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(row => /^src\//.test(row)).map(row => row.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const baselineDiagnostics = diagnostics('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d41-review/i7d41-typescript.txt'), currentDiagnostics = diagnostics('coverage/i7d42-typescript.txt');
const typeScript = { baseline: baselineDiagnostics.length, current: currentDiagnostics.length, normalizedDiagnosticMultisetEqual: equal(baselineDiagnostics, currentDiagnostics) };
fs.writeFileSync(`${directory}/typescript-comparison.json`, JSON.stringify({ ...typeScript, baselineDiagnostics, currentDiagnostics }, null, 2));
assert(typeScript.baseline === 230 && typeScript.normalizedDiagnosticMultisetEqual, 'TypeScript diagnostics changed');
const reports = {};
for (const name of ['focused-final', 'regression', 'frozen', 'disabled', 'import-v1', 'presentation', 'mps', 'cohort', 'baseline-alias']) {
  const report = read(`coverage/i7d42-${name}-tests.json`), failures = [];
  const scan = suite => { for (const child of suite.suites ?? []) scan(child); for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) if (test.status === 'unexpected') failures.push({ title: spec.title, project: test.projectName, errors: test.results.flatMap(r => r.errors ?? []) }); };
  for (const suite of report.suites) scan(suite);
  reports[name] = { ...report.stats, failures };
  if (name === 'import-v1' || name === 'baseline-alias') {
    assert(report.stats.unexpected === 2 && !report.stats.flaky && failures.length === 2
      && failures.every(f => f.title === 'Paste Workout reuses an existing alias match without replacing canonical exercise metadata'
        && f.errors.some(e => e.message?.includes('Test Exercise') && e.message?.includes('canonical-cable-row') && e.message?.includes('407 |'))), `${name}: failures differ from the reproduced baseline`);
  } else assert(!report.stats.unexpected && !report.stats.flaky && !failures.length, `${name}: unexpected/flaky failures`);
  fs.writeFileSync(`${directory}/${name}-tests.json`, JSON.stringify(report, null, 2));
}
assert(equal(reports['import-v1'].failures.map(f => [f.title, f.project]), reports['baseline-alias'].failures.map(f => [f.title, f.project])), 'Baseline alias failure identities differ');
const protectedFiles = ['src/domain/import/ifWorkoutV2.ts', 'src/domain/sets/recordingIntentWorkflow.ts', 'src/domain/sets/techniqueTrainingContract.ts',
  'src/domain/strength/comparableTrainingContext.ts', 'src/domain/progression/exerciseProgressionContext.ts', 'src/domain/training/trainingExposureContext.ts',
  'src/strength/strengthContributors.ts', 'src/strength/v2/computeStrengthSignalV2.ts', 'src/domain/goals/strengthGoalProgress.ts',
  'src/lib/coachExport/cardioStrengthInterferenceContext.ts', 'src/lib/coachExport/coachIntelligence.ts', 'src/lib/coachExport/leanPreservationComposite.ts',
  'src/body/phaseQualityModel.ts', 'src/prs.ts', 'src/finalizeSession.ts', 'src/testSeed.ts', 'src/pages/PasteWorkoutPage.tsx', 'tests/pasteworkout-duplicate-preview.spec.ts'];
const sourceInvariance = Object.fromEntries(protectedFiles.map(file => [file, text(file) === execFileSync('git', ['show', `c5aa271:${file}`], { encoding: 'utf8' }).replaceAll('\r', '')]));
assert(Object.values(sourceInvariance).every(Boolean), 'Protected source changed');
const kernel = text('src/strength/Strength.ts').replace("    // Retain the same admitted ledger for comparison snapshots when structured\n    // records exist outside this window too. This changes evidence only.\n    ...(hasStructured ? { intentEvidence: evidence } : {}),", "    ...(structuredInWindow ? { intentEvidence: evidence } : {}),");
assert(kernel === execFileSync('git', ['show', 'c5aa271:src/strength/Strength.ts'], { encoding: 'utf8' }).replaceAll('\r', ''), 'Strength kernel changed beyond ledger retention');
const backupSha256 = createHash('sha256').update(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json')).digest('hex').toUpperCase();
assert(backupSha256 === '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39', 'Backup hash changed');
const productionBuildPassed = text('coverage/i7d42-build.txt').includes('dist/sw.js'); assert(productionBuildPassed, 'Production build failed');
const changedFiles = execFileSync('git', ['diff', '--name-only'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const newFiles = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const summary = { slice: 'I.7.D.4.2', baselineCommit: 'c5aa271', initialTreeClean: true, branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(),
  frozenTimestamp: '2026-11-27T13:51:00.000Z', timezone: 'America/New_York', backupSha256, frozen, reports, typeScript, sourceInvariance,
  strengthKernelOnlyChange: 'Retain the identical admitted ledger for all comparison snapshots when structured records exist; mathematics, populations and timing unchanged.',
  productionBuildPassed, changedFiles, newFiles: [...new Set([...newFiles, 'docs/verification/i7d42-summary.json'])], whitespacePassed: true,
  productionCapabilitiesActivated: false, committed: false, pushed: false, deployed: false,
  limitations: ['Legacy Gym stored-working compatibility is intentionally preserved, including historical technique-token rows it previously admitted.',
    'Existing general information copy and wider presentation review remain E.2.', 'Dormant ExerciseCardBase must use the canonical boundary before reconnecting.',
    'PR algorithms/records remain deferred to D.4.3/Q.2 and capability activation remains blocked.', 'Existing Gym narrow row overflow is unchanged.'],
  fixtureFailuresCorrected: ['Incorrect correction API arguments', 'Incorrect objective-control accessible label'],
  baselineFailures: ['230 unchanged TypeScript diagnostics', 'Existing build chunk-size/Browserslist warnings', 'Alias-preservation test fails in Chromium and iPhone on both c5aa271 and current: E2E seed adds Test Exercise to the expected one-row catalog. Assertion unchanged.'], intermittentFailures: [], introducedFailures: [], artifacts: directory };
fs.writeFileSync('docs/verification/i7d42-summary.json', JSON.stringify(summary, null, 2) + '\n');
execFileSync('git', ['diff', '--check'], { encoding: 'utf8' });
for (const file of summary.newFiles) { const r = spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }); assert([0, 1].includes(r.status) && !r.stdout.trim(), `Whitespace failure ${file}: ${r.stdout}`); }
fs.writeFileSync(`${directory}/completion-summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ frozen, reports: Object.fromEntries(Object.entries(reports).map(([k, v]) => [k, { passed: v.expected, skipped: v.skipped, failed: v.unexpected }])), typeScript, productionBuildPassed, whitespacePassed: true }, null, 2));
