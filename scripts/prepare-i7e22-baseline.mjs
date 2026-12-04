import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root='coverage/i7e22-baseline';
const files=['src/lib/coachExport/formatCoachExportText.ts','src/lib/coachReport/formatCoachReportText.ts','src/lib/coachReport/formatTrainingExposureEvidence.ts','src/lib/coachReport/dailyTrainingExposure.ts','src/lib/coachReport/compactExposureTables.ts'];
fs.mkdirSync(root,{recursive:true});
for(const file of files){
 let text=execFileSync('git',['show',`31fc14c:${file}`],{encoding:'utf8'});
 text=text.replace(/from (["'])(\.[^"']+)\1/g,(_,q,relative)=>{
  const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),relative)),known=files.find(f=>f===target||f===`${target}.ts`);
  return `from ${q}${known?`/${root}/${path.posix.basename(known)}`:`/${target}`}${q}`;
 });fs.writeFileSync(`${root}/${path.posix.basename(file)}`,text);
}
fs.mkdirSync('C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e22-review',{recursive:true});
