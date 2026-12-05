import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

test('actual post-maintenance records and all six exposure periods match the reviewed projection', async ({}, info) => {
  const file = process.env.IRONFORGE_E31_POST_MAINTENANCE_BACKUP;
  const sourceFile = process.env.IRONFORGE_E31_PRE_MAINTENANCE_BACKUP;
  test.skip(!file || !sourceFile, 'Requires explicit pre-maintenance and post-maintenance private exports.');
  const freshBytes = fs.readFileSync(file!);
  const fresh = JSON.parse(freshBytes.toString('utf8'));
  const originalBytes = fs.readFileSync(sourceFile!);
  const original = JSON.parse(originalBytes.toString('utf8'));
  const reviewed = JSON.parse(fs.readFileSync('coverage/private-checkpoint-originals/docs/verification/carry-pallof-taxonomy-2026-12-04.json', 'utf8'));
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').toUpperCase();
  expect(sha(originalBytes)).toBe(reviewed.sourceBackupSha256);
  const expectedExercises = structuredClone(original.tables.exercises);
  for (const operation of reviewed.script.operations) Object.assign(expectedExercises.find((row: any) => row.id === operation.key), operation.set);
  expect(fresh.tables.exercises).toEqual(expectedExercises);
  const preservedTables = Object.keys(original.tables).filter(k => !['exercises', 'appLogs', 'app_meta'].includes(k));
  for (const name of preservedTables) expect(fresh.tables[name], name).toEqual(original.tables[name]);
  const actual = JSON.parse(fs.readFileSync(`coverage/i7e31/post-maintenance-${info.project.name}.json`, 'utf8'));
  expect(actual.backupSha256).toBe(sha(freshBytes));
  const periods = Object.values(actual.capture.exposure.windows).map((window: any) => ({ kind: window.kind, startLocalDate: window.startLocalDate, endLocalDate: window.endLocalDate, completedStrengthSessions: window.completedStrengthSessions, ...window.taxonomy }));
  expect(periods).toHaveLength(6);
  expect(periods).toEqual(reviewed.periods.map((p: any) => p.after));
  // Operational logs/maintenance bookkeeping are reported separately. Saved
  // coaching instructions must still be the original verbatim record.
  const instructions = (data: any) => data.tables.app_meta.find((r: any) => r.key === 'ai.coaching.protocol.v1');
  expect(instructions(fresh)).toEqual(instructions(original));
  const stableMetadata = (data: any) => data.tables.app_meta.filter((r: any) => r.key !== 'coach.comparisonSnapshot.v1');
  expect(stableMetadata(fresh)).toEqual(stableMetadata(original));
  const operationalTables = ['appLogs', 'app_meta'].map(name => ({ name, before: original.tables[name].length, after: fresh.tables[name].length, exact: JSON.stringify(original.tables[name]) === JSON.stringify(fresh.tables[name]) }));
  expect(sha(fs.readFileSync(file!))).toBe(sha(freshBytes));
  expect(sha(fs.readFileSync(sourceFile!))).toBe(sha(originalBytes));
  fs.writeFileSync(`coverage/i7e31/post-maintenance-projection-${info.project.name}.json`, JSON.stringify({ sourceSha256: sha(originalBytes), freshSha256: sha(freshBytes), exactReviewedCorrections: 12, preservedTables, savedInstructionsExact: true, stableMetadataExact: true, changedMetadataKey: 'coach.comparisonSnapshot.v1', periods, operationalTables }, null, 2));
});
