import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const dir = 'coverage/i7e23-baseline';
fs.mkdirSync(dir, { recursive: true });
for (const file of ['src/prs.ts', 'src/lib/coachExport/formatCoachExportText.ts', 'src/lib/coachReport/formatCoachReportText.ts', 'src/domain/coaching/gymCoachHandoff.ts', 'src/domain/coaching/isolatedWorkoutReturnInstructions.ts']) {
  const source = execFileSync('git', ['show', `eed2da925beac863ad95c6e9ff81dd67f1816b0f:${file}`], { encoding: 'utf8' });
  const absoluteImports = source.replace(/from (["'])(\.[^"']+)\1/g, (_, quote, relative) => `from ${quote}/${path.posix.normalize(path.posix.join(path.posix.dirname(file), relative))}${quote}`)
    .replace(/import\((["'])(\.[^"']+)\1/g, (_, quote, relative) => `import(${quote}/${path.posix.normalize(path.posix.join(path.posix.dirname(file), relative))}${quote}`);
  fs.writeFileSync(`${dir}/${path.posix.basename(file)}`, absoluteImports);
}
