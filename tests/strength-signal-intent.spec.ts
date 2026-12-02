import { test, expect } from '@playwright/test';
import { resolveStrengthSignalIntentEligibility } from '../src/domain/strength/strengthSignalIntentEligibility';
import fs from 'node:fs';
import { isSetEligibleForStrengthSignal } from '../src/domain/strength/strengthSignalFilter';
import type { TechniqueDesignation } from '../src/domain/sets/techniqueTrainingContract';

const AS_OF = Date.parse('2026-11-27T13:51:00.000Z');
const DAY = 86400000;
test.use({ timezoneId: 'America/New_York', video: 'off', trace: 'off' });
function fixture(designation: TechniqueDesignation, setType = 'working') {
  const exercise = { id: 'rdl', name: 'Romanian Deadlift', movementPattern: 'hinge' } as any;
  const track = { id: 'track', exerciseId: 'rdl', trackType: 'hypertrophy' } as any;
  const item = { id: 'item', sessionId: 'session', trackId: 'track', trainingIntent: { contractVersion: '1.0.0', exerciseId: 'rdl', designation } } as any;
  const set = { id: 'set', sessionId: 'session', trackId: 'track', setType, weight: 135, reps: 12, rir: 3, completedAt: AS_OF,
    trainingIntent: { contractVersion: '1.0.0', occurrenceId: 'item', snapshot: { capturedAt: AS_OF, operation: 'completion', context: {
      exerciseId: 'rdl', set: { setType }, track: { trackType: 'hypertrophy' }, performedExercise: designation,
    } } } } as any;
  return { set, track, exercise, sessionItems: [item], exercises: [exercise] };
}
for (const objective of ['ordinary', 'technique_development', 'unspecified'] as const) {
  for (const exposure of ['productive', 'practice', 'control', 'conditioning', 'test'] as const) {
    for (const type of ['working', 'drop', 'failure', 'warmup']) {
      test(`${objective}/${exposure}/${type} strength policy`, () => {
        const f = fixture({ objective, exposure }, type);
        expect(resolveStrengthSignalIntentEligibility(f).eligible).toBe(type === 'working' && exposure === 'productive' && objective !== 'technique_development');
        expect(isSetEligibleForStrengthSignal(f)).toBe(type === 'working'); // Anchor boundary remains legacy.
      });
    }
  }
}
test('invalid context fails closed, ordinary overrides exact tokens, snapshots ignore new defaults', () => {
  const f = fixture({ objective: 'ordinary', exposure: 'productive' });
  f.set.notes = 'technique';
  f.sessionItems[0].trainingIntent.designation = { objective: 'technique_development', exposure: 'practice' };
  expect(resolveStrengthSignalIntentEligibility(f).eligible).toBe(true);
  expect(isSetEligibleForStrengthSignal(f)).toBe(false);
  const unspecified = fixture({ objective: 'unspecified', exposure: 'productive' });
  unspecified.set.trainingIntent.snapshot.context.set.notes = 'technique';
  expect(resolveStrengthSignalIntentEligibility(unspecified).eligible).toBe(false);
  for (const corrupt of [
    (x: any) => x.set.trainingIntent.contractVersion = '99',
    (x: any) => delete x.set.trainingIntent.snapshot,
    (x: any) => x.set.trainingIntent.occurrenceId = 'wrong',
    (x: any) => delete x.set.completedAt,
    (x: any) => x.set.trainingIntent.snapshot.context.performedExercise = { objective: 'ordinary' },
    (x: any) => x.set.trainingIntent.snapshot.context.performedExercise.executionStandard = { kind: 'cohort', exerciseId: 'other', cohortId: 'A' },
    (x: any) => x.set.trainingIntent.snapshot.context.performedExercise.exposure = 'invalid',
  ]) { const x = fixture({ objective: 'ordinary', exposure: 'productive' }); corrupt(x); expect(resolveStrengthSignalIntentEligibility(x).eligible).toBe(false); }
});

test.describe('actual Strength Signal population and contributors', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/__strength-intent', r => r.fulfill({ contentType: 'text/html', body: '<html>Isolated Strength Signal</html>' }));
    await page.goto('/__strength-intent');
    await page.evaluate(async asOf => {
      const { db } = await import('/src/db.ts');
      const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
      const strength = await import('/src/strength/Strength.ts');
      const { buildStrengthPatternContributors } = await import('/src/strength/strengthContributors.ts');
      const { buildTrainingExposureContext } = await import('/src/domain/training/trainingExposureContext.ts');
      await db.open();
      await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
      for (const [id, name, pattern, taxonomy] of [
        ['rdl', 'Romanian Deadlift', 'hinge', 'hinge'], ['trap', 'Trap Bar Deadlift', 'hinge', 'hinge'],
        ['squat', 'Barbell Back Squat', 'squat', 'squat'], ['bench', 'Barbell Bench Press', 'push', 'horizontal_push'],
        ['row', 'Barbell Row', 'pull', 'horizontal_pull'], ['ohp', 'Overhead Press', 'push', 'vertical_push'],
        ['bw', 'Pull Up', 'pull', 'vertical_pull'], ['curl', 'DB Lateral Raise', undefined, undefined],
        ['single', 'Bulgarian Split Squat Left', 'squat', 'lunge'], ['excluded', 'Excluded Bench Press', 'push', 'horizontal_push'],
      ]) {
        await db.exercises.add({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1,
          ...(pattern ? { movementPattern: pattern } : {}), ...(id === 'excluded' ? { strengthSignalRole: 'excluded' } : {}),
          movementTaxonomy: { taxonomyVersion: '1.1.0', ...(taxonomy ? { disposition: 'pattern', pattern: taxonomy } : { disposition: 'accessory' }), exerciseLaterality: id === 'single' ? 'unilateral' : 'bilateral', provenance: 'reviewed_catalog_mapping' } } as any);
        await db.tracks.add({ id: `${id}-track`, exerciseId: id, displayName: name, trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 4, repMin: 8, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
      }
      await db.bodyMetrics.add({ id: 'body', takenAt: asOf - 60 * 86400000, weightLb: 200 } as any);
      const add = async (id: string, exerciseId: string, age: number, designation: any, patch: any = {}) => {
        const at = asOf - age * 86400000, sessionId = `session-${id}`, itemId = `item-${id}`;
        await db.sessions.add({ id: sessionId, startedAt: at - 3600000, endedAt: at });
        await db.sessionItems.add({ id: itemId, sessionId, trackId: `${exerciseId}-track`, orderIndex: 0, createdAt: at });
        const row = { id, sessionId, trackId: `${exerciseId}-track`, setType: 'working', weight: exerciseId === 'bw' ? 0 : 135, reps: 12, rir: 3, createdAt: at, completedAt: at, ...patch };
        if (designation) { await repo.setOccurrenceTrainingIntent(itemId, designation); await repo.addTrainingIntentSet(row, itemId); }
        else await db.sets.add(row);
      };
      const source = async () => ({ ...await repo.readTrainingIntentRecords(), asOf });
      const snapshot = async (at = asOf) => {
        let evidence: any;
        const result = await strength.computeStrengthIndexAt(at, 28, { onEvidence: e => evidence = e });
        const input = await source(), ids: string[] = [];
        const contributors = buildStrengthPatternContributors(input, result.bodyweight, { nowMs: at, scoringEvidence: evidence, onIncludedSet: id => ids.push(id) });
        const { intentEvidence, ...score } = result;
        return { score, evidence, contributors, contributorIds: ids.sort(), exposure: buildTrainingExposureContext({ ...input, asOf: at }) };
      };
      (window as any).__s2 = { db, repo, strength, add, source, snapshot, asOf,
        ordinary: { objective: 'ordinary', exposure: 'productive' }, technique: { objective: 'technique_development', exposure: 'productive' }, practice: { objective: 'technique_development', exposure: 'practice' } };
    }, AS_OF);
  });

  test('ordinary/technique/practice, identical measurements, high technique and low ordinary cannot leak into components', async ({ page }, info) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      await f.add('ordinary', 'rdl', 1, f.ordinary, { weight: 135, reps: 12, rir: 3 });
      const ordinary = await f.snapshot();
      await f.add('technique', 'rdl', 1, f.technique, { weight: 125, reps: 12, rir: 2 });
      await f.add('practice', 'rdl', 1, f.practice, { weight: 45, reps: 10 });
      await f.add('identical-technique', 'rdl', 1, f.technique, { weight: 135, reps: 12, rir: 3 });
      await f.add('high-technique', 'rdl', 1, f.technique, { weight: 999, reps: 12, rir: 0 });
      const excluded = await f.snapshot();
      await f.add('low-ordinary', 'rdl', 1, f.ordinary, { weight: 45, reps: 10 });
      const low = await f.snapshot();
      return { ordinary, excluded, low, rows: await f.db.sets.toArray() };
    });
    expect(r.excluded.score).toEqual(r.ordinary.score);
    expect(r.excluded.contributorIds).toEqual(['ordinary']);
    expect(r.excluded.evidence.observations.map((x: any) => x.setId)).toEqual(['ordinary']);
    expect(r.excluded.evidence.excludedStructured).toHaveLength(4);
    expect(r.excluded.exposure.windows.allHistory.taxonomy).toMatchObject({ qualifyingSetCount: 4, controlExposureCount: 1 });
    expect(r.low.contributorIds).toEqual(['low-ordinary', 'ordinary']);
    expect(r.low.evidence.observations).toHaveLength(2);
    expect(r.rows.find((s: any) => s.id === 'technique')).toMatchObject({ weight: 125, reps: 12, rir: 2 });
    await info.attach('components-and-populations.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
  });

  test('completed-set fallback exposure cannot be replaced or inflated by hard technique sets', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      for (const id of ['one', 'two']) await f.add(id, 'rdl', 1, f.ordinary, { rir: undefined });
      const before = await f.snapshot();
      for (let i = 0; i < 6; i++) await f.add(`tech-${i}`, 'rdl', 1, f.technique, { weight: 999, rir: 0 });
      return { before, after: await f.snapshot() };
    });
    expect(r.after.score).toEqual(r.before.score);
    expect(r.after.score.patterns.find((p: any) => p.pattern === 'hinge')).toMatchObject({
      topSet: 189, working: 189, completedWorkingSets: 2, hardSets: 0, exposure: 2 / 6,
    });
    expect(r.after.contributorIds).toEqual(['one', 'two']);
  });

  test('mixed occurrence, prospective objective switch and per-set overrides retain two scoring candidates', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      await f.add('one', 'rdl', 1, f.ordinary, { weight: 135, reps: 12, rir: 3 });
      const one = await f.db.sets.get('one'), item = one.trainingIntent.occurrenceId;
      await f.repo.addTrainingIntentSet({ ...one, id: 'two', trainingIntent: undefined, weight: 135, reps: 10, rir: 2 }, item);
      await f.repo.setOccurrenceTrainingIntent(item, f.technique);
      for (const [id, rir] of [['three', 3], ['four', 2]]) await f.repo.addTrainingIntentSet({ ...one, id, trainingIntent: undefined, weight: 115, reps: 12, rir }, item);
      const mixed = await f.snapshot();
      await f.repo.setOccurrenceTrainingIntent(item, f.practice);
      const changed = await f.snapshot();
      const track = await f.db.tracks.get('rdl-track');
      const { resolveStoredTrainingIntent } = await import('/src/domain/sets/persistedTrainingIntent.ts');
      const rows = await f.db.sets.toArray(), occurrence = await f.db.sessionItems.get(item);
      return { mixed, changed, objectives: rows.map((s: any) => [s.id, resolveStoredTrainingIntent(s, occurrence, track, 'rdl').objective]) };
    });
    expect(r.mixed.evidence.observations.map((s: any) => s.setId).sort()).toEqual(['one', 'two']);
    expect(r.mixed.contributorIds).toEqual(['one', 'two']);
    expect(r.mixed.exposure.windows.allHistory.taxonomy.qualifyingSetCount).toBe(4);
    expect(r.changed).toEqual(r.mixed);
  });

  test('rolling population loss is missing evidence, not a zero technique observation or capability judgment', async ({ page }, info) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      await f.add('ordinary-old', 'trap', 29, f.ordinary, { weight: 285 });
      for (const age of [43, 36]) await f.add(`ordinary-${age}`, 'trap', age, f.ordinary, { weight: 285 });
      for (const age of [21, 14, 7, 1]) await f.add(`technique-${age}`, 'trap', age, f.technique, { weight: 185 });
      const earlier = await f.snapshot(f.asOf - 7 * 86400000), current = await f.snapshot();
      return { earlier, current };
    });
    expect(r.earlier.evidence.observations.map((s: any) => s.setId)).toEqual(['ordinary-old']);
    expect(r.current.evidence.observations).toEqual([]);
    expect(r.current.score.normalizedIndex).toBe(0);
    expect(r.current.contributorIds).toEqual([]);
    expect(r.current.score.patterns.every((p: any) => p.completedWorkingSets === 0 && p.topSet === 0)).toBe(true);
    expect(r.current.exposure.windows.rolling28Days.taxonomy.qualifyingSetCount).toBe(4);
    expect(r.current.evidence.excludedStructured).toHaveLength(4);
    await info.attach('rolling-evidence-availability.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
  });

  test('all movements keep existing pattern, bodyweight, role and metric gates independent of objective', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      for (const id of ['rdl', 'trap', 'squat', 'bench', 'row', 'ohp', 'bw', 'curl', 'single', 'excluded']) {
        await f.add(`${id}-ordinary`, id, 1, f.ordinary);
        await f.add(`${id}-technique`, id, 1, f.technique, { weight: 999 });
      }
      await f.add('too-many-reps', 'rdl', 1, f.ordinary, { reps: 13 });
      await f.add('nonpositive-load', 'rdl', 1, f.ordinary, { weight: 0 });
      await f.add('productive-drop', 'rdl', 1, f.ordinary, { setType: 'drop' });
      await f.add('productive-failure', 'rdl', 1, f.ordinary, { setType: 'failure' });
      await f.add('productive-warmup', 'rdl', 1, f.technique, { setType: 'warmup' });
      return f.snapshot();
    });
    expect(r.evidence.observations.map((s: any) => s.setId).sort()).toEqual(['bench', 'bw', 'ohp', 'rdl', 'row', 'single', 'squat', 'trap'].map(id => `${id}-ordinary`));
    expect(r.contributorIds).toEqual(r.evidence.observations.map((s: any) => s.setId).sort());
    expect(r.evidence.observations.find((s: any) => s.setId === 'bw-ordinary').effectiveWeight).toBe(200);
  });

  test('cohorts are retained without comparison/reset; missing session completion cannot fabricate contributor differences', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      for (const cohortId of ['A', 'B']) await f.add(`cohort-${cohortId}`, 'rdl', 1,
        { ...f.ordinary, executionStandard: { kind: 'cohort', exerciseId: 'rdl', cohortId } });
      await f.db.sessions.update('session-cohort-A', { endedAt: undefined });
      await f.db.sessions.update('session-cohort-B', { endedAt: undefined });
      const current = await f.snapshot();
      const now = Date.now; Date.now = () => f.asOf;
      try {
        const trend = await f.strength.computeStrengthTrend(3, 28);
        return { current, trend, sets: await f.db.sets.toArray() };
      } finally { Date.now = now; }
    });
    expect(r.current.contributorIds).toEqual(['cohort-A', 'cohort-B']);
    expect(r.current.evidence.observations.map((o: any) => o.trainingContext.resolution.executionStandard.cohortId).sort()).toEqual(['A', 'B']);
    expect(r.trend[0].intentEvidence.observations).toHaveLength(2);
    expect(r.trend.slice(1).every((row: any) => row.patterns.every((p: any) => p.completedWorkingSets === 0))).toBe(true);
    expect(r.sets.map((s: any) => s.trainingIntent.snapshot.context.performedExercise.executionStandard.cohortId).sort()).toEqual(['A', 'B']);
  });

  test('legacy intent, raw prose, invalid metadata and overrides retain exact scope boundaries', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      await f.add('legacy-working', 'rdl', 1, undefined);
      await f.add('legacy-token', 'rdl', 1, undefined, { notes: 'technique' });
      await f.add('human-prose', 'rdl', 1, undefined, { notes: 'technique work felt productive' });
      await f.add('invalid', 'rdl', 1, f.ordinary);
      await f.add('incomplete', 'rdl', 1, f.ordinary);
      await f.db.sets.update('incomplete', { completedAt: undefined });
      await f.add('ordinary-override', 'rdl', 1, f.technique);
      const override = await f.db.sets.get('ordinary-override');
      await f.repo.correctCompletedTrainingIntent('ordinary-override', override.trainingIntent.occurrenceId, { objective: 'ordinary' });
      await f.add('practice-override', 'rdl', 1, f.ordinary);
      const practice = await f.db.sets.get('practice-override');
      await f.repo.correctCompletedTrainingIntent('practice-override', practice.trainingIntent.occurrenceId, { exposure: 'practice' });
      const invalid = await f.db.sets.get('invalid'); invalid.trainingIntent.contractVersion = 'future'; await f.db.sets.put(invalid);

      return f.snapshot();
    });
    expect(r.evidence.observations.map((s: any) => s.setId).sort()).toEqual(['human-prose', 'legacy-working', 'ordinary-override']);
    expect(r.contributorIds).toEqual(['human-prose', 'legacy-working', 'ordinary-override']);
    expect(r.evidence.excludedStructured.map((s: any) => s.setId).sort()).toEqual(['incomplete', 'invalid', 'practice-override']);
  });

  test('V2 importer, gated recording and backup restore agree on snapshots, exposure, scoring and contributor evidence', async ({ page }, info) => {
    const r = await page.evaluate(async () => {
      const f = (window as any).__s2;
      const { importIfWorkoutV2ForIsolatedTest } = await import('/src/domain/import/ifWorkoutV2.ts');
      const recording = await import('/src/domain/sets/recordingIntentWorkflow.ts');
      const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
      const { resolveStoredTrainingIntent } = await import('/src/domain/sets/persistedTrainingIntent.ts');
      const text = 'IF Workout\nFormat Version: 2\nSession: D2\nDate: 2026-11-27\nStart: 08:00\nEnd: 08:45\nRomanian Deadlift\nObjective: Ordinary\nwork 135x12 @3\nObjective: Technique\nwarmup 45x10\nwork 125x12 @2\nwork 125x12 @2 ; Intent: {"objective":"ordinary"}\nwork 125x12 @2\npractice 45x10';
      const imported = await importIfWorkoutV2ForIsolatedTest(text, [{ exerciseIndex: 0, exerciseId: 'rdl', trackId: 'rdl-track' }], { isolatedTest: true });
      const effective = async () => {
        const rows = await f.db.sets.orderBy('createdAt').toArray(), items = await f.db.sessionItems.toArray(), track = await f.db.tracks.get('rdl-track');
        return rows.map((s: any) => resolveStoredTrainingIntent(s, items.find((i: any) => i.id === s.trainingIntent.occurrenceId), track, 'rdl'));
      };
      const before = await f.snapshot(), beforeEffective = await effective();
      const tables = Object.fromEntries(await Promise.all(f.db.tables.map(async (t: any) => [t.name, await t.toArray()])));
      const backup = JSON.stringify({ meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: new Date(f.asOf).toISOString(), dbName: f.db.name, tableNames: f.db.tables.map((t: any) => t.name) }, tables });
      await restoreDbFromJsonText(backup);
      const restored = await f.snapshot(), restoredEffective = await effective();
      const rows = await f.db.sets.orderBy('createdAt').toArray(), item = (await f.db.sessionItems.toArray())[0];
      await f.db.sets.clear(); await f.db.sessionItems.update(item.id, { trainingIntent: undefined });
      for (let i = 0; i < rows.length; i++) {
        if (i === 0 || i === 1) await f.repo.setOccurrenceTrainingIntent(item.id, { ...(i === 0 ? f.ordinary : f.technique), executionStandard: { kind: 'unknown' } });
        const { trainingIntent, completedAt, ...pending } = rows[i];
        await recording.addRecordingSetSafely(pending);
        if (i === 3) await f.repo.setTrainingIntentOverride(rows[i].id, item.id, { objective: 'ordinary' });
        if (i === 5) await f.repo.setTrainingIntentOverride(rows[i].id, item.id, f.practice);
        await recording.updateRecordingSetSafely(rows[i].id, { completedAt });
      }
      return { before, restored, recorded: await f.snapshot(), beforeEffective, restoredEffective, recordedEffective: await effective(),
        snapshots: (await f.db.sets.toArray()).map((s: any) => s.trainingIntent.snapshot.context), imported, prs: await f.db.trackPrs.toArray() };
    });
    expect(r.restored).toEqual(r.before); expect(r.recorded).toEqual(r.before);
    expect(r.restoredEffective).toEqual(r.beforeEffective); expect(r.recordedEffective).toEqual(r.beforeEffective);
    expect(r.before.evidence.observations).toHaveLength(2);
    expect(r.before.contributorIds).toEqual(r.before.evidence.observations.map((s: any) => s.setId).sort());
    expect(r.before.exposure.windows.allHistory.taxonomy).toMatchObject({ qualifyingSetCount: 4, controlExposureCount: 1 });
    expect(r.prs).toHaveLength(1); expect(r.prs[0]).toMatchObject({ bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: r.imported.sessionId }); expect(r.imported.prsComputed).toBe(true);
    expect(r.beforeEffective.every((x: any) => x.executionStandard.kind === 'unknown')).toBe(true);
    await info.attach('gated-strength-lifecycle.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
  });

  test('Performance contributor expansion displays only admitted structured scoring observations', async ({ page }, info) => {
    await page.evaluate(async () => {
      const f = (window as any).__s2;
      await f.add('ordinary', 'rdl', 1, f.ordinary);
      await f.add('technique', 'rdl', 1, f.technique, { weight: 999 });
      await f.add('trap-technique', 'trap', 1, f.technique, { weight: 999 });
      await f.add('practice', 'row', 1, f.practice);
      await f.add('squat-ordinary', 'squat', 1, f.ordinary);
      await f.add('invalid', 'bench', 1, f.ordinary);
      const invalid = await f.db.sets.get('invalid'); invalid.trainingIntent.contractVersion = 'future'; await f.db.sets.put(invalid);
    });
    await page.addInitScript(asOf => { Date.now = () => asOf; }, AS_OF);
    await page.goto('/performance');
    await page.getByRole('button', { name: 'Hinge', exact: true }).click();
    const card = page.locator('.card').filter({ has: page.getByText('Included exercises', { exact: true }) }).last();
    await expect(card.getByText('Romanian Deadlift', { exact: true })).toBeVisible();
    await expect(card.locator('.kv').filter({ hasText: 'Trap Bar Deadlift' })).toHaveCount(0);
    const directory = `${process.env.TEMP}/ironforge-i7d2-review`;
    fs.mkdirSync(directory, { recursive: true });
    await card.screenshot({ path: `${directory}/structured-contributors-${info.project.name}.png` });
    await page.getByRole('button', { name: 'Show Details', exact: true }).click();
    await expect(page.getByText('Pattern Breakdown', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${directory}/performance-contributors-${info.project.name}.png`, fullPage: true });
  });
});
