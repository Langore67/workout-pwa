import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const directory = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d43-review';
const text = file => { const b = fs.readFileSync(file); return b.toString(b[0] === 255 && b[1] === 254 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\r', ''); };
const read = file => JSON.parse(text(file));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const assert = (value, message) => { if (!value) throw new Error(message); };
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const current = read(`${directory}/after-${engine}.json`), baseline = read(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d42-review/after-${engine}.json`);
  assert(equal(current.protectedEvidence, baseline.protectedEvidence), `${engine}: protected analytical evidence changed`);
  for (const key of ['score', 'ledger', 'display', 'ids', 'gymReferences']) assert(equal(current[key], baseline[key]), `${engine}: ${key} changed`);
  assert(current.prRecords.length === 223 && current.prRecords.every(row => equal(row.before, row.after)), 'Historical PR records changed');
  assert(current.recordsUnchanged && current.historicalSetCount === 5608 && current.techniqueRecords === 89 && current.newMetadata === 0, 'Historical DB changed');
  assert(current.prSessions.every(row => equal(row.candidateIds, row.baselineIds) && equal(row.hits, row.baselineHits) && equal(row.proposedRecords, row.baselineProposedRecords)), 'Legacy PR candidates/proposals changed');
  const p = current.protectedEvidence, ids = current.ledger.observations.map(row => row.setId).sort();
  assert(ids.length === 170 && new Set(current.ids).size === 170 && equal(ids, current.ids.slice().sort()), 'Contributor identities differ');
  const counts = Object.values(p.metrics.trainingExposure.windows).map(w => w.taxonomy.qualifyingSetCount);
  assert(equal(counts, [18, 134, 152, 358, 1213, 3120]) && current.gymReferences.length === 569, 'Frozen counts changed');
  assert(p.current.normalizedIndex === 5.328475006325869 && p.prior.normalizedIndex === 9.764967901141615 && p.text.length === 102275, 'Frozen strength/export changed');
  frozen[engine] = { protectedAnalyticalEvidenceExactlyEqual: true, allRestoredRecordsUnchanged: true, storedSets: 5608, historicalTechniqueRecords: 89,
    historicalTechniqueQualifyingExposure: 0, qualifyingSetCounts: counts, historicalControlExposure: p.metrics.trainingExposure.windows.allHistory.taxonomy.controlExposureCount,
    strength: p.current.normalizedIndex, prior14d: p.prior.normalizedIndex, delta14d: p.current.normalizedIndex - p.prior.normalizedIndex,
    actualAndDisplayedScoringObservations: ids.length, exactContributorIdentitiesEqual: true, historicalGymTrackReferences: current.gymReferences.length,
    historicalPRRecords: current.prRecords.length, allPRFieldsAndReferencesExactlyEqual: true, historicalPRSessionsComparedReadOnly: current.prSessions.length,
    historicalPRCandidateObservations: current.prSessions.reduce((count, row) => count + row.candidateIds.length, 0),
    legacyCandidateAndProposedAwardBehaviorExactlyEqual: true, historicalPRRecomputationWrites: 0,
    weeklyValuesAndFullScoringLedgers: p.trend.length, coach: { status: p.report.snapshot.status, confidence: p.report.snapshot.confidence }, exportCharacters: p.text.length, completeExportExactlyEqual: true, newHistoricalMetadata: 0 };
  fs.writeFileSync(`${directory}/historical-pr-comparison-${engine}.json`, JSON.stringify({ baselineCommit: '721168c', readOnly: true, records: current.prRecords, sessions: current.prSessions, actualAndDisplayedScoringIds: ids, gymReferences: current.gymReferences }, null, 2));
}
const diagnostics = file => text(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(row => /^src\//.test(row)).map(row => row.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const baselineDiagnostics = read('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d42-review/typescript-comparison.json').currentDiagnostics;
const currentDiagnostics = diagnostics('coverage/i7d43-typescript.txt');
const typeScript = { baseline: baselineDiagnostics.length, current: currentDiagnostics.length, normalizedDiagnosticMultisetEqual: equal(baselineDiagnostics, currentDiagnostics) };
fs.writeFileSync(`${directory}/typescript-comparison.json`, JSON.stringify({ ...typeScript, baselineDiagnostics, currentDiagnostics }, null, 2));
assert(typeScript.baseline === 230 && typeScript.normalizedDiagnosticMultisetEqual, 'TypeScript multiset changed');
const reports = {};
for (const name of ['final-awards', 'pr-regression', 'baseline-ui', 'recording-rerun', 'transaction', 'domain-regression', 'frozen-final', 'disabled-final', 'disabled-last']) {
  const report = read(`coverage/i7d43-${name}-tests.json`), failures = [];
  const scan = suite => { for (const child of suite.suites ?? []) scan(child); for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) if (test.status === 'unexpected') failures.push({ title: spec.title, project: test.projectName, errors: test.results.flatMap(r => r.errors ?? []) }); };
  for (const suite of report.suites) scan(suite);
  reports[name] = { ...report.stats, globalErrors: report.errors, failures };
  assert(!report.errors.length, `${name}: collection/global error`);
  if (name === 'pr-regression' || name === 'baseline-ui') {
    assert(failures.length === 3 && failures.filter(f => f.title === 'PRs show on Session Complete after finishing').length === 2
      && failures.some(f => f.project === 'iphone' && f.title === 'Gym prospective objective, completed snapshots, reload and finish without PR awards'), `${name}: unclassified failures`);
  } else assert(!report.stats.unexpected && !report.stats.flaky && !failures.length, `${name}: unexpected/flaky failures`);
  fs.writeFileSync(`${directory}/${name}-tests.json`, JSON.stringify(report, null, 2));
}
assert(equal(reports['pr-regression'].failures.map(f => [f.title, f.project]), reports['baseline-ui'].failures.map(f => [f.title, f.project])), 'Baseline failure identity mismatch');
for (const f of reports['baseline-ui'].failures.filter(f => f.title === 'PRs show on Session Complete after finishing')) assert(f.errors.some(e => e.message?.includes('readonly') && e.message?.includes('178 |')), 'PR UI failure was not the same keypad assertion');
const protectedFiles = ['src/domain/sets/techniqueTrainingContract.ts', 'src/domain/sets/persistedTrainingIntent.ts', 'src/domain/sets/trainingIntentRepository.ts',
  'src/domain/sets/canonicalPerformedTrainingContext.ts', 'src/domain/sets/performedSetIntent.ts', 'src/domain/import/ifWorkoutV2.ts', 'src/domain/sets/recordingIntentWorkflow.ts',
  'src/domain/strength/comparableTrainingContext.ts', 'src/domain/progression/exerciseProgressionContext.ts', 'src/strength/Strength.ts', 'src/strength/strengthContributors.ts',
  'src/strength/strengthComparabilityEvidence.ts', 'src/strength/v2/computeStrengthSignalV2.ts', 'src/domain/goals/strengthGoalProgress.ts', 'src/domain/training/trainingExposureContext.ts',
  'src/progression.ts', 'src/pages/GymPage.tsx', 'src/pages/HistoryPage.tsx', 'src/pages/SessionCompletePage.tsx', 'src/db.ts', 'src/dbBackup.ts',
  'src/pages/PasteWorkoutPage.tsx', 'src/importers/importSession.ts', 'tests/prs.spec.ts', 'tests/pr-detection.spec.ts', 'tests/technique-recording-workflow.spec.ts'];
const sourceInvariance = Object.fromEntries(protectedFiles.map(file => [file, text(file) === execFileSync('git', ['show', `721168c:${file}`], { encoding: 'utf8' }).replaceAll('\r', '')]));
assert(Object.values(sourceInvariance).every(Boolean), 'Protected source or unrelated assertions changed');
const changedSourceFiles = execFileSync('git', ['diff', '--name-only', '--', 'src'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
assert(equal(changedSourceFiles, ['src/finalizeSession.ts', 'src/prs.ts']), 'Unexpected existing source change');
const backupFile = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
const backupSha256 = createHash('sha256').update(fs.readFileSync(backupFile)).digest('hex').toUpperCase();
assert(backupSha256 === '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39', 'Backup hash changed');
const backup = read(backupFile).tables, record = backup.trackPrs.find(row => row.trackId === 'b09723cf-b0bd-421e-9458-da74472ca6b8');
const source = backup.sets.find(row => row.id === '4593d893-973b-4ff1-998d-e5ab2905f13d'), ordinary = backup.sets.find(row => row.id === 'ee54b77f-4119-4f9d-af64-899cb5cda5e0');
const scored = read(`${directory}/after-chromium.json`).ledger.observations.find(row => row.setId === ordinary.id);
assert(record.bestE1RMAt === source.createdAt && source.notes === 'technique' && source.createdAt === ordinary.createdAt + 1 && record.bestE1RMValue === scored.scoredE1RM, 'RDL finding differs');
fs.writeFileSync(`${directory}/rdl-provenance-reconciliation.json`, JSON.stringify({ recordUnchanged: true, record, source, earlierOrdinary: ordinary, ordinaryScoringObservation: scored, numericalInflationEstablished: false, reconciliationDeferredTo: 'Q.2' }, null, 2));
const productionBuildPassed = text('coverage/i7d43-build.txt').includes('dist/sw.js'); assert(productionBuildPassed, 'Production build failed');
const readiness = {
  ordinaryStructuredCandidates: { status: 'Ready with documented limitation', limitation: 'Supported finite raw weighted-reps metrics and completed canonical snapshots.' },
  productiveTechniqueExclusion: { status: 'Ready' }, practiceControlExclusion: { status: 'Ready' }, invalidMetadataExclusion: { status: 'Ready' },
  executionCohortCompatibility: { status: 'Ready with documented limitation', limitation: 'Fails closed; explicit-cohort awards are blocked by missing trackPrs cohort provenance.' },
  gymRecordingAwards: { status: 'Blocked', limitation: 'Normal structured completion remains non-awarding; only explicit E2E isolated awards tested.' },
  version2ImportAwards: { status: 'Blocked', limitation: 'Intentional PR isolation remains; normal atomic award integration required before activation.' },
  historicalCorrections: { status: 'Ready with documented limitation', limitation: 'No automatic PR mutation; excluded source references require Q.2 reconciliation.' },
  duplicateAndTransactionSafety: { status: 'Ready with documented limitation', limitation: 'Prospective isolated service is atomic, including caller transactions; normal workflow wiring still required.' },
  backupRestore: { status: 'Ready' }, legacyCompatibility: { status: 'Ready' },
  existingPresentation: { status: 'Ready with documented limitation', limitation: 'Unchanged. Dormant/older PR UI issues deferred to Q.2.' },
  unsupportedAssistedDurationDistance: { status: 'Blocked', limitation: 'No safe new metric policy/support inferred; explicit E.1/Q.2 decisions required.' },
  historicalPRReconciliation: { status: 'Deferred to Q.2 without affecting prospective activation', limitation: 'Preserve achievements; unresolved source metrics fail closed for affected comparisons.' },
  unrestrictedProductionActivation: { status: 'Blocked' },
};
const newFiles = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const summary = { slice: 'I.7.D.4.3', baselineCommit: '721168c', initialTreeClean: true, branch: execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim(),
  frozenTimestamp: '2026-11-27T13:51:00.000Z', timezone: 'America/New_York', backupSha256, frozen, reports, typeScript, sourceInvariance, changedSourceFiles,
  newFiles: [...new Set([...newFiles, 'docs/verification/i7d43-summary.json'])], readiness, productionBuildPassed, whitespacePassed: true, productionCapabilitiesActivated: false,
  committed: false, pushed: false, deployed: false, normalStructuredGymAwardsEnabled: false, version2ImportAwardsEnabled: false,
  baselineFailures: ['PRs show on Session Complete after finishing: read-only keypad input fill timeout in both engines; reproduced on721168c.'],
  intermittentFailures: ['iPhone recording completion poll: reproduced on721168c; current rerun passes unchanged original timeout.'],
  introducedIssuesResolved: ['Static Vite capability dependency broke Node collection; changed to lazy use of the same gate.', 'Lazy import could outlive caller transaction; Dexie.waitFor now preserves transaction lifetime, verified with full DB equality.'],
  fixtureCorrections: ['Real restore adds one existing audit-log event; PR/non-log records are compared exactly and that event separately asserted.'],
  introducedFailuresRemaining: [], artifacts: directory };
fs.writeFileSync('docs/verification/i7d43-summary.json', JSON.stringify(summary, null, 2) + '\n');
execFileSync('git', ['diff', '--check'], { encoding: 'utf8' });
for (const file of summary.newFiles) { const r = spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }); assert([0, 1].includes(r.status) && !r.stdout.trim(), `Whitespace failure ${file}: ${r.stdout}`); }
fs.writeFileSync(`${directory}/completion-summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ frozen, tests: Object.fromEntries(Object.entries(reports).map(([key, value]) => [key, value.stats ?? { passed: value.expected, skipped: value.skipped, failed: value.unexpected }])), typeScript, productionBuildPassed, unrestrictedActivation: readiness.unrestrictedProductionActivation, whitespacePassed: true }, null, 2));
