import { test, expect } from '@playwright/test';
import { buildExerciseProgressionContext } from '../src/domain/progression/exerciseProgressionContext';
import { buildStrengthGoalProgressContexts } from '../src/domain/goals/strengthGoalProgress';
import { comparableTrainingCandidate, strengthComparisonCompatibility } from '../src/domain/strength/comparableTrainingContext';
import { buildTrainingExposureEventSource } from '../src/domain/training/trainingExposureContext';
import { buildCardioStrengthInterferenceContext } from '../src/lib/coachExport/cardioStrengthInterferenceContext';
import { buildStrengthComparabilityEvidence, assessComparableStrengthEvidence } from '../src/strength/strengthComparabilityEvidence';

const NOW = Date.parse('2026-11-27T13:51:00.000Z'), DAY = 86400000;
const ordinary = { objective: 'ordinary', exposure: 'productive' };
const technique = { objective: 'technique_development', exposure: 'productive' };
function fixture(name = 'Romanian Deadlift', id = 'rdl', mode = 'reps') {
  const exercise = { id, name, normalizedName: name.toLowerCase(), metricMode: mode, movementPattern: 'hinge', equipmentTags: [], createdAt: 1,
    movementTaxonomy: { taxonomyVersion: '1.1.0', disposition: 'pattern', pattern: 'hinge', exerciseLaterality: 'bilateral', provenance: 'reviewed_catalog_mapping' } } as any;
  const track = { id: 'track', exerciseId: id, trackType: 'hypertrophy', displayName: name, trackingMode: 'weightedReps' } as any;
  const input = { exerciseId: id, exercises: [exercise], tracks: [track], sessions: [] as any[], sets: [] as any[], sessionItems: [] as any[], asOf: NOW };
  const add = (key: string, age: number, load: number, designation: any = ordinary, patch: any = {}, sessionId = key) => {
    designation = structuredClone(designation);
    const at = NOW - age * DAY;
    if (!input.sessions.some(s => s.id === sessionId)) input.sessions.push({ id: sessionId, startedAt: at - 3600000, endedAt: at });
    const item = { id: `item-${key}`, sessionId, trackId: track.id, ...(designation ? { trainingIntent: { contractVersion: '1.0.0', exerciseId: id, designation } } : {}) };
    input.sessionItems.push(item);
    const set = { id: key, sessionId, trackId: track.id, setType: 'working', weight: load, reps: 12, rir: 3, completedAt: at, createdAt: at, ...patch,
      ...(designation ? { trainingIntent: { contractVersion: '1.0.0', occurrenceId: item.id, snapshot: { operation: 'completion', capturedAt: at, context: { exerciseId: id, set: { setType: patch.setType ?? 'working' }, track: { trackType: track.trackType }, performedExercise: designation } } } } : {}) };
    input.sets.push(set); return set;
  };
  const build = () => buildExerciseProgressionContext(input)!;
  const cohort = (cohortId: string) => ({ ...ordinary, executionStandard: { kind: 'cohort', exerciseId: id, cohortId } });
  return { input, add, build, cohort, exercise, track };
}

test('complete candidate matrix delegates accepted contract while preserving Training Exposure', () => {
  for (const objective of ['ordinary', 'technique_development', 'unspecified']) for (const exposure of ['productive', 'practice', 'control', 'conditioning', 'test']) for (const setType of ['working', 'drop', 'failure', 'warmup']) {
    const f = fixture(); f.add('set', 1, 135, { objective, exposure }, { setType });
    expect(f.build().observationCount, `${objective}/${exposure}/${setType}`).toBe(Number(setType === 'working' && exposure === 'productive' && objective !== 'technique_development'));
    const events = buildTrainingExposureEventSource(f.input).events;
    expect(events.filter(e => e.kind !== 'control')).toHaveLength(exposure === 'productive' && setType !== 'warmup' ? 1 : 0);
    expect(events.filter(e => e.kind === 'control')).toHaveLength(['practice', 'control'].includes(exposure) && setType !== 'warmup' ? 1 : 0);
  }
});

test('RDL: productive technique and practice cannot establish ordinary regression', () => {
  const f = fixture(); f.add('ordinary', 8, 135); f.add('tech1', 2, 125, technique); f.add('tech2', 1, 125, technique); f.add('practice', 1, 45, { ...technique, exposure: 'practice' });
  expect(f.build()).toMatchObject({ observationCount: 1, direction: 'insufficient_context', latestObservationAt: NOW - 8 * DAY, structuredEvidence: { productiveTechniqueSetCount: 2 } });
  expect(buildTrainingExposureEventSource(f.input).events.map(e => e.kind)).toEqual(['working', 'working', 'working', 'control']);
  const history = fixture(); history.add('nov17', 10, 135, null); history.add('nov20', 7, 125, null);
  expect(history.build()).toMatchObject({ direction: 'lower', bestRecentObservation: { e1RM: 189 }, recentObservations: [{ e1RM: 175 }, { e1RM: 189 }] });
});

for (const returnStandard of ['original', 'different', 'unknown']) test(`Trap Bar lifecycle: return ${returnStandard}`, async ({}, info) => {
  const f = fixture('Trap Bar Deadlift', 'trap');
  for (const [key, age, load] of [['o1', 24, 245], ['o2', 21, 265], ['o3', 18, 285]] as const) f.add(key, age, load, f.cohort('original'));
  for (const [key, age, load] of [['t1', 15, 215], ['t2', 12, 225], ['t3', 9, 235]] as const) f.add(key, age, load, technique);
  const designation = returnStandard === 'unknown' ? ordinary : f.cohort(returnStandard === 'original' ? 'original' : 'new');
  f.add('return1', 3, 245, designation);
  const first = f.build();
  expect(first.direction).toBe(returnStandard === 'original' ? 'lower' : 'insufficient_context');
  expect(first.observationCount).toBe(returnStandard === 'original' ? 4 : 1);
  f.add('return2', 1, 255, designation);
  const second = f.build();
  expect(second.observationCount).toBe(returnStandard === 'original' ? 5 : 2);
  expect(second.direction).toBe(returnStandard === 'original' ? 'similar' : 'higher');
  expect(second.historicalEligibleObservations).toHaveLength(5);
  expect(second.bestRecentObservation?.maxLoad).toBe(returnStandard === 'original' ? 285 : 255);
  const goal = buildStrengthGoalProgressContexts({ ...f.input, goals: [{ id: 'goal', exerciseId: 'trap', active: true, targetMetric: 'load', targetValue: 300 } as any] })[0];
  expect(goal).toMatchObject({ currentValue: 255, bestValue: 285, absoluteDistance: 45 });
  expect(f.input.sets).toHaveLength(8);
  await info.attach('cohort-lifecycle.json', { body: JSON.stringify({ first, second, goal }, null, 2), contentType: 'application/json' });
});

test('cohort relationship Cartesian policy and different canonical exercises', () => {
  const legacy = { exerciseId: 'x', structured: false, executionStandard: { kind: 'unknown' } } as const;
  const unknown = { ...legacy, structured: true };
  const known = (cohortId: string) => ({ exerciseId: 'x', structured: true, executionStandard: { kind: 'cohort', exerciseId: 'x', cohortId } } as const);
  for (const [a, b, comparable, relationship] of [[legacy, legacy, true, 'legacy'], [legacy, unknown, true, 'unknown_unverified'], [unknown, unknown, true, 'unknown_unverified'], [known('a'), known('a'), true, 'same_recorded_cohort'], [known('a'), known('b'), false, 'different_cohorts'], [known('a'), legacy, false, 'known_unknown'], [known('a'), unknown, false, 'known_unknown'], [unknown, { ...unknown, exerciseId: 'y' }, false, 'different_exercises']] as const) {
    expect(strengthComparisonCompatibility(a, b)).toEqual({ comparable, relationship });
    expect(strengthComparisonCompatibility(b, a)).toEqual({ comparable, relationship });
  }
});

test('mixed occurrence partitions cohorts before volume, snapshots survive changed defaults', () => {
  const f = fixture();
  f.add('old', 8, 135, f.cohort('A'));
  const a = f.add('ordinary', 1, 125, f.cohort('A'), {}, 'mixed');
  f.add('other-cohort', 1, 999, f.cohort('B'), {}, 'mixed');
  f.add('technique', 1, 999, technique, {}, 'mixed');
  f.input.sessionItems.find(i => i.id === a.trainingIntent?.occurrenceId)!.trainingIntent.designation = technique;
  const result = f.build();
  expect(result.direction).toBe('insufficient_context');
  expect(result.recentObservations).toEqual([]);
  expect(result.historicalEligibleObservations?.find(o => o.bestWorkingSet?.setId === 'ordinary')).toMatchObject({ volume: 1500, e1RM: 175 });
  expect(result.historicalEligibleObservations?.find(o => o.bestWorkingSet?.setId === 'other-cohort')?.volume).toBe(11988);
  expect(result.structuredEvidence?.productiveTechniqueSetCount).toBe(1);
});

test('identical and higher technique are excluded, low ordinary stays, prose remains factual', () => {
  const f = fixture(); f.add('prior', 8, 135); f.add('same-tech', 1, 135, technique); f.add('high-tech', 1, 999, technique); f.add('low', 1, 45, ordinary, { notes: 'working on technique with a lighter load' });
  expect(f.build()).toMatchObject({ direction: 'lower', observationCount: 2, bestRecentObservation: { maxLoad: 135 } });
  expect(f.input.sets.find(s => s.id === 'high-tech')).toMatchObject({ weight: 999, reps: 12, rir: 3 });
});

test('validation, overrides, incomplete payload and historical compatibility', () => {
  const corruptions = [
    (s: any) => s.trainingIntent.contractVersion = '99', (s: any) => delete s.trainingIntent.snapshot,
    (s: any) => s.trainingIntent.occurrenceId = 'wrong', (s: any) => s.completedAt = undefined,
    (s: any) => s.trainingIntent.snapshot.context.performedExercise = { objective: 'ordinary' },
    (s: any) => s.trainingIntent.snapshot.context.performedExercise.executionStandard = { kind: 'cohort', exerciseId: 'other', cohortId: 'A' },
    (s: any) => s.trainingIntent.snapshot.context.track.trackType = 'conditioning',
    (s: any) => s.weight = NaN, (s: any) => s.reps = 0,
  ];
  for (const corrupt of corruptions) { const f = fixture(); corrupt(f.add('set', 1, 135)); expect(f.build().observationCount).toBe(0); }
  for (const [type, notes, expected] of [['hypertrophy', '', 1], ['unknown', '', 1], ['technique', '', 0], ['hypertrophy', 'technique', 0], ['hypertrophy', 'working on technique', 1]] as const) {
    const f = fixture(); f.track.trackType = type; f.add('set', 1, 135, null, { notes }); expect(f.build().observationCount).toBe(expected);
  }
  for (const designation of [ordinary, technique, { ...technique, exposure: 'practice' }]) {
    const f = fixture(); const s = f.add('set', 1, 135, technique);
    s.trainingIntent!.override = designation as any; s.trainingIntent!.snapshot.context.setOverride = designation;
    expect(f.build().observationCount).toBe(designation === ordinary ? 1 : 0);
  }
});

test('extended technique period retains stale goal evidence, not demonstrated loss', async ({}, info) => {
  const f = fixture('Trap Bar Deadlift', 'trap'); f.add('old1', 45, 245); f.add('old2', 38, 285);
  for (let age = 27; age > 0; age -= 3) f.add(`tech-${age}`, age, 225, technique);
  const evidence = buildStrengthComparabilityEvidence({ ...f.input, trend: [], anchors: [{ exerciseId: 'trap', exerciseName: 'Trap Bar Deadlift' } as any] });
  expect(evidence.exerciseEvidence[0]).toMatchObject({ status: 'stale', direction: 'insufficient_context', observationCount: 0, latestObservationAt: NOW - 38 * DAY, structuredEvidence: { productiveTechniqueSetCount: 9 } });
  const assessment = assessComparableStrengthEvidence(evidence);
  expect(assessment).toMatchObject({ state: 'insufficient_comparable_evidence', directionCounts: { higher: 0, similar: 0, lower: 0 } });
  const goal = buildStrengthGoalProgressContexts({ ...f.input, goals: [{ id: 'goal', exerciseId: 'trap', active: true, targetMetric: 'load', targetValue: 300 } as any] })[0];
  expect(goal).toMatchObject({ currentValue: 285, bestValue: 285, freshness: 'stale', latestObservationAt: NOW - 38 * DAY, observationCount: 0, direction: 'insufficient_context' });
  await info.attach('rolling-evidence.json', { body: JSON.stringify({ evidence, assessment, goal }, null, 2), contentType: 'application/json' });
});

for (const name of ['Barbell Back Squat', 'Barbell Bench Press', 'Barbell Row', 'Overhead Press', 'Pull Up', 'DB Lateral Raise', 'Bulgarian Split Squat Left', 'Farmer Carry']) test(`existing metric requirements: ${name}`, () => {
  const f = fixture(name); if (name === 'Pull Up') { f.exercise.category = 'Bodyweight'; f.track.trackingMode = 'repsOnly'; }
  f.add('prior', 8, name === 'Pull Up' ? 0 : 135); f.add('tech', 1, 999, technique); f.add('latest', 1, name === 'Pull Up' ? 0 : 125);
  expect(f.build().observationCount).toBe(2); expect(f.build().recentObservations.every(o => o.bestWorkingSet?.setId !== 'tech')).toBe(true);
});

test('cardio proximity: technique and incompatible cohorts cannot become lower comparisons', () => {
  for (const kind of ['technique', 'different', 'unknown', 'same']) {
    const f = fixture(); f.add('prior1', 8, 135, f.cohort('A')); f.add('prior2', 5, 135, f.cohort('A'));
    f.add('latest', 1, 125, kind === 'technique' ? technique : kind === 'same' ? f.cohort('A') : kind === 'different' ? f.cohort('B') : ordinary);
    const result = buildCardioStrengthInterferenceContext({ ...f.input, cardioEvents: [{ sessionId: 'cardio', startedAt: NOW - DAY - 7200000, endedAt: NOW - DAY - 3600000 } as any] });
    expect(result.observations[0].comparison.interpretation).toBe(kind === 'same' ? 'lower' : 'insufficient_context');
    expect(result.observations[0].gapHours).toBe(0);
  }
});

test('gated importer, recording, restore and completed defaults give equivalent analytical evidence', async ({ page }, info) => {
  await page.route('**/__d3', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated D3</html>' }));
  await page.goto('/__d3');
  const r = await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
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
      return { contexts, snapshots: input.sets.map(set => set.trainingIntent?.snapshot?.context), progression, anchors, preservation, assessment: assessComparableStrengthEvidence(preservation),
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
  expect(r.restored).toEqual(r.before); expect(r.recorded).toEqual(r.before); expect(r.changedDefaults).toEqual(r.before);
  expect(r.before.events.filter(e => e.kind !== 'control')).toHaveLength(4);
  expect(r.before.events.filter(e => e.kind === 'control')).toHaveLength(1);
  expect(r.before.strength.intentEvidence?.observations).toHaveLength(2);
  expect(r.before.progression).toMatchObject({ observationCount: 1, direction: 'insufficient_context', recentObservations: [{ volume: 3120, maxLoad: 135 }] });
  expect(r.before.assessment.state).toBe('insufficient_comparable_evidence');
  expect(r.prs).toHaveLength(1); expect(r.prs[0]).toMatchObject({ bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: r.imported.sessionId }); expect(r.imported.prsComputed).toBe(true);
  await info.attach('gated-lifecycle.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('anchor activity, stale benchmark, new cohorts and carry historical exception', async ({ page }, info) => {
  await page.route('**/__d3-anchor', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated anchors</html>' })); await page.goto('/__d3-anchor');
  const result = await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const { computeStrengthSignalV2 } = await import('/src/strength/v2/computeStrengthSignalV2.ts');
    const { buildAnchorIntelligence } = await import('/src/lib/coachExport/anchorIntelligence.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    for (const [id, name] of [['trap', 'Trap Bar Deadlift'], ['carry', 'Farmer Carry']]) {
      await db.exercises.add({ id, name, normalizedName: name.toLowerCase(), movementPattern: id === 'trap' ? 'hinge' : undefined, anchorEligibility: 'primary', anchorSubtypes: [id === 'trap' ? 'hinge' : 'carry'], equipmentTags: [], createdAt: 1 } as any);
      await db.tracks.add({ id, exerciseId: id, displayName: name, trackType: 'strength', trackingMode: id === 'carry' ? 'distance' : 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 1, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 } as any);
    }
    const add = async (id: string, trackId: string, age: number, weight: number, designation?: any) => {
      const at = now - age * 86400000;
      await db.sessions.add({ id, startedAt: at - 3600000, endedAt: at });
      await db.sessionItems.add({ id, sessionId: id, trackId, orderIndex: 0, createdAt: at });
      const row = { id, sessionId: id, trackId, setType: 'working', weight, reps: trackId === 'carry' ? undefined : 5, distance: trackId === 'carry' ? 30 : undefined, createdAt: at, completedAt: at };
      if (designation) { await repo.setOccurrenceTrainingIntent(id, designation); await repo.addTrainingIntentSet(row as any, id); } else await db.sets.add({ ...row, notes: trackId === 'carry' ? 'technique' : undefined } as any);
    };
    const ordinary = (cohortId: string) => ({ objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'cohort', exerciseId: 'trap', cohortId } });
    await add('old', 'trap', 40, 285, ordinary('original'));
    const old = await computeStrengthSignalV2({ now });
    await add('tech', 'trap', 1, 999, { objective: 'technique_development', exposure: 'productive' });
    const techniqueOnly = await computeStrengthSignalV2({ now });
    const input = { ...await repo.readTrainingIntentRecords(), asOf: now };
    const activity = buildAnchorIntelligence({ ...input, anchors: [{ pattern: 'hinge', exerciseId: 'trap', exerciseName: 'Trap Bar Deadlift', performedAt: now - 40 * 86400000, ageDays: 40, e1rm: old.anchors.hinge!.benchmarkE1RM } as any] });
    await add('return', 'trap', 0, 245, ordinary('new'));
    const newCohort = await computeStrengthSignalV2({ now });
    const { setCurrentPhase } = await import('/src/config/appConfig.ts');
    await setCurrentPhase('bulk'); // Carry is an existing bulk-only anchor slot.
    await add('legacy-carry', 'carry', 2, 80);
    const legacyCarry = await computeStrengthSignalV2({ now });
    await add('tech-carry', 'carry', 1, 999, { objective: 'technique_development', exposure: 'productive' });
    const techCarry = await computeStrengthSignalV2({ now });
    await add('ordinary-carry', 'carry', 0, 90, { objective: 'ordinary', exposure: 'productive' });
    const ordinaryCarry = await computeStrengthSignalV2({ now });
    return { old, techniqueOnly, activity, newCohort, legacyCarry, techCarry, ordinaryCarry };
  }, NOW);
  expect(result.techniqueOnly).toEqual(result.old);
  expect(result.activity[0]).toMatchObject({ benchmarkStatus: 'stale', movementStatus: 'current', ageDays: 40 });
  expect(result.newCohort.anchors.hinge).toMatchObject({ latestSet: { setId: 'return', weight: 245 }, dataPoints: 1, comparisonEvidence: { incompatibleSetIds: ['old'], historicalBestSetId: 'old' } });
  expect(result.techCarry.anchors.carry).toEqual(result.legacyCarry.anchors.carry);
  expect(result.legacyCarry.anchors.carry?.latestSet?.setId).toBe('legacy-carry');
  expect(result.ordinaryCarry.anchors.carry?.latestSet?.setId).toBe('ordinary-carry');
  await info.attach('anchors-and-carry.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
});
