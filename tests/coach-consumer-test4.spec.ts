import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {test4Bindings,test4Prompt,test4Reference} from './fixtures/coach-consumer-test4';
const DIR=process.env.IRONFORGE_I7E22_DIRECTORY??`${process.env.TEMP}/ironforge-i7e22a-review`;

test('Test 4 disposable explicit-bound preview and optional atomic import',async({page},info)=>{
 test.setTimeout(60000);
 fs.mkdirSync(DIR,{recursive:true});
 fs.writeFileSync(`${DIR}/test4-prompt.txt`,test4Prompt);
 fs.writeFileSync(`${DIR}/test4-bindings.json`,JSON.stringify(test4Bindings,null,2));
 const actual=!!process.env.IRONFORGE_TEST4_RESPONSE;
 if(actual&&!process.env.IRONFORGE_TEST4_BINDINGS)throw new Error('Actual consumer validation requires the separately user-confirmed IRONFORGE_TEST4_BINDINGS file.');
 // Never substitute the calibration response when an actual response path is supplied.
 const text=actual?fs.readFileSync(process.env.IRONFORGE_TEST4_RESPONSE!,'utf8'):test4Reference;
 const bindings=process.env.IRONFORGE_TEST4_BINDINGS?JSON.parse(fs.readFileSync(process.env.IRONFORGE_TEST4_BINDINGS,'utf8')):test4Bindings;
 const commit=process.env.IRONFORGE_TEST4_COMMIT==='1';
 await page.route('**/__consumer-test4',r=>r.fulfill({contentType:'text/html',body:'Disposable Test 4 verification only'}));
 await page.goto('/__consumer-test4');
 const result:any=await page.evaluate(async({text,bindings})=>{
  const {db}=await import('/src/db.ts'),v2=await import('/src/domain/import/ifWorkoutV2.ts');
  const {V2_ISOLATED_IMPORT_ENABLED}=await import('/src/domain/import/isolatedStructuredTrainingCapability.ts');
  if(!V2_ISOLATED_IMPORT_ENABLED)throw new Error('Test requires isolated DEV + VITE_E2E=1.');
  await db.open();await db.transaction('rw',db.tables,async()=>{for(const table of db.tables)await table.clear();});
  // This database lives only in Playwright's fresh disposable browser context.
  for(const [id,name,trackingMode,metricMode]of [['bench','Bench Press','weightedReps','reps'],['assisted','Assisted Pull Up','weightedReps','reps'],['plank','Plank','timeSeconds','time'],['carry','Farmer Carry','weightedReps','distance']]){
   await db.exercises.add({id,name,normalizedName:name.toLowerCase(),metricMode,createdAt:1,equipmentTags:[],movementPattern:id==='carry'?'carry':'push'} as any);
   await db.tracks.add({id,exerciseId:id,displayName:name,trackingMode,trackType:'hypertrophy',createdAt:1,warmupSetsDefault:0,workingSetsDefault:1,repMin:1,repMax:12,restSecondsDefault:0,weightJumpDefault:5} as any);
  }
  await db.sessions.add({id:'test4-baseline',startedAt:1,endedAt:2});
  await db.sets.add({id:'test4-baseline-set',sessionId:'test4-baseline',trackId:'bench',setType:'working',weight:100,reps:8,createdAt:1});
  await(await import('/src/prs.ts')).computeAndStorePRsForSession('test4-baseline');
  const records=async()=>Object.fromEntries(await Promise.all(db.tables.map(async t=>[t.name,await t.toArray()])));
  const before=JSON.stringify(await records());
  let preview:any;
  try{preview=await v2.previewIfWorkoutV2(text,bindings);}catch(e){return{error:String(e),unchanged:before===JSON.stringify(await records())};}
  const readOnly=before===JSON.stringify(await records());
  let missing='',wrong='';try{await v2.previewIfWorkoutV2(text,[]);}catch(e){missing=String(e);}
  try{await v2.previewIfWorkoutV2(text,bindings.map((b:any)=>({...b,exerciseId:'wrong-exercise'})));}catch(e){wrong=String(e);}
  (window as any).__consumerTest4Commit=async()=>{
  // Inject failure AFTER PR writes, when session award evidence is persisted.
  const hook=(mods:any)=>{if('prsJson'in mods)throw new Error('Test4 injected session PR evidence failure');};
  db.sessions.hook('updating',hook);
  let failure='';try{await v2.importIfWorkoutV2ForIsolatedTest(text,bindings,{isolatedTest:true});}catch(e){failure=String(e);}finally{db.sessions.hook('updating').unsubscribe(hook);}
  const rolledBack=before===JSON.stringify(await records());
  if(!rolledBack)throw new Error('Complete database rollback failed; stopping before retry.');
  const imported=await v2.importIfWorkoutV2ForIsolatedTest(text,bindings,{isolatedTest:true});
  const committed=await records(),session=await db.sessions.get(imported.sessionId);
  const {resolveCanonicalPerformedTrainingContext}=await import('/src/domain/sets/canonicalPerformedTrainingContext.ts');
  const persistedFacts=committed.sets.filter((s:any)=>s.sessionId===imported.sessionId).sort((a:any,b:any)=>a.createdAt-b.createdAt).map((s:any)=>{
   const track=committed.tracks.find((t:any)=>t.id===s.trackId)!;
   const context=resolveCanonicalPerformedTrainingContext({set:s,track,exerciseId:track.exerciseId,sessionItems:committed.sessionItems}).resolution;
   return{fields:Object.fromEntries(['setType','weight','reps','rir','seconds','distance','distanceUnit','notes'].filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]])),
    objective:context.objective,exposure:context.exposure,executionStandard:context.executionStandard};
  });
  let duplicate='';try{await v2.importIfWorkoutV2ForIsolatedTest(text,bindings,{isolatedTest:true});}catch(e){duplicate=String(e);}
  return{failure,rolledBack,imported,committed,session,persistedFacts,duplicate,duplicateUnchanged:JSON.stringify(committed)===JSON.stringify(await records())};
  };
  return{preview,readOnly,missing,wrong,unchanged:before===JSON.stringify(await records())};
 },{text,bindings});
 fs.writeFileSync(`${DIR}/test4-${actual?'actual-consumer':'engineering-calibration'}-${commit?'import':'preview'}-${info.project.name}.json`,JSON.stringify({actualConsumerResponse:actual,commit,text,bindings,result},null,2));
 expect(result.error??'').toBe('');expect(result.readOnly).toBe(true);expect(result.missing).toContain('binding');expect(result.wrong).toContain('binding');
 const p=result.preview!;
 expect([p.workout.session,p.workout.date,p.workout.start,p.workout.end]).toEqual(['E22a consumer Test 4','2026-11-27','10:00','10:45']);
 expect(p.workout.notes).toBe('Synthetic Test 4 — not production history.\nObjective: Technique is a human note here.');
 expect(p.occurrences.map((o:any)=>o.exercise.name)).toEqual(['Bench Press','Assisted Pull Up','Plank','Farmer Carry']);
 const rows=p.occurrences.flatMap((o:any)=>o.observations);
 expect(rows.map((r:any)=>r.fields)).toEqual([
  {setType:'warmup',weight:45,reps:10},{setType:'working',weight:145,reps:8,rir:2,notes:'Confirmed ordinary é🙂'},
  {setType:'working',weight:155,reps:8,rir:3},{setType:'working',weight:95,reps:5,rir:4},{setType:'working',weight:45,reps:8,rir:4},
  {setType:'working',weight:100,reps:8,rir:2},{setType:'working',weight:150,reps:8,rir:2},{setType:'working',weight:160,reps:8,rir:2},
  {setType:'drop',weight:115,reps:10},{setType:'working',weight:-40,reps:8,rir:3},{setType:'working',seconds:30},{setType:'working',weight:50,distance:20,distanceUnit:'m'},
 ]);
 expect(rows.map((r:any)=>[r.resolution.objective,r.resolution.exposure])).toEqual([
  ['ordinary','productive'],['ordinary','productive'],['technique_development','productive'],['technique_development','practice'],['ordinary','control'],['unspecified','productive'],['ordinary','productive'],['ordinary','productive'],['ordinary','productive'],['ordinary','productive'],['ordinary','productive'],['ordinary','productive']
 ]);
 expect(rows[6].override).toEqual({objective:'ordinary'});
 expect(rows[7].resolution.executionStandard).toEqual({kind:'cohort',exerciseId:'bench',cohortId:'confirmed'});
 expect(rows[8].resolution.executionStandard).toEqual({kind:'unknown'});
 if(!commit){expect(result.unchanged).toBe(true);return;}
 // Facts and bindings have all passed before invoking any import operation.
 Object.assign(result,await page.evaluate(()=>(window as any).__consumerTest4Commit()));
 fs.writeFileSync(`${DIR}/test4-${actual?'actual-consumer':'engineering-calibration'}-import-${info.project.name}.json`,JSON.stringify({actualConsumerResponse:actual,commit,text,bindings,result},null,2));
 expect(result.rolledBack&&result.duplicateUnchanged).toBe(true);expect(result.failure).toContain('injected');expect(result.duplicate).toContain('Duplicate');
 expect(result.imported!.setCount).toBe(12);expect(result.imported!.prEvaluation.hits).toHaveLength(1);
 expect(result.imported!.prEvaluation.hits[0]).toMatchObject({trackId:'bench',hits:['volume','weight','e1rm'],weight:{weight:150,reps:8}});
 expect(JSON.parse(result.session!.prsJson!)).toEqual(result.imported!.prEvaluation.hits);
 expect(result.persistedFacts).toEqual(rows.map((r:any)=>({fields:r.fields,objective:r.resolution.objective,exposure:r.resolution.exposure,executionStandard:r.resolution.executionStandard})));
 expect(result.session.notes).toBe(p.workout.notes);
 const sets=result.committed!.sets.filter((s:any)=>s.sessionId===result.imported!.sessionId);
 expect(sets).toHaveLength(12);expect(sets.every((s:any)=>s.completedAt===result.session!.endedAt&&s.trainingIntent.snapshot.operation==='completion')).toBe(true);
 expect(result.committed!.trackPrs).toHaveLength(1);
});
