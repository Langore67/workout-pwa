import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {size,inventory} from '../scripts/coach-export-size-inventory.mjs';
const DIR=process.env.IRONFORGE_I7E22_DIRECTORY ?? 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e22-review';
const prior='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review';
const frozen=JSON.parse(fs.readFileSync(`${prior}/after-chromium.json`,'utf8')).protectedEvidence;
const backup=JSON.parse(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json','utf8'));
test('frozen legacy export is literal; isolated instruction and representative evidence size deltas reconcile',async({page},info)=>{
 await page.route('**/__e22-size',r=>r.fulfill({contentType:'text/html',body:'Private export size reconciliation'}));await page.goto('/__e22-size');
 const fixture=JSON.parse(fs.readFileSync(`${DIR}/roundtrip-${info.project.name}.json`,'utf8'));
 const result=await page.evaluate(async({frozen,backup,fixture})=>{
  const {formatCoachReportText}=await import('/src/lib/coachReport/formatCoachReportText.ts');
  const {formatCoachExportText}=await import('/src/lib/coachExport/formatCoachExportText.ts');
  const old=await import('/coverage/i7e22-baseline/formatCoachReportText.ts');
  const {getGymCoachReturnInstructions}=await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
  const {IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS}=await import('/src/domain/import/ironForgeFormattingHelp.ts');
  const {buildGymCoachHandoff}=await import('/src/domain/coaching/gymCoachHandoff.ts');
  const saved=JSON.parse(backup.tables.app_meta.find((r:any)=>r.key==='ai.coaching.protocol.v1').valueJson).instructionText;
  const wrap=(context:string,instructions:string)=>buildGymCoachHandoff({coachingInstructions:saved,todayIntent:{dayLabel:'Friday',assignment:'Lower B',completed:false},coachExportText:context,workoutReturnInstructions:instructions});
  const text=formatCoachReportText(frozen.report),copy=formatCoachExportText(frozen.metrics);
  const before=wrap(copy,IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS),after=wrap(copy,getGymCoachReturnInstructions());
  const structuredOld=old.formatCoachReportText(fixture.report),structuredNow=formatCoachReportText(fixture.report);
  return{text,copy,before,after,oldInstructions:IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS,newInstructions:getGymCoachReturnInstructions(),structuredOld,structuredNow,structuredBlock:fixture.block};
 },{frozen,backup,fixture});
 // User-authorized legend correction only. Keep every other frozen character literal.
 const correctLegend=(text:string)=>text.replace('Complete export format: 2. Only Training Exposure tables/class definitions are compact; all other sections remain literal.',
  'Training Exposure compact format: 2. Other sections use their own declared formats.')
  .replace('Every identity and row remains present.','Every projected identity and row remains present.');
 const corrected=correctLegend(frozen.text);
 const legendDelta=corrected.length-frozen.text.length;
 expect(result.text).toBe(corrected);expect(result.text).toHaveLength(76644+legendDelta);expect(result.copy).toHaveLength(76670+legendDelta);expect(result.before).toHaveLength(79182+legendDelta);
 expect(result.after.replace(result.newInstructions,'INSTRUCTIONS')).toBe(result.before.replace(result.oldInstructions,'INSTRUCTIONS'));
 expect(result.structuredNow.replace(result.structuredBlock+'\n','')).toBe(correctLegend(result.structuredOld));
 const evidence={baseline:'31fc14c',authorizedLegendDelta:legendDelta,frozen:{before:inventory(frozen.text),after:inventory(result.text),copy:size(result.copy),handoffBefore:size(result.before),handoffAfter:size(result.after),structuredEvidenceContribution:0,instructionContribution:result.newInstructions.length-result.oldInstructions.length,otherChange:legendDelta,absoluteDelta:result.after.length-result.before.length,percentageDelta:100*(result.after.length-result.before.length)/result.before.length},instructions:{v1:size(result.oldInstructions),isolatedV2:size(result.newInstructions)},representative:{before:inventory(result.structuredOld),after:inventory(result.structuredNow),structuredEvidenceContribution:result.structuredNow.length-result.structuredOld.length-legendDelta,otherChange:legendDelta,block:size(result.structuredBlock),absoluteDelta:result.structuredNow.length-result.structuredOld.length,percentageDelta:100*(result.structuredNow.length-result.structuredOld.length)/result.structuredOld.length},physicalIphoneAcceptance:'Pending; automated formatting/clipboard tests do not establish native ChatGPT composer acceptance.'};
 fs.writeFileSync(`${DIR}/size-reconciliation-${info.project.name}.json`,JSON.stringify(evidence,null,2));
 fs.writeFileSync(`${DIR}/frozen-before-${info.project.name}.txt`,frozen.text);fs.writeFileSync(`${DIR}/frozen-after-${info.project.name}.txt`,result.text);
 fs.writeFileSync(`${DIR}/copy-after-${info.project.name}.txt`,result.copy);fs.writeFileSync(`${DIR}/handoff-before-${info.project.name}.txt`,result.before);fs.writeFileSync(`${DIR}/handoff-after-${info.project.name}.txt`,result.after);
 fs.writeFileSync(`${DIR}/representative-before-${info.project.name}.txt`,result.structuredOld);fs.writeFileSync(`${DIR}/representative-after-${info.project.name}.txt`,result.structuredNow);
 console.log(JSON.stringify({engine:info.project.name,frozenCopy:result.copy.length,fullHandoff:result.after.length,addedInstructions:evidence.frozen.instructionContribution,representativeEvidence:evidence.representative.structuredEvidenceContribution}));
});
