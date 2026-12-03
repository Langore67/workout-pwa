import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const files=['src/lib/coachExport/formatCoachExportText.ts','src/lib/coachReport/formatCoachReportText.ts','src/lib/coachReport/formatTrainingExposureEvidence.ts'];
fs.mkdirSync('coverage/i7e21-baseline',{recursive:true});
for(const file of files) {
  let text=execFileSync('git',['show',`5b45b4e:${file}`],{encoding:'utf8'});
  text=text.replace(/from (["'])(\.[^"']+)\1/g,(_,quote,relative)=>{
    const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),relative));
    const known=files.find(f=>f===target||f===`${target}.ts`);
    return `from ${quote}${known?`/coverage/i7e21-baseline/${path.posix.basename(known)}`:`/${target}`}${quote}`;
  });
  fs.writeFileSync(`coverage/i7e21-baseline/${path.posix.basename(file)}`,text);
}
