import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const NOW = Date.parse('2026-11-27T13:51:00Z');
const DIR = process.env.IRONFORGE_REVIEW_DIRECTORY ?? 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7d44-review';
test.beforeEach(async ({ page }) => {
  fs.mkdirSync(DIR, { recursive: true });
  await page.route('**/__operational-pr', route => route.fulfill({ contentType: 'text/html', body: '<html>Operational PR fixture</html>' }));
  await page.goto('/__operational-pr');
  await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    const { finalizeGymSessionWrites: finish } = await import('/src/finalizeSession.ts');
    const v2 = await import('/src/domain/import/ifWorkoutV2.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
    Date.now = () => now;
    const ordinary = { objective: 'ordinary', exposure: 'productive', executionStandard: { kind: 'unknown' } };
    for (const id of ['bench', 'squat']) {
      await db.exercises.add({ id, name: id, normalizedName: id, equipmentTags: [], createdAt: 1 });
      await db.tracks.add({ id, exerciseId: id, displayName: id, trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 8, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
    }
    await db.templates.add({ id: 'template', name: 'Operational', createdAt: 1 });
    const gym = async (pending = false) => {
      await db.sessions.add({ id: 'gym', templateId: 'template', templateName: 'Operational', startedAt: now - 3600000 });
      for (const [i, id] of ['bench', 'squat'].entries()) {
        await db.sessionItems.add({ id, sessionId: 'gym', trackId: id, orderIndex: i, createdAt: 1 });
        await repo.setOccurrenceTrainingIntent(id, ordinary);
        await repo.addTrainingIntentSet({ id, sessionId: 'gym', trackId: id, setType: 'working', createdAt: now - 1800000 + i, ...(pending ? {} : { weight: 135, reps: 12, rir: 2, completedAt: now - 1800000 + i }) }, id);
      }
    };
    const text = 'IF Workout\nFormat Version: 2\nSession: Operational\nDate: 2026-11-27\nStart: 08:00\nEnd: 08:45\nbench\nwork 135x12 @2\nsquat\nwork 135x12 @2';
    const bindings = ['bench', 'squat'].map((exerciseId, exerciseIndex) => ({ exerciseId, exerciseIndex, trackId: exerciseId }));
    const commit = (input = text, bound = bindings) => v2.importIfWorkoutV2ForIsolatedTest(input, bound, { isolatedTest: true });
    const records = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    (window as any).__op = { db, repo, finish, v2, ordinary, gym, text, bindings, commit, records };
  }, NOW);
});

test('normal Gym keypad recording completes and presents only committed ordinary awards', async ({ page }, info) => {
  await page.evaluate(async () => {
    const f = (window as any).__op; await f.gym(true);
    await f.db.sets.delete('squat'); await f.db.sessionItems.delete('squat');
    await f.db.sessions.add({ id: 'baseline', startedAt: 1, endedAt: 100 });
    await f.db.sets.add({ id: 'source', sessionId: 'baseline', trackId: 'bench', setType: 'working', weight: 100, reps: 10, createdAt: 10 });
    await (await import('/src/prs.ts')).computeAndStorePRsForSession('baseline');
  });
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/gym/gym');
  // Use the supported keypad; the older read-only-input fill test is Q.2 debt.
  for (const [name, value] of [['weight', '135'], ['reps', '12'], ['rir', '2']]) {
    await page.getByRole('textbox', { name, exact: true }).first().click();
    const pad = page.getByTestId('numeric-pad');
    await expect(pad).toBeVisible();
    for (const key of value) await pad.getByRole('button', { name: key, exact: true }).click();
    await page.getByTestId('gym-weight-accessory-dismiss').click();
  }
  await page.getByLabel('Complete set', { exact: true }).first().click({ force: true });
  await expect.poll(() => page.evaluate(async () => (await (await import('/src/db.ts')).db.sets.get('bench'))?.completedAt)).toBeTruthy();
  await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page).toHaveURL(/\/complete\/gym/);
  await expect(page.getByRole('heading', { name: 'Committed PR awards' })).toBeVisible();
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); return { prs: await db.trackPrs.toArray(), session: await db.sessions.get('gym'), sets: await db.sets.toArray() };
  });
  expect(result.prs).toHaveLength(1);
  expect(result.prs[0]).toMatchObject({ trackId: 'bench', bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: 'gym', bestWeightAt: NOW - 1800000 });
  expect(result.sets.find(s => s.id === 'bench')).toMatchObject({ weight: 135, reps: 12, rir: 2, trainingIntent: { snapshot: { operation: 'completion' } } });
  expect(JSON.parse(result.session!.prsJson!)[0].hits).toEqual(['volume', 'weight', 'e1rm']);
  await page.screenshot({ path: `${DIR}/normal-gym-award-${info.project.name}.png`, fullPage: true });
  fs.writeFileSync(`${DIR}/normal-gym-award-${info.project.name}.json`, JSON.stringify(result, null, 2));
});

test('normal V2 commit awards, duplicate refusal, equal observations and literal restore', async ({ page }, info) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__op;
    const beforePreview = await f.records(); await f.v2.previewIfWorkoutV2(f.text, f.bindings);
    const previewUnchanged = JSON.stringify(beforePreview) === JSON.stringify(await f.records());
    const imported = await f.commit(), committed = await f.records();
    let duplicate = ''; try { await f.commit(); } catch (e) { duplicate = (e as Error).message; }
    const duplicateUnchanged = JSON.stringify(committed) === JSON.stringify(await f.records());
    const equal = await f.commit(f.text.replace('Session: Operational', 'Session: Equal'));
    const unchangedRecords = JSON.stringify(committed.trackPrs) === JSON.stringify(await f.db.trackPrs.toArray());
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    const tables = await f.records();
    await restoreDbFromJsonText(JSON.stringify({ meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: new Date().toISOString(), dbName: f.db.name, tableNames: f.db.tables.map((t: any) => t.name) }, tables }));
    const restored = await f.records();
    return { imported, committed, previewUnchanged, duplicate, duplicateUnchanged, equal, unchangedRecords,
      restoreEqual: Object.keys(tables).filter(k => k !== 'appLogs').every(k => JSON.stringify(tables[k]) === JSON.stringify(restored[k])),
      restoreLogs: restored.appLogs.filter((r: any) => !tables.appLogs.some((s: any) => r.id === s.id)) };
  });
  expect(result.previewUnchanged && result.duplicateUnchanged && result.unchangedRecords && result.restoreEqual).toBe(true);
  expect(result.duplicate).toContain('Duplicate'); expect(result.restoreLogs).toHaveLength(1); expect(result.restoreLogs[0].type).toBe('restore');
  expect(result.imported.prsComputed).toBe(true); expect(result.imported.prEvaluation.hits).toHaveLength(2);
  expect(result.equal.prsComputed).toBe(true); expect(result.equal.prEvaluation.candidates.every(c => c.eligible)).toBe(true); expect(result.equal.prEvaluation.hits).toEqual([]);
  for (const pr of result.committed.trackPrs) expect(pr).toMatchObject({ bestWeightValue: 135, bestVolumeValue: 1620, bestE1RMValue: 189, bestWeightSessionId: result.imported.sessionId });
  const session = result.committed.sessions.find(s => s.id === result.imported.sessionId);
  expect(JSON.parse(session.prsJson)).toEqual(result.imported.prEvaluation.hits);
  await page.goto(`/complete/${result.imported.sessionId}`);
  await expect(page.getByRole('heading', { name: 'Committed PR awards' })).toBeVisible();
  await page.screenshot({ path: `${DIR}/normal-v2-award-${info.project.name}.png`, fullPage: true });
  fs.writeFileSync(`${DIR}/normal-v2-award-${info.project.name}.json`, JSON.stringify(result, null, 2));
});

for (const workflow of ['gym', 'import']) test(`${workflow} failures roll back complete DB state and permit retry`, async ({ page }, info) => {
  const results = await page.evaluate(async workflow => {
    const f = (window as any).__op, output = [];
    if (workflow === 'gym') await f.gym();
    const before = await f.records();
    const invoke = () => workflow === 'gym' ? f.finish('gym') : f.commit();
    for (const point of ['second-pr', 'prs-json', 'session', 'item', 'set', 'template', 'outer-abort']) {
      if (workflow === 'import' && point === 'template') continue;
      const table = point === 'second-pr' ? f.db.trackPrs : point === 'item' ? f.db.sessionItems : point === 'set' ? f.db.sets : point === 'template' ? f.db.templates : f.db.sessions;
      const method = point === 'second-pr' ? 'put' : workflow === 'import' && ['session', 'item', 'set'].includes(point) ? 'add' : 'update';
      const original = table[method].bind(table); let calls = 0, error = '';
      if (point !== 'outer-abort') table[method] = (...args: any[]) => {
        const fail = point === 'second-pr' ? ++calls === 2 : point === 'prs-json' ? args[1]?.prsJson !== undefined : true;
        if (fail) throw new Error(`Injected ${point}`); return original(...args);
      };
      try {
        await f.db.transaction('rw', f.db.tables, async (tx: any) => {
          await invoke();
          // Gym set/item data was previously committed; model a related write
          // after awards in the caller transaction to prove shared atomicity.
          if (workflow === 'gym' && ['set', 'item'].includes(point)) await table.update(point === 'set' ? 'bench' : 'bench', { createdAt: 999 });
          if (point === 'outer-abort') tx.abort();
        });
      } catch (e) { error = (e as Error).message; }
      finally { table[method] = original; }
      const after = await f.records(); output.push({ point, error, exactRollback: JSON.stringify(before) === JSON.stringify(after), before, after });
    }
    const retry = await invoke(), committed = await f.records();
    return { output, retry, committed };
  }, workflow);
  for (const row of results.output) { expect(row.error, row.point).toBeTruthy(); expect(row.exactRollback, row.point).toBe(true); }
  expect(results.committed.trackPrs).toHaveLength(2);
  fs.writeFileSync(`${DIR}/${workflow}-rollback-${info.project.name}.json`, JSON.stringify(results, null, 2));
});

test('overlapping normal finish and import requests serialize without duplicate evidence', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__op; await f.gym();
    const finishes = await Promise.all([f.finish('gym'), f.finish('gym')]);
    const firstRecords = await f.db.trackPrs.toArray(), firstSession = await f.db.sessions.get('gym');
    const imports = await Promise.allSettled([f.commit(), f.commit()]);
    return { finishes, firstRecords, firstSession, imports, records: await f.db.trackPrs.toArray(), sessions: await f.db.sessions.toArray() };
  });
  expect(r.finishes.map(f => f.prHits.length).sort()).toEqual([0, 2]);
  expect(JSON.parse(r.firstSession.prsJson)).toHaveLength(2); expect(r.imports.map(i => i.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(r.records).toEqual(r.firstRecords); expect(r.sessions).toHaveLength(2);
  fs.writeFileSync(`${DIR}/overlap-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('normal import retains explicit limitation reasons and independent metric awards', async ({ page }, info) => {
  const rows = await page.evaluate(async () => {
    const f = (window as any).__op, rows = [];
    const { computeAndStorePRsForSession } = await import('/src/prs.ts');
    for (const kind of ['first', 'compatible', 'known-first', 'same-known', 'different-known', 'known-unknown', 'unknown-known', 'missing-session', 'missing-set', 'inconsistent-volume', 'cross-track', 'corrected-excluded', 'ambiguous-source', 'assisted', 'duration']) {
      await f.db.transaction('rw', f.db.tables, async () => { for (const t of [f.db.sessions, f.db.sessionItems, f.db.sets, f.db.trackPrs]) await t.clear(); });
      await f.db.exercises.update('bench', { name: kind === 'assisted' ? 'Assisted Pull Up' : 'bench' });
      await f.db.tracks.update('bench', { trackingMode: kind === 'duration' ? 'timeSeconds' : 'weightedReps' });
      const sourceKnown = ['same-known', 'different-known', 'known-unknown'].includes(kind);
      const candidateKnown = ['known-first', 'same-known', 'different-known', 'unknown-known'].includes(kind);
      const cohort = (id: string) => ({ kind: 'cohort', exerciseId: 'bench', cohortId: id });
      if (!['first', 'known-first', 'assisted', 'duration'].includes(kind)) {
        await f.db.sessions.add({ id: 'baseline', startedAt: 1, endedAt: 100 });
        await f.db.sets.add({ id: 'source', sessionId: 'baseline', trackId: 'bench', setType: 'working', weight: 100, reps: 10, createdAt: 10, completedAt: 10 });
        await computeAndStorePRsForSession('baseline');
        if (sourceKnown || ['corrected-excluded', 'ambiguous-source'].includes(kind)) {
          await f.db.sessionItems.add({ id: 'source-item', sessionId: 'baseline', trackId: 'bench', orderIndex: 0, createdAt: 1 });
          // Adopt explicit source classification through the validated correction API.
          await f.repo.setOccurrenceTrainingIntent('source-item', f.ordinary);
          await f.repo.correctCompletedTrainingIntent('source', 'source-item', sourceKnown ? { ...f.ordinary, executionStandard: cohort('A') } : kind === 'corrected-excluded' ? { objective: 'technique_development' } : f.ordinary);
          if (kind === 'ambiguous-source') await f.repo.addTrainingIntentSet({ id: 'ambiguous', sessionId: 'baseline', trackId: 'bench', setType: 'working', weight: 100, reps: 10, createdAt: 10, completedAt: 10 }, 'source-item', { objective: 'technique_development' });
        }
        if (kind === 'missing-session') await f.db.sessions.delete('baseline');
        if (kind === 'missing-set') await f.db.sets.delete('source');
        if (kind === 'cross-track') await f.db.sets.update('source', { trackId: 'squat' });
        if (kind === 'inconsistent-volume') await f.db.trackPrs.update('bench', { bestVolumeValue: 999 });
      }
      const beforePRs = await f.db.trackPrs.toArray();
      const body = `bench\n${candidateKnown ? 'Execution: ' + JSON.stringify(cohort(kind === 'different-known' ? 'B' : 'A')) + '\n' : ''}${kind === 'duration' ? 'work 30s' : 'work 135x12 @2'}`;
      const text = f.text.slice(0, f.text.indexOf('\nbench')) + '\n' + body;
      const result = await f.commit(text, [f.bindings[0]]);
      rows.push({ kind, result, beforePRs, afterPRs: await f.db.trackPrs.toArray(), sets: await f.db.sets.where('sessionId').equals(result.sessionId).toArray() });
    }
    return rows;
  });
  for (const row of rows) {
    expect(row.result.prsComputed).toBe(true); expect(row.sets).toHaveLength(1);
    const evaluation = row.result.prEvaluation;
    if (['first', 'compatible'].includes(row.kind)) expect(evaluation.hits[0].hits).toEqual(['volume', 'weight', 'e1rm']);
    else if (row.kind === 'inconsistent-volume') { expect(evaluation.hits[0].hits).toEqual(['weight', 'e1rm']); expect(row.afterPRs[0].bestVolumeValue).toBe(999); }
    else { expect(evaluation.hits).toEqual([]); expect(row.afterPRs).toEqual(row.beforePRs); }
    if (['known-first', 'same-known', 'different-known', 'unknown-known'].includes(row.kind)) expect(evaluation.comparisons.every(c => c.reasons.includes('track_pr_cannot_preserve_execution_cohort'))).toBe(true);
    if (['missing-session', 'missing-set', 'cross-track', 'inconsistent-volume'].includes(row.kind)) expect(evaluation.comparisons.some(c => c.reasons.includes('pr_source_not_resolvable'))).toBe(true);
    if (['corrected-excluded', 'ambiguous-source'].includes(row.kind)) expect(evaluation.comparisons.every(c => c.reasons.includes('pr_source_requires_historical_reconciliation'))).toBe(true);
    if (row.kind === 'assisted') expect(evaluation.candidates[0].reasons).toContain('assisted_pr_metric_policy_unresolved');
    if (row.kind === 'duration') expect(evaluation.candidates[0].reasons).toContain('existing_pr_track_or_metric_gate');
  }
  fs.writeFileSync(`${DIR}/normal-limitations-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

test('normal workflows preserve independent load volume e1RM comparisons and cap', async ({ page }, info) => {
  const rows = await page.evaluate(async () => {
    const f = (window as any).__op, rows = [];
    const { computeAndStorePRsForSession } = await import('/src/prs.ts');
    for (const [label, weight, reps] of [['load', 160, 1], ['volume', 100, 21], ['e1rm', 145, 10], ['multiple', 200, 12], ['none', 90, 5]] as const) {
      await f.db.sessions.clear(); await f.db.sets.clear(); await f.db.sessionItems.clear(); await f.db.trackPrs.clear();
      await f.db.sessions.add({ id: 'baseline', startedAt: 1, endedAt: 100 });
      for (const [i, [w, r]] of [[100, 20], [150, 1], [140, 8]].entries()) await f.db.sets.add({ id: `source-${i}`, sessionId: 'baseline', trackId: 'bench', setType: 'working', weight: w, reps: r, createdAt: i + 1 });
      await computeAndStorePRsForSession('baseline');
      const text = f.text.slice(0, f.text.indexOf('\nbench')) + `\nbench\nwork ${weight}x${reps} @2`;
      const result = await f.commit(text, [f.bindings[0]]);
      rows.push({ label, result, records: await f.db.trackPrs.toArray() });
    }
    return rows;
  });
  const expected = { load: ['weight'], volume: ['volume'], e1rm: ['e1rm'], multiple: ['volume', 'weight', 'e1rm'], none: [] };
  for (const row of rows) expect(row.result.prEvaluation.hits.flatMap(h => h.hits), row.label).toEqual(expected[row.label]);
  fs.writeFileSync(`${DIR}/independent-metrics-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

for (const kind of ['technique', 'known-cohort', 'missing-source']) test(`normal Gym ${kind} completion displays no ordinary award`, async ({ page }, info) => {
  await page.evaluate(async kind => {
    const f = (window as any).__op; await f.gym();
    for (const id of ['bench', 'squat']) {
      if (kind !== 'missing-source') await f.repo.correctCompletedTrainingIntent(id, id, kind === 'technique'
        ? { objective: 'technique_development' } : { executionStandard: { kind: 'cohort', exerciseId: id, cohortId: 'A' } });
      else await f.db.trackPrs.put({ trackId: id, updatedAt: 1, bestWeightValue: 100, bestWeightReps: 10, bestWeightAt: 1, bestWeightSessionId: 'missing', bestVolumeValue: 1000, bestVolumeWeight: 100, bestVolumeReps: 10, bestVolumeAt: 1, bestVolumeSessionId: 'missing', bestE1RMValue: 100 * (1 + 10 / 30), bestE1RMWeight: 100, bestE1RMReps: 10, bestE1RMAt: 1, bestE1RMSessionId: 'missing' });
    }
  }, kind);
  await page.goto('/gym/gym'); await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page).toHaveURL(/\/complete\/gym/);
  await expect(page.getByRole('heading', { name: 'Committed PR awards' })).toHaveCount(0);
  const r = await page.evaluate(async () => { const { db } = await import('/src/db.ts'); return { session: await db.sessions.get('gym'), records: await db.trackPrs.toArray(), sets: await db.sets.toArray() }; });
  expect(r.sets).toHaveLength(2); expect(JSON.parse(r.session!.prsJson!)).toEqual([]);
  expect(r.records).toHaveLength(kind === 'missing-source' ? 2 : 0);
  await page.screenshot({ path: `${DIR}/gym-${kind}-${info.project.name}.png`, fullPage: true });
  fs.writeFileSync(`${DIR}/gym-${kind}-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('normal mixed Gym completion awards legacy and ordinary while snapshots exclude technique practice warmup', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__op; await f.gym();
    await f.repo.correctCompletedTrainingIntent('squat', 'squat', { objective: 'technique_development' });
    await f.db.sets.update('squat', { weight: 999 });
    await f.repo.addTrainingIntentSet({ id: 'practice', sessionId: 'gym', trackId: 'bench', setType: 'working', weight: 999, reps: 12, rir: 2, createdAt: 3, completedAt: 3 }, 'bench', { exposure: 'practice' });
    await f.repo.addTrainingIntentSet({ id: 'warmup', sessionId: 'gym', trackId: 'bench', setType: 'warmup', weight: 999, reps: 12, createdAt: 4, completedAt: 4 }, 'bench');
    await f.db.tracks.add({ ...await f.db.tracks.get('bench'), id: 'legacy' });
    await f.db.sets.add({ id: 'legacy', sessionId: 'gym', trackId: 'legacy', setType: 'working', weight: 125, reps: 12, createdAt: 5 });
    // Defaults after completion cannot reinterpret the ordinary or technique sets.
    await f.repo.setOccurrenceTrainingIntent('bench', { ...f.ordinary, objective: 'technique_development' });
    await f.repo.setOccurrenceTrainingIntent('squat', f.ordinary);
    const result = await f.finish('gym');
    return { result, records: await f.db.trackPrs.toArray(), sets: await f.db.sets.toArray(), session: await f.db.sessions.get('gym') };
  });
  expect(r.result.prHits.map(h => h.trackId).sort()).toEqual(['bench', 'legacy']);
  expect(r.records.find(p => p.trackId === 'bench')!.bestWeightValue).toBe(135);
  expect(r.result.prEvaluation!.candidates.filter(c => c.eligible).map(c => c.setId).sort()).toEqual(['bench', 'legacy']);
  expect(JSON.parse(r.session.prsJson)).toEqual(r.result.prHits);
  fs.writeFileSync(`${DIR}/mixed-gym-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('failed normal Gym finish stays open without PR presentation and can retry', async ({ page }, info) => {
  await page.evaluate(async () => { await (window as any).__op.gym(); });
  await page.goto('/gym/gym');
  const before = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const records = async () => JSON.stringify(await Promise.all(db.tables.map(t => t.toArray())));
    const original = db.sessions.update.bind(db.sessions);
    (window as any).__restorePRFailure = () => { db.sessions.update = original; };
    db.sessions.update = ((...args: any[]) => {
      if (args[1]?.prsJson !== undefined) throw new Error('Injected session PR evidence failure');
      return (original as any)(...args);
    }) as any;
    return records();
  });
  const dialog = page.waitForEvent('dialog');
  await page.getByRole('button', { name: /Finish Session/i }).last().click();
  const alert = await dialog; expect(alert.message()).toContain('Injected session PR evidence failure'); await alert.accept();
  await expect(page).toHaveURL(/\/gym\/gym/);
  await expect(page.getByRole('heading', { name: 'Committed PR awards' })).toHaveCount(0);
  const result = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts'); (window as any).__restorePRFailure();
    return { after: JSON.stringify(await Promise.all(db.tables.map(t => t.toArray()))), session: await db.sessions.get('gym'), prs: await db.trackPrs.toArray() };
  });
  expect(result.after).toBe(before); expect(result.session?.endedAt).toBeUndefined(); expect(result.prs).toEqual([]);
  await page.getByRole('button', { name: /Finish Session/i }).last().click();
  await expect(page).toHaveURL(/\/complete\/gym/); await expect(page.getByRole('heading', { name: 'Committed PR awards' })).toBeVisible();
  fs.writeFileSync(`${DIR}/failed-ui-retry-${info.project.name}.json`, JSON.stringify({ exactRollback: true, result }, null, 2));
});
