import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
const phase = process.env.I7E32_PHASE ?? 'after';
const directory = `coverage/i7e32a/${phase}`;
const sid = 'physical-review';
const bench = '11111111-1111-4111-8111-111111111111';
const text = 'IF Workout\nFormat Version: 2\nSession: I7 Physical Acceptance Test\nDate: 2026-12-04\nStart: 19:00\nEnd: 19:15\nBench\nObjective: Ordinary\nwork 90x4 @2\nObjective: Technique\nwork 95x8 @3\npractice 45x5\nPull Up\nwork BWx3 @2\nPallof Hold\nwork duration 00:30';
async function rows(page: Page) {
  return page.evaluate(async () => { const {db}=await import('/src/db.ts');return {sets:await db.sets.toArray(),items:await db.sessionItems.toArray(),prs:await db.trackPrs.toArray(),sessions:await db.sessions.toArray()}; });
}
test.beforeEach(async ({page}) => {
  fs.mkdirSync(directory,{recursive:true});
  await page.route('**/__physical-remediation',r=>r.fulfill({contentType:'text/html',body:'Disposable physical acceptance reproduction'}));
  await page.goto('/__physical-remediation');
  await page.evaluate(async ({sid,bench}) => {
    const {db}=await import('/src/db.ts'),repo=await import('/src/domain/sets/trainingIntentRepository.ts');
    await db.open();await db.transaction('rw',db.tables,async()=>{for(const t of db.tables)await t.clear();});
    for(const [id,name,mode] of [[bench,'Bench Press','weightedReps'],['pull','Pull Up','weightedReps'],['hold','Pallof Hold','timeSeconds']]) {
      await db.exercises.add({id,name,normalizedName:name.toLowerCase(),equipmentTags:[],metricMode:mode==='timeSeconds'?'time':'reps',createdAt:1});
      await db.tracks.add({id,exerciseId:id,displayName:name,trackType:'hypertrophy',trackingMode:mode,warmupSetsDefault:0,workingSetsDefault:3,repMin:4,repMax:12,restSecondsDefault:0,weightJumpDefault:5,createdAt:1} as any);
    }
    await db.sessions.add({id:'prior',startedAt:1,endedAt:10});
    await db.sets.add({id:'prior',sessionId:'prior',trackId:bench,weight:80,reps:12,setType:'working',createdAt:2});
    await (await import('/src/prs.ts')).computeAndStorePRsForSession('prior');
    await db.sessions.add({id:sid,templateName:'I7 Physical Acceptance Test',startedAt:Date.parse('2026-12-05T00:00:00Z'),endedAt:Date.parse('2026-12-05T00:15:00Z'),notes:'Synthetic test only.\n'.repeat(8)});
    for(const [index,id] of [bench,'pull','hold'].entries()) {
      await db.sessionItems.add({id:`occ-${id}`,sessionId:sid,trackId:id,orderIndex:index,createdAt:1});
      await repo.setOccurrenceTrainingIntent(`occ-${id}`,{objective:id===bench?'technique_development':'ordinary',exposure:'productive'});
    }
    const sets=[{id:'set1',trackId:bench,weight:90,reps:4,rir:2},{id:'set2',trackId:bench,weight:95,reps:8,rir:3},{id:'set3',trackId:bench,weight:45,reps:5},{id:'pull-set',trackId:'pull',weight:0,reps:3,rir:2},{id:'hold-set',trackId:'hold',seconds:30}];
    for(const [index,set] of sets.entries()) await repo.addTrainingIntentSet({...set,sessionId:sid,setType:'working',createdAt:100+index,completedAt:200+index},`occ-${set.trackId}`,set.id==='set1'?{objective:'ordinary',exposure:'productive'}:set.id==='set3'?{objective:'technique_development',exposure:'practice'}:undefined);
  },{sid,bench});
});
async function openHistory(page: Page, isolateHandler = false) {
  await page.goto(`/session/${sid}`);
  if(phase==='before' && isolateHandler)await page.addStyleTag({content:'[data-testid="session-summary"] { position:static !important; }'});
  const control=page.getByTestId(`training-intent:${bench}`);
  const disclosure=control.locator('details').filter({has:page.getByText('Set intent and historical corrections',{exact:true})}).first();
  if(!await disclosure.evaluate(e=>e.hasAttribute('open')))await control.getByText('Set intent and historical corrections',{exact:true}).click({force:phase==='before'});
  return control;
}
test('selected historical correction commits, survives navigation/reload and never awards PRs',async({page},info)=>{
  test.setTimeout(120000);
  const control=await openHistory(page,true);
  const before=await rows(page);
  if(phase==='after')await control.getByText('Future set defaults',{exact:true}).click();
  await control.getByLabel('Default for future sets',{exact:true}).selectOption('ordinary');
  await expect.poll(async()=>(await rows(page)).items.find(i=>i.id===`occ-${bench}`)?.trainingIntent?.designation.objective).toBe('ordinary');
  expect((await rows(page)).sets).toEqual(before.sets);
  await control.getByLabel('Select set 2 for correction',{exact:true}).check({force:phase==='before'});
  await control.getByLabel('Historical correction intent',{exact:true}).selectOption('ordinary');
  let confirmation='';page.once('dialog',async d=>{confirmation=d.message();await d.accept();});
  await control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true}).click({force:phase==='before'});
  await expect.poll(async()=>(await rows(page)).sets.find(s=>s.id==='set2')?.trainingIntent?.snapshot?.context.setOverride?.objective).toBe('ordinary');
  expect(confirmation).toContain('1 selected completed set(s)');
  if(phase==='after')await expect(control.getByRole('status')).toContainText('Historical correction saved');
  await page.getByTestId('back-to-history').click();await page.goto(`/session/${sid}`);await page.reload();
  const reopened=await openHistory(page);
  await expect(reopened.getByTestId('effective-intent:set2')).toContainText('Ordinary training');
  const after=await rows(page);
  expect(after.prs).toEqual(before.prs);expect(after.sessions).toEqual(before.sessions);
  expect(after.sets.filter(s=>s.id!=='set2')).toEqual(before.sets.filter(s=>s.id!=='set2'));
  const strip=({trainingIntent,...set}:any)=>set;
  expect(after.sets.map(strip)).toEqual(before.sets.map(strip));
  expect(after.sets.find(s=>s.id==='set2')?.trainingIntent?.snapshot?.operation).toBe('explicit_correction');
  fs.writeFileSync(`${directory}/correction-${info.project.name}.json`,JSON.stringify({confirmationAccepted:true,commitObserved:true,navigationAndReload:true,unselectedExact:true,measurementsExact:true,prsExact:true},null,2));
});
test('cancelled confirmation leaves all historical evidence unchanged',async({page})=>{
  const control=await openHistory(page,true),before=await rows(page);
  await control.getByLabel('Select set 2 for correction',{exact:true}).check({force:phase==='before'});
  await control.getByLabel('Historical correction intent',{exact:true}).selectOption('ordinary');
  page.once('dialog',d=>d.dismiss());await control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true}).click({force:phase==='before'});
  await page.reload();expect(await rows(page)).toEqual(before);
});
test('a failed correction rolls back and reports failure without a saved message',async({page})=>{
  const control=await openHistory(page,true),before=await rows(page);
  await control.getByLabel('Select set 2 for correction',{exact:true}).check();
  await control.getByLabel('Historical correction intent',{exact:true}).selectOption('ordinary');
  await page.evaluate(async()=>{
    const {db}=await import('/src/db.ts');const original=db.transaction.bind(db);
    (db as any).transaction=(...args:any[])=>{
      const scope=args.pop(),outer=Array.isArray(args[1])&&args[1].includes(db.templateItems);
      return (original as any)(...args,async(...context:any[])=>{const result=await scope(...context);if(outer)throw new Error('Synthetic correction transaction abort');return result;});
    };
  });
  page.once('dialog',d=>d.accept());await control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true}).click();
  await expect(control.getByRole('alert')).toContainText('Synthetic correction transaction abort');
  await expect(control.getByRole('status')).toHaveCount(0);
  if(phase==='before')await expect(control.getByLabel('Select set 2 for correction',{exact:true})).not.toBeChecked();
  else await expect(control.getByLabel('Select set 2 for correction',{exact:true})).toBeChecked();
  await page.reload();expect(await rows(page)).toEqual(before);
});
test('accepted correction survives immediate SPA navigation while the handler settles',async({page})=>{
  test.skip(phase==='before','After-only navigation race regression');
  const control=await openHistory(page),before=await rows(page);
  await control.getByLabel('Select set 2 for correction',{exact:true}).check();
  await control.getByLabel('Historical correction intent',{exact:true}).selectOption('ordinary');
  page.once('dialog',d=>d.accept());await control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true}).click();
  await page.getByRole('link',{name:'History',exact:true}).click();
  await expect.poll(async()=>(await rows(page)).sets.find(s=>s.id==='set2')?.trainingIntent?.snapshot?.context.setOverride?.objective).toBe('ordinary');
  await page.goto(`/session/${sid}`);await page.reload();const after=await rows(page);
  expect(after.prs).toEqual(before.prs);expect(after.sets.filter(s=>s.id!=='set2')).toEqual(before.sets.filter(s=>s.id!=='set2'));
});
test('mobile workflow screenshots, scroll access, selectors and preview',async({page},info)=>{
  test.setTimeout(120000);
  for(const width of [320,390]) {
    await page.setViewportSize({width,height:664});
    const control=await openHistory(page);
    await page.screenshot({path:`${directory}/history-top-${width}-${info.project.name}.png`,fullPage:false});
    await control.getByLabel('Select set 2 for correction',{exact:true}).scrollIntoViewIfNeeded();
    await page.screenshot({path:`${directory}/history-sets-${width}-${info.project.name}.png`,fullPage:false});
    if(phase==='after') {
      expect(await page.getByTestId('session-summary').evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThan(0);
      await expect(control.getByTestId('intent-set:set2')).toContainText('95 lb × 8 reps');
      await control.getByTestId('effective-intent:set1').getByText('Evidence details',{exact:true}).click();
      await control.getByLabel('Select set 2 for correction',{exact:true}).scrollIntoViewIfNeeded();
      const scrollBefore=await page.evaluate(()=>scrollY);
      await control.getByLabel('Select set 2 for correction',{exact:true}).check();
      expect(Math.abs(await page.evaluate(()=>scrollY)-scrollBefore)).toBeLessThan(80);
      await expect(control.getByTestId('effective-intent:set1').locator('details').first()).toHaveAttribute('open','');
      await control.getByTestId('historical-correction-controls').scrollIntoViewIfNeeded();
      await control.getByLabel('Historical correction intent',{exact:true}).focus();
      await page.screenshot({path:`${directory}/history-correction-${width}-${info.project.name}.png`,fullPage:false});
      await expect(control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true})).toBeInViewport({ratio:1});
      await page.setViewportSize({width,height:420});
      await control.getByLabel('Historical correction intent',{exact:true}).blur();
      await control.getByLabel('Historical correction intent',{exact:true}).focus();
      await expect(control.getByRole('button',{name:'Correct 1 selected set(s)',exact:true})).toBeInViewport({ratio:1});
      await page.setViewportSize({width,height:664});
    }
    await page.goto('/import-workout-v2');await page.getByLabel('Completed V2 workout',{exact:true}).fill(text);
    for(const [i,id] of [bench,'pull','hold'].entries()) {
      const exercise=page.getByRole('combobox',{name:`Exercise for occurrence ${i+1}`,exact:true});
      if(phase==='after') expect(await exercise.locator('option').allTextContents()).not.toEqual(expect.arrayContaining([expect.stringContaining(bench)]));
      await exercise.selectOption(id);await page.getByRole('combobox',{name:`Track for occurrence ${i+1}`,exact:true}).selectOption(id);
    }
    await page.getByRole('combobox',{name:'Track for occurrence 1',exact:true}).scrollIntoViewIfNeeded();
    await page.screenshot({path:`${directory}/binding-${width}-${info.project.name}.png`,fullPage:false});
    await page.getByRole('button',{name:'Preview completed workout',exact:true}).click();
    await page.getByRole('heading',{name:'Read-only preview',exact:true}).scrollIntoViewIfNeeded();
    if(phase==='after') await page.locator('.v2-recorded-set').first().evaluate(e=>{e.scrollIntoView({block:'start'});window.scrollBy(0,-64);});
    await page.screenshot({path:`${directory}/preview-${width}-${info.project.name}.png`,fullPage:false});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(phase==='after')expect(await page.evaluate(()=>[...document.querySelectorAll('[data-testid="isolated-v2-import"] *')].filter(e=>e.tagName!=='TEXTAREA'&&['auto','scroll'].includes(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight).length)).toBe(0);
    if(phase==='after') {
      await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Import completed workout',exact:true}).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button',{name:'Import completed workout',exact:true})).toBeInViewport({ratio:1});
      await page.setViewportSize({width,height:420});await page.getByRole('button',{name:'Import completed workout',exact:true}).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button',{name:'Import completed workout',exact:true})).toBeInViewport({ratio:1});
      await page.setViewportSize({width,height:664});
    }
  }
});
test('matching names stay explicitly disambiguated and full identities remain accessible',async({page})=>{
  test.skip(phase==='before','Concise identity labels are remediation-only');
  const other='11111111-1111-4111-8111-111111111112';
  await page.evaluate(async({bench,other})=>{const{db}=await import('/src/db.ts');const exercise=(await db.exercises.get(bench))!,track=(await db.tracks.get(bench))!;await db.exercises.add({...exercise,id:other,normalizedName:'bench press duplicate fixture'});await db.tracks.add({...track,id:other});await db.tracks.add({...track,id:'second-track'});},{bench,other});
  const before=await rows(page);
  await page.goto('/import-workout-v2');await page.getByLabel('Completed V2 workout',{exact:true}).fill('IF Workout\nFormat Version: 2\nSession: Identity review\nDate: 2026-12-04\nHeading\nwork 90x4');
  const exercise=page.getByRole('combobox',{name:'Exercise for occurrence 1',exact:true});
  expect(await exercise.inputValue()).toBe('');
  const labels=await exercise.locator('option').allTextContents();expect(labels).toContain('Bench Press · Choice 1');expect(labels).toContain('Bench Press · Choice 2');expect(labels.join(' ')).not.toContain(bench);
  await page.getByText('Compare matching exercise identities',{exact:true}).click();await expect(page.getByText(other,{exact:true})).toBeVisible();
  await exercise.selectOption(bench);
  const track=page.getByRole('combobox',{name:'Track for occurrence 1',exact:true});expect(await track.inputValue()).toBe('');
  expect(await track.locator('option').allTextContents()).toContain('Bench Press · hypertrophy · Load + reps · Choice 2');
  await track.selectOption('second-track');await page.getByText('Selected binding IDs',{exact:true}).click();await expect(page.locator('details').filter({has:page.locator('summary').getByText('Selected binding IDs',{exact:true})}).getByText('second-track',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Preview completed workout',exact:true}).click();await expect(page.getByRole('heading',{name:'Read-only preview',exact:true})).toBeVisible();expect(await rows(page)).toEqual(before);
});
