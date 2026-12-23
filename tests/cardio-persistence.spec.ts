import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { build } from 'esbuild';
import fs from 'node:fs';
import type { CanonicalCardioActivity } from '../src/lib/cardio/canonicalCardioActivity';
const mapMyWalkFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/mapmywalk-v71-page.json', import.meta.url), 'utf8'));

const full: CanonicalCardioActivity = { candidateVersion: '1.0', title: 'Synthetic independent walk', activityDate: '2026-12-06',
  activityType: 'walk', cardioIntent: 'fitness', cardioFormat: 'continuous',
  provenance: { method: 'text', source: 'Synthetic confirmed device report' },
  identity: { provider: 'Map My Walk', providerWorkoutId: '  Opaque/AbC:001  ', namespace: 'Synthetic-Account:A' },
  measurements: { distance: 3.4212345, distanceUnit: 'mi', activeDurationSeconds: 3600.125, elapsedDurationSeconds: 3794.875,
    durationSeconds: 3650.25, avgHrBpm: 118, maxHrBpm: 136, elevationGain: 185.125, elevationUnit: 'ft',
    routeId: 'Synthetic-Route:A', routeName: 'Synthetic shared route', steps: 7214, stepsSource: 'recorded', energyKcal: 401.125,
    heartRateZones: { source: 'Synthetic device display', zones: [{ zone: 1, seconds: 1080.125 }, { zone: 2, seconds: 540.25 }] } },
  estimates: [{ field: 'energyKcal', status: 'estimated', source: 'Synthetic device', calculationBasis: 'Source-reported energy model.' },
    { field: 'heartRateZoneSeconds', zone: 2, status: 'estimated', source: 'Synthetic display', calculationBasis: 'Source-backed percentage multiplied by explicit active duration.' }],
  observations: [{ text: '  Confirmed synthetic observation.\nPreserve exactly.  ', confirmed: true, source: 'Synthetic user report' }],
};

test.beforeEach(async ({ page }) => {
  await page.route('**/__cardio-persistence', route => route.fulfill({ contentType: 'text/html', body: 'Synthetic isolated cardio persistence' }));
  await page.goto('/__cardio-persistence');
  await page.evaluate(async candidate => {
    const { db } = await import('/src/db.ts');
    const service = await import('/src/lib/cardio/cardioImport.ts');
    await db.open();
    await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear(); });
    await db.templates.add({ id: 'cardio-test-template', name: 'Synthetic sentinel', createdAt: 1 });
    const confirmation = (review: any, acknowledge = true) => ({ confirmed: true, reviewId: review.reviewId, revision: review.revision,
      acknowledgedDuplicateSessionIds: acknowledge ? review.duplicates.map((row: any) => row.sessionId) : [] });
    (window as any).__cardio = { db, ...service, full: candidate,
      minimal: () => ({ candidateVersion: '1.0', title: 'Synthetic independent walk', activityDate: '2026-12-06', provenance: { method: 'manual', source: 'Synthetic report' } }),
      confirmation,
      insert: async (candidate: any) => { const review = await service.prepareCardioImport(candidate); return service.commitCardioImport(review, confirmation(review)); },
      rejected: async (fn: () => Promise<unknown>) => { try { await fn(); return 'unexpected success'; } catch (e: any) { return e.code ?? e.message; } },
      snapshot: async () => JSON.stringify(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()]))),
    };
  }, full);
});

test('preparation is completely read-only and exposes every field, anchor and validation finding', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const before = await f.snapshot();
    let writes = 0;
    for (const table of f.db.tables) for (const event of ['creating', 'updating', 'deleting']) table.hook(event, () => { writes++; throw Error('Unexpected preparation write'); });
    const review = await f.prepareCardioImport(f.full);
    const invalid = await f.prepareCardioImport({ ...f.full, measurements: { distance: 2, distanceUnit: 'yards' } });
    return { unchanged: before === await f.snapshot(), writes, review, invalid };
  });
  expect(result.unchanged).toBe(true); expect(result.writes).toBe(0);
  expect(result.review.candidate).toEqual(full); expect(result.review.canCommit).toBe(true);
  expect(result.review.sessionPlan!.cardioEvidence!.storageAnchor).toMatchObject({ observed: false, reason: 'missing_observed_start' });
  expect(result.invalid.canCommit).toBe(false);
});

test('metadata-only persistence preserves all fields without catalog, sets, PR, log or other-table writes', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const other = async () => JSON.stringify(await Promise.all(f.db.tables.filter((t: any) => t.name !== 'sessions').map(async (t: any) => [t.name, await t.toArray()])));
    const before = await other();
    for (const table of f.db.tables.filter((t: any) => t.name !== 'sessions')) for (const event of ['creating', 'updating', 'deleting']) table.hook(event, () => { throw Error('Forbidden non-session write'); });
    const { sessionId } = await f.insert(f.full);
    return { row: await f.db.sessions.get(sessionId), unchanged: before === await other(), count: await f.db.sessions.count() };
  });
  const row = result.row;
  expect(result.unchanged).toBe(true); expect(result.count).toBe(1);
  expect(row.cardioMetrics).toEqual({ ...full.measurements, provider: 'mapmywalk', providerWorkoutId: full.identity!.providerWorkoutId, source: full.provenance.source });
  expect(row.cardioEvidence.identity).toEqual({ ...full.identity, canonicalProvider: 'mapmywalk' });
  expect(row.cardioEvidence.estimates).toEqual(full.estimates); expect(row.cardioEvidence.observations).toEqual(full.observations);
  expect(row.notes).toBe(full.observations![0].text); expect(row.endedAt).toBeUndefined(); expect(row.prsJson).toBeUndefined();
});

test('missing measurements and classifications remain absent; date-only activities are completed without duration', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const { sessionId } = await f.insert(f.minimal());
    const row = await f.db.sessions.get(sessionId);
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const summary = buildCardioWalkSummary({ sessions: [row], sets: [], tracks: [], exercises: [], now: new Date('2026-12-07T12:00:00').getTime() });
    return { row, summary };
  });
  expect(result.row.activityType).toBeUndefined(); expect(result.row.conditioningIntent).toBeUndefined(); expect(result.row.endedAt).toBeUndefined();
  expect(result.row.cardioMetrics).toEqual({ source: 'Synthetic report' });
  expect(result.summary.normalizedWalks).toHaveLength(1); expect(result.summary.normalizedWalks[0].durationSeconds).toBeUndefined();
  expect(result.summary.normalizedWalks[0].activityType).toBeUndefined(); expect(result.summary.last7d.totalDurationSeconds).toBe(0);
});

test('absolute timestamps retain source offset, zone and precision without deriving unreported duration', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const candidate = { ...f.minimal(), timestamps: {
      start: { kind: 'instant', value: '2026-12-06T08:00:00.123456789-05:00', timeZone: 'America/New_York' },
      end: { kind: 'instant', value: '2026-12-06T09:00:00.123456789-05:00' } } };
    const { sessionId } = await f.insert(candidate);
    const row = await f.db.sessions.get(sessionId);
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    return { row, original: candidate.timestamps, event: buildCardioWalkSummary({ sessions: [row], sets: [], tracks: [], exercises: [] }).normalizedWalks[0] };
  });
  expect(result.row.startedAt).toBe(Date.parse('2026-12-06T13:00:00.123Z'));
  expect(result.row.cardioEvidence.observedTimestamps).toEqual(result.original);
  expect(result.row.cardioEvidence.storageAnchor).toBeUndefined(); expect(result.event.durationSeconds).toBeUndefined();
});

test('independent observed end and unresolved local start survive without anchor-derived duration', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const rows = [];
    for (const timestamps of [{ end: { kind: 'instant', value: '2026-12-06T08:30:00Z' } },
      { start: { kind: 'local', value: '2026-12-06T08:00:00', timeZone: 'America/New_York' }, end: { kind: 'local', value: '2026-12-06T09:00:00' } }]) {
      const { sessionId } = await f.insert({ ...f.minimal(), timestamps }); rows.push(await f.db.sessions.get(sessionId));
    }
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    return { rows, events: buildCardioWalkSummary({ sessions: rows, sets: [], tracks: [], exercises: [] }).normalizedWalks };
  });
  expect(result.rows[0].endedAt).toBe(Date.parse('2026-12-06T08:30:00Z'));
  expect(result.rows[0].cardioEvidence.observedTimestamps.start).toBeUndefined();
  expect(result.rows[1].cardioEvidence.storageAnchor.reason).toBe('unresolved_local_start');
  expect(result.rows[1].cardioEvidence.observedTimestamps.start.value).toBe('2026-12-06T08:00:00');
  expect(result.rows[1].endedAt).toBeUndefined();
  for (const event of result.events) expect(event.durationSeconds).toBeUndefined();
});

test('arbitrary proposed anchors are rejected instead of replacing the local-midday policy', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const review = await f.prepareCardioImport({ ...f.minimal(), proposedStorageAnchor: { epochMilliseconds: 1, reason: 'missing_observed_start', observed: false } });
    return { canCommit: review.canCommit, codes: review.diagnostics.map((d: any) => d.code), error: await f.rejected(() => f.commitCardioImport(review, f.confirmation(review))), count: await f.db.sessions.count() };
  });
  expect(result.canCommit).toBe(false); expect(result.codes).toContain('anchor_policy_mismatch'); expect(result.count).toBe(0);
});

test('confirmation must be explicit, current, unmodified and bound to the prepared object', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const review = await f.prepareCardioImport(f.minimal());
    const absent = await f.rejected(() => f.commitCardioImport(review, undefined));
    const falseConfirmation = await f.rejected(() => f.commitCardioImport(review, { ...f.confirmation(review), confirmed: false }));
    const revision = await f.rejected(() => f.commitCardioImport(review, { ...f.confirmation(review), revision: 'wrong' }));
    const cloned = await f.rejected(() => f.commitCardioImport(structuredClone(review), f.confirmation(review)));
    review.candidate.title = 'Changed after preview';
    const changed = await f.rejected(() => f.commitCardioImport(review, f.confirmation(review)));
    return { absent, falseConfirmation, revision, cloned, changed, count: await f.db.sessions.count() };
  });
  expect(result).toEqual({ absent: 'stale_confirmation', falseConfirmation: 'stale_confirmation', revision: 'stale_confirmation', cloned: 'stale_confirmation', changed: 'stale_confirmation', count: 0 });
});

test('one confirmation cannot be reused concurrently even without duplicate evidence', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const review = await f.prepareCardioImport(f.minimal());
    const outcomes = await Promise.allSettled([f.commitCardioImport(review, f.confirmation(review)), f.commitCardioImport(review, f.confirmation(review))]);
    return { successes: outcomes.filter((r: any) => r.status === 'fulfilled').length, count: await f.db.sessions.count() };
  });
  expect(result).toEqual({ successes: 1, count: 1 });
});

test('explicit external identity prevents duplicates across text and API sources with provider aliases', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    await f.insert(f.full);
    const before = await f.snapshot();
    const review = await f.prepareCardioImport({ ...f.full, identity: { ...f.full.identity, provider: 'mapmywalk' }, provenance: { method: 'api', source: 'Synthetic API' } });
    const error = await f.rejected(() => f.commitCardioImport(review, f.confirmation(review)));
    return { findings: review.duplicates, canCommit: review.canCommit, error, unchanged: before === await f.snapshot() };
  });
  expect(result.findings[0].kind).toBe('external_identity'); expect(result.canCommit).toBe(false); expect(result.unchanged).toBe(true);
});

test('MapMyWalk v7.1 import preserves mapped aggregates and repeated import writes no additional session', async ({ page }) => {
  const result = await page.evaluate(async providerPage => {
    const f = (window as any).__cardio;
    const { mapMyWalkPage } = await import('/src/domain/import/mapmywalkAdapter.ts');
    const candidate = mapMyWalkPage(providerPage as any)[0].candidate;
    const before = await f.db.sessions.count();
    const firstReview = await f.prepareCardioImport(candidate);
    const first = await f.commitCardioImport(firstReview, f.confirmation(firstReview));
    const saved = await f.db.sessions.get(first.sessionId);
    const beforeRepeat = await f.db.sessions.toArray();
    const repeated = await f.prepareCardioImport(candidate);
    const refused = await f.rejected(() => f.commitCardioImport(repeated, f.confirmation(repeated)));
    return { candidate, saved, refused, firstReview, before, after: await f.db.sessions.count(), unchanged: JSON.stringify(beforeRepeat) === JSON.stringify(await f.db.sessions.toArray()) };
  }, mapMyWalkFixture);
  expect(result.before).toBe(0); expect(result.after).toBe(1); expect(result.refused).toBe('blocked_review'); expect(result.unchanged).toBe(true);
  expect(result.saved.cardioMetrics).toMatchObject({
    distance: 2.93937025536, distanceUnit: 'km', activeDurationSeconds: 2044, elapsedDurationSeconds: 2054,
    energyKcal: 958136 / 4184, steps: 3808, avgHrBpm: 112, maxHrBpm: 136,
    provider: 'mapmywalk', providerWorkoutId: 'synthetic-workout-v71-001',
  });
  expect(result.saved.cardioEvidence.identity.namespace).toBe('mapmywalk-user:synthetic-user-v71-001');
});

test('MapMyWalk flags same-date legacy distance matches even when durations differ, including conditioning sets', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const { mapMyWalkWorkout } = await import('/src/domain/import/mapmywalkAdapter.ts');
    const legacy = [
      { date: '2026-11-12', km: 3.91, duration: 6400 },
      { date: '2026-11-11', km: 6.13, duration: 7300 },
      { date: '2026-11-10', km: 5.43, duration: 8100 },
      { date: '2026-11-05', km: 6.57, duration: 9200 },
    ];
    const ids: string[] = [];
    for (const [index, item] of legacy.entries()) {
      const id = `synthetic-legacy-cardio-${index}`; ids.push(id);
      await f.db.sessions.add({ id, templateName: 'Legacy Walk', activityType: 'walk', startedAt: new Date(`${item.date}T12:00:00`).getTime(),
        cardioMetrics: { distance: item.km, distanceUnit: 'km', durationSeconds: item.duration } });
    }
    await f.db.sessions.add({ id: 'synthetic-legacy-conditioning-walk', templateName: 'Legacy Walk', activityType: 'walk',
      startedAt: new Date('2026-11-01T12:00:00').getTime(), endedAt: new Date('2026-11-01T13:00:00').getTime() });
    await f.db.tracks.add({ id: 'synthetic-legacy-conditioning-track', exerciseId: 'synthetic-walk-exercise', displayName: 'Walking', trackType: 'conditioning', createdAt: 1 });
    await f.db.sets.add({ id: 'synthetic-legacy-conditioning-set', sessionId: 'synthetic-legacy-conditioning-walk', trackId: 'synthetic-legacy-conditioning-track',
      createdAt: 1, setType: 'working', distance: 6200, distanceUnit: 'm' });
    const inputs = [
      ...legacy.map((item, index) => ({ date: item.date, km: item.km, id: `synthetic-provider-${index}` })),
      { date: '2026-11-01', km: 6.2, id: 'synthetic-provider-conditioning' },
    ];
    const findings = [];
    for (const input of inputs) {
      const mapped = mapMyWalkWorkout({ name: 'Synthetic Walk', start_datetime: `${input.date}T12:10:00Z`,
        _links: { self: [{ id: input.id }], user: [{ id: 'synthetic-user' }] },
        aggregates: { distance_total: input.km * 1000, active_time_total: 2044, elapsed_time_total: 2054 } })!;
      const review = await f.prepareCardioImport(mapped.candidate);
      findings.push({ date: input.date, ids: review.duplicates.map((row: any) => row.sessionId), kinds: review.duplicates.map((row: any) => row.kind) });
    }
    return { findings, sessions: await f.db.sessions.count() };
  });
  expect(result.sessions).toBe(5);
  expect(result.findings).toEqual([
    { date: '2026-11-12', ids: ['synthetic-legacy-cardio-0'], kinds: ['heuristic'] },
    { date: '2026-11-11', ids: ['synthetic-legacy-cardio-1'], kinds: ['heuristic'] },
    { date: '2026-11-10', ids: ['synthetic-legacy-cardio-2'], kinds: ['heuristic'] },
    { date: '2026-11-05', ids: ['synthetic-legacy-cardio-3'], kinds: ['heuristic'] },
    { date: '2026-11-01', ids: ['synthetic-legacy-conditioning-walk'], kinds: ['heuristic'] },
  ]);
});

test('MapMyWalk commit rechecks legacy conditioning-set distance inside the transaction', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const { mapMyWalkWorkout } = await import('/src/domain/import/mapmywalkAdapter.ts');
    await f.db.sessions.add({ id: 'synthetic-set-walk', templateName: 'Legacy Walk', activityType: 'walk', startedAt: new Date('2026-11-01T12:00:00').getTime() });
    await f.db.tracks.add({ id: 'synthetic-set-track', exerciseId: 'synthetic-set-exercise', displayName: 'Walking', trackType: 'conditioning', createdAt: 1 });
    await f.db.sets.add({ id: 'synthetic-set-distance', sessionId: 'synthetic-set-walk', trackId: 'synthetic-set-track', createdAt: 1, setType: 'working', distance: 100, distanceUnit: 'm' });
    const mapped = mapMyWalkWorkout({ name: 'Synthetic Walk', start_datetime: '2026-11-01T12:10:00Z', _links: { self: [{ id: 'synthetic-stale-provider' }] },
      aggregates: { distance_total: 6200, active_time_total: 2044 } })!;
    const review = await f.prepareCardioImport(mapped.candidate);
    await f.db.sets.update('synthetic-set-distance', { distance: 6200 });
    const refused = await f.rejected(() => f.commitCardioImport(review, f.confirmation(review)));
    return { refused, sessions: await f.db.sessions.count() };
  });
  expect(result).toEqual({ refused: 'stale_database', sessions: 1 });
});

test('matching identity with conflicting measurements reports the fields and never overwrites', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; const first = await f.insert(f.full);
    const review = await f.prepareCardioImport({ ...f.full, measurements: { ...f.full.measurements, distance: 9 } });
    return { review, row: await f.db.sessions.get(first.sessionId), refused: await f.rejected(() => f.commitCardioImport(review, f.confirmation(review))) };
  });
  expect(result.review.duplicates[0].kind).toBe('identity_conflict'); expect(result.review.duplicates[0].conflictingFields).toContain('distance');
  expect(result.row.cardioMetrics.distance).toBe(full.measurements!.distance); expect(result.refused).toBe('blocked_review');
});

test('uncertain namespaces require review and distinct explicit namespaces never become deterministic matches', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; await f.insert(f.full);
    const uncertain = await f.prepareCardioImport({ ...f.full, identity: { provider: 'mapmywalk', providerWorkoutId: f.full.identity.providerWorkoutId } });
    const blocked = await f.rejected(() => f.commitCardioImport(uncertain, f.confirmation(uncertain, false)));
    const distinct = await f.prepareCardioImport({ ...f.full, identity: { ...f.full.identity, namespace: 'Synthetic-Account:B' } });
    return { uncertain: uncertain.duplicates.map((d: any) => d.kind), blocked, distinct: distinct.duplicates.map((d: any) => d.kind), distinctCanCommit: distinct.canCommit };
  });
  expect(result.uncertain).toEqual(['namespace_review']); expect(result.blocked).toBe('duplicate_review_required');
  expect(result.distinct).toEqual(['heuristic']); expect(result.distinctCanCommit).toBe(true);
});

test('provider workout IDs retain case, whitespace and punctuation rather than forming normalized duplicate keys', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; await f.insert(f.full);
    const candidate = { ...f.full, identity: { ...f.full.identity, providerWorkoutId: f.full.identity.providerWorkoutId.trim().toLowerCase() } };
    const review = await f.prepareCardioImport(candidate); await f.commitCardioImport(review, f.confirmation(review));
    return (await f.db.sessions.toArray()).map((row: any) => row.cardioMetrics.providerWorkoutId);
  });
  expect(result.sort()).toEqual([full.identity!.providerWorkoutId, full.identity!.providerWorkoutId!.trim().toLowerCase()].sort());
});

test('deterministic matches to deleted records and multiple deterministic matches block insertion', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; const { sessionId } = await f.insert(f.full);
    await f.db.sessions.update(sessionId, { deletedAt: 10 });
    const deleted = await f.prepareCardioImport(f.full);
    const row = await f.db.sessions.get(sessionId); await f.db.sessions.add({ ...row, id: 'synthetic-duplicate-corruption', deletedAt: undefined });
    const ambiguous = await f.prepareCardioImport(f.full);
    return { deleted, ambiguous, refused: await f.rejected(() => f.commitCardioImport(ambiguous, f.confirmation(ambiguous))), count: await f.db.sessions.count() };
  });
  expect(result.deleted.duplicates[0].kind).toBe('deleted_identity'); expect(result.deleted.canCommit).toBe(false);
  expect(result.ambiguous.diagnostics.map((d: any) => d.code)).toContain('ambiguous_external_identity'); expect(result.count).toBe(2);
});

test('heuristic duplicates need explicit review, including deleted matches, without rejecting separate activities', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; const candidate = { ...f.full, identity: undefined };
    const first = await f.insert(candidate); await f.db.sessions.update(first.sessionId, { deletedAt: 1 });
    const review = await f.prepareCardioImport(candidate);
    const blocked = await f.rejected(() => f.commitCardioImport(review, f.confirmation(review, false)));
    const inserted = await f.commitCardioImport(review, f.confirmation(review));
    return { findings: review.duplicates, blocked, inserted, deleted: (await f.db.sessions.get(first.sessionId)).deletedAt, count: await f.db.sessions.count() };
  });
  expect(result.findings[0]).toMatchObject({ kind: 'heuristic', deleted: true }); expect(result.blocked).toBe('duplicate_review_required');
  expect(result.deleted).toBe(1); expect(result.count).toBe(2);
});

test('concurrent preparations for the same confirmed identity serialize lookup and insertion', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const [a, b] = await Promise.all([f.prepareCardioImport(f.full), f.prepareCardioImport({ ...f.full, provenance: { method: 'api', source: 'Synthetic API' } })]);
    const outcomes = await Promise.allSettled([f.commitCardioImport(a, f.confirmation(a)), f.commitCardioImport(b, f.confirmation(b))]);
    return { successes: outcomes.filter((r: any) => r.status === 'fulfilled').length, count: await f.db.sessions.count() };
  });
  expect(result).toEqual({ successes: 1, count: 1 });
});

test('new heuristic findings and changed or deleted matching records invalidate stale confirmation', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; const candidate = { ...f.full, identity: undefined };
    const stale = await f.prepareCardioImport(candidate); const { sessionId } = await f.insert(candidate);
    const newFinding = await f.rejected(() => f.commitCardioImport(stale, f.confirmation(stale)));
    const changed = await f.prepareCardioImport(candidate); await f.db.sessions.update(sessionId, { notes: 'Changed evidence after preview' });
    const changedRecord = await f.rejected(() => f.commitCardioImport(changed, f.confirmation(changed)));
    const deleted = await f.prepareCardioImport(candidate); await f.db.sessions.update(sessionId, { deletedAt: 1 });
    const deletedRecord = await f.rejected(() => f.commitCardioImport(deleted, f.confirmation(deleted)));
    return { newFinding, changedRecord, deletedRecord, count: await f.db.sessions.count() };
  });
  expect(result).toEqual({ newFinding: 'stale_database', changedRecord: 'stale_database', deletedRecord: 'stale_database', count: 1 });
});

test('a failure after the actual add request rolls back completely', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; const before = await f.snapshot();
    const review = await f.prepareCardioImport(f.full);
    const original = f.db.sessions.add.bind(f.db.sessions);
    let added = false;
    f.db.sessions.add = async (...args: any[]) => { await original(...args); added = true; throw Error('Synthetic failure after insert'); };
    const error = await f.rejected(() => f.commitCardioImport(review, f.confirmation(review)));
    f.db.sessions.add = original;
    return { added, error, unchanged: before === await f.snapshot() };
  });
  expect(result).toEqual({ added: true, error: 'Synthetic failure after insert', unchanged: true });
});

test('same-day identical names/routes, no observed starts and shared midday anchors preserve all activities', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    for (const cardioIntent of ['fitness', 'fitness', 'recovery', 'recovery']) await f.insert({ ...f.full, identity: undefined, cardioIntent });
    // Even absent all comparable measurements, identical names/anchors impose no uniqueness.
    await f.insert(f.minimal()); await f.insert(f.minimal());
    const rows = await f.db.sessions.toArray();
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const summary = buildCardioWalkSummary({ sessions: rows, sets: [], tracks: [], exercises: [], now: new Date('2026-12-07T12:00:00').getTime() });
    return { ids: rows.map((s: any) => s.id), anchors: rows.map((s: any) => s.startedAt), dates: rows.map((s: any) => s.cardioEvidence.activityDate), summary };
  });
  expect(new Set(result.ids).size).toBe(6); expect(new Set(result.anchors).size).toBe(1); expect(new Set(result.dates).size).toBe(1);
  expect(result.summary.normalizedWalks).toHaveLength(6); expect(result.summary.dailySummaries[0].count).toBe(6);
  expect(result.summary.last7d.count).toBe(6); expect(result.summary.last7d.totalDurationSeconds).toBe(4 * 3600.125);
  expect(result.summary.normalizedWalks.filter((s: any) => s.conditioningIntent === 'fitness')).toHaveLength(2);
  expect(result.summary.normalizedWalks.filter((s: any) => s.conditioningIntent === 'recovery')).toHaveLength(2);
});

test('observed starts distinguish separate same-day walks; anchors never count as observed duplicate evidence', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    await f.insert({ ...f.minimal(), timestamps: { start: { kind: 'instant', value: '2026-12-06T08:00:00Z' } } });
    const later = await f.prepareCardioImport({ ...f.minimal(), timestamps: { start: { kind: 'instant', value: '2026-12-06T17:00:00Z' } } });
    await f.commitCardioImport(later, f.confirmation(later));
    const anchored = await f.prepareCardioImport(f.minimal());
    return { laterFindings: later.duplicates, anchorFindings: anchored.duplicates, count: await f.db.sessions.count() };
  });
  expect(result).toEqual({ laterFindings: [], anchorFindings: [], count: 2 });
});

test('backup download/restore and database reload preserve evidence and historical records exactly', async ({ page }) => {
  const original = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    await f.db.sessions.add({ id: 'synthetic-historical', templateName: 'Historic walk', activityType: 'walk', startedAt: 1, endedAt: 3600001 });
    const { sessionId } = await f.insert({ ...f.full, timestamps: { end: { kind: 'instant', value: '2026-12-06T09:00:00.123456789-05:00' } } });
    const before = await f.db.sessions.toArray(); f.db.close(); await f.db.open();
    return { before, reloaded: await f.db.sessions.toArray(), sessionId };
  });
  expect(original.reloaded).toEqual(original.before);
  const downloaded = page.waitForEvent('download');
  await page.evaluate(async () => (await import('/src/dbBackup.ts')).backupDbToDownload());
  const stream = await (await downloaded).createReadStream(); const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const backup = Buffer.concat(chunks).toString('utf8');
  expect(JSON.parse(backup).tables.sessions).toEqual(original.before);
  const restored = await page.evaluate(async text => {
    const f = (window as any).__cardio;
    await f.db.sessions.clear(); await (await import('/src/dbBackup.ts')).restoreDbFromJsonText(text);
    return { rows: await f.db.sessions.toArray(), duplicate: await f.prepareCardioImport(f.full), version: f.db.verno };
  }, backup);
  expect(restored.rows).toEqual(original.before); expect(restored.duplicate.canCommit).toBe(false); expect(restored.version).toBe(19);
});

test('cardio and raw CSV exports retain evidence and qualify anchors without inventing observed clock times', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; await f.insert(f.full);
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const { buildCardioExportText } = await import('/src/lib/cardio/buildCardioExportText.ts');
    const summary = buildCardioWalkSummary({ sessions: await f.db.sessions.toArray(), sets: [], tracks: [], exercises: [] });
    const { formatCardioEventDateTime } = await import('/src/lib/cardio/formatCardioWalk.ts');
    const zip = await (await import('/src/export.ts')).exportCSVsZip();
    return { text: buildCardioExportText(summary), date: formatCardioEventDateTime(summary.normalizedWalks[0]), zip: Array.from(new Uint8Array(await zip.arrayBuffer())) };
  });
  const archive = await JSZip.loadAsync(result.zip);
  const csv = await archive.files[Object.keys(archive.files).find(name => name.endsWith('/sessions.csv'))!].async('string');
  expect(result.text).toContain('confirmed activity date'); expect(result.text).toContain('"observed":false'); expect(result.text).toContain('"calculationBasis"');
  expect(result.date).toBe('2026-12-06 · Start not recorded'); expect(csv).toContain('cardioEvidence,cardioMetrics'); expect(csv).toContain('Synthetic-Account:A');
  const blocked = await page.evaluate(async csv => {
    const f = (window as any).__cardio; const before = await f.snapshot();
    const { importSessions } = await import('/src/import.ts');
    return { error: await f.rejected(() => importSessions(csv)), unchanged: before === await f.snapshot() };
  }, csv);
  expect(blocked.error).toContain('JSON database backup'); expect(blocked.unchanged).toBe(true);
});

test('historical timestamp-duration interpretation stays unchanged while new notes cannot fill missing measurements', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const old = { id: 'legacy', templateName: 'Historic walk', activityType: 'walk', startedAt: 1000, endedAt: 3601000, cardioMetrics: { distance: 2, distanceUnit: 'mi' } };
    await f.db.sessions.add(old);
    const { sessionId } = await f.insert({ ...f.minimal(), observations: [{ text: 'Average HR: 140\nPace: 10:00/mi', confirmed: true, source: 'Synthetic user note' }] });
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const summary = buildCardioWalkSummary({ sessions: await f.db.sessions.toArray(), sets: [], tracks: [], exercises: [] });
    return { old: summary.normalizedWalks.find((s: any) => s.sessionId === 'legacy'), fresh: summary.normalizedWalks.find((s: any) => s.sessionId === sessionId), retained: await f.db.sessions.get('legacy') };
  });
  expect(result.old.durationSeconds).toBe(3600); expect(result.old.paceSecondsPerMile).toBe(1800);
  expect(result.fresh.durationSeconds).toBeUndefined(); expect(result.fresh.avgHr).toBeUndefined(); expect(result.fresh.paceSecondsPerMile).toBeUndefined();
  expect(result.retained).not.toHaveProperty('cardioEvidence');
});

test('existing repair skips canonical activities without fabricating end times or linking strength templates', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; const { sessionId } = await f.insert(f.minimal());
    const before = await f.db.sessions.get(sessionId);
    await (await import('/src/fixImportedSessions.ts')).fixImportedSessions();
    return { before, after: await f.db.sessions.get(sessionId) };
  });
  expect(result.after).toEqual(result.before);
});

test('History and detail show metadata-only cardio as completed without a fabricated duration', async ({ page }) => {
  const id = await page.evaluate(async () => { const f = (window as any).__cardio; return (await f.insert(f.minimal())).sessionId; });
  await page.goto('/history');
  await expect(page.getByTestId(`history-template:${id}`)).toBeVisible();
  await expect(page.getByTestId('history-inprogress-list').getByTestId(`history-template:${id}`)).toHaveCount(0);
  await expect(page.getByTestId(`history-date:${id}`)).toHaveText('2026-12-06');
  await page.goto(`/session/${id}`);
  await expect(page.getByTestId('session-date')).toHaveText('2026-12-06 · Start not recorded');
  await expect(page.getByTestId('session-duration')).toContainText('—');
});

test('date-only anchors do not enter precise cardio-strength temporal pairing', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; await f.insert(f.full);
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const { buildCardioStrengthInterferenceContext } = await import('/src/lib/coachExport/cardioStrengthInterferenceContext.ts');
    const events = buildCardioWalkSummary({ sessions: await f.db.sessions.toArray(), sets: [], tracks: [], exercises: [] }).normalizedWalks;
    const at = events[0].startedAt + 3600000;
    return buildCardioStrengthInterferenceContext({ asOf: at + 1, sessions: [{ id: 'strength', startedAt: at, endedAt: at + 1 }],
      sets: [{ id: 'set', sessionId: 'strength', trackId: 'track', createdAt: at, completedAt: at, setType: 'working', weight: 100, reps: 8 }],
      tracks: [{ id: 'track', exerciseId: 'bench', displayName: 'Bench', trackType: 'strength' }], exercises: [{ id: 'bench', name: 'Bench', normalizedName: 'bench', createdAt: 1 }], cardioEvents: events });
  });
  expect(result.observations).toHaveLength(0);
});

test('confirmed calendar dates aggregate before midday and same-day anchor order never implies progression', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio;
    const candidate = { ...f.full, identity: undefined, measurements: { ...f.full.measurements,
      heartRateZones: { source: 'MapMyWalk display', zones: [{ zone: 3, seconds: 1200 }] } },
      estimates: f.full.estimates.filter((e: any) => e.field !== 'heartRateZoneSeconds') };
    await f.insert(candidate); await f.insert(candidate);
    const asOf = new Date('2026-12-06T09:00:00').getTime();
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const summary = buildCardioWalkSummary({ sessions: await f.db.sessions.toArray(), sets: [], tracks: [], exercises: [], now: asOf });
    const { buildAerobicBaseContext } = await import('/src/lib/cardio/aerobicBaseContext.ts');
    const { buildCardioProgressionContext } = await import('/src/lib/cardio/cardioProgressionContext.ts');
    return { summary, aerobic: buildAerobicBaseContext(summary.normalizedWalks, { asOf }), progression: buildCardioProgressionContext(summary.normalizedWalks, { asOf }) };
  });
  expect(result.summary.last7d.count).toBe(2);
  expect(result.aerobic.currentWeekToDate.totalCardioSessions).toBe(2);
  expect(result.aerobic.currentWeekToDate.totalAerobicBaseSeconds).toBe(2400);
  expect(result.progression.groups[0].direction).toBe('insufficient_context');
  expect(result.progression.groups[0].paceDifferenceSecondsPerMile).toBeUndefined();
});

test('the persistence dependency graph contains no strength PR evaluation or workout parser', async () => {
  const graph = await build({ entryPoints: ['src/lib/cardio/cardioImport.ts'], bundle: true, write: false, metafile: true,
    platform: 'browser', format: 'esm', define: { 'import.meta.env.DEV': 'false' } });
  expect(Object.keys(graph.metafile!.inputs).filter(name => /(^|\/)(prs\.ts|strength\/|ifWorkoutV2|PasteWorkoutPage|importSession\.ts)/.test(name))).toEqual([]);
});

test('new missing cardio intent is exported separately without changing historical untagged grouping', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const f = (window as any).__cardio; await f.insert(f.minimal());
    const { buildCardioWalkSummary } = await import('/src/lib/cardio/buildCardioWalkSummary.ts');
    const { buildCardioExportText } = await import('/src/lib/cardio/buildCardioExportText.ts');
    return buildCardioExportText(buildCardioWalkSummary({ sessions: await f.db.sessions.toArray(), sets: [], tracks: [], exercises: [] }));
  });
  expect(result).toContain('Intent unspecified: 1 activity');
  expect(result).toContain('Fitness + untagged: 0 activities');
});
