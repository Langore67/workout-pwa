import {test,expect} from '@playwright/test';
test('ordinary builds reject forged structured evidence and retain exact public V1 instructions',async({page})=>{
 await page.addInitScript(()=>{localStorage.setItem('VITE_E2E','1');localStorage.setItem('structuredTrainingEvidence','true');localStorage.setItem('techniqueEnabled','true');});
 await page.route('**/__e22-disabled*',r=>r.fulfill({contentType:'text/html',body:'Production-style isolation check'}));
 await page.goto('/__e22-disabled?VITE_E2E=1&technique=1&formatVersion=2');
 const result=await page.evaluate(async()=>{
  const {V2_ISOLATED_IMPORT_ENABLED}=await import('/src/domain/import/ifWorkoutV2.ts');
  const {getGymCoachReturnInstructions}=await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
  const {IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS}=await import('/src/domain/import/ironForgeFormattingHelp.ts');
  const {buildStructuredTrainingEvidence}=await import('/src/lib/coachExport/structuredTrainingEvidence.ts');
  const {formatStructuredTrainingEvidence}=await import('/src/lib/coachReport/formatStructuredTrainingEvidence.ts');
  // Gate must precede even accessing malicious inputs, not just hide an existing UI.
  const denied=buildStructuredTrainingEvidence(null as any,null as any,[]);
  const hidden=formatStructuredTrainingEvidence({version:'structured_training_v1',rows:[{forged:true}]} as any);
  return{gate:V2_ISOLATED_IMPORT_ENABLED,denied,hidden,instructions:getGymCoachReturnInstructions(),v1:IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS};
 });
 expect(result.gate).toBe(false);expect(result.denied).toBeUndefined();expect(result.hidden).toEqual([]);expect(result.instructions).toBe(result.v1);expect(result.instructions).not.toContain('Format Version: 2');
});
