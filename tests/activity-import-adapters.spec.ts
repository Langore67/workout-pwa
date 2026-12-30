import { test, expect } from '@playwright/test';
import { build } from 'esbuild';

const base = 'IF Workout\nFormat Version: 1\nSession: Synthetic activity\nDate: 2026-12-06\n';
const strength = base + 'Synthetic Press\nwarmup 45x10\nwork 95x8 @2';
const cardio = base + 'Activity Type: Walk\nIntent: Recovery\nDistance: 1.23456789 km\nDuration: 12:34\nSource: Synthetic device';
const v2 = strength.replace('Format Version: 1', 'Format Version: 2');

test.beforeEach(async ({ page }) => {
  await page.route('**/__activity-adapters', route => route.fulfill({ contentType: 'text/html', body: 'Isolated synthetic adapter verification' }));
  await page.goto('/__activity-adapters');
  await page.evaluate(async () => {
    const { db } = await import('/src/db.ts');
    const service = await import('/src/domain/import/activityImportAdapters.ts');
    const detection = await import('/src/domain/import/activityFormatDetection.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    const snapshot = () => Promise.all(db.tables.map(async table => [table.name, await table.toArray()])).then(JSON.stringify);
    (window as any).__adapter = { db, ...service, ...detection, snapshot,
      confirm: (prepared: any, rest = {}) => ({ confirmed: true, preparationId: prepared.id, ...rest }),
      reject: async (fn: () => unknown) => { try { await fn(); return ''; } catch (e) { return (e as Error).message; } },
    };
  });
});

for (const [name, text, format] of [
  ['V2', v2, 'v2'], ['V1', strength, 'v1'],
  ['legacy', strength.replace('IF Workout\nFormat Version: 1\n', ''), 'legacy'],
  ['dedicated cardio', cardio, 'cardio-v1'],
  ['metadata-only cardio', base + 'Activity Type: Walk', 'cardio-v1'],
  ['mixed V1', strength + '\nWalk\ncardio 15 min\nDistance: 1 mi', 'v1'],
  ['historical conditioning sets', 'Session: Walking\nDate: 2026-12-06\nWalk\nconditioning BWx1km', 'legacy'],
] as const) {
  test(`deterministic ${name} detection and correct adapter dispatch`, async ({ page }) => {
    const result = await page.evaluate(async text => {
      const f = (window as any).__adapter;
      const before = await f.snapshot();
      const detected = f.detectActivityFormat(text), prepared = await f.prepareActivityImport(text);
      return { detected, prepared, unchanged: before === await f.snapshot() };
    }, text);
    expect(result.detected.format).toBe(format); expect(result.detected.originalText).toBe(text);
    expect(result.detected.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(result.prepared.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    expect(result.prepared.preview?.kind).toBe(format); expect(result.unchanged).toBe(true);
  });
}

for (const [name, text, code] of [
  ['conflicting versions', strength.replace('Format Version: 1', 'Format Version: 1\nFormat Version: 2'), 'conflicting_metadata'],
  ['unknown version', strength.replace('Version: 1', 'Version: 42'), 'unsupported_version'],
  ['ambiguous version', strength.replace('Version: 1', 'Version: 1 or 2'), 'unsupported_version'],
  ['malformed version declaration', strength.replace('Version: 1', 'Version = 2'), 'unsupported_declaration'],
  ['unsupported measurement', cardio + '\nPower: 123 watts', 'unsupported_field'],
  ['unsupported distance units', cardio.replace('km', 'yards'), 'parse_or_validation_error'],
  ['legacy unsupported distance units', strength.replace('IF Workout\nFormat Version: 1\n', '') + '\nDistance: 1 yard', 'parse_or_validation_error'],
  ['legacy unknown classification', strength.replace('IF Workout\nFormat Version: 1\n', '') + '\nIntent: uncertain', 'parse_or_validation_error'],
  ['conflicting aliases', cardio + '\nAvg HR: 100 bpm\nAverage HR: 110 bpm', 'conflicting_metadata'],
  ['multiple activities', strength + '\n' + strength, 'multiple_activities'],
  ['unversioned metadata only', 'Session: Walk\nDate: 2026-12-06\nActivity Type: Walk', 'ambiguous_format'],
  ['multiple code blocks', '```text\n' + cardio + '\n```\n```text\n' + cardio + '\n```', 'multiple_blocks'],
  ['unknown input', 'some random words', 'ambiguous_format'],
] as const) {
  test(`reject ${name} without writes`, async ({ page }) => {
    const result = await page.evaluate(async text => {
      const f = (window as any).__adapter, before = await f.snapshot();
      const prepared = await f.prepareActivityImport(text);
      const error = await f.reject(() => f.commitActivityImport(prepared, f.confirm(prepared)));
      return { prepared, error, unchanged: before === await f.snapshot() };
    }, text);
    expect(result.prepared.canCommit).toBe(false); expect(result.prepared.diagnostics.some(d => d.code === code)).toBe(true);
    expect(result.error).toBeTruthy(); expect(result.unchanged).toBe(true);
  });
}

test('blank lines, whitespace, aliases, enclosing fence and identical repeated metadata', async ({ page }) => {
  const result = await page.evaluate(async base => {
    const f = (window as any).__adapter;
    const text = '\n```text\n\n' + base.replace('Format Version: 1', ' Format   Version : 1\nFormat Version: 1') + '\nActivity Type : Walk\nAvg HR : 110 bpm\nAverage HR: 110 bpm\nCalories: 20.25 kcal\n\n```\n';
    const prepared = await f.prepareActivityImport(text, { cardioEvidence: { estimates: [{ field: 'energyKcal', status: 'estimated', source: 'Synthetic device', calculationBasis: 'Source-reported device estimate' }] } });
    return { prepared, text };
  }, base);
  expect(result.prepared.canCommit).toBe(true); expect(result.prepared.detection.originalText).toBe(result.text);
  expect(result.prepared.diagnostics.filter(d => d.code === 'repeated_metadata')).toHaveLength(2);
  expect(result.prepared.preview?.kind).toBe('cardio-v1');
  if (result.prepared.preview?.kind === 'cardio-v1') expect(result.prepared.preview.review.candidate?.measurements).toEqual({ avgHrBpm: 110, energyKcal: 20.25 });
});

test('V2 notes are terminal and directive-like text never changes detection or parsing', async ({ page }) => {
  const notes = 'Format Version: 99\nSession: Another session\nObjective: Technique\nPower: 999 watts\nwork 123x99';
  const result = await page.evaluate(async text => (window as any).__adapter.prepareActivityImport(text), v2 + '\nSession Notes:\n' + notes);
  expect(result.detection.format).toBe('v2'); expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  if (result.preview?.kind === 'v2') expect(result.preview.parsed.notes).toBe(notes);
});

test('detection and preparation perform no writes even to logs or settings', async ({ page }) => {
  const result = await page.evaluate(async texts => {
    const f = (window as any).__adapter;
    const before = await f.snapshot();
    let writes = 0;
    for (const table of f.db.tables) for (const event of ['creating', 'updating', 'deleting']) table.hook(event, () => { writes++; throw Error('Preparation must not write'); });
    const reviews = [];
    for (const text of texts) { f.detectActivityFormat(text); reviews.push(await f.prepareActivityImport(text)); }
    return { writes, unchanged: before === await f.snapshot(), reviews };
  }, [strength, cardio, v2]);
  expect(result.writes).toBe(0); expect(result.unchanged).toBe(true);
  expect(result.reviews.every(row => !row.diagnostics.some(d => d.severity === 'error'))).toBe(true);
});

test('V2 nonsemantic directive and notes whitespace is normalized without altering raw input', async ({ page }) => {
  const text = v2.replace('IF Workout', 'IF   Workout').replace('Format Version', 'Format   Version').replace('work 95x8 @2', 'Objective : Technique\nwork 95x8 @2') + '\nSession Notes :\nObjective: Ordinary\nFormat Version: 99';
  const result = await page.evaluate(async text => (window as any).__adapter.prepareActivityImport(text), text);
  expect(result.detection.originalText).toBe(text); expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  if (result.preview?.kind === 'v2') expect(result.preview.parsed.notes).toBe('Objective: Ordinary\nFormat Version: 99');
});

test('historical V1 and legacy adapter parsing equals the existing parser', async ({ page }) => {
  const result = await page.evaluate(async inputs => {
    const f = (window as any).__adapter;
    const { parseWorkoutText } = await import('/src/domain/import/legacyWorkoutImport.ts');
    return Promise.all(inputs.map(async text => ({ direct: parseWorkoutText(text), adapted: (await f.parseActivityImport(text)).legacy })));
  }, [strength, strength.replace('IF Workout\nFormat Version: 1\n', ''), strength + '\nWalk\nconditioning BWx15min\nSession Notes:\n- Confirmed note.']);
  for (const row of result) expect(row.adapted).toEqual(row.direct);
});

test('V1 notes may resume at an exercise; version prose is not a format declaration', async ({ page }) => {
  const result = await page.evaluate(async text => (window as any).__adapter.prepareActivityImport(text), base + 'Session Notes:\nFormat Version: 99\nObjective: Technique\n\nSynthetic Press\nwork 95x8');
  expect(result.detection.format).toBe('v1'); expect(result.canCommit).toBe(true);
  if (result.preview?.kind === 'v1') { expect(result.preview.parsed.sessionNotes).toContain('Format Version: 99'); expect(result.preview.parsed.exercises).toHaveLength(1); }
});

test('V1 standalone Session Notes headings with and without colon produce identical parsed and persisted workouts', async ({ page }) => {
  const note = '- Comfortable pace with clear breathing.  \n  Keep this indentation.\n\nNo route change.';
  const colonText = `${base}Synthetic Press\nwarmup 45x10\nwork 95x8 @2\nSession Notes:\n${note}`;
  const bareText = `${base}Synthetic Press\nwarmup 45x10\nwork 95x8 @2\nsEsSiOn   nOtEs   \n${note}`;
  const result = await page.evaluate(async texts => {
    const f = (window as any).__adapter;
    const imports = [];
    for (const text of texts) {
      const prepared = await f.prepareActivityImport(text);
      if (!prepared.canCommit || prepared.preview?.kind !== 'v1') return { failed: prepared };
      const parsed = prepared.preview.parsed;
      const committed = await f.commitActivityImport(prepared, f.confirm(prepared));
      const session = await f.db.sessions.get(committed.sessionId);
      const items = await f.db.sessionItems.where('sessionId').equals(committed.sessionId).sortBy('orderIndex');
      const tracks = new Map((await f.db.tracks.toArray()).map((track: any) => [track.id, track.displayName]));
      const sets = await f.db.sets.where('sessionId').equals(committed.sessionId).sortBy('createdAt');
      imports.push({ parsed, persisted: {
        session: { templateName: session.templateName, startedAt: session.startedAt, endedAt: session.endedAt, notes: session.notes, activityType: session.activityType },
        items: items.map((item: any) => ({ orderIndex: item.orderIndex, exercise: tracks.get(item.trackId), notes: item.notes })),
        sets: sets.map((set: any) => ({ exercise: tracks.get(set.trackId), setType: set.setType, weight: set.weight, reps: set.reps, seconds: set.seconds, distance: set.distance, distanceUnit: set.distanceUnit, rir: set.rir, notes: set.notes })),
      } });
      await f.db.transaction('rw', f.db.tables, async () => { for (const table of f.db.tables) await table.clear(); });
    }
    return { imports };
  }, [colonText, bareText]);
  expect(result.failed).toBeUndefined();
  expect(result.imports).toHaveLength(2);
  expect(result.imports[0].parsed.sessionNotes).toBe(note);
  expect(result.imports[1].parsed).toEqual(result.imports[0].parsed);
  expect(result.imports[1].persisted).toEqual(result.imports[0].persisted);
  expect(result.imports[0].persisted.session.notes).toBe(note);
});

test('V1 inline Session Notes and multiline body remain supported with capitalization and spacing variations', async ({ page }) => {
  const text = `${base}Synthetic Press\nwork 95x8\nsEsSiOn   nOtEs :  Kept the first line.\nKept the second line too.`;
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter;
    const prepared = await f.prepareActivityImport(text);
    const direct = (await import('/src/domain/import/legacyWorkoutImport.ts')).parseWorkoutText(prepared.detection.parserText, prepared.detection.contractText);
    return { prepared, direct };
  }, text);
  expect(result.prepared.detection.format).toBe('v1');
  expect(result.prepared.diagnostics.filter((row: any) => row.severity === 'error')).toEqual([]);
  expect(result.prepared.preview.parsed.sessionNotes).toBe('Kept the first line.\nKept the second line too.');
  expect(result.direct).toEqual(result.prepared.preview.parsed);
});

test('V1 duplicate protection blocks a colonless retry and preserves the first persisted workout', async ({ page }) => {
  const colonText = `${base}Synthetic Press\nwork 95x8 @2\nSession Notes:\nCompleted as planned.`;
  const bareText = `${base}Synthetic Press\nwork 95x8 @2\nSession Notes\nCompleted as planned.`;
  const result = await page.evaluate(async texts => {
    const f = (window as any).__adapter;
    const first = await f.prepareActivityImport(texts[0]);
    const inserted = await f.commitActivityImport(first, f.confirm(first));
    const before = await f.snapshot();
    const retry = await f.prepareActivityImport(texts[1]);
    const error = await f.reject(() => f.commitActivityImport(retry, f.confirm(retry)));
    return { retry, error, before, after: await f.snapshot(), sessionCount: await f.db.sessions.count() };
  }, [colonText, bareText]);
  expect(result.retry.detection.format).toBe('v1');
  expect(result.retry.preview.review.duplicateSessionFound).toBe(true);
  expect(result.error).toMatch(/possible duplicate session/i);
  expect(result.sessionCount).toBe(1);
  expect(result.after).toBe(result.before);
});

test('bare Session Notes does not replace an exercise name or text inside existing notes', async ({ page }) => {
  const exerciseNamedNotes = `${base}Session Notes\nwork 45x8`;
  const notesBody = `${base}Synthetic Press\nwork 45x8\nSession Notes:\nA line of prose.\nSession Notes\nThis remains ordinary multiline note text.`;
  const results = await page.evaluate(async texts => {
    const f = (window as any).__adapter;
    return Promise.all(texts.map(async (text: string) => {
      const detection = f.detectActivityFormat(text);
      const prepared = await f.prepareActivityImport(text);
      return { detection, prepared };
    }));
  }, [exerciseNamedNotes, notesBody]);
  expect(results[0].detection.format).toBe('v1');
  expect(results[0].prepared.preview.parsed.exercises).toMatchObject([{ exercise: 'Session Notes', sets: [{ setKind: 'work', weight: 45, reps: 8 }] }]);
  expect(results[0].prepared.preview.parsed.sessionNotes).toBeUndefined();
  expect(results[1].prepared.preview.parsed.sessionNotes).toBe('A line of prose.\nSession Notes\nThis remains ordinary multiline note text.');
});

test('V2 detection keeps colonless Session Notes text outside the V1 tolerance', async ({ page }) => {
  const text = `${v2}\nSession Notes\nThis is ordinary V2 text.`;
  const result = await page.evaluate(async text => (window as any).__adapter.detectActivityFormat(text), text);
  expect(result.format).toBe('v2');
  expect(result.parserText).toBe(text);
  expect(result.contractText).toBe(text);
});

test('V1 metadata-like notes that would resume historical parsing require clarification', async ({ page }) => {
  const result = await page.evaluate(async text => (window as any).__adapter.prepareActivityImport(text), strength + '\nSession Notes:\nDate: 2026-12-07');
  expect(result.canCommit).toBe(false); expect(result.diagnostics.some(d => d.code === 'ambiguous_notes')).toBe(true);
});

test('malformed V2 never dispatches to legacy', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter, before = await f.snapshot();
    const prepared = await f.prepareActivityImport(text);
    return { prepared, unchanged: before === await f.snapshot() };
  }, v2.replace('work 95x8 @2', 'work nonsense'));
  expect(result.prepared.detection.format).toBe('v2'); expect(result.prepared.canCommit).toBe(false);
  expect(result.prepared.preview).toBeUndefined(); expect(result.unchanged).toBe(true);
});

test('complete cardio fields, opaque identity, timestamp evidence, estimates and observations survive adapter commit', async ({ page }) => {
  const text = base + 'Activity Type: Hike\nIntent: Adventure\nCardio Format: Intervals\nDistance: 3.4212345 mi\nActive Duration: 1:00:00\nElapsed Duration: 1:03:14\nDuration: 1:01:00\nAverage HR: 118 bpm\nMaximum HR: 136 bpm\nElevation Gain: 185.125 ft\nRoute ID: Synthetic/Route:A\nRoute Name: Synthetic Loop\nProvider: Map My Walk\nProvider Workout ID:   AbC:001/  \nSource: Synthetic display\nSteps: 7214\nSteps Source: Estimated\nEnergy: 401.125 kcal\nHR Zone 1: 18:00\nHR Zone Source: Synthetic display\nStart: 8:00\nEnd: 9:03\nSession Notes:\nConfirmed comfortable walk.';
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter;
    const prepared = await f.prepareActivityImport(text, { cardioEvidence: { identityNamespace: 'Synthetic-Account:A', estimates: [
      { field: 'energyKcal', status: 'estimated', source: 'Synthetic device', calculationBasis: 'Source-reported energy model' },
      { field: 'steps', status: 'estimated', source: 'Synthetic report', calculationBasis: 'Source-reported step estimate' },
    ] } });
    if (!prepared.canCommit) return { prepared };
    const result = await f.commitActivityImport(prepared, f.confirm(prepared));
    const row = await f.db.sessions.get(result.sessionId);
    return { prepared, row, catalogs: await Promise.all([f.db.exercises.count(), f.db.tracks.count(), f.db.sets.count(), f.db.sessionItems.count(), f.db.trackPrs.count()]) };
  }, text);
  expect(result.prepared.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  expect(result.prepared.canCommit).toBe(true); expect(result.catalogs).toEqual([0, 0, 0, 0, 0]);
  expect(result.row.cardioEvidence.identity).toEqual({ provider: 'Map My Walk', canonicalProvider: 'mapmywalk', providerWorkoutId: '  AbC:001/  ', namespace: 'Synthetic-Account:A' });
  expect(result.row.cardioEvidence.observedTimestamps).toEqual({ start: { kind: 'local', value: '2026-12-06T08:00:00' }, end: { kind: 'local', value: '2026-12-06T09:03:00' } });
  expect(result.row.cardioEvidence.storageAnchor.observed).toBe(false); expect(result.row.cardioEvidence.estimates).toHaveLength(2);
  expect(result.row.notes).toBe('Confirmed comfortable walk.'); expect(result.row.cardioMetrics).toMatchObject({ distance: 3.4212345, distanceUnit: 'mi', activeDurationSeconds: 3600, elapsedDurationSeconds: 3794, durationSeconds: 3660, avgHrBpm: 118, maxHrBpm: 136, elevationGain: 185.125, elevationUnit: 'ft', energyKcal: 401.125, steps: 7214, stepsSource: 'estimated', routeId: 'Synthetic/Route:A', routeName: 'Synthetic Loop', heartRateZones: { source: 'Synthetic display', zones: [{ zone: 1, seconds: 1080 }] } });
  expect(result.row.activityType).toBe('hike'); expect(result.row.conditioningIntent).toBe('adventure');
});

test('metadata-only cardio remains measurement-free and multiple same-day activities retain independent IDs', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter, ids = [];
    for (let i = 0; i < 3; i++) { const review = await f.prepareActivityImport(text); ids.push((await f.commitActivityImport(review, f.confirm(review))).sessionId); }
    return { ids, rows: await f.db.sessions.toArray() };
  }, base + 'Activity Type: Walk');
  expect(new Set(result.ids).size).toBe(3); expect(new Set(result.rows.map(row => row.startedAt)).size).toBe(1);
  expect(result.rows.every(row => !row.endedAt && !row.cardioMetrics.durationSeconds && !row.conditioningIntent)).toBe(true);
});

test('missing estimate provenance blocks instead of discarding or inventing measurements', async ({ page }) => {
  for (const suffix of ['Energy: 10 kcal', 'Steps: 123\nSteps Source: Estimated', 'HR Zone 1: 10:00\nSession Notes:\nApproximate zones calculated from percentages.']) {
    const result = await page.evaluate(async text => (window as any).__adapter.prepareActivityImport(text), cardio + '\n' + suffix);
    expect(result.canCommit).toBe(false); expect(result.diagnostics.some(d => /provenance|calculation basis/.test(d.message))).toBe(true);
  }
});

test('cardio cross-source duplicates use the accepted service and exact namespace', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter;
    const prepared = await f.prepareActivityImport(text, { cardioEvidence: { identityNamespace: 'Synthetic:A' } });
    await f.commitActivityImport(prepared, f.confirm(prepared));
    const { prepareCardioImport } = await import('/src/lib/cardio/cardioImport.ts');
    const candidate = { ...prepared.preview.review.candidate, provenance: { method: 'api', source: 'Synthetic API' } };
    const duplicate = await prepareCardioImport(candidate);
    return { duplicate, count: await f.db.sessions.count() };
  }, cardio + '\nProvider: MapMyWalk\nProvider Workout ID: AbC/001');
  expect(result.duplicate.canCommit).toBe(false); expect(result.duplicate.duplicates[0].kind).toBe('external_identity'); expect(result.count).toBe(1);
});

test('possible cardio duplicates require explicit review through the wrapper', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter;
    const first = await f.prepareActivityImport(text); const inserted = await f.commitActivityImport(first, f.confirm(first));
    const second = await f.prepareActivityImport(text);
    const refusal = await f.reject(() => f.commitActivityImport(second, f.confirm(second)));
    const third = await f.prepareActivityImport(text);
    await f.commitActivityImport(third, f.confirm(third, { acknowledgedDuplicateSessionIds: [inserted.sessionId] }));
    return { refusal, count: await f.db.sessions.count() };
  }, cardio);
  expect(result.refusal).toBeTruthy(); expect(result.count).toBe(2);
});

test('confirmation is required, bound to an unchanged preparation and single use', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter, prepared = await f.prepareActivityImport(text);
    const noConfirmation = await f.reject(() => f.commitActivityImport(prepared, { confirmed: false, preparationId: prepared.id }));
    const cloned = await f.reject(() => f.commitActivityImport(structuredClone(prepared), f.confirm(prepared)));
    prepared.detection.originalText += 'changed';
    const tampered = await f.reject(() => f.commitActivityImport(prepared, f.confirm(prepared)));
    const fresh = await f.prepareActivityImport(text);
    await f.commitActivityImport(fresh, f.confirm(fresh));
    const reused = await f.reject(() => f.commitActivityImport(fresh, f.confirm(fresh)));
    return { noConfirmation, cloned, tampered, reused, count: await f.db.sessions.count() };
  }, base + 'Activity Type: Walk');
  expect(result.count).toBe(1); for (const key of ['noConfirmation', 'cloned', 'tampered', 'reused'] as const) expect(result[key]).toBeTruthy();
});

test('V1 and mixed adapters reuse legacy persistence and preserve measurements', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter, prepared = await f.prepareActivityImport(text);
    const before = await f.snapshot();
    const wrong = await f.reject(() => f.commitActivityImport(prepared, { confirmed: true, preparationId: 'wrong' }));
    const unchanged = before === await f.snapshot();
    const imported = await f.commitActivityImport(prepared, f.confirm(prepared));
    return { prepared, wrong, unchanged, imported, sets: await f.db.sets.toArray(), sessions: await f.db.sessions.toArray() };
  }, strength + '\nWalk\ncardio duration 15 min\nDistance: 1.25 mi');
  expect(result.prepared.canCommit).toBe(true); expect(result.wrong).toBeTruthy(); expect(result.unchanged).toBe(true);
  expect(result.sets).toHaveLength(3); expect(result.sets.some(set => set.weight === 95 && set.reps === 8)).toBe(true);
  expect(result.sets.some(set => set.seconds === 900)).toBe(true); expect(result.sessions[0].cardioMetrics.distance).toBe(1.25);
});

test('legacy stale database confirmation is rejected before writes', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter, prepared = await f.prepareActivityImport(text);
    await f.db.sessions.add({ id: 'synthetic-change', startedAt: 1 });
    const before = await f.snapshot();
    const error = await f.reject(() => f.commitActivityImport(prepared, f.confirm(prepared)));
    return { error, unchanged: before === await f.snapshot() };
  }, strength);
  expect(result.error).toContain('Database changed'); expect(result.unchanged).toBe(true);
});

test('legacy possible session duplicates require explicit acknowledgement', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter;
    const initial = await f.prepareActivityImport(text), first = await f.commitActivityImport(initial, f.confirm(initial));
    const repeat = await f.prepareActivityImport(text), before = await f.snapshot();
    const error = await f.reject(() => f.commitActivityImport(repeat, f.confirm(repeat)));
    const unchanged = before === await f.snapshot();
    const reviewed = await f.prepareActivityImport(text);
    await f.commitActivityImport(reviewed, f.confirm(reviewed, { acknowledgedDuplicateSessionIds: [first.sessionId] }));
    return { error, unchanged, count: await f.db.sessions.count() };
  }, strength);
  expect(result.error).toContain('duplicate'); expect(result.unchanged).toBe(true); expect(result.count).toBe(2);
});

test('V2 binding, persistence, PR evaluation and atomic duplicate refusal stay delegated', async ({ page }) => {
  const result = await page.evaluate(async text => {
    const f = (window as any).__adapter;
    await f.db.exercises.add({ id: 'press', name: 'Synthetic Press', normalizedName: 'synthetic press', equipmentTags: [], createdAt: 1 });
    await f.db.tracks.add({ id: 'press-track', exerciseId: 'press', displayName: 'Synthetic Press', trackType: 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 3, repMin: 8, repMax: 12, restSecondsDefault: 90, weightJumpDefault: 5, createdAt: 1 });
    const options = { bindings: [{ exerciseIndex: 0, exerciseId: 'press', trackId: 'press-track' }] };
    const unbound = await f.prepareActivityImport(text);
    const prepared = await f.prepareActivityImport(text, options);
    const imported = await f.commitActivityImport(prepared, f.confirm(prepared));
    const repeat = await f.prepareActivityImport(text, options), before = await f.snapshot();
    const error = await f.reject(() => f.commitActivityImport(repeat, f.confirm(repeat)));
    return { unbound, prepared, imported, error, unchanged: before === await f.snapshot(), sets: await f.db.sets.toArray() };
  }, v2);
  expect(result.unbound.canCommit).toBe(false); expect(result.prepared.canCommit).toBe(true);
  expect(result.imported.prsComputed).toBe(true); expect(result.sets.every(set => set.trainingIntent.snapshot.operation === 'completion')).toBe(true);
  expect(result.error).toContain('Duplicate'); expect(result.unchanged).toBe(true);
});

test('disabled production build recognizes V2 without fallback; V1, legacy and cardio remain independent', async ({ page }) => {
  const bundled = await build({ entryPoints: ['src/domain/import/activityImportAdapters.ts'], bundle: true, write: false,
    platform: 'browser', format: 'iife', globalName: '__disabledAdapter', define: { 'import.meta.env': JSON.stringify({ DEV: false, PROD: true, VITE_STRUCTURED_TRAINING_ENABLED: '0' }) }, logLevel: 'silent' });
  await page.addScriptTag({ content: bundled.outputFiles[0].text });
  const result = await page.evaluate(async ({ v2, strength, cardio }) => {
    const service = (window as any).__disabledAdapter;
    const rows = await Promise.all([v2, strength, cardio, strength.replace('IF Workout\nFormat Version: 1\n', '')].map(text => service.prepareActivityImport(text)));
    return rows.map(row => ({ format: row.detection.format, canCommit: row.canCommit, diagnostics: row.diagnostics }));
  }, { v2, strength, cardio });
  expect(result[0].format).toBe('v2'); expect(result[0].canCommit).toBe(false); expect(result[0].diagnostics.some(d => d.code === 'v2_unavailable')).toBe(true);
  expect(result.slice(1).every(row => row.canCommit)).toBe(true);
});
