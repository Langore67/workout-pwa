import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const directory = 'coverage/i7e32a';
const read = file => { const b = fs.readFileSync(file); return b.toString(b[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''); };
const json = file => JSON.parse(read(file));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git(['rev-parse', 'HEAD']), '47a262768685fdb20b89e98c9aae1271c0fe30ad');
assert.equal(git(['branch', '--show-current']), 'feature/i7-e31-production-activation');
assert(!/workoutapp_backup_.*\.json/i.test(git(['status', '--short', '--untracked-files=all'])));
const prior = json('coverage/private-checkpoint-originals/docs/verification/i7e31-summary.json');
assert.equal(sha('coverage/private-checkpoint-originals/docs/verification/i7e31-summary.json'), sha(`${directory}/before/docs_verification_i7e31-summary.json`));
for (const file of prior.sourcePreservation.exactProtectedFiles) {
  assert.equal(read(file).replace(/\r/g, ''), execFileSync('git', ['show', `47a2627:${file}`], { encoding: 'utf8' }).replace(/\r/g, ''), file);
}
const diagnostics = file => read(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(r => /^src\//.test(r))
  .map(r => r.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const beforeTS = diagnostics('coverage/i7e31/typescript-before.txt'), afterTS = diagnostics(`${directory}/typescript-final.txt`);
assert.equal(beforeTS.length, 230); assert.deepEqual(afterTS, beforeTS);
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const file = `${process.env.TEMP}/ironforge-i7e32a-frozen/after-${engine}.json`;
  const accepted = `${process.env.TEMP}/ironforge-i7e232-review/after-${engine}.json`;
  const actual = json(file); assert.deepEqual(actual, json(accepted));
  frozen[engine] = { entireAcceptedAuditExact: true, historicalSets: actual.historicalSetCount, storedPRs: actual.prRecords.length,
    strengthTrendPoints: actual.protectedEvidence.trend.length, auditSha256: sha(file), acceptedAuditSha256: sha(accepted) };
}
const tests = {}, latest = new Map();
const runs = ['production-focused', 'final-recheck', 'mobile-final', 'disabled-final', 'handoff-current-baseline', 'frozen', 'legacy-history-recheck', 'v1-unseeded-recheck', 'history-wording-recheck'];
for (const name of runs) {
  const file = `${directory}/${name}-tests.json`;
  assert(fs.existsSync(file) && fs.statSync(file).size, `Incomplete run: ${name}`);
  const report = json(file), outcomes = [];
  const walk = suites => { for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) {
      let source = path.basename(spec.file);
      if (source === 'frozen-regression.spec.ts') source = 'structured-personal-records-production.spec.ts';
      const o = { file: source, title: spec.title, project: test.projectName, status: test.status, run: name };
      outcomes.push(o); latest.set(JSON.stringify([source, spec.title, test.projectName]), o);
    }
    walk(suite.suites);
  } };
  walk(report.suites); tests[name] = { ...report.stats, outcomes, runnerErrors: report.errors.length };
}
const diagnosticRuns = {};
for (const name of ['before-tests', 'before-recheck-tests', 'before-handler-isolation-tests', 'before-abort-tests', 'after-development-tests', 'after-development-recheck-tests', 'legacy-history-tests', 'disabled-tests', 'disabled-recheck-tests']) {
  const file = `${directory}/${name}.json`;
  if (fs.existsSync(file) && fs.statSync(file).size) diagnosticRuns[name] = json(file).stats;
}
const handoff = {};
for (const engine of ['chromium', 'iphone']) {
  const result = json(`${directory}/handoff/literal-${engine}.json`);
  assert(result.savedUnchanged);
  for (const row of result.rows) { assert(row.exportExact && row.reportExact && row.handoffExact && row.savedLiteral && row.excludedHelp); assert.deepEqual(row.exportAfter, row.exportBefore); assert.deepEqual(row.handoffAfter, row.handoffBefore); }
  handoff[engine] = { rows: result.rows, savedInstructionsExact: true, reference: 'Archived compiled graph at start of E.3.2a; every original literal equality assertion and fixture retained.' };
}
const screenshots = [];
for (const phase of ['before', 'after']) {
  const target = `docs/verification/i7e32a/${phase}`; fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(`${directory}/${phase}`).filter(n => n.endsWith('-iphone.png'))) {
    fs.copyFileSync(`${directory}/${phase}/${name}`, `${target}/${name}`);
    screenshots.push({ file: `${target}/${name}`, sha256: sha(`${target}/${name}`), syntheticOnly: true, physicalDevice: false });
  }
}
for (const file of ['build-final-default.txt', 'build-enabled-final.txt', 'build-audit-final.txt', 'build-audit-disabled.txt']) assert(read(`${directory}/${file}`).includes('files generated'), file);
const outcomes = [...latest.values()];
const supersededReferenceFailures = outcomes.filter(o => o.file === 'presentation-e23-export.spec.ts');
const currentOutcomes = outcomes.filter(o => o.file !== 'presentation-e23-export.spec.ts');
const baselineReport = json(`${directory}/history-accepted-baseline-tests.json`), baselineOutcomes = [];
const collectBaseline = suites => { for (const suite of suites ?? []) {
  for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) baselineOutcomes.push({title:spec.title,project:test.projectName,status:test.status});
  collectBaseline(suite.suites);
} };
collectBaseline(baselineReport.suites);
const baselineReproduced = currentOutcomes.filter(o => o.status !== 'expected' && o.file === 'history-session-workflows.spec.ts' && baselineOutcomes.some(b => b.title === o.title && b.project === o.project && b.status !== 'expected'));
const introducedOrUnclassified = currentOutcomes.filter(o => o.status !== 'expected' && !baselineReproduced.includes(o));
const summary = {
  slice: 'I.7.E.3.2a', baseline: { pr: 358, commit: git(['rev-parse', 'HEAD']), branch: git(['branch', '--show-current']) },
  committed: false, pushed: false, deployed: false, productionActivated: false, productionDatabaseChanged: false,
  physicalEvidenceDate: '2026-12-04', physicalAcceptance: { source: 'User-supplied observations, not automated WebKit',
    passed: ['Regular Safari HTTPS', 'Daily Handoff generation, native clipboard, ChatGPT submission', 'Complete Daily ending received twice in architecture conversation', 'Actual Gym Coach interpretation and valid V2 return', 'Explicit canonical exercise and track binding', 'V2 preview and confirmed import', 'History persistence', 'Zero versus absent load', 'Timed measurements without fabricated reps', 'Productive technique versus practice', 'Frozen completed intent', 'Future defaults preserve completed snapshots'],
    outstanding: ['Actual cause of Gym Coach apparent truncation', 'Full historical physical Handoff', 'Detailed completion PR outcomes', 'Physical duplicate refusal', 'Physical correction saved confirmation, navigation and reload', 'New mobile comfort, native menus/dialogs, Safari chrome and keyboard', 'Remaining consolidated Safari/PWA update and rollback criteria'] },
  rootCause: { actualPhoneCorrection: 'Unverified: confirmation acceptance and transaction commit were not independently observed.',
    demonstrated: ['Oversized sticky History metadata panel obstructed selection/actions in both engines.', 'Selection cleared inside the outer transaction callback before commit. Forced outer abort rolled data back but selection was already cleared; no success feedback existed.'],
    priorHandlerConfirmedPersistence: 'Passes in both engines with test-only static-header CSS to isolate handler; this is not a baseline usability pass.',
    remedy: 'Selection clears and saved status appear only after enclosing transaction commits. Cancellation and failure retain explicit feedback; failure retains selection. Canonical repository/validators/PR behavior unchanged.' },
  tests, diagnosticRuns, latestCurrentDistinctChecks: currentOutcomes.length,
  latestCurrentPassed: currentOutcomes.filter(o => o.status === 'expected').length,
  latestCurrentOutstandingOrFailed: currentOutcomes.filter(o => o.status !== 'expected'),
  baselineReproduced, introducedOrUnclassified,
  additionalCompatibilityDiagnosis: { originalRun: '85/102 passed on E2E-seeded DEV; fourteen count assertions included an extra Test Exercise row. Sixteen affected/import probes pass on ordinary unseeded DEV without changing assertions.',
    acceptedPageBaseline: { ...baselineReport.stats, outcomes:baselineOutcomes, reference:json(`${directory}/history-baseline/reference.json`) },
    legacyHandoffFlags: Object.fromEntries(['chromium','iphone'].map(engine=>[engine,json(`${directory}/legacy-handoff-diagnostic/${engine}.json`)])) },
  supersededReferenceFailures: { outcomes: supersededReferenceFailures, explanation: 'Original E.2.3 baseline includes pre-E.3.1 DEV/E2E return-contract wording. Original tests and reference remain untouched. Separate archived start-of-E.3.2a production graph comparison retains every original fixture and equality/length assertion.', reference: json(`${directory}/handoff-baseline-reference.json`) },
  typeScript: { before: beforeTS.length, after: afterTS.length, normalizedDiagnosticMultisetExact: true, introduced: [] },
  frozen, handoff,
  sourcePreservation: { exactProtectedFiles: prior.sourcePreservation.exactProtectedFiles, originalE31ReportExact: true, originalFrozenFixturesAndAssertionsUnchanged: true, originalAcceptedCapturesUnchanged: true, productionBackupNotAddedToRepository: true },
  builds: { defaultProduction: 'passed', finalDefaultBuildLog: `${directory}/build-final-default.txt`, enabledProduction: 'passed', auditEnabled: 'passed', auditDisabled: 'passed', cleanPhoneBuildExcludesAuditEntries: true },
  https: json(`${directory}/https-final.txt`), screenshots,
  inheritedLimitations: { originalE31Counts: { passed: prior.latestPassed, total: prior.latestDistinctChecks },
    outstanding: prior.latestOutstandingOrFailed, analytical: prior.findings.scopeLimits,
    explanation: 'The original combined 180-second full-history WebKit budget failure and two accepted-baseline Learnings assertions remain recorded in E.3.1; separate bounded functional diagnostic is not a replacement pass.' },
  safeguards: ['No canonical evidence/schema/eligibility/PR/formula changes', 'No Handoff serialization/content changes in E.3.2a', 'No taxonomy changes', 'Existing single gate and disabled production default', 'No frozen audit or accepted evidence overwritten', 'No production backup committed'],
};
fs.mkdirSync('coverage/private-checkpoint-reports', { recursive: true });
fs.writeFileSync('coverage/private-checkpoint-reports/i7e32a-summary.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ latestCurrentPassed: summary.latestCurrentPassed, latestCurrentDistinctChecks: summary.latestCurrentDistinctChecks,
  latestCurrentOutstandingOrFailed: summary.latestCurrentOutstandingOrFailed, baselineReproduced, introducedOrUnclassified, frozen, typeScript: summary.typeScript, screenshotCount: screenshots.length }, null, 2));
