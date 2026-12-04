import {test,expect} from '@playwright/test';
test('ordinary server exposes no technique controls or preference/query bypass',async({page})=>{
  await page.route('**/__recording-disabled',r=>r.fulfill({contentType:'text/html',body:'<html>Inactive recording</html>'}));
  await page.goto('/__recording-disabled');
  const enabled=await page.evaluate(async()=>{const w=await import('/src/domain/sets/recordingIntentWorkflow.ts');return w.TECHNIQUE_RECORDING_ENABLED;});
  test.skip(enabled,'Negative capability check requires ordinary non-E2E server.');
  await page.evaluate(async()=>{
    const{db}=await import('/src/db.ts');await db.open();
    await db.exercises.put({id:'disabled-ex',name:'Romanian Deadlift',equipmentTags:[],createdAt:1});
    await db.tracks.put({id:'disabled-track',exerciseId:'disabled-ex',displayName:'Romanian Deadlift',trackType:'hypertrophy',trackingMode:'weightedReps',warmupSetsDefault:0,workingSetsDefault:1,repMin:8,repMax:12,restSecondsDefault:0,weightJumpDefault:5,createdAt:1});
    await db.sessions.put({id:'disabled-session',startedAt:1});await db.sessionItems.put({id:'disabled-item',sessionId:'disabled-session',trackId:'disabled-track',orderIndex:0,createdAt:1});
    await db.sets.put({id:'disabled-set',sessionId:'disabled-session',trackId:'disabled-track',setType:'working',weight:125,reps:12,rir:2,createdAt:1});
    const api=await import('/src/domain/sets/trainingIntentRepository.ts');await api.setOccurrenceTrainingIntent('disabled-item',{objective:'technique_development',exposure:'productive'});
    localStorage.setItem('techniqueRecording','true');localStorage.setItem('VITE_E2E','1');
  });
  await page.goto('/gym/disabled-session?techniqueRecording=1&VITE_E2E=1');
  await expect(page.getByRole('heading',{name:'Gym Mode',exact:true})).toBeVisible();
  await expect(page.getByLabel('Default for future sets',{exact:true})).toHaveCount(0);
  const result=await page.evaluate(async()=>{
    const{db}=await import('/src/db.ts'),w=await import('/src/domain/sets/recordingIntentWorkflow.ts');
    const before=JSON.stringify(await db.sets.get('disabled-set'));let error='';try{await w.updateRecordingSetSafely('disabled-set',{completedAt:100});}catch(e){error=(e as Error).message;}
    return{error,unchanged:before===JSON.stringify(await db.sets.get('disabled-set'))};
  });expect(result.error).toContain('inactive');expect(result.unchanged).toBe(true);
});
