import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const NOW = Date.parse('2026-11-27T13:51:00Z');
import { reviewOutputDirectory } from './helpers/reviewOutputDirectory';
const DIR = reviewOutputDirectory('IRONFORGE_CROSS_CONSUMER_DIRECTORY', 'ironforge-cross-consumer');

test.beforeEach(async ({ page }) => {
  await page.route('**/__consistency', r => r.fulfill({ contentType: 'text/html', body: '<html>Isolated reference fixture</html>' }));
  await page.goto('/__consistency');
  await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const reference = await import('/src/domain/strength/gymStrengthReference.ts');
    const progression = await import('/src/progression.ts');
    const strength = await import('/src/strength/Strength.ts');
    const population = await import('/src/strength/strengthPopulationContext.ts');
    const comparison = await import('/src/strength/strengthComparabilityEvidence.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    Date.now = () => now;
    const ordinary = { objective: 'ordinary', exposure: 'productive' }, technique = { objective: 'technique_development', exposure: 'productive' };
    const designation = (cohort?: string, objective = ordinary) => ({ ...objective, executionStandard: cohort ? { kind: 'cohort', exerciseId: 'rdl', cohortId: cohort } : { kind: 'unknown' } });
    await db.exercises.add({ id: 'rdl', name: 'Romanian Deadlift', normalizedName: 'romanian deadlift', movementPattern: 'hinge', equipmentTags: [], createdAt: 1,
      movementTaxonomy: { taxonomyVersion: '1.1.0', disposition: 'pattern', pattern: 'hinge', exerciseLaterality: 'bilateral', provenance: 'reviewed_catalog_mapping' } } as any);
    await db.tracks.add({ id: 'track', exerciseId: 'rdl', displayName: 'Romanian Deadlift', trackType: 'hypertrophy', trackingMode: 'weightedReps', workingSetsDefault: 1, warmupSetsDefault: 0, repMin: 8, repMax: 12, weightJumpDefault: 5, restSecondsDefault: 0, createdAt: 1 });
    const occurrence = async (id: string, context?: any, endedAt?: number) => {
      await db.sessions.add({ id, startedAt: endedAt ?? now, ...(endedAt ? { endedAt } : {}) });
      await db.sessionItems.add({ id, sessionId: id, trackId: 'track', orderIndex: 0, createdAt: 1 });
      if (context) await repo.setOccurrenceTrainingIntent(id, context);
    };
    const add = async (id: string, context?: any, patch: any = {}, age = 1) => {
      const at = now - age * 86400000; await occurrence(id, context, at);
      const set = { id, sessionId: id, trackId: 'track', setType: 'working', weight: 135, reps: 12, rir: 3, createdAt: at, completedAt: at, ...patch };
      if (context) await repo.addTrainingIntentSet(set as any, id); else await db.sets.add(set as any);
    };
    const refs = async (sessionId?: string) => {
      const sets = await db.sets.toArray();
      return { best: await progression.getBestSessionLastNDays('track', 5, sessionId),
        compatible: await reference.compatibleGymReferenceSets('track', sets, sessionId) };
    };
    const snapshot = async (at = now) => {
      let ledger: any; const result = await strength.computeStrengthIndexAt(at, 28, { onEvidence: e => ledger = e });
      return { result, ledger, population: population.strengthPopulationContext(ledger) };
    };
    (window as any).__d42 = { db, repo, add, occurrence, refs, snapshot, designation, ordinary, technique, population, comparison, now };
  }, NOW);
});

test('recent best preserves all factual work and excludes structured technique, practice, control and invalid context', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__d42;
    await f.add('ordinary', f.designation(), { weight: 135 });
    await f.add('technique', f.designation(undefined, f.technique), { weight: 125 });
    await f.add('high-technique', f.designation(undefined, f.technique), { weight: 155, reps: 10 });
    await f.add('practice', { ...f.designation(undefined, f.technique), exposure: 'practice' }, { weight: 45, reps: 10 });
    await f.add('control', { ...f.designation(), exposure: 'control' }, { weight: 999 });
    await f.add('invalid', f.designation(), { weight: 1000 });
    const invalid = await f.db.sets.get('invalid'); invalid.trainingIntent.contractVersion = 'bad'; await f.db.sets.put(invalid);
    const refs = await f.refs(), score = await f.snapshot();
    return { refs, score, count: await f.db.sets.count() };
  });
  expect(r.refs.best?.bestWeight).toBe(135); expect(r.refs.compatible.sets.map(s => s.id)).toEqual(['ordinary']);
  expect(r.score.ledger.observations.map(o => o.setId)).toEqual(['ordinary']); expect(r.count).toBe(6);
  await info.attach('reference-identities.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('Trap Bar Deadlift cohort A/B/unknown return sequence never inherits a cohort and technique target supplies no load', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__d42;
    // Synthetic opaque exercise ID remains stable; the name is never eligibility.
    await f.db.exercises.update('rdl', { name: 'Trap Bar Deadlift', normalizedName: 'trap bar deadlift' });
    await f.db.tracks.update('track', { displayName: 'Trap Bar Deadlift' });
    for (const [id, cohort, weight] of [['a1', 'A', 245], ['a2', 'A', 265], ['a3', 'A', 285], ['b1', 'B', 245], ['b2', 'B', 255], ['unknown', undefined, 200]]) await f.add(id, f.designation(cohort), { weight, reps: 10 });
    for (const weight of [215, 225, 235]) await f.add(`technique-${weight}`, f.designation('A', f.technique), { weight, reps: 10 });
    for (const cohort of ['A', 'B', 'C', undefined]) await f.occurrence(`target-${cohort}`, f.designation(cohort));
    await f.occurrence('target-technique', f.designation('A', f.technique));
    return { A: await f.refs('target-A'), B: await f.refs('target-B'), C: await f.refs('target-C'), unknown: await f.refs('target-undefined'), technique: await f.refs('target-technique'), items: await f.db.sessionItems.toArray() };
  });
  expect(r.A.best?.bestWeight).toBe(285); expect(r.B.best?.bestWeight).toBe(255); expect(r.C.best).toBeNull(); expect(r.unknown.best?.bestWeight).toBe(200); expect(r.technique.best).toBeNull();
  expect(r.B.compatible.sets.map(s => s.id)).toEqual(['b1', 'b2']); expect(r.unknown.best?.limitations).toContain('Execution-standard equivalence unverified.');
  expect(r.items.find(i => i.id === 'target-undefined')?.trainingIntent?.designation.executionStandard).toEqual({ kind: 'unknown' });
  await info.attach('cohort-references.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('snapshots remain authoritative after defaults change and set overrides control the admitted population', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__d42;
    await f.add('ordinary', f.designation('A'));
    await f.repo.setOccurrenceTrainingIntent('ordinary', f.designation('B', f.technique));
    await f.add('override', f.designation('A', f.technique), { weight: 200 });
    await f.repo.correctCompletedTrainingIntent('override', 'override', { objective: 'ordinary', exposure: 'productive' });
    await f.occurrence('target', f.designation('A'));
    return { refs: await f.refs('target'), rows: await f.db.sets.toArray() };
  });
  expect(r.refs.compatible.sets.map(s => s.id)).toEqual(['ordinary', 'override']); expect(r.refs.best?.bestWeight).toBe(200);
  expect(r.rows[0].trainingIntent?.snapshot?.context.performedExercise?.executionStandard).toEqual({ kind: 'cohort', exerciseId: 'rdl', cohortId: 'A' });
});

test('mixed aggregate cohorts stay factual per exercise and population changes are separate from direct comparison', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__d42;
    await f.add('a', f.designation('A')); const before = await f.snapshot();
    await f.add('b', f.designation('B'), { weight: 255 }); await f.add('u', f.designation());
    const after = await f.snapshot();
    return { before, after, changes: f.population.strengthPopulationChange(before.population, after.population) };
  });
  expect(r.after.population.exercises[0].knownCohorts.map(c => c.cohortId)).toEqual(['A', 'B']); expect(r.after.population.exercises[0].unknownSetIds).toEqual(['u']);
  expect(r.changes.exerciseComposition).toHaveLength(1); expect(r.changes.scoringSetCountDelta).toBe(2);
  expect(r.after.result.normalizedIndex).toBeGreaterThan(r.before.result.normalizedIndex);
  await info.attach('aggregate-cohorts.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('ordinary evidence ages out, productive technique exposure continues without a zero-strength observation or false comparable decline', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__d42;
    for (const age of [43, 36, 29]) await f.add(`ordinary-${age}`, f.designation('A'), {}, age);
    for (const age of [21, 14, 7, 1]) await f.add(`technique-${age}`, f.designation('A', f.technique), { weight: 125 }, age);
    const before = await f.snapshot(f.now - 28 * 86400000), after = await f.snapshot();
    const input = { ...await f.repo.readTrainingIntentRecords(), asOf: f.now };
    const { buildTrainingExposureContext } = await import('/src/domain/training/trainingExposureContext.ts');
    const trend = await (await import('/src/strength/Strength.ts')).computeStrengthTrend(5, 28);
    const evidence = f.comparison.buildStrengthComparabilityEvidence({ ...input, trend });
    return { before, after, exposure: buildTrainingExposureContext(input), evidence, assessment: f.comparison.assessComparableStrengthEvidence(evidence) };
  });
  expect(r.before.ledger.observations).toHaveLength(3); expect(r.after.ledger.observations).toEqual([]);
  expect(r.after.result.normalizedIndex).toBe(0); expect(r.after.population.techniqueExcludedSetIds).toHaveLength(4);
  expect(r.assessment.state).toBe('insufficient_comparable_evidence'); expect(r.assessment.directionCounts.lower).toBe(0);
  fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(`${DIR}/rolling-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('aggregate cohort scope never conflicts across exercises and preservation presentation keeps independent risk', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { strengthPopulationContext, strengthPopulationChange } = await import('/src/strength/strengthPopulationContext.ts');
    const { structuredPreservationPresentation } = await import('/src/domain/coaching/structuredStrengthPresentation.ts');
    const ledger: any = { observations: [
      { setId: '1', exerciseId: 'bench', at: 1, trainingContext: { resolution: { executionStandard: { kind: 'cohort', exerciseId: 'bench', cohortId: 'A' } } } },
      { setId: '2', exerciseId: 'squat', at: 2, trainingContext: { resolution: { executionStandard: { kind: 'cohort', exerciseId: 'squat', cohortId: 'B' } } } },
    ], excludedStructured: [] };
    const before = strengthPopulationContext(ledger), after = strengthPopulationContext({ ...ledger, observations: [...ledger.observations, { ...ledger.observations[0], setId: '3' }] });
    const missing: any = { comparableStrengthAssessment: { state: 'insufficient_comparable_evidence' }, leanPreservation: { status: 'Strong', evidence: { negative: [] } } };
    return { before, changes: strengthPopulationChange(before, after), missing: structuredPreservationPresentation(missing), risk: structuredPreservationPresentation({ ...missing, leanPreservation: { status: 'Poor', evidence: { positive: [], negative: ['Waist not improving', 'Lean mass estimate down'] } } } as any) };
  });
  expect(r.before.exercises.every(e => e.knownCohorts.length === 1)).toBe(true);
  expect(r.changes.exerciseComposition.map(e => e.exerciseId)).toEqual(['bench']);
  expect(r.missing.state).toBe('partial'); expect(r.risk.state).toBe('red'); expect(r.risk.note).toContain('Lean mass estimate down');
});

test('legacy Gym rules remain exact and structured context is never inferred from prose or measurements', async ({ page }, info) => {
  test.skip(process.env.IRONFORGE_ARCHIVED_MODULE_AUDIT !== '1', 'Requires explicitly prepared archived comparison modules.');
  const r = await page.evaluate(async () => {
    const f = (window as any).__d42;
    const { getBestSessionLastNDays } = await import('/src/progression.ts');
    const baseline = await import('/coverage/i7d42-baseline/progression.ts');
    await f.add('legacy-note', undefined, { notes: 'technique', weight: 200 });
    await f.add('legacy-unspecified', undefined, { notes: 'Practicing technique today', weight: 135 });
    const legacy = { old: await baseline.getBestSessionLastNDays('track', 5), current: await getBestSessionLastNDays('track', 5) };
    await f.add('explicit-ordinary', f.designation('A'), { notes: 'Technique is improving', weight: 45 });
    await f.add('equal-technique', f.designation('A', f.technique), { weight: 45 });
    await f.occurrence('target', f.designation('A'));
    const known = await f.refs('target');
    const set = await f.db.sets.get('explicit-ordinary');
    set.trainingIntent.snapshot.context.performedExercise.executionStandard.exerciseId = 'other-exercise'; await f.db.sets.put(set);
    const invalid = await f.refs('target');
    return { legacy, known, invalid };
  });
  expect(r.legacy.current).toEqual(r.legacy.old); expect(r.legacy.current?.bestWeight).toBe(200);
  expect(r.known.best?.bestWeight).toBe(45); expect(r.known.compatible.sets.map(s => s.id)).toEqual(['explicit-ordinary']);
  expect(r.invalid.best).toBeNull();
  await info.attach('legacy-compatibility.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('Gym references preserve metric gates across representative exercises, assisted, duration and distance work', async ({ page }, info) => {
  const rows = await page.evaluate(async () => {
    const f = (window as any).__d42, result: any[] = [];
    const { getBestSessionLastNDays } = await import('/src/progression.ts');
    const { compatibleGymReferenceSets } = await import('/src/domain/strength/gymStrengthReference.ts');
    for (const [id, name, mode, patch] of [
      ['bench', 'Barbell Bench Press', 'weightedReps', { weight: 135, reps: 10 }],
      ['squat', 'Barbell Back Squat', 'weightedReps', { weight: 135, reps: 10 }],
      ['row', 'Barbell Row', 'weightedReps', { weight: 135, reps: 10 }],
      ['pull', 'Pull Up', 'weightedReps', { weight: 0, reps: 10 }],
      ['accessory', 'DB Lateral Raise', 'weightedReps', { weight: 15, reps: 10 }],
      ['unilateral', 'Bulgarian Split Squat Left', 'weightedReps', { weight: 35, reps: 10 }],
      ['assisted', 'Assisted Pull Up', 'weightedReps', { weight: -65, reps: 10 }],
      ['duration', 'Loaded Hold', 'timeSeconds', { seconds: 45 }],
      ['distance', 'Loaded Carry', 'distance', { weight: 50, distance: 40, distanceUnit: 'm' }],
    ] as any[]) {
      const at = f.now - 86400000;
      await f.db.exercises.add({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1 });
      await f.db.tracks.add({ id, exerciseId: id, displayName: name, trackType: 'hypertrophy', trackingMode: mode, createdAt: 1 });
      for (const [suffix, objective] of [['ordinary', 'ordinary'], ['technique', 'technique_development']]) {
        const key = `${id}-${suffix}`;
        await f.db.sessions.add({ id: key, startedAt: at, endedAt: at });
        await f.db.sessionItems.add({ id: key, sessionId: key, trackId: id, orderIndex: 0, createdAt: 1 });
        await f.repo.setOccurrenceTrainingIntent(key, { objective, exposure: 'productive' });
        await f.repo.addTrainingIntentSet({ id: key, sessionId: key, trackId: id, setType: 'working', createdAt: at, completedAt: at, ...patch, ...(suffix === 'technique' && typeof patch.weight === 'number' ? { weight: 999 } : {}) }, key);
      }
      const reference = await compatibleGymReferenceSets(id, await f.db.sets.where('trackId').equals(id).toArray());
      result.push({ id, referenceIds: reference.sets.map(s => s.id), best: await getBestSessionLastNDays(id, 5) });
    }
    return result;
  });
  for (const row of rows) {
    expect(row.referenceIds).toEqual([`${row.id}-ordinary`]);
    if (['assisted', 'duration', 'distance'].includes(row.id)) expect(row.best).toBeNull();
    else expect(row.best?.sessionId).toBe(`${row.id}-ordinary`);
  }
  await info.attach('metric-specific-references.json', { body: JSON.stringify(rows, null, 2), contentType: 'application/json' });
});

test('Gym compatible and unavailable references on desktop and iPhone preserve prescribed values through a technique switch', async ({ page }, info) => {
  await page.evaluate(async () => {
    const f = (window as any).__d42;
    await f.add('a', f.designation('A'), { weight: 285, reps: 10 });
    await f.add('b', f.designation('B'), { weight: 255, reps: 10 });
    await f.add('technique', f.designation('B', f.technique), { weight: 999, reps: 10 });
    await f.occurrence('target', f.designation('B'));
    await (await import('/src/domain/sets/recordingIntentWorkflow.ts')).addRecordingSetSafely({ id: 'manual', sessionId: 'target', trackId: 'track', setType: 'working', weight: 77, reps: 8, rir: 3, createdAt: f.now } as any);
  });
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/gym/target');
  const card = page.locator('#track-track');
  await expect(card.getByText(/Best in recent sessions: 255 x 10/)).toBeVisible();
  fs.mkdirSync(DIR, { recursive: true });
  await card.screenshot({ path: `${DIR}/gym-compatible-${info.project.name}.png` });
  await page.evaluate(async () => {
    const { setOccurrenceTrainingIntent } = await import('/src/domain/sets/trainingIntentRepository.ts');
    await setOccurrenceTrainingIntent('target', { objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'cohort', exerciseId: 'rdl', cohortId: 'C' } });
  });
  await expect(card.getByText('No compatible ordinary strength observation for this performed context.')).toBeVisible();
  await card.screenshot({ path: `${DIR}/gym-unavailable-${info.project.name}.png` });
  const control = page.getByTestId('training-intent:track');
  await control.getByLabel('Default for future sets', { exact: true }).selectOption('technique');
  await expect(card.getByText('No compatible ordinary strength observation for this performed context.')).toBeVisible();
  await card.screenshot({ path: `${DIR}/gym-technique-${info.project.name}.png` });
  const rows = await page.evaluate(async () => { const { db } = await import('/src/db.ts'); return { set: await db.sets.get('manual'), track: await db.tracks.get('track'), prs: await db.trackPrs.toArray() }; });
  expect(rows.set).toMatchObject({ weight: 77, reps: 8, rir: 3 }); expect(rows.track?.trackType).toBe('hypertrophy'); expect(rows.prs).toEqual([]);
});

test('MPS uses canonical insufficient comparable evidence during a technique-only recent period', async ({ page }, info) => {
  await page.evaluate(async () => {
    const f = (window as any).__d42;
    await f.add('old-ordinary', f.designation('A'), {}, 35);
    await f.add('recent-technique', f.designation('A', f.technique));
  });
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/mps');
  const card = page.locator('.card').filter({ has: page.getByText('Current Status', { exact: true }) });
  await expect(card.getByText('Insufficient Comparable Evidence', { exact: true })).toBeVisible();
  await expect(card.getByText(/Aggregate Strength Signal direction alone does not establish/)).toBeVisible();
  await expect(card.getByText('Preserved', { exact: true })).toHaveCount(0);
  await card.screenshot({ path: `${DIR}/mps-insufficient-${info.project.name}.png` });
});

test('gated importer, recording, restore and completed defaults give equivalent analytical evidence', async ({ page }, info) => {
  await page.route('**/__d3', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated D3</html>' }));
  await page.goto('/__d3');
  const r = await page.evaluate(async now => {
    const { db } = await import('/src/db.ts'); const { getBestSessionLastNDays } = await import('/src/progression.ts'); const { buildStrengthPatternContributors } = await import('/src/strength/strengthContributors.ts'); Date.now = () => now;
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
      let ledger: any; const score = await computeStrengthIndexAt(now, 28, { onEvidence: e => ledger = e }); const ids: string[] = []; const contributors = buildStrengthPatternContributors(input, score.bodyweight, { scoringEvidence: ledger, onIncludedSet: id => ids.push(id) }); return { gym: await getBestSessionLastNDays('track', 5), contributors, contributorIds: ids.sort(), contexts, snapshots: input.sets.map(set => set.trainingIntent?.snapshot?.context), progression, anchors, preservation, assessment: assessComparableStrengthEvidence(preservation),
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
  expect(r.before.gym?.bestWeight).toBe(135); expect(r.before.contributorIds).toHaveLength(2); fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(`${DIR}/lifecycle-${info.project.name}.json`, JSON.stringify(r, null, 2));
  expect(r.before.events.filter(e => e.kind !== 'control')).toHaveLength(4);
  expect(r.before.events.filter(e => e.kind === 'control')).toHaveLength(1);
  expect(r.before.strength.intentEvidence?.observations).toHaveLength(2);
  expect(r.before.progression).toMatchObject({ observationCount: 1, direction: 'insufficient_context', recentObservations: [{ volume: 3120, maxLoad: 135 }] });
  expect(r.before.assessment.state).toBe('insufficient_comparable_evidence');
  expect(r.prs).toHaveLength(1); expect(r.prs[0]).toMatchObject({ bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: r.imported.sessionId }); expect(r.imported.prsComputed).toBe(true);
  await info.attach('gated-lifecycle.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});
