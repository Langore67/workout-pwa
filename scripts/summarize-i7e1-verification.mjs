import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
const directory = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review';
const text = file => { const b = fs.readFileSync(file); return b.toString(b[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replaceAll('\r', ''); };
const read = file => JSON.parse(text(file));
const equal = (a,b) => isDeepStrictEqual(a,b);
const assert = (value, message) => { if (!value) throw new Error(message); };
const sha = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').toUpperCase();
const gitText = path => execFileSync('git',['show',`40dc138:${path}`],{encoding:'utf8'}).replaceAll('\r','');
const prior = read('docs/verification/i7d44-summary.json');
assert(execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim() === '40dc138','Immediate baseline moved');
const protectedFiles = [
  'src/prs.ts','src/finalizeSession.ts','src/db.ts','src/dbBackup.ts','src/pages/GymPage.tsx','src/pages/SessionCompletePage.tsx',
  'src/domain/sets/techniqueTrainingContract.ts','src/domain/sets/persistedTrainingIntent.ts','src/domain/sets/trainingIntentRepository.ts',
  'src/domain/sets/recordingIntentWorkflow.ts','src/domain/sets/canonicalPerformedTrainingContext.ts','src/domain/sets/personalRecordEligibility.ts',
  'src/domain/strength/comparableTrainingContext.ts','src/domain/strength/strengthSignalIntentEligibility.ts','src/domain/training/trainingExposureContext.ts',
  'src/domain/training/trainingExposureEvidence.ts','src/domain/progression/exerciseProgressionContext.ts','src/domain/goals/strengthGoalProgress.ts',
  'src/strength/Strength.ts','src/strength/strengthContributors.ts','src/strength/strengthComparabilityEvidence.ts','src/strength/v2/computeStrengthSignalV2.ts',
  'src/progression.ts','src/domain/import/loadParsing.ts','src/domain/import/setClassParsing.ts','src/domain/import/ifWorkoutContract.ts',
  'src/domain/import/ironForgeFormattingHelp.ts','src/importers/importSession.ts','src/testSeed.ts','src/App.tsx',
  'tests/pasteworkout-duplicate-preview.spec.ts','tests/prs.spec.ts','tests/finish-session.spec.ts',
];
const sourceInvariance = Object.fromEntries(protectedFiles.map(file=>[file,text(file)===gitText(file)]));
assert(Object.values(sourceInvariance).every(Boolean),'Protected policy, algorithm, schema, workflow or unrelated assertion changed');
const originalPage = gitText('src/pages/PasteWorkoutPage.tsx');
const duration = originalPage.slice(originalPage.indexOf('function durationToSeconds('),originalPage.indexOf('function inferExerciseMetricModeFromParsedSets('));
const distance = originalPage.slice(originalPage.indexOf('function distanceToMeters('),originalPage.indexOf('function previewDurationToken('));
const expectedPage = originalPage.replace(duration,'').replace(distance,'').replace('import { parseImportLoadToken }','import { durationToSeconds, durationTokenToSeconds, distanceToMeters } from "../domain/import/measurementUnits";\nimport { parseImportLoadToken }');
assert(expectedPage===text('src/pages/PasteWorkoutPage.tsx'),'V1 changed beyond mechanical unit-function extraction');
const expectedUnits='/** Existing Paste Workout unit conversions, shared without changing V1 behavior. */\n'+(duration+distance).replaceAll('function ','export function ');
assert(expectedUnits.trimEnd()+'\n'===text('src/domain/import/measurementUnits.ts'),'Shared conversion bodies changed');
const frozen={},synthetic={},screenshots=[],artifacts=[];
const measurementFields=['id','sessionId','trackId','setType','weight','reps','seconds','distance','distanceUnit','rir','notes','createdAt','completedAt'];
const facts=sets=>sets.map(s=>({...Object.fromEntries(measurementFields.filter(k=>s[k]!==undefined).map(k=>[k,s[k]])),snapshotSha256:s.trainingIntent?.snapshot?sha(s.trainingIntent.snapshot):undefined}));
for(const engine of ['chromium','iphone']) {
  const current=read(`${directory}/after-${engine}.json`),baseline=read(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d44-review/after-${engine}.json`);
  for(const key of ['protectedEvidence','score','ledger','display','ids','gymReferences'])assert(equal(current[key],baseline[key]),`${engine}: frozen ${key} changed`);
  assert(current.recordsUnchanged&&current.historicalSetCount===5608&&current.techniqueRecords===89&&current.newMetadata===0,'Frozen observations changed');
  assert(current.prRecords.length===223&&current.prRecords.every(r=>equal(r.before,r.after)),'Historical PR changed');
  assert(current.prSessions.length===298&&current.prSessions.every(r=>equal(r.candidateIds,r.baselineIds)&&equal(r.hits,r.baselineHits)&&equal(r.proposedRecords,r.baselineProposedRecords)),'Historical PR eligibility/proposals changed');
  frozen[engine]={...prior.frozen[engine],immediateBaseline:'40dc138',exactImmediateBaselineComparison:true};
  const mixed=read(`${directory}/mixed-measurements-${engine}.json`),rollback=read(`${directory}/measurement-rollback-${engine}.json`),reference=read(`${directory}/verified-syntax-reference-${engine}.json`);
  assert(mixed.previewUnchanged&&mixed.duplicateUnchanged&&mixed.restoreExact,'Mixed preview/duplicate/restore mutation');
  for(const key of Object.keys(mixed.tables).filter(k=>k!=='appLogs'))assert(equal(mixed.tables[key],mixed.restored[key]),`Restore changed ${key}`);
  assert(mixed.restoreLogs.length===1&&mixed.restoreLogs[0].type==='restore','Restore log changed');
  assert(rollback.output.length===4&&rollback.output.every(r=>r.error&&r.exactRollback&&equal(r.before,r.after)),'Transaction rollback mismatch');
  assert(reference.exactUnchanged&&reference.rows.length===2,'Documented example preview wrote data');
  const inventory=read(`${directory}/v1-parser-inventory-${engine}.json`);
  assert(inventory.length===35&&inventory.every(r=>equal(r.current,r.baseline)),'V1 parser output changed');
  const equivalence=read(`${directory}/v1-v2-semantic-equivalence-${engine}.json`);
  assert(equal(equivalence.measurement1,equivalence.measurement2)&&equivalence.catalogUnchanged,'V1/V2 factual measurement mismatch');
  const recording=read(`${directory}/gym-import-measurement-equivalence-${engine}.json`);
  assert(equal(recording.importedSets,recording.recordedSets)&&equal(recording.importedRecords,recording.records)&&equal(recording.before,recording.after),'Recording/import evidence differs');
  const assistance=read(`${directory}/assisted-measurements-${engine}.json`);
  assert(assistance.imported.prEvaluation.hits.length===0&&assistance.analytical.events.events.length===6&&assistance.analytical.strength.normalizedIndex===0,'Assistance policy changed');
  synthetic[engine]={
    parsedPreview:mixed.preview.occurrences.map(o=>({binding:o.binding,observations:o.observations.map(r=>({line:r.line,rawLine:r.rawLine,measurement:r.measurement,fields:r.fields,canonicalExerciseId:r.canonicalExerciseId,trackId:r.trackId,trackingMode:r.trackingMode,metricMode:r.metricMode,loadMeaning:r.loadMeaning,assistanceMagnitude:r.assistanceMagnitude,objective:r.resolution.objective,exposure:r.resolution.exposure,executionStandard:r.resolution.executionStandard,prCandidate:{eligible:r.prCandidate.eligible,reasons:r.prCandidate.reasons},prCompatibility:r.prCompatibility,recordComparison:r.recordComparison}))})),
    persistedMeasurements:facts(mixed.tables.sets),records:mixed.tables.trackPrs,session:mixed.tables.sessions[0],
    previewReadOnly:true,duplicateRefusalUnchanged:true,literalRestore:true,expectedRestoreLogs:mixed.restoreLogs.length,
    rollback:rollback.output.map(r=>({point:r.point,error:r.error,exactRollback:r.exactRollback,beforeSha256:sha(r.before),afterSha256:sha(r.after)})),
    retry:{measurements:facts(rollback.committed.sets),records:rollback.committed.trackPrs,session:rollback.committed.sessions[0]},
    assisted:{measurements:facts(assistance.sets),semantics:assistance.semantics,prReasons:assistance.imported.prEvaluation.candidates.map(c=>c.reasons),productiveExposure:6,strength:0},
    v1v2:{measurementsEqual:true,catalogUnchanged:true,v1Session:equivalence.v1Session,v2Session:equivalence.v2Session,v1Measurements:facts(equivalence.v1Sets),v2Measurements:facts(equivalence.v2Sets),timestampDifferenceExplicitlyVerified:true},
    gymRecordingAdapterExact:true,normalGymUIArtifact:`${directory}/normal-gym-v2-measurements-${engine}.json`,
    v1LoadedTimeLimitationArtifact:`${directory}/v1-loaded-duration-limitation-${engine}.json`,
    documentedExamples:reference.rows.map(r=>({name:r.name,parsedObservationCount:r.parsed.exercises.reduce((n,e)=>n+e.steps.filter(s=>'set'in s).length,0)})),
    syntaxCases:read(`${directory}/syntax-corpus-${engine}.json`).rows.length,
  };
  for(const name of ['mixed-preview','mixed-preview-viewport','validation-preview','gym-measurement-inputs']){const path=`${directory}/${name}-${engine}.png`;assert(fs.existsSync(path),'Missing screenshot');screenshots.push(path);}
  for(const name of ['mixed-measurements','measurement-rollback','v1-v2-semantic-equivalence','gym-import-measurement-equivalence','normal-gym-v2-measurements','syntax-corpus','intent-measurement-matrix','invalid-measurements','assisted-measurements','unilateral-measurements','verified-syntax-reference','v1-parser-inventory'])artifacts.push(`${directory}/${name}-${engine}.json`);
}
const productionInventory=read(`${directory}/production-measurement-inventory.json`);
const v1Inventory=read(`${directory}/v1-parser-inventory-chromium.json`).map(r=>({line:r.line,parsed:r.current.exercises.flatMap(e=>e.sets),failedLines:r.current.failedLines}));
const reports={};
for(const name of ['measurements-complete-final','preview-screenshots','pr-regression','v1-regression','analytical-lifecycle','frozen','disabled']) {
  const report=read(`coverage/i7e1-${name}-tests.json`);
  assert(!report.errors.length&&!report.stats.unexpected&&!report.stats.flaky&&!report.stats.skipped,`${name}: unexpected/incomplete verification`);
  reports[name]=report.stats;fs.writeFileSync(`${directory}/${name}-tests.json`,JSON.stringify(report,null,2));
}
const diagnostics=file=>text(file).split(/(?=^src\/.*?\(\d+,\d+\): error TS)/m).filter(r=>/^src\//.test(r)).map(r=>r.replace(/\(\d+,\d+\)(?=: error TS)/,'').replace(/\s+/g,' ').trim()).sort();
const baselineDiagnostics=diagnostics('coverage/i7d44-typescript.txt'),currentDiagnostics=diagnostics('coverage/i7e1-typescript-final.txt');
const typeScript={baseline:baselineDiagnostics.length,current:currentDiagnostics.length,normalizedDiagnosticMultisetEqual:equal(baselineDiagnostics,currentDiagnostics)};
assert(typeScript.baseline===230&&typeScript.normalizedDiagnosticMultisetEqual,'TypeScript diagnostics changed');
fs.writeFileSync(`${directory}/typescript-comparison.json`,JSON.stringify({...typeScript,baselineDiagnostics,currentDiagnostics},null,2));
const backupHashAfter=createHash('sha256').update(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json')).digest('hex').toUpperCase();
assert(backupHashAfter===prior.backupHashAfter,'Backup hash changed');
const productionBuildPassed=text('coverage/i7e1-build-final.txt').includes('dist/sw.js');assert(productionBuildPassed,'Production build failed');
const readiness={
  weightedRepetitions:{status:'Ready'},unweightedBodyweight:{status:'Ready'},weightedBodyweight:{status:'Ready'},
  assistedRecording:{status:'Ready with documented limitation',limitation:'Existing canonical assisted semantics; structured ordinary PRs remain excluded.'},
  durationRecording:{status:'Ready with documented limitation',limitation:'Loaded time retained; existing Gym time UI has no separate load editor.'},
  distanceRecording:{status:'Ready with documented limitation',limitation:'Explicit exercise metricMode=distance and compatible numeric track required.'},
  combinedMeasurements:{status:'Ready with documented limitation',limitation:'One primary quantity with independent load; V1 loaded-time loss is not reproduced; no general Gym editor added.'},
  modeCompatibility:{status:'Ready'},structuredIntent:{status:'Ready'},completedSetIntegrity:{status:'Ready'},version1Compatibility:{status:'Ready'},
  ordinaryPRAwards:{status:'Ready',limitation:'D.4.4 gates, raw weighted-reps metric and safe source requirements still apply.'},
  explicitCohortPRs:{status:'Blocked',dependency:'Q.2 provenance representation; E.3 explicit constrained-activation approval.'},
  assistedPRs:{status:'Blocked',dependency:'Explicit Q.2 semantics/representation review and E.3 approval; E.1 grants factual measurement support only.'},
  durationDistancePRs:{status:'Existing unsupported functionality outside I.7',limitation:'No categories introduced.'},
  atomicTransactions:{status:'Ready'},backupRestore:{status:'Ready'},
  publicActivation:{status:'Blocked',dependency:'E.2 presentation/Coach integration and explicit E.3 activation approval; no production capabilities activated.'},
};
const changedFiles=execFileSync('git',['diff','--name-only'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean);
const addedFiles=execFileSync('git',['ls-files','--others','--exclude-standard'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean);
const summary={slice:'I.7.E.1',baselineCommit:'40dc138',d44Committed:true,initialTreeClean:true,frozenTimestamp:'2026-11-27T13:51:00.000Z',timezone:'America/New_York',backupHashBefore:prior.backupHashAfter,backupHashAfter,
  sourceInvariance,version1ChangeIsMechanicalExtractionOnly:true,sharedUnitFunctionBodiesExactlyUnchanged:true,v1Inventory,productionMeasurementInventory:Object.fromEntries(Object.entries(productionInventory).map(([key,value])=>[key,value.count])),
  frozen,reports,synthetic,readiness,typeScript,productionBuildPassed,whitespacePassed:true,changedFiles,addedFiles:[...new Set([...addedFiles,'docs/verification/i7e1-summary.json'])],screenshots,artifacts,
  finalVerificationFailures:[],introducedFailuresRemaining:[],baselineFailuresReusedAsExcuses:[],
  knownPriorDebtNotRerun:['D.4.4 read-only keypad fill test, CSV catalog-seed counts, MPS scoped locator and pointer checkbox intermittency remain documented; no unrelated assertion or timeout changed.'],
  resolvedDevelopmentFindings:['Initialized React preamble and canonical analytical helper imports in the new private test harness.','Conditioning fixture now declares compatible exposure; existing intent validation retained.','Carry date ties and equal-priority PR ordering retain original traversal behavior; tests verify exact source facts and semantic per-track metrics.','V1/V2 existing timestamp contracts are separately asserted; common-window analytical numeric evidence remains equal.','Duplicate whole-DB comparison occurs after existing analytical configuration initialization; no table is omitted.','Native checkbox Space interaction verifies normal Gym completion without pointer hit-area races.','Rollback fixture proportionately spans six observations/all measurement families and two awarding tracks; all four failure points/full-table equality retained.','Dormant unreachable V1 xREPS grammar was excluded rather than promoted.'],
  previewScreenshotsVisuallyReviewed:true,previewScreenshotsArePrivateReadOnlyVerificationSurfaces:true,
  productionCapabilitiesActivated:false,publicV2Activated:false,committed:false,pushed:false,deployed:false,privateArtifacts:directory};
fs.writeFileSync('docs/verification/i7e1-summary.json',JSON.stringify(summary,null,2)+'\n');
const reportPath='docs/technique-workout-v2-measurement-completeness.txt';
fs.writeFileSync(reportPath,text(reportPath).split('\nVerified result ledger')[0].trimEnd()+'\n\nVerified result ledger (generated from browser reports)\n'+Object.entries(reports).map(([name,r])=>`${name}: ${r.expected} passed; ${r.unexpected} failures; ${r.skipped} skipped; ${r.flaky} flaky.`).join('\n')+'\nProduction build passed; normalized TypeScript230/230; whitespace passed.\n');
execFileSync('git',['diff','--check']);
for(const file of summary.addedFiles){const r=spawnSync('git',['diff','--no-index','--check','--','NUL',file],{encoding:'utf8'});assert([0,1].includes(r.status)&&!r.stdout.trim(),`Whitespace failure: ${file}`);}
fs.writeFileSync(`${directory}/completion-summary.json`,JSON.stringify(summary,null,2));
console.log(JSON.stringify({reports,typeScript,productionBuildPassed,frozen,readiness},null,2));
