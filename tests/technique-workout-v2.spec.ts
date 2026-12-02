import { test, expect } from '@playwright/test';

const header = 'IF Workout\nFormat Version: 2\nSession: Lower B\nDate: 2026-12-04\nStart: 08:00\nEnd: 09:15\n';
test.beforeEach(async ({ page }) => {
  await page.route('**/__intent-import', r => r.fulfill({ contentType: 'text/html', body: '<html>Isolated V2 import</html>' }));
  await page.goto('/__intent-import');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const v2 = await import('/src/domain/import/ifWorkoutV2.ts');
    const storage = await import('/src/domain/sets/persistedTrainingIntent.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
    for (const [id, name] of [['rdl', 'Romanian Deadlift'], ['trap', 'Trap Bar Deadlift'], ['curl', 'Biceps Curl'], ['single', 'Single-Leg RDL'], ['bw', 'Pull Up']]) {
      await db.exercises.add({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1 });
      await db.tracks.add({ id: `${id}-track`, exerciseId: id, displayName: name, trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 3, repMin: 8, repMax: 12, restSecondsDefault: 90, weightJumpDefault: 5, createdAt: 1 });
    }
    const all = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const bindings = (ids = ['rdl']) => ids.map((exerciseId, exerciseIndex) => ({ exerciseIndex, exerciseId, trackId: `${exerciseId}-track` }));
    const effective = async () => {
      const sets = await db.sets.orderBy('createdAt').toArray();
      return Promise.all(sets.map(async s => {
        const item = await db.sessionItems.get(s.trainingIntent!.occurrenceId);
        const track = await db.tracks.get(s.trackId);
        return storage.resolveStoredTrainingIntent(s, item!, track!, storage.canonicalTrainingExerciseId(track!, await db.exercises.toArray()));
      }));
    };
    (window as any).__v2 = { db, v2, all, bindings, effective, rejected: async (fn: () => unknown) => { try { await fn(); return ''; } catch (e) { return (e as Error).message; } } };
  });
});

for (const [name, body, objectives, exposures] of [
  ['ordinary', 'work 135x12 @3', ['ordinary'], ['productive']],
  ['technique inheritance', 'Objective: Technique\nwarmup 45x10\nwork 115x12 @3\nwork 125x12 @2\nwork 125x12 @2', Array(4).fill('technique_development'), Array(4).fill('productive')],
  ['practice and legacy prefix', 'practice 45x10\ntechnique 95x10 @2', Array(2).fill('technique_development'), Array(2).fill('practice')],
  ['mixed prospective', 'Objective: Ordinary\nwork 135x12 @3\nwork 135x10 @2\nObjective: Technique\nwork 115x12 @3\nwork 115x12 @2', ['ordinary', 'ordinary', 'technique_development', 'technique_development'], Array(4).fill('productive')],
  ['one-set override', 'Objective: Technique\nwork 125x12 ; Intent: {"objective":"ordinary"}\nwork 125x12\nwork 45x10 ; Intent: {"exposure":"practice"}', ['ordinary', 'technique_development', 'technique_development'], ['productive', 'productive', 'practice']],
  ['drop failure and controls', 'drop 95x10\nfailure 95x8\ncorrective 45x10\nmobility BWx10\nconditioning BWx10\ntest 95x10', Array(6).fill('ordinary'), ['productive', 'productive', 'control', 'control', 'conditioning', 'test']],
] as const) {
  test(`V2 ${name} parse-preview-persist snapshot`, async ({ page }) => {
    const result = await page.evaluate(async text => {
      const f = (window as any).__v2, bindings = f.bindings();
      const preview = await f.v2.previewIfWorkoutV2(text, bindings);
      const imported = await f.v2.importIfWorkoutV2ForIsolatedTest(text, bindings, { isolatedTest: true });
      return { preview: preview.occurrences[0].observations.map((o: any) => o.resolution), effective: await f.effective(), imported, rows: await f.db.sets.orderBy('createdAt').toArray(), tracks: await f.db.tracks.toArray(), sessions: await f.db.sessions.toArray(), prs: await f.db.trackPrs.toArray() };
    }, header + 'Romanian Deadlift\n' + body);
    expect(result.effective.map(r => r.objective)).toEqual(objectives);
    expect(result.effective.map(r => r.exposure)).toEqual(exposures);
    expect(result.effective).toEqual(result.preview);
    expect(result.rows.every(r => r.trainingIntent?.snapshot?.operation === 'completion')).toBe(true);
    expect(result.imported.prsComputed).toBe(true);
    const awarding = ['ordinary', 'mixed prospective', 'one-set override'].includes(name);
    expect(result.prs).toHaveLength(awarding ? 1 : 0);
    expect(result.imported.prEvaluation.hits).toHaveLength(awarding ? 1 : 0);
    expect(JSON.parse(result.sessions[0].prsJson!)).toEqual(result.imported.prEvaluation.hits);
    expect(result.tracks.every(t => t.trackType === 'hypertrophy' && !('trainingIntent' in t))).toBe(true);
  });
}

test('multiple independent identities, raw observations and optional RIR', async ({ page }) => {
  const text = header + 'Trap Bar Deadlift\nObjective: Technique\nwork 185x10 | Objective: Ordinary is human prose  \nBiceps Curl\nwork 25x12\nSingle-Leg RDL\nObjective: Technique\nwork 45x10\nPull Up\nwork BWx6\nSession Notes:\n- Technique practice describes a thought, not a directive.\nObjective: Technique\nFormat Version: 99';
  const result = await page.evaluate(async text => {
    const f = (window as any).__v2;
    await f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(['trap','curl','single','bw']), { isolatedTest: true });
    return { effective: await f.effective(), tables: await f.all() };
  }, text);
  expect(result.effective.map(r => r.objective)).toEqual(['technique_development','ordinary','technique_development','ordinary']);
  expect(result.tables.sets.find((s: any) => s.trackId === 'trap-track').notes).toBe('Objective: Ordinary is human prose  ');
  expect(result.tables.sessions[0].notes).toContain('Objective: Technique');
  expect(result.tables.sessions[0].notes).toContain('Format Version: 99');
  expect(result.tables.sets.every((s: any) => s.rir === undefined)).toBe(true);
});

for (const body of [
  'Objective: Magic\nwork 95x10', 'Exposure: magical\nwork 95x10', 'Objective Technique\nwork 95x10',
  'work 95x10 ; Intent: {"bad":true}', 'practice 95x10 ; Intent: {"exposure":"productive"}',
  'work 95x10 ; Intent: broken', 'Execution: {"kind":"cohort","exerciseId":"trap","cohortId":"A"}\nwork 95x10',
  'planned 95x10', 'work 95x10 ; Intent: {"objective":null}', 'Training Goal: Technique\nwork 95x10',
]) test(`invalid new metadata is atomic: ${body.split('\n')[0]}`, async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__v2, before = JSON.stringify(await f.all());
    const error = await f.rejected(() => f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: true }));
    return { error, unchanged: before === JSON.stringify(await f.all()) };
  }, header + 'Romanian Deadlift\n' + body);
  expect(result.error).toContain('Line'); expect(result.unchanged).toBe(true);
});

test('invalid placement, versions and explicit canonical bindings', async ({ page }) => {
  const result = await page.evaluate(async header => {
    const f = (window as any).__v2;
    const text = header + 'Romanian Deadlift\nwork 95x10';
    return {
      placement: await f.rejected(() => f.v2.parseIfWorkoutV2(header + 'Objective: Technique\nRomanian Deadlift\nwork 95x10')),
      versions: await Promise.all(['1','3',''].map(v => f.rejected(() => f.v2.parseIfWorkoutV2(text.replace('Version: 2', `Version: ${v}`))))),
      binding: await f.rejected(() => f.v2.previewIfWorkoutV2(text, [{ exerciseIndex: 0, exerciseId: 'trap', trackId: 'rdl-track' }])),
      missing: await f.rejected(() => f.v2.previewIfWorkoutV2(text, [])),
      gate: await f.rejected(() => f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: false })),
    };
  }, header);
  expect(Object.values(result).flat().every(Boolean)).toBe(true);
});

test('cohorts are explicit exercise-scoped references; no automatic generation', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__v2;
    await f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: true });
    return f.effective();
  }, header + 'Romanian Deadlift\nObjective: Technique\nwork 95x10\nExecution: {"kind":"cohort","exerciseId":"rdl","cohortId":"explicit-A"}\nwork 115x10\nwork 125x10 ; Intent: {"executionStandard":{"kind":"unknown"}}\nwork 125x10');
  expect(result.map(r => r.executionStandard)).toEqual([{kind:'unknown'},{kind:'cohort',exerciseId:'rdl',cohortId:'explicit-A'},{kind:'unknown'},{kind:'cohort',exerciseId:'rdl',cohortId:'explicit-A'}]);
});

test('non-strength tracks require explicit compatible exposure; initial directives are prospective defaults', async ({ page }) => {
  const result = await page.evaluate(async header => {
    const f = (window as any).__v2;
    await f.db.tracks.update('rdl-track', { trackType: 'corrective' });
    const before = JSON.stringify(await f.all());
    const conflict = await f.rejected(() => f.v2.importIfWorkoutV2ForIsolatedTest(header + 'Romanian Deadlift\nObjective: Technique\nwork 95x10', f.bindings(), { isolatedTest: true }));
    const unchanged = before === JSON.stringify(await f.all());
    await f.v2.importIfWorkoutV2ForIsolatedTest(header + 'Romanian Deadlift\nObjective: Technique\nExposure: control\ncorrective 45x10', f.bindings(), { isolatedTest: true });
    return { conflict, unchanged, effective: await f.effective() };
  }, header);
  expect(result.conflict).toContain('track_exposure_conflict');
  expect(result.unchanged).toBe(true);
  expect(result.effective[0].exposure).toBe('control');
});

test('duplicate protection and failure after writes roll back all records and PRs', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__v2;
    const before = JSON.stringify(await f.all());
    const original = f.db.sets.add.bind(f.db.sets);
    let calls = 0;
    f.db.sets.add = (...args: any[]) => { if (++calls === 2) throw new Error('Synthetic storage failure'); return original(...args); };
    const failure = await f.rejected(() => f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: true }));
    f.db.sets.add = original;
    const rollback = before === JSON.stringify(await f.all());
    await f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: true });
    const after = JSON.stringify(await f.all());
    const duplicate = await f.rejected(() => f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: true }));
    return { failure, rollback, duplicate, duplicateUnchanged: after === JSON.stringify(await f.all()) };
  }, header + 'Romanian Deadlift\nObjective: Technique\nwork 95x10\nwork 115x10');
  expect(result.failure).toContain('Synthetic'); expect(result.rollback).toBe(true);
  expect(result.duplicate).toContain('Duplicate'); expect(result.duplicateUnchanged).toBe(true);
});

test('public parsers explicitly reject V2 and preserve V1 unspecified metadata', async ({ page }) => {
  const result = await page.evaluate(async header => {
    const f = (window as any).__v2;
    const refresh = await import('/@react-refresh');
    refresh.default.injectIntoGlobalHook(window);
    Object.assign(window, { $RefreshReg$: () => {}, $RefreshSig$: () => (type: unknown) => type, __vite_plugin_react_preamble_installed__: true });
    const paste = await import('/src/pages/PasteWorkoutPage.tsx');
    const journal = await import('/src/importers/importSession.ts');
    const v2 = header + 'Romanian Deadlift\nObjective: Technique\nwork 95x10';
    const v1 = header.replace('Version: 2','Version: 1') + 'Romanian Deadlift\nwork 135x12 @3\ntechnique 95x10 @2';
    const before = JSON.stringify(await f.all());
    const objectErrors = [];
    for (const args of [
      { dateISO: '2026-12-04', formatVersion: 2, sets: [] },
      { dateISO: '2026-12-04', sets: [{ exerciseName: 'Never create me', setType: 'working', weight: 95, reps: 10, trainingIntent: { contractVersion: '1.0.0' } }] },
    ]) objectErrors.push(await f.rejected(() => journal.importSessionFromJournal(args as any)));
    return { pasteError: await f.rejected(() => paste.parseWorkoutText(v2)), journalError: await f.rejected(() => journal.parseIfJournalText(v2)), paste: paste.parseWorkoutText(v1), journal: journal.parseIfJournalText(v1), objectErrors, unchanged: before === JSON.stringify(await f.all()) };
  }, header);
  expect(result.pasteError).toContain('Unsupported Format Version');
  expect(result.journalError).toContain('Unsupported Format Version');
  expect(JSON.stringify([result.paste,result.journal])).not.toContain('trainingIntent');
  expect(JSON.stringify(result.paste)).toContain('technique');
  expect(result.objectErrors.every(e => e.includes('unsupported'))).toBe(true);
  expect(result.unchanged).toBe(true);
});

test('imported snapshots, raw notes and measurements survive backup restore', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__v2;
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    await f.v2.importIfWorkoutV2ForIsolatedTest(text, f.bindings(), { isolatedTest: true });
    const before = await f.all(), effective = await f.effective();
    const backup = { meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: '2026-12-04T15:00:00Z', dbName: f.db.name, tableNames: f.db.tables.map((t: any) => t.name) }, tables: before };
    await restoreDbFromJsonText(JSON.stringify(backup));
    const after = await f.all();
    // Restore's existing diagnostic logging is not a performed training record.
    delete before.appLogs; delete after.appLogs;
    return { equal: JSON.stringify(before) === JSON.stringify(after), effectiveEqual: JSON.stringify(effective) === JSON.stringify(await f.effective()) };
  }, header + 'Romanian Deadlift\nwork 135x12 @3 | original observation\nObjective: Technique\nwork 125x12 @2\npractice 45x10');
  expect(result).toEqual({ equal: true, effectiveEqual: true });
});
