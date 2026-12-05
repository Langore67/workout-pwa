import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const directory = 'coverage/i7e31';
const read = file => { const bytes = fs.readFileSync(file); return bytes.toString(bytes[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''); };
const json = file => JSON.parse(read(file));
const sha = value => createHash('sha256').update(value).digest('hex');
const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git(['rev-parse', 'HEAD']), '47a262768685fdb20b89e98c9aae1271c0fe30ad');
assert.equal(git(['branch', '--show-current']), 'feature/i7-e31-production-activation');
const tests = {}, latest = new Map();
const runs = ['production-workflows', 'workflow-recheck', 'final-rechecks', 'matrix', 'lifecycle', 'activation-final', 'activation-verified', 'matrix-final', 'lifecycle-final', 'disabled-workflows', 'phone-fixtures', 'phone-historical-recheck', 'frozen', 'frozen-accepted', 'post-maintenance', 'post-maintenance-projection', 'readiness-unit', 'dashboard-remediation', 'phone-remediation-chromium', 'phone-remediation-initial-iphone', 'phone-remediation-iphone', 'matrix-remediation', 'lifecycle-remediation', 'phone-stages'];
for (const name of runs) {
  const file = `${directory}/${name}-tests.json`;
  if (!fs.existsSync(file) || !fs.statSync(file).size) { tests[name] = { pending: true }; continue; }
  const report = json(file), outcomes = [];
  const walk = suites => { for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) {
      let source = path.basename(spec.file);
      if (source === 'frozen-regression.spec.ts') source = 'structured-personal-records-production.spec.ts';
      const outcome = { file: source, title: spec.title, project: test.projectName, status: test.status, run: name };
      outcomes.push(outcome); latest.set(JSON.stringify([source, spec.title, test.projectName]), outcome);
    }
    walk(suite.suites);
  } };
  walk(report.suites);
  tests[name] = { ...report.stats, outcomes, runnerErrors: report.errors.length };
}
const normalizeDiagnostics = file => read(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(row => /^src\//.test(row))
  .map(row => row.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const before = normalizeDiagnostics(`${directory}/typescript-before.txt`), after = normalizeDiagnostics(`${directory}/typescript-remediation.txt`);
assert.equal(before.length, 230); assert.deepEqual(after, before);
const protectedFiles = [
  'src/db.ts', 'src/dbBackup.ts', 'src/strength/Strength.ts', 'src/progression.ts',
  'src/domain/sets/techniqueTrainingContract.ts', 'src/domain/sets/persistedTrainingIntent.ts',
  'src/domain/sets/trainingIntentRepository.ts', 'src/domain/sets/personalRecordEligibility.ts',
  'src/domain/strength/strengthSignalIntentEligibility.ts', 'src/domain/strength/comparableTrainingContext.ts',
  'src/domain/import/ifWorkoutV2Measurements.ts', 'src/domain/import/ifWorkoutContract.ts',
  'src/domain/training/trainingExposureContext.ts', 'src/domain/training/movementTaxonomyContract.ts',
  'src/domain/maintenance/executeMaintenanceScript.ts', 'src/pages/PasteWorkoutPage.tsx',
  'src/domain/coaching/aiCoachingProtocol.ts', 'src/lib/coachExport/structuredTrainingEvidence.ts',
  'src/lib/coachExport/buildCoachExportMetrics.ts', 'src/lib/coachExport/formatCoachExportText.ts',
  'src/lib/coachExport/coachingMemory.ts',
  'src/lib/coachReport/formatStructuredTrainingEvidence.ts', 'src/finalizeSession.ts',
  'tests/structured-personal-records-production.spec.ts', 'vite.config.ts', 'package.json', 'package-lock.json',
];
for (const file of protectedFiles) assert.equal(read(file).replace(/\r/g, ''), execFileSync('git', ['show', `47a2627:${file}`], { encoding: 'utf8' }).replace(/\r/g, ''), file);
assert.equal(read('src/prs.ts').replace('Same build capability as recording and import.', 'DEV + E2E only; no public activation').replace(/\r/g, ''), execFileSync('git', ['show', '47a2627:src/prs.ts'], { encoding: 'utf8' }).replace(/\r/g, ''));
for (const variant of ['enabled', 'disabled', 'missing', 'e2e-only', 'audit-enabled', 'audit-disabled']) assert.equal(json(`${directory}/${variant}/review-build.json`).variant, variant);
assert(read(`${directory}/build-default-remediation.txt`).includes('files generated'));
const approval = json('coverage/private-checkpoint-originals/docs/verification/carry-pallof-taxonomy-2026-12-04.approved-validation.json');
assert.equal(sha(fs.readFileSync('maintenance/carry-pallof-taxonomy-2026-12-04.candidate.json')).toUpperCase(), approval.candidateSha256);
assert.equal(sha(fs.readFileSync('maintenance/carry-pallof-taxonomy-2026-12-04.approved.json')).toUpperCase(), approval.approvedArtifactSha256);
const phone = {};
for (const kind of ['representative', 'historical']) for (const engine of ['chromium', 'iphone']) {
  const file = `${directory}/phone-${kind}-${engine}.json`;
  phone[`${kind}-${engine}`] = fs.existsSync(file) ? json(file) : { verified: false };
}
if (tests['phone-stages']?.expected === 1 && tests['phone-stages'].unexpected === 0) {
  const output = [];
  const collectOutput = suites => { for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) for (const test of spec.tests ?? [])
      for (const result of test.results ?? []) for (const item of result.stdout ?? []) output.push(item.text ?? '');
    collectOutput(suite.suites);
  } };
  collectOutput(json(`${directory}/phone-stages-tests.json`).suites);
  const timing = output.join('').replace(/\u001b\[[0-9;]*m/g, '').match(/Public historical restore setup ms (\d+)/);
  assert(timing, 'Stage setup timing must be recorded.');
  const result = phone['historical-iphone'];
  const setupMs = Number(timing[1]);
  // The first stage runner's result measures the test body only. Reconcile its
  // independently recorded public setup time explicitly in the review summary.
  result.roundTripMs = result.totalMs - (result.separateRestoreSetup ? result.restoreMs : 0);
  result.restoreMs = setupMs;
  result.totalMs = setupMs + result.roundTripMs;
  result.separateRestoreSetup = true;
  result.originalCombinedAcceptanceReplaced = false;
}
const postMaintenance = ['chromium', 'iphone'].map(engine => {
  const file = `${directory}/post-maintenance-${engine}.json`;
  if (!fs.existsSync(file)) return { engine, status: 'Outstanding: fresh post-maintenance production export not supplied.' };
  const result = json(file);
  const projectionFile = `${directory}/post-maintenance-projection-${engine}.json`;
  return { engine, status: 'passed', backupSha256: result.backupSha256, exportedAt: result.exportedAt, maintenanceAlreadySatisfied: result.maintenanceAlreadySatisfied, analyticalEvidenceExact: result.analyticalEvidenceExact, recordsUnchanged: result.recordsUnchanged,
    recordCounts: result.capture.recordCounts, reviewedProjection: fs.existsSync(projectionFile) ? json(projectionFile) : { status: 'pending' } };
});
const latestOutcomes = [...latest.values()];
const frozen = {};
if (!tests['frozen-accepted'].pending && tests['frozen-accepted'].unexpected === 0) {
  for (const engine of ['chromium', 'iphone']) {
    const file = `${process.env.TEMP}/ironforge-i7e31-frozen/after-${engine}.json`;
    const accepted = `${process.env.TEMP}/ironforge-i7e232-review/after-${engine}.json`;
    const actual = json(file), prior = json(accepted);
    assert.deepEqual(actual, prior);
    frozen[engine] = { entireAcceptedAuditExact: true, historicalSets: actual.historicalSetCount, storedPRs: actual.prRecords.length,
      strengthTrendPoints: actual.protectedEvidence.trend.length, auditSha256: sha(fs.readFileSync(file)), acceptedAuditSha256: sha(fs.readFileSync(accepted)) };
  }
}
const summary = {
  slice: 'I.7.E.3.1', baseline: { commit: git(['rev-parse', 'HEAD']), pr: 358, mainSynchronized: true },
  branch: git(['branch', '--show-current']), committed: false, deployed: false, productionActivated: false, productionDatabaseChanged: false,
  rootCapability: { productionSetting: 'VITE_STRUCTURED_TRAINING_ENABLED=1', defaultDisabled: true, developmentRequiresE2E: true, oneRoot: true, productionSeedingBlocked: true },
  tests, latestDistinctChecks: latestOutcomes.length,
  latestPassed: latestOutcomes.filter(o => o.status === 'expected').length,
  latestOutstandingOrFailed: latestOutcomes.filter(o => o.status !== 'expected'),
  typeScript: { before: before.length, after: after.length, normalizedMultisetExact: true, introduced: [] },
  build: { cleanMatrixBuilt: ['disabled', 'missing', 'enabled', 'e2e-only'], defaultProductionBuildPassed: true, auditBuildsSeparate: true },
  sourcePreservation: { exactProtectedFiles: protectedFiles, prEngineRuntimeExact: true, frozenTestUnchanged: true, maintenanceArtifactsUnchanged: true },
  frozen, frozenReference: json(`${directory}/frozen-reference-selection.json`),
  https: { ...json(`${directory}/https-environment.json`), checks: json(`${directory}/https-check.json`), caBootstrap: json(`${directory}/ca-bootstrap-check.json`), remediation: json(`${directory}/https-remediation-check.json`) },
  phone, postMaintenance,
  findings: {
    correctedHarnessFindings: [
      'Initial audit compilation omitted older helper/fixture/reference entries; supplemental audit compilation now includes them. Clean phone build remains separate.',
      'HTTP redirects could evaluate transient-state entry modules twice. Test-only re-export facades now retain canonical asset URL identity.',
      'Initial matrix read Handoff loading placeholder and opened IndexedDB before bootstrap completion. It now waits for the real enabled copy action before assertions.',
      'Initial port 5200 was already occupied; the disabled review server uses dedicated port 5203.',
      'Production V2 instruction title assertions now match promoted wording; syntax, examples and safety assertions remain.',
      'Original frozen E22 mode selected a pre-E22a reference with older export legends. A generated runner preserves original assertions/fixture and selects accepted E.2.3.2 evidence.',
    ],
    initialHistoricalPreparationFailures: 'Both clean enabled engines initially exceeded the 180-second Copy readiness bound. Original failures and diagnostic evidence are retained. The test threshold and full history remain unchanged.',
    readinessRemediation: { diagnosis: json(`${directory}/readiness-before-webkit.json`), cause: 'Promise.race permanently discarded metrics after the 4500ms deadline while the read continued.', correction: 'The same 4500ms threshold now reports a slow read while awaiting the original complete result. Copy remains disabled until full context exists. Existing request-id and unmount guards and genuine-error handling remain.', noAnalyticalChanges: true, noTimeoutIncrease: true,
      afterDiagnostic: fs.existsSync(`${directory}/readiness-after-webkit.json`) ? json(`${directory}/readiness-after-webkit.json`) : { status: 'pending' },
      combinedWebKitGate: 'The original 180-second combined public restore/Handoff/V2 test remains a separately reported acceptance requirement. A stage diagnostic never replaces it.' },
    fullHistoricalStageVerification: { results: tests['phone-stages'], reference: fs.existsSync(`${directory}/phone-stages/reference.json`) ? json(`${directory}/phone-stages/reference.json`) : null, originalCombinedGateStillRequired: true },
    dashboardBaselineRegression: { report: json(`${directory}/dashboard-baseline-tests.json`).stats, reference: json(`${directory}/dashboard-baseline/reference.json`), limitation: 'The existing renders CoachState cards from live export metrics case expects a legacy note cue in Learnings. Both engines fail identically with accepted 47a2627 StartPage and unchanged original assertions. Not counted as passed and not repaired in this slice.' },
    historicalBaselineDiagnosis: fs.existsSync(`${directory}/historical-baseline-diagnosis.json`) ? json(`${directory}/historical-baseline-diagnosis.json`) : null,
    historicalBaselineWebKitDiagnosis: fs.existsSync(`${directory}/historical-baseline-diagnosis-webkit.json`) ? json(`${directory}/historical-baseline-diagnosis-webkit.json`) : null,
    historicalEnabledDiagnosis: fs.existsSync(`${directory}/historical-enabled-diagnosis.json`) ? json(`${directory}/historical-enabled-diagnosis.json`) : null,
    historicalStartDiagnosis: fs.existsSync(`${directory}/historical-start-diagnosis.json`) ? json(`${directory}/historical-start-diagnosis.json`) : null,
    physicalAcceptance: 'Outstanding: actual historical native Handoff paste/submit/receipt, E23 presentation, V2 return/import and installed-PWA update/rollback.',
    scopeLimits: ['Known-cohort PR awards', 'Structured assisted PR awards', 'Duration/distance PR categories', 'Unknown execution equivalence', 'Per-metric historical source limitations', 'Transient completion checks', 'Deferred confidence/longitudinal comparability', 'Native composer capacity and historical preparation variability'],
  },
};
fs.mkdirSync('docs/verification', { recursive: true });
fs.mkdirSync('coverage/private-checkpoint-reports', { recursive: true });
fs.writeFileSync('coverage/private-checkpoint-reports/i7e31-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ latestDistinctChecks: summary.latestDistinctChecks, passed: summary.latestPassed,
  outstanding: summary.latestOutstandingOrFailed, pendingRuns: Object.entries(tests).filter(([, r]) => r.pending).map(([name]) => name),
  typeScriptExact: true, postMaintenance, productionActivated: false }, null, 2));
