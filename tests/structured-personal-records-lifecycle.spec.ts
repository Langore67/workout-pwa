import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const NOW = Date.parse('2026-11-27T13:51:00Z');
const DIR = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d43-review';
test('gated importer, recording, restore and completed defaults give equivalent analytical evidence', async ({ page }, info) => {
  await page.route('**/__d3', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated D3</html>' }));
  await page.goto('/__d3');
  const r = await page.evaluate(async now => {
    const { db } = await import('/src/db.ts'); const { previewPRsForSession, computeAndStorePRsForSession } = await import('/src/prs.ts'); const { getBestSessionLastNDays } = await import('/src/progression.ts'); const { buildStrengthPatternContributors } = await import('/src/strength/strengthContributors.ts'); Date.now = () => now;
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const recording = await import('/src/domain/sets/recordingIntentWorkflow.ts');
    const { importIfWorkoutV2ForIsolatedTest } = await import('/src/domain/import/ifWorkoutV2.ts');
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    const { buildExerciseProgressionContext } = await import('/src/domain/progression/exerciseProgressionContext.ts');
    const { computeStrengthSignalV2 } = await import('/src/strength/v2/computeStrengthSignalV2.ts');
    const { computeStrengthIndexAt } = await import('/src/strength/Strength.ts');
    const { buildTrainingExposureEventSource } = await import('/src/domain/training/trainingExposureContext.ts');
    const { buildStrengthComparabilityEvidence, assessComparableStrengthEvidence } = await import('/src/strength/strengthComparabilityEvidence.ts');
    const { buildStrengthGoalProgressContexts } = await import('/src/domain/goals/strengthGoalProgress.ts');
    const { resolveCanonicalPerformedTrainingContext } = await import('/src/domain/sets/canonicalPerformedTrainingContext.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    await db.exercises.add({ id: 'rdl', name: 'Romanian Deadlift', normalizedName: 'romanian deadlift', movementPattern: 'hinge', equipmentTags: [], createdAt: 1,
      movementTaxonomy: { taxonomyVersion: '1.1.0', disposition: 'pattern', pattern: 'hinge', exerciseLaterality: 'bilateral', provenance: 'reviewed_catalog_mapping' } } as any);
    await db.tracks.add({ id: 'track', exerciseId: 'rdl', displayName: 'Romanian Deadlift', trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 4, repMin: 8, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    const text = 'IF Workout\nFormat Version: 2\nSession: Lower B\nDate: 2026-11-26\nStart: 08:00\nEnd: 09:15\nRomanian Deadlift\nObjective: Ordinary\nwork 135x12 @3\nObjective: Technique\nwarmup 45x10\nwork 125x12 @2\nwork 125x12 @2 ; Intent: {"objective":"ordinary"}\nwork 125x12 @2\npractice 45x10';
    const imported = await importIfWorkoutV2ForIsolatedTest(text, [{ exerciseIndex: 0, exerciseId: 'rdl', trackId: 'track' }], { isolatedTest: true });
    const summarize = async () => {
      const input = { ...await repo.readTrainingIntentRecords(), asOf: now, exerciseId: 'rdl' };
      input.sets.sort((a, b) => a.createdAt - b.createdAt);
      const contexts = input.sets.map(set => resolveCanonicalPerformedTrainingContext({ set, track: input.tracks[0], exerciseId: 'rdl', sessionItems: input.sessionItems }));
      const progression = buildExerciseProgressionContext(input), anchors = await computeStrengthSignalV2({ now });
      const preservation = buildStrengthComparabilityEvidence({ ...input, trend: [], anchors: [{ exerciseId: 'rdl', exerciseName: 'Romanian Deadlift' } as any] });
      let ledger: any; const score = await computeStrengthIndexAt(now, 28, { onEvidence: e => ledger = e }); const ids: string[] = []; const contributors = buildStrengthPatternContributors(input, score.bodyweight, { scoringEvidence: ledger, onIncludedSet: id => ids.push(id) }); return { prEvaluation: await previewPRsForSession(input.sets[0].sessionId), actualAwards: await computeAndStorePRsForSession(input.sets[0].sessionId), gym: await getBestSessionLastNDays('track', 5), contributors, contributorIds: ids.sort(), contexts, snapshots: input.sets.map(set => set.trainingIntent?.snapshot?.context), progression, anchors, preservation, assessment: assessComparableStrengthEvidence(preservation),
        goals: buildStrengthGoalProgressContexts({ ...input, goals: [{ id: 'goal', exerciseId: 'rdl', active: true, targetMetric: 'load', targetValue: 200 } as any] }),
        strength: await computeStrengthIndexAt(now), events: buildTrainingExposureEventSource(input).events };
    };
    const before = await summarize();
    const tables = Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const backup = JSON.stringify({ meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: new Date(now).toISOString(), dbName: db.name, tableNames: db.tables.map(t => t.name) }, tables });
    await restoreDbFromJsonText(backup); const restored = await summarize();
    const originals = await db.sets.orderBy('createdAt').toArray(), item = (await db.sessionItems.toArray())[0];
    await db.sets.clear(); await db.sessionItems.update(item.id, { trainingIntent: undefined });
    for (let i = 0; i < originals.length; i++) {
      if (i < 2) await repo.setOccurrenceTrainingIntent(item.id, { objective: i === 0 ? 'ordinary' : 'technique_development', exposure: 'productive', executionStandard: { kind: 'unknown' } });
      const { trainingIntent, completedAt, ...pending } = originals[i];
      await recording.addRecordingSetSafely(pending);
      if (i === 3 || i === 5) await repo.setTrainingIntentOverride(pending.id, item.id, i === 3 ? { objective: 'ordinary' } : { objective: 'technique_development', exposure: 'practice' });
      await recording.updateRecordingSetSafely(pending.id, { completedAt });
    }
    const recorded = await summarize();
    await repo.setOccurrenceTrainingIntent(item.id, { objective: 'ordinary', exposure: 'practice', executionStandard: { kind: 'cohort', exerciseId: 'rdl', cohortId: 'new-default' } });
    return { before, restored, recorded, changedDefaults: await summarize(), imported, prs: await db.trackPrs.toArray() };
  }, NOW);
  expect(r.before.prEvaluation.candidates.filter(row => row.eligible)).toHaveLength(2); expect(r.before.prEvaluation.hits).toEqual([]); expect(r.imported.prEvaluation.hits[0].hits).toEqual(['volume', 'weight', 'e1rm']); expect(r.before.actualAwards).toEqual([]); expect(r.restored).toEqual(r.before); expect(r.recorded).toEqual(r.before); expect(r.changedDefaults).toEqual(r.before);
  expect(r.before.gym?.bestWeight).toBe(135); expect(r.before.contributorIds).toHaveLength(2); fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(`${DIR}/lifecycle-${info.project.name}.json`, JSON.stringify(r, null, 2));
  expect(r.before.events.filter(e => e.kind !== 'control')).toHaveLength(4);
  expect(r.before.events.filter(e => e.kind === 'control')).toHaveLength(1);
  expect(r.before.strength.intentEvidence?.observations).toHaveLength(2);
  expect(r.before.progression).toMatchObject({ observationCount: 1, direction: 'insufficient_context', recentObservations: [{ volume: 3120, maxLoad: 135 }] });
  expect(r.before.assessment.state).toBe('insufficient_comparable_evidence');
  expect(r.prs).toHaveLength(1); expect(r.prs[0]).toMatchObject({ bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: r.imported.sessionId }); expect(r.imported.prsComputed).toBe(true);
  await info.attach('gated-lifecycle.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});
