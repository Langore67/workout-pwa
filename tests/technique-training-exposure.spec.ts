import { test, expect } from '@playwright/test';
import { resolveCanonicalPerformedTrainingContext } from '../src/domain/sets/canonicalPerformedTrainingContext';
import { buildTrainingExposureEventSource, buildTrainingExposureContext } from '../src/domain/training/trainingExposureContext';
import { buildTrainingExposureComparisons } from '../src/domain/training/trainingExposureComparisons';
import { resolvePerformedSetIntent } from '../src/domain/sets/performedSetIntent';
import type { Exercise, Track, SessionItem, SetEntry } from '../src/db';
import type { TechniqueDesignation } from '../src/domain/sets/techniqueTrainingContract';
const asOf = new Date(2026,10,27,8,51).getTime();
function fixture(designation: TechniqueDesignation = {objective:'technique_development',exposure:'productive'}, type: SetEntry['setType'] = 'working') {
  const exercise = {id:'rdl',name:'Romanian Deadlift',equipmentTags:[],createdAt:1} as Exercise;
  const track = {id:'track',exerciseId:'rdl',trackType:'hypertrophy'} as Track;
  const item = {id:'item',sessionId:'session',trackId:'track',trainingIntent:{contractVersion:'1.0.0',exerciseId:'rdl',designation}} as SessionItem;
  const set = {id:'set',sessionId:'session',trackId:'track',setType:type,reps:12,weight:125,rir:2,completedAt:asOf,createdAt:1,trainingIntent:{contractVersion:'1.0.0',occurrenceId:'item',snapshot:{capturedAt:asOf,operation:'completion',context:{exerciseId:'rdl',set:{setType:type},track:{trackType:'hypertrophy'},performedExercise:designation}}}} as SetEntry;
  return {set,track,item,args:{sessions:[{id:'session',startedAt:1,endedAt:asOf}],sets:[set],tracks:[track],exercises:[exercise],sessionItems:[item],asOf}};
}
for (const objective of ['ordinary','technique_development'] as const) for (const exposure of ['productive','practice','control','conditioning','test'] as const) for (const type of ['working','drop','failure','warmup'] as const) {
 test(`${objective} ${exposure} ${type} exclusive eligibility`,()=>{
   const f=fixture({objective,exposure},type),events=buildTrainingExposureEventSource(f.args).events;
   const expected=type==='warmup'||['conditioning','test'].includes(exposure)?[]:[exposure==='productive'?type:'control'];
   expect(events.map(e=>e.kind)).toEqual(expected);
   if(events.length)expect(events[0].trainingContext?.resolution).toMatchObject({objective,exposure,executionStandard:{kind:'unknown'}});
   expect(resolvePerformedSetIntent(f.set,f.track)).toBe(type); // legacy consumer isolation
 });
}
test('snapshot, inheritance, overrides, diagnostics and corruption fail closed',()=>{
 const f=fixture();
 f.item.trainingIntent!.designation={objective:'ordinary',exposure:'practice'};
 expect(resolveCanonicalPerformedTrainingContext({set:f.set,track:f.track,exerciseId:'rdl',sessionItems:[f.item]}).resolution).toMatchObject({objective:'technique_development',exposure:'productive'});
 expect(buildTrainingExposureEventSource(f.args).events).toHaveLength(1);
 delete f.set.completedAt;delete f.set.trainingIntent!.snapshot;
 expect(resolveCanonicalPerformedTrainingContext({set:f.set,track:f.track,exerciseId:'rdl',sessionItems:[f.item]}).resolution).toMatchObject({objective:'ordinary',exposure:'practice'});
 expect(buildTrainingExposureEventSource(f.args).events).toEqual([]);
 f.set.completedAt=asOf;
 const bad=resolveCanonicalPerformedTrainingContext({set:f.set,track:f.track,exerciseId:'rdl',sessionItems:[f.item]});
 expect(bad.source).toBe('invalid_structured');expect(bad.resolution.issues.length).toBeGreaterThan(0);
 expect(buildTrainingExposureEventSource(f.args).events).toEqual([]);
 for(const mutate of [
  (x:any)=>x.set.trainingIntent.contractVersion='99',
  (x:any)=>x.set.trainingIntent.occurrenceId='wrong',
  (x:any)=>x.set.trainingIntent.snapshot.context.performedExercise={objective:'technique_development'},
  (x:any)=>x.set.trainingIntent.snapshot.context.performedExercise.executionStandard={kind:'cohort',exerciseId:'wrong',cohortId:'A'},
  (x:any)=>x.set.trainingIntent.snapshot.context.performedExercise.exposure='nonsense',
  (x:any)=>x.item.trainingIntent.exerciseId='wrong',
  (x:any)=>x.set.reps=NaN,
 ]){const x=fixture();mutate(x);expect(buildTrainingExposureEventSource(x.args).events).toEqual([]);}
});
for(const [name,pattern] of [['Romanian Deadlift','hinge'],['Trap Bar Deadlift','hinge'],['Barbell Back Squat','squat'],['Barbell Bench Press','horizontal_push'],['Barbell Row','horizontal_pull'],['Overhead Press','vertical_push'],['Pull Up','vertical_pull'],['DB Lateral Raise','accessory'],['Bulgarian Split Squat Left','lunge']])test(`${name} objective-independent movement and laterality`,()=>{
 const ordinary=fixture({objective:'ordinary',exposure:'productive'}),technique=fixture();
 for(const f of [ordinary,technique]){
 f.args.exercises[0].name=name;
 f.args.exercises[0].movementTaxonomy={taxonomyVersion:'1.1.0',...(pattern==='accessory'?{disposition:'accessory'}:{disposition:'pattern',pattern}),exerciseLaterality:name.endsWith('Left')?'unilateral':'bilateral',provenance:'reviewed_catalog_mapping'} as any;
 }
 const a=buildTrainingExposureEventSource(ordinary.args).events[0],b=buildTrainingExposureEventSource(technique.args).events[0];
 expect(b.movementClassification).toEqual(a.movementClassification);expect(b.unilateralSide).toEqual(a.unilateralSide);
 expect(b.movementClassification?.state==='accessory'?'accessory':b.movementClassification?.pattern).toBe(pattern);
});
test('all six periods, DST, boundaries, prior coverage and accounting are objective invariant',()=>{
 const a=fixture({objective:'ordinary',exposure:'productive'}),b=fixture();
 const timestamps=[asOf,asOf-1,asOf+1,...[1,7,14,28,90,180].map(d=>asOf-d*86400000),new Date(2026,10,1,1,30).getTime(),new Date(2026,2,8,3,0).getTime()];
 for(const f of [a,b]){
  f.args.sets=timestamps.map((at,i)=>({...structuredClone(f.set),id:`set${i}`,completedAt:at}));
  f.args.sets.push({...structuredClone(f.set),id:'legacy',trainingIntent:undefined,trackId:'legacy'});
  f.args.tracks.push({...f.track,id:'legacy'});
 }
 expect(buildTrainingExposureContext(a.args)).toEqual(buildTrainingExposureContext(b.args));
 expect(buildTrainingExposureComparisons(a.args)).toEqual(buildTrainingExposureComparisons(b.args));
 expect(Object.keys(buildTrainingExposureComparisons(a.args).windows)).toHaveLength(6);
});
test('legacy exact tokens, tracks and prose preserve original populations',()=>{
 for(const [trackType,notes,kind] of [['technique','','control'],['hypertrophy','technique','control'],['hypertrophy','working on technique','working'],['unknown','','working'],['hypertrophy','corrective','control'],['hypertrophy','conditioning',undefined]]){
  const f=fixture();delete f.set.trainingIntent;delete f.item.trainingIntent;f.track.trackType=trackType as any;f.set.notes=notes;
  const events=buildTrainingExposureEventSource(f.args).events;
  expect(events.map(e=>e.kind)).toEqual(trackType==='unknown'||!kind?[]:[kind]);
  expect(events.every(e=>!('trainingContext' in e))).toBe(true);
 }
});

test('V2 and recording repository produce identical exposure; backup restores evidence without PR effects',async({page},info)=>{
 await page.route('**/__d1',r=>r.fulfill({contentType:'text/html',body:'<html>Isolated D1</html>'}));await page.goto('/__d1');
 const result=await page.evaluate(async()=>{
  const {db}=await import('/src/db.ts');const repo=await import('/src/domain/sets/trainingIntentRepository.ts');
  const {importIfWorkoutV2ForIsolatedTest}=await import('/src/domain/import/ifWorkoutV2.ts');
  const {buildTrainingExposureEventSource,buildTrainingExposureContext}=await import('/src/domain/training/trainingExposureContext.ts');
  const {buildTrainingExposureEvidence}=await import('/src/domain/training/trainingExposureEvidence.ts');
  const {restoreDbFromJsonText}=await import('/src/dbBackup.ts');
  await db.open();await db.transaction('rw',db.tables,async()=>{for(const t of db.tables)await t.clear();});
  await db.exercises.add({id:'rdl',name:'Romanian Deadlift',equipmentTags:[],createdAt:1,movementTaxonomy:{taxonomyVersion:'1.1.0',disposition:'pattern',pattern:'hinge',exerciseLaterality:'bilateral',provenance:'reviewed_catalog_mapping'}});
  await db.tracks.add({id:'track',exerciseId:'rdl',displayName:'Romanian Deadlift',trackType:'hypertrophy',trackingMode:'weightedReps',warmupSetsDefault:0,workingSetsDefault:4,repMin:8,repMax:12,restSecondsDefault:0,weightJumpDefault:5,createdAt:1});
  const text='IF Workout\nFormat Version: 2\nSession: Lower B\nDate: 2026-11-27\nStart: 08:00\nEnd: 09:15\nRomanian Deadlift\nObjective: Ordinary\nwork 135x12 @3\nObjective: Technique\nwarmup 45x10\nwork 125x12 @2\nwork 125x12 @2 ; Intent: {"objective":"ordinary"}\nwork 125x12 @2\npractice 45x10';
  const imported=await importIfWorkoutV2ForIsolatedTest(text,[{exerciseIndex:0,exerciseId:'rdl',trackId:'track'}],{isolatedTest:true});
  const read=async()=>({...await repo.readTrainingIntentRecords(),asOf:Date.parse('2026-11-28T15:00:00Z')});
  const summarize=async()=>{const input=await read();input.sets=[...input.sets].sort((a,b)=>a.createdAt-b.createdAt);const source=buildTrainingExposureEventSource(input);return {recorded:input.sets.length,kinds:source.events.map(e=>e.kind),objectives:source.events.map(e=>e.trainingContext?.resolution.objective),patterns:source.events.map(e=>e.movementClassification?.pattern),evidence:buildTrainingExposureEvidence(input),context:buildTrainingExposureContext(input)};};
  const before=await summarize();
  const {loadTrainingExposureCardModel}=await import('/src/lib/coachDashboard/trainingExposureCardModel.ts');
  const dashboard=await loadTrainingExposureCardModel((await read()).asOf);
  const dashboardMatches=JSON.stringify(dashboard.comparisons)===JSON.stringify(before.evidence.comparisons);
  const tables=Object.fromEntries(await Promise.all(db.tables.map(async t=>[t.name,await t.toArray()])));
  const backup=JSON.stringify({meta:{app:'WorkOut App',backupVersion:2,exportedAt:'2026-11-28T15:00:00Z',dbName:db.name,tableNames:db.tables.map(t=>t.name)},tables});
  await restoreDbFromJsonText(backup);const restored=await summarize();
  const originals=await db.sets.orderBy('createdAt').toArray(),session=(await db.sessions.toArray())[0],item=(await db.sessionItems.toArray())[0];
  await db.sets.clear();await db.sessionItems.update(item.id,{trainingIntent:undefined});
  for(let i=0;i<originals.length;i++){
   if(i===0||i===1)await repo.setOccurrenceTrainingIntent(item.id,{objective:i===0?'ordinary':'technique_development',exposure:'productive'});
   const row=originals[i],{trainingIntent,completedAt,...pending}=row;
   await repo.addTrainingIntentSet(pending,item.id,i===3?{objective:'ordinary'}:i===5?{exposure:'practice'}:undefined);
   await repo.completeTrainingIntentSet(row.id,item.id,completedAt!);
  }
  const recorded=await summarize();
  await repo.setOccurrenceTrainingIntent(item.id,{objective:'ordinary',exposure:'practice'});
  const changedDefaults=await summarize();
  return {dashboardMatches,before,restored,recorded,changedDefaults,prs:await db.trackPrs.toArray(),imported,session,cohorts:(await read()).sets.map(s=>s.trainingIntent?.snapshot?.context.performedExercise?.executionStandard)};
 });
 expect(result.dashboardMatches).toBe(true);expect(result.before.recorded).toBe(6);expect(result.before.kinds).toEqual(['working','working','working','working','control']);
 expect(result.before.patterns).toEqual(Array(5).fill('hinge'));
 expect(result.before.objectives).toEqual(['ordinary','technique_development','ordinary','technique_development','technique_development']);
 expect(result.restored).toEqual(result.before);expect(result.recorded).toEqual(result.before);expect(result.changedDefaults).toEqual(result.before);
 expect(result.prs).toHaveLength(1);expect(result.prs[0]).toMatchObject({bestWeightValue:135,bestVolumeValue:1620,bestE1RMValue:189,bestWeightSessionId:result.imported.sessionId});expect(result.imported.prsComputed).toBe(true);expect(result.cohorts.every(c=>c===undefined)).toBe(true);
 await info.attach('I7D1-lifecycle.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
});

test('historical snapshot pinned before default adoption preserves unspecified objective and control intent',()=>{
 for(const token of ['', 'technique']){
  const f=fixture();const snap=f.set.trainingIntent!.snapshot!;
  snap.operation='preserve_before_defaults_change';delete snap.context.performedExercise;snap.context.set.notes=token;
  f.track.trackType='conditioning'; // completed track semantics also come from the snapshot
  const ctx=resolveCanonicalPerformedTrainingContext({set:f.set,track:f.track,exerciseId:'rdl',sessionItems:[f.item]});
  expect(ctx.source).toBe('structured');expect(ctx.resolution.objective).toBe('unspecified');
  expect(buildTrainingExposureEventSource(f.args).events.map(e=>e.kind)).toEqual([token?'control':'working']);
 }
});

test('structured taxonomy completeness, provenance and control laterality retain canonical accounting',()=>{
 const metadata={taxonomyVersion:'1.1.0',disposition:'pattern',pattern:'lunge',exerciseLaterality:'unilateral',provenance:'reviewed_catalog_mapping'};
 for(const patch of [metadata,{...metadata,pattern:'hinge',family:'push'},{...metadata,taxonomyVersion:'future'},{taxonomyVersion:'1.1.0',family:'pull',exerciseLaterality:'unknown',provenance:'explicit_metadata'},{...metadata,disposition:'accessory',pattern:undefined},undefined]){
  const a=fixture({objective:'ordinary',exposure:'productive'}),b=fixture();
  for(const f of [a,b]){f.args.exercises[0].name='Synthetic Left';f.args.exercises[0].movementTaxonomy=patch as any;}
  expect(buildTrainingExposureContext(a.args)).toEqual(buildTrainingExposureContext(b.args));
  const c=fixture({objective:'technique_development',exposure:'practice'});c.args.exercises[0]=structuredClone(b.args.exercises[0]);
  const event=buildTrainingExposureEventSource(c.args).events[0];expect(event.kind).toBe('control');expect(event.unilateralSide).toBe(true);
  expect(event.movementClassification).toEqual(buildTrainingExposureEventSource(b.args).events[0].movementClassification);
 }
 const missing=fixture();missing.track.exerciseId='missing';missing.track.displayName='Romanian Deadlift';
 expect(buildTrainingExposureEventSource(missing.args).events).toEqual([]);
});
