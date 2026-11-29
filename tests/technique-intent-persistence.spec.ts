import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/__intent-storage', r => r.fulfill({ contentType: 'text/html', body: '<html><body>Isolated persistence fixture</body></html>' }));
  await page.goto('/__intent-storage');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const api = await import('/src/domain/sets/trainingIntentRepository.ts');
    const storage = await import('/src/domain/sets/persistedTrainingIntent.ts');
    const contract = await import('/src/domain/sets/techniqueTrainingContract.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
    const names = [['rdl', 'Romanian Deadlift'], ['trap', 'Trap Bar Deadlift'], ['curl', 'Biceps Curl'], ['single', 'Single-Leg RDL'], ['bw', 'Pull Up']];
    for (const [id, name] of names) {
      await db.exercises.add({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1 });
      await db.tracks.add({ id: `${id}-track`, exerciseId: id, displayName: name, trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 3, repMin: 8, repMax: 12, restSecondsDefault: 90, weightJumpDefault: 5, createdAt: 1 });
    }
    await db.sessions.add({ id: 'session', templateName: 'Lower B', startedAt: 1 });
    await db.sessionItems.add({ id: 'occurrence', sessionId: 'session', trackId: 'rdl-track', orderIndex: 0, createdAt: 1 });
    const row = (id: string, extra = {}) => ({ id, sessionId: 'session', trackId: 'rdl-track', createdAt: 1, setType: 'working', weight: 125, reps: 12, rir: 2, ...extra });
    const records = async () => ({ exercises: await db.exercises.toArray(), tracks: await db.tracks.toArray(), sessions: await db.sessions.toArray(), sessionItems: await db.sessionItems.toArray(), sets: await db.sets.toArray() });
    const effective = async (id: string) => {
      const set = await db.sets.get(id); if (!set) throw new Error('Missing fixture set');
      const item = await db.sessionItems.get(set.trainingIntent?.occurrenceId ?? 'occurrence'); if (!item) throw new Error('Missing fixture occurrence');
      const track = await db.tracks.get(set.trackId); if (!track) throw new Error('Missing fixture track');
      return storage.resolveStoredTrainingIntent(set, item, track, storage.canonicalTrainingExerciseId(track, await db.exercises.toArray()));
    };
    const backup = async () => ({ meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: '2026-11-27T13:51:00Z', dbName: db.name, tableNames: db.tables.map(t => t.name) }, tables: Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()]))) });
    (window as any).__intent = { db, api, storage, contract, row, records, effective, backup,
      ordinary: { objective: 'ordinary', exposure: 'productive' }, technique: { objective: 'technique_development', exposure: 'productive' }, practice: { objective: 'technique_development', exposure: 'practice' },
      cohort: (cohortId: string, exerciseId = 'rdl') => ({ kind: 'cohort', exerciseId, cohortId }),
      refused: async (fn: () => Promise<unknown>) => { try { await fn(); return false; } catch { return true; } },
    };
  });
});

for (const kind of ['ordinary', 'technique', 'practice']) {
  test(`${kind}: versioned occurrence ownership and completion snapshot`, async ({ page }) => {
    const result = await page.evaluate(async kind => {
      const f = (window as any).__intent;
      const versionBefore = f.db.verno;
      await f.api.setOccurrenceTrainingIntent('occurrence', f[kind]);
      await f.api.addTrainingIntentSet(f.row('set'), 'occurrence');
      await f.api.completeTrainingIntentSet('set', 'occurrence', 100);
      return { result: await f.effective('set'), set: await f.db.sets.get('set'), occurrence: await f.db.sessionItems.get('occurrence'), versionBefore, versionAfter: f.db.verno, exercises: await f.db.exercises.toArray(), tracks: await f.db.tracks.toArray() };
    }, kind);
    expect(result.result.objective).toBe(kind === 'ordinary' ? 'ordinary' : 'technique_development');
    expect(result.result.exposure).toBe(kind === 'practice' ? 'practice' : 'productive');
    expect(result.set.trainingIntent.snapshot.operation).toBe('completion');
    expect(result.occurrence.trainingIntent.contractVersion).toBe('1.0.0');
    expect(result.versionAfter).toBe(result.versionBefore);
    expect([...result.exercises, ...result.tracks].every(r => r.trainingIntent === undefined)).toBe(true);
  });
}

test('mixed work, dimension overrides, removal and explicit unknown/unspecified', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', { ...f.technique, executionStandard: f.cohort('A') });
    await f.api.addTrainingIntentSet(f.row('set'), 'occurrence', { objective: 'ordinary' });
    const ordinary = await f.effective('set');
    await f.api.setTrainingIntentOverride('set', 'occurrence', { exposure: 'practice', executionStandard: { kind: 'unknown' }, objective: 'unspecified' });
    const practice = await f.effective('set');
    await f.api.setTrainingIntentOverride('set', 'occurrence', undefined);
    const inherited = await f.effective('set');
    await f.api.addTrainingIntentSet(f.row('ordinary', { completedAt: 90 }), 'occurrence', { objective: 'ordinary' });
    await f.api.completeTrainingIntentSet('set', 'occurrence', 100);
    return { ordinary, practice, inherited, completedOrdinary: await f.effective('ordinary'), completedTechnique: await f.effective('set') };
  });
  expect(result.ordinary.provenance.objective).toBe('set_override');
  expect(result.practice).toMatchObject({ objective: 'unspecified', exposure: 'practice', executionStandard: { kind: 'unknown' } });
  expect(result.inherited).toMatchObject({ objective: 'technique_development', exposure: 'productive', executionStandard: { cohortId: 'A' } });
  expect(result.completedOrdinary.objective).toBe('ordinary');
  expect(result.completedTechnique.objective).toBe('technique_development');
});

test('defaults before completion change freely; after completion they preserve earlier context', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', f.ordinary);
    await f.api.addTrainingIntentSet(f.row('early'), 'occurrence');
    await f.api.setOccurrenceTrainingIntent('occurrence', { ...f.technique, executionStandard: f.cohort('A') });
    const pending = await f.effective('early');
    await f.api.completeTrainingIntentSet('early', 'occurrence', 100);
    const before = await f.effective('early');
    await f.api.setOccurrenceTrainingIntent('occurrence', { ...f.ordinary, executionStandard: f.cohort('B') });
    await f.api.addTrainingIntentSet(f.row('late', { completedAt: 101 }), 'occurrence');
    return { pending, before, after: await f.effective('early'), late: await f.effective('late') };
  });
  expect(result.pending.objective).toBe('technique_development');
  expect(result.after).toEqual(result.before);
  expect(result.late).toMatchObject({ objective: 'ordinary', executionStandard: { cohortId: 'B' } });
});

test('adopting new defaults pins completed legacy work without making its intent explicitly ordinary', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.db.sets.add(f.row('legacy', { completedAt: 100 }));
    const before = await f.effective('legacy');
    await f.api.setOccurrenceTrainingIntent('occurrence', f.technique);
    return { before, after: await f.effective('legacy'), row: await f.db.sets.get('legacy') };
  });
  expect(result.after).toEqual(result.before);
  expect(result.after.objective).toBe('unspecified');
  expect(result.row.trainingIntent.snapshot.operation).toBe('preserve_before_defaults_change');
});

test('completed corrections are explicit; load/RIR/notes edits and undo/recompletion retain context', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', f.technique);
    await f.api.addTrainingIntentSet(f.row('set', { completedAt: 100 }), 'occurrence');
    const original = await f.effective('set');
    const refused = await f.refused(() => f.api.setTrainingIntentOverride('set', 'occurrence', { objective: 'ordinary' }));
    await f.api.patchTrainingSetMeasurements('set', { weight: 95, rir: 3, notes: 'technique | new human observation' });
    const afterEdit = await f.effective('set');
    await f.db.sets.update('set', { completedAt: undefined });
    await f.api.setOccurrenceTrainingIntent('occurrence', f.ordinary);
    await f.api.completeTrainingIntentSet('set', 'occurrence', 200);
    const afterUndo = await f.effective('set');
    await f.api.correctCompletedTrainingIntent('set', 'occurrence', { objective: 'ordinary' });
    return { refused, original, afterEdit, afterUndo, corrected: await f.effective('set'), row: await f.db.sets.get('set') };
  });
  expect(result.refused).toBe(true);
  expect(result.afterEdit).toEqual(result.original);
  expect(result.afterUndo).toEqual(result.original);
  expect(result.corrected.objective).toBe('ordinary');
  expect(result.row.trainingIntent.snapshot.operation).toBe('explicit_correction');
  expect(result.row).toMatchObject({ weight: 95, rir: 3, notes: 'technique | new human observation' });
});

test('failed effective validation rolls back default changes and legacy pinning together', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.db.sets.add(f.row('legacy', { completedAt: 100 }));
    const before = JSON.stringify(await f.records());
    const refused = await f.refused(() => f.api.setOccurrenceTrainingIntent('occurrence', { ...f.technique, executionStandard: f.cohort('wrong', 'trap') }));
    return { refused, unchanged: before === JSON.stringify(await f.records()) };
  });
  expect(result).toEqual({ refused: true, unchanged: true });
});

test('incomplete overrides/defaults, wrong scope and non-strength conflicts never partially write', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    const start = JSON.stringify(await f.records());
    const badDefault = await f.refused(() => f.api.setOccurrenceTrainingIntent('occurrence', { objective: 'technique_development' }));
    const defaultRollback = start === JSON.stringify(await f.records());
    await f.api.setOccurrenceTrainingIntent('occurrence', f.ordinary);
    const before = JSON.stringify(await f.records());
    const refused = [];
    for (const override of [{ objective: 'BAD' }, { exposure: 'bad' }, { arbitrary: true }, { executionStandard: f.cohort('A', 'trap') }]) refused.push(await f.refused(() => f.api.addTrainingIntentSet(f.row('bad'), 'occurrence', override)));
    await f.db.tracks.update('rdl-track', { trackType: 'corrective' });
    const controlConflict = await f.refused(() => f.api.addTrainingIntentSet(f.row('control'), 'occurrence'));
    await f.db.tracks.update('rdl-track', { trackType: 'hypertrophy' });
    return { badDefault, defaultRollback, refused, controlConflict, unchanged: before === JSON.stringify(await f.records()) };
  });
  expect(result).toEqual({ badDefault: true, defaultRollback: true, refused: [true, true, true, true], controlConflict: true, unchanged: true });
});

test('identity substitution is rejected; merge is refused atomically; archive retains ownership', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    const { resolveExerciseToCanonicalAlias } = await import('/src/domain/exercises/exerciseResolver.ts');
    await f.api.setOccurrenceTrainingIntent('occurrence', { ...f.ordinary, executionStandard: f.cohort('A') });
    await f.api.addTrainingIntentSet(f.row('set', { completedAt: 100 }), 'occurrence');
    const before = JSON.stringify(await f.records());
    const mergeRefused = await f.refused(() => resolveExerciseToCanonicalAlias({ sourceExerciseId: 'rdl', canonicalExerciseId: 'trap' }));
    const unchanged = before === JSON.stringify(await f.records());
    const graph = await f.records();
    graph.sessionItems[0].trackId = 'trap-track'; graph.sets[0].trackId = 'trap-track';
    let substitutionRefused = false; try { f.storage.assertTrainingIntentRecords(graph); } catch { substitutionRefused = true; }
    await f.db.exercises.update('rdl', { archivedAt: 200 });
    f.storage.assertTrainingIntentRecords(await f.records());
    return { mergeRefused, unchanged, substitutionRefused, archived: (await f.effective('set')).executionStandard };
  });
  expect(result).toMatchObject({ mergeRefused: true, unchanged: true, substitutionRefused: true, archived: { exerciseId: 'rdl', cohortId: 'A' } });
});

test('catalog IDs scope identical cohort strings; accessories/unilateral/bodyweight stay factual', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    const results = [];
    for (const id of ['rdl', 'trap', 'curl', 'single', 'bw']) {
      const occurrenceId = `${id}-occ`;
      await f.db.sessionItems.add({ id: occurrenceId, sessionId: 'session', trackId: `${id}-track`, orderIndex: 1, createdAt: 1 });
      await f.api.setOccurrenceTrainingIntent(occurrenceId, { ...f.technique, executionStandard: f.cohort('same-id', id) });
      await f.api.addTrainingIntentSet(f.row(`${id}-set`, { trackId: `${id}-track`, completedAt: 100, weight: id === 'bw' ? 0 : 95 }), occurrenceId);
      results.push(await f.effective(`${id}-set`));
    }
    return { results, different: f.contract.compareExecutionStandards(results[0].executionStandard, results[1].executionStandard) };
  });
  expect(result.different).toBe('different_exercises');
  expect(result.results.every(r => r.objective === 'technique_development' && r.exposure === 'productive')).toBe(true);
});

test('new-session/template copies omit performed metadata; legacy reads and measurement edits never stamp defaults', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', f.technique);
    await f.api.addTrainingIntentSet(f.row('source', { completedAt: 100 }), 'occurrence');
    await f.db.sessions.add({ id: 'new-session', startedAt: 300 });
    await f.db.sessionItems.add({ ...f.storage.omitPerformedTrainingIntent(await f.db.sessionItems.get('occurrence')), id: 'new-item', sessionId: 'new-session' });
    await f.db.sets.add({ ...f.storage.omitPerformedTrainingIntent(await f.db.sets.get('source')), id: 'new-set', sessionId: 'new-session' });
    await f.db.templates.add({ id: 'template', name: 'Lower', createdAt: 1 });
    await f.db.templateItems.add({ id: 'plan', templateId: 'template', trackId: 'rdl-track', orderIndex: 0, createdAt: 1 });
    const set = await f.db.sets.get('new-set'), item = await f.db.sessionItems.get('new-item'), track = await f.db.tracks.get('rdl-track');
    const before = JSON.stringify([set, item]);
    const resolution = f.storage.resolveStoredTrainingIntent(set, item, track, 'rdl');
    const readUnchanged = before === JSON.stringify([await f.db.sets.get('new-set'), await f.db.sessionItems.get('new-item')]);
    await f.api.patchTrainingSetMeasurements('new-set', { reps: 10, notes: 'ordinary human observation' });
    return { readUnchanged, objective: resolution.objective, set: await f.db.sets.get('new-set'), item, plan: await f.db.templateItems.get('plan'), defaults: [f.storage.newRecordingTrainingDesignation(), f.storage.newRecordingTrainingDesignation('technique_development')] };
  });
  expect(result.readUnchanged).toBe(true);
  expect(result.objective).toBe('unspecified');
  expect([result.set, result.item, result.plan].every(r => r.trainingIntent === undefined)).toBe(true);
  expect(result.defaults).toEqual([{ objective: 'ordinary', exposure: 'productive' }, { objective: 'technique_development', exposure: 'productive' }]);
});

test('duplicate-track ambiguity and missing references require explicit linkage', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.db.sessionItems.add({ id: 'second', sessionId: 'session', trackId: 'rdl-track', orderIndex: 1, createdAt: 1 });
    await f.db.sets.add(f.row('legacy', { completedAt: 100 }));
    const before = JSON.stringify(await f.records());
    const ambiguous = await f.refused(() => f.api.setOccurrenceTrainingIntent('occurrence', f.ordinary));
    const missing = await f.refused(() => f.api.addTrainingIntentSet(f.row('bad'), 'absent'));
    return { ambiguous, missing, unchanged: before === JSON.stringify(await f.records()) };
  });
  expect(result).toEqual({ ambiguous: true, missing: true, unchanged: true });
});

test('backup rejects malformed/version/conflicting metadata before destructive clear', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    await f.api.setOccurrenceTrainingIntent('occurrence', { ...f.ordinary, executionStandard: { kind: 'unknown' } });
    await f.api.addTrainingIntentSet(f.row('set', { completedAt: 100 }), 'occurrence');
    const good = await f.backup(), original = JSON.stringify(await f.backup());
    const bad = [];
    for (const mode of ['version', 'unknown-field', 'wrong-cohort', 'snapshot-override', 'missing-snapshot']) {
      const copy = structuredClone(good);
      const metadata = copy.tables.sets[0].trainingIntent;
      if (mode === 'version') metadata.contractVersion = 'future';
      if (mode === 'unknown-field') metadata.extra = true;
      if (mode === 'wrong-cohort') metadata.snapshot.context.performedExercise.executionStandard = f.cohort('X', 'trap');
      if (mode === 'snapshot-override') metadata.override = { objective: 'technique_development' };
      if (mode === 'missing-snapshot') delete metadata.snapshot;
      bad.push(await f.refused(() => restoreDbFromJsonText(JSON.stringify(copy))));
    }
    return { bad, unchanged: original === JSON.stringify(await f.backup()) };
  });
  expect(result).toEqual({ bad: [true, true, true, true, true], unchanged: true });
});

test('removing defaults preserves completed work and refuses to strand partial pending overrides', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', f.technique);
    await f.api.addTrainingIntentSet(f.row('completed', { completedAt: 100 }), 'occurrence');
    await f.api.addTrainingIntentSet(f.row('pending'), 'occurrence', { objective: 'ordinary' });
    const before = JSON.stringify(await f.records()), completed = await f.effective('completed');
    const refused = await f.refused(() => f.api.setOccurrenceTrainingIntent('occurrence', undefined));
    const rollback = before === JSON.stringify(await f.records());
    await f.api.setTrainingIntentOverride('pending', 'occurrence', undefined);
    await f.api.setOccurrenceTrainingIntent('occurrence', undefined);
    return { refused, rollback, completed, after: await f.effective('completed'), pending: await f.effective('pending') };
  });
  expect(result.refused && result.rollback).toBe(true);
  expect(result.after).toEqual(result.completed);
  expect(result.pending.objective).toBe('unspecified');
});

test('set deletion and session cascade remove nested metadata without registry orphans', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', f.technique);
    await f.api.addTrainingIntentSet(f.row('deleted', { completedAt: 100 }), 'occurrence');
    await f.db.sets.delete('deleted');
    f.storage.assertTrainingIntentRecords(await f.records());
    await f.api.addTrainingIntentSet(f.row('cascade', { completedAt: 100 }), 'occurrence');
    await f.db.transaction('rw', f.db.sessions, f.db.sets, f.db.sessionItems, async () => {
      await f.db.sets.where('sessionId').equals('session').delete();
      await f.db.sessionItems.where('sessionId').equals('session').delete();
      await f.db.sessions.delete('session');
    });
    const records = await f.records(); f.storage.assertTrainingIntentRecords(records);
    return { sets: records.sets.length, items: records.sessionItems.length, sessions: records.sessions.length };
  });
  expect(result).toEqual({ sets: 0, items: 0, sessions: 0 });
});

test('real backup generation and empty/existing restore round-trip new and legacy records losslessly', async ({ page }) => {
  await page.evaluate(async () => {
    const f = (window as any).__intent;
    await f.api.setOccurrenceTrainingIntent('occurrence', { ...f.technique, executionStandard: { kind: 'unknown' } });
    await f.api.addTrainingIntentSet(f.row('set', { completedAt: 100 }), 'occurrence', { objective: 'unspecified' });
    await f.db.sessions.add({ id: 'old-session', startedAt: 1, endedAt: 100 });
    await f.db.sets.add(f.row('legacy', { sessionId: 'old-session', notes: 'technique', completedAt: 100 }));
    await f.db.trackPrs.add({ trackId: 'rdl-track', updatedAt: 1, bestWeightValue: 285 });
  });
  const promise = page.waitForEvent('download');
  await page.evaluate(async () => { const { backupDbToDownload } = await import('/src/dbBackup.ts'); await backupDbToDownload(); });
  const download = await promise, stream = await download.createReadStream(), chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const result = await page.evaluate(async text => {
    const f = (window as any).__intent;
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    const payload = JSON.parse(text);
    await f.db.transaction('rw', f.db.tables, async () => { for (const t of f.db.tables) await t.clear(); });
    await restoreDbFromJsonText(text);
    const empty = await f.records(), prs = await f.db.trackPrs.toArray();
    await f.api.patchTrainingSetMeasurements('set', { weight: 999 });
    await restoreDbFromJsonText(text);
    const existing = await f.records();
    const old = structuredClone(payload);
    for (const s of old.tables.sets) delete s.trainingIntent;
    for (const i of old.tables.sessionItems) delete i.trainingIntent;
    await restoreDbFromJsonText(JSON.stringify(old));
    const legacy = await f.records();
    return { saved: { exercises: payload.tables.exercises, tracks: payload.tables.tracks, sessions: payload.tables.sessions, sessionItems: payload.tables.sessionItems, sets: payload.tables.sets }, empty, existing, legacy, prs, savedPrs: payload.tables.trackPrs, backupVersion: payload.meta.backupVersion };
  }, Buffer.concat(chunks).toString('utf8'));
  expect(result.backupVersion).toBe(2);
  expect(result.empty).toEqual(result.saved);
  expect(result.existing).toEqual(result.saved);
  expect(result.prs).toEqual(result.savedPrs);
  expect([...result.legacy.sets, ...result.legacy.sessionItems].every(r => r.trainingIntent === undefined)).toBe(true);
});
