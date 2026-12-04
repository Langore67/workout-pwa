import { test, expect } from '@playwright/test';
import fs from 'node:fs';
const NOW = Date.parse('2026-11-27T13:51:00Z');
const DIR = process.env.IRONFORGE_REVIEW_DIRECTORY ?? 'C:/Users/jeffa/AppData/Local/Temp/ironforge-i7e1-review';
const HEADER = 'IF Workout\nFormat Version: 2\nSession: E1 Measurement Fixture\nDate: 2026-11-26\nStart: 08:00\nEnd: 09:00\n';
const MIXED = HEADER + `Bench Press
warmup Barx10
work 132.5x12 @2.5 | Kept measured external load.
Pull Up
work BWx8
work BWx10 @2
Weighted Pull Up
work BW+25x8 @2
Assisted Pull Up
work BW-40x8 @3
work -35.5x10
Assisted Dip
work -30x8 @2
Assisted Chin Up
work BW-25x10
Plank
work 1.5min
work 30 sec
Dead Hang
work BWx30s
Loaded Hold
work 50x30s @2
Timed Carry
Objective: Technique
work 45x0.5min
Farmer Carry
work 50x20m
work 55x0.02km
Walk
Exposure: conditioning
conditioning 0.25 miles
Split Squat Left
work 25x10/side @1.5 | Left observation.
Session Notes:
- Human observations remain raw.
Objective: Technique is prose here.`;

test.beforeEach(async ({ page }) => {
  fs.mkdirSync(DIR, { recursive: true });
  await page.route('**/__e1', r => r.fulfill({ contentType: 'text/html', body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>Isolated E1 measurement verification</body></html>' }));
  await page.goto('/__e1');
  await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
    const v2 = await import('/src/domain/import/ifWorkoutV2.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    Date.now = () => now;
    for (const [name, mode, metric, pattern] of [
      ['Bench Press', 'weightedReps', 'reps', 'push'], ['Pull Up', 'repsOnly', 'reps', 'pull'],
      ['Weighted Pull Up', 'weightedReps', 'reps', 'pull'], ['Assisted Pull Up', 'weightedReps', 'reps', 'pull'],
      ['Assisted Dip', 'repsOnly', 'reps', 'push'], ['Assisted Chin Up', 'weightedReps', 'reps', 'pull'],
      ['Plank', 'timeSeconds', 'time', 'hinge'], ['Dead Hang', 'timeSeconds', 'time', 'pull'],
      ['Loaded Hold', 'timeSeconds', 'time', 'hinge'], ['Timed Carry', 'timeSeconds', 'time', 'carry'],
      ['Farmer Carry', 'weightedReps', 'distance', 'carry'], ['Walk', 'repsOnly', 'distance', 'carry'],
      ['Split Squat Left', 'weightedReps', 'reps', 'lunge'], ['Split Squat Right', 'weightedReps', 'reps', 'lunge'],
    ]) {
      const subtype = pattern === 'push' ? name.includes('Dip') ? 'verticalPush' : 'horizontalPush' : pattern === 'pull' ? 'verticalPull' : pattern;
      const taxonomyPattern = subtype === 'horizontalPush' ? 'horizontal_push' : subtype === 'verticalPush' ? 'vertical_push' : subtype === 'verticalPull' ? 'vertical_pull' : pattern;
      await db.exercises.add({ id: name, name, normalizedName: name.toLowerCase(), equipmentTags: [], createdAt: 1, metricMode: metric,
        anchorEligibility: 'primary', anchorSubtypes: [subtype],
        movementPattern: pattern, movementTaxonomy: { taxonomyVersion: '1.1.0', disposition: 'pattern', pattern: taxonomyPattern, exerciseLaterality: /Left|Right/.test(name) ? 'unilateral' : 'bilateral', provenance: 'reviewed_catalog_mapping' } } as any);
      await db.tracks.add({ id: name, exerciseId: name, displayName: name, trackingMode: mode, trackType: name === 'Walk' ? 'conditioning' : 'hypertrophy', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 8, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 } as any);
    }
    await db.bodyMetrics.add({ id: 'body', date: now - 86400000, weight: 200, weightLb: 200 } as any);
    await db.templates.add({ id: 'fixture-template', name: 'Measurement verification', createdAt: 1 });
    const config = await import('/src/config/appConfig.ts'); await config.setCurrentPhase('bulk');
    await config.setStrengthSignalConfig({schemaVersion:2,activeVersion:'v1',strengthSignalV2Config:{phases:{bulk:{horizontalPush:'Bench Press',verticalPush:'Assisted Dip',verticalPull:'Weighted Pull Up',carry:'Farmer Carry'}}}});
    const bindings = (text: string) => v2.parseIfWorkoutV2(text).exercises.map((e, exerciseIndex) => ({ exerciseIndex, exerciseId: e.name, trackId: e.name }));
    const all = async () => Object.fromEntries(await Promise.all(db.tables.map(async t => [t.name, await t.toArray()])));
    const commit = (text: string) => v2.importIfWorkoutV2ForIsolatedTest(text, bindings(text), { isolatedTest: true });
    const preview = (text: string) => v2.previewIfWorkoutV2(text, bindings(text));
    const { readMeasurementAnalyticalEvidence } = await import('/tests/helpers/v2MeasurementAudit.ts');
    const analytical = (sessionId: string) => readMeasurementAnalyticalEvidence(sessionId, now);
    (window as any).__e1 = { db, v2, repo, all, preview, commit, analytical, bindings, now };
  }, NOW);
});

test('complete mixed preview and atomic import preserve exact measurements and literal restore', async ({ page }, info) => {
  const r = await page.evaluate(async text => {
    const f = (window as any).__e1, before = await f.all();
    const preview = await f.preview(text), previewUnchanged = JSON.stringify(before) === JSON.stringify(await f.all());
    const imported = await f.commit(text), analytical = await f.analytical(imported.sessionId), tables = await f.all();
    let duplicate = ''; try { await f.commit(text); } catch (e) { duplicate = (e as Error).message; }
    const afterDuplicate = await f.all(), duplicateUnchanged = JSON.stringify(tables) === JSON.stringify(afterDuplicate);
    const { restoreDbFromJsonText } = await import('/src/dbBackup.ts');
    await restoreDbFromJsonText(JSON.stringify({ meta: { app: 'WorkOut App', backupVersion: 2, exportedAt: new Date(f.now).toISOString(), dbName: f.db.name, tableNames: f.db.tables.map((t: any) => t.name) }, tables }));
    const restored = await f.all();
    return { preview, previewUnchanged, imported, tables, analytical, duplicate, duplicateUnchanged, afterDuplicate, restored,
      restoreExact: Object.keys(tables).filter(k => k !== 'appLogs').every(k => JSON.stringify(tables[k]) === JSON.stringify(restored[k])),
      restoreLogs: restored.appLogs.filter((row: any) => !tables.appLogs.some((prior: any) => prior.id === row.id)), restoredAnalytical: await f.analytical(imported.sessionId) };
  }, MIXED);
  fs.writeFileSync(`${DIR}/mixed-measurements-${info.project.name}.json`, JSON.stringify(r, null, 2));
  expect(r.previewUnchanged && r.duplicateUnchanged && r.restoreExact).toBe(true); expect(r.duplicate).toContain('Duplicate');
  expect(r.restoreLogs).toHaveLength(1); expect(r.restoreLogs[0].type).toBe('restore'); expect(r.restoredAnalytical).toEqual(r.analytical);
  const rows = r.tables.sets.slice().sort((a, b) => a.createdAt - b.createdAt);
  expect(rows).toHaveLength(18);
  expect(rows.map(s => [s.trackId, s.weight ?? null, s.reps ?? null, s.seconds ?? null, s.distance ?? null, s.rir ?? null])).toEqual([
    ['Bench Press',45,10,null,null,null], ['Bench Press',132.5,12,null,null,2.5], ['Pull Up',0,8,null,null,null], ['Pull Up',0,10,null,null,2],
    ['Weighted Pull Up',25,8,null,null,2], ['Assisted Pull Up',-40,8,null,null,3], ['Assisted Pull Up',-35.5,10,null,null,null],
    ['Assisted Dip',-30,8,null,null,2], ['Assisted Chin Up',-25,10,null,null,null], ['Plank',null,null,90,null,null], ['Plank',null,null,30,null,null],
    ['Dead Hang',0,null,30,null,null], ['Loaded Hold',50,null,30,null,2], ['Timed Carry',45,null,30,null,null],
    ['Farmer Carry',50,null,null,20,null], ['Farmer Carry',55,null,null,20,null], ['Walk',null,null,null,402.336,null],
    ['Split Squat Left',25,10,null,null,1.5],
  ]);
  expect(rows.every(s => s.completedAt && s.trainingIntent?.snapshot?.operation === 'completion')).toBe(true);
  expect(rows.filter(s => s.distance !== undefined).every(s => s.distanceUnit === 'm' && s.reps === undefined)).toBe(true);
  expect(r.imported.prEvaluation.hits.map(h => h.trackId).sort()).toEqual(['Bench Press','Split Squat Left','Weighted Pull Up']);
  expect(r.tables.sessions[0].prsJson).toBe(JSON.stringify(r.imported.prEvaluation.hits));
  const selectedCarry = rows.find(s => s.id === r.analytical.anchors.anchors.carry.latestSet.setId)!;
  expect(r.analytical.anchors.anchors.carry.latestSet).toMatchObject({ trackId: 'Farmer Carry', weight: selectedCarry.weight, distance: 20, distanceUnit: 'm', reps: null });
  expect(r.analytical.anchors.anchors.carry.dataPoints).toBe(2);
  expect(r.analytical.anchors.anchors.carry.e1RM).toBeNull();
  expect(r.preview.occurrences.find(o => o.exercise.name === 'Assisted Pull Up')!.observations[0]).toMatchObject({ loadMeaning: 'assistance', assistanceMagnitude: 40, recordComparison: 'not_evaluated_preview_read_only' });
  await page.evaluate(preview => {
    document.body.replaceChildren(); document.body.style.cssText = 'margin:16px;font:15px system-ui;color:#142137;background:#f1f5f9';
    const heading = document.createElement('h1'); heading.textContent = 'Gated V2 measurement preview'; document.body.append(heading);
    const caption = document.createElement('p'); caption.textContent = 'Private read-only verification surface. Existing source records are evaluated for awards only at commit.'; document.body.append(caption);
    for (const occurrence of preview.occurrences) {
      const card = document.createElement('section'); card.style.cssText='background:white;border:1px solid #cbd5e1;padding:12px;margin:12px 0;border-radius:10px;overflow-wrap:anywhere';
      const name = document.createElement('h2'); name.textContent=occurrence.exercise.name; name.style.fontSize='18px';card.append(name);
      for (const row of occurrence.observations) {
        const line = document.createElement('p'); line.textContent = `Line ${row.line}: ${row.rawLine}`; card.append(line);
        const detail = document.createElement('p'); detail.textContent = `${row.measurement.family} [${row.measurement.normalizedUnit}] • ${row.loadMeaning}${row.measurement.loadUnit ? ' ['+row.measurement.loadUnit+']' : ''}${row.assistanceMagnitude !== undefined ? ' (assistance '+row.assistanceMagnitude+' lb)' : ''} • ${JSON.stringify(row.fields)} • track ${row.trackId} (${row.trackingMode}; ${row.metricMode ?? 'unspecified'}) • ${row.resolution.objective}/${row.resolution.exposure} • execution ${JSON.stringify(row.resolution.executionStandard)} • PR: ${row.prCandidate.reasons.join(', ')}`; detail.style.color='#475569';card.append(detail);
      }
      document.body.append(card);
    }
  }, r.preview);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({ path: `${DIR}/mixed-preview-${info.project.name}.png`, fullPage: true });
  await page.screenshot({ path: `${DIR}/mixed-preview-viewport-${info.project.name}.png` });
  fs.writeFileSync(`${DIR}/mixed-measurements-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('each measurement family retains independent intent overrides cohorts and metric exclusions', async ({ page }, info) => {
  const rows = await page.evaluate(async header => {
    const f = (window as any).__e1, rows = [];
    for (const [name, body] of [['Bench Press','132.5x12 @2'], ['Assisted Pull Up','BW-40x8 @2'], ['Plank','30s'], ['Loaded Hold','25x30s'], ['Farmer Carry','50x20m']]) {
      const text = header.replace('E1 Measurement Fixture', name) + `${name}\nwork ${body}\nObjective: Technique\nwork ${body}\npractice ${body}\ncorrective ${body}\nwarmup ${body}\nconditioning ${body}\ntest ${body}\ndrop ${body}\nfailure ${body}\nObjective: Unspecified\nwork ${body}\nwork ${body} ; Intent: {"objective":"ordinary"}\nExecution: {"kind":"cohort","exerciseId":"${name}","cohortId":"A"}\nwork ${body}`;
      const preview = await f.preview(text), imported = await f.commit(text);
      const analytical = await f.analytical(imported.sessionId);
      rows.push({ name, preview, imported, sets: await f.db.sets.where('sessionId').equals(imported.sessionId).sortBy('createdAt'), analytical });
    }
    return rows;
  }, HEADER);
  for (const row of rows) {
    const observations = row.preview.occurrences[0].observations;
    expect(observations.map(o => o.resolution.objective)).toEqual(['ordinary','technique_development','technique_development','technique_development','technique_development','technique_development','technique_development','technique_development','technique_development','unspecified','ordinary','unspecified']);
    expect(observations.map(o => o.resolution.exposure)).toEqual(['productive','productive','practice','control','productive','conditioning','test','productive','productive','productive','productive','productive']);
    expect(row.sets.every(s => s.trainingIntent?.snapshot)).toBe(true);
    expect(observations.every(o => o.measurement.family === observations[0].measurement.family)).toBe(true);
    if (row.name === 'Bench Press') { expect(row.imported.prEvaluation.hits).toHaveLength(1); expect(observations[11].prCompatibility.reasons).toContain('track_pr_cannot_preserve_execution_cohort'); }
    else expect(row.imported.prEvaluation.hits).toEqual([]);
  }
  fs.writeFileSync(`${DIR}/intent-measurement-matrix-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

test('invalid measurements and incompatible bindings fail before any writes with precise lines', async ({ page }, info) => {
  const rows = await page.evaluate(async header => {
    const f = (window as any).__e1, rows = [];
    const invalid = [
      ['Bench Press','work 95x0'], ['Bench Press','work 95x-1'], ['Bench Press','work 95x1.5'], ['Bench Press','work NaNx8'], ['Bench Press','work Infinityx8'],
      ['Bench Press','work -25x8'], ['Bench Press','work 95x8 @-1'], ['Bench Press','work 95x8 @NaN'], ['Bench Press','work 95x8 @2 @3'],
      ['Plank','work 0s'], ['Plank','work -30s'], ['Plank','work 0.001s'], ['Plank','work duration 01:60'], ['Plank','work 30fortnights'],
      ['Farmer Carry','work 50x0m'], ['Farmer Carry','work 50x-1m'], ['Farmer Carry','work 50x20yards'], ['Farmer Carry','work 50x20m 30s'],
      ['Plank','work 95x8'], ['Bench Press','work 30s'], ['Bench Press','work 50x20m'], ['Walk','work BWx10'],
      ['Bench Press','work 95x8 ; Intent: {"objective":"invalid"}'], ['Bench Press','Execution: {"kind":"cohort","exerciseId":"wrong","cohortId":"A"}\nwork 95x8'],
      ['Bench Press','planned 95x8'], ['Bench Press','work 95x8 @2 trailing ambiguous note'],
    ];
    for (const [name, body] of invalid) {
      const text = header + `Bench Press\nwork 95x8\n${name === 'Bench Press' ? '' : name + '\n'}${body}`;
      const before = JSON.stringify(await f.all()); let error = '';
      try { await f.commit(text); } catch (e) { error = (e as Error).message; }
      rows.push({ name, body, error, exactUnchanged: before === JSON.stringify(await f.all()) });
    }
    for (const mode of ['checkbox','breaths','unknown']) {
      await f.db.tracks.update('Bench Press', { trackingMode: mode });
      const before = JSON.stringify(await f.all()); let error = '';
      try { await f.commit(header + 'Bench Press\nwork 95x8'); } catch (e) { error = (e as Error).message; }
      rows.push({ name: mode, body: '', error, exactUnchanged: before === JSON.stringify(await f.all()) });
    }
    return rows;
  }, HEADER);
  for (const row of rows) { expect(row.error, row.body).toContain('Line'); expect(row.exactUnchanged, row.body).toBe(true); }
  fs.writeFileSync(`${DIR}/invalid-measurements-${info.project.name}.json`, JSON.stringify(rows, null, 2));
});

test('mixed measurement transaction failures roll back every table and retry awards once', async ({ page }, info) => {
  const r = await page.evaluate(async text => {
    const f = (window as any).__e1, before = await f.all(), output = [];
    for (const point of ['second-set','second-pr','prs-json','final-abort']) {
      const table = point === 'second-set' ? f.db.sets : point === 'second-pr' ? f.db.trackPrs : f.db.sessions;
      const method = point === 'second-set' ? 'add' : point === 'second-pr' ? 'put' : 'update';
      const original = table[method].bind(table); let calls = 0, error = '';
      if (point !== 'final-abort') table[method] = (...args: any[]) => { if (point === 'prs-json' ? args[1]?.prsJson !== undefined : ++calls === 2) throw new Error('Injected ' + point); return original(...args); };
      try { await f.db.transaction('rw', f.db.tables, async (tx: any) => { await f.commit(text); if (point === 'final-abort') tx.abort(); }); }
      catch (e) { error = (e as Error).message; } finally { table[method] = original; }
      const after = await f.all(); output.push({ point, error, before, after, exactRollback: JSON.stringify(before) === JSON.stringify(after) });
    }
    const retry = await f.commit(text), committed = await f.all();
    return { output, retry, committed };
  }, HEADER + 'Bench Press\nwork 132.5x12 @2\nWeighted Pull Up\nwork BW+25x8\nAssisted Pull Up\nwork BW-40x8\nPlank\nwork 30s\nLoaded Hold\nwork 50x30s\nFarmer Carry\nwork 50x20m');
  for (const row of r.output) { expect(row.error).toBeTruthy(); expect(row.exactRollback, row.point).toBe(true); }
  expect(r.committed.trackPrs).toHaveLength(2); expect(r.committed.sessions).toHaveLength(1);
  fs.writeFileSync(`${DIR}/measurement-rollback-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('supported unit spellings signed loads aliases raw notes and strict combinations use the actual parser', async ({ page }, info) => {
  const r = await page.evaluate(async header => {
    const f = (window as any).__e1, rows = [];
    for (const [name, bodies] of [
      ['Bench Press', ['work Barx12', 'work 0x12 @0', 'work 25.5 x 12 / side @ 2.5', 'work 25x12 ; Intent: {"objective":"ordinary"} | Notes {raw} | still notes.']],
      ['Weighted Pull Up', ['work BW+25.5x8', 'work BW-25.5x8', 'work -25.5x8', 'work BWx8']],
      ['Assisted Pull Up', ['work 25x10 @2','work 0x10']],
      ['Plank', ['work 1s','work 1sec','work 1secs','work 1second','work 1seconds','work 1min','work 1mins','work 1minute','work 1minutes','work 1hr','work 1hrs','work 1hour','work 1hours','work duration 01:30','work duration 01:01:30']],
      ['Loaded Hold', ['work 50x30s','work 50x1.5min','work Barx0.5hr']],
      ['Farmer Carry', ['work 50x1m','work 50x1meter','work 50x1meters','work 50x1km','work 50x1kilometer','work 50x1kilometers','work 50x1mi','work 50x1mile','work 50x1miles','work 1m']],
      ['Plank', ['diagnostic 30s','rehab 30s','mobility 30s','corrective 30s','conditioning duration 01:30','cardio duration 01:30','test 30s','practice 30s','drop 30s','failure 30s']],
    ] as [string, string[]][]) {
      for (const body of bodies) rows.push({ name, body, preview: await f.preview(header + name + '\n' + body) });
    }
    const errors = [];
    for (const body of ['work x12','work 50xx12','work 50x12.0','work 50x12x2','work 50x8 kg','work 50x8s20m','work 50x8 ; Intent: {"objective":"ordinary"} garbage','work ' + '9'.repeat(400) + 'x8']) {
      let error = ''; try { f.v2.parseIfWorkoutV2(header + 'Bench Press\n' + body); } catch (e) { error = (e as Error).message; }
      errors.push({ body, error });
    }
    return { rows, errors };
  }, HEADER);
  expect(r.rows).toHaveLength(48); for (const row of r.errors) expect(row.error).toContain('Line');
  expect(r.rows.find(r => r.body.includes('Notes {raw}'))!.preview.occurrences[0].observations[0].fields.notes).toBe('Notes {raw} | still notes.');
  expect(r.rows.find(r => r.body === 'work 50x1.5min')!.preview.occurrences[0].observations[0].fields).toMatchObject({ weight: 50, seconds: 90 });
  fs.writeFileSync(`${DIR}/syntax-corpus-${info.project.name}.json`, JSON.stringify(r, null, 2));
});

test('actual V1 Paste Workout and V2 import preserve equivalent ordinary measurement and analytical evidence', async ({ page }, info) => {
  const body = `Bench Press
warmup 45x10
work 132.5x12 @2.5 | Bench observation.
Pull Up
work BWx8
Weighted Pull Up
work BW+25x8 @2
Assisted Pull Up
work BW-40x8 @3
Plank
work 30s
Farmer Carry
work 50x20m
Split Squat Left
work 25x10/side @1.5 | Left observation.`;
  const v2Text = HEADER + body;
  const v1Text = (HEADER + body).replace('Format Version: 2', 'Format Version: 1').replaceAll(' | ', ' ');
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/paste-workout');
  await page.getByRole('textbox').first().fill(v1Text); await page.getByRole('button', { name: 'Parse Preview' }).click();
  await page.getByLabel(/Dry run/i).uncheck(); await page.getByRole('button', { name: 'Import Now' }).click();
  await expect(page.getByText(/Imported/i)).toBeVisible();
  const r = await page.evaluate(async ({ text, now }) => {
    const { db } = await import('/src/db.ts');
    const { readMeasurementAnalyticalEvidence } = await import('/tests/helpers/v2MeasurementAudit.ts');
    const v2 = await import('/src/domain/import/ifWorkoutV2.ts');
    const v1Session = (await db.sessions.toArray()).find(s => s.templateName === 'E1 Measurement Fixture')!;
    const v1Sets = await db.sets.where('sessionId').equals(v1Session.id).sortBy('createdAt');
    const v1Records = await db.trackPrs.toArray(), v1 = await readMeasurementAnalyticalEvidence(v1Session.id, now);
    await db.transaction('rw', [db.sessions,db.sessionItems,db.sets,db.trackPrs], async () => { await db.sessions.clear(); await db.sessionItems.clear(); await db.sets.clear(); await db.trackPrs.clear(); });
    const catalogBefore = JSON.stringify([await db.exercises.toArray(), await db.tracks.toArray()]);
    const bindings = v2.parseIfWorkoutV2(text).exercises.map((e, exerciseIndex) => ({ exerciseIndex, exerciseId: e.name, trackId: e.name }));
    const imported = await v2.importIfWorkoutV2ForIsolatedTest(text, bindings, { isolatedTest: true });
    const v2Session = (await db.sessions.get(imported.sessionId))!, v2Sets = await db.sets.where('sessionId').equals(imported.sessionId).sortBy('createdAt');
    const measurement = (s: any) => Object.fromEntries(['trackId','setType','weight','reps','seconds','distance','distanceUnit','rir','notes'].map(k => [k,s[k] ?? null]));
    return { v1Session, v2Session, v1Sets, v2Sets, v1Records, v2Records: await db.trackPrs.toArray(), v1, v2: await readMeasurementAnalyticalEvidence(imported.sessionId, now), imported,
      measurement1: v1Sets.map(measurement), measurement2: v2Sets.map(measurement), catalogUnchanged: catalogBefore === JSON.stringify([await db.exercises.toArray(), await db.tracks.toArray()]) };
  }, { text: v2Text, now: NOW });
  fs.writeFileSync(`${DIR}/v1-v2-semantic-equivalence-${info.project.name}.json`, JSON.stringify(r, null, 2));
  expect(r.measurement2).toEqual(r.measurement1); expect(r.catalogUnchanged).toBe(true);
  expect(r.v2Session).toMatchObject({ templateName: r.v1Session.templateName, startedAt: r.v1Session.startedAt, endedAt: r.v1Session.endedAt });
  const awards = (json: string) => JSON.parse(json).sort((a,b) => a.trackId.localeCompare(b.trackId));
  expect(awards(r.v2Session.prsJson!)).toEqual(awards(r.v1Session.prsJson!));
  const omit = (value: any, keys: string[]): any => Array.isArray(value) ? value.map(v => omit(v, keys)) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)).map(([k,v]) => [k,omit(v,keys)])) : value;
  expect(omit(r.v2.strength, ['intentEvidence'])).toEqual(omit(r.v1.strength, ['intentEvidence']));
  for (let i=0;i<r.v1Sets.length;i++) {
    expect(r.v1Sets[i].createdAt).toBe(r.v1Session.startedAt+1000+i); expect(r.v1Sets[i].completedAt).toBe(r.v1Sets[i].createdAt);
    expect(r.v2Sets[i].createdAt).toBe(r.v2Session.startedAt+i); expect(r.v2Sets[i].completedAt).toBe(r.v2Session.endedAt);
  }
  // Existing workflow timestamps differ; compare evidence for this common window
  // and assert each original timestamp contract explicitly above.
  const events = (data: any) => data.events.events.map(e => [e.canonicalExerciseId,e.kind,e.movementClassification,e.unilateralSide]).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  expect(events(r.v2)).toEqual(events(r.v1));
  const ignoreIntent = ['sessionId','setId','comparisonIdentity','structuredEvidence','comparisonEvidence','limitations','historicalEligibleObservations'];
  expect(omit(r.v2.progression, ignoreIntent)).toEqual(omit(r.v1.progression, ignoreIntent));
  expect(omit(r.v2.goals, ignoreIntent)).toEqual(omit(r.v1.goals, ignoreIntent));
  expect(omit(r.v2.anchors, [...ignoreIntent,'completedAt'])).toEqual(omit(r.v1.anchors, [...ignoreIntent,'completedAt']));
  expect(omit(r.v2.gym, [...ignoreIntent,'referenceContext'])).toEqual(omit(r.v1.gym, [...ignoreIntent,'referenceContext']));
  expect(omit(r.v2Records, ['bestVolumeAt','bestWeightAt','bestE1RMAt','bestVolumeSessionId','bestWeightSessionId','bestE1RMSessionId'])).toEqual(omit(r.v1Records, ['bestVolumeAt','bestWeightAt','bestE1RMAt','bestVolumeSessionId','bestWeightSessionId','bestE1RMSessionId']));
  for (const record of r.v2Records) for (const metric of ['bestVolume','bestWeight','bestE1RM']) {
    const prior=r.v1Records.find(p=>p.trackId===record.trackId)!;
    expect(prior[metric+'At']).toBe(record[metric+'At']+1000);
    expect(prior[metric+'SessionId']).toBe(r.v1Session.id); expect(record[metric+'SessionId']).toBe(r.v2Session.id);
  }
});

test('actual V1 loaded-time loss is documented while V2 preserves the explicit measurement', async ({ page }, info) => {
  await page.addInitScript(now => { Date.now = () => now; }, NOW);
  await page.goto('/paste-workout');
  const text = HEADER.replace('Format Version: 2','Format Version: 1') + 'Loaded Hold\nwork 50x30s\nwork 50x1.5min';
  await page.getByRole('textbox').first().fill(text); await page.getByRole('button', { name: 'Parse Preview' }).click();
  await page.getByLabel(/Dry run/i).uncheck(); await page.getByRole('button', { name: 'Import Now' }).click();
  await expect(page.getByText(/Imported/i)).toBeVisible();
  const r = await page.evaluate(async text => {
    const { db } = await import('/src/db.ts'); const { previewIfWorkoutV2 } = await import('/src/domain/import/ifWorkoutV2.ts');
    return { persistedV1: await db.sets.orderBy('createdAt').toArray(), previewV2: await previewIfWorkoutV2(text.replace('Format Version: 1','Format Version: 2'), [{ exerciseIndex:0,exerciseId:'Loaded Hold',trackId:'Loaded Hold' }]) };
  }, text);
  expect(r.persistedV1.map(s => [s.weight ?? null,s.seconds])).toEqual([[null,30],[null,90]]);
  expect(r.previewV2.occurrences[0].observations.map(o => [o.fields.weight,o.fields.seconds])).toEqual([[50,30],[50,90]]);
  fs.writeFileSync(`${DIR}/v1-loaded-duration-limitation-${info.project.name}.json`, JSON.stringify(r,null,2));
});

test('gated Gym recording and mixed V2 import retain equivalent contexts measurements analytics and PR awards', async ({ page }, info) => {
  const r = await page.evaluate(async text => {
    const f = (window as any).__e1, imported = await f.commit(text), importedSets = await f.db.sets.orderBy('createdAt').toArray(), importedItems = await f.db.sessionItems.toArray();
    const importedSession = await f.db.sessions.get(imported.sessionId), importedRecords = await f.db.trackPrs.toArray();
    const before = await f.analytical(imported.sessionId);
    await f.db.sets.clear(); await f.db.sessionItems.clear(); await f.db.trackPrs.clear(); await f.db.sessions.update(imported.sessionId,{endedAt:undefined,prsJson:undefined});
    const recording = await import('/src/domain/sets/recordingIntentWorkflow.ts');
    for (const item of importedItems) {
      await f.db.sessionItems.add({ ...item,trainingIntent:undefined });
      for (const row of importedSets.filter((s: any) => s.trackId === item.trackId)) {
        const context = row.trainingIntent.snapshot.context;
        await f.repo.setOccurrenceTrainingIntent(item.id, context.performedExercise);
        const { trainingIntent,completedAt,...pending }=row;
        await recording.addRecordingSetSafely(pending);
        if (context.setOverride) await f.repo.setTrainingIntentOverride(row.id,item.id,context.setOverride);
        await recording.updateRecordingSetSafely(row.id,{completedAt});
      }
    }
    const { finalizeGymSessionWrites } = await import('/src/finalizeSession.ts'); const finalized = await finalizeGymSessionWrites(imported.sessionId);
    const after = await f.analytical(imported.sessionId), recordedSets = await f.db.sets.orderBy('createdAt').toArray();
    return { imported, importedSession, importedRecords, importedSets, finalized, recordedSets, records: await f.db.trackPrs.toArray(), before, after };
  }, MIXED.replace('Date: 2026-11-26','Date: 2026-11-27').replace('End: 09:00','End: 08:51'));
  expect(r.recordedSets).toEqual(r.importedSets); expect(r.records).toEqual(r.importedRecords);
  expect(r.finalized.prHits).toEqual(r.imported.prEvaluation.hits);
  expect(r.after).toEqual(r.before);
  fs.writeFileSync(`${DIR}/gym-import-measurement-equivalence-${info.project.name}.json`,JSON.stringify(r,null,2));
});

test('normal Gym time and loaded-distance inputs match gated V2 completed observations', async ({ page }, info) => {
  await page.evaluate(async () => {
    const f=(window as any).__e1;
    await f.db.sessions.add({id:'e1-gym',startedAt:f.now-3600000,templateName:'Gym measurement parity'});
    for(const [i,name] of ['Plank','Farmer Carry'].entries()) {
      await f.db.sessionItems.add({id:name,sessionId:'e1-gym',trackId:name,orderIndex:i,createdAt:1});
      await f.repo.setOccurrenceTrainingIntent(name,{objective:'ordinary',exposure:'productive',executionStandard:{kind:'unknown'}});
      await f.repo.addTrainingIntentSet({id:name,sessionId:'e1-gym',trackId:name,setType:'working',createdAt:f.now-1800000+i},name);
    }
  });
  await page.addInitScript(now=>{Date.now=()=>now;},NOW); await page.goto('/gym/e1-gym');
  await page.getByRole('textbox',{name:'time',exact:true}).fill('00:30'); await page.getByRole('textbox',{name:'time',exact:true}).blur();
  await page.getByRole('textbox',{name:'distance',exact:true}).fill('20'); await page.getByRole('combobox',{name:'distance unit',exact:true}).selectOption('m');
  await page.getByRole('textbox',{name:'weight',exact:true}).click();
  for(const key of ['5','0']) await page.getByTestId('numeric-pad').getByRole('button',{name:key,exact:true}).click();
  await page.getByTestId('gym-weight-accessory-dismiss').click();
  await expect.poll(()=>page.evaluate(async()=>{const{db}=await import('/src/db.ts');const plank=await db.sets.get('Plank'),carry=await db.sets.get('Farmer Carry');return[plank?.seconds,carry?.weight,carry?.distance,carry?.distanceUnit];})).toEqual([30,50,20,'m']);
  for(let i=0;i<2;i++) {
    await page.getByLabel('Complete set',{exact:true}).nth(i).press('Space');
    await expect.poll(()=>page.evaluate(async index=>{const{db}=await import('/src/db.ts');return(await db.sets.get(['Plank','Farmer Carry'][index]))?.completedAt;},i)).toBeTruthy();
  }
  await page.screenshot({path:`${DIR}/gym-measurement-inputs-${info.project.name}.png`,fullPage:true});
  await page.getByRole('button',{name:/Finish Session/i}).last().click(); await expect(page).toHaveURL(/\/complete\/e1-gym/);
  await expect(page.getByRole('heading',{name:'Committed PR awards'})).toHaveCount(0);
  const r=await page.evaluate(async now=>{
    const{db}=await import('/src/db.ts');const v2=await import('/src/domain/import/ifWorkoutV2.ts');
    const repo=await import('/src/domain/sets/trainingIntentRepository.ts');const{buildTrainingExposureEventSource}=await import('/src/domain/training/trainingExposureContext.ts');const{computeStrengthSignalV2}=await import('/src/strength/v2/computeStrengthSignalV2.ts');
    const evidence=async()=>({events:buildTrainingExposureEventSource({...await repo.readTrainingIntentRecords(),asOf:now}),anchors:await computeStrengthSignalV2({now})});
    const gymSets=await db.sets.toArray(),gym=await evidence(),gymSession=await db.sessions.get('e1-gym');
    await db.sets.clear();await db.sessionItems.clear();await db.sessions.clear();
    const text='IF Workout\nFormat Version: 2\nSession: Gym measurement parity\nDate: 2026-11-27\nStart: 07:51\nEnd: 08:51\nPlank\nwork 30s\nFarmer Carry\nwork 50x20m';
    const imported=await v2.importIfWorkoutV2ForIsolatedTest(text,[{exerciseIndex:0,exerciseId:'Plank',trackId:'Plank'},{exerciseIndex:1,exerciseId:'Farmer Carry',trackId:'Farmer Carry'}],{isolatedTest:true});
    return{gymSets,gym,gymSession,imported,importSets:await db.sets.toArray(),importEvidence:await evidence()};
  },NOW);
  const facts=(sets:any[])=>sets.map(s=>({trackId:s.trackId,weight:s.weight??null,seconds:s.seconds??null,distance:s.distance??null,distanceUnit:s.distanceUnit??null,reps:s.reps??null,completedAt:s.completedAt,context:s.trainingIntent.snapshot.context})).sort((a,b)=>a.trackId.localeCompare(b.trackId));
  expect(facts(r.importSets)).toEqual(facts(r.gymSets)); expect(r.imported.prEvaluation.hits).toEqual([]);expect(r.gymSession!.prsJson).toBe('[]');
  expect(r.importEvidence.events.events.map(e=>[e.canonicalExerciseId,e.kind,e.at]).sort()).toEqual(r.gym.events.events.map(e=>[e.canonicalExerciseId,e.kind,e.at]).sort());
  expect(r.importEvidence.anchors.anchors.carry.latestSet).toMatchObject({weight:50,distance:20,distanceUnit:'m'});
  expect(r.gym.anchors.anchors.carry.latestSet).toMatchObject({weight:50,distance:20,distanceUnit:'m'});
  fs.writeFileSync(`${DIR}/normal-gym-v2-measurements-${info.project.name}.json`,JSON.stringify(r,null,2));
});

test('left and right unilateral observations retain separate canonical identities and per-side facts',async({page},info)=>{
  const r=await page.evaluate(async header=>{const f=(window as any).__e1;const imported=await f.commit(header+'Split Squat Left\nwork 25x10/side @2\nSplit Squat Right\nwork 25x10/side @2');return{imported,sets:await f.db.sets.toArray(),records:await f.db.trackPrs.toArray(),analytical:await f.analytical(imported.sessionId)};},HEADER);
  expect(r.sets.map(s=>s.trackId).sort()).toEqual(['Split Squat Left','Split Squat Right']);
  for(const s of r.sets)expect(s).toMatchObject({weight:25,reps:10,rir:2,notes:'per-side'});
  expect(r.records).toHaveLength(2);expect(r.imported.prEvaluation.hits).toHaveLength(2);
  expect(r.analytical.events.events.map(e=>e.canonicalExerciseId).sort()).toEqual(['Split Squat Left','Split Squat Right']);
  fs.writeFileSync(`${DIR}/unilateral-measurements-${info.project.name}.json`,JSON.stringify(r,null,2));
});

test('every complete syntax-reference example passes actual parser and bound read-only preview',async({page},info)=>{
  const reference=fs.readFileSync('docs/if-workout-v2-syntax-reference.txt','utf8');
  const examples=[...reference.matchAll(/BEGIN VERIFIED WORKOUT ([^\n]+)\n([\s\S]*?)\nEND VERIFIED WORKOUT/g)].map(m=>({name:m[1],text:m[2]}));
  expect(examples).toHaveLength(2);
  const r=await page.evaluate(async examples=>{const f=(window as any).__e1,before=await f.all(),rows=[];for(const example of examples)rows.push({...example,parsed:f.v2.parseIfWorkoutV2(example.text),preview:await f.preview(example.text)});let error='';try{await f.preview('IF Workout\nFormat Version: 2\nSession: Invalid preview\nDate: 2026-11-26\nBench Press\nwork 30s');}catch(e){error=(e as Error).message;}return{rows,error,exactUnchanged:JSON.stringify(before)===JSON.stringify(await f.all())};},examples);
  expect(r.exactUnchanged).toBe(true);expect(r.error).toContain('Duration observation requires timeSeconds');
  const cohort=r.rows.find(row=>row.name==='cohort')!.preview.occurrences[0].observations[0];
  expect(cohort.prCandidate.eligible).toBe(true);expect(cohort.prCompatibility.reasons).toContain('track_pr_cannot_preserve_execution_cohort');
  fs.writeFileSync(`${DIR}/verified-syntax-reference-${info.project.name}.json`,JSON.stringify(r,null,2));
  await page.evaluate(error=>{document.body.replaceChildren();document.body.style.cssText='margin:24px;font:18px system-ui;background:#fff7ed;color:#431407';const h=document.createElement('h1');h.textContent='Gated V2 preview blocked';const p=document.createElement('p');p.textContent=error;const footer=document.createElement('p');footer.textContent='Private verification surface. No session, set, intent or PR writes occurred.';document.body.append(h,p,footer);},r.error);
  await page.screenshot({path:`${DIR}/validation-preview-${info.project.name}.png`,fullPage:true});
});

test('assistance magnitudes signed and existing positive representations remain factual without PR directionality',async({page},info)=>{
  const r=await page.evaluate(async header=>{
    const f=(window as any).__e1,text=header+'Assisted Pull Up\nwork BW-40x8 @2\nwork 40x8\nAssisted Dip\nwork -30.5x10\nwork 30.5x10\nAssisted Chin Up\nwork BW-25x6\nwork 25x6';
    const preview=await f.preview(text),imported=await f.commit(text),sets=await f.db.sets.orderBy('createdAt').toArray();
    const{getAssistedBodyweightLoadSemantics}=await import('/src/strength/Strength.ts');
    return{preview,imported,sets,semantics:sets.map((s:any)=>getAssistedBodyweightLoadSemantics({rawWeight:s.weight,exerciseName:s.trackId,bodyweight:200})),analytical:await f.analytical(imported.sessionId)};
  },HEADER);
  expect(r.sets.map(s=>s.weight)).toEqual([-40,40,-30.5,30.5,-25,25]);
  expect(r.semantics.map(s=>[s.assistanceLb,s.effectiveResistanceLb])).toEqual([[40,160],[40,160],[30.5,169.5],[30.5,169.5],[25,175],[25,175]]);
  expect(r.imported.prEvaluation.hits).toEqual([]);expect(r.imported.prEvaluation.candidates.every(c=>!c.eligible&&c.reasons.some(r=>r==='unsupported_structured_pr_measurement'||r==='assisted_pr_metric_policy_unresolved'||r==='existing_pr_track_or_metric_gate'))).toBe(true);
  expect(r.analytical.events.events).toHaveLength(6);expect(r.analytical.strength.normalizedIndex).toBe(0);
  fs.writeFileSync(`${DIR}/assisted-measurements-${info.project.name}.json`,JSON.stringify(r,null,2));
});
