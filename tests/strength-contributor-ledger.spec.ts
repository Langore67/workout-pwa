import { test, expect } from '@playwright/test';
const NOW = Date.parse('2026-11-27T13:51:00.000Z'), DAY = 86400000;
test.use({ timezoneId: 'America/New_York', trace: 'off', video: 'off' });
test.beforeEach(async ({ page }) => {
  await page.route('**/__ledger', route => route.fulfill({ contentType: 'text/html', body: '<html>Isolated ledger fixture</html>' }));
  await page.goto('/__ledger');
  await page.evaluate(async now => {
    const { db } = await import('/src/db.ts');
    const strength = await import('/src/strength/Strength.ts');
    const contributors = await import('/src/strength/strengthContributors.ts');
    const repo = await import('/src/domain/sets/trainingIntentRepository.ts');
    await db.open(); await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    const add = async (id: string, options: any = {}) => {
      const pattern = options.pattern ?? 'hinge', exerciseId = options.exerciseId ?? pattern;
      if (!await db.exercises.get(exerciseId)) await db.exercises.add({ id: exerciseId, name: `${exerciseId} exercise`, normalizedName: `${exerciseId} exercise`, movementPattern: pattern, equipmentTags: [], createdAt: 1, strengthSignalRole: options.role } as any);
      const trackId = `${exerciseId}-${options.trackType ?? 'hypertrophy'}`;
      if (!await db.tracks.get(trackId)) await db.tracks.add({ id: trackId, exerciseId, displayName: `${exerciseId} exercise`, trackType: options.trackType ?? 'hypertrophy', trackingMode: 'weightedReps', warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 1, repMax: 12, restSecondsDefault: 0, weightJumpDefault: 5, createdAt: 1 });
      const at = options.at ?? now - 86400000, endedAt = options.endedAt ?? at;
      await db.sessions.add({ id, startedAt: options.startedAt ?? endedAt - 3600000, endedAt });
      await db.sessionItems.add({ id, sessionId: id, trackId, orderIndex: 0, createdAt: 1 });
      const row = { id, sessionId: id, trackId, createdAt: at, completedAt: at, setType: 'working', weight: 135, reps: 12, rir: 3, ...options.set };
      if (options.designation) { await repo.setOccurrenceTrainingIntent(id, options.designation); await repo.addTrainingIntentSet(row as any, id); }
      else await db.sets.add(row as any);
      if (options.invalid) { const set = await db.sets.get(id); set!.trainingIntent!.contractVersion = 'bad' as any; await db.sets.put(set!); }
    };
    const snapshot = async (at = now) => {
      let ledger: any; const score = await strength.computeStrengthIndexAt(at, 28, { onEvidence: evidence => ledger = evidence });
      const source = await repo.readTrainingIntentRecords(), ids: string[] = [];
      const display = contributors.buildStrengthPatternContributors(source, 999, { nowMs: at + 100000000, scoringEvidence: ledger, onIncludedSet: id => ids.push(id) });
      return { score, ledger, display, ids: ids.sort(), source };
    };
    (window as any).__c4 = { db, repo, add, snapshot, strength, contributors, now,
      ordinary: { objective: 'ordinary', exposure: 'productive' }, technique: { objective: 'technique_development', exposure: 'productive' } };
  }, NOW);
});

test('ordinary, legacy and structured technique, control, invalid and identical measurements match actual identities', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__c4;
    await f.add('ordinary'); await f.add('historical-tech-track', { trackType: 'technique' });
    await f.add('historical-tech-token', { set: { notes: 'technique' } });
    await f.add('productive-technique', { designation: f.technique });
    await f.add('practice', { designation: { ...f.technique, exposure: 'practice' } });
    await f.add('control', { designation: { ...f.ordinary, exposure: 'control' } });
    await f.add('invalid', { designation: f.ordinary, invalid: true });
    const before = await f.snapshot();
    // Same source measurements remain factual; malformed new context never falls back.
    return before;
  });
  expect(r.ids).toEqual(['ordinary']); expect(r.ids).toEqual(r.ledger.observations.map((o: any) => o.setId).sort());
  expect(r.source.sets).toHaveLength(7); expect(r.source.sets.every((s: any) => s.weight === 135 && s.reps === 12)).toBe(true);
  await info.attach('eligibility-identities.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('inclusive boundaries, set versus session dates, midnight, future, historical dates and DST use the ledger without a new clock', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__c4, start = f.now - 28 * 86400000;
    await f.add('lower-inclusive', { at: start, endedAt: start - 1 });
    await f.add('below-lower', { at: start - 1, endedAt: f.now });
    await f.add('upper-inclusive', { at: f.now, endedAt: f.now + 1 });
    await f.add('future-set', { at: f.now + 1, endedAt: f.now });
    await f.add('legacy-flagless', { set: { completedAt: undefined } });
    await f.add('midnight', { at: Date.parse('2026-11-27T04:59:59Z'), endedAt: Date.parse('2026-11-27T05:01:00Z') });
    await f.add('dst-first', { at: Date.parse('2026-11-01T05:30:00Z') });
    await f.add('dst-second', { at: Date.parse('2026-11-01T06:30:00Z') });
    const current = await f.snapshot();
    const historical = await f.snapshot(f.now - 14 * 86400000);
    return { current, historical };
  });
  expect(r.current.ids).toEqual(['dst-first', 'dst-second', 'legacy-flagless', 'lower-inclusive', 'midnight', 'upper-inclusive']);
  for (const snapshot of [r.current, r.historical]) expect(snapshot.ids).toEqual(snapshot.ledger.observations.map((o: any) => o.setId).sort());
  await info.attach('timing-identities.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('all patterns, canonical identity, secondary role, hard/fallback exposure, top/average subsets and empty population', async ({ page }, info) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__c4, empty = await f.snapshot();
    for (const pattern of ['squat', 'hinge', 'push', 'pull']) for (let i = 0; i < 5; i++) await f.add(`${pattern}-${i}`, { pattern, set: { weight: 100 + i * 10, reps: 10, rir: i === 0 ? 2 : 5 } });
    await f.add('secondary', { exerciseId: 'secondary', pattern: 'push', role: 'secondary', set: { weight: 200, rir: 5 } });
    await f.add('excluded', { exerciseId: 'excluded', role: 'excluded' });
    const actual = await f.snapshot();
    const groups = Object.fromEntries(Object.entries(actual.display).map(([pattern, rows]: any) => [pattern, rows.map((row: any) => {
      const exercise = actual.source.exercises.find((e: any) => e.name === row.label);
      const observations = actual.ledger.observations.filter((o: any) => o.exerciseId === exercise.id && o.pattern === pattern);
      return { row, observations, components: f.strength.scoreStrengthSignalObservations(pattern, observations, actual.ledger.bodyweight) };
    })]));
    return { empty, actual, groups };
  });
  expect(r.empty.ids).toEqual([]); expect(Object.values(r.empty.display).flat()).toEqual([]);
  expect(r.actual.ids).toHaveLength(21); expect(r.actual.ids).toEqual(r.actual.ledger.observations.map((o: any) => o.setId).sort());
  for (const groups of Object.values(r.groups) as any[]) for (const group of groups) {
    expect(group.row.score).toBe(Math.round(group.components.normalized * 100) / 100);
    if (group.row.label === 'secondary exercise') { expect(group.observations[0].workingValue).toBe(group.observations[0].scoredE1RM * 0.6); expect(group.components.exposure).toBe(1 / 6); }
    else { expect(group.components.completedWorkingSets).toBe(5); expect(group.components.hardSets).toBe(1); expect(group.components.exposure).toBe(1 / 6); expect(group.components.working).toBeCloseTo(130 * (1 + 10 / 30), 12); }
  }
  await info.attach('component-populations.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
});

test('ledger remains authoritative with no source sets, wrong source roles, a rounded-zero score and missing ledger', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const f = (window as any).__c4;
    await f.add('tiny', { set: { weight: 0.000001, reps: 1, rir: undefined } });
    const snapshot = await f.snapshot(), ids: string[] = [];
    const source = { ...snapshot.source, sets: [], sessions: [], tracks: [], exercises: snapshot.source.exercises.map((e: any) => ({ ...e, movementPattern: 'push', strengthSignalRole: 'excluded' })) };
    return { snapshot, projected: f.contributors.buildStrengthPatternContributors(source, 1, { scoringEvidence: snapshot.ledger, nowMs: 0, onIncludedSet: (id: string) => ids.push(id) }), ids,
      missingLedger: f.contributors.buildStrengthPatternContributors(snapshot.source, 200) };
  });
  expect(r.ids).toEqual(['tiny']); expect(r.projected.hinge).toEqual([{ label: 'hinge exercise', score: 0 }]);
  expect(r.projected.push).toEqual([]); expect(Object.values(r.missingLedger).flat()).toEqual([]);
});

test('excluded technique measurements and observations remain in Session History', async ({ page }) => {
  await page.evaluate(async () => { const f = (window as any).__c4; await f.add('history-tech', { set: { weight: 125, reps: 12, notes: 'technique | factual historical observation' } }); });
  const before = await page.evaluate(async () => JSON.stringify(await (window as any).__c4.db.sets.toArray()));
  await page.goto('/session/history-tech');
  await expect(page.getByText(/hinge exercise/i).first()).toBeVisible();
  await page.getByText('Set intent and historical corrections', { exact: true }).click();
  await page.getByText('Edit set 1 measurements and observation', { exact: true }).click();
  await expect(page.getByLabel('Set 1 observation', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Set 1 observation', { exact: true })).toHaveValue('technique | factual historical observation');
  await page.goto('/exercises');
  await page.getByRole('button', { name: /hinge exercise/i }).first().click();
  await expect(page.getByText('Detailed completed sessions', { exact: true })).toBeVisible();
  await expect(page.getByText(/Best set:\s*125 x 12/i)).toBeVisible();
  const after = await page.evaluate(async () => { const { db } = await import('/src/db.ts'); return JSON.stringify(await db.sets.toArray()); });
  expect(after).toBe(before);
});
