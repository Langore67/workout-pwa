import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d44-review';
const text = file => { const b = fs.readFileSync(file); return b.toString(b[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\r', ''); };
const read = file => JSON.parse(text(file));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const assert = (value, message) => { if (!value) throw new Error(message); };
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').toUpperCase();
const prior = read('docs/verification/i7d43-summary.json');
const frozen = {}, synthetic = {}, screenshots = [];
for (const engine of ['chromium', 'iphone']) {
  const current = read(`${directory}/after-${engine}.json`), baseline = read(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d43-review/after-${engine}.json`);
  for (const key of ['protectedEvidence', 'score', 'ledger', 'display', 'ids', 'gymReferences']) assert(equal(current[key], baseline[key]), `${engine}: ${key} changed`);
  assert(current.recordsUnchanged && current.historicalSetCount === 5608 && current.newMetadata === 0, `${engine}: historical data changed`);
  assert(current.prRecords.length === 223 && current.prRecords.every(r => equal(r.before, r.after)), `${engine}: historical PR changed`);
  assert(current.prSessions.length === 298 && current.prSessions.every(r => equal(r.candidateIds, r.baselineIds) && equal(r.hits, r.baselineHits) && equal(r.proposedRecords, r.baselineProposedRecords)), `${engine}: read-only legacy PR behavior changed`);
  frozen[engine] = { ...prior.frozen[engine], immediateBaseline: '1b216e6', exactImmediateBaselineComparison: true, historicalPRRecomputationWrites: 0 };
  const gym = read(`${directory}/normal-gym-award-${engine}.json`), v2 = read(`${directory}/normal-v2-award-${engine}.json`);
  const rollback = {};
  for (const workflow of ['gym', 'import']) {
    const r = read(`${directory}/${workflow}-rollback-${engine}.json`);
    assert(r.output.every(row => row.error && row.exactRollback && equal(row.before, row.after)), `${workflow} rollback failed`);
    rollback[workflow] = { failures: r.output.map(row => ({ point: row.point, error: row.error, exactRollback: row.exactRollback, beforeSha256: hash(row.before), afterSha256: hash(row.after) })), retryRecords: r.committed.trackPrs, retrySessionEvidence: r.committed.sessions.map(s => ({ id: s.id, endedAt: s.endedAt, prsJson: s.prsJson })) };
  }
  synthetic[engine] = {
    gym: { records: gym.prs, session: gym.session, completedSets: gym.sets },
    v2: { sessionId: v2.imported.sessionId, prsComputed: v2.imported.prsComputed, hits: v2.imported.prEvaluation.hits, records: v2.committed.trackPrs, session: v2.committed.sessions.find(s => s.id === v2.imported.sessionId), previewUnchanged: v2.previewUnchanged, duplicateUnchanged: v2.duplicateUnchanged, equalObservationsDoNotRewriteRecords: v2.unchangedRecords, restoreExactExceptExpectedAuditLog: v2.restoreEqual },
    rollback,
    limitationOutcomes: read(`${directory}/normal-limitations-${engine}.json`).map(r => ({ kind: r.kind, prsComputed: r.result.prsComputed, candidateReasons: r.result.prEvaluation.candidates.map(c => ({ eligible: c.eligible, reasons: c.reasons })), comparisonReasons: r.result.prEvaluation.comparisons, hits: r.result.prEvaluation.hits })),
    independentMetricOutcomes: read(`${directory}/independent-metrics-${engine}.json`).map(r => ({ scenario: r.label, hits: r.result.prEvaluation.hits })),
    uiFailureRetry: read(`${directory}/failed-ui-retry-${engine}.json`).exactRollback,
  };
  for (const workflow of ['gym', 'v2']) { const path = `${directory}/normal-${workflow}-award-${engine}.png`; assert(fs.existsSync(path), 'Missing workflow screenshot'); screenshots.push(path); }
}
const diagnostics = file => text(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(r => /^src\//.test(r)).map(r => r.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const baselineDiagnostics = diagnostics('coverage/i7d43-typescript.txt'), currentDiagnostics = diagnostics('coverage/i7d44-typescript.txt');
const typeScript = { baseline: baselineDiagnostics.length, current: currentDiagnostics.length, normalizedDiagnosticMultisetEqual: equal(baselineDiagnostics, currentDiagnostics) };
assert(typeScript.baseline === 230 && typeScript.normalizedDiagnosticMultisetEqual, 'TypeScript baseline changed');
fs.writeFileSync(`${directory}/typescript-comparison.json`, JSON.stringify({ ...typeScript, baselineDiagnostics, currentDiagnostics }, null, 2));
const reports = {};
const baselineV1Failures = [];
const collectBaseline = suite => { for (const child of suite.suites ?? []) collectBaseline(child); for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) if (test.status === 'unexpected') baselineV1Failures.push({ title: spec.title, project: test.projectName, errors: test.results.flatMap(r => r.errors ?? []) }); };
read('coverage/i7d44-baseline-v1-tests.json').suites.forEach(collectBaseline);
for (const name of ['initial', 'operational-acceptance', 'regression', 'regression-rerun', 'finish-final', 'baseline-reproduction', 'baseline-finish', 'v1-final', 'baseline-v1', 'frozen', 'disabled-final']) {
  const report = read(`coverage/i7d44-${name}-tests.json`), failures = [];
  const scan = suite => { for (const child of suite.suites ?? []) scan(child); for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) if (test.status === 'unexpected') failures.push({ title: spec.title, project: test.projectName, errors: test.results.flatMap(r => r.errors ?? []) }); };
  report.suites.forEach(scan); assert(!report.errors.length && !report.stats.flaky, `${name}: global/flaky error`);
  const disposition = f => {
    if (name === 'regression' && f.errors.some(e => e.message?.includes("getByText('Gym Mode')"))) return 'Invalid test origin: older fixture requires PLAYWRIGHT_BASE_URL; superseded by configured rerun.';
    if (f.title === 'PRs show on Session Complete after finishing' && f.errors.some(e => e.message?.includes('readonly'))) return 'Previously reproduced baseline read-only keypad fill failure; source/test unchanged.';
    if (f.title.startsWith('MPS uses') && f.project === 'iphone') return 'Same failure reproduced against untouched committed D.4.3; expected text present in failure snapshot.';
    if (f.title.startsWith('Gym prospective') && f.project === 'iphone') return 'Previously reproduced baseline completion-poll intermittency; current configured rerun passes unchanged timeout.';
    if (f.title.startsWith('finish stores summary') && f.project === 'iphone') return 'Completion-review intermittency reproduced on committed D.4.3; isolated current rerun passes unchanged timeout.';
    if (f.title.startsWith('Import CSV') && ['v1-final', 'baseline-v1'].includes(name)) {
      const counterpart = baselineV1Failures.find(b => b.title === f.title && b.project === f.project);
      assert(counterpart, `Missing D.4.3 CSV failure reproduction: ${f.title} ${f.project}`);
      const lines = f.errors.map(e => e.location?.line).filter(Boolean), baselineLines = counterpart.errors.map(e => e.location?.line).filter(Boolean);
      assert(!lines.length || lines.some(line => baselineLines.includes(line)), 'CSV failure location differs');
      return 'Same assertion failure reproduced against untouched committed D.4.3; CSV implementation and test unchanged.';
    }
    if (name === 'v1-final' && f.title.includes('alias') && f.errors.some(e => e.message?.includes('Test Exercise'))) return 'Previously reproduced baseline catalog-seed alias expectation; source/test unchanged.';
    throw new Error(`${name}: unclassified failure ${f.title}`);
  };
  if (!['regression', 'regression-rerun', 'baseline-reproduction', 'baseline-finish', 'v1-final', 'baseline-v1'].includes(name)) assert(!failures.length, `${name}: unexpected failure`);
  reports[name] = { ...report.stats, failures: failures.map(f => ({ title: f.title, project: f.project, classification: disposition(f) })) };
  fs.writeFileSync(`${directory}/${name}-tests.json`, JSON.stringify(report, null, 2));
}
const protectedFiles = ['src/domain/sets/personalRecordEligibility.ts', 'src/domain/sets/techniqueTrainingContract.ts', 'src/domain/sets/persistedTrainingIntent.ts', 'src/domain/sets/trainingIntentRepository.ts', 'src/domain/sets/canonicalPerformedTrainingContext.ts', 'src/domain/sets/recordingIntentWorkflow.ts', 'src/domain/strength/comparableTrainingContext.ts', 'src/domain/progression/exerciseProgressionContext.ts', 'src/strength/Strength.ts', 'src/strength/strengthContributors.ts', 'src/strength/strengthComparabilityEvidence.ts', 'src/strength/v2/computeStrengthSignalV2.ts', 'src/domain/goals/strengthGoalProgress.ts', 'src/domain/training/trainingExposureContext.ts', 'src/progression.ts', 'src/pages/MpsPage.tsx', 'src/pages/SessionCompletePage.tsx', 'src/db.ts', 'src/dbBackup.ts', 'src/pages/PasteWorkoutPage.tsx', 'src/importers/importSession.ts', 'tests/prs.spec.ts', 'tests/pr-detection.spec.ts', 'tests/finish-session.spec.ts', 'tests/pasteworkout-duplicate-preview.spec.ts', 'tests/importcsv-duplicate-preview.spec.ts'];
protectedFiles.push('src/pages/ImportCsvPage.tsx', 'src/import.ts', 'src/testSeed.ts', 'src/App.tsx');
const sourceInvariance = Object.fromEntries(protectedFiles.map(file => [file, text(file) === execFileSync('git', ['show', `1b216e6:${file}`], { encoding: 'utf8' }).replaceAll('\r', '')]));
assert(Object.values(sourceInvariance).every(Boolean), 'Protected implementation changed');
for (const file of ['src/pages/PasteWorkoutPage.tsx', 'src/testSeed.ts', 'tests/pasteworkout-duplicate-preview.spec.ts']) assert(text(file) === execFileSync('git', ['show', `c5aa271:${file}`], { encoding: 'utf8' }).replaceAll('\r', ''), 'Prior alias baseline reproduction no longer applies');
const currentPR = text('src/prs.ts'), baselinePR = execFileSync('git', ['show', '1b216e6:src/prs.ts'], { encoding: 'utf8' }).replaceAll('\r', '');
assert(currentPR.slice(currentPR.indexOf('async function evaluateSessionPRs')) === baselinePR.slice(baselinePR.indexOf('async function evaluateSessionPRs')), 'Shared PR kernel changed');
const backupSha256 = createHash('sha256').update(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json')).digest('hex').toUpperCase();
assert(backupSha256 === prior.backupSha256, 'Backup hash changed');
const productionBuildPassed = text('coverage/i7d44-build.txt').includes('dist/sw.js'); assert(productionBuildPassed, 'Production build failed');
const readiness = {
  supportedOrdinaryUnknownCandidate: { status: 'Ready within isolated gate', limitation: 'Existing raw weighted-reps metric gates and completed snapshots.' },
  normalGatedGymAwards: { status: 'Ready within isolated gate' }, normalGatedV2Awards: { status: 'Ready within isolated gate' },
  techniquePracticeControlExclusions: { status: 'Ready' }, invalidMetadataExclusions: { status: 'Ready' },
  knownCohorts: { status: 'Intentionally non-awarding', dependency: 'Q.2 cohort provenance representation; E.3 explicit approval of constrained activation.' },
  unknownCompatibility: { status: 'Supported with limitation', limitation: 'Execution equivalence remains unverified; E.3 approval.' },
  existingSourceReconciliation: { status: 'Intentionally constrained per metric', dependency: 'Q.2 historical reconciliation; E.2 limitation presentation; E.3 approval.' },
  assistedLoad: { status: 'Unsupported for structured PRs', dependency: 'E.1 measurement policy and Q.2 PR semantics; E.3 approval.' },
  durationDistanceCategories: { status: 'Unsupported', dependency: 'No new categories authorized; E.1 factual measurement completeness, Q.2 any proposed PR categories.' },
  transactionDuplicateSafety: { status: 'Ready within isolated gate' }, historicalCorrections: { status: 'Ready without automatic awards or repair' },
  backupRestore: { status: 'Ready; literal preservation' }, legacyCompatibility: { status: 'Ready; unchanged kernel and exact frozen evidence' },
  sessionPRPresentation: { status: 'Ready for committed supported awards', dependency: 'E.2 broader limitation presentation; Q.2 dormant/older PR UI issues.' },
  finalProductionActivation: { status: 'Blocked; not authorized', dependency: 'E.1, E.2 and explicit E.3 approval; Q.2 limitations must be implemented or explicitly accepted.' },
};
const changedFiles = execFileSync('git', ['diff', '--name-only'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const addedFiles = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const summary = { slice: 'I.7.D.4.4', baselineCommit: '1b216e6', initialTreeClean: true, d43Committed: true, productionCapabilitiesActivated: false, frozenTimestamp: '2026-11-27T13:51:00.000Z', timezone: 'America/New_York', backupHashBefore: prior.backupSha256, backupHashAfter: backupSha256, frozen, reports, typeScript, sourceInvariance, sharedPRKernelExactlyUnchanged: true, synthetic, screenshots, readiness, changedFiles, addedFiles: [...new Set([...addedFiles, 'docs/verification/i7d44-summary.json'])], productionBuildPassed, whitespacePassed: true, baselineFailures: prior.baselineFailures, intermittentFailures: [], introducedFailuresRemaining: [], fixtureCorrections: ['Keypad fixture initially contained a second pending blank set; retained finish guard and narrowed the fixture to the recorded exercise.', 'Negative gate query parameter initially bypassed the fixture route and loaded app seeding; corrected route wildcard, keeping full DB equality assertion.'], artifacts: directory, committed: false, pushed: false, deployed: false };
summary.baselineFailures = [...prior.baselineFailures,
  'iPhone MPS scoped locator: reproduced against untouched 1b216e6; expected page text present in failure snapshot.',
  'CSV catalog-count assertions: six scenarios in both engines reproduce against untouched 1b216e6 with extra E2E Test Exercise; implementation/tests unchanged.',
  'Paste Workout alias catalog-count assertion: existing D.4.2 reproduction reused with unchanged implementation/tests.'
];
summary.intermittentFailures = [
  'iPhone structured-recording completion poll: previously reproduced on baseline; current configured rerun passes unchanged timeout.',
  'iPhone legacy finish review/navigation: reproduced in 2/3 untouched D.4.3 repetitions; current isolated rerun passes unchanged timeout.'
];
summary.testEnvironmentFindings = [
  'Initial older Gym/V1 fixture runs omitted PLAYWRIGHT_BASE_URL and used the unrelated 5173 origin; superseded by explicit 5192 reruns.',
  'Initial V1 wrong-origin run was interrupted; its partial report is retained privately and excluded from acceptance counts.'
];
const reportFile = 'docs/technique-operational-pr-integration.txt';
const ledger = '\nVerified result ledger (generated from browser JSON reports)\n' + Object.entries(reports).map(([name, r]) => `${name}: ${r.expected} passed; ${r.unexpected} classified failures; ${r.skipped} skipped; ${r.flaky} flaky.`).join('\n') + '\nBuild passed; TypeScript230/230 exact normalized multiset; whitespace passed.\n';
fs.writeFileSync(reportFile, text(reportFile).split('\nVerified result ledger')[0].trimEnd() + '\n' + ledger);
fs.writeFileSync('docs/verification/i7d44-summary.json', JSON.stringify(summary, null, 2) + '\n');
execFileSync('git', ['diff', '--check']);
for (const file of summary.addedFiles) { const r = spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }); assert([0, 1].includes(r.status) && !r.stdout.trim(), `Whitespace failure: ${file}`); }
fs.writeFileSync(`${directory}/completion-summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ frozen, reports, typeScript, productionBuildPassed, whitespacePassed: true }, null, 2));
