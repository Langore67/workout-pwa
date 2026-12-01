import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const NOW = Date.parse('2026-11-27T13:51:00Z');
const DIR = 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d43-review';
test.beforeEach(async ({ page }) => {
  await page.route('**/__pr', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated PR fixture</html>' }));
  await page.goto('/__pr');
  await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const prs = await import('/src/prs.ts');
    const policy = await import('/src/domain/sets/personalRecordEligibility.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    Date.now = () => now;
    await db.templates.add({ id: 'template', name: 'Isolated PR fixture', createdAt: 1 });
    await db.exercises.add({ id: 'rdl', name: 'Romanian Deadlift', normalizedName: 'romanian deadlift', movementPattern: 'hinge', equipmentTags: [], createdAt: 1,
      movementTaxonomy: { taxonomyVersion: '1.1.0', disposition: 'pattern', pattern: 'hinge', exerciseLaterality: 'bilateral', provenance: 'reviewed_catalog_mapping' } } as any);
    await db.tracks.add({ id: 'track', exerciseId: 'rdl', displayName: 'Romanian Deadlift', trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 8, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    const ordinary = { objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'unknown' } };
    const technique = { ...ordinary, objective: 'technique_development' };
    const add = async (id: string, designation?: any, patch: any = {}, trackId = 'track') => {
      const at = now - 86400000;
      await db.sessions.add({ id, startedAt: at - 3600000, endedAt: at, templateName: 'Isolated PR fixture' });
      await db.sessionItems.add({ id, sessionId: id, trackId, orderIndex: 0, createdAt: at });
      const row = { id, sessionId: id, trackId, setType: 'working', weight: 135, reps: 12, rir: 2, createdAt: at, completedAt: at, ...patch };
      if (designation) { await repo.setOccurrenceTrainingIntent(id, designation); await repo.addTrainingIntentSet(row as any, id); }
      else await db.sets.add(row as any);
    };
    const decision = async (id: string) => {
      const set = (await db.sets.get(id))!, track = (await db.tracks.get(set.trackId))!;
      return policy.resolvePRCandidate({ set, track, exercises: await db.exercises.toArray(), sessionItems: await db.sessionItems.toArray() });
    };
    const records = async () => JSON.stringify(Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()]))));
    const seedRecord = async (id: string) => { const set = (await db.sets.get(id))!; const w = set.weight!, r = set.reps!; await db.trackPrs.put({ trackId: set.trackId, updatedAt: set.createdAt,
      bestVolumeValue: w * r, bestVolumeWeight: w, bestVolumeReps: r, bestVolumeAt: set.createdAt, bestVolumeSessionId: id,
      bestWeightValue: w, bestWeightReps: r, bestWeightAt: set.createdAt, bestWeightSessionId: id,
      bestE1RMValue: w * (1 + r / 30), bestE1RMWeight: w, bestE1RMReps: r, bestE1RMAt: set.createdAt, bestE1RMSessionId: id }); };
    (window as any).__pr = { db, repo, prs, policy, add, decision, records, seedRecord, ordinary, technique, now };
  }, NOW);
});

test('ordinary unknown candidate previews, awards only through explicit isolated path, and repeated processing has no duplicate award', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('baseline', undefined, { weight: 100, reps: 10 }); await f.prs.computeAndStorePRsForSession('baseline');
    await f.add('ordinary', f.ordinary);
    const before = await f.records(), preview = await f.prs.previewPRsForSession('ordinary'), previewUnchanged = before === await f.records();
    const inactive = await f.prs.computeAndStorePRsForSession('ordinary'), inactiveUnchanged = before === await f.records();
    const award = await f.prs.computeAndStorePRsForSession('ordinary', { isolatedStructuredAwards: true });
    const after = await f.db.trackPrs.get('track'), repeated = await f.prs.computeAndStorePRsForSession('ordinary', { isolatedStructuredAwards: true });
    return { preview, previewUnchanged, inactive, inactiveUnchanged, award, after, repeated, repeatedUnchanged: JSON.stringify(after) === JSON.stringify(await f.db.trackPrs.get('track')) };
  });
  expect(r.preview.candidates[0].eligible).toBe(true); expect(r.preview.hits[0].hits).toEqual(['volume', 'weight', 'e1rm']);
  expect(r.previewUnchanged && r.inactiveUnchanged && r.repeatedUnchanged).toBe(true); expect(r.inactive).toEqual([]); expect(r.repeated).toEqual([]);
  expect(r.award[0].hits).toEqual(['volume', 'weight', 'e1rm']); expect(r.after).toMatchObject({ bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: 'ordinary' });
  fs.writeFileSync(`${DIR}/ordinary-award-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('identical ordinary and technique measurements differ only in eligibility; high technique cannot replace285lb achievement', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('ordinary', f.ordinary); await f.add('identical', f.technique);
    const ordinary = await f.decision('ordinary'), identical = await f.decision('identical');
    await f.add('baseline', undefined, { weight: 285, reps: 10 }); await f.seedRecord('baseline');
    await f.add('high-technique', f.technique, { weight: 295, reps: 10 });
    const before = await f.records(), preview = await f.prs.previewPRsForSession('high-technique'), hits = await f.prs.computeAndStorePRsForSession('high-technique', { isolatedStructuredAwards: true });
    const input = await f.repo.readTrainingIntentRecords();
    const { buildTrainingExposureContext } = await import('/src/domain/training/trainingExposureContext.ts');
    return { ordinary, identical, preview, hits, unchanged: before === await f.records(), record: await f.db.trackPrs.get('track'), exposure: buildTrainingExposureContext({ ...input, asOf: f.now }) };
  });
  expect(r.ordinary.eligible).toBe(true); expect(r.identical.eligible).toBe(false); expect(r.preview.hits).toEqual([]); expect(r.hits).toEqual([]); expect(r.unchanged).toBe(true); expect(r.record.bestWeightValue).toBe(285);
  expect(r.exposure.windows.allHistory.taxonomy.qualifyingSetCount).toBe(4);
  fs.writeFileSync(`${DIR}/technique-exclusions-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('cohort safeguards cover different, same, unknown versus known, known versus unknown and fresh explicit cohort records', async ({ page }, info) => {
  const rows = await page.evaluate(async () => {
    const f = (window as any).__pr, output: any[] = [];
    for (const [source, target] of [['A', 'B'], ['A', 'A'], ['A', undefined], [undefined, 'B'], [undefined, undefined], ['none', 'A']]) {
      await f.db.sets.clear(); await f.db.sessionItems.clear(); await f.db.sessions.clear(); await f.db.trackPrs.clear();
      const d = (cohort?: string) => ({ ...f.ordinary, executionStandard: cohort ? { kind: 'cohort', exerciseId: 'rdl', cohortId: cohort } : { kind: 'unknown' } });
      if (source !== 'none') { await f.add('baseline', source ? d(source) : undefined, { weight: 285, reps: 10 }); await f.seedRecord('baseline'); }
      await f.add('candidate', d(target), { weight: 295, reps: 10 });
      const before = JSON.stringify(await f.db.trackPrs.toArray()), preview = await f.prs.previewPRsForSession('candidate');
      const hits = await f.prs.computeAndStorePRsForSession('candidate', { isolatedStructuredAwards: true });
      output.push({ source, target: target ?? 'unknown', preview, hits, unchanged: before === JSON.stringify(await f.db.trackPrs.toArray()) });
    }
    return output;
  });
  for (const row of rows) { if (row.source === undefined && row.target === 'unknown') { expect(row.hits).toHaveLength(1); expect(row.preview.comparisons.every(c => c.reasons.includes('execution_standard_equivalence_unverified'))).toBe(true); }
    else { expect(row.hits).toEqual([]); expect(row.unchanged).toBe(true); } }
  fs.writeFileSync(`${DIR}/cohort-awards-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

test('completed snapshots and ordinary/technique/practice overrides remain independent after prospective default changes', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('ordinary', f.ordinary);
    await f.repo.setOccurrenceTrainingIntent('ordinary', f.technique);
    for (const [id, override] of [['override-ordinary', { objective: 'ordinary' }], ['override-technique', { objective: 'technique_development' }], ['override-practice', { exposure: 'practice' }]] as any[]) {
      await f.db.sessions.add({ id, startedAt: 1, endedAt: f.now });
      await f.db.sessionItems.add({ id, sessionId: id, trackId: 'track', orderIndex: 0, createdAt: 1 });
      await f.repo.setOccurrenceTrainingIntent(id, f.technique);
      await f.repo.addTrainingIntentSet({ id, sessionId: id, trackId: 'track', setType: 'working', weight: 135, reps: 12, rir: 2, createdAt: 1, completedAt: f.now }, id, override);
    }
    return { decisions: await Promise.all(['ordinary', 'override-ordinary', 'override-technique', 'override-practice'].map(f.decision)), prs: await f.db.trackPrs.toArray() };
  });
  expect(r.decisions.map(d => d.eligible)).toEqual([true, true, false, false]); expect(r.prs).toEqual([]);
});

test('invalid metadata, missing snapshots, incomplete payloads, nonproductive exposures and unsupported set types fail closed', async ({ page }, info) => {
  const rows = await page.evaluate(async () => {
    const f = (window as any).__pr, result: any[] = [];
    const cases: Record<string, (set: any) => void> = {
      version: s => s.trainingIntent.contractVersion = '2.0.0',
      objective: s => s.trainingIntent.snapshot.context.performedExercise.objective = 'invalid',
      exposure: s => s.trainingIntent.snapshot.context.performedExercise.exposure = 'invalid',
      wrongExercise: s => s.trainingIntent.snapshot.context.performedExercise.executionStandard = { kind: 'cohort', exerciseId: 'wrong', cohortId: 'A' },
      missingSnapshot: s => delete s.trainingIntent.snapshot,
      incomplete: s => delete s.trainingIntent.snapshot.context.performedExercise.exposure,
      conflict: s => s.trainingIntent.snapshot.context.track.trackType = 'corrective',
      incompleteSet: s => delete s.completedAt,
      measurement: s => s.reps = NaN,
    };
    for (const [id, corrupt] of Object.entries(cases)) {
      await f.add(id, f.ordinary); const row = await f.db.sets.get(id); corrupt(row); await f.db.sets.put(row);
      const before = await f.records(), preview = await f.prs.previewPRsForSession(id), hits = await f.prs.computeAndStorePRsForSession(id, { isolatedStructuredAwards: true });
      result.push({ id, preview, hits, unchanged: before === await f.records() });
      await f.db.sets.delete(id); await f.db.sessionItems.delete(id); await f.db.sessions.delete(id);
    }
    for (const exposure of ['practice', 'control', 'conditioning', 'test']) {
      const id = exposure; await f.add(id, { ...f.ordinary, exposure }); result.push({ id, preview: await f.prs.previewPRsForSession(id), hits: await f.prs.computeAndStorePRsForSession(id, { isolatedStructuredAwards: true }), unchanged: true });
    }
    for (const setType of ['warmup', 'drop', 'failure']) { await f.add(setType, f.ordinary, { setType }); result.push({ id: setType, preview: await f.prs.previewPRsForSession(setType), hits: await f.prs.computeAndStorePRsForSession(setType, { isolatedStructuredAwards: true }), unchanged: true }); }
    return result;
  });
  for (const row of rows) { expect(row.preview.candidates[0].eligible, row.id).toBe(false); expect(row.hits, row.id).toEqual([]); expect(row.unchanged).toBe(true); }
  fs.writeFileSync(`${DIR}/invalid-and-policy-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

test('historical corrections change analytical eligibility without awarding, deleting or replacing PR records', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('ordinary', f.ordinary); await f.prs.computeAndStorePRsForSession('ordinary', { isolatedStructuredAwards: true });
    const record = await f.db.trackPrs.get('track');
    await f.repo.correctCompletedTrainingIntent('ordinary', 'ordinary', { objective: 'technique_development' });
    const corrected = await f.decision('ordinary'), unchanged1 = JSON.stringify(record) === JSON.stringify(await f.db.trackPrs.get('track'));
    await f.add('new-ordinary', f.ordinary, { weight: 155 }); const requiresReconciliation = await f.prs.previewPRsForSession('new-ordinary');
    await f.repo.correctCompletedTrainingIntent('ordinary', 'ordinary', { objective: 'ordinary' });
    return { corrected, restored: await f.decision('ordinary'), requiresReconciliation, unchanged1, unchanged2: JSON.stringify(record) === JSON.stringify(await f.db.trackPrs.get('track')), record };
  });
  expect(r.corrected.eligible).toBe(false); expect(r.restored.eligible).toBe(true); expect(r.unchanged1 && r.unchanged2).toBe(true);
  expect(r.requiresReconciliation.hits).toEqual([]); expect(r.requiresReconciliation.comparisons.every(c => c.reasons.includes('pr_source_requires_historical_reconciliation'))).toBe(true);
  fs.writeFileSync(`${DIR}/correction-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('PR metric-specific coverage preserves raw-load, rep ties and e1RM cap without borrowing Strength Signal eligibility', async ({ page }, info) => {
  const rows = await page.evaluate(async () => {
    const f = (window as any).__pr, result: any[] = [];
    for (const [id, name, mode, patch] of [
      ['bench', 'Barbell Bench Press', 'weightedReps', { weight: 135, reps: 12 }], ['squat', 'Barbell Back Squat', 'weightedReps', { weight: 135, reps: 20 }],
      ['trap', 'Trap Bar Deadlift', 'weightedReps', { weight: 285, reps: 5 }], ['pullup', 'Pull Up', 'weightedReps', { weight: 0, reps: 12 }],
      ['weighted', 'Weighted Pull Up', 'weightedReps', { weight: 25, reps: 10 }], ['assisted', 'Assisted Pull Up', 'weightedReps', { weight: -65, reps: 10 }],
      ['unilateral', 'Bulgarian Split Squat Left', 'weightedReps', { weight: 35, reps: 10 }], ['duration', 'Loaded Hold', 'timeSeconds', { weight: 50, reps: undefined, seconds: 45 }],
      ['distance', 'Loaded Carry', 'weightedReps', { weight: 50, reps: undefined, distance: 40 }],
    ] as any[]) {
      await f.db.exercises.add({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1 });
      await f.db.tracks.add({ id, exerciseId: id, displayName: name, trackType: 'strength', trackingMode: mode, createdAt: 1 });
      await f.add(id, f.ordinary, patch, id);
      result.push({ id, decision: await f.decision(id), hits: await f.prs.computeAndStorePRsForSession(id, { isolatedStructuredAwards: true }), record: await f.db.trackPrs.get(id) });
    }
    return result;
  });
  for (const row of rows) {
    if (['assisted', 'duration', 'distance'].includes(row.id)) { expect(row.hits).toEqual([]); expect(row.decision.eligible).toBe(false); }
    else { expect(row.decision.eligible).toBe(true); expect(row.hits).toHaveLength(1); }
  }
  expect(rows.find(r => r.id === 'squat')!.hits[0].hits).toEqual(['volume', 'weight']);
  expect(rows.find(r => r.id === 'pullup')!.record).toMatchObject({ bestWeightValue: 0, bestWeightReps: 12, bestVolumeValue: 0 });
  fs.writeFileSync(`${DIR}/metric-awards-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

test('transaction rollback prevents partial multi-track awards and related session/set write failures roll back PRs', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('session', f.ordinary);
    await f.db.exercises.add({ id: 'bench', name: 'Bench Press', normalizedName: 'bench press', equipmentTags: [], createdAt: 1 });
    await f.db.tracks.add({ id: 'bench', exerciseId: 'bench', displayName: 'Bench Press', trackType: 'strength', trackingMode: 'weightedReps', createdAt: 1 });
    await f.db.sessionItems.add({ id: 'bench', sessionId: 'session', trackId: 'bench', orderIndex: 1, createdAt: 1 });
    await f.repo.setOccurrenceTrainingIntent('bench', f.ordinary);
    await f.repo.addTrainingIntentSet({ id: 'bench', sessionId: 'session', trackId: 'bench', setType: 'working', weight: 135, reps: 12, createdAt: 1, completedAt: f.now }, 'bench');
    const before = await f.records(), original = f.db.trackPrs.put.bind(f.db.trackPrs); let calls = 0, error = '';
    f.db.trackPrs.put = (...args: any[]) => { if (++calls === 2) throw new Error('Synthetic PR persistence failure'); return original(...args); };
    try { await f.prs.computeAndStorePRsForSession('session', { isolatedStructuredAwards: true }); } catch (e) { error = (e as Error).message; } finally { f.db.trackPrs.put = original; }
    const atomic = before === await f.records(); let relatedError = '';
    try { await f.db.transaction('rw', f.db.tables, async () => {
      await f.db.sessions.update('session', { endedAt: f.now + 1 });
      await f.prs.computeAndStorePRsForSession('session', { isolatedStructuredAwards: true });
      await f.db.sets.add(await f.db.sets.get('session')); // duplicate key: related write fails
    }); } catch (e) { relatedError = (e as Error).name; }
    return { error, atomic, relatedError, relatedAtomic: before === await f.records(), prs: await f.db.trackPrs.toArray() };
  });
  fs.writeFileSync(`${DIR}/transaction-${info.project.name}.json`, JSON.stringify(r, null, 2));
  expect(r.error).toContain('Synthetic'); expect(r.atomic && r.relatedAtomic).toBe(true); expect(r.relatedError).toBeTruthy(); expect(r.prs).toEqual([]);
});

test('unresolved PR source, open session, reassignment and cross-track source mismatches cannot silently award', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('candidate', f.ordinary);
    await f.db.trackPrs.put({ trackId: 'track', updatedAt: 1, bestWeightValue: 100, bestWeightReps: 10 });
    const unresolved = await f.prs.previewPRsForSession('candidate');
    // Compatibility is metric-specific: unresolved load does not suppress an
    // unrelated new volume/e1RM metric whose prior record is absent.
    const hits = await f.prs.computeAndStorePRsForSession('candidate', { isolatedStructuredAwards: true });
    const preservedLoad = (await f.db.trackPrs.get('track')).bestWeightValue;
    await f.db.trackPrs.clear(); await f.db.sessions.update('candidate', { endedAt: undefined });
    const open = await f.prs.computeAndStorePRsForSession('candidate', { isolatedStructuredAwards: true });
    await f.db.sessions.update('candidate', { endedAt: f.now });
    await f.db.exercises.add({ id: 'other', name: 'Other Exercise', normalizedName: 'other exercise', equipmentTags: [], createdAt: 1 });
    await f.db.tracks.update('track', { exerciseId: 'other' }); // isolated unsupported raw mutation
    const reassigned = await f.prs.previewPRsForSession('candidate');
    await f.db.tracks.update('track', { exerciseId: 'rdl' });
    await f.db.trackPrs.put({ trackId: 'track', updatedAt: 1, bestWeightValue: 100, bestWeightReps: 10, bestWeightAt: f.now, bestWeightSessionId: 'wrong-track-source' });
    const crossTrack = await f.prs.previewPRsForSession('candidate');
    return { unresolved, hits, preservedLoad, open, reassigned, crossTrack };
  });
  expect(r.unresolved.comparisons.find(c => c.metric === 'weight')?.reasons).toContain('pr_source_not_resolvable');
  expect(r.hits[0].hits).toEqual(['volume', 'e1rm']); expect(r.preservedLoad).toBe(100); expect(r.open).toEqual([]);
  expect(r.reassigned.candidates[0].eligible).toBe(false); expect(r.reassigned.hits).toEqual([]);
  expect(r.crossTrack.comparisons.find(c => c.metric === 'weight')?.compatible).toBe(false);
  fs.writeFileSync(`${DIR}/source-integrity-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('legacy awards in a mixed session are not suppressed by structured exclusions and restored PR records are untouched', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__pr;
    await f.add('mixed', f.technique, { weight: 999 });
    await f.db.exercises.add({ id: 'bench', name: 'Bench Press', normalizedName: 'bench press', equipmentTags: [], createdAt: 1 });
    await f.db.tracks.add({ id: 'bench', exerciseId: 'bench', displayName: 'Bench Press', trackType: 'strength', trackingMode: 'weightedReps', createdAt: 1 });
    await f.db.sets.add({ id: 'legacy', sessionId: 'mixed', trackId: 'bench', setType: 'working', weight: 135, reps: 12, createdAt: 1 });
    const hits = await f.prs.computeAndStorePRsForSession('mixed'), before = await f.records();
    const tables = Object.fromEntries(await Promise.all(f.db.tables.map(async t => [t.name, await t.toArray()])));
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    await restoreDbFromJsonText(JSON.stringify({ meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: new Date(f.now).toISOString(), dbName: f.db.name, tableNames: f.db.tables.map(t => t.name) }, tables }));
    const restored = JSON.parse(await f.records());
    const tableComparisons = Object.keys(tables).filter(name => name !== 'appLogs').map(name => ({ name, equal: JSON.stringify(tables[name]) === JSON.stringify(restored[name]) }));
    const addedLogs = restored.appLogs.filter(row => !tables.appLogs.some(before => before.id === row.id));
    return { hits, tableComparisons, addedLogs, prs: await f.db.trackPrs.toArray(), preview: await f.prs.previewPRsForSession('mixed') };
  });
  expect(r.hits.map(h => h.trackId)).toEqual(['bench']); expect(r.prs).toHaveLength(1); expect(r.tableComparisons.every(t => t.equal)).toBe(true); expect(r.addedLogs).toHaveLength(1); expect(r.addedLogs[0].type).toBe('restore');
  fs.writeFileSync(`${DIR}/mixed-legacy-restore-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('structured Gym completion evaluates ordinary candidates but awards remain inactive; synthetic isolated awards render accurately', async ({ page }, info) => {
  await page.evaluate(async () => {
    const f = (window as any).__pr; await f.add('gym', f.ordinary, { createdAt: f.now - 1800000, completedAt: f.now - 1800000 }); await f.db.sessions.update('gym', { startedAt: f.now - 3600000, endedAt: undefined });
  });
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/gym/gym'); await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page).toHaveURL(/\/complete\/gym/);
  await expect(page.getByRole('heading', { name: 'PRs (quiet)' })).toHaveCount(0);
  await page.screenshot({ path: `${DIR}/gym-non-awarding-${info.project.name}.png`, fullPage: true });
  const r = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); const { computeAndStorePRsForSession } = await import('/src/prs.ts');
    const before = await db.trackPrs.toArray();
    const finalizer = await (await import('/src/finalizeSession.ts')).finalizeGymSessionWrites('gym');
    const hits = await computeAndStorePRsForSession('gym', { isolatedStructuredAwards: true });
    // Explicit isolated UI fixture only; normal finalization remains non-awarding.
    await db.sessions.update('gym', { prsJson: JSON.stringify(hits) });
    return { before, hits, finalizer, records: await db.trackPrs.toArray() };
  });
  expect(r.before).toEqual([]); expect(r.hits).toHaveLength(1);
  expect(r.finalizer.prEvaluation?.candidates[0].eligible).toBe(true); expect(r.finalizer.prHits).toEqual([]);
  await expect(page.getByRole('heading', { name: 'PRs (quiet)' })).toBeVisible();
  await page.screenshot({ path: `${DIR}/isolated-award-${info.project.name}.png`, fullPage: true });
  fs.writeFileSync(`${DIR}/ui-award-${info.project.name}.json`, JSON.stringify(r, null, 2));
});
