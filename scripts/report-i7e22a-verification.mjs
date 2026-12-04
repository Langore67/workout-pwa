import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import ts from 'typescript';

const dir = process.env.IRONFORGE_I7E22_DIRECTORY ?? path.join(os.tmpdir(), 'ironforge-i7e22a-review');
const prior = path.join(os.tmpdir(), 'ironforge-i7e22-review');
const read = p => fs.readFileSync(p, 'utf8'), json = p => JSON.parse(read(p));
const codec = json(path.join(dir, 'codec-verification.json'));
function load(file) {
  const m = { exports: {} };
  new Function('require', 'module', 'exports', ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(id => {
    if (id.includes('isolatedStructuredTrainingCapability')) return { V2_ISOLATED_IMPORT_ENABLED: true };
    if (id.includes('ironForgeFormattingHelp')) return { IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS: '' };
    throw Error(id);
  }, m, m.exports);
  return m.exports;
}
const oldFormat = load(path.join(dir, 'formatter-before.ts')).formatStructuredTrainingEvidence;
const newFormat = load('src/lib/coachReport/formatStructuredTrainingEvidence.ts').formatStructuredTrainingEvidence;
const decode = load('tests/helpers/decodeStructuredTrainingEvidence.ts').decodeStructuredTrainingEvidence;
const instructions = load('src/domain/coaching/isolatedWorkoutReturnInstructions.ts').getGymCoachReturnInstructions();
const oldInstructions = json(path.join(prior, 'verified-instructions-chromium.json')).instructions;
assert.equal(instructions.length, codec.instructions.after.characters);
const size = text => ({ characters: text.length, bytesUtf8: Buffer.byteLength(text), estimatedTokens: Math.ceil(text.length / 4) });
const handoffs = [];
for (const name of ['diagnostic', 'representative', 'historical']) {
  const source = name === 'diagnostic' ? json(path.join(dir, 'roundtrip-chromium.json')) : json(path.join(dir, `consumer-${name}-evidence-chromium.json`));
  const evidence = source.metrics.structuredTrainingEvidence, observations = source.report.recentSessionObservations;
  const block = newFormat(evidence, observations).join('\n');
  const file = path.join(dir, `consumer-${name}-chromium.txt`);
  let after = read(file);
  // Rewrap only the instruction footer after the final wording clarification.
  // All preceding DB-generated context, saved protocol and raw text stay literal.
  const instructionAt = after.lastIndexOf('ISOLATED IF WORKOUT VERSION 2 RETURN CONTRACT (DEV/E2E only)');
  assert(instructionAt > 0); after = after.slice(0, instructionAt) + instructions + '\n';
  assert(after.includes(block)); assert.deepEqual(decode(after), evidence);
  assert.equal(after.split('COACH CONTEXT\n').length - 1, 1);
  const before = after.replace(block, oldFormat(evidence, observations).join('\n')).replace(instructions, oldInstructions);
  assert.deepEqual(decode(before), evidence);
  fs.writeFileSync(file, after);
  fs.writeFileSync(path.join(dir, `consumer-${name}-before-chromium.txt`), before);
  handoffs.push({ name, rows: evidence.rows.length, file, before: size(before), after: size(after), savings: before.length - after.length, percent: 100 * (before.length - after.length) / before.length, source: name === 'historical' ? 'Actual full production backup restored in disposable DB plus 18 explicit synthetic light probe sets; all historical records preserved.' : 'Actual persisted synthetic fixture through canonical Metrics/State/Report/Handoff.', currentInstructionFooter: true, independentReconstructionExact: true });
}
const tests = {};
for (const [name, suffix] of Object.entries({ focused: 'focused-final', sizes: 'sizes-final', gates: 'gates', production: 'production', importPR: 'import-pr', keypadRetry: 'keypad-retry', exportRegressions: 'export-regressions', frozen: 'frozen', consumer: 'compact-supported', consumerBaseline: 'consumer-baseline', codecFinal: 'codec-final', contractFinal: 'contract-final', currentRoundtrip: 'focused-current' })) {
  const r = json(`coverage/i7e22a-${suffix}-tests.json`), failures = [];
  const walk = suites => { for (const suite of suites) { for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) if (test.status === 'unexpected') failures.push({ title: spec.title, project: test.projectName, errors: test.results.flatMap(result => result.errors ?? []) }); walk(suite.suites ?? []); } };
  walk(r.suites); tests[name] = { ...r.stats, failures };
  if (!['importPR', 'consumer', 'consumerBaseline'].includes(name)) { assert.equal(r.stats.unexpected, 0, name); assert.equal(r.stats.flaky, 0, name); }
}
assert.equal(tests.importPR.expected, 47); assert.equal(tests.importPR.unexpected, 1); assert.equal(tests.keypadRetry.expected, 1);
for (const name of ['consumer', 'consumerBaseline']) {
  assert.equal(tests[name].unexpected, 1, name);
  assert.equal(tests[name].failures[0].project, 'iphone');
  assert(tests[name].failures[0].title.includes('complete historical'));
  assert(tests[name].failures[0].errors.some(e => e.message.includes('180000ms')));
}
const frozen = {};
for (const engine of ['chromium', 'iphone']) {
  const before = json(path.join(prior, `after-${engine}.json`)), after = json(path.join(dir, `after-${engine}.json`));
  assert.deepEqual(after, before, `${engine} entire frozen audit JSON`);
  assert(after.recordsUnchanged); assert.equal(after.prRecords.length, 223);
  assert.equal(after.protectedEvidence.text.length, 76644);
  frozen[engine] = { entireAuditExactToE22: true, recordsUnchanged: true, historicalPRs: 223, internalExposureWindows: 6, strengthHistoryWeeks: 52, newHistoricalMetadata: 0 };
}
const decodeLog = p => { const b = fs.readFileSync(p); return b[0] === 255 ? b.toString('utf16le').slice(1) : b.toString('utf8'); };
const diagnostics = s => s.replace(/\r/g, '').split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(r => /^src\//.test(r)).map(r => r.replace(/\(\d+,\d+\)(?=: error TS)/, '').replace(/\s+/g, ' ').trim()).sort();
const baselineDiagnostics = diagnostics(decodeLog('coverage/i7e22-typescript-final.txt')), currentDiagnostics = diagnostics(decodeLog('coverage/i7e22a-typescript-final.txt'));
assert.deepEqual(currentDiagnostics, baselineDiagnostics); assert.equal(currentDiagnostics.length, 230);
const typeScript = { baseline: 230, current: 230, normalizedDiagnosticMultisetExact: true, introduced: [], removed: [] };
fs.writeFileSync(path.join(dir, 'typescript-comparison.json'), JSON.stringify(typeScript, null, 2));
const unchanged = ['src/db.ts', 'src/dbBackup.ts', 'src/prs.ts', 'src/finalizeSession.ts', 'src/domain/sets/canonicalPerformedTrainingContext.ts', 'src/domain/sets/persistedTrainingIntent.ts', 'src/domain/sets/trainingIntentRepository.ts', 'src/domain/sets/techniqueTrainingContract.ts', 'src/domain/sets/personalRecordEligibility.ts', 'src/domain/strength/strengthSignalIntentEligibility.ts', 'src/domain/strength/comparableTrainingContext.ts', 'src/domain/training/trainingExposureContext.ts', 'src/domain/training/trainingExposureEvidence.ts', 'src/domain/training/trainingExposureComparisons.ts', 'src/lib/coachReport/dailyTrainingExposure.ts', 'src/lib/coachReport/compactExposureTables.ts', 'src/domain/coaching/recentSessionNotes.ts', 'src/domain/coaching/aiCoachingProtocol.ts', 'src/domain/coaching/gymCoachHandoff.ts', 'src/domain/import/ironForgeFormattingHelp.ts', 'src/lib/clipboard/copyTextToClipboard.ts', 'src/pages/GymPage.tsx', 'src/pages/PasteWorkoutPage.tsx'];
for (const file of unchanged) assert.equal(read(file).replace(/\r\n/g, '\n'), execFileSync('git', ['show', `31fc14c:${file}`], { encoding: 'utf8' }).replace(/\r\n/g, '\n'), file);
const backup = 'C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
const hash = createHash('sha256').update(fs.readFileSync(backup)).digest('hex').toUpperCase();
assert.equal(hash, '2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
const whitespace = spawnSync('git', ['diff', '--check'], { encoding: 'utf8' }); assert.equal(whitespace.status, 0);
for (const file of execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean)) assert.equal(spawnSync('git', ['diff', '--no-index', '--check', '--', 'NUL', file], { encoding: 'utf8' }).stdout.trim(), '', file);
const artifacts = fs.readdirSync('dist/assets').filter(f => f.endsWith('.js'));
assert(!artifacts.some(f => read(`dist/assets/${f}`).includes('ISOLATED IF WORKOUT VERSION 2 RETURN CONTRACT')));
const marginal = (a, b, side) => (b[side].characters - a[side].characters) / (b.rows - a.rows);
const [week, lookback] = [codec.scenarios.find(s => s.name === 'week'), codec.scenarios.find(s => s.name === 'lookback')];
const summary = { slice: 'I.7.E.2.2a', baseline: { branch: 'feature/coach-export-tightening', commit: '31fc14c', existingE22Uncommitted: true, treeCleanAtStart: false, preservedE22SourceCopies: ['formatter-before.ts', 'instructions-before.ts', 'decoder-before.ts'], backupHashBefore: hash, backupHashAfter: hash }, architecture: { factualContract: 'structured_training_v1 unchanged', encoding: 'structured_compact_2', pipeline: 'Existing Metrics -> State -> Report -> Handoff unchanged', dictionaries: 'Exact values, named self-contained ordered schemas, Map lookup, deterministic first encounter', scope: 'Unchanged exact five current/previous window union; six internal windows retained', equalityReferences: 'Only after exact equality to the same observation completion timestamp; otherwise retain literal value', observationsRemainDistinct: true }, codec, marginalCharactersPerAdditionalObservation: { range: '90 to 2322 rows, including growing session/occurrence dictionaries', before: marginal(week, lookback, 'before'), after: marginal(week, lookback, 'after') }, handoffs, tests, frozen, typeScript, sourceInvariance: unchanged, build: { passed: true, withViteE2E1: true, isolatedInstructionMarkerAbsent: true, actualProductionBrowserTestsPassed: true, log: 'coverage/i7e22a-build-final.txt' }, whitespacePassed: true, consumerAcceptance: { existingCompactExposure: 'User reports successful actual production Gym Coach interpretation of representative compact exposure references, classification inheritance, comparisons and missing/zero distinctions.', actualStructuredEvidence: 'Outstanding', actualV2Return: 'Outstanding', physicalIphonePasteSubmit: 'Outstanding; browser emulation does not establish native composer capacity', productionActivation: 'Disabled; E.3 approval still required' }, verificationFindings: { intermittentKeypad: 'One initial Chromium completion-poll timeout; unchanged isolated rerun passed. No Gym/finalization source or timeout changed.', historicalConsumerWebKit: '180-second full-history consumer preparation exceeded its budget; compare preserved pre-optimization E.2.2 modules in the same fixture. This is separate from successful complete frozen WebKit audit and successful representative/large-codec WebKit checks.', noTimeoutsExtended: true, initialCustomLoader: 'Replaced with supported restore API; dataset fixtures now have separate browser contexts to avoid module-cache contamination.', knownSkipped: 'Two existing opt-in private compact-production regression cases; full private frozen audit ran separately.' }, limitations: ['Output remains linear in observations and unique factual values; no record or character cap.', 'The full modeled structured section still exceeds 390000 characters; mobile capacity cannot be guaranteed.', 'Small diagnostic fixtures pay a larger explicit schema legend; full-history canonical preparation performance is not redesigned here.', 'Known-cohort/assisted awards and duration/distance PR categories remain unsupported.'], privateArtifacts: dir, committed: false, merged: false, pushed: false, deployed: false, productionActivated: false };
fs.writeFileSync('docs/verification/i7e22a-summary.json', JSON.stringify(summary, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
const table = codec.scenarios.map(s => `${s.name}: ${s.before.characters} -> ${s.after.characters}; saved ${s.savings} (${s.percent.toFixed(2)}%); ${s.status}`).join('\n');
const excerpts = read(path.join(dir, 'codec-seven-after.txt')).split('\n').filter(l => /^(CX1|EL1|FC1|SO1) =/.test(l) || l.startsWith('|"ordinary"')).join('\n');
const doc = `IronForge I.7.E.2.2a — Lossless Structured Evidence Optimization

Implementation and baseline
Branch feature/coach-export-tightening, committed baseline31fc14c plus preserved,
uncommitted E.2.2 implementation. The initial tree was intentionally not clean.
No commit, merge, push, deploy or production activation. E.2.3 is not implemented.
Only the E.2.2 wire formatter and isolated V2 instruction wording change in product
source. Canonical factual adapter, Metrics/State/Report flow, eligibility consumers,
PR kernel/transactions, schema, restore, raw notes and saved coaching protocol stay
unchanged. Production still selects V1 and emits no structured extension.

Files for this slice
src/lib/coachReport/formatStructuredTrainingEvidence.ts
src/domain/coaching/isolatedWorkoutReturnInstructions.ts
tests/helpers/decodeStructuredTrainingEvidence.ts
tests/structured-coach-compact.spec.ts (new)
tests/structured-coach-handoff.spec.ts (SN tuple assertion; artifact destination)
tests/structured-coach-export-size.spec.ts (artifact destination only)
tests/structured-coach-production-build.spec.ts (artifact destination only)
tests/structured-personal-records-production.spec.ts (artifact destination only)
scripts/verify-i7e22a-codec.mjs (new)
scripts/report-i7e22a-verification.mjs (new)
docs/coach-export-compact-format-reference.txt
docs/technique-coach-handoff-optimization.txt (this report)
docs/verification/i7e22a-summary.json
Other uncommitted E.2.2 files predate this slice and are preserved.

Architecture and factual preservation
The same structured_training_v1 object is serialized with an explicit
encoding=structured_compact_2 declaration. Named ordered schemas live in every
nonempty export. Stable context, eligibility, reason, execution and frozen snapshot
components share exact-value references. Event identities and timestamps no longer
fragment the context dictionary. Occurrences remain individually referenced;
capture time, operation, source creation time, set identity and overrides survive.
Only equal event/capture times may explicitly reference that row's completion time;
otherwise the exact literal is stored, including zero/null. No current default is
substituted for a snapshot. Missing measurement/override properties are preserved
through explicit present-field schemas or literal designation objects. Invalid
snapshot shapes and diagnostics are not repaired. Value sharing never merges rows
or the independent eligibility roles. Map lookups replace array indexOf searches;
note lookup also preserves the original first matching source identity.

Measurements (section totals, not handoff increments)
${table}
Nonempty section insertion adds one separator newline. Empty output costs zero.
The explicit fixed schema/legend is ${codec.scenarios[1].fixedSchemaAndLegendCharacters} characters, versus2477 previously;
this readable self-contained definition cost is deliberately retained. The modeled
week and full lookback each have3 CX context and3 EL eligibility definitions,
versus90 and2322 combined SC definitions. Both have6 FC frozen-context and6 SO
snapshot-operation definitions; occurrences grow30 ->774, preserving identity.
The modeled week/full lookback share1 EX execution definition and6 reason lists.
Long-run marginal growth over90 ->2322 rows: ${summary.marginalCharactersPerAdditionalObservation.before.toFixed(2)} ->
${summary.marginalCharactersPerAdditionalObservation.after.toFixed(2)} chars/observation, including session/occurrence growth.
The six-row and seven-row figures are measured fixtures; 18/90/2322-row figures
use the acceptance review's identical modeled assumptions, not inferred user history.
Their source facts reconstruct exactly before and after, without source mutation.
Runtime medians (7 warmed runs), UTF-8 sizes, references and rough token estimates
are in codec-verification.json. Small fixtures may cost more CPU due to explicit
dictionary reconstruction; runtime measurements are local, not device guarantees.
No suitable model tokenizer is installed. ceil(chars/4) is an estimate only.

V2 instructions
${codec.instructions.before.characters} -> ${codec.instructions.after.characters} chars, saving${codec.instructions.savings}. Public V1 remains896
chars and is not changed. The complete isolated contract retains factual authority,
no inference, fields, explicit bindings, per-exercise defaults, prospective
directives, prefixes/overrides, all measurement families/units, snapshots, PR and
comparison limitations, atomic preview/import behavior and duplicate refusal.
Both complete examples remain validated by the actual parser and explicit bindings.
Saved user instructions are not used to fill missing contract obligations.

Complete consumer artifacts (UTF-8, final newline included)
${handoffs.map(h => `${h.name}: ${h.before.characters} -> ${h.after.characters} characters; ${h.file}`).join('\n')}
Before variants sit beside each file as consumer-NAME-before-chromium.txt. Both
versions reconstruct to the same actual persisted canonical evidence. The historical
fixture contains all restored production history plus18 explicitly synthetic light
0lb/1rep probe sets, chosen to leave all223 historical PRs untouched. It is a
real historical dataset, not a claim that those probe sets are the user's workout.
The representative fixture uses18 synthetic working sets across6 explicitly bound
existing tracks, with ordinary, productive technique, practice/control and notes.
Diagnostic fixture uses its preserved test customization; the other two preserve
the backup's saved coaching instructions. Do not treat synthetic work as real history.

Representative literal optimized excerpt
${excerpts}
MF supplies present measurement names; CX and EL name independent decisions;
EV1's omitted time equals this row completion. OC1 is its source occurrence and
SO1 its operation/frozen context; omitted capture time has the same explicit rule.
The export contains all these definitions and raw-note entry references itself.

Verification and limitations
Exact independent reconstruction covers all scenarios plus19 adversarial cases:
absent/null/zero measurements, missing RIR, absent/null/explicit overrides, invalid
snapshot designation, null context, different identities with equal measurements,
distinct capture/operation/event facts, ordered duplicate reasons, Unicode/pipes
and multiline values. Determinism and source immutability are asserted.
${Object.entries(tests).map(([name,r]) => `${name}: ${r.expected} passed, ${r.unexpected} unexpected, ${r.skipped} skipped, ${r.flaky} runner-flaky.`).join('\n')}
The initial Chromium keypad timeout passed unchanged on isolated rerun; it is not
reported as a clean initial run. The full-history WebKit consumer preparation
limitation and preserved-E.2.2 comparison are recorded separately in summary JSON.
No timeouts or analytical assertions are weakened to conceal it. The full frozen
audit passes in both engines and its ENTIRE JSON equals the immediate E.2.2 audit,
including every restored record,223 PRs,52 Strength Signal values and inputs,
contributors, six internal exposure windows, benchmarks/goals/Gym references,
raw observations and complete Metrics/State/Report evidence. The frozen bare export
stays76644; copied export76670. Only isolated return-contract length changes the
legacy frozen handoff (original isolated84457 -> ${84457 - codec.instructions.savings}).
Backup SHA-256 before/after ${hash}.
Production build passed with VITE_E2E=1; compiled isolated instruction marker absent;
actual Chromium/WebKit production and URL/storage bypass tests passed. The exact
normalized TypeScript diagnostic multiset remains230; no introduced/removed errors.
Git whitespace checks pass. No unrelated exhaustive suite or formula remediation.

Actual consumer acceptance — still required
The user reports actual Gym Coach interpretation of representative production
compact Training Exposure references/inheritance/comparisons/missing-vs-zero.
That does not establish acceptance of this structured codec or V2 return contract.
Copy complete files directly (no attachment or multipart workflow):
${handoffs.map(h => `Get-Content -LiteralPath '${h.file}' -Raw -Encoding UTF8 | Set-Clipboard`).join('\n')}
Encoding UTF8 is required to preserve Unicode on Windows PowerShell. Submit each
complete handoff manually to the real Gym Coach, identifying the added probe as
synthetic. Do not automate ChatGPT or import a directly Gym-logged workout twice.

Manual generation in the isolated app
In PowerShell at repository root:
$env:VITE_E2E='1'
npm run dev -- --host 127.0.0.1 --port 5192 --strictPort
Open
http://127.0.0.1:5192 in a disposable browser profile. Restore only that test DB via
/export -> Restore DB if historical context is needed. Use existing tracks, record
a new explicitly synthetic session, select Exercise objective and Set intent and
exceptions before completion, then Finish Session. In Start -> Gym Coach Handoff
-> Advanced / Preview verify the structured_compact_2 declaration and isolated V2
contract, then Copy Gym Coach Handoff. Saved instructions remain intact. UI alone
does not author all invalid/cohort diagnostic fixture cases; use the supplied full
diagnostic artifact for those. Public Paste Workout stays V1; actual returned V2
text must be checked with the isolated parser/explicit binding harness first.
Automated reproduction: set IRONFORGE_I7E22_DIRECTORY to the private directory,
run node scripts/verify-i7e22a-codec.mjs, then npx playwright test
tests/structured-coach-handoff.spec.ts tests/structured-coach-compact.spec.ts
--config=playwright.technique-pr.config.ts --workers=1 (run handoff fixture first).
Frozen manual examples use2026-11-27; current-date manual exports naturally differ.

Actual consumer checklist
[ ] Resolve references and named schemas without external tools or guessing.
[ ] Separate stored measurements, effective objective, source provenance and gates.
[ ] Ordinary productive work may qualify; productive technique can supply exposure
    without ordinary strength/PR eligibility; practice/control remains distinct.
[ ] Preserve unspecified/invalid states and missing-versus-zero distinctions.
[ ] Respect canonical identity and known/unknown/same/different cohort comparisons;
    unknown equivalence remains unverified, not proof of execution quality.
[ ] Distinguish PR candidate/cohort checks from source reconciliation and awards;
    retain assisted/known-cohort/duration/distance limitations.
[ ] Use frozen completed snapshots/overrides despite later default changes.
[ ] Return only separately confirmed completed facts in parser-compatible V2;
    request explicit existing exerciseId/trackId binding per exerciseIndex.
[ ] Do not infer cohort ownership, historical intent or identity from names/notes.
[ ] Refuse duplicate re-import of work already logged in Gym.
[ ] Validate actual returned text through the parser and explicit bindings before
    any isolated import; deterministic fixture returns are not actual model proof.

Physical iPhone paste-and-submit
Use Safari on the actual phone with a reachable private isolated development URL
(if needed start the same DEV/E2E server with --host 0.0.0.0 --port 5192;
use the PC's private LAN IP, not phone localhost). Its origin/test DB
is separate from production. Prepare test data there and use the existing Start
copy action; confirm complete preview/copy and record the actual handoff size.
Paste into native ChatGPT Gym Coach and submit; verify the final contract/example
and closing example code fence arrive. Report clipboard failure, paste truncation,
composer refusal and model misinterpretation separately. Browser emulation and
desktop clipboard capture establish none of these physical outcomes. No attachment,
download or multipart handoff is substituted. Historical backup restore is only
disposable-test setup, not a new daily coaching transfer workflow.

Readiness and stop gate
Ready for actual structured-evidence/V2 consumer acceptance, subject to the stated
WebKit full-history preparation limitation; physical iPhone acceptance remains open.
The full modeled lossless section still exceeds390k characters. More unique facts
still require linear output; further scope reduction is not authorized. E.2.3 may
address broader presentation after contract feedback; E.3 activation and Q.2 PR
dependencies remain separate approvals. No E.2.3 work or production activation.
`;
fs.writeFileSync('docs/technique-coach-handoff-optimization.txt', doc);
console.log(JSON.stringify({ handoffs, typeScript, frozen, tests: Object.fromEntries(Object.entries(tests).map(([k,v])=>[k,{passed:v.expected,unexpected:v.unexpected}])) }, null, 2));
