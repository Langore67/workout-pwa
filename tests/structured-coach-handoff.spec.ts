import { test,expect } from '@playwright/test';
import fs from 'node:fs';
import { decodeStructuredTrainingEvidence } from './helpers/decodeStructuredTrainingEvidence';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
import { expectedDaily } from './helpers/dailyExposureOracle';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const DIR=reviewOutputDirectory('IRONFORGE_I7E22_DIRECTORY', 'ironforge-structured-handoff');
const NOW=Date.parse('2026-11-27T13:51:00Z');

test('zero-load measurement candidates never become zero scored strength or exceed positive PRs',async({page},info)=>{
 const result=await page.evaluate(async()=>{
  const f=(window as any).__e22, strength=await import('/src/strength/Strength.ts');
  await f.db.sessions.add({id:'positive-baseline',startedAt:1,endedAt:2});
  await f.db.sets.add({id:'positive-set',sessionId:'positive-baseline',trackId:'bench',setType:'working',weight:100,reps:8,createdAt:1});
  await(await import('/src/prs.ts')).computeAndStorePRsForSession('positive-baseline');
  const before=await f.db.trackPrs.get('bench');
  await f.db.tracks.add({...await f.db.tracks.get('bench'),id:'fresh-track'});
  const text=['IF Workout','Format Version: 2','Session: Zero-load safeguards','Date: 2026-11-27',
   'Bench Press','work 0x1','Objective: Technique','work 0x1','practice 0x1','corrective 0x1',
   'Fresh record','Objective: Ordinary','work 0x1',
   'Assisted Pull Up','work BW-40x8'].join('\n');
  const bindings=[{exerciseIndex:0,exerciseId:'bench',trackId:'bench'},{exerciseIndex:1,exerciseId:'bench',trackId:'fresh-track'},{exerciseIndex:2,exerciseId:'assisted',trackId:'assisted'}];
  const imported=await f.v2.importIfWorkoutV2ForIsolatedTest(text,bindings,{isolatedTest:true});
  let ledger:any;const score=await strength.computeStrengthIndexAt(f.now,28,{onEvidence:(e:any)=>{ledger=e;}});
  const sets=await f.db.sets.where('sessionId').equals(imported.sessionId).toArray();
  return{before,after:await f.db.trackPrs.get('bench'),fresh:await f.db.trackPrs.get('fresh-track'),assisted:await f.db.trackPrs.get('assisted'),imported,sets,ledger,score,
   zeroScored:strength.computeScoredE1RM(0,1),bodyweightEffective:strength.calcEffectiveStrengthWeightLb(0,'Pull Up',180)};
 });
 expect(result.after).toEqual(result.before);expect(result.assisted).toBeUndefined();expect(result.zeroScored).toBe(0);
 expect(result.bodyweightEffective).toBe(180); // Zero EXTERNAL load is not zero effective bodyweight resistance.
 expect(result.ledger.observations.every((r:any)=>Number.isFinite(r.scoredE1RM)&&r.scoredE1RM>0)).toBe(true);
 expect(result.ledger.observations.some((r:any)=>result.sets.some((s:any)=>s.id===r.setId))).toBe(false);
 // Accepted raw-load PR semantics permit zero first-record initialization, but never a zero e1RM award.
 expect(result.fresh).toMatchObject({bestWeightValue:0,bestWeightReps:1,bestVolumeValue:0});expect(result.fresh!.bestE1RMValue).toBeUndefined();
 expect(result.imported.prEvaluation.hits.map((h:any)=>({trackId:h.trackId,hits:h.hits}))).toEqual([{trackId:'fresh-track',hits:['volume','weight']}]);
 fs.writeFileSync(`${DIR}/zero-load-safeguards-${info.project.name}.json`,JSON.stringify(result,null,2));
});
test.beforeEach(async({page})=>{
 fs.mkdirSync(DIR,{recursive:true});
 await page.addInitScript(now=>{Date.now=()=>now;},NOW);
 await page.route('**/__e22',r=>r.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1">Isolated Coach Handoff verification'}));
 await page.goto('/__e22');
 await page.evaluate(async now=>{
  const {db}=await import('/src/db.ts'),repo=await import('/src/domain/sets/trainingIntentRepository.ts');
  await db.open();await db.transaction('rw',db.tables,async()=>{for(const table of db.tables)await table.clear();});
  const ordinary={objective:'ordinary',exposure:'productive',executionStandard:{kind:'unknown'}};
  const spec=[['bench','Bench Press','weightedReps','reps'],['pull','Pull Up','repsOnly','reps'],['weighted','Weighted Pull Up','weightedReps','reps'],['assisted','Assisted Pull Up','weightedReps','reps'],['plank','Plank','timeSeconds','time'],['hold','Loaded Hold','timeSeconds','time'],['carry','Farmer Carry','weightedReps','distance'],['walk','Walk','repsOnly','distance']];
  for(const [id,name,trackingMode,metricMode]of spec){
   await db.exercises.add({id,name,normalizedName:name.toLowerCase(),equipmentTags:[],createdAt:1,metricMode,movementPattern:id==='carry'?'carry':'push',movementTaxonomy:{taxonomyVersion:'1.1.0',disposition:'pattern',pattern:id==='carry'?'carry':'horizontal_push',exerciseLaterality:'bilateral',provenance:'reviewed_catalog_mapping'}} as any);
   await db.tracks.add({id,exerciseId:id,displayName:name,trackingMode,trackType:id==='walk'?'conditioning':'hypertrophy',warmupSetsDefault:0,workingSetsDefault:1,repMin:8,repMax:12,restSecondsDefault:0,weightJumpDefault:5,createdAt:1} as any);
  }
  const records=async()=>Object.fromEntries(await Promise.all(db.tables.map(async t=>[t.name,await t.toArray()])));
  const {setAICoachingProtocol}=await import('/src/domain/coaching/aiCoachingProtocol.ts');
  await setAICoachingProtocol('My saved customized coaching instructions. Preserve this exact text.');
  const v2=await import('/src/domain/import/ifWorkoutV2.ts');
  const bind=(text:string)=>v2.parseIfWorkoutV2(text).exercises.map((e:any,exerciseIndex:number)=>({exerciseIndex,trackId:spec.find(s=>s[1]===e.name)![0],exerciseId:spec.find(s=>s[1]===e.name)![0]}));
  (window as any).__e22={db,repo,ordinary,records,v2,bind,now};
 },NOW);
});

test('every isolated instruction example parses and validates explicit identities read-only',async({page},info)=>{
 const result=await page.evaluate(async()=>{
  const f=(window as any).__e22;
  const {ISOLATED_V2_RETURN_EXAMPLES,getGymCoachReturnInstructions}=await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
  const out=[];
  for(const original of ISOLATED_V2_RETURN_EXAMPLES){
   // Example 2's declared fixture identity is explicit, never inferred from its name.
   await f.db.exercises.put({...await f.db.exercises.get('bench'),id:'example-bench',normalizedName:'example bench'});
   await f.db.tracks.put({...await f.db.tracks.get('bench'),id:'example-track',exerciseId:'example-bench'});
   const bindings=f.bind(original).map((b:any)=>original.includes('confirmed-cohort')&&b.exerciseId==='bench'?{...b,exerciseId:'example-bench',trackId:'example-track'}:b);
   const before=JSON.stringify(await f.records()),preview=await f.v2.previewIfWorkoutV2(original,bindings);
   let missing='',wrong='';try{await f.v2.previewIfWorkoutV2(original,[]);}catch(e){missing=String(e);}
   try{await f.v2.previewIfWorkoutV2(original,bindings.map((b:any)=>({...b,exerciseId:'invented'})));}catch(e){wrong=String(e);}
   out.push({text:original,bindings,preview,readOnly:before===JSON.stringify(await f.records()),missing,wrong});
  }
  return{instructions:getGymCoachReturnInstructions(),examples:out};
 });
 for(const row of result.examples){expect(row.readOnly).toBe(true);expect(row.missing).toContain('binding');expect(row.wrong).toContain('binding');expect(row.preview.occurrences.length).toBeGreaterThan(0);}
 expect(result.instructions).toContain('IF WORKOUT VERSION 2 RETURN CONTRACT');
 expect(result.instructions).not.toContain('DEV/E2E only');
 fs.writeFileSync(`${DIR}/verified-instructions-${info.project.name}.json`,JSON.stringify(result,null,2));
});

test('mixed measurement facts, raw notes, references and deterministic scope reconstruct exactly',async({page},info)=>{
 const result=await page.evaluate(async()=>{
  const f=(window as any).__e22;
  const {ISOLATED_V2_RETURN_EXAMPLES}=await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
  const text=ISOLATED_V2_RETURN_EXAMPLES[0],imported=await f.v2.importIfWorkoutV2ForIsolatedTest(text,f.bind(text),{isolatedTest:true});
  const previousText=text.replace('Session: Confirmed mixed workout example','Session: Previous R90').replace('Date: 2026-11-27','Date: 2026-07-30');
  const previous=await f.v2.importIfWorkoutV2ForIsolatedTest(previousText,f.bind(previousText),{isolatedTest:true});
  const expiredText=text.replace('Session: Confirmed mixed workout example','Session: Expired').replace('Date: 2026-11-27','Date: 2025-01-01');
  const expired=await f.v2.importIfWorkoutV2ForIsolatedTest(expiredText,f.bind(expiredText),{isolatedTest:true});
  await f.db.exercises.update('bench',{name:'Bench | "quoted"\n é🙂'}); // Source identity is still exact, never re-resolved from presentation text.
  Date.now=()=>f.now+7200000;
  const {buildCoachExportMetrics}=await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
  const {buildCoachStateFromExportMetrics}=await import('/src/lib/coachState/buildCoachState.ts');
  const {buildCoachReport}=await import('/src/lib/coachReport/buildCoachReport.ts');
  const {formatStructuredTrainingEvidence}=await import('/src/lib/coachReport/formatStructuredTrainingEvidence.ts');
  const {buildStructuredTrainingEvidence}=await import('/src/lib/coachExport/structuredTrainingEvidence.ts');
  const {buildTrainingExposureEvidence}=await import('/src/domain/training/trainingExposureEvidence.ts');
  const metrics=await buildCoachExportMetrics(),report=buildCoachReport({metrics,coachState:buildCoachStateFromExportMetrics(metrics)});
  const input={...await f.repo.readTrainingIntentRecords(),asOf:Date.now()},before=JSON.stringify(input);
  const evidence=buildStructuredTrainingEvidence(input,metrics.trainingExposureEvidence!,metrics.recentSessionNoteEvidence??[]);
  const aging={...input,asOf:input.asOf+400*86400000};
  const absent=buildStructuredTrainingEvidence(aging,buildTrainingExposureEvidence(aging),[]);
  const original=evidence!.rows.find(r=>r.identity.canonicalExerciseId==='bench')!;
  original.measurement.weight=999999;
  if(original.provenance.snapshot?.performedExercise)original.provenance.snapshot.performedExercise.objective='technique_development';
  return{metrics,report,imported,previous,expired,storedSets:input.sets,unchanged:before===JSON.stringify(input),absent,block:formatStructuredTrainingEvidence(report.structuredTrainingEvidence,report.recentSessionObservations).join('\n')};
 });
 expect(result.unchanged).toBe(true);expect(result.absent).toBeUndefined();
 const evidence=result.metrics.structuredTrainingEvidence!,rows=evidence.rows;
 expect(decodeStructuredTrainingEvidence(result.block)).toEqual(evidence);
 expect(rows.find(r=>r.identity.canonicalExerciseId==='assisted')).toMatchObject({measurement:{weight:-40,reps:8,rir:3},loadMeaning:'assistance',eligibility:{prCandidate:{eligible:false}}});
 expect(rows.find(r=>r.identity.canonicalExerciseId==='hold')).toMatchObject({measurement:{weight:50,seconds:30}});
 expect(rows.find(r=>r.identity.canonicalExerciseId==='plank')).toMatchObject({measurement:{seconds:30}});
 expect(rows.find(r=>r.identity.canonicalExerciseId==='carry')).toMatchObject({measurement:{weight:50,distance:20,distanceUnit:'m'}});
 expect(rows.filter(r=>['hold','plank','carry'].includes(r.identity.canonicalExerciseId!)).every(r=>!('reps'in r.measurement)&&!r.eligibility.prCandidate.eligible)).toBe(true);
 expect(rows.some(row=>row.session.id===result.previous.sessionId)).toBe(true);expect(rows.some(row=>row.session.id===result.expired.sessionId)).toBe(false);
 expect(rows.find(row=>row.identity.canonicalExerciseId==='bench')!.identity.exerciseName).toBe('Bench | "quoted"\n é🙂');
 for(const row of rows){const set=result.storedSets.find(s=>s.id===row.setId)!;
  expect(row.measurement).toEqual(Object.fromEntries(['weight','reps','seconds','distance','distanceUnit','rir','setType'].filter(k=>(set as any)[k]!==undefined).map(k=>[k,(set as any)[k]])));
  expect(row.completedAt).toBe(set.completedAt);
 }
 fs.writeFileSync(`${DIR}/measurements-${info.project.name}.json`,JSON.stringify(result,null,2));
});

test('normal Gym completion through structured handoff to identity-bound atomic V2 import',async({page},info)=>{
 test.setTimeout(120000);
 await page.evaluate(async()=>{
  const f=(window as any).__e22;
  await f.db.templates.add({id:'template',name:'Coach roundtrip',createdAt:1});
  await f.db.sessions.add({id:'gym',templateId:'template',templateName:'Coach roundtrip',startedAt:f.now-3600000,notes:'Verbatim session note é🙂\nSame words remain separate observations.'});
  await f.db.sessionItems.add({id:'occ',sessionId:'gym',trackId:'bench',orderIndex:0,createdAt:1});await f.repo.setOccurrenceTrainingIntent('occ',f.ordinary);
  await f.repo.addTrainingIntentSet({id:'ordinary',sessionId:'gym',trackId:'bench',setType:'working',createdAt:f.now-1800000},'occ');
  let seq=0;
  for(const [id,override]of [['technique',{objective:'technique_development'}],['practice',{objective:'technique_development',exposure:'practice'}],['control',{exposure:'control'}],['unspecified',{objective:'unspecified'}],['known',{executionStandard:{kind:'cohort',exerciseId:'bench',cohortId:'confirmed'}}]] as const){
   await f.repo.addTrainingIntentSet({id,sessionId:'gym',trackId:'bench',setType:'working',weight:100,reps:8,rir:2,notes:'Same words remain separate observations.',createdAt:f.now-1700000+seq++,completedAt:f.now-1700000},'occ',override);
  }
 });
 await page.goto('/gym/gym');
 for(const [name,value]of [['weight','135'],['reps','8'],['rir','2']]){
  await page.getByRole('textbox',{name,exact:true}).first().click();const pad=page.getByTestId('numeric-pad');await expect(pad).toBeVisible();
  for(const key of value)await pad.getByRole('button',{name:key,exact:true}).click();await page.getByTestId('gym-weight-accessory-dismiss').click();
 }
 await page.getByLabel('Complete set',{exact:true}).first().click({force:true});
 await expect.poll(()=>page.evaluate(async()=> (await (await import('/src/db.ts')).db.sets.get('ordinary'))?.completedAt)).toBeTruthy();
 await page.getByRole('button',{name:/Finish Session/i}).last().click();await expect(page).toHaveURL(/\/complete\/gym/);
 await expect(page.getByRole('heading',{name:'Committed PR awards'})).toBeVisible();
 await page.screenshot({path:`${DIR}/gym-completed-${info.project.name}.png`});
 await page.goto('/__e22');
 const result=await page.evaluate(async()=>{
  const f=(window as any).__e22 ?? {db:(await import('/src/db.ts')).db};
  const repo=await import('/src/domain/sets/trainingIntentRepository.ts');
  // Change prospective defaults after completion; frozen contexts must win.
  await repo.setOccurrenceTrainingIntent('occ',{objective:'technique_development',exposure:'productive',executionStandard:{kind:'unknown'}});
  // Malformed persisted context is diagnostic evidence, never legacy fallback.
  const source=await f.db.sets.get('ordinary');
  await f.db.sets.put({...source,id:'invalid',createdAt:source.createdAt+100,trainingIntent:{...source.trainingIntent,snapshot:{...source.trainingIntent.snapshot,context:{}}}});
  const {buildCoachExportMetrics}=await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
  const {buildCoachStateFromExportMetrics}=await import('/src/lib/coachState/buildCoachState.ts');
  const {buildCoachReport}=await import('/src/lib/coachReport/buildCoachReport.ts');
  const {formatCoachExportText}=await import('/src/lib/coachExport/formatCoachExportText.ts');
  const {formatStructuredTrainingEvidence}=await import('/src/lib/coachReport/formatStructuredTrainingEvidence.ts');
  const v2=await import('/src/domain/import/ifWorkoutV2.ts');
  const all=async()=>Object.fromEntries(await Promise.all(f.db.tables.map(async(t:any)=>[t.name,await t.toArray()])));
  await buildCoachExportMetrics();const before=JSON.stringify(await all());
  const metrics=await buildCoachExportMetrics(),state=buildCoachStateFromExportMetrics(metrics),report=buildCoachReport({metrics,coachState:state,generatedAt:Date.now()}),text=formatCoachExportText(metrics);
  const readOnly=before===JSON.stringify(await all());
  const {getGymCoachReturnInstructions}=await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
  const {getAICoachingProtocol}=await import('/src/domain/coaching/aiCoachingProtocol.ts');
  const {buildGymCoachHandoff}=await import('/src/domain/coaching/gymCoachHandoff.ts');
  const saved=await getAICoachingProtocol(),handoff=buildGymCoachHandoff({coachingInstructions:saved.instructionText,todayIntent:{assignment:'Confirmed session',completed:true},coachExportText:text,workoutReturnInstructions:getGymCoachReturnInstructions()});
  // Deterministic confirmed return fixture, not a claim of actual model interpretation.
  const returned='IF Workout\nFormat Version: 2\nSession: Separate confirmed workout\nDate: 2026-11-27\nStart: 09:00\nEnd: 09:45\nBench Press\nObjective: Ordinary\nExposure: productive\nwork 145x8 @2 | Verbatim set é🙂\nObjective: Technique\nwork 155x8 @3\npractice 95x5\ncorrective 45x8\nObjective: Unspecified\nwork 100x8\nwork 150x8 ; Intent: {"objective":"ordinary"}\nExecution: {"kind":"cohort","exerciseId":"bench","cohortId":"confirmed"}\nwork 160x8\nSession Notes:\nVerbatim session é🙂\nObjective: Technique is human prose here.';
  const bindings=[{exerciseIndex:0,exerciseId:'bench',trackId:'bench'}];
  const invalidState=JSON.stringify(await all());let invalidImport='';
  try{await v2.importIfWorkoutV2ForIsolatedTest(returned,bindings,{isolatedTest:true});}catch(e){invalidImport=String(e);}
  const invalidRollback=invalidState===JSON.stringify(await all());
  // Remove only the deliberately corrupt diagnostic fixture before the valid
  // round trip. Repository integrity validation correctly refuses it globally.
  await f.db.sets.delete('invalid');
  const pre=JSON.stringify(await all()),preview=await v2.previewIfWorkoutV2(returned,bindings),previewReadOnly=pre===JSON.stringify(await all());
  const imported=await v2.importIfWorkoutV2ForIsolatedTest(returned,bindings,{isolatedTest:true}),committed=await all();
  let duplicate='';try{await v2.importIfWorkoutV2ForIsolatedTest(returned,bindings,{isolatedTest:true});}catch(e){duplicate=String(e);}
  return{metrics,state,report,text,handoff,readOnly,previewReadOnly,invalidImport,invalidRollback,saved,returned,bindings,preview,imported,committed,duplicate,duplicateUnchanged:JSON.stringify(committed)===JSON.stringify(await all()),block:formatStructuredTrainingEvidence(report.structuredTrainingEvidence,report.recentSessionObservations).join('\n')};
 });
 expect(result.readOnly&&result.previewReadOnly&&result.duplicateUnchanged).toBe(true);expect(result.duplicate).toContain('Duplicate');
 expect(result.invalidImport).toContain('Snapshot context');expect(result.invalidRollback).toBe(true);
 expect(result.metrics.structuredTrainingEvidence).toEqual(result.state.structuredTrainingEvidence);expect(result.state.structuredTrainingEvidence).toEqual(result.report.structuredTrainingEvidence);
 expect(decodeStructuredTrainingEvidence(result.block)).toEqual(result.metrics.structuredTrainingEvidence);
 const exposureText=result.text.slice(result.text.lastIndexOf('\nTraining Exposure\n')+1,result.text.indexOf('\nStructured completed observations\n'));
 expect(decodeCompactTrainingExposure(exposureText)).toEqual({scope:'daily_5_windows_v1',...expectedDaily(result.metrics.trainingExposureEvidence,result.report)});
 const rows=result.metrics.structuredTrainingEvidence!.rows,byId=(id:string)=>rows.find((r:any)=>r.setId===id)!;
 expect(byId('ordinary').context?.objective).toBe('ordinary');expect(byId('ordinary').provenance.snapshot?.performedExercise?.objective).toBe('ordinary');
 expect(byId('technique').eligibility.exposureEvent?.kind).toBe('working');expect(byId('technique').eligibility.prCandidate.eligible).toBe(false);
 expect(byId('practice').eligibility.exposureEvent?.kind).toBe('control');expect(byId('control').eligibility.exposureEvent?.kind).toBe('control');
 expect(byId('invalid').context?.source).toBe('invalid_structured');expect(byId('invalid').eligibility.prCandidate.eligible).toBe(false);
 expect(byId('known').eligibility.prCohortSupport.compatible).toBe(false);
 expect(result.saved.instructionText).toBe('My saved customized coaching instructions. Preserve this exact text.');
 expect(result.handoff.split(result.text.trim())).toHaveLength(2);
 const importedSession=result.committed.sessions.find((s:any)=>s.id===result.imported.sessionId);
 expect(JSON.parse(importedSession!.prsJson!)).toEqual(result.imported.prEvaluation.hits);
 expect(result.imported.prEvaluation.hits).toHaveLength(1);
 expect(result.committed.trackPrs.find((p:any)=>p.trackId==='bench')).toMatchObject({bestWeightValue:150,bestWeightSessionId:result.imported.sessionId});
 for(const line of result.block.split('\n').filter(line=>/^SN\d+ = /.test(line))){const reference=JSON.parse(line.split(' = ')[1]);expect(result.report.recentSessionObservations![reference[1]-1].evidenceId).toBe(reference[0]);}
 fs.writeFileSync(`${DIR}/roundtrip-${info.project.name}.json`,JSON.stringify(result,null,2));
 fs.writeFileSync(`${DIR}/structured-export-${info.project.name}.txt`,result.text);fs.writeFileSync(`${DIR}/structured-handoff-${info.project.name}.txt`,result.handoff);
 // Strict semantic replay into a fresh ISOLATED workout database. In the real
 // workflow the directly logged Gym session must never be imported a second time.
 const valid=decodeStructuredTrainingEvidence(result.block)!.rows.filter((row:any)=>row.context?.source==='structured');
 const sourceFacts=valid.map((row:any)=>({measurement:row.measurement,objective:row.context.objective,exposure:row.context.exposure,executionStandard:row.context.executionStandard,
  setNote:result.report.recentSessionObservations!.find(note=>note.setId===row.setId)?.rawText??null}));
 const sessionNote=result.report.recentSessionObservations!.find(note=>note.sourceKind==='session_note'&&note.sessionId==='gym')!.rawText;
 const identicalReturn=['IF Workout','Format Version: 2','Session: Coach roundtrip','Date: 2026-11-27','Start: 07:51','End: 08:51','Bench Press',...sourceFacts.map((fact:any)=>
  `work ${fact.measurement.weight}x${fact.measurement.reps}${fact.measurement.rir===undefined?'':` @${fact.measurement.rir}`} ; Intent: ${JSON.stringify({objective:fact.objective,exposure:fact.exposure,executionStandard:fact.executionStandard})}${fact.setNote===null?'':` | ${fact.setNote}`}`),'Session Notes:',sessionNote].join('\n');
 const paired=await page.evaluate(async({text,sourceFacts})=>{
  const {db}=await import('/src/db.ts'),v2=await import('/src/domain/import/ifWorkoutV2.ts');
  await db.transaction('rw',[db.sessions,db.sessionItems,db.sets,db.trackPrs],async()=>{for(const table of [db.sessions,db.sessionItems,db.sets,db.trackPrs])await table.clear();});
  await db.sessions.add({id:'separate-baseline',startedAt:1,endedAt:2});
  await db.sets.add({id:'baseline-set',sessionId:'separate-baseline',trackId:'bench',setType:'working',weight:100,reps:8,createdAt:1});
  await(await import('/src/prs.ts')).computeAndStorePRsForSession('separate-baseline');
  const bindings=[{exerciseIndex:0,exerciseId:'bench',trackId:'bench'}];
  const records=async()=>JSON.stringify(await Promise.all(db.tables.map(t=>t.toArray())));
  const before=await records(),preview=await v2.previewIfWorkoutV2(text,bindings),previewReadOnly=before===await records();
  const imported=await v2.importIfWorkoutV2ForIsolatedTest(text,bindings,{isolatedTest:true});
  const {buildCoachExportMetrics}=await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
  const {buildCoachStateFromExportMetrics}=await import('/src/lib/coachState/buildCoachState.ts');
  const {buildCoachReport}=await import('/src/lib/coachReport/buildCoachReport.ts');
  const metrics=await buildCoachExportMetrics(),report=buildCoachReport({metrics,coachState:buildCoachStateFromExportMetrics(metrics)});
  const importedFacts=report.structuredTrainingEvidence!.rows.map(row=>({measurement:row.measurement,objective:row.context!.objective,exposure:row.context!.exposure,executionStandard:row.context!.executionStandard,setNote:report.recentSessionObservations!.find(note=>note.setId===row.setId)?.rawText??null}));
  return{text,sourceFacts,importedFacts,preview,previewReadOnly,imported,session:await db.sessions.get(imported.sessionId),pr:await db.trackPrs.get('bench'),sets:await db.sets.where('sessionId').equals(imported.sessionId).toArray(),separateIsolatedDatabase:true};
 },{text:identicalReturn,sourceFacts});
 expect(paired.previewReadOnly).toBe(true);expect(paired.importedFacts).toEqual(sourceFacts);expect(paired.session!.notes).toBe(sessionNote);
 expect(paired.pr).toMatchObject({bestWeightValue:135,bestWeightSessionId:paired.imported.sessionId});
 expect(paired.sets.every(set=>set.completedAt===paired.session!.endedAt&&set.trainingIntent?.snapshot?.operation==='completion')).toBe(true);
 expect(JSON.parse(paired.session!.prsJson!)).toEqual(paired.imported.prEvaluation.hits);
 fs.writeFileSync(`${DIR}/exact-factual-replay-${info.project.name}.json`,JSON.stringify(paired,null,2));
 // Actual Start-page one-action copy uses the isolated V2 instructions and complete evidence once.
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{(window as any).__handoffCopy=text;}}}));
 await page.goto('/');const card=page.getByTestId('gym-coach-handoff');
 await card.getByRole('button',{name:'Copy Gym Coach Handoff'}).click();await expect(card.getByRole('status')).toContainText('Gym Coach Handoff copied');
 await card.getByRole('button',{name:'Advanced / Preview'}).click();const copied=await page.evaluate(()=>(window as any).__handoffCopy);
 expect(copied).toBe(await card.getByLabel('Gym Coach Handoff preview').inputValue());expect(copied).toContain('IF WORKOUT VERSION 2');expect(copied).toContain('Structured completed observations');
 await card.getByRole('button',{name:'Copy Gym Coach Handoff'}).scrollIntoViewIfNeeded();await page.screenshot({path:`${DIR}/start-copy-${info.project.name}.png`});
 fs.writeFileSync(`${DIR}/actual-start-copy-${info.project.name}.json`,JSON.stringify({exact:true,characters:copied.length,contextCount:copied.split('COACH CONTEXT\n').length-1,physicalIphoneAcceptance:false},null,2));
});
