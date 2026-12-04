import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const baseline = 'eed2da925beac863ad95c6e9ff81dd67f1816b0f';
const privateDir = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e23-review';
const correctionDir = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e23-correction-review';
const priorDir = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e22a-review';
const read = file => { const b = fs.readFileSync(file); return b.toString(b[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''); };
const json = file => JSON.parse(read(file));
const hash = value => createHash('sha256').update(value).digest('hex');
const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
const diagnostics = text => text.replace(/\r/g, '').split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(r => /^src\//.test(r)).map(r => r.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const oldDiagnostics = diagnostics(read('coverage/i7e22a-typescript-final.txt'));
const currentDiagnostics = diagnostics(read('coverage/i7e23-correction-typescript.txt'));
assert.equal(oldDiagnostics.length, 230); assert.deepEqual(currentDiagnostics, oldDiagnostics);
assert.equal(git(['rev-parse', 'HEAD']), baseline);
assert.equal(git(['branch', '--show-current']), 'feature/i7-e23-presentation');

const tests = {};
for (const [name, file] of Object.entries({ focused: 'focused-final', focusedRerun: 'focused-rerun', presentationAndHistoryRerun: 'presentation-final-current', gatedCompletionFinal: 'gated-completion-final', regression: 'regression-current', measurementRerun: 'measurement-rerun', measurementBaseline: 'measurement-baseline', literals: 'literal-final', ordinaryIsolation: 'ordinary-complete', transientIsolation: 'transient-isolation', productionIsolation: 'production-final', frozen: 'frozen-final' })) {
  const source = `coverage/i7e23-${file}-tests.json`, report = json(source), failures = [], outcomes = [];
  const walk = suites => { for (const suite of suites ?? []) { for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) {
    const row = { title: spec.title, project: test.projectName, status: test.status };
    outcomes.push(row);
    if (test.status === 'unexpected') failures.push({ ...row, errors: test.results.flatMap(r => r.errors ?? []).map(e => e.message) });
  } walk(suite.suites); } };
  walk(report.suites);
  tests[name] = { source, ...report.stats, failures, outcomes };
  assert.equal(report.errors.length, 0, name);
  if (!['focused', 'regression', 'measurementRerun', 'measurementBaseline'].includes(name)) { assert.equal(report.stats.unexpected, 0, name); assert.equal(report.stats.flaky, 0, name); }
}
const sameTest = (a, b) => a.title === b.title && a.project === b.project;
for (const failure of tests.focused.failures) assert(tests.focusedRerun.outcomes.some(t => sameTest(t, failure) && t.status === 'expected'), 'Focused failures require passing reruns');
for (const failure of tests.regression.failures) assert(tests.measurementRerun.outcomes.some(t => sameTest(t, failure) && t.status === 'expected') || tests.measurementBaseline.failures.some(t => sameTest(t, failure)), 'Regression failures require a passing rerun or exact baseline reproduction');
assert.equal(tests.measurementBaseline.failures.length, 1);
assert(tests.measurementBaseline.failures[0].errors.some(e => e.includes('30000ms')));
assert.equal(read('coverage/i7e23-baseline/v2-measurements.spec.ts'), execFileSync('git', ['show', `${baseline}:tests/v2-measurements.spec.ts`], { encoding: 'utf8' }));
const baselineProbe = { originalTestSourceExact: true, testSourceSha256: hash(fs.readFileSync('coverage/i7e23-baseline/v2-measurements.spec.ts')), title: tests.measurementBaseline.failures[0].title, project: 'iphone', result: 'Original baseline test reproduces the same 30000ms page.evaluate timeout against unchanged canonical modules; presentation modules are not loaded by this fixture.' };

const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const file = `${privateDir}/after-${engine}.json`, current = json(file), previous = json(`${priorDir}/after-${engine}.json`);
  const { text: currentText, ...currentEvidence } = current.protectedEvidence;
  const { text: previousText, ...previousEvidence } = previous.protectedEvidence;
  assert.deepEqual({ ...current, protectedEvidence: currentEvidence }, { ...previous, protectedEvidence: previousEvidence }, `${engine}: every canonical E.2.2a audit field must remain exact`);
  const baselineText = json(`${privateDir}/literal-${engine}.json`).baselineHistoricalReportText;
  assert.equal(currentText, baselineText, `${engine}: literal text must equal actual Git baseline formatter output`);
  // The historical raw audit predates the already accepted -29 character legend
  // correction documented in the preserved E.2.2a report. Verify that exact delta
  // against the real approved baseline, never rewrite the historical artifact.
  const correctedHistoricalText = previousText.replace('Complete export format: 2. Only Training Exposure tables/class definitions are compact; all other sections remain literal.', 'Training Exposure compact format: 2. Other sections use their own declared formats.').replace('Every identity and row remains present.', 'Every projected identity and row remains present.');
  assert.equal(correctedHistoricalText, baselineText);
  assert.equal(baselineText.length - previousText.length, -29);
  assert(current.recordsUnchanged); assert.equal(current.prRecords.length, 223);
  assert.equal(current.protectedEvidence.trend.length, 52);
  frozen[engine] = { everyCanonicalAuditFieldExactToE22a: true, literalExportExactToApprovedGitBaseline: true, historicalArtifactPredatesAlreadyAcceptedLegendDelta: -29, auditSha256: hash(fs.readFileSync(file)), recordsUnchanged: true, historicalPRs: 223, historicalSets: current.historicalSetCount, strengthValuesAndInputs: 52, internalExposurePeriods: 6, newHistoricalMetadata: current.newMetadata, protectedExportCharacters: current.protectedEvidence.text.length };
}
const literals = {};
for (const engine of ['chromium', 'iphone']) {
  const result = json(`${privateDir}/literal-${engine}.json`);
  assert(result.savedUnchanged);
  for (const row of result.rows) { assert(row.exportExact && row.reportExact && row.handoffExact && row.savedLiteral && row.excludedHelp); assert.deepEqual(row.exportBefore, row.exportAfter); assert.deepEqual(row.handoffBefore, row.handoffAfter); }
  const { baselineHistoricalReportText, ...publicResult } = result;
  literals[engine] = { ...publicResult, baselineHistoricalReportSha256: hash(baselineHistoricalReportText) };
}
const protectedFiles = ['src/db.ts', 'src/dbBackup.ts', 'src/prs.ts', 'src/finalizeSession.ts', 'src/domain/import/isolatedStructuredTrainingCapability.ts', 'src/domain/import/ifWorkoutV2.ts', 'src/domain/import/ironForgeFormattingHelp.ts', 'src/domain/sets/canonicalPerformedTrainingContext.ts', 'src/domain/sets/persistedTrainingIntent.ts', 'src/domain/sets/trainingIntentRepository.ts', 'src/domain/sets/recordingIntentWorkflow.ts', 'src/domain/sets/techniqueTrainingContract.ts', 'src/domain/sets/personalRecordEligibility.ts', 'src/domain/strength/strengthSignalIntentEligibility.ts', 'src/domain/strength/comparableTrainingContext.ts', 'src/domain/strength/gymStrengthReference.ts', 'src/domain/training/trainingExposureContext.ts', 'src/domain/training/trainingExposureEvidence.ts', 'src/domain/training/trainingExposureComparisons.ts', 'src/lib/coachExport/buildCoachExportMetrics.ts', 'src/lib/coachExport/formatCoachExportText.ts', 'src/lib/coachState/buildCoachState.ts', 'src/lib/coachReport/buildCoachReport.ts', 'src/lib/coachReport/formatCoachReportText.ts', 'src/lib/coachReport/formatStructuredTrainingEvidence.ts', 'src/lib/coachReport/dailyTrainingExposure.ts', 'src/lib/coachReport/compactExposureTables.ts', 'src/domain/coaching/aiCoachingProtocol.ts', 'src/domain/coaching/gymCoachHandoff.ts', 'src/domain/coaching/isolatedWorkoutReturnInstructions.ts', 'src/pages/PasteWorkoutPage.tsx'];
protectedFiles.splice(protectedFiles.indexOf('src/prs.ts'), 1);
// Reverse only the reviewed transient metadata additions; every other kernel byte
// must remain identical to the approved baseline, including all scoring rules.
let canonicalPRSource = read('src/prs.ts').replace(/\r\n/g, '\n');
const metadataPatches = [
  [`  // Transient presentation evidence from the actual metric-selection branches.
  // Compatibility alone does not establish that a metric was scored.
  metricOutcomes?: { trackId: string; metric: PRType; status: 'evaluated' | 'unscored' | 'unavailable' }[];
`, ''],
  ['    let comparableE1RM = false;\n', ''],
  [`      const comparable = await compare(s, 'e1rm');
      comparableE1RM ||= comparable;
      if (comparable && e > 0 && (!bestE || e > bestE.value)) {`, `      if (await compare(s, 'e1rm') && e > 0 && (!bestE || e > bestE.value)) {`],
  [`    if (evaluation.candidates.some(c => c.trackId === trackId && c.structured)) {
      (evaluation.metricOutcomes ??= []).push(
        { trackId, metric: 'volume', status: bestVol ? 'evaluated' : 'unavailable' },
        { trackId, metric: 'weight', status: bestWt ? 'evaluated' : 'unavailable' },
        { trackId, metric: 'e1rm', status: bestE ? 'evaluated' : comparableE1RM ? 'unscored' : 'unavailable' },
      );
    }

`, ''],
];
for (const [added, original] of metadataPatches) {
  assert(canonicalPRSource.includes(added), 'Expected exact transient metadata patch');
  canonicalPRSource = canonicalPRSource.replace(added, original);
}
assert.equal(canonicalPRSource, execFileSync('git', ['show', `${baseline}:src/prs.ts`], { encoding: 'utf8' }).replace(/\r\n/g, '\n'));
protectedFiles.push('tests/structured-personal-records-production.spec.ts');
for (const file of protectedFiles) assert.equal(read(file).replace(/\r\n/g, '\n'), execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' }).replace(/\r\n/g, '\n'), file);
for (const file of git(['diff', '--name-only', '--', 'tests']).split('\n').filter(Boolean)) {
  const prior = execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' }).replace(/\r\n/g, '\n');
  const expected = prior.replaceAll('PRs (quiet)', 'Committed PR awards').replaceAll('Exercise objective', 'Default for future sets').replaceAll("toContainText('Working sets')", "toContainText('Qualifying sets')");
  assert.equal(read(file).replace(/\r\n/g, '\n'), expected, `${file}: existing tests may change only their presentation labels`);
}
const backupHash = hash(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json')).toUpperCase();
assert.equal(backupHash, '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
assert.equal(spawnSync('git', ['diff', '--check'], { encoding: 'utf8' }).status, 0);
for (const file of git(['ls-files', '--others', '--exclude-standard']).split(/\r?\n/).filter(Boolean)) assert.equal(spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }).stdout.trim(), '', file);
const build = read('coverage/i7e23-correction-build.txt'); assert(build.includes('built in') && build.includes('files generated'));
const assets = fs.readdirSync('dist/assets').filter(f => f.endsWith('.js')).map(f => read(`dist/assets/${f}`));
assert(!assets.some(s => s.includes('ISOLATED IF WORKOUT VERSION 2 RETURN CONTRACT') || s.includes('About the isolated V2 return')));

const mobile = {};
for (const engine of ['chromium', 'iphone']) {
  const before = json(`coverage/i7e23/before-probe-${engine}.json`), after = json(`coverage/i7e23/after-probe-${engine}.json`);
  assert.deepEqual(after.layouts, before.layouts);
  assert.deepEqual(JSON.parse(after.result.session.prsJson)[0].hits, ['weight']);
  assert.equal(after.result.record.bestVolumeValue, 960); assert.equal(after.result.record.bestE1RMValue, 112);
  mobile[engine] = { before: before.layouts, after: after.layouts, completionAndExpandedLimitationsNoOverflowAt: [320, 390], helpNoOverflowAt: [320, 390], usableNativeSelectAndFocusReturn: true, existingGym320Overflow: '358px document at 320px; unchanged. Intent controls remain within viewport.' };
}
const screenshots = [];
fs.mkdirSync('docs/verification/i7e23', { recursive: true });
for (const engine of ['chromium', 'iphone']) for (const width of [320, 390]) for (const screen of ['gym', 'complete']) for (const phase of ['before', 'after']) {
  const name = `${phase}-${screen}-${width}-${engine}.png`, target = `docs/verification/i7e23/${name}`;
  fs.copyFileSync(`coverage/i7e23/${name}`, target); screenshots.push(target);
}
for (const name of ['help-320-iphone.png', 'help-390-iphone.png', 'source-limited-320-iphone.png', 'cohort-390-iphone.png']) {
  const target = `docs/verification/i7e23/${name}`; fs.copyFileSync(`coverage/i7e23/${name}`, target); screenshots.push(target);
}
const correctionTests = {};
for (const name of ['focused', 'scoring', 'isolation', 'production', 'export', 'frozen']) {
  const source = `coverage/i7e23-correction-${name}-tests.json`;
  if (name !== 'frozen') fs.copyFileSync(`${correctionDir}/${name}-tests.json`, source);
  const report = json(source), outcomes = [], failures = [];
  const walk = suites => { for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) {
      const row = { title: spec.title, project: test.projectName, status: test.status };
      outcomes.push(row);
      if (test.status === 'unexpected') failures.push({ ...row, errors: test.results.flatMap(r => r.errors ?? []).map(e => e.message) });
    }
    walk(suite.suites);
  } };
  walk(report.suites);
  assert.equal(report.errors.length, 0);
  assert.equal(report.stats.flaky, 0);
  if (name !== 'focused') assert.equal(report.stats.unexpected, 0, name);
  correctionTests[name] = { source, ...report.stats, outcomes, failures };
}
assert.equal(correctionTests.focused.failures.length, 2);
for (const failure of correctionTests.focused.failures) {
  assert.equal(failure.title, 'mixed: completion status follows authoritative metric scoring');
  assert(correctionTests.scoring.outcomes.some(row => sameTest(row, failure) && row.status === 'expected'));
}
const correctionFrozen = {}, correctionProbes = {};
for (const engine of ['chromium', 'iphone']) {
  const latest = `${correctionDir}/after-${engine}.json`;
  assert.deepEqual(json(latest), json(`${privateDir}/after-${engine}.json`));
  correctionFrozen[engine] = { entireAuditExactToPriorE23: true, auditSha256: hash(fs.readFileSync(latest)), historicalPRs: 223, strengthValuesAndInputs: 52, internalExposurePeriods: 6 };
  correctionProbes[engine] = {};
  for (const variant of ['rep-cap', 'zero-first', 'mixed']) {
    const probe = json(`${correctionDir}/correction-${variant}-${engine}.json`);
    correctionProbes[engine][variant] = probe;
  }
}
for (const name of ['correction-rep-cap-320-iphone.png', 'correction-rep-cap-390-iphone.png', 'correction-zero-first-390-iphone.png', 'correction-mixed-390-iphone.png']) {
  const target = `docs/verification/i7e23/${name}`;
  fs.copyFileSync(`${correctionDir}/${name}`, target); screenshots.push(target);
}
const focusedCorrection = {
  purpose: 'Compatibility is not evidence of metric scoring',
  productFiles: ['src/prs.ts', 'src/pages/SessionCompletePage.tsx'],
  authoritativeOutcomes: 'Kernel reports evaluated/unscored/unavailable from actual existing candidate-selection outcomes; UI uses committed hits first, then that metadata.',
  kernelDelta: 'Only transient outcome metadata; removing the four exact reviewed metadata patches yields the byte-identical baseline kernel.',
  canonicalDifferential: 'All six new cases compare complete canonical previews with the actual Git baseline module, excluding only added metadata.',
  tests: correctionTests, frozen: correctionFrozen, probes: correctionProbes,
  setupFailures: ['Initial baseline-module fetch failed because dynamic relative imports were not rewritten by the baseline preparation helper; helper corrected.', 'Workspace artifact writes triggered Vite reloads during initial UI runs; final UI artifacts use isolated temporary directories.'],
  correctedFixtureFailures: 'Both mixed-set cases omitted required RIR on the added scored set; fixture now supplies RIR 2. All six scoring cases pass with existing timeouts.',
  changedTimeouts: false, changedFrozenAssertions: false, unresolvedProductFailures: [],
  artifacts: correctionDir,
};
const summary = {
  slice: 'I.7.E.2.3.1', baseline: { commit: baseline, mainCleanAndFetchedSynchronizedAtStart: true, branch: 'feature/i7-e23-presentation' },
  committed: false, pushed: false, merged: false, deployed: false, productionActivated: false,
  tests, focusedCorrection, baselineProbe, typeScript: { baseline: 230, current: currentDiagnostics.length, normalizedDiagnosticMultisetExact: true, introduced: [], removed: [] },
  literals, copiedExportByteDelta: 0, completeHandoffByteDelta: 0, frozen, backupHashBeforeAndAfter: backupHash, protectedFiles,
  transientCompletion: { transport: 'One process-memory result, keyed by session ID and committed endedAt', publication: 'Gym only after successful finalization promise resolves', capability: 'Delivery and reads reuse the unchanged root isolated capability; direct ordinary-server calls remain inactive', durableWrites: 0, reloadOrDirectAccess: 'Persisted awards only; no historical check reconstruction', repeatedCompletion: 'Missing canonical immediate evaluation clears previous result; persisted awards remain', failedTransaction: 'No delivery or navigation; existing atomic writes unchanged' },
  mobile, screenshots, build: { production: true, viteE2E: '1', passed: true, isolatedMarkersAbsent: true, browserIsolationVerified: true }, whitespacePassed: true,
  baselineFailures: ['TypeScript has 230 existing normalized diagnostics; unchanged.', baselineProbe.result, 'Earlier E.2.2a report records a full-history consumer WebKit preparation timeout; this task does not relabel it as physical acceptance.'],
  intermediateFindings: ['Initial screenshot attempt reused an ordinary dev server; corrected to a separate isolated server.', 'Initial new-test locators used the former Weight label and matched hidden check text; corrected to the Load label and award-card scope.', 'Concurrent Playwright processes shared the default artifact directory and Windows server teardown held reports open; restarted with explicit server lifetimes and unique output directories.', 'Direct CLI startup lacked cross-env on PATH; final config follows existing explicit-server audit convention.', 'First frozen run used the generic timezone and an older comparison mode; restarted untouched assertions with America/New_York and the existing E.2.1a encoding-aware mode, followed by exact canonical-field equality to E.2.2a and literal equality to the actual approved Git baseline; the older audit text predates the accepted -29-character legend correction.'],
  intermittentFailures: ['One WebKit historical RIR fill timeout; unchanged focused rerun passed.', 'One WebKit forced completion tap did not persist within the existing assertion budget; unchanged rerun passed.', 'WebKit viewport resize was sampled before layout settled; the new test now polls the same width assertion with the existing default assertion timeout.', 'Initial ordinary-server cold module imports exceeded 30 seconds; unchanged final run results are recorded separately.', ...tests.regression.failures.filter(f => !tests.measurementBaseline.failures.some(t => sameTest(t, f))).map(f => `${f.project}: ${f.title}; unchanged targeted rerun passed.`)], newUnresolvedFailures: [],
  acceptance: { e22AndE22a: 'Accepted and deployed through PR #356', gymCoachConsumerTests1To4: 'Passed', physicalRepresentativeIphone: 'Passed for prior accepted work', physicalHistoricalIphone: 'Outstanding', thisSlicePhysicalIphone: 'Recommended checklist outstanding', productionActivation: 'Not authorized' },
  remainingScope: ['E.2.3.2 dedicated V2 identity binding and preview UI', 'E.3 separate production activation design/approval', 'Deferred Strength Signal confidence and longitudinal comparability initiative'], privateArtifacts: privateDir,
};
fs.writeFileSync('docs/verification/i7e23-summary.json', JSON.stringify(summary, null, 2) + '\n');
const testLines = Object.entries(tests).map(([name, r]) => `${name}: ${r.expected} passed; ${r.unexpected} unexpected; ${r.skipped} skipped; ${r.flaky} runner-flaky.`).join('\n');
const sizeLines = literals.chromium.rows.map(r => `${r.name}: export ${r.exportBefore.characters} characters / ${r.exportBefore.bytes} UTF-8 bytes; complete handoff ${r.handoffBefore.characters} characters / ${r.handoffBefore.bytes} bytes. Before and after exact; delta 0.`).join('\n');
const changed = [...new Set([...git(['diff', '--name-only']).split('\n'), ...git(['ls-files', '--others', '--exclude-standard']).split('\n'), 'docs/technique-existing-screen-presentation.txt', 'docs/verification/i7e23-summary.json'])].filter(Boolean).sort();
const doc = `IronForge I.7.E.2.3.1 — Existing-Screen Terminology, Limitations and Committed-Award Presentation

1. Implementation summary
Verified clean main and fetched origin/main at ${baseline}.
Created feature/i7-e23-presentation. Work remains local and uncommitted for review;
no push, PR publication, merge, deployment or production activation. Protected-main
and PR-based deployment workflow remains intact. Existing capability expression is
unchanged. The two presentation slices cover recorded evidence/terminology/help,
then committed awards and transient completion context. No schema or analytical work.

2. Files changed
${changed.join('\n')}

3. Findings resolved
The selector reads "Default for future sets". Completed rows identify "Recorded
evidence" and retain recorded objective, exposure and execution provenance. Existing
details disclose recorded defaults and overrides from the frozen snapshot, rather
than a later occurrence default. Objective/exposure values have readable labels.
Training Exposure always labels its unchanged total "Qualifying sets". Its help
distinguishes qualifying productive technique from practice/control exclusions.
Expected exclusions use neutral text, without error alerts or warning badges.
Gym exposes existing returned reference limitations through progressive disclosure.
Strength and Performance share compact explanatory help inside existing surfaces;
their information entries distinguish aggregate direction from comparable capability.
No new comparison, confidence, freshness, goal-distance or eligibility calculation.

4. Representative before-and-after screenshots
See docs/verification/i7e23/ for both engines, Gym and Session Complete, at 320px and
390px. Additional synthetic screenshots show expanded source/cohort limitations and
V2/strength help. Before images come from the verified baseline before product edits.
The baseline completion image shows candidate volume/e1RM despite load-only hits;
the after image shows only the committed load award. Images are synthetic, not
private historical screenshots. No clipping rule was added to conceal overflow.

5. Single-metric PR presentation verification
90×4 after a stored 80×12 record commits only the weight/load hit. The award card
shows Load: 90×4 and no Volume or Estimated 1RM award. Stored volume remains 960 and
stored e1RM remains 112, both still pointing to the original source session.
Independent volume/load/e1RM outcomes, rep ties, cap and zero-valued first-record
semantics remain covered by existing canonical tests. The focused correction adds only
transient scoring-outcome metadata to prs.ts; its scoring and award rules are unchanged.

6. Transient completion-result behavior
Gym publishes the canonical result to process memory only after successful atomic
finalization returns, then navigates. It is keyed by session ID and committed endedAt.
Existing prsJson remains the award authority. Collapsed details distinguish committed
awards, evaluated checks without improvement, unscored metrics and unavailable checks, using canonical
candidate/comparison reasons. Shared reasons are de-duplicated per exercise. Unknown
execution equivalence is contextual, not a new confidence grade. Technique/practice
exclusions remain neutral. Reload/direct access renders persisted awards only, without
reconstructing historical check outcomes. Repeated finish clears a missing immediate
evaluation and preserves persisted awards. Failed writes deliver no result and stay
in Gym; direct access to an unfinished session cannot show completion success.
No durable limitation storage or changes to transaction/correction/capture behavior.
Transient delivery and reads reuse the unchanged root capability; direct ordinary
server calls cannot install or read forged isolated completion context.

7. Mobile layout results
Chromium and automated iPhone WebKit: completed summary, expanded limitations and
help fit 320px and 390px without new horizontal overflow. Native selectors, focus,
touch controls, six exposure periods and information-panel focus return remain tested.
Existing general Gym overflow is documented separately: document width 358px at a
320px viewport, before and after; intent control right edge 289px. At 390px document
width is 390px and control right edge 359px. No broad Gym redesign was attempted.
Automated WebKit does not constitute physical iPhone acceptance.

8. Export size and literal preservation
${sizeLines}
Chromium and WebKit compare actual report/export and complete-handoff outputs with
preserved baseline modules for representative and historical evidence. Saved custom
instructions and Unicode remain literal; added explanatory help is outside the copy
builder and preview. Public V1 instructions and the accepted compact contract are
unchanged. Existing handoff workflows also run through canonical Metrics/State/Report.

9. Historical and analytical preservation
Every canonical field of both private audit JSON outputs equals E.2.2a exactly,
including all 223 PR records, all 52 Strength Signal values and inputs, contributor
identities, Metrics/State/Report evidence, six exposure periods, benchmarks, goals,
Gym references, raw observations and notes. Historical record bytes and the backup
SHA-256 remain unchanged (${backupHash}). No historical metadata was added.
The existing frozen assertions were not edited or weakened; the final verification
also compares every canonical output with E.2.2a and the literal export with the
actual approved Git baseline formatter. The older raw E.2.2a audit text predates the
already accepted -29-character legend correction documented in its preserved report.
That exact historical delta is independently verified; this slice's byte delta is 0.
Older artifacts remain untouched. Current frozen bare report: 76615 characters.

10. Regression and production isolation results
${testLines}
Two existing opt-in private compact-production UI cases were skipped; the complete
private frozen audit ran separately and passed in both browsers.
TypeScript: 230 existing diagnostics; exact normalized multiset, zero introduced or
removed. Production build with VITE_E2E=1 passed; isolated capability markers absent.
Actual production browser checks reject URL/local storage/preference activation.
Ordinary development tests reject explicit isolated operations and direct import/PR
access as well as preference/query activation. Capability source is unchanged:
DEV === true AND VITE_E2E === '1'. Whitespace checks pass.

Baseline failures: existing 230 TypeScript diagnostics. The WebKit mixed Gym/V2
analytical test still exceeds its unchanged 30-second budget; the original baseline
test source reproduces the same page.evaluate timeout against byte-identical canonical
modules without loading this slice's presentation modules. No timeout was extended.
Prior historical WebKit consumer preparation timeout remains a historical finding.
Intermittent failures: initial WebKit historical RIR fill and forced completion tap;
unchanged targeted reruns passed. One Chromium V1 import timeout passed unchanged on
rerun. The new WebKit viewport test sampled before resize settled and now polls the
same width assertion using the existing default assertion timeout. Initial ordinary
cold imports timed out before the unchanged final run. New unresolved product failures:
none. The baseline analytical timeout remains an explicitly reported verification limit.
Runner/setup findings: initial ordinary-server reuse, outdated new-test selectors,
shared output-directory contention, Windows managed-server teardown, direct CLI PATH,
and the initial audit timezone/comparison-mode mismatch are recorded separately in
the machine summary. No test timeout was increased and no frozen assertion changed.

11. Remaining limitations
Known execution cohorts cannot receive ordinary trackPrs awards because the registry
cannot preserve separate cohorts. Assisted and unsupported metric checks remain
unavailable under existing policy. Missing/source-limited historical records still
need separate reconciliation; this slice only explains the canonical decision.
Transient check context intentionally disappears on reload. Existing 320px general
Gym overflow remains. Full historical physical iPhone handoff acceptance is outstanding.
The separate Strength Signal confidence/longitudinal comparability initiative remains
deferred. The current acceptance ledger supersedes historical acceptance statuses
without editing earlier implementation reports.

12. Recommended physical iPhone acceptance checklist
[ ] In the isolated build, change a future default after completing ordinary and
    technique sets; verify recorded evidence/defaults/overrides remain distinguishable.
[ ] Inspect pending overrides, legacy practice/control rows and historical corrections;
    verify native pickers, focus return, scrolling and touch targets at narrow widths.
[ ] Finish the 90×4 load-only probe; verify only Load is awarded, then inspect checks.
[ ] Inspect source-limited, known-cohort, assisted, productive-technique and practice
    completion details; expected exclusions should feel neutral.
[ ] Reload/direct-open completion; verify saved awards without reconstructed checks.
[ ] Exercise failed finish/retry and repeated finish in a disposable fixture.
[ ] Open Strength/Performance help and Gym reference limitations; distinguish current,
    historical, stale, unknown-equivalence and different-cohort evidence.
[ ] Inspect V2 return help, copy the complete handoff and verify it excludes UI help;
    saved instructions/public V1 guidance remain unchanged. Do not paste V2 into V1.
[ ] Complete outstanding full historical native iPhone paste/submit/consumer acceptance
    without treating browser emulation or prior representative acceptance as a substitute.

13. Remaining E.2.3.2 scope
Dedicated isolated V2 identity binding and preview/import presentation remains future
work. This slice adds no binding UI, public V2 import interface, E.3 activation, new PR
categories/semantics, reconciliation/recomputation, migrations, comprehensive PR audit,
persistent qualitative coaching context, Daily/Complete Handoff architecture, taxonomy
reconciliation or unrelated roadmap implementation. Stop after local review delivery.

Reproduction and artifacts
Start separate servers explicitly: VITE_E2E=1 development on 5185; ordinary VITE_E2E=0
on 5187; production preview on 5184 after a production build with VITE_E2E=1. Use
playwright.e23.config.ts, IRONFORGE_E23_ORDINARY=1 for negative ordinary tests, unique
--output directories and PLAYWRIGHT_JSON_OUTPUT_NAME for JSON reports. Run
node scripts/prepare-i7e23-baseline.mjs before literal export tests. Frozen audit uses
IRONFORGE_I7E21A_AUDIT=1 (existing encoding-aware comparison assertions), the explicit
E23 private directory, and America/New_York, followed by this script's exact E.2.2a
canonical-field and actual-Git-baseline literal comparison. Never extend timeouts. Generate this report with
node scripts/report-i7e23-verification.mjs after the named reports are complete.
14. Focused scoring-status correction (2026-12-04)
Compatibility no longer implies that a metric was scored. The existing PR kernel
reports transient evaluated/unscored/unavailable outcomes from its actual candidate
selection branches. Presentation prioritizes persisted committed hits, then renders
"Checked; no improvement", "Not scored" or "Check unavailable" from that outcome.
No scoring rules are duplicated in UI code. No durable field or configuration changed.

100×21: e1RM is compatible but Not scored, never Checked; no improvement. Its existing
112 e1RM record is preserved. Zero-valued first-record semantics are unchanged: load
and volume may be committed while e1RM is Not scored. A mixed capped/scored session
correctly reports evaluated e1RM without improvement. The 90×4 probe still awards
only Load and retains stored volume 960 and e1RM 112.

Focused Chromium/WebKit: 44 passing cases plus two mixed-fixture failures; both exact
failed cases pass in the final six-case scoring run after supplying required RIR 2.
Canonical previews match the actual Git baseline exactly after excluding only the
new metadata. Negative ordinary isolation: 6 passed. Production isolation: 2 passed.
Fresh literal export/handoff: 2 passed, byte delta 0. Fresh frozen audits: 2 passed;
entire JSON outputs equal the previous E.2.3.1 outputs in both engines. All 223 PRs,
52 Strength values/inputs, historical records and six exposure periods remain exact.
Fresh production build with VITE_E2E=1 passes. TypeScript remains exactly the same
230 normalized baseline diagnostics. Whitespace checks pass; no timeouts or frozen
assertions changed. No new product blocker remains.

Initial setup failures are distinct from product regressions: the baseline helper
needed dynamic-import path rewriting; artifact writes inside the workspace caused
Vite reloads. Final runs use private output directories. The mixed fixture correction
is recorded separately from the earlier intermittent failures. Prior reports remain
preserved. Existing baseline WebKit 30-second analytical timeout remains a verification
exception; it was already reproduced on the original baseline and was not rerun here.

New mobile screenshots: correction-rep-cap-{320,390}-iphone.png, zero-first and mixed
390px screenshots under docs/verification/i7e23. All new probe variants fit 320px and
390px in Chromium and automated iPhone WebKit; existing general Gym overflow remains.
Physical acceptance: in a disposable isolated environment finish 100×21, inspect PR
check details and verify Estimated 1RM: Not scored, with no e1RM award. Repeat 90×4
to verify only Load is awarded. Production remains capability-disabled; these isolated
fixtures require the development environment, not production. Physical presentation
and historical iPhone acceptance remain outstanding, separate from automated WebKit.

Machine summary: docs/verification/i7e23-summary.json. Raw test reports, traces and
build/TypeScript logs: coverage/i7e23*. Private evidence: ${privateDir}.
`;
fs.writeFileSync('docs/technique-existing-screen-presentation.txt', doc);
console.log(JSON.stringify({ tests: Object.fromEntries(Object.entries(tests).map(([k, v]) => [k, { passed: v.expected, failedInitially: v.unexpected }])), typeScript: summary.typeScript, frozen, copiedExportByteDelta: 0, completeHandoffByteDelta: 0, screenshots: screenshots.length }));
