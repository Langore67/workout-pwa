import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {inventory,size} from './coach-export-size-inventory.mjs';
const dir='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e22-review';
const prior='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review';
const read=p=>fs.readFileSync(p,'utf8'),json=p=>JSON.parse(read(p));
const hash=value=>createHash('sha256').update(value).digest('hex');
const backup='C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json';
const backupHash=hash(fs.readFileSync(backup)).toUpperCase();
assert.equal(backupHash,'2FD4B08B5A22A58D7A4924A7FBCF74F87E223044B38F84E154632CA813739B39');
const suites=['focused','edge','sizes','gates','production','import-pr','export-regressions','frozen'];
const results=Object.fromEntries(suites.map(name=>{
 const report=json(`coverage/i7e22-${name}-tests.json`);
 assert.equal(report.stats.unexpected,0,name);assert.equal(report.stats.flaky,0,name);
 return[name,report.stats];
}));
const evidence={};
for(const engine of ['chromium','iphone']){
 const before=json(`${prior}/after-${engine}.json`),after=json(`${dir}/after-${engine}.json`);
 assert.deepEqual(after.protectedEvidence,before.protectedEvidence);
 assert.equal(after.recordsUnchanged,true);assert.equal(after.newMetadata,0);
 assert.deepEqual(after.prRecords,before.prRecords);assert.equal(after.prRecords.length,223);
 assert.deepEqual(after.gymReferences,before.gymReferences);assert.equal(after.gymReferences.length,569);
 const roundtrip=json(`${dir}/roundtrip-${engine}.json`),mixed=json(`${dir}/measurements-${engine}.json`),sizes=json(`${dir}/size-reconciliation-${engine}.json`);
 assert.equal(sizes.frozen.after.total.characters,76644);assert.equal(sizes.frozen.copy.characters,76670);
 assert.equal(sizes.frozen.handoffBefore.characters,79182);assert.equal(sizes.frozen.handoffAfter.characters,84457);
 assert.equal(sizes.frozen.instructionContribution,5275);
 assert.equal(sizes.representative.structuredEvidenceContribution,11981);
 assert.equal(roundtrip.readOnly,true);assert.equal(roundtrip.previewReadOnly,true);assert.equal(roundtrip.duplicateUnchanged,true);assert.equal(roundtrip.invalidRollback,true);
 assert.deepEqual(roundtrip.metrics.structuredTrainingEvidence,roundtrip.state.structuredTrainingEvidence);
 assert.deepEqual(roundtrip.state.structuredTrainingEvidence,roundtrip.report.structuredTrainingEvidence);
 const rows=roundtrip.metrics.structuredTrainingEvidence.rows;
 assert.equal(rows.length,7);
 const replay=json(`${dir}/exact-factual-replay-${engine}.json`);
 assert.deepEqual(replay.sourceFacts,replay.importedFacts);assert.equal(replay.previewReadOnly,true);assert.equal(replay.separateIsolatedDatabase,true);
 const notes=text=>text.slice(text.indexOf('\nRecent Session Observations\n'),text.indexOf('\nBody / Recovery\n'));
 assert.equal(notes(read(`${dir}/representative-before-${engine}.txt`)),notes(read(`${dir}/representative-after-${engine}.txt`)));
 const raw=after.protectedEvidence.report.recentSessionObservations;
 assert.equal(raw.length,14);assert.equal(raw.reduce((n,r)=>n+r.rawText.length,0),23848);
 assert.equal(inventory(after.protectedEvidence.text).sections.find(r=>r.section==='Recent Session Observations').characters,24469);
 const sections=inventory(after.protectedEvidence.text).sections;
 const compact={frozen:sizes.frozen,instructions:sizes.instructions,representative:sizes.representative};
 evidence[engine]={canonicalExact:true,allRestoredRecordsUnchanged:true,historicalPRsExact:true,rawNotesLiteral:true,fullLegacyExportLiteral:true,canonicalSha256:hash(JSON.stringify(after.protectedEvidence)),sizes:compact,structuredRows:rows.length,mixedMeasurementRows:mixed.metrics.structuredTrainingEvidence.rows.length,previewReadOnly:true,duplicateRefusal:true,invalidImportRollback:true,exactFactualReplay:{passed:true,observationCount:replay.sourceFacts.length,separateTestDatabase:true,newImportIdentityAndTimestampsFollowExistingV2Semantics:true},actualStartCopy:json(`${dir}/actual-start-copy-${engine}.json`),production:json(`${dir}/production-bundle-${engine}.json`),legacySections:sections};
 fs.writeFileSync(`${dir}/decoded-source-contract-${engine}.json`,JSON.stringify({contract:roundtrip.report.structuredTrainingEvidence,mixedContract:mixed.report.structuredTrainingEvidence,rawObservationAssociations:roundtrip.report.recentSessionObservations.map((r,index)=>({entry:index+1,evidenceId:r.evidenceId,sessionId:r.sessionId,setId:r.setId})),parserPreview:roundtrip.preview,actualCommittedEvaluation:roundtrip.imported.prEvaluation,actualCommittedSession:roundtrip.committed.sessions.find(s=>s.id===roundtrip.imported.sessionId)},null,2));
}
const base=p=>execFileSync('git',['show',`31fc14c:${p}`],{encoding:'utf8'}).replace(/\r\n/g,'\n');
const current=p=>read(p).replace(/\r\n/g,'\n');
const unchanged=['src/db.ts','src/dbBackup.ts','src/prs.ts','src/finalizeSession.ts','src/domain/sets/canonicalPerformedTrainingContext.ts','src/domain/sets/persistedTrainingIntent.ts','src/domain/sets/trainingIntentRepository.ts','src/domain/sets/techniqueTrainingContract.ts','src/domain/sets/personalRecordEligibility.ts','src/domain/strength/strengthSignalIntentEligibility.ts','src/domain/strength/comparableTrainingContext.ts','src/domain/training/trainingExposureContext.ts','src/domain/training/trainingExposureEvidence.ts','src/domain/training/trainingExposureComparisons.ts','src/lib/coachReport/dailyTrainingExposure.ts','src/lib/coachReport/compactExposureTables.ts','src/domain/coaching/recentSessionNotes.ts','src/domain/coaching/aiCoachingProtocol.ts','src/domain/coaching/gymCoachHandoff.ts','src/domain/import/ironForgeFormattingHelp.ts'];
unchanged.push('src/lib/clipboard/copyTextToClipboard.ts');
unchanged.push('src/domain/import/ifWorkoutContract.ts','src/domain/import/measurementUnits.ts','src/domain/import/loadParsing.ts','src/pages/PasteWorkoutPage.tsx','src/pages/GymPage.tsx','src/pages/SessionCompletePage.tsx');
for(const path of unchanged)assert.equal(current(path),base(path),path);
const importer='src/domain/import/ifWorkoutV2.ts';
assert.equal(current(importer).replace(/^import \{ V2_ISOLATED_IMPORT_ENABLED \} from '\.\/isolatedStructuredTrainingCapability';\n/m,'').replace(/^export \{ V2_ISOLATED_IMPORT_ENABLED \} from '\.\/isolatedStructuredTrainingCapability';\n/m,''),base(importer).replace(/^export const V2_ISOLATED_IMPORT_ENABLED = import.meta.env.DEV && import.meta.env.VITE_E2E === '1';\n/m,''));
const measurement='src/domain/import/ifWorkoutV2Measurements.ts';
assert.equal(current(measurement),base(measurement).replace('measurement: V2Measurement, exercise: Exercise','measurement: Pick<V2Measurement, \'fields\'>, exercise: Exercise'));
const diagnostics=json(`${dir}/typescript-comparison.json`);assert.equal(diagnostics.normalizedDiagnosticMultisetExact,true);assert.equal(diagnostics.current,230);
const files=fs.readdirSync('dist/assets').filter(name=>name.endsWith('.js'));
assert.equal(files.some(name=>read(`dist/assets/${name}`).includes('ISOLATED IF WORKOUT VERSION 2 RETURN CONTRACT')),false);
const whitespace=spawnSync('git',['diff','--check'],{encoding:'utf8'});assert.equal(whitespace.status,0);assert.equal(whitespace.stdout.trim(),'');
const added=execFileSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean);
for(const path of added){const result=spawnSync('git',['diff','--no-index','--check','--','NUL',path],{encoding:'utf8'});assert.equal(result.stdout.trim(),'',path);}
const changed=execFileSync('git',['diff','--name-only'],{encoding:'utf8'}).trim().split(/\r?\n/);
const scopes=evidence.chromium.sizes;
const summary={slice:'I.7.E.2.2',title:'Structured Training Evidence and Gym Coach Handoff Integration',baseline:{branch:'feature/coach-export-tightening',commit:'31fc14c',initialTreeClean:true,backupHashBefore:backupHash,backupHashAfter:backupHash,frozenTimestamp:'2026-11-27T13:51:00.000Z',timeZone:'America/New_York'},capability:'Existing DEV && VITE_E2E=1, shared single gate; absent Vite metadata fails closed.',contract:{version:'structured_training_v1',scope:'Exact union of five canonical current and previous exposure intervals, explicitly structured records only.',source:'Canonical completed-context, exposure events, strength intent/measurement filter, PR candidate/cohort service.',factualOnly:true,existingMetricSourcesEvaluatedByExport:false,coachingInterpretationAutomated:false,newHistoricalIntentInferred:false,rawObservationScopeDays:21},sizes:scopes,verified:evidence,tests:results,build:{passed:true,withViteE2E1:true,productionV2InstructionMarkerAbsent:true,actualProductionBrowserChecks:true,log:'coverage/i7e22-build-final.txt'},typeScript:diagnostics,sourceInvariance:unchanged,mechanicalExtractions:{v2Gate:'One existing flag moved to a Node-safe shared module; importer bodies unchanged.',loadMeaning:'TypeScript parameter narrowed; implementation exactly unchanged.'},whitespacePassed:true,changedFiles:changed,addedFiles:[...new Set([...added,'docs/technique-coach-handoff-integration.txt','docs/verification/i7e22-summary.json'])],baselineFailures:{rerun:[],knownNotRerun:['E.2.1a four legacy format-1 assertions: unchanged padded-cell/explicit-delta expectations; accepted format-2 codec unchanged.','Previously reproduced full-backup WebKit Progress preparation timeout; full frozen analytical audit passes separately.','Native WebKit clipboard read permission limitation; instrumented write/fallback regression coverage retained.']},resolvedDevelopmentFindings:['Initial new import graph caused pure Node test discovery to access absent import.meta.env; resolved by single shared fail-closed capability extraction.','Deliberately corrupted diagnostic snapshot correctly caused import integrity validation to refuse the whole transaction; fixture now proves rollback before removing only that corrupt test record for a separate valid round trip.','Raw source observation order differs from display order; SN references are resolved against actual report order.'],introducedFailuresRemaining:[],intermittentFailures:[],acceptanceGates:{actualGymCoachInterpretation:'Unverified; deterministic return fixtures are not an actual model coaching evaluation.',physicalIphonePasteAndSubmit:'Outstanding for current and expanded handoff; browser emulation is not native ChatGPT composer acceptance.',broaderPresentation:'E.2.3 remains.',productionActivation:'E.3 explicit approval remains; no public activation.',knownCohortAndAssistedPRs:'Remain unsupported; Q.2 representation/policy and E.3 limitation review.',durationDistancePRs:'No new categories; existing unsupported functionality.'},privateArtifacts:dir,committed:false,merged:false,pushed:false,deployed:false,productionActivated:false};
summary.resolvedDevelopmentFindings.push('An early new structural cast produced TS2352; narrowing the shared load-meaning helper parameter to its already-read fields removed it without changing behavior. Final diagnostics exactly match the 230-entry baseline.');
fs.writeFileSync('docs/verification/i7e22-summary.json',JSON.stringify(summary,null,2)+'\n');
fs.writeFileSync(`${dir}/summary.json`,JSON.stringify(summary,null,2)+'\n');
const fixture=json(`${dir}/roundtrip-chromium.json`);
const before=read(`${dir}/representative-before-chromium.txt`),after=read(`${dir}/representative-after-chromium.txt`);
const oldExcerpt=before.slice(before.indexOf('Canonical exercise evidence'),before.indexOf('Canonical exercise evidence')+before.slice(before.indexOf('Canonical exercise evidence')).split('\n').slice(0,4).join('\n').length);
const definitions=after.split('\n').filter(line=>/^S[STC]1 = /.test(line)).join('\n');
const table=after.slice(after.indexOf('|Set ID|')).split('\n').slice(0,3).join('\n');
const doc=`IronForge I.7.E.2.2 — Structured Training Evidence and Gym Coach Handoff Integration

1. Implementation summary and baseline
Started on feature/coach-export-tightening, committed baseline31fc14c, clean tree.
New factual structured evidence travels through Metrics -> State -> Report -> the
existing Coach Export and Gym Coach Handoff. The existing AICoachingPromptCard owns
handoff composition; no second Start-page composer or layout was added. Both new
evidence and V2 return guidance use the existing isolated DEV && VITE_E2E=1 boundary.
Production continues using public V1. No commit, merge, push, deploy or activation.

2. Files changed
${changed.join('\n')}
Added (including generated report/summary):
${summary.addedFiles.join('\n')}
Canonical resolvers, analytical formulas, PR kernel, schema, backups, transaction
implementations, raw observation builder, saved protocol and V1 instructions are
unchanged. Importer changes only extract its existing gate; E.1 load meaning only
narrows a TypeScript parameter to its already-used fields. Function bodies match.

3. Structured evidence contract
structured_training_v1 is a transient read-only factual view, not persisted metadata.
Records require explicit structured metadata, nondeleted completed sessions and an
observation timestamp within the exact canonical union of WTD/PFW/R14/R28/R90 current
and prior comparisons. No independently calculated 180-day cutoff, ranking, count
cap or historical inference. Invalid/incomplete/excluded observations remain visible
as diagnostics; only valid canonical consumers can confer eligibility. Empty legacy
histories gain no property/block, preserving complete frozen Metrics/State/Report.
Source objects are detached with structuredClone. A mutation probe proves that
measurements and nested frozen designations do not alias the source records.

Each row has stored set/session/track/source/canonical identities, measurement fields
only when present, source timestamps, readable shared session UTC date, completed
snapshot occurrence/capturedAt/operation/context provenance, effective canonical
objective/exposure/execution/provenance/issues, and distinct existing decisions:
- intent candidate dispositions from decideTrainingEligibility (not its obsolete
  generic PR-deferred field; PR decisions use the established PR-specific boundary).
- actual exposure admission from buildTrainingExposureEventSource.
- strength intent/measurement candidate and reasons from the existing Signal helper.
- existing execution grouping key; not a pair result, benchmark or quality claim.
- resolvePRCandidate and ordinaryPRAwardCompatibility decisions/reasons.
Eligibility remains consumer-specific. A candidate is not proof of scored inclusion,
comparable performance, safe historical source replacement or a committed award.
The export does NOT invoke PR recomputation/reconciliation; the shared transactional
PR service remains authoritative at commit. Known cohort, assistance and unsupported
category limitations stay explicit. The same recorded cohort does not prove execution
quality; unknown/unknown equivalence is unverified. Different exercise IDs, different
cohorts and known/unknown must not be silently compared.

One named detail table follows existing Training Exposure tables. SS/ST/SC dictionaries
deduplicate exact session/identity/context objects; SN maps source evidenceId to actual
1-based raw observation entry. JSON escapes pipes, quotes, Unicode and multiline
values losslessly. This reuses compact identity/reference conventions, not another
count/classification engine. Existing format-2 count templates and five-window
projection are unchanged; six internal windows remain. The independent structured
reader reconstructs the exact source view; the independent exposure reader also
reconstructs the exact authorized projection. SN ordinals are separately checked
against actual displayed observation ordering. No external tools are needed to read
the named fields. Detailed field definitions are in the compact-format reference.

4. Coach Handoff and isolated V2 instructions
Saved customization remains verbatim; ai.coaching.protocol.v1/version1.3 storage and
defaults are unchanged. The component selects bundled isolated return guidance only
when the original V2 capability is true. Public V1 constants and handoff wrapper stay
literal. Pure Node imports have no Vite metadata and fail closed without throwing.
The single gate was extracted after a real regression-discovery failure; this is
not an independently activatable handoff, award or preference flag.

The 6171-character isolated contract specifies the exact envelope, required Session
and Date, optional local Start/End, exercise headings, independent prospective
Objective/Exposure/Execution directives, all supported prefixes and set override JSON,
units/normalization, signed assistance, raw external BW adjustments, duration/distance,
load+time/load+distance, optional RIR, /side and raw notes. Missing required facts need
confirmation, not invented measurements/intent. Reps, load, time and distance stay
independent. The importer requires a separately confirmed existing canonical exercise
and compatible track per occurrence; headings never bind identities. No cohort or
historical intent may be inferred. Productive technique uses Objective: Technique and
work; technique/practice prefixes mean practice. IronForge decides eligibility/awards.
Two complete illustrative examples pass the actual parser and explicit compatible
binding validation in Chromium/WebKit, including a confirmed exercise-scoped cohort.
Missing/invented bindings reject read-only. Examples are not the user's actual results.

5. Literal representative before/after excerpts (synthetic records)
Before, existing aggregate evidence remains:
${oldExcerpt}
After, the same aggregate tables remain plus these local factual definitions:
${definitions}
${table}
These are excerpts only; complete before/after exports and handoffs are private in
${dir}. No actual export is truncated. The raw observation block and all other
existing representative text are literal-equal after removing only the added table.

6. Size reconciliation
Frozen E.2.1a baseline: bare76644 chars /76807 UTF-8 bytes; copied76670 /76835.
Both remain exact: structured contribution0, other text changes0 (no new historical
metadata is inferred). Public complete handoff remains79182 chars /79347 bytes.
Isolated V2 replaces896 instruction characters with6171: +5275 chars/+5275 bytes,
yielding84457 chars /84622 bytes, +${scopes.frozen.percentageDelta.toFixed(6)}% vs79182.
Estimated tokens: public handoff19796 -> isolated21115 (+1319). Method is only
ceil(UTF-16 chars/4), not actual model tokenization or composer capacity.

The seven-row synthetic structured fixture, compared using the committed E.2.1a
formatter on the SAME report, grows20128 ->32109 bare chars (+11981; +59.524046%).
That includes shared definitions, explanatory contract, row facts and the insertion
newline; other text is exact. This fixture includes a deliberately corrupt diagnostic
record and is not a production-size forecast. It is not arithmetically added to the
frozen production history because that history contains no new structured metadata.
Actual source-specific full handoff, bytes, lines, approximate tokens, section shares
and the exact contribution ledger are in size-reconciliation-{engine}.json. Added
instructions and structured detail are measured separately; there is no hidden offset.

Duplication review: no second exposure summary, no raw human text repeated, and no
independent analytical engine. The adapter invokes the existing canonical event
builder only when structured candidates exist, over the same already-read records;
it does not replace or reinterpret that calculation. Some set measurements already occur in raw note
context or existing progression/benchmark evidence. They are retained here to attach
stable source identities to explicit completed intent and eligibility. Session ISO
date is an intentional small readable companion to stored milliseconds, shared once
per session. SS/ST/SC/SN references reduce repeated metadata; distinct equal-worded
observations are not deduplicated. Additional structured observations grow this detail
within canonical retained intervals. No fixed size cap, history ranking, truncation,
scope reduction, multipart copying or file-attachment workflow was introduced.

7. End-to-end verification
Actual supported keypad ordinary set recording -> Complete set -> Finish Session ->
Session Complete committed PR presentation was exercised on both engines. Additional
canonical recorded sets cover productive technique, practice, control, unspecified
objective, per-set overrides and known cohort. Changing occurrence defaults after
completion leaves frozen ordinary context authoritative. The factual Metrics -> State
-> Report -> formatted handoff retains exactly the canonical view, and each raw note
reference resolves to its actual source and displayed order. Source/read-only DB
comparisons are exact after existing analytical configuration initialization.

The deterministic confirmed return fixture is parsed and explicitly bound; preview
changes no records. Import commits session/items/set facts/completed snapshots/PRs and
prsJson atomically. Its supported ordinary maximum is150lb; productive-technique155lb
and known-cohort160lb do not replace it. Stored source session references and prsJson
match actual committed hits. Repeated import refuses without side effects. Actual
Start-page one-action copying equals its full preview and transmits the complete new
evidence and V2 contract once, preserving saved instructions.

A second, stricter semantic replay takes the six VALID completed Gym observations
from the independently decoded handoff, retaining exact stored measurements,
effective objective/exposure/execution and each raw set/session observation. A fresh
isolated workout database receives those same confirmed facts through the actual V2
parser, explicit binding, read-only preview and atomic import. They compare exactly
and legitimately award135lb above its100lb fixture baseline. This is an equivalence
test, not permission to import a directly logged Gym session twice. New import IDs,
fresh completion provenance and per-set timestamps follow existing V2 semantics
(sets receive session end time); source session Start/End and human text are retained.
The source Gym evidence is preserved in private artifacts, not rewritten historically.
Exact source/target facts, actual persisted sets/PR/session and full returned text are
in exact-factual-replay-{engine}.json. Actual Start copy is also verified afterward.

The invalid persisted-snapshot fixture is intentionally rejected by repository
integrity validation with exact rollback. Only that corrupt test record is removed
before the SEPARATE valid roundtrip; validation was not bypassed or weakened. Existing
transaction regressions inject second-PR, session evidence, session/item/set and outer
transaction failures, compare complete database state and prove safe retry. Overlap,
equal records, duplicates, independent metrics and source-reconciliation limits pass.
All legitimate measurement families preserve raw fields and unsupported PR exclusions.
Previous-R90-only structured observations remain; expired observations age out by
canonical boundaries. Names containing pipes, quotes, Unicode/newlines reconstruct;
no name-based identity resolution is added. Literal backup/restore is verified by
existing normal import/PR and E.1 regression suites.

Automated parser/import fixtures are NOT an actual Gym Coach interpretation test.
Native iPhone ChatGPT paste AND submit acceptance remains outstanding for both the
current and expanded payload. Browser emulation/clipboard assertions do not settle it.

8. Historical preservation
Frozen backup SHA before/after: ${backupHash}
Instant2026-11-27T13:51:00.000Z, America/New_York. Both existing full audits passed
against committed E.2.1a private evidence: all restored records unchanged; 5608 sets;
89 historical technique records; technique qualifying exposure0; controls563; six
qualifying totals18/134/152/358/1213/3120. All223 historical PRs, source references,
fields and timestamps are exact; 2698 PR candidate observations across298 sessions;
569 Gym references; 170 actual/displayed contributor identities; all52 Signal history
values and full scoring inputs. Current5.328475006325869, prior9.764967901141615,
delta-4.436492894815746 remain exact. Metrics, State and Report graphs and complete
legacy export text match literally. Comparable progression/preservation, execution
cohorts, benchmarks/freshness, goals, cardio/proximity/recovery and coaching assessments
remain exact (Watch/Moderate). No new historical metadata, schema change, inference,
correction, reconciliation writes, maintenance or PR recomputation.
The existing frozen harness still makes its accepted read-only legacy proposed-award
comparisons; no historical PR records are recomputed or written by this slice.
Existing 21-day raw observation scope remains:14 entries,23848 verbatim text chars,
24469-character full section. Other frozen export sections remain literal. All six
internal exposure periods and the five-window daily presentation remain unchanged.

9. Production isolation, build and diagnostics
Eight negative capability checks pass across Chromium/WebKit with query/localStorage
attempts, including forged structured evidence. A REAL production build deliberately
supplied VITE_E2E=1 still emits only public V1 in both browsers because DEV is false.
Its actual Start-page copy remains V1 despite URL/storage/preferences attempts; the
isolated V2 instruction marker is absent from production JavaScript. Production
recording, V2 import, historical correction, cohort management and structured PR awards
remain disabled. Local preview is verification only, not deployment/activation.
Production build passed with existing chunk/dynamic-import/Browserslist warnings.
Normalized TypeScript multiset:230 ->230, exact content/multiplicity, no introduced
or removed diagnostics. Whitespace checks cover tracked and added files.

Verification ledger (two projects; repeated focused edge checks are listed separately):
${Object.entries(results).map(([name,r])=>`${name}: ${r.expected} passed; ${r.unexpected} failed; ${r.flaky} flaky; ${r.skipped} skipped.`).join('\n')}
No introduced or intermittent failures remain. Existing E.2.1a four format-1 literal
assertion failures were not rerun: their padded/delta expectations and accepted codec
are unchanged; the independent current codec regressions pass. Previously reproduced
WebKit full-backup Progress preparation timeout and native read permission limitation
remain distinct from analytical failure or truncation. The new small-fixture actual
Start workflow and full frozen analytical audit pass separately. Initial Vite preview
config loading was sandbox-denied; the approved local runner preview succeeded.

10. Remaining limitations and acceptance gates
Physical native iPhone paste-and-submit and actual Gym Coach interpretation are
unverified. Current payload already exceeds the old stretch size objective; new
structured facts increase it further. No unsupported assurance of mobile capacity.
PR candidate/cohort support is intentionally not source reconciliation or a historical
award statement. Q.2 known-cohort/assisted semantics and provenance remain deferred;
duration/distance have no new PR categories. Existing Gym loaded-time UI limitations
remain. E.2.3 and explicit E.3 review remain before any public activation. No retired
heuristic coaching engine or proposed post-I.7 initiative was implemented.

11. Recommended E.2.3 scope
Use these existing factual fields and deterministic limitation reasons for restrained
preview/workflow presentation. Distinguish binding/measurement validity, productive
technique exposure, ordinary comparison support and actual committed awards. Keep
expected exclusions quiet and unresolved cohorts/source/category limitations explicit.
Clarify completed-snapshot/default behavior and supported load/time/distance entry
without a broad redesign or new Gym functionality. Review the real complete handoff
on the physical iPhone and test actual Coach understanding before activation. Any
additional evidence-scope reduction needs separate approval; no silent note pruning.
Do not fold persistent qualitative context, Daily/Complete export architecture,
taxonomy reconciliation, confidence/Phase Quality changes or Q.2 redesign into E.2.3.

Reproduction
node scripts/prepare-i7e22-baseline.mjs
DEV/E2E server5192; non-E2E5193; production runner preview5194. Use
playwright.technique-pr.config.ts; IRONFORGE_I7E22_AUDIT=1 for frozen audit,
IRONFORGE_REVIEW_DIRECTORY for isolated regression artifacts, and
IRONFORGE_E22_PRODUCTION_URL for the real production-bundle check. Final summary:
node scripts/report-i7e22-verification.mjs
Detailed private JSON, complete exports, handoffs, rollback evidence and screenshots:
${dir}
Stop after E.2.2 implementation/verification for review. No commit/merge/push/deploy.
`;
fs.writeFileSync('docs/technique-coach-handoff-integration.txt',doc);
console.log(JSON.stringify({tests:Object.fromEntries(Object.entries(results).map(([name,r])=>[name,r.expected])),frozenCopied:scopes.frozen.copy.characters,isolatedHandoff:scopes.frozen.handoffAfter.characters,representativeAdded:scopes.representative.structuredEvidenceContribution,typescript:diagnostics.current},null,2));
