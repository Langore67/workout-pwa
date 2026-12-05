import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const dir = reviewOutputDirectory('IRONFORGE_E23_PRESENTATION_DIRECTORY', 'ironforge-literal-export');
test('export and complete handoff bytes remain literal to the approved baseline', async ({ page }, info) => {
  test.skip(!process.env.IRONFORGE_E23_PRIVATE_REFERENCE, 'Requires explicit IRONFORGE_E23_PRIVATE_REFERENCE and prepared historical baseline modules.');
  fs.mkdirSync(dir, { recursive: true });
  const representative = JSON.parse(fs.readFileSync(path.join(process.env.IRONFORGE_E23_PRIVATE_REFERENCE!, 'consumer-representative-evidence-chromium.json'), 'utf8'));
  const historical = JSON.parse(fs.readFileSync(path.join(process.env.IRONFORGE_E23_PRIVATE_REFERENCE!, 'after-chromium.json'), 'utf8')).protectedEvidence;
  await page.route('**/__literal', r => r.fulfill({ contentType: 'text/html', body: 'Literal export verification' }));
  await page.goto('/__literal');
  const results = await page.evaluate(async fixtures => {
    const currentExport = await import('/src/lib/coachExport/formatCoachExportText.ts');
    const baselineExport = await import('/coverage/i7e23-baseline/formatCoachExportText.ts');
    const currentReport = await import('/src/lib/coachReport/formatCoachReportText.ts');
    const baselineReport = await import('/coverage/i7e23-baseline/formatCoachReportText.ts');
    const currentHandoff = await import('/src/domain/coaching/gymCoachHandoff.ts');
    const baselineHandoff = await import('/coverage/i7e23-baseline/gymCoachHandoff.ts');
    const currentInstructions = await import('/src/domain/coaching/isolatedWorkoutReturnInstructions.ts');
    const baselineInstructions = await import('/coverage/i7e23-baseline/isolatedWorkoutReturnInstructions.ts');
    const { getAICoachingProtocol, setAICoachingProtocol } = await import('/src/domain/coaching/aiCoachingProtocol.ts');
    const saved = 'Saved instructions — preserve exactly.\nUnicode 雪 | 0 | line two';
    await setAICoachingProtocol(saved);
    const storedBefore = await getAICoachingProtocol();
    const size = (s: string) => ({ characters: s.length, bytes: new TextEncoder().encode(s).length });
    const rows = fixtures.map((f: any) => {
      const a = baselineExport.formatCoachExportText(f.metrics), b = currentExport.formatCoachExportText(f.metrics);
      const props = { coachingInstructions: storedBefore.instructionText, todayIntent: { dayLabel: 'Friday', assignment: 'Lower B', completed: false }, sessionSpecificNote: 'Raw observation 雪', coachExportText: b };
      const oldHandoff = baselineHandoff.buildGymCoachHandoff({ ...props, coachExportText: a, workoutReturnInstructions: baselineInstructions.getGymCoachReturnInstructions() });
      const handoff = currentHandoff.buildGymCoachHandoff({ ...props, workoutReturnInstructions: currentInstructions.getGymCoachReturnInstructions() });
      return { name: f.name, exportExact: a === b, reportExact: baselineReport.formatCoachReportText(f.report) === currentReport.formatCoachReportText(f.report), handoffExact: oldHandoff === handoff, exportBefore: size(a), exportAfter: size(b), handoffBefore: size(oldHandoff), handoffAfter: size(handoff), savedLiteral: handoff.includes(saved), excludedHelp: !handoff.includes('A dedicated V2 binding and preview interface is not available yet') };
    });
    return { rows, baselineHistoricalReportText: baselineReport.formatCoachReportText(fixtures[1].report), savedUnchanged: JSON.stringify(storedBefore) === JSON.stringify(await getAICoachingProtocol()) };
  }, [{ ...representative, name: 'representative' }, { ...historical, name: 'historical' }]);
  for (const row of results.rows) {
    expect(row.exportExact && row.reportExact && row.handoffExact && row.savedLiteral && row.excludedHelp).toBe(true);
    expect(row.exportAfter).toEqual(row.exportBefore); expect(row.handoffAfter).toEqual(row.handoffBefore);
  }
  expect(results.savedUnchanged).toBe(true);
  fs.writeFileSync(`${dir}/literal-${info.project.name}.json`, JSON.stringify(results, null, 2));
});
