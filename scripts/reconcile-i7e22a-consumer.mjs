import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
const dir=process.env.IRONFORGE_I7E22_DIRECTORY??path.join(process.env.TEMP,'ironforge-i7e22a-review');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
const baseline=read('after-chromium.json'),probe=read('consumer-historical-evidence-chromium.json');
const a=baseline.protectedEvidence.metrics,b=probe.metrics;
const changes=(a,b,p='',out=[])=>{
 if(JSON.stringify(a)===JSON.stringify(b))return out;
 if(a&&b&&typeof a==='object'&&typeof b==='object'){
  for(const key of new Set([...Object.keys(a),...Object.keys(b)]))changes(a[key],b[key],`${p}/${key}`,out);
 }else out.push({path:p,...(a===undefined?{beforeAbsent:true}:{before:a}),...(b===undefined?{afterAbsent:true}:{after:b})});
 return out;
};
const windows=Object.fromEntries(Object.entries(a.trainingExposureEvidence.comparisons.windows).map(([key,value])=>{
 const next=b.trainingExposureEvidence.comparisons.windows[key];
 assert.deepEqual(next.current.boundary,value.current.boundary);assert.deepEqual(next.previous,value.previous);
 const before=value.current.observedCounts,after=next.current.observedCounts;
 return[key,{before,after,qualifyingDelta:after.qualifyingSets-before.qualifyingSets,controlDelta:after.controlSets-before.controlSets,previousExactlyUnchanged:true,boundariesExactlyUnchanged:true}];
}));
assert.deepEqual(a.strengthSignal,b.strengthSignal);
const withoutStructuredFlag=x=>JSON.parse(JSON.stringify(x,(key,value)=>key==='structuredPopulation'?undefined:value));
assert.deepEqual(withoutStructuredFlag(a.strengthComparabilityEvidence.strengthSignalSnapshots),withoutStructuredFlag(b.strengthComparabilityEvidence.strengthSignalSnapshots));
const oldIds=new Set(a.recentSessionNoteEvidence.map(r=>r.evidenceId));
const oldNotes=b.recentSessionNoteEvidence.filter(r=>oldIds.has(r.evidenceId));
assert.deepEqual(oldNotes,a.recentSessionNoteEvidence);
const rows=b.structuredTrainingEvidence.rows;
assert.equal(rows.length,18);assert(rows.every(r=>r.measurement.weight===0&&r.measurement.reps===1));
const profile=Object.fromEntries([...new Set(rows.map(r=>`${r.context.objective}/${r.context.exposure}`))].map(k=>[k,rows.filter(r=>`${r.context.objective}/${r.context.exposure}`===k).length]));
const zero=Object.fromEntries(['chromium','iphone'].map(engine=>[engine,read(`zero-load-safeguards-${engine}.json`)]));
for(const value of Object.values(zero)){
 assert.deepEqual(value.before,value.after);assert.equal(value.zeroScored,0);
 assert(value.ledger.observations.every(r=>Number.isFinite(r.scoredE1RM)&&r.scoredE1RM>0));
 assert.equal(value.fresh.bestE1RMValue,undefined);
}
const evidence={baseline:'31fc14c plus preserved uncommitted E.2.2/E.2.2a',
 comparison:'Restored frozen DB versus same historical dataset PLUS one explicitly synthetic 18-set session; not an invariance test between identical datasets.',
 windows,syntheticProfile:profile,structuredRows:rows.length,
 strengthSignal:{before:a.strengthSignal,after:b.strengthSignal,exact:true},
 strengthSnapshots:{valuesAndPatternInputsExact:true,onlyExcludedField:'structuredPopulation (presence of metadata, not a scoring value)'},
 changedMetricFields:Object.keys(a).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])),
 unchangedMetricFields:Object.keys(a).filter(k=>JSON.stringify(a[k])===JSON.stringify(b[k])),
 fullMetricDifferences:changes(a,b),
 oldHumanObservations:{entries:oldNotes.length,characters:oldNotes.reduce((n,r)=>n+r.rawText.length,0),exact:true,newProbeEntries:b.recentSessionNoteEvidence.length-oldNotes.length},
 zeroLoad:{bothEnginesPassed:true,positiveExistingRecordsUnchanged:true,zeroScoredE1RM:0,zeroProbeScoredObservations:0,
  firstRecordPolicy:'Existing accepted nonnegative raw-load policy initializes weight=0 and volume=0 on an empty compatible track. This is not an e1RM award or evidence of positive strength; zero raw load can also be legitimate bodyweight external load.',
  evidenceFiles:['zero-load-safeguards-chromium.json','zero-load-safeguards-iphone.json']},
 consumerAcceptance:{test1:'Passed, user-reported actual Gym Coach',test2:'Passed, user-reported actual Gym Coach',test3:'Passed, user-reported actual Gym Coach; full historical handoff improved practical coaching decisions',test4:'Pending actual Gym Coach generation and unchanged returned-block validation/import',physicalIphonePasteSubmit:'Not independently confirmed by the latest user report',productionActivation:'Disabled'},
 deferredE23:['Candidate eligibility labels can be mistaken for actual scored inclusion or an awarded PR; preserve stage distinctions.',
  'Synthetic observations legitimately alter exposure, recency, vocabulary, comparison limitations and coaching context; clearly label synthetic acceptance datasets.',
  'Improve reference/limitation presentation using actual consumer feedback; no new architecture or evidence-scope change.'],
 productionCapabilityChanged:false,analyticalFormulaChanged:false,committed:false};
fs.writeFileSync(path.join(dir,'probe-aggregate-comparison.json'),JSON.stringify(evidence,null,2));
const originalHandoff=fs.readFileSync(path.join(dir,'consumer-historical-chromium.txt'),'utf8');
const test4Handoff=originalHandoff.replace('Complete export format: 2. Only Training Exposure tables/class definitions are compact; all other sections remain literal.',
 'Training Exposure compact format: 2. Other sections use their own declared formats.')
 .replace('Every identity and row remains present.','Every projected identity and row remains present.');
assert.equal(test4Handoff.length-originalHandoff.length,-29);
fs.writeFileSync(path.join(dir,'test4-historical-handoff.txt'),test4Handoff);
const summaryPath='docs/verification/i7e22a-summary.json';
const summary=JSON.parse(fs.readFileSync(summaryPath,'utf8'));
summary.consumerAcceptance.actualStructuredEvidence='Tests 1, 2 and 3 passed per user; Test 3 confirms full historical structured handoff interpretation and practical coaching benefit.';
summary.consumerAcceptance.actualV2Return='Test 4 prepared; actual Gym Coach response not yet received/validated/imported.';
summary.consumerFollowup={report:'docs/coach-consumer-test4.txt',evidence:path.join(dir,'probe-aggregate-comparison.json'),zeroLoadBothEnginesPassed:true,
 legendCorrection:'Training Exposure compact format is section-local; projected rows, not the complete historical exercise population. No factual fields changed.',
 test4:'tests/coach-consumer-test4.spec.ts',historicalTest4Handoff:{file:path.join(dir,'test4-historical-handoff.txt'),characters:test4Handoff.length,changeFromAcceptedTest3:-29},productionActivation:false};
fs.writeFileSync(summaryPath,JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({windows:Object.fromEntries(Object.entries(windows).map(([k,v])=>[k,{qualifying:[v.before.qualifyingSets,v.after.qualifyingSets],control:[v.before.controlSets,v.after.controlSets]}])),profile,unchanged:evidence.unchangedMetricFields,oldNotes:evidence.oldHumanObservations},null,2));
