import { test,expect } from '@playwright/test';
import fs from 'node:fs';
import { expectedDaily } from './helpers/dailyExposureOracle';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
const DIR='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review';
const frozen=JSON.parse(fs.readFileSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21-review/after-chromium.json','utf8')).protectedEvidence;
const block=(text:string)=>text.slice(text.lastIndexOf('\nTraining Exposure\n')+1,text.lastIndexOf('\nAerobic Base Exposure\n'));

test('daily export reconstructs independent projection; other text and sources stay literal',async({page},info)=>{
  await page.route('**/__daily',r=>r.fulfill({contentType:'text/html',body:'Read-only export verification'}));await page.goto('/__daily');
  const expected={scope:'daily_5_windows_v1',...expectedDaily(frozen.metrics.trainingExposureEvidence,frozen.report)};
  const actual=await page.evaluate(async frozen=>{
    const {formatCoachReportText}=await import('/src/lib/coachReport/formatCoachReportText.ts');
    const {formatCoachExportText}=await import('/src/lib/coachExport/formatCoachExportText.ts');
    const {projectDailyTrainingExposure}=await import('/src/lib/coachReport/dailyTrainingExposure.ts');
    const before=JSON.stringify(frozen),projection=projectDailyTrainingExposure(frozen.metrics.trainingExposureEvidence,frozen.report);
    const text=formatCoachReportText(frozen.report),copy=formatCoachExportText(frozen.metrics);
    const mutationProbe=projectDailyTrainingExposure(frozen.metrics.trainingExposureEvidence,frozen.report);
    mutationProbe.comparisons.windows.week_to_date.current.observedCounts.qualifyingSets=-100;
    return{text,copy,projection,unchanged:before===JSON.stringify(frozen)};
  },frozen);
  expect(actual.unchanged).toBe(true);expect(actual.projection).toEqual(expected);
  expect(decodeCompactTrainingExposure(block(actual.text))).toEqual(expected);
  expect(actual.text).toBe(fs.readFileSync(`${DIR}/scenario-B-${info.project.name}.txt`,'utf8'));
  expect(actual.copy).toBe(fs.readFileSync(`${DIR}/scenario-B-copy-${info.project.name}.txt`,'utf8'));
  expect(actual.text.replace(block(actual.text),'EXPOSURE')).toBe(frozen.text.replace(block(frozen.text),'EXPOSURE'));
  expect(block(actual.text)).not.toMatch(/\ball_history\b|\bALL\b/);
  expect(Object.keys(frozen.metrics.trainingExposureEvidence.comparisons.windows)).toHaveLength(6);
  expect(expected.exercises).toHaveLength(242);
  for(const kind of Object.keys(expected.comparisons.windows))for(const side of ['current','previous'])for(const key of ['qualifyingSets','controlSets','performedSideSets','controlPerformedSideSets']){
    const total=(rows:any[])=>rows.reduce((n,row)=>n+(row.windows[kind][side]?.[key]??0),0);
    expect(total(expected.exercises),`${kind}/${side}/${key}`).toBe(total(frozen.metrics.trainingExposureEvidence.exercises));
    expect(total(expected.exercises),`${kind}/${side}/${key}/summary`).toBe(expected.comparisons.windows[kind][side].observedCounts[key]);
  }
  fs.writeFileSync(`${DIR}/frozen-after-${info.project.name}.txt`,actual.text);fs.writeFileSync(`${DIR}/copy-after-${info.project.name}.txt`,actual.copy);
  fs.writeFileSync(`${DIR}/projection-${info.project.name}.json`,JSON.stringify({expected,actual:actual.projection,decoded:decodeCompactTrainingExposure(block(actual.text)),canonicalUnchanged:true,unaffectedTextLiteral:true},null,2));
});

test('dated history and exceptional evidence preserve retained fields and references',async({page},info)=>{
  await page.route('**/__daily-cases',r=>r.fulfill({contentType:'text/html',body:'Daily projection cases'}));await page.goto('/__daily-cases');
  const cases=await page.evaluate(async()=>{
    const {buildTrainingExposureEvidence}=await import('/src/domain/training/trainingExposureEvidence.ts');
    const {projectDailyTrainingExposure}=await import('/src/lib/coachReport/dailyTrainingExposure.ts');
    const {formatTrainingExposureEvidence}=await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const {captureTrainingIntentContext}=await import('/src/domain/sets/persistedTrainingIntent.ts');
    const now=Date.parse('2026-11-27T13:51:00Z'),day=86400000;
    const names=['recent','control_only','previous_only','previous_R90','old_only','side_specific','invalid_classification','missing_classification','reactivated'];
    const exercises:any[]=names.map((id,i)=>({id,name:id,movementTaxonomy:i===7?undefined:{taxonomyVersion:'1.1.0',disposition:'pattern',pattern:i===6?'not_a_pattern':'horizontal_push',exerciseLaterality:i===5?'unilateral':'bilateral',provenance:'reviewed_catalog_mapping'}}));
    for(const id of ['programming_only','unrelated_catalog'])exercises.push({id,name:id,movementTaxonomy:{taxonomyVersion:'1.1.0',disposition:'pattern',pattern:'horizontal_push',exerciseLaterality:'bilateral',provenance:'reviewed_catalog_mapping'}});
    const tracks=exercises.map(e=>({id:`track-${e.id}`,exerciseId:e.id,trackType:e.id==='control_only'?'corrective':'strength',trackingMode:'weightedReps'}));
    const sessions=[{id:'coverage',startedAt:now-500*day,endedAt:now-500*day+1000},...names.map((id,i)=>({id,startedAt:now-[1,2,8,120,400,4,5,6,300][i]*day,endedAt:now-[1,2,8,120,400,4,5,6,300][i]*day+1000}))];
    const sets=names.map(id=>({id:`set-${id}`,trackId:`track-${id}`,sessionId:id,setType:'working',weight:100,reps:8,...(id==='side_specific'?{unilateralSide:'left'}:{}),createdAt:sessions.find(s=>s.id===id)!.startedAt,completedAt:sessions.find(s=>s.id===id)!.endedAt}));
    const report:any={programmingContext:{strengthGoalProgress:[{exerciseId:'programming_only',exerciseName:'programming_only'}]}};
    const build=(asOf:number)=>buildTrainingExposureEvidence({exercises,tracks,sessions,sets,asOf} as any);
    const base=build(now);
    const variants:[string,any][]=[['dated_history',base],['empty',buildTrainingExposureEvidence({exercises:[],tracks:[],sessions:[],sets:[],asOf:now} as any)],['aged_out',build(now+200*day)]];
    const partial=structuredClone(base);partial.exercises.find((e:any)=>e.canonicalExerciseId==='old_only')!.windows.rolling_90_days.differences.qualifyingSets.current=null;variants.push(['partial_unavailable',partial]);
    const partialPositive=structuredClone(base);partialPositive.exercises.find((e:any)=>e.canonicalExerciseId==='recent')!.windows.rolling_90_days.differences.qualifyingSets.current=null;variants.push(['partial_recorded',partialPositive]);
    variants.push(['DST_fall',build(Date.parse('2026-11-02T13:51:00Z'))],['DST_spring',build(Date.parse('2027-03-15T13:51:00Z'))]);
    const structuredSets:any[]=[],sessionItems:any[]=[];
    for(const exposure of ['productive','practice']){
      const track=tracks.find(t=>t.exerciseId==='recent')!;
      const occurrence:any={id:`structured-${exposure}`,sessionId:'recent',trackId:track.id,order:1,trainingIntent:{contractVersion:'1.0.0',exerciseId:'recent',designation:{objective:'technique_development',exposure,executionStandard:{kind:'unknown'}}}};
      const set:any={...sets[0],id:occurrence.id};
      set.trainingIntent={contractVersion:'1.0.0',occurrenceId:occurrence.id,snapshot:{capturedAt:set.completedAt,operation:'completion',context:captureTrainingIntentContext(set,occurrence,track as any,'recent')}};
      sessionItems.push(occurrence);structuredSets.push(set);
    }
    variants.push(['mixed_legacy_structured',buildTrainingExposureEvidence({exercises,tracks,sessions,sets:[...sets,...structuredSets],sessionItems,asOf:now} as any)]);
    const unresolved=structuredClone(base);delete (unresolved.exercises.find((e:any)=>e.canonicalExerciseId==='old_only') as any).canonicalExerciseId;variants.push(['unresolved_identity',unresolved]);
    const exceptional=structuredClone(base);exceptional.exercises.find((e:any)=>e.canonicalExerciseId==='old_only')!.windows.rolling_28_days.differences.controlSets.difference=1;variants.push(['diagnostic_disagreement',exceptional]);
    const newSession={id:'reactivated-now',startedAt:now-day,endedAt:now-day+1000};
    variants.push(['reactivated',buildTrainingExposureEvidence({exercises,tracks,sessions:[...sessions,newSession],sets:[...sets,{id:'reactivated-set',sessionId:newSession.id,trackId:'track-reactivated',setType:'working',weight:100,reps:8,createdAt:newSession.startedAt,completedAt:newSession.endedAt}],asOf:now} as any)]);
    return variants.map(([name,evidence])=>{const before=JSON.stringify(evidence),projection=projectDailyTrainingExposure(evidence,report);return{name,evidence,report,projection,text:formatTrainingExposureEvidence(projection).join('\n'),unchanged:before===JSON.stringify(evidence)}});
  });
  for(const row of cases){
    expect(row.unchanged,row.name).toBe(true);
    const expected={scope:'daily_5_windows_v1',...expectedDaily(row.evidence,row.report)};
    expect(row.projection,row.name).toEqual(expected);expect(decodeCompactTrainingExposure(row.text),row.name).toEqual(expected);
  }
  const base=cases[0].projection;
  expect(base.exercises.map((e:any)=>e.canonicalExerciseId)).toEqual(expect.arrayContaining(['recent','control_only','previous_only','previous_R90','side_specific','invalid_classification','missing_classification']));
  expect(base.exercises.map((e:any)=>e.canonicalExerciseId)).not.toContain('old_only');
  expect(base.catalogLaterality.map((e:any)=>e.id)).toContain('programming_only');expect(base.catalogLaterality.map((e:any)=>e.id)).not.toContain('unrelated_catalog');
  fs.writeFileSync(`${DIR}/focused-${info.project.name}.json`,JSON.stringify(cases,null,2));
});
