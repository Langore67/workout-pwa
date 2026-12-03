import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root='coverage/i7e21a-baseline';
const files=['src/lib/coachExport/formatCoachExportText.ts','src/lib/coachReport/formatCoachReportText.ts','src/lib/coachReport/formatTrainingExposureEvidence.ts','src/lib/coachReport/compactExposureTables.ts'];
fs.mkdirSync(root,{recursive:true});
for(const file of files) {
  let text=execFileSync('git',['show',`1dc874e:${file}`],{encoding:'utf8'});
  text=text.replace(/from (["'])(\.[^"']+)\1/g,(_,q,relative)=>{
    const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),relative));
    const known=files.find(f=>f===target||f===`${target}.ts`);
    return `from ${q}${known?`/${root}/${path.posix.basename(known)}`:`/${target}`}${q}`;
  });
  fs.writeFileSync(`${root}/${path.posix.basename(file)}`,text);
}
// Disposable read-only scenario renderer. Canonical builders and production formatters
// are deliberately untouched while alternatives are measured.
let fixture=fs.readFileSync(`${root}/formatTrainingExposureEvidence.ts`,'utf8');
fixture=fixture.replace('const periods =','const allPeriods =')
  .replace('const { comparisons } = evidence;',`const { comparisons } = evidence;
  const periods=allPeriods.filter(([key])=>key in comparisons.windows);
  const exercisePeriods=periods.filter(([key])=>!evidence.exercises.length || key in evidence.exercises[0].windows);`)
  .replace("'Windows: WTD",`'Exposure scope: daily_5_windows_v1. WTD/PFW/R14/R28/R90 and prior comparisons; all-time stays in IronForge. Rows retain recorded-window exposure or unresolved evidence. Omitted history does not mean never performed; missing is not zero. Historical best performance is independent.',
    'Windows: WTD`)
  .replace('; ALL = all history (no preceding comparison)','')
  .replace('...periods.map(([key]) => {','...exercisePeriods.map(([key]) => {')
  .replace("...periods.map(([, name]) => name)","...exercisePeriods.map(([, name]) => name)");
fs.writeFileSync(`${root}/scenarioExposure.ts`,fixture);
fs.mkdirSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e21a-review',{recursive:true});
