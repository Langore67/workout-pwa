import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const baseline = '462eaa3';
const files = [
  'src/domain/progression/exerciseProgressionContext.ts',
  'src/domain/goals/strengthGoalProgress.ts',
  'src/strength/strengthComparabilityEvidence.ts',
  'src/strength/v2/computeStrengthSignalV2.ts',
  'src/lib/coachExport/cardioStrengthInterferenceContext.ts',
  'src/lib/coachExport/recentExerciseProgression.ts',
];
const root = 'coverage/i7d3-baseline';
const manifest = { baseline, instrumentation: 'None. Relative imports redirected to committed counterparts where changed; unchanged dependencies use shared source.', sources: [] };
for (const file of files) {
  const original = execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' });
  const content = original.replace(/(from\s+["'])(\.[^"']+)(["'])/g, (_, start, relative, end) => {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), relative));
    const resolved = files.includes(`${target}.ts`) ? `/${root}/${target}.ts` : `/${target}`;
    return `${start}${resolved}${end}`;
  });
  fs.mkdirSync(path.posix.dirname(`${root}/${file}`), { recursive: true });
  fs.writeFileSync(`${root}/${file}`, content);
  const nodeRoot = 'coverage/i7d3-baseline-node';
  const nodeContent = original.replace(/(from\s+["'])(\.[^"']+)(["'])/g, (_, start, relative, end) => {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), relative));
    const targetFile = files.includes(`${target}.ts`) ? `${nodeRoot}/${target}.ts` : `${target}.ts`;
    const local = path.posix.relative(path.posix.dirname(`${nodeRoot}/${file}`), targetFile);
    return `${start}${local.startsWith('.') ? local : `./${local}`}${end}`;
  });
  fs.mkdirSync(path.posix.dirname(`${nodeRoot}/${file}`), { recursive: true });
  fs.writeFileSync(`${nodeRoot}/${file}`, nodeContent);
  manifest.sources.push({ file, sha256: createHash('sha256').update(original).digest('hex') });
}
fs.writeFileSync(`${root}/manifest.json`, JSON.stringify(manifest, null, 2));
if (process.argv.includes('--format-repro')) {
  const regression = execFileSync('git', ['show', `${baseline}:tests/coach-exercise-progression.spec.ts`], { encoding: 'utf8' });
  fs.writeFileSync('tests/.tmp-i7d3-baseline-format.spec.ts', regression.replace('../src/lib/coachExport/recentExerciseProgression', '../coverage/i7d3-baseline-node/src/lib/coachExport/recentExerciseProgression'));
}
console.log(root);
