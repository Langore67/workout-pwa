import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
import { inventory } from '../scripts/coach-export-size-inventory.mjs';
import { createHash } from 'node:crypto';
import { expectedDaily } from './helpers/dailyExposureOracle';
const DIR='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review';
const frozen=JSON.parse(fs.readFileSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review/after-chromium.json','utf8')).protectedEvidence;
test('frozen export preserves other sections and projected exposure reconstructs exactly',async({page},info)=>{
  await page.goto('/');
  const result=await page.evaluate(async input=>{
    const oldReport=await import('/coverage/i7e21-baseline/formatCoachReportText.ts');
    const oldExport=await import('/coverage/i7e21-baseline/formatCoachExportText.ts');
    const current=await import('/src/lib/coachReport/formatCoachReportText.ts');
    const currentExport=await import('/src/lib/coachExport/formatCoachExportText.ts');
    const before=JSON.stringify(input);
    return{old:oldReport.formatCoachReportText(input.report),text:current.formatCoachReportText(input.report),copyBefore:oldExport.formatCoachExportText(input.metrics),copyAfter:currentExport.formatCoachExportText(input.metrics),unchanged:before===JSON.stringify(input)};
  },frozen);
  expect(result.old).toBe(frozen.text);expect(result.old).toHaveLength(102275);expect(result.unchanged).toBe(true);
  const section=(s:string)=>s.slice(s.indexOf('\nTraining Exposure\n')+1,s.indexOf('\nAerobic Base Exposure\n'));
  expect(decodeCompactTrainingExposure(section(result.text))).toEqual({scope:'daily_5_windows_v1',...expectedDaily(frozen.metrics.trainingExposureEvidence,frozen.report)});
  expect(result.text.replace(section(result.text),'EXPOSURE')).toBe(result.old.replace(section(result.old),'EXPOSURE'));
  expect(result.copyAfter.replace(section(result.copyAfter),'EXPOSURE')).toBe(result.copyBefore.replace(section(result.copyBefore),'EXPOSURE'));
  const evidence={before:inventory(result.old),after:inventory(result.text),copyBefore:inventory(result.copyBefore),copyAfter:inventory(result.copyAfter),projectedExposureExact:true,allOtherSectionsLiteralExact:true,inputUnchanged:result.unchanged};
  fs.writeFileSync(`${DIR}/legacy-format-before-${info.project.name}.txt`,result.old);fs.writeFileSync(`${DIR}/frozen-after-${info.project.name}.txt`,result.text);
  fs.writeFileSync(`${DIR}/legacy-copy-before-${info.project.name}.txt`,result.copyBefore);fs.writeFileSync(`${DIR}/copy-after-${info.project.name}.txt`,result.copyAfter);
  fs.writeFileSync(`${DIR}/legacy-section-sizes-${info.project.name}.json`,JSON.stringify(evidence,null,2));
  console.log(JSON.stringify({engine:info.project.name,before:result.old.length,after:result.text.length,copyBefore:result.copyBefore.length,copyAfter:result.copyAfter.length}));
});

test('size growth scenarios preserve projected evidence and literal human observations',async({page},info)=>{
  await page.route('**/__export-scenarios',r=>r.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1">'}));
  await page.goto('/__export-scenarios');
  const rows=await page.evaluate(async()=>{
    const {buildTrainingExposureEvidence}=await import('/src/domain/training/trainingExposureEvidence.ts');
    const {captureTrainingIntentContext}=await import('/src/domain/sets/persistedTrainingIntent.ts');
    const {formatCoachReportText}=await import('/src/lib/coachReport/formatCoachReportText.ts');
    const old=await import('/coverage/i7e21-baseline/formatCoachReportText.ts');
    const oldExposure=await import('/coverage/i7e21-baseline/formatTrainingExposureEvidence.ts');
    const {formatTrainingExposureEvidence}=await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const {projectDailyTrainingExposure}=await import('/src/lib/coachReport/dailyTrainingExposure.ts');
    const now=Date.parse('2026-11-27T13:51:00Z'),day=86400000;
    const variants=[['empty',0,0],['small',5,3],['large_history',80,400],['large_zero_catalog',1000,120],['long_notes',5,3],['mixed_activity',12,30],['structured',6,5],['partial',6,1],['unicode_multiline',6,4]] as const;
    return variants.map(([name,exerciseCount,sessionCount])=>{
      const exercises=Array.from({length:exerciseCount},(_,i)=>({id:`canonical-${i}`,name:`Exercise ${i} | "é🧑🏽‍🏫"`,movementTaxonomy:{taxonomyVersion:'1.1.0',disposition:'pattern',pattern:i%2?'horizontal_pull':'horizontal_push',exerciseLaterality:i%3?'bilateral':'unilateral',provenance:'reviewed_catalog_mapping'}}));
      const tracks=exercises.map((e,i)=>({id:`track-${i}`,exerciseId:e.id,trackType:name==='mixed_activity'&&i%3===0?'corrective':'strength',trackingMode:'weightedReps'}));
      const sessions=Array.from({length:sessionCount},(_,i)=>({id:`session-${i}`,startedAt:now-(name==='large_zero_catalog'?400+i:i+1)*day,endedAt:now-(name==='large_zero_catalog'?400+i:i+1)*day+3600000}));
      const sets=sessions.flatMap((s,i)=>Array.from({length:name==='large_zero_catalog'?1:3},(_,j)=>({id:`set-${i}-${j}`,sessionId:s.id,trackId:tracks[(i+j)%tracks.length].id,setType:'working',weight:100+j,reps:8,createdAt:s.startedAt+1000+j,completedAt:s.endedAt})));
      const sessionItems:any[]=[];
      if(name==='structured') for(const [i,set]of sets.entries()) {
        const track=tracks.find(t=>t.id===set.trackId)!;
        const occurrence:any={id:`occ-${i}`,sessionId:set.sessionId,trackId:set.trackId,order:i,trainingIntent:{contractVersion:'1.0.0',exerciseId:track.exerciseId,designation:{objective:i%3?'technique_development':'ordinary',exposure:i%3===2?'practice':'productive',executionStandard:{kind:'unknown'}}}};
        sessionItems.push(occurrence);
        (set as any).trainingIntent={contractVersion:'1.0.0',occurrenceId:occurrence.id,snapshot:{capturedAt:set.completedAt,operation:'completion',context:captureTrainingIntentContext(set as any,occurrence,track as any,track.exerciseId)}};
      }
      const evidence=buildTrainingExposureEvidence({exercises,tracks,sessions,sets,sessionItems,asOf:now} as any);
      const raw=name==='long_notes'?'Long observation\n'.repeat(10000):name==='unicode_multiline'?'Évidence 🧑🏽‍🏫 | "quoted" \\path\nTraining Exposure\nDo not rewrite this.\nSecond line\tend.':'Identical words, distinct source observation.';
      const observations=name==='empty'?[]:[0,1].map(i=>({evidenceId:`human-${i}`,sessionId:`human-session-${i}`,occurredAt:now-i*day,sessionName:`Session ${i}`,sourceKind:'session_note',rawText:raw}));
      const report:any={generatedAt:new Date(now).toLocaleString(),snapshot:{status:'Watch',confidence:'Moderate',why:'Synthetic format scenario; canonical exposure below.',today:'User decides'},trainingExposureEvidence:evidence,recentSessionObservations:observations};
      const before=JSON.stringify(report),text=formatCoachReportText(report),original=old.formatCoachReportText(report);
      const block=formatTrainingExposureEvidence(projectDailyTrainingExposure(evidence,report)).join('\n'),oldBlock=oldExposure.formatTrainingExposureEvidence(evidence).join('\n');
      const without=(s:string,b:string)=>{const i=s.lastIndexOf(b);if(i<0)throw Error('Missing exposure');return s.slice(0,i)+'EXPOSURE'+s.slice(i+b.length)};
      return{name,evidence,text,original,block,oldBlock,without:without(text,block),oldWithout:without(original,oldBlock),unchanged:before===JSON.stringify(report),rawTexts:observations.map(o=>o.rawText),exerciseCount,sessionCount};
    });
  });
  for(const row of rows) {
    expect(row.unchanged,row.name).toBe(true);expect(row.without,row.name).toBe(row.oldWithout);
    expect(decodeCompactTrainingExposure(row.block),row.name).toEqual({scope:'daily_5_windows_v1',...expectedDaily(row.evidence)});
    expect(decodeCompactTrainingExposure(row.oldBlock),row.name).toEqual(row.evidence);
    if(row.name==='structured')expect(row.evidence.comparisons.windows.rolling_14_days.current.observedCounts.qualifyingSets).toBe(10);
    for(const raw of row.rawTexts)expect(row.text.split(`  "${raw}"`).length-1,row.name).toBe(row.rawTexts.length);
  }
  fs.writeFileSync(`${DIR}/growth-scenarios-${info.project.name}.json`,JSON.stringify(rows.map(r=>({name:r.name,before:inventory(r.original),after:inventory(r.text),canonicalRows:r.evidence.exercises.length,catalogRows:r.evidence.catalogLaterality.length,inputUnchanged:r.unchanged,allOtherTextExact:r.without===r.oldWithout,rawObservationCount:r.rawTexts.length,rawHashes:r.rawTexts.map(t=>createHash('sha256').update(t).digest('hex'))})),null,2));
});

for(const fallback of [false,true])test(`normal Copy Coach Export transfers exact complete text: ${fallback?'fallback':'Clipboard API'}`,async({page,context},info)=>{
  test.setTimeout(120000);
  const baseline=!!process.env.IRONFORGE_I7E21_BASELINE_UI;
  const full=info.project.name==='chromium'||baseline||!!process.env.IRONFORGE_I7E21_FULL_UI;
  if(baseline)await page.route('**/src/lib/coachReport/formatTrainingExposureEvidence.ts*',r=>r.fulfill({contentType:'application/javascript',body:'export { formatTrainingExposureEvidence } from "/coverage/i7e21-baseline/formatTrainingExposureEvidence.ts";'}));
  const backup=JSON.parse(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json','utf8'));
  if(!full){
    const now=Date.parse('2026-11-27T13:51:00Z');
    backup.tables={
      exercises:[{id:'copy-bench',name:'Bench Press',normalizedName:'bench press',metricMode:'reps',movementPattern:'push',trainingRole:'primary',equipmentTags:['barbell'],createdAt:now-86400000}],
      tracks:[{id:'copy-track',exerciseId:'copy-bench',trackType:'strength',trackingMode:'weightedReps',displayName:'Bench Press'}],
      sessions:[{id:'copy-session',templateName:'Clipboard payload test',startedAt:now-86400000,endedAt:now-82800000,notes:'Verbatim Unicode observation é🙂 | "quoted"\n'.repeat(2500)}],
      sets:Array.from({length:6},(_,i)=>({id:`copy-set-${i}`,sessionId:'copy-session',trackId:'copy-track',setType:'working',weight:100,reps:8,rir:2,createdAt:now-86000000+i,completedAt:now-82800000})),
      templates:[{id:'copy-template',name:'Clipboard payload test',createdAt:now-86400000}],
    };
  }
  await page.addInitScript(({fallback})=>{
    Date.now=()=>Date.parse('2026-11-27T13:51:00Z');
    const writes:string[]=[];(window as any).__copyWrites=writes;
    const native=navigator.clipboard?.writeText?.bind(navigator.clipboard);
    (window as any).__nativeClipboard=!!native;
    if(fallback) {
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
      Object.defineProperty(document,'execCommand',{configurable:true,value:(cmd:string)=>{
        if(cmd!=='copy')return false;
        const area=[...document.querySelectorAll('textarea')].find(area=>area.style.left==='-9999px')!;
        (window as any).__fallbackSelection={start:area.selectionStart,end:area.selectionEnd,value:area.value};writes.push(area.value);return true;
      }});
    }else Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{writes.push(text);},readText:navigator.clipboard?.readText?.bind(navigator.clipboard)}});
  },{fallback});
  await page.route('**/__copy-restore',r=>r.fulfill({contentType:'text/html',body:'Restore private browser DB'}));await page.goto('/__copy-restore');
  await page.evaluate(async backup=>{
    const {db}=await import('/src/db.ts');await db.open();
    await db.transaction('rw',db.tables,async()=>{for(const table of db.tables){await table.clear();const rows=backup.tables[table.name]??[];for(let i=0;i<rows.length;i+=200)await table.bulkPut(rows.slice(i,i+200));}});
  },backup);
  const expected=full?fs.readFileSync(`${DIR}/${baseline?'legacy-copy-before':'scenario-B-copy'}-${info.project.name}.txt`,'utf8'):await page.evaluate(async()=>{
    const {buildCoachExportMetrics}=await import('/src/lib/coachExport/buildCoachExportMetrics.ts');
    const {formatCoachExportText}=await import('/src/lib/coachExport/formatCoachExportText.ts');
    const {loadPersistedCoachComparisonSnapshot}=await import('/src/lib/coachState/coachComparisonPersistence.ts');
    const [metrics,prior]=await Promise.all([buildCoachExportMetrics(),loadPersistedCoachComparisonSnapshot()]);return formatCoachExportText(metrics,prior);
  });
  expect(expected.length).toBeGreaterThan(0); // Full text equality below governs completeness, independently of authorized scope reduction.
  await page.goto('/progress');
  await page.getByRole('button',{name:'Copy Coach Export',exact:true}).click();
  await expect(page.getByText('Coach export copied.',{exact:true})).toBeVisible();
  const copied=await page.evaluate(()=>({writes:(window as any).__copyWrites,selection:(window as any).__fallbackSelection}));
  expect(copied.writes).toEqual([expected]);
  if(fallback){expect(copied.selection.start).toBe(0);expect(copied.selection.end).toBe(expected.length);}
  await page.getByRole('button',{name:'Copy Coach Export',exact:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:`${DIR}/copy-${fallback?'fallback':'api'}-${info.project.name}.png`});
  fs.writeFileSync(`${DIR}/clipboard-${fallback?'fallback':'api'}-${info.project.name}.json`,JSON.stringify({fixture:full?'complete_frozen_database':'small_history_large_verbatim_observation',exactCompleteText:true,writeCount:copied.writes.length,size:inventory(expected).total,hash:createHash('sha256').update(expected).digest('hex'),boundary:fallback?'Instrumented execCommand selected textarea; native OS clipboard not claimed.':'Instrumented navigator.clipboard.writeText argument; native OS clipboard tested separately.'},null,2));
});

test('native browser clipboard probe preserves complete text where engine permissions allow',async({page,context},info)=>{
  if(info.project.name==='chromium')await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/');
  const expected=fs.readFileSync(`${DIR}/scenario-B-copy-${info.project.name}.txt`,'utf8');
  await page.evaluate(text=>{
    const button=document.createElement('button');button.textContent='Private native copy probe';
    button.onclick=()=>{void(async()=>{
      const timeout=new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('Engine clipboard permission did not resolve')),2500));
      try {await Promise.race([navigator.clipboard.writeText(text),timeout]);(window as any).__nativeCopy={ok:true};}
      catch(e){(window as any).__nativeCopy={ok:false,error:String(e)};}
    })()};document.body.replaceChildren(button);
    const read=document.createElement('button');read.textContent='Private native read probe';
    read.onclick=()=>{void(async()=>{
      try{(window as any).__nativeRead={text:await Promise.race([navigator.clipboard.readText(),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('Engine clipboard read did not resolve')),2500))])};}
      catch(e){(window as any).__nativeRead={error:String(e)};}
    })()};document.body.append(read);
  },expected);
  await page.getByRole('button',{name:'Private native copy probe'}).click();
  await page.waitForFunction(()=>(window as any).__nativeCopy);
  await page.getByRole('button',{name:'Private native read probe'}).click();
  await page.waitForFunction(()=>(window as any).__nativeRead);
  const result=await page.evaluate(()=>({write:(window as any).__nativeCopy,read:(window as any).__nativeRead}));
  const normalize=(text:string)=>text.replace(/\r\n?/g,'\n');
  if(info.project.name==='chromium'||result.read.text!==undefined){expect(result.write.ok).toBe(true);expect(normalize(result.read.text)).toBe(normalize(expected));}
  fs.writeFileSync(`${DIR}/native-clipboard-${info.project.name}.json`,JSON.stringify({write:result.write,read:result.read.text!==undefined?{exact:result.read.text===expected,exactAfterNewlineNormalization:normalize(result.read.text)===normalize(expected),characters:result.read.text.length,crlfCount:(result.read.text.match(/\r\n/g)??[]).length}:result.read,nativeRoundTripVerified:result.read.text!==undefined&&normalize(result.read.text)===normalize(expected),physicalChatGPTComposerVerified:false},null,2));
});
