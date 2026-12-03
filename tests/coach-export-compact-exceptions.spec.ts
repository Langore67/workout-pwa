import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { decodeCompactTrainingExposure } from './helpers/decodeCompactTrainingExposure';
const directory='C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21-review';
test('compact exceptions preserve explicit deltas, unavailable observations and diagnostic identity',async({page},info)=>{
  const input=JSON.parse(fs.readFileSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review/after-chromium.json','utf8')).protectedEvidence.metrics.trainingExposureEvidence;
  await page.route('**/__codec-exceptions',r=>r.fulfill({contentType:'text/html',body:'Independent codec exception verification'}));await page.goto('/__codec-exceptions');
  const result=await page.evaluate(async evidence=>{
    // Encoding must retain explicit source exceptions, rather than repairing them
    // by assuming every supplied delta follows the ordinary arithmetic rule.
    evidence.exercises[0].windows.rolling_14_days.differences.qualifyingSets.difference=12345;
    evidence.comparisons.windows.rolling_14_days.counts.qualifyingSets.difference=54321;
    evidence.exercises[0].classification.issues.push('Exception | "quoted"\nline = preserved','Exception | "quoted"\nline = preserved');
    evidence.exercises[0].sourceExerciseId='distinct-source';
    const {formatTrainingExposureEvidence}=await import('/src/lib/coachReport/formatTrainingExposureEvidence.ts');
    const baseline=await import('/coverage/i7e21-baseline/formatTrainingExposureEvidence.ts');
    const before=JSON.stringify(evidence),text=formatTrainingExposureEvidence(evidence).join('\n');
    return{evidence,text,old:baseline.formatTrainingExposureEvidence(evidence).join('\n'),unchanged:before===JSON.stringify(evidence),repeat:text===formatTrainingExposureEvidence(evidence).join('\n')};
  },input);
  expect(result.unchanged).toBe(true);expect(result.repeat).toBe(true);
  expect(decodeCompactTrainingExposure(result.text)).toEqual(result.evidence);
  expect(decodeCompactTrainingExposure(result.old)).toEqual(result.evidence);
  expect(result.text).toContain('12345');expect(result.text).toContain('54321');
  fs.writeFileSync(`${directory}/codec-exceptions-${info.project.name}.json`,JSON.stringify({inputUnchanged:true,repeatDeterministic:true,entireCanonicalEvidenceExact:true,explicitExerciseDelta:12345,explicitSummaryDelta:54321,duplicateDiagnosticOccurrencesRetained:true,distinctSourceRetained:true},null,2));
});
