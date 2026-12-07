import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import type { CanonicalCardioActivity } from '../src/lib/cardio/canonicalCardioActivity';
import { validateCanonicalCardioActivity as validate } from '../src/lib/cardio/validateCanonicalCardioActivity';
import { parseStructuredCardioMetrics } from '../src/lib/cardio/cardioMetrics';
import { CARDIO_ACTIVITY_TYPES } from '../src/lib/cardio/cardioActivityType';
import { CARDIO_INTENTS } from '../src/lib/cardio/cardioIntent';

const minimal = (): CanonicalCardioActivity => ({ candidateVersion: '1.0', title: 'Synthetic completed cardio',
  activityDate: '2026-12-06', provenance: { method: 'manual', source: 'Synthetic confirmed report' } });
const full = (): CanonicalCardioActivity => ({ ...minimal(), activityType: 'walk', cardioIntent: 'recovery', cardioFormat: 'continuous',
  measurements: { distance: 3.4212345, distanceUnit: 'mi', activeDurationSeconds: 3600.125, elapsedDurationSeconds: 3794.875,
    durationSeconds: 3650.25, avgHrBpm: 118, maxHrBpm: 136, elevationGain: 185.125, elevationUnit: 'ft',
    routeId: ' SYNTHETIC-Route:001 ', routeName: 'Synthetic route', steps: 7214, stepsSource: 'recorded', energyKcal: 401.125,
    heartRateZones: { source: 'Synthetic displayed zone summary', zones: [{ zone: 2, seconds: 540.125 }, { zone: 1, seconds: 1080.5 }] } },
  timestamps: { start: { kind: 'instant', value: '2026-12-06T08:00:00.123456789-05:00' }, end: { kind: 'instant', value: '2026-12-06T09:03:14.998456789-05:00' } },
  identity: { provider: 'MapMyWalk', providerWorkoutId: '  AbC/001:XYZ_09  ', namespace: ' SyntheticAccount:CaseSensitive ' },
  estimates: [{ field: 'energyKcal', status: 'estimated', source: 'Synthetic device summary', calculationBasis: 'Provider energy model reported by the source.' }],
  observations: [{ text: '  Confirmed synthetic observation.\nPreserve wording.  ', confirmed: true, source: 'Synthetic user report' }],
});
const errors = (value: unknown) => validate(value).diagnostics.filter(d => d.severity === 'error');

test('all supported fields, units, precision, opaque identities and observations survive validation unchanged', () => {
  const source = full(), before = structuredClone(source);
  const result = validate(source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw Error(JSON.stringify(result.diagnostics));
  expect(result.candidate).toEqual(before);
  expect(result.distanceMeters).toBe(3.4212345 * 1609.344);
  expect(source).toEqual(before);
  result.candidate.measurements!.heartRateZones!.zones[0].seconds = 1;
  expect(source).toEqual(before);
});

test('kilometres, metres of elevation, intervals, zero elevation and zero estimated energy are retained', () => {
  const source = full();
  source.cardioFormat = 'intervals';
  source.measurements = { distance: 1.23456789, distanceUnit: 'km', elevationGain: 0, elevationUnit: 'm', energyKcal: 0 };
  const result = validate(source);
  expect(result).toMatchObject({ ok: true, candidate: source, distanceMeters: 1234.5678899999998 });
});

test('missing evidence stays missing with no sets, invented measurements, IDs, classifications or timestamps', () => {
  const source = minimal();
  expect(validate(source)).toEqual({ ok: true, candidate: source, diagnostics: [] });
});

test('every activity type and intent combination is independent of source and format', () => {
  for (const activityType of CARDIO_ACTIVITY_TYPES) for (const cardioIntent of CARDIO_INTENTS) for (const method of ['text', 'api', 'manual'] as const) {
    const source = { ...minimal(), activityType, cardioIntent, provenance: { method, source: 'Synthetic source' } };
    expect(validate(source)).toEqual({ ok: true, candidate: source, diagnostics: [] });
  }
  expect(validate({ ...minimal(), activityType: 'run' })).toMatchObject({ ok: true, candidate: { activityType: 'run' } });
  expect(validate({ ...minimal(), cardioIntent: 'adventure' })).toMatchObject({ ok: true, candidate: { cardioIntent: 'adventure' } });
  for (const patch of [{ activityType: 'walking' }, { cardioIntent: 'conditioning' }, { cardioFormat: 'tempo' }]) expect(errors({ ...minimal(), ...patch })).not.toHaveLength(0);
});

test('runtime validation rejects unsupported units, orphan units and malformed measurement values', () => {
  const cases = [{ distance: 2, distanceUnit: 'm' }, { distance: 2, distanceUnit: 'yards' }, { distance: 2 }, { distanceUnit: 'mi' },
    { elevationGain: 2, elevationUnit: 'km' }, { elevationGain: 2 }, { elevationUnit: 'ft' }, { distance: '2', distanceUnit: 'km' },
    { distance: NaN, distanceUnit: 'mi' }, { distance: Infinity, distanceUnit: 'km' }, { distance: -1, distanceUnit: 'mi' },
    { distance: 0, distanceUnit: 'mi' }, { steps: 0 }, { steps: 1.5 }, { steps: Number.MAX_SAFE_INTEGER + 1 }, { durationSeconds: null },
    { activeDurationSeconds: 0 }, { elapsedDurationSeconds: -1 }, { durationSeconds: Infinity }, { avgHrBpm: 301 }, { maxHrBpm: 1.5 },
    { avgHrBpm: 140, maxHrBpm: 120 }, { energyKcal: -1 }, { stepsSource: 'estimated' }, { heartRateZones: null },
    { heartRateZones: { zones: [] } }, { heartRateZones: { zones: [{ zone: 1, seconds: 10 }, { zone: 1, seconds: 20 }] } },
    { heartRateZones: { zones: [{ zone: 0, seconds: 10 }] } }, { heartRateZones: { zones: [{ zone: 1, seconds: 0 }] } },
    { heartRateZones: { zones: [null] } }, { heartRateZones: { zones: Array(1) } }, { routeName: ' ' }];
  for (const measurements of cases) expect(errors({ ...minimal(), measurements }), JSON.stringify(measurements)).not.toHaveLength(0);
});

test('contradictory durations block without modifying either value; legacy duration stays independent', () => {
  const source = { ...minimal(), measurements: { activeDurationSeconds: 100, elapsedDurationSeconds: 90 } };
  expect(errors(source)).toContainEqual(expect.objectContaining({ code: 'duration_conflict' }));
  expect(source.measurements).toEqual({ activeDurationSeconds: 100, elapsedDurationSeconds: 90 });
  expect(validate({ ...minimal(), measurements: { activeDurationSeconds: 90, durationSeconds: 100 } }).ok).toBe(true);
});

test('unknown fields at every boundary block rather than disappearing', () => {
  for (const patch of [{ speed: 10 }, { measurements: { cadence: 90 } }, { identity: { provider: 'source', token: 'synthetic-placeholder' } },
    { provenance: { method: 'api', source: 'synthetic', payload: {} } },
    { measurements: { heartRateZones: { zones: [{ zone: 1, seconds: 10, percentage: 25 }] } } }]) {
    expect(errors({ ...minimal(), ...patch })).toContainEqual(expect.objectContaining({ code: 'unsupported_field' }));
  }
});

test('date, required metadata and malformed runtime objects produce actionable diagnostics', () => {
  for (const value of [null, [], 42, new Date(), {}, { ...minimal(), candidateVersion: '2' }, { ...minimal(), title: ' ' },
    { ...minimal(), activityDate: '2026-02-30' }, { ...minimal(), activityDate: '2025-02-29' }, { ...minimal(), provenance: null }]) {
    const result = validate(value);
    expect(result.ok).toBe(false);
    for (const issue of result.diagnostics) { expect(issue.code).toBeTruthy(); expect(issue.message).toBeTruthy(); expect(typeof issue.path).toBe('string'); }
  }
  expect(validate({ ...minimal(), activityDate: '2024-02-29' }).ok).toBe(true);
});

test('provider IDs and namespaces remain opaque; incomplete identity is never synthesized', () => {
  const identity = full().identity;
  expect(validate({ ...minimal(), identity })).toMatchObject({ ok: true, candidate: { identity } });
  expect(validate({ ...minimal(), identity: { provider: 'MapMyWalk' } })).toMatchObject({ ok: true, candidate: { identity: { provider: 'MapMyWalk' } } });
  for (const identity of [{ provider: '' }, { provider: 'MapMyWalk', providerWorkoutId: 123 }, { provider: 'MapMyWalk', providerWorkoutId: ' ' }, { providerWorkoutId: 'abc' }, { provider: 'MapMyWalk', namespace: ' ' }]) expect(errors({ ...minimal(), identity })).not.toHaveLength(0);
});

test('source-backed estimates require explicit status, source, basis and an existing measurement', () => {
  for (const estimate of [{ field: 'steps' }, { field: 'steps', status: 'estimated', source: '', calculationBasis: 'basis' },
    { field: 'steps', status: 'estimated', source: 'source', calculationBasis: '' },
    { field: 'distance', status: 'estimated', source: 'source', calculationBasis: 'basis' }]) {
    expect(errors({ ...minimal(), measurements: { steps: 20 }, estimates: [estimate] })).not.toHaveLength(0);
  }
  const estimate = { field: 'steps' as const, status: 'estimated' as const, source: 'Synthetic device', calculationBasis: 'Source reported stride model.' };
  expect(validate({ ...minimal(), measurements: { steps: 20, stepsSource: 'estimated' }, estimates: [estimate] }).ok).toBe(true);
  expect(errors({ ...minimal(), measurements: { steps: 20, stepsSource: 'estimated' } })).toContainEqual(expect.objectContaining({ code: 'missing_estimate_provenance' }));
  expect(errors({ ...minimal(), measurements: { steps: 20, stepsSource: 'recorded' }, estimates: [estimate] })).toContainEqual(expect.objectContaining({ code: 'estimate_conflict' }));
  expect(errors({ ...minimal(), measurements: { steps: 20 }, estimates: [estimate, estimate] })).toContainEqual(expect.objectContaining({ code: 'duplicate_estimate' }));
  expect(errors({ ...minimal(), measurements: { energyKcal: 200 } })).toContainEqual(expect.objectContaining({ code: 'missing_estimate_provenance' }));
});

test('each supported numeric field can carry explicit estimate provenance without losing precision', () => {
  const source = full();
  for (const field of ['distance', 'activeDurationSeconds', 'elapsedDurationSeconds', 'durationSeconds', 'avgHrBpm', 'maxHrBpm', 'elevationGain', 'steps'] as const) {
    const candidate = structuredClone(source);
    if (field === 'steps') candidate.measurements!.stepsSource = 'estimated';
    candidate.estimates!.push({ field, status: 'estimated', source: 'Synthetic source', calculationBasis: 'Source-backed illustrative calculation.' });
    expect(validate(candidate)).toMatchObject({ ok: true, candidate });
  }
});

test('zone estimates retain explicit zone-specific provenance and reject orphan or unsupported estimates', () => {
  const source = full();
  source.estimates!.push({ field: 'heartRateZoneSeconds', zone: 2, status: 'estimated', source: 'Synthetic displayed percentages', calculationBasis: '15 percent of 3600 seconds, source-backed approximation.' });
  expect(validate(source)).toMatchObject({ ok: true, candidate: source });
  source.estimates![1] = { ...source.estimates![1], zone: 9 } as any;
  expect(errors(source)).toContainEqual(expect.objectContaining({ code: 'orphan_estimate' }));
  expect(errors({ ...minimal(), estimates: [{ field: 'cadence', status: 'estimated', source: 'source', calculationBasis: 'basis' }] })).toContainEqual(expect.objectContaining({ code: 'unsupported_field' }));
});

test('timestamp evidence preserves offsets and submillisecond precision with absolute ordering', () => {
  const source = full();
  source.timestamps!.start = { ...source.timestamps!.start!, timeZone: 'America/New_York' };
  expect(validate(source)).toMatchObject({ ok: true, candidate: { timestamps: source.timestamps } });
  expect(validate(source).diagnostics).toContainEqual(expect.objectContaining({ code: 'zone_context_not_reconciled', severity: 'warning' }));
  source.timestamps = { start: { kind: 'instant', value: '2026-12-06T08:00:00.000000002-05:00' }, end: { kind: 'instant', value: '2026-12-06T13:00:00.000000001Z' } };
  expect(errors(source)).toContainEqual(expect.objectContaining({ code: 'timestamp_order' }));
});

test('invalid instants, ambiguous timestamp kinds and unsupported time zones block explicitly', () => {
  for (const start of [{ kind: 'instant', value: '2026-12-06T08:00:00' }, { kind: 'instant', value: '2026-02-30T08:00:00Z' },
    { kind: 'instant', value: '2026-12-06T24:00:00Z' }, { kind: 'instant', value: '2026-12-06T08:60:00Z' },
    { kind: 'instant', value: '2026-12-06T08:00:00+99:00' }, { kind: 'local', value: '2026-12-06T08:00:00Z' },
    { kind: 'local', value: '2026-12-06T08:00:00', timeZone: 'Not/AZone' }, null]) expect(errors({ ...minimal(), timestamps: { start } })).not.toHaveLength(0);
});

test('local timestamps remain unresolved evidence and anchors never become measurements', () => {
  const local = { ...minimal(), timestamps: { end: { kind: 'local', value: '2026-12-06T10:00:00', timeZone: 'America/New_York' } },
    proposedStorageAnchor: { epochMilliseconds: 1796558400000, observed: false, reason: 'missing_observed_start' } };
  const result = validate(local);
  expect(result).toMatchObject({ ok: true, candidate: local });
  expect(result.diagnostics.map(d => d.code)).toEqual(['local_timestamp_unresolved', 'storage_proposal_only']);
  if (result.ok) { expect(result.candidate.timestamps?.start).toBeUndefined(); expect(result.candidate.measurements).toBeUndefined(); }
  for (const anchor of [{ ...local.proposedStorageAnchor, observed: true }, { ...local.proposedStorageAnchor, epochMilliseconds: Infinity },
    { ...local.proposedStorageAnchor, epochMilliseconds: 1.5 }]) expect(errors({ ...minimal(), proposedStorageAnchor: anchor })).not.toHaveLength(0);
  expect(errors({ ...full(), proposedStorageAnchor: local.proposedStorageAnchor })).toContainEqual(expect.objectContaining({ code: 'anchor_conflict' }));
});

test('unconfirmed observations and adapter-reported unsupported measurements block', () => {
  expect(errors({ ...minimal(), observations: [{ text: 'Unconfirmed', source: 'Synthetic', confirmed: false }] })).toContainEqual(expect.objectContaining({ code: 'unconfirmed_observation' }));
  const diagnostic = { severity: 'error' as const, path: 'source.line.9', code: 'unsupported_measurement', message: 'Cadence is unsupported; retain the source and resolve it before importing.' };
  expect(validate({ ...minimal(), inputDiagnostics: [diagnostic] })).toMatchObject({ ok: false, diagnostics: [diagnostic] });
  expect(validate({ ...minimal(), inputDiagnostics: [{ ...diagnostic, severity: 'warning', code: 'identical_metadata', message: 'Identical metadata repeated.' }] }).ok).toBe(true);
});

test('equivalent text-derived and API-shaped candidates share validation, independent of ingestion source', () => {
  // Test-only mapping; this slice adds no production text/API adapter.
  const parsed = parseStructuredCardioMetrics('Distance: 2.125 km\nActive Duration: 30:00\nAverage HR: 120 bpm');
  expect(parsed.issues).toEqual([]);
  const fromText = validate({ ...minimal(), measurements: parsed.metrics, provenance: { method: 'text', source: 'Synthetic confirmed activity' } });
  const fromApi = validate({ ...minimal(), measurements: { distance: 2.125, distanceUnit: 'km', activeDurationSeconds: 1800, avgHrBpm: 120 }, provenance: { method: 'api', source: 'Synthetic confirmed activity' } });
  expect(fromText.ok && fromApi.ok).toBe(true);
  if (fromText.ok && fromApi.ok) { expect(fromText.candidate.measurements).toEqual(fromApi.candidate.measurements); expect(fromText.distanceMeters).toBe(fromApi.distanceMeters); expect(fromText.diagnostics).toEqual(fromApi.diagnostics); }
});

test('the dependency graph excludes persistence, existing workout importers and application readers', async () => {
  const graph = await build({ entryPoints: ['src/lib/cardio/validateCanonicalCardioActivity.ts'], bundle: true, write: false, metafile: true, platform: 'node' });
  expect(Object.keys(graph.metafile!.inputs).sort()).toEqual([
    'src/lib/cardio/cardioActivityType.ts', 'src/lib/cardio/cardioFormat.ts', 'src/lib/cardio/cardioIntent.ts',
    'src/lib/cardio/cardioMetrics.ts', 'src/lib/cardio/validateCanonicalCardioActivity.ts',
  ]);
});

test('browser validation leaves every database table unchanged and performs no writes', async ({ page }) => {
  await page.route('**/__canonical-cardio', route => route.fulfill({ contentType: 'text/html', body: 'Synthetic validation isolation' }));
  await page.goto('/__canonical-cardio');
  const result = await page.evaluate(async source => {
    const { db } = await import('/src/db.ts');
    const { validateCanonicalCardioActivity } = await import('/src/lib/cardio/validateCanonicalCardioActivity.ts');
    await db.open();
    await db.app_meta.put({ key: 'synthetic-cardio-sentinel', valueJson: '"unchanged"', updatedAt: 1 });
    const snapshot = async () => JSON.stringify(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()])));
    const before = await snapshot();
    let writes = 0;
    for (const table of db.tables) for (const event of ['creating', 'updating', 'deleting'] as const) table.hook(event, () => { writes++; throw Error('Validation attempted a database write'); });
    const valid = validateCanonicalCardioActivity(source);
    const invalid = validateCanonicalCardioActivity({ ...source, measurements: { distance: -1, distanceUnit: 'mi' } });
    return { valid: valid.ok, invalid: invalid.ok, writes, unchanged: before === await snapshot() };
  }, full());
  expect(result).toEqual({ valid: true, invalid: false, writes: 0, unchanged: true });
});
