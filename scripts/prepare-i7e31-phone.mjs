// Disposable acceptance fixture preparation, not application functionality.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from '@playwright/test';
const backupPath=process.argv[2];
if(!backupPath)throw Error('Supply an explicit backup path for disposable phone fixtures.');
const bytes=fs.readFileSync(backupPath),hash=createHash('sha256').update(bytes).digest('hex').toUpperCase();

const backup=JSON.parse(bytes.toString('utf8'));
const dir=path.resolve('coverage/i7e31/enabled/review');
const privateDir=path.join(process.env.TEMP,'ironforge-i7e31-review','physical-iphone');
fs.mkdirSync(dir,{recursive:true});fs.mkdirSync(privateDir,{recursive:true});
const browser=await chromium.launch();
const results=[];
try{
 for(const historical of [false,true]){
  const context=await browser.newContext({timezoneId:'America/New_York'}),page=await context.newPage();
  await page.route('**/__prepare-phone',r=>r.fulfill({contentType:'text/html',body:'Disposable fixture preparation'}));
  await page.goto('http://127.0.0.1:5196/__prepare-phone');
  const out=await page.evaluate(async({backup,historical})=>{
   const {V2_ISOLATED_IMPORT_ENABLED}=await import('/src/domain/import/isolatedStructuredTrainingCapability.ts');
   if(!V2_ISOLATED_IMPORT_ENABLED)throw Error('Compiled enabled review build required.');
   const {db}=await import('/src/db.ts'),repo=await import('/src/domain/sets/trainingIntentRepository.ts');
   const {canonicalTrainingExerciseId,assertTrainingIntentRecords}=await import('/src/domain/sets/persistedTrainingIntent.ts');
   const {restoreDbFromJsonText}=await import('/src/dbBackup.ts');
   const {finalizeGymSessionWrites}=await import('/src/finalizeSession.ts');
   const {buildStructuredTrainingEvidence}=await import('/src/lib/coachExport/structuredTrainingEvidence.ts');
   const {buildTrainingExposureEvidence}=await import('/src/domain/training/trainingExposureEvidence.ts');
   const now=Date.now(),chosen=[],used=new Set();
   for(const track of backup.tables.tracks){
    if(track.trackingMode!=='weightedReps'||track.trackType!=='hypertrophy')continue;
    let id;try{id=canonicalTrainingExerciseId(track,backup.tables.exercises);}catch{continue;}
    const exercise=backup.tables.exercises.find(e=>e.id===id),pr=backup.tables.trackPrs.find(p=>p.trackId===track.id);
    if(!exercise||(exercise.metricMode&&exercise.metricMode!=='reps')||used.has(id)||!(pr?.bestWeightValue>1))continue;
    chosen.push({track,exerciseId:id});used.add(id);if(chosen.length===6)break;
   }
   if(chosen.length!==6)throw Error('Six source-bound tracks required.');
   const tables=historical?backup.tables:Object.fromEntries(Object.entries(backup.tables).map(([name,rows])=>[name,['exercises','tracks','app_meta'].includes(name)?rows:[]]));
   await restoreDbFromJsonText(JSON.stringify({...backup,tables}));
   const records=async()=>Object.fromEntries(await Promise.all(db.tables.map(async t=>[t.name,await t.toArray()])));
   const before=await records();
   // Avoid automatic empty-template E2E seeding on the real Start page.
   if(!historical)await db.templates.add({id:'phone-acceptance-only',name:'SYNTHETIC phone acceptance; not real training',createdAt:now});
   const kind=historical?'historical':'representative',sessionId=`phone-${kind}-probe`;
   await db.sessions.add({id:sessionId,templateName:`SYNTHETIC PHYSICAL IPHONE ${kind.toUpperCase()} TEST ONLY`,startedAt:now-3600000,
    notes:'Synthetic acceptance fixture only. Verbatim '+String.fromCodePoint(0xE9,0x1F642)+'\nNever treat this probe as the user\'s actual workout.'});
   for(let i=0;i<chosen.length;i++){
    const {track}=chosen[i],occurrence=`${sessionId}-occ-${i}`;
    await db.sessionItems.add({id:occurrence,sessionId,trackId:track.id,orderIndex:i,createdAt:now-3600000});
    await repo.setOccurrenceTrainingIntent(occurrence,{objective:'ordinary',exposure:'productive',executionStandard:{kind:'unknown'}});
    for(let j=0;j<3;j++){
     const override=j===0?undefined:j===1?{objective:'technique_development'}:i%2?{exposure:'control'}:{objective:'technique_development',exposure:'practice'};
     await repo.addTrainingIntentSet({id:`${sessionId}-${i}-${j}`,sessionId,trackId:track.id,setType:'working',weight:historical?0:45+i*10,reps:historical?1:8,rir:2,
      createdAt:now-3000000+(i*3+j)*60000,completedAt:now-3000000+(i*3+j)*60000,notes:'Distinct source note, identical wording.'},occurrence,override);
    }
   }
   await finalizeGymSessionWrites(sessionId);
   await repo.setOccurrenceTrainingIntent(`${sessionId}-occ-0`,{objective:'technique_development',exposure:'productive',executionStandard:{kind:'unknown'}});
   const after=await records(),input={...await repo.readTrainingIntentRecords(),asOf:Date.now()};
   assertTrainingIntentRecords(input);
   const evidence=buildStructuredTrainingEvidence(input,buildTrainingExposureEvidence(input),[]);
   return{payload:{meta:{app:'WorkOut App',backupVersion:2,exportedAt:new Date(now).toISOString(),dbName:'workout_mvp_db',tableNames:Object.keys(after)},tables:after},
    before:historical?before:null,evidence,chosen,kind,now};
  },{backup,historical});
  assert.equal(out.evidence.rows.length,18);assert.equal(out.evidence.rows[0].context.objective,'ordinary');
  assert(out.evidence.rows.every(r=>r.context.executionStandard.kind==='unknown'));
  if(historical){
   assert.equal(out.payload.tables.trackPrs.length,backup.tables.trackPrs.length);
   for(const [table,rows]of Object.entries(out.before)){
    const key=r=>table==='trackPrs'?r.trackId:r.id??r.key;
    const byId=new Map(out.payload.tables[table].map(row=>[key(row),row]));
    assert.deepEqual(rows.map(row=>byId.get(key(row))),rows);
   }
  }
  const data=JSON.stringify(out.payload),filename=`${out.kind}.json`;
  fs.writeFileSync(path.join(dir,filename),data);fs.writeFileSync(path.join(privateDir,filename),data);
  fs.writeFileSync(path.join(privateDir,`${out.kind}-canonical-structured-evidence.json`),JSON.stringify(out.evidence,null,2));
  const profile={};for(const r of out.evidence.rows){const key=`${r.context.objective}/${r.context.exposure}`;profile[key]=(profile[key]??0)+1;}
  results.push({kind:out.kind,file:path.join(dir,filename),privateCopy:path.join(privateDir,filename),sha256:createHash('sha256').update(data).digest('hex'),utf8Bytes:Buffer.byteLength(data),preparedAt:new Date(out.now).toISOString(),
   sessionId:`phone-${out.kind}-probe`,sets:out.payload.tables.sets.length,structuredRows:18,profile,
   measurements:historical?'0 lb x 1, RIR 2 on every probe set':'45/55/65/75/85/95 lb by exercise, three sets of eight, RIR 2',
   historicalRecordsPreserved:historical?true:null,historicalPRs:historical?backup.tables.trackPrs.length:0,totalPRRows:out.payload.tables.trackPrs.length,
   completedSnapshotWinsAfterDefaultChange:true,chosen:out.chosen.map(x=>({exerciseId:x.exerciseId,trackId:x.track.id,name:x.track.displayName})),
   completeHandoffGeneration:'Physical iPhone Start page, current device clock and local timezone; no frozen export file substituted.'});
  await context.close();
 }
}finally{await browser.close();}
assert.equal(createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex').toUpperCase(),hash);
const manifest={sourceBackupExportedAt:backup.meta.exportedAt, productionDataModified:false, purpose:'One-time private disposable iPhone database setup; not a handoff attachment or public import feature',backupHashBefore:hash,backupHashAfter:hash,results};
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest,null,2));fs.writeFileSync(path.join(privateDir,'manifest.json'),JSON.stringify(manifest,null,2));
fs.writeFileSync(path.join(dir,'index.html'),'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Private phone acceptance fixtures</title><h1>Private iPhone acceptance setup</h1><p>Use only the disposable LAN origin. These are synthetic test databases. Restore only in Safari Private Browsing on the dedicated test URL.</p><p><a download="representative.json" href="./representative.json">Download representative database fixture</a></p><p><a download="historical.json" href="./historical.json">Download historical database fixture</a></p><p><a href="./manifest.json">Fixture identities and expected evidence</a></p><p>After setup use IronForge Start &rarr; Copy Gym Coach Handoff. Do not attach these files to Gym Coach.</p>');
console.log(JSON.stringify(manifest,null,2));
