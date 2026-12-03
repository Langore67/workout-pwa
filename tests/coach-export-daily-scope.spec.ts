import { test,expect } from '@playwright/test';
import fs from 'node:fs';
import { inventory,size } from '../scripts/coach-export-size-inventory.mjs';
import { expectedDaily,provenIrrelevant } from './helpers/dailyExposureOracle';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
const DIR='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review';
const frozen=JSON.parse(fs.readFileSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21-review/after-chromium.json','utf8')).protectedEvidence;
const backup=JSON.parse(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json','utf8'));
const block=(text:string)=>text.slice(text.lastIndexOf('\nTraining Exposure\n')+1,text.lastIndexOf('\nAerobic Base Exposure\n'));

test('measure four authorized alternatives before implementation',async({page},info)=>{
  await page.goto('/');
  const a=expectedDaily(frozen.metrics.trainingExposureEvidence,frozen.report,true),b=expectedDaily(frozen.metrics.trainingExposureEvidence,frozen.report);
  const c=structuredClone(b);for(const row of c.exercises)delete row.windows.rolling_90_days;
  const results=await page.evaluate(async({frozen,backup,projections})=>{
    const old=await import('/coverage/i7e21a-baseline/formatCoachReportText.ts');
    const oldCopy=await import('/coverage/i7e21a-baseline/formatCoachExportText.ts');
    const scenario=await import('/coverage/i7e21a-baseline/scenarioExposure.ts');
    const {buildRecentSessionNoteEvidence}=await import('/src/domain/coaching/recentSessionNotes.ts');
    const {buildRecentSessionObservationsReport}=await import('/src/lib/coachReport/buildCoachReport.ts');
    const before=old.formatCoachReportText(frozen.report),copyBefore=oldCopy.formatCoachExportText(frozen.metrics);
    const {buildGymCoachHandoff}=await import('/src/domain/coaching/gymCoachHandoff.ts');
    const {IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS}=await import('/src/domain/import/ironForgeFormattingHelp.ts');
    const protocol=backup.tables.app_meta.find((r:any)=>r.key==='ai.coaching.protocol.v1');
    const instructions=JSON.parse(protocol.valueJson).instructionText;
    const exposure=(text:string)=>{
      const start=text.lastIndexOf('\nTraining Exposure\n')+1;
      const latest=text.indexOf('- Latest completed strength session:',start);
      return text.slice(start,latest<0?text.lastIndexOf('\nAerobic Base Exposure\n'):latest);
    };
    const handoff=(text:string)=>buildGymCoachHandoff({coachingInstructions:instructions,todayIntent:{dayLabel:'Friday',assignment:'Lower B',completed:false},coachExportText:text,workoutReturnInstructions:IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS});
    const rows=projections.map((evidence:any,i:number)=>{
      const report=structuredClone(frozen.report);
      if(i===3)report.recentSessionObservations=buildRecentSessionObservationsReport(buildRecentSessionNoteEvidence(backup.tables,{now:Date.parse('2026-11-27T13:51:00Z'),days:14}));
      const original=old.formatCoachReportText(report);
      const rendered=scenario.formatTrainingExposureEvidence(evidence).join('\n');
      const text=original.replace(exposure(original),rendered+'\n');
      // The actual copy formatter differs by its existing body heading only.
      const originalCopy=old.formatCoachReportText(report,{bodyHeadingOverride:'Body Composition \u2014 Coach Trend Values'});
      const copyText=originalCopy.replace(exposure(originalCopy),rendered+'\n');
      return{text,copy:copyText,handoff:handoff(copyText),evidence,rawObservationEntries:report.recentSessionObservations.length,rawTextCharacters:report.recentSessionObservations.reduce((n:number,r:any)=>n+r.rawText.length,0)};
    });
    return{before,copyBefore,handoffBefore:handoff(copyBefore),rows};
  },{frozen,backup,projections:[a,b,c,b]});
  expect(results.before).toBe(frozen.text);expect(results.before).toHaveLength(82526);expect(results.copyBefore).toHaveLength(82552);expect(results.handoffBefore).toHaveLength(85064);
  const rawSection=(text:string)=>inventory(text).sections.find((s:any)=>s.section==='Recent Session Observations');
  const differences=['Remove ALL only; retain all exercise/catalog rows.','Remove ALL; retain recorded or unresolved retained-window evidence and referenced/programming catalog metadata. IMPLEMENTED.','B plus omit R90 exercise detail; keep R90 summary. MEASURED ONLY.','B plus 14-day raw observation projection. MEASURED ONLY; production remains 21 days.'];
  const evidence=results.rows.map((r:any,i:number)=>({scenario:'ABCD'[i],scopeDifference:differences[i],...inventory(r.text),actualCopy:size(r.copy),completeHandoff:size(r.handoff),exposureSection:inventory(r.text).sections.find((s:any)=>s.section==='Training Exposure'),rawObservations:rawSection(r.text),rawObservationEntries:r.rawObservationEntries,rawTextCharacters:r.rawTextCharacters,exerciseRows:r.evidence.exercises.length,excludedRows:287-r.evidence.exercises.length,catalogEntries:r.evidence.catalogLaterality.length,classifications:(block(r.text).match(/^C\d+ = /gm)??[]).length,percentReduction:100*(82526-r.text.length)/82526}));
  fs.writeFileSync(`${DIR}/scenarios-${info.project.name}.json`,JSON.stringify({baseline:inventory(results.before),scenarios:evidence,retained:b.exercises.map((r:any)=>({canonicalExerciseId:r.canonicalExerciseId,sourceExerciseId:r.sourceExerciseId,name:r.name})),excluded:frozen.metrics.trainingExposureEvidence.exercises.filter(provenIrrelevant)},null,2));
  fs.writeFileSync(`${DIR}/frozen-before-${info.project.name}.txt`,results.before);
  for(const [i,r] of results.rows.entries()){fs.writeFileSync(`${DIR}/scenario-${'ABCD'[i]}-${info.project.name}.txt`,r.text);fs.writeFileSync(`${DIR}/scenario-${'ABCD'[i]}-copy-${info.project.name}.txt`,r.copy);fs.writeFileSync(`${DIR}/scenario-${'ABCD'[i]}-handoff-${info.project.name}.txt`,r.handoff);}
  console.log(JSON.stringify(evidence.map(r=>({scenario:r.scenario,chars:r.total.characters,copy:r.actualCopy.characters,handoff:r.completeHandoff.characters,exercises:r.exerciseRows,catalog:r.catalogEntries}))));
});
