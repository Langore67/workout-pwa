import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const baseline = 'e335db1';
const directory = 'coverage/i7d2-baseline';
fs.mkdirSync(directory, { recursive: true });
const source = file => execFileSync('git', ['show', `${baseline}:${file}`], { encoding: 'utf8' });
const original = source('src/strength/Strength.ts');
let strength = original.replace('import { db } from "../db";', 'import { db } from "/src/db.ts";')
  .replaceAll('"../domain/', '"/src/domain/');
strength = 'export const STRENGTH_AUDIT: any[] = [];\n' + strength;
strength = strength.replace('  const windowStartMs = safeEndAtMs - safeWindowDays * 24 * 60 * 60 * 1000;', '  const windowStartMs = safeEndAtMs - safeWindowDays * 24 * 60 * 60 * 1000;\n  const observations: any[] = [];');
strength = strength.replace('     if (isHardSet(s)) bucket.hardSets += 1;', `     if (isHardSet(s)) bucket.hardSets += 1;
     observations.push({setId:s.id,trackId:s.trackId,exerciseId:canonicalExerciseId,
       at:Number(s.completedAt ?? s.performedAt ?? s.loggedAt ?? s.createdAt ?? s.updatedAt ?? s.date ?? s.timestamp),
       pattern,effectiveWeight,scoredE1RM:scored,workingValue:role==='secondary'?scored*0.6:scored,hardSet:isHardSet(s)});`);
strength = strength.replace('  const normalizedIndex = patterns.reduce((sum, p) => sum + p.normalized, 0) / patterns.length;', `  const normalizedIndex = patterns.reduce((sum, p) => sum + p.normalized, 0) / patterns.length;
  STRENGTH_AUDIT.push({snapshotAt:safeEndAtMs,windowStartAt:windowStartMs,windowDays:safeWindowDays,bodyweight,bodyweightDaysUsed:bw.daysUsed,observations,structuredExerciseIds:[],excludedStructured:[]});`);
if (!strength.includes('observations.push') || !strength.includes('STRENGTH_AUDIT.push')) throw new Error('Baseline trace anchors changed.');
fs.writeFileSync(`${directory}/Strength.ts`, strength);
const contributorOriginal = source('src/strength/strengthContributors.ts');
const contributor = 'export const CONTRIBUTOR_AUDIT: any[] = [];\n' + contributorOriginal
  .replace('"./Strength"', '"/src/strength/Strength.ts"').replaceAll('"../domain/', '"/src/domain/').replace('"../db"', '"/src/db.ts"')
  .replace('    contributors.set(contributorKey, current);', '    contributors.set(contributorKey, current);\n    CONTRIBUTOR_AUDIT.push({setId:set.id,exerciseId:contributorKey,label:canonicalLabel,movement,scoredE1RM:scored,workingValue:strengthSignalRole === "secondary" ? scored * 0.6 : scored});');
fs.writeFileSync(`${directory}/strengthContributors.ts`, contributor);
fs.writeFileSync(`${directory}/manifest.json`, JSON.stringify({ baseline, instrumentation:'Read-only observation pushes only; original formula, filters, iteration and result unchanged.', strengthSha256:createHash('sha256').update(original).digest('hex'),contributorSha256:createHash('sha256').update(contributorOriginal).digest('hex') }, null, 2));
console.log(directory);
