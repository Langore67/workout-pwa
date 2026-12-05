import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const review = reviewOutputDirectory('IRONFORGE_RECORDING_REVIEW_DIRECTORY', 'ironforge-recording');
test.beforeEach(async ({ page }) => {
  await page.route('**/__intent-recording', r => r.fulfill({ contentType: 'text/html', body: '<html>Isolated recording fixture</html>' }));
  await page.goto('/__intent-recording');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
    for (const [id,name] of [['rdl','Romanian Deadlift'],['trap','Trap Bar Deadlift'],['curl','Biceps Curl'],['single','Single-Leg RDL'],['bw','Pull Up']]) {
      await db.exercises.add({ id, name, normalizedName:name.toLowerCase(), equipmentTags:[], createdAt:1 });
      await db.tracks.add({ id:`${id}-track`, exerciseId:id, displayName:name, trackType:'hypertrophy', trackingMode:'weightedReps', warmupSetsDefault:0, workingSetsDefault:4, repMin:8, repMax:12, restSecondsDefault:0, weightJumpDefault:5, createdAt:1 });
    }
    await db.sessions.add({id:'session',templateName:'Technique workflow fixture',startedAt:Date.now()});
    await db.sessionItems.add({id:'occurrence',sessionId:'session',trackId:'rdl-track',orderIndex:0,createdAt:1});
    for(let i=1;i<=4;i++)await db.sets.add({id:`set${i}`,sessionId:'session',trackId:'rdl-track',createdAt:i,setType:'working',weight:i<=2?135:115,reps:i===2?10:12,rir:i===1||i===3?3:2});
  });
});
async function intentRows(page: Page) {
  return page.evaluate(async () => {
    const {db}=await import('/src/db.ts');
    const {resolveStoredTrainingIntent,canonicalTrainingExerciseId}=await import('/src/domain/sets/persistedTrainingIntent.ts');
    const sets=await db.sets.where('sessionId').equals('session').sortBy('createdAt'),items=await db.sessionItems.where('sessionId').equals('session').toArray(),exercises=await db.exercises.toArray();
    return Promise.all(sets.map(async set=>{const track=(await db.tracks.get(set.trackId))!; const item=items.find(i=>i.id===set.trainingIntent?.occurrenceId)??items.find(i=>i.trackId===set.trackId)!;return {set,result:resolveStoredTrainingIntent(set,item,track,canonicalTrainingExerciseId(track,exercises))};}));
  });
}
test('Gym prospective objective, completed snapshots, reload and supported ordinary PR awards',async({page},info)=>{
  await page.goto('/gym/session');
  const control=page.getByTestId('training-intent:rdl-track');
  await control.getByLabel('Default for future sets',{exact:true}).selectOption('ordinary');
  for(let i=0;i<2;i++){await page.getByLabel('Complete set',{exact:true}).nth(i).click({force:true});await expect.poll(async()=>(await intentRows(page))[i].set.completedAt).toBeTruthy();}
  await control.getByLabel('Default for future sets',{exact:true}).selectOption('technique');
  for(let i=2;i<4;i++){await page.getByLabel('Complete set',{exact:true}).nth(i).click({force:true});await expect.poll(async()=>(await intentRows(page))[i].set.completedAt).toBeTruthy();}
  await page.reload();
  await expect(control.getByLabel('Default for future sets',{exact:true})).toHaveValue('technique');
  const rows=await intentRows(page);
  expect(rows.map(r=>r.result.objective)).toEqual(['ordinary','ordinary','technique_development','technique_development']);
  expect(rows.map(r=>r.set.weight)).toEqual([135,135,115,115]);
  expect(rows.every(r=>r.set.setType==='working'&&r.set.trainingIntent?.snapshot&&r.result.executionStandard.kind==='unknown')).toBe(true);
  fs.mkdirSync(review,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:`${review}/gym-${info.project.name}.png`,fullPage:true});
  if(info.project.name==='iphone'){
    await page.setViewportSize({width:320,height:740});
    const layout=await page.evaluate(()=>{const section=document.querySelector('[data-testid="training-intent:rdl-track"]')!;return{viewport:window.innerWidth,page:document.documentElement.scrollWidth,controlRight:section.getBoundingClientRect().right};});
    fs.writeFileSync(`${review}/gym-320-layout.json`,JSON.stringify(layout,null,2));
    expect(layout.controlRight).toBeLessThanOrEqual(320);await page.screenshot({path:`${review}/gym-320.png`,fullPage:true});
  }
  await control.getByLabel('Default for future sets',{exact:true}).selectOption('ordinary');
  expect((await intentRows(page)).map(r=>r.result.objective)).toEqual(rows.map(r=>r.result.objective));
  await page.getByRole('button',{name:/Finish Session/i}).last().click();
  await expect(page).toHaveURL(/\/complete\/session/);
  const prs=await page.evaluate(async()=>{const{db}=await import('/src/db.ts');return {records:await db.trackPrs.toArray(),session:await db.sessions.get('session')};});
  expect(prs.records).toHaveLength(1);expect(prs.records[0]).toMatchObject({bestWeightValue:135,bestVolumeValue:1620,bestE1RMValue:189,bestWeightSessionId:'session'});expect(JSON.parse(prs.session!.prsJson!)[0].hits).toEqual(['volume','weight','e1rm']);expect(prs.session?.endedAt).toBeTruthy();
});

test('pending per-set override, practice, removal, RIR and single-set isolation',async({page})=>{
  await page.goto('/gym/session');
  const control=page.getByTestId('training-intent:rdl-track');
  await control.getByLabel('Default for future sets',{exact:true}).selectOption('technique');
  await page.evaluate(async()=>{const api=await import('/src/domain/sets/trainingIntentRepository.ts');await api.setTrainingIntentOverride('set3','occurrence',{executionStandard:{kind:'cohort',exerciseId:'rdl',cohortId:'set-specific-A'}});});
  await control.getByText('Set intent and exceptions',{exact:true}).click();
  await control.getByLabel('Set 1 intent override',{exact:true}).selectOption('ordinary');
  await control.getByLabel('Set 2 intent override',{exact:true}).selectOption('practice');
  await control.getByLabel('Set 3 intent override',{exact:true}).selectOption('technique');
  await expect.poll(async()=>(await intentRows(page))[1].result.exposure).toBe('practice');
  expect((await intentRows(page)).map(r=>r.result.objective)).toEqual(['ordinary','technique_development','technique_development','technique_development']);
  await control.getByLabel('Set 1 intent override',{exact:true}).selectOption('inherit');
  await expect.poll(async()=>(await intentRows(page))[0].result.objective).toBe('technique_development');
  expect((await intentRows(page)).map(r=>r.set.rir)).toEqual([3,2,3,2]);
  expect((await intentRows(page))[2].result.executionStandard).toEqual({kind:'cohort',exerciseId:'rdl',cohortId:'set-specific-A'});
  await page.getByRole('button',{name:/\+ Add Set/i}).first().click();
  await expect.poll(async()=>(await intentRows(page)).length).toBe(5);
  expect((await intentRows(page))[4].result.objective).toBe('technique_development');
});

test('History explicit single/bulk correction, measurement preservation and responsive screenshots',async({page},info)=>{
  await page.evaluate(async()=>{
    const{db}=await import('/src/db.ts');const api=await import('/src/domain/sets/trainingIntentRepository.ts');
    await api.setOccurrenceTrainingIntent('occurrence',{objective:'technique_development',exposure:'productive',executionStandard:{kind:'cohort',exerciseId:'rdl',cohortId:'execution-A'}});
    for(const id of ['set1','set2','set3','set4'])await api.completeTrainingIntentSet(id,'occurrence');
    await db.sessions.update('session',{endedAt:Date.now()});
  });
  await page.goto('/session/session');const control=page.getByTestId('training-intent:rdl-track');
  // Structured History shows recorded sets directly; correction is still explicit.
  await control.getByLabel('Select set 1 for correction',{exact:true}).check();
  await control.getByLabel('Historical correction intent',{exact:true}).selectOption('ordinary');
  page.once('dialog',d=>d.accept());await control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true}).click();
  await expect.poll(async()=>(await intentRows(page))[0].result.objective).toBe('ordinary');
  await control.getByLabel('Select set 2 for correction',{exact:true}).check();await control.getByLabel('Select set 3 for correction',{exact:true}).check();
  await control.getByLabel('Historical correction intent',{exact:true}).selectOption('practice');
  page.once('dialog',d=>d.accept());await control.getByRole('button',{name:'Correct 2 selected set(s)',exact:true}).click();
  await expect.poll(async()=>(await intentRows(page))[1].result.exposure).toBe('practice');
  await control.getByTestId('effective-intent:set1').getByText('Evidence details',{exact:true}).click();
  await control.getByText('Edit set 1 measurements and observation',{exact:true}).click();
  const before=(await intentRows(page))[0].set.trainingIntent;
  await control.getByLabel('Set 1 weight',{exact:true}).fill('125');await control.getByLabel('Set 1 weight',{exact:true}).blur();
  await control.getByLabel('Set 1 rir',{exact:true}).fill('1.5');await control.getByLabel('Set 1 rir',{exact:true}).blur();
  await control.getByLabel('Set 1 observation',{exact:true}).fill('technique is human prose');await control.getByLabel('Set 1 observation',{exact:true}).blur();
  await expect.poll(async()=>(await intentRows(page))[0].set.rir).toBe(1.5);
  const rows=await intentRows(page);expect(rows[0].set.trainingIntent).toEqual(before);expect(rows.map(r=>r.result.exposure)).toEqual(['productive','practice','practice','productive']);
  expect(rows.every(r=>r.result.executionStandard.kind==='cohort')).toBe(true);
  fs.mkdirSync(review,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:`${review}/history-${info.project.name}.png`,fullPage:true});
  if(info.project.name==='iphone'){await page.setViewportSize({width:320,height:740});await page.evaluate(()=>window.scrollTo(0,0));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.screenshot({path:`${review}/history-320.png`,fullPage:true});}
});

test('legacy inspection is read-only and distinguishes technique practice',async({page})=>{
  await page.evaluate(async()=>{const{db}=await import('/src/db.ts');await db.sets.update('set1',{notes:'technique',completedAt:100});await db.sessions.update('session',{endedAt:200});});
  const before=await page.evaluate(async()=>{const{db}=await import('/src/db.ts');return JSON.stringify({sets:await db.sets.toArray(),items:await db.sessionItems.toArray()});});
  await page.goto('/session/session');const control=page.getByTestId('training-intent:rdl-track');await control.getByText('Set intent and historical corrections',{exact:true}).click();
  await expect(control.getByText(/^Recorded evidence: Legacy technique practice\/control/)).toBeVisible();
  expect(await page.evaluate(async()=>{const{db}=await import('/src/db.ts');return JSON.stringify({sets:await db.sets.toArray(),items:await db.sessionItems.toArray()});})).toBe(before);
});

test('transaction failure, undo, cohorts and maintenance safety',async({page})=>{
  const result=await page.evaluate(async()=>{
    const{db}=await import('/src/db.ts'),api=await import('/src/domain/sets/trainingIntentRepository.ts'),workflow=await import('/src/domain/sets/recordingIntentWorkflow.ts');
    const{createDexieMaintenanceExecutionDatabase}=await import('/src/domain/maintenance/executeMaintenanceScript.ts');
    const fail=async(fn:()=>Promise<unknown>)=>{try{await fn();return '';}catch(e){return(e as Error).message;}};
    await api.setOccurrenceTrainingIntent('occurrence',{objective:'ordinary',exposure:'productive',executionStandard:{kind:'cohort',exerciseId:'rdl',cohortId:'A'}});
    await workflow.updateRecordingSetSafely('set1',{completedAt:100});const before=JSON.stringify(await db.sets.get('set1'));
    const bulk=await fail(()=>api.correctCompletedTrainingIntentSelection('occurrence',['set1','missing'],()=>({objective:'technique_development',exposure:'productive'})));
    const rollback=before===JSON.stringify(await db.sets.get('set1'));
    await workflow.updateRecordingSetSafely('set1',{completedAt:undefined});await api.setOccurrenceTrainingIntent('occurrence',{objective:'technique_development',exposure:'productive'});await workflow.updateRecordingSetSafely('set1',{completedAt:200});
    const snapshot=(await db.sets.get('set1'))!.trainingIntent!.snapshot!;
    const type=await fail(()=>workflow.updateRecordingSetSafely('set1',{setType:'warmup'}));
    const adapter=createDexieMaintenanceExecutionDatabase(db as any);
    const repoint=await fail(()=>adapter.runReadWriteTransaction(['tracks'],()=>adapter.table('tracks').update('rdl-track',{exerciseId:'trap'})));
    const track=await fail(()=>adapter.runReadWriteTransaction(['tracks'],()=>adapter.table('tracks').update('rdl-track',{trackType:'corrective'})));
    const set=await fail(()=>adapter.runReadWriteTransaction(['sets'],()=>adapter.table('sets').update('set1',{setType:'warmup'})));
    return{bulk,rollback,objective:snapshot.context.performedExercise?.objective,type,repoint,track,set,owner:(await db.tracks.get('rdl-track'))?.exerciseId,prs:await db.trackPrs.toArray()};
  });
  expect(result.rollback).toBe(true);expect(result.objective).toBe('ordinary');expect(result.owner).toBe('rdl');expect(result.prs).toEqual([]);
  for(const key of ['bulk','type','repoint','track','set'] as const)expect(result[key]).not.toBe('');
});

test('template instantiation preserves plan and never receives performed objectives; independent identities',async({page})=>{
  const result=await page.evaluate(async()=>{
    const{db}=await import('/src/db.ts'),w=await import('/src/domain/sets/recordingIntentWorkflow.ts'),api=await import('/src/domain/sets/trainingIntentRepository.ts');
    await db.sessionItems.clear();await db.templates.add({id:'template',name:'Plan',createdAt:1});await db.sessions.update('session',{templateId:'template'});
    await db.templateItems.bulkAdd([{id:'p1',templateId:'template',trackId:'rdl-track',orderIndex:0,createdAt:1,repMinOverride:7},{id:'p2',templateId:'template',trackId:'trap-track',orderIndex:1,createdAt:1}]);
    const before=JSON.stringify(await db.templateItems.toArray());
    await db.transaction('rw',[db.exercises,db.tracks,db.sessions,db.sessionItems,db.sets,db.templateItems],async()=>{const item=await w.intentOccurrence('session','rdl-track',true);await api.setOccurrenceTrainingIntent(item!.id,{objective:'technique_development',exposure:'productive'});});
    for(const id of ['trap','curl','single','bw']){
      const item=await w.intentOccurrence('session',`${id}-track`,true);
      await api.setOccurrenceTrainingIntent(item!.id,{objective:'ordinary',exposure:'productive'});
      await w.addRecordingSetSafely({id:`${id}-set`,sessionId:'session',trackId:`${id}-track`,createdAt:100,setType:'working',reps:10,rir:2});
    }
    return{before,after:JSON.stringify(await db.templateItems.toArray()),items:await db.sessionItems.toArray(),sets:await db.sets.toArray()};
  });
  expect(result.after).toBe(result.before);expect(result.items.find(i=>i.trackId==='rdl-track')?.trainingIntent?.designation.objective).toBe('technique_development');
  expect(result.items.find(i=>i.trackId==='trap-track')?.trainingIntent?.designation.objective).toBe('ordinary');
  expect(result.items.find(i=>i.trackId==='rdl-track')).toHaveProperty('repMinOverride',7);
  expect(result.sets.filter(s=>['trap-set','curl-set','single-set','bw-set'].includes(s.id)).every(s=>s.trainingIntent)).toBe(true);
});

test('legacy CSV upserts and developer RDL repair refuse intent-bearing identities',async({page})=>{
  const result=await page.evaluate(async()=>{
    const{db}=await import('/src/db.ts'),api=await import('/src/domain/sets/trainingIntentRepository.ts');
    const csv=await import('/src/import.ts'),repair=await import('/src/maintenance/repairRdlHistory.ts');
    const fail=async(fn:()=>Promise<unknown>)=>{try{await fn();return '';}catch(e){return(e as Error).message;}};
    await api.setOccurrenceTrainingIntent('occurrence',{objective:'technique_development',exposure:'productive'});await api.completeTrainingIntentSet('set1','occurrence',100);
    const before=JSON.stringify(await db.sets.toArray());
    const csvError=await fail(()=>csv.importSets('setId,sessionId,trackId,createdAt,setType,weight,reps,seconds,rir,notes\nset1,session,rdl-track,2026-12-04T13:00:00Z,working,95,10,,2,'));
    const csvUnchanged=before===JSON.stringify(await db.sets.toArray());
    // Synthetic identity fixtures using the repair utility's target IDs, not a production database.
    await db.sets.clear();await db.sessionItems.update('occurrence',{trainingIntent:undefined});
    for(const id of [repair.ORPHAN_RDL_EXERCISE_ID,repair.ACTIVE_RDL_EXERCISE_ID])await db.exercises.add({id,name:`Synthetic ${id}`,equipmentTags:[],createdAt:1});
    await db.tracks.update('rdl-track',{exerciseId:repair.ORPHAN_RDL_EXERCISE_ID});
    await api.setOccurrenceTrainingIntent('occurrence',{objective:'technique_development',exposure:'productive'});
    const rows=async()=>JSON.stringify([await db.tracks.toArray(),await db.sessionItems.toArray(),await db.sets.toArray()]);const prior=await rows();
    const repairError=await fail(()=>repair.repairRomanianDeadliftHistory());
    return{csvError,csvUnchanged,repairError,repairUnchanged:prior===await rows()};
  });
  expect(result.csvError).toContain('Legacy CSV');expect(result.csvUnchanged).toBe(true);expect(result.repairError).toContain('reconciliation');expect(result.repairUnchanged).toBe(true);
});
