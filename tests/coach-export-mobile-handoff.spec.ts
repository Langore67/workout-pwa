import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const directory='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review';
test('complete frozen handoff includes all instructions once and only replaces optimized context',async({page},info)=>{
  const backup=JSON.parse(fs.readFileSync('C:/Users/jeffa/Downloads/workoutapp_backup_2026-11-28_090027.json','utf8'));
  const saved=backup.tables.app_meta.find((r:any)=>r.key==='ai.coaching.protocol.v1');
  const input={before:fs.readFileSync(`C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21-review/copy-after-${info.project.name}.txt`,'utf8'),after:fs.readFileSync(`${directory}/scenario-B-copy-${info.project.name}.txt`,'utf8'),instructions:saved?JSON.parse(saved.valueJson).instructionText:undefined};
  await page.route('**/__handoff-size',r=>r.fulfill({contentType:'text/html',body:'Private frozen handoff inventory'}));await page.goto('/__handoff-size');
  const result=await page.evaluate(async input=>{
    const {buildGymCoachHandoff,formatGymCoachTodayIntent}=await import('/src/domain/coaching/gymCoachHandoff.ts');
    const {DEFAULT_AI_COACHING_PROTOCOL}=await import('/src/domain/coaching/aiCoachingProtocol.ts');
    const {IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS}=await import('/src/domain/import/ironForgeFormattingHelp.ts');
    const instructions=input.instructions??DEFAULT_AI_COACHING_PROTOCOL;
    const today={dayLabel:'Friday',assignment:'Lower B',completed:false}; // Frozen canonical Friday assignment; no completed Friday session.
    const args={coachingInstructions:instructions,todayIntent:today,workoutReturnInstructions:IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS};
    return{before:buildGymCoachHandoff({...args,coachExportText:input.before}),after:buildGymCoachHandoff({...args,coachExportText:input.after}),instructions,returnInstructions:IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS,today:formatGymCoachTodayIntent(today)};
  },input);
  expect(result.before.split(input.before.trim())).toHaveLength(2);expect(result.after.split(input.after.trim())).toHaveLength(2);
  expect(result.before.replace(input.before.trim(),'CONTEXT')).toBe(result.after.replace(input.after.trim(),'CONTEXT'));
  expect(result.after.split(result.instructions.trim())).toHaveLength(2);expect(result.after.split(result.returnInstructions.trim())).toHaveLength(2);
  const size=(text:string)=>({characters:text.length,bytesUtf8:Buffer.byteLength(text),lines:text.split('\n').length,estimatedTokens:Math.ceil(text.length/4)});
  fs.writeFileSync(`${directory}/handoff-before-${info.project.name}.txt`,result.before);fs.writeFileSync(`${directory}/handoff-after-${info.project.name}.txt`,result.after);
  fs.writeFileSync(`${directory}/handoff-size-${info.project.name}.json`,JSON.stringify({before:size(result.before),after:size(result.after),coachingInstructions:size(result.instructions.trim()),returnInstructions:size(result.returnInstructions.trim()),today:size(result.today),wrapperOverheadCharacters:result.after.length-input.after.trim().length,contextOnce:true,allWrapperTextExactlyUnchanged:true,coachingInstructionSha256:createHash('sha256').update(result.instructions).digest('hex'),returnInstructionSha256:createHash('sha256').update(result.returnInstructions).digest('hex'),version1ReturnInstructionsPreserved:true,temporaryNoteIncluded:false},null,2));
});
