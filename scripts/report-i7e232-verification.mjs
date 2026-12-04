import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const baseline = '2b485091079834956edfc73090be677ab37ef88e';
const dir = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e232-review';
const previous = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e23-correction-review';
const read = path => { const b = fs.readFileSync(path); return b.toString(b[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''); };
const json = path => JSON.parse(read(path));
const hash = path => createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git(['rev-parse', 'HEAD']), baseline);
assert.equal(git(['branch', '--show-current']), 'feature/i7-e232-v2-import');
const tests = {}, latest = new Map();
for (const name of ['ui-final', 'ui-acceptance', 'final-presentation', 'execution-final', 'binding-labels-final', 'domain', 'measurement', 'ordinary', 'production', 'frozen']) {
  const source = `${dir}/${name}-tests.json`, r = json(source), outcomes = [];
  const walk = suites => { for (const s of suites ?? []) {
    for (const spec of s.specs ?? []) for (const t of spec.tests ?? []) {
      const environment = ['ordinary', 'production'].includes(name) ? name : 'isolated';
      const row = { title: spec.title, file: spec.file, project: t.projectName, environment, status: t.status };
      outcomes.push(row); latest.set(JSON.stringify([spec.file, spec.title, t.projectName, environment]), row);
    }
    walk(s.suites);
  } };
  walk(r.suites);
  assert.equal(r.errors.length, 0, name); assert.equal(r.stats.flaky, 0, name);
  if (!['ui-final', 'ui-acceptance', 'final-presentation'].includes(name)) assert.equal(r.stats.unexpected, 0, name);
  fs.copyFileSync(source, `coverage/i7e232-${name}-tests.json`);
  tests[name] = { source: `coverage/i7e232-${name}-tests.json`, ...r.stats, outcomes };
}
assert([...latest.values()].every(r => r.status === 'expected'));
const uiCases = [...latest.values()].filter(r => r.file.endsWith('v2-import-presentation.spec.ts'));
assert.equal(uiCases.length, 16);
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const path = `${dir}/after-${engine}.json`, result = json(path);
  assert.deepEqual(result, json(`${previous}/after-${engine}.json`));
  assert.equal(result.prRecords.length, 223); assert.equal(result.protectedEvidence.trend.length, 52);
  assert.equal(result.historicalSetCount, 5608); assert(result.recordsUnchanged);
  frozen[engine] = { entireAuditExactToAcceptedE231: true, auditSha256: hash(path), historicalPRs: 223, strengthValuesAndInputs: 52, historicalSets: 5608, exposurePeriods: 6, recordsUnchanged: true };
}
const literals = {};
for (const engine of ['chromium', 'iphone']) {
  const value = json(`${dir}/literal-${engine}.json`);
  assert(value.savedUnchanged);
  for (const row of value.rows) {
    assert(row.exportExact && row.reportExact && row.handoffExact && row.savedLiteral && row.excludedHelp);
    assert.deepEqual(row.exportBefore, row.exportAfter); assert.deepEqual(row.handoffBefore, row.handoffAfter);
  }
  literals[engine] = { savedInstructionsUnchanged: true, rows: value.rows };
}
const sourceChanges = git(['diff', '--name-only', '--', 'src']).split('\n').filter(Boolean);
assert.deepEqual(sourceChanges.sort(), ['src/App.tsx', 'src/components/AICoachingPromptCard.tsx']);
// All existing canonical/import/scoring/transaction/export modules remain untouched.
const protectedFiles = ['src/domain/import/isolatedStructuredTrainingCapability.ts', 'src/domain/import/ifWorkoutV2.ts', 'src/domain/import/ifWorkoutV2Measurements.ts', 'src/prs.ts', 'src/finalizeSession.ts', 'src/db.ts', 'src/pages/PasteWorkoutPage.tsx', 'src/pages/SessionCompletePage.tsx', 'src/domain/coaching/completionPresentation.ts', 'src/domain/coaching/gymCoachHandoff.ts', 'src/domain/coaching/aiCoachingProtocol.ts', 'src/domain/coaching/isolatedWorkoutReturnInstructions.ts', 'src/lib/coachExport/formatCoachExportText.ts', 'src/lib/coachReport/formatCoachReportText.ts', 'tests/structured-personal-records-production.spec.ts', 'playwright.config.ts', 'playwright.e23.config.ts'];
for (const file of protectedFiles) assert.equal(read(file).replace(/\r/g, ''), execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' }).replace(/\r/g, ''), file);
const diagnostics = text => text.replace(/\r/g, '').split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(r => /^src\//.test(r)).map(r => r.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const current = diagnostics(read('coverage/i7e232-typescript.txt')), prior = diagnostics(read('coverage/i7e23-correction-typescript.txt'));
assert.equal(prior.length, 230); assert.deepEqual(current, prior);
assert(read('coverage/i7e232-build.txt').includes('files generated'));
const bundle = fs.readdirSync('dist/assets').filter(f => f.endsWith('.js')).map(f => read(`dist/assets/${f}`)).join('\n');
for (const marker of ['Import isolated V2 workout', 'Import isolated V2 return', 'ISOLATED IF WORKOUT VERSION 2 RETURN CONTRACT']) assert(!bundle.includes(marker), marker);
const screenshots = [];
fs.mkdirSync('docs/verification/i7e232', { recursive: true });
for (const engine of ['chromium', 'iphone']) for (const name of ['preview-320', 'preview-390', 'load-only-390', 'capped-390', 'rollback', 'execution-reference']) {
  const path = `docs/verification/i7e232/${name}-${engine}.png`;
  fs.copyFileSync(`${dir}/${name}-${engine}.png`, path); screenshots.push(path);
}
const findings = {
  baselineExceptions: ['230 existing TypeScript diagnostics; exact normalized multiset unchanged.', 'The prior E.2.3.1 baseline reproduction of the WebKit mixed Gym/V2 analytical 30-second timeout remains recorded; that unrelated long case was not rerun. Existing general Gym overflow at 320px remains outside this slice.'],
  correctedTestFindings: ['An initial interrupted run used exact implicit-label selectors that included changing control content; role/name locators now address the same native controls.', 'The input-change fixture appended an empty second exercise heading; it now changes a valid set note.', 'The execution/control fixture inherited Technique objective, so the canonical technique reason took priority. An explicit Ordinary override now tests the intended control reason without changing canonical behavior.', 'The measurement/invalidation scenario was split into focused cases; no test timeout was extended.'],
  intermittentFailures: [], newUnresolvedProductFailures: [],
};
const summary = {
  slice: 'I.7.E.2.3.2', baseline: { commit: baseline, acceptedImplementation: '88a514a83da7744b6e05c0431d036f4e7ecd151b', pr: 357, merged: true, acceptedAndMergeTreesIdentical: true, cleanAtStart: true, deployment: 'Cloudflare Pages check on merged main commit: success / Deployed successfully', deploymentId: '2976a99a-8ed7-49ff-97a9-a6bbe75a3e5a', deploymentUrl: 'https://2976a99a.workout-pwa-968.pages.dev', localMainWas: 'eed2da9; left untouched; feature branch created from fetched origin/main' },
  branch: git(['branch', '--show-current']), committed: false, pushed: false, deployed: false, productionActivated: false,
  implementation: { newPage: 'src/pages/IsolatedV2ImportPage.tsx', modifiedExistingProductFiles: sourceChanges, capabilityExpressionUnchanged: true, coreModulesUnchanged: protectedFiles, confirmationInvalidatedOn: ['text changes', 'exercise or track changes', 'catalog changes'], previewWrites: 0, import: 'Existing transactional importer repeats validation; process-memory completion result delivered only after commit; existing Session Complete renders awards and authoritative statuses.' },
  tests, latestDistinctChecks: latest.size, allLatestChecksPassed: true, distinctNewUIWorkflowChecks: uiCases.length,
  frozen, literals, copiedExportByteDelta: 0, completeHandoffByteDelta: 0,
  mobile: { engines: ['Chromium', 'automated iPhone WebKit'], widths: [320, 390], newOverflow: false, clippingAdded: false, newFormSelectAndActionMinimumHeight: 44, physicalIphoneAcceptance: 'Outstanding; browser emulation is separate' },
  typeScript: { baseline: 230, current: current.length, normalizedMultisetExact: true, introduced: [] },
  build: { passed: true, viteE2E: '1', productionIsolatedMarkersAbsent: true, browserIsolationPassed: true },
  findings, screenshots, rawPrivateArtifacts: dir,
};
fs.writeFileSync('docs/verification/i7e232-summary.json', JSON.stringify(summary, null, 2) + '\n');
const sizeLines = literals.chromium.rows.map(row => `${row.name}: export ${row.exportBefore.characters} characters / ${row.exportBefore.bytes} UTF-8 bytes; complete handoff ${row.handoffBefore.characters} characters / ${row.handoffBefore.bytes} UTF-8 bytes; both deltas 0.`).join('\n');
const testLines = Object.entries(tests).map(([name, r]) => `${name}: ${r.expected} passed, ${r.unexpected} initial failures, ${r.skipped} skipped, ${r.flaky} runner-flaky.`).join('\n');
fs.writeFileSync('docs/technique-isolated-v2-import-presentation.txt', `IronForge I.7.E.2.3.2 — Isolated V2 Binding, Preview and Result Presentation

1. Baseline and repository/deployment status
Clean initial working tree on accepted E.2.3.1 commit 88a514a. PR #357 merged to
${baseline}; the merge and accepted implementation trees are identical.
Cloudflare's check for that merged main commit says Deployed successfully, deployment
2976a99a-8ed7-49ff-97a9-a6bbe75a3e5a. No separate GitHub deployment object exists.
Fetched origin/main is the baseline. Local main remains eed2da9, untouched. Created
feature/i7-e232-v2-import from fetched main. No new commit, push, merge, deployment
or capability activation. Earlier implementation reports remain historical records.

2. Implementation and files
New src/pages/IsolatedV2ImportPage.tsx: explicit manual exercise/compatible-track
bindings per occurrence, read-only canonical preview, confirmation and atomic import.
src/App.tsx: capability-gated lazy route /import-workout-v2 and More menu entry.
src/components/AICoachingPromptCard.tsx: contextual link outside copied evidence.
Tests: v2-import-presentation.spec.ts and v2-import-presentation-disabled.spec.ts;
existing presentation-e23 tests update only the newly available help expectation and
reuse the existing artifact-directory environment variable for literal test outputs.
Documentation/verification: this report, current ledger, i7e232-summary.json, synthetic
screenshots, and scripts/report-i7e232-verification.mjs. No configuration changes.

3. Binding, factual preview and exclusions
No name inference, automatic binding, exercise creation, track creation or merging.
Exercise and track choices show their IDs so duplicate display names are distinguishable.
Exercise choice resets track choice. Track options reuse canonical identity and the
existing measurement-binding validator across every set in that occurrence. Final
preview calls the existing previewIfWorkoutV2 and validates all identities, references,
measurements and intent. Changes to text, bindings or catalog invalidate preview and
confirmation; an obsolete asynchronous preview is discarded. Returning an input to
its earlier text does not resurrect the old confirmation.
Preview includes session timing and notes, signed recorded loads, assistance magnitude,
repetitions, duration in seconds, distance in metres, RIR, per-side facts, effective
objective/exposure, known or unknown execution references, notes and raw set lines.
Undefined measurements read Not recorded; zero remains 0. Set/session note whitespace
and Unicode are preserved. Existing parser per-side note annotation remains unchanged;
the original set line is also available. Intent provenance and analytical context use
progressive disclosure. Expected technique/practice/control exclusions are neutral
context, separate from validation alerts. Eligibility is canonical, not recalculated.
Preview makes no writes and does not claim to score PR metrics or predict awards.

4. Transaction and result presentation
The existing importIfWorkoutV2ForIsolatedTest repeats preview inside the original
atomic transaction. It retains rollback, duplicate checks and PR persistence. No
changes to importer, parser, measurement adapter, db schema, scoring or eligibility.
Controls lock during import and an immediate guard rejects repeated activation.
After the importer resolves, its canonical prEvaluation is delivered to the existing
E.2.3.1 transient completion transport, keyed by committed session ID/endedAt, followed
by existing Session Complete navigation. No delivery or success/award view follows
a failed transaction. Failed import clears confirmation; retry requires confirmation.
The 90x4 probe awards only Load, retaining volume 960 and e1RM 112. 100x21 retains
e1RM 112 and shows Not scored for that metric, with no e1RM award. Evaluated metrics
without improvement, unavailable checks and committed hits retain E.2.3.1 semantics.
Reload displays persisted awards without reconstructing transient check history.
Preview does not preflight historical duplicate sessions or compare records; final
import performs its existing duplicate/time-range/record checks transactionally.

5. Verification and reconciliation
${testLines}
All ${latest.size} latest distinct checks pass after exact test-case reconciliation,
including all 16 new UI workflow checks across Chromium and iPhone WebKit. Run totals
overlap; they are not added as independent coverage. Earlier failed test reports are
retained separately. Initial locator, invalid-edit fixture and reason-priority fixture
findings are documented in the machine summary; they required no product-rule changes.
No frozen assertion or timeout was edited. No new unresolved product failure remains.
The prior baseline WebKit mixed Gym/V2 analytical timeout and baseline TypeScript
diagnostics remain exceptions, not newly claimed passing results. That unrelated
30-second analytical case was not rerun; focused mixed-measurement checks ran instead.

6. Historical, analytical and export preservation
Both complete fresh frozen audit JSON outputs equal accepted E.2.3.1 outputs exactly:
all 223 PRs, 52 Strength Signal values and inputs, contributors, Metrics/State/Report,
six exposure periods, benchmarks, goals, references, raw observations and verbatim
notes; 5608 historical sets and stored records remain unchanged. No recomputation,
reconciliation, metadata backfill or durable limitation storage. Canonical source
modules and frozen test source are byte-identical to the accepted baseline.
${sizeLines}
Fresh literal comparisons passed in both engines. Saved coaching instructions,
public V1 instructions, accepted compact-format contract, Coach Export formatters and
handoff builder remain unchanged. The new navigation/help stays outside copied text.

7. Mobile and screenshots
New binding/preview and result workflows fit 320px and 390px in Chromium and automated
iPhone WebKit. No overflow-hiding/clipping rule was added. Existing native controls,
44px new form selects/actions, checkbox label target, focused preview heading and
progressive disclosure are retained. Existing general Gym overflow at 320px remains
outside scope. Automated WebKit is not physical iPhone acceptance.
Synthetic screenshots: docs/verification/i7e232/preview-{320,390}-{chromium,iphone}.png,
load-only-390, capped-390, rollback and execution-reference variants for both engines.
These are new isolated surfaces; earlier E.2.3.1 before/after images remain untouched.

8. Build, TypeScript, isolation and whitespace
Production build with VITE_E2E=1 passes. Isolated route/page/handoff markers are absent
from its JS assets. Four actual production browser checks pass. Six ordinary-server
negative checks pass, including direct URL, storage, preferences and direct importer
calls. The unchanged root expression remains DEV === true AND VITE_E2E === '1'.
Public V1 Paste Workout continues to reject V2; saved instructions remain literal.
TypeScript is exactly the existing normalized 230-diagnostic multiset, with zero new
diagnostics. Existing build chunk/Browserslist warnings remain. Whitespace checks pass.

9. Physical iPhone acceptance procedure (outstanding)
Production:
[ ] Open current production on Safari and the installed PWA. More contains Paste
    Workout but no isolated V2 entry; Gym Coach help contains no isolated import link.
[ ] Direct /import-workout-v2 returns to Start. Query/storage/preferences do not enable
    it. Public V1 help and saved coaching instructions remain unchanged. Verify normal
    V1 paste/preview behavior using a disposable known V1 session if importing.
Isolated development, separate disposable origin/database:
[ ] Use a trusted private-network development server with VITE_E2E=1. For a LAN test:
    PowerShell: $env:VITE_E2E='1'; npm run dev -- --host 0.0.0.0 --port 5185 --strictPort
    Open http://<development-computer-LAN-address>:5185 on the iPhone. This is a local
    development gate, not a production activation. Stop the server after acceptance.
[ ] Prepare disposable catalog exercise/track pairs for Bench Press, Assisted Pull Up,
    Plank (timeSeconds/time) and distance work (metricMode=distance). Preserve a backup;
    do not conduct destructive failure tests against the production database.
[ ] Open More > Import isolated V2 or Gym Coach > About the isolated V2 return > Import
    isolated V2 return. Paste a completed Format Version: 2 block. Verify every heading
    starts unbound, choose each canonical exercise and compatible track explicitly,
    and verify a numeric incompatible track cannot be chosen.
[ ] Include work 0x4 @0, work 95x6, work BW-40x8 @2, work duration 01:30 and work 1km
    under the appropriate headings. Include Technique, practice/control, a real
    exercise-scoped execution cohort, an unknown override and whitespace/Unicode notes.
[ ] Tap Preview. Check 0 versus Not recorded, signed load versus assistance magnitude,
    90 seconds, 1000 metres, RIR, effective intent, exact execution references and notes.
    Expand provenance/context. Expected analytical exclusions should remain neutral.
[ ] Confirm bindings, then edit text or a binding. Preview and confirmation must clear;
    restoring the prior value must not restore confirmation. Preview again and confirm.
[ ] Import once; verify History contains one session with literal measurements/notes.
    Repeat the same text/bindings: duplicate refusal and no additional session or awards.
[ ] With a separate synthetic prior 80x12 record, import 90x4: Load only, volume 960 and
    e1RM 112 retained. In another disposable probe import 100x21: e1RM Not scored, no
    e1RM award. Reload completion: persisted awards remain, transient check details vanish.
[ ] Correct invalid syntax, incompatible identity or execution ownership errors without
    losing source text. For storage rollback/retry use the automated disposable fault
    fixture under remote Safari inspection; do not simulate faults in production.
[ ] Check native picker, keyboard, scrolling, disclosure and focus in portrait and
    landscape; record the device's actual CSS viewport width. Confirm no horizontal
    document overflow. Automated 320px/390px checks remain separate; verify a physical
    320px device only if available, rather than treating emulation as physical evidence.
[ ] Copy a representative handoff and inspect literal instructions/evidence; new help
    and links must be absent. Complete outstanding historical native paste/submit and
    actual Coach acceptance separately from browser emulation and prior representative
    iPhone acceptance. Record device/iOS, Safari/PWA, origin, data fixture and results.

10. Consolidated remaining E.3 activation requirements (not implemented)
Production activation remains NOT AUTHORIZED. The isolated UI does not satisfy E.3.
E.3 must separately approve a precise supported feature/cohort/metric scope, capability
configuration and release/rollback design, with production-mode enforcement reverified.
Explicitly decide acceptance of unknown execution equivalence and per-metric source
limitations. Known cohorts remain non-awarding in the ordinary track registry; assisted
PR directionality remains unsupported; duration/distance do not gain PR categories.
Historical source reconciliation and cohort-aware PR representation remain Q.2 or
other separately approved work, unless a constrained rollout explicitly accepts the
existing limitations. Do not infer that every deferred initiative is required to ship
an explicitly constrained activation, or silently enable its unsupported behavior.
Complete this interface's physical iPhone presentation acceptance and outstanding full
historical handoff acceptance. Prior Gym Coach Consumer Tests 1-4 and representative
physical iPhone handoff acceptance remain passed; they do not substitute for the new UI.
Review E.2.3.2 evidence, resolve blocking findings, obtain explicit production approval,
then follow protected-main PR deployment with verified backup/restore, monitoring and
rollback criteria. No preference/query/storage bypass or new runtime toggle is provided.

11. Remaining limitations and stopping point
Existing strict V2 grammar, existing catalog bindings only, no automatic identities,
no planned-set import, no preview PR prediction, and no durable completion context.
Execution references are recorded identities, not verified execution quality. Existing
source/cohort/assistance restrictions and the deferred Strength Signal confidence and
longitudinal comparability work remain unchanged. Physical acceptance is outstanding.
No migration, new scoring/eligibility rule, analytical engine, historical repair,
production activation or unrelated/post-I.7 initiative. Work stops for local review.

12. Reproduction and artifacts
Use existing playwright.e23.config.ts with explicitly started isolated development
5185 and ordinary development 5187 servers; ordinary tests use IRONFORGE_E23_ORDINARY=1.
Production preview is 5184 after VITE_E2E=1 npm run build. Use private output/screenshot
directories to avoid development-server reloads. Frozen audit retains its existing
IRONFORGE_I7E21A_AUDIT=1 mode, America/New_York timezone and unchanged assertions.
Raw logs: coverage/i7e232-*. Private evidence: ${dir}.
Machine summary: docs/verification/i7e232-summary.json. Generate/recheck this report
with node scripts/report-i7e232-verification.mjs after the recorded runs finish.
`);
assert.equal(spawnSync('git', ['diff', '--check'], { encoding: 'utf8' }).status, 0);
for (const file of git(['ls-files', '--others', '--exclude-standard']).split(/\r?\n/).filter(Boolean)) assert.equal(spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }).stdout.trim(), '', file);
summary.whitespacePassed = true;
fs.writeFileSync('docs/verification/i7e232-summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ latestDistinctChecks: latest.size, newUI: uiCases.length, allLatestPassed: true, frozen, typeScript: summary.typeScript, exportDelta: 0, handoffDelta: 0, screenshots: screenshots.length }));
