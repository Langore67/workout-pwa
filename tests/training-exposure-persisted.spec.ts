import { expect, test } from '@playwright/test';
import { buildTrainingExposureContext, buildTrainingExposureEventSource } from '../src/domain/training/trainingExposureContext';
import { resolvePersistedMovementTaxonomy } from '../src/domain/training/persistedMovementTaxonomy';
import { buildDualMovementClassificationDiagnostic } from '../src/domain/training/movementTaxonomyDiagnostic';

const asOf = new Date(2026, 10, 27, 8, 51).getTime();
const metadata = (patch: Record<string, unknown> = {}) => ({ taxonomyVersion: '1.1.0', disposition: 'pattern', pattern: 'vertical_pull', exerciseLaterality: 'bilateral', provenance: 'reviewed_catalog_mapping', ...patch });
function fixture(exercises: any[], overrides: Record<string, unknown> = {}) {
  const tracks = exercises.map(e => ({ id: `t-${e.id}`, exerciseId: e.id, trackType: 'strength' }));
  return {
    asOf, sessions: [{ id: 'session', startedAt: asOf - 7200000, endedAt: asOf - 3600000 }],
    exercises: exercises.map(e => ({ name: e.id, normalizedName: e.id, equipmentTags: [], createdAt: 1, ...e })),
    tracks, sets: tracks.map(t => ({ id: `s-${t.id}`, sessionId: 'session', trackId: t.id, setType: 'working', reps: 8, completedAt: asOf - 3600000 })),
    ...overrides,
  } as any;
}

test('persisted resolver validates versions and conflicts without legacy repair', () => {
  expect(resolvePersistedMovementTaxonomy(metadata())).toMatchObject({ state: 'classified', pattern: 'vertical_pull', family: 'pull', provenance: 'reviewed_catalog_mapping', laterality: { exercise: 'bilateral', performedSet: 'unknown' } });
  expect(resolvePersistedMovementTaxonomy(undefined).state).toBe('missing');
  for (const value of [null, 'pull', metadata({ taxonomyVersion: 'future' }), metadata({ pattern: 'not_a_pattern' })]) expect(resolvePersistedMovementTaxonomy(value).state).toBe('invalid');
  expect(resolvePersistedMovementTaxonomy(metadata({ family: 'push' })).state).toBe('conflicting');
});

test('specific patterns, broad-only evidence and accessories reconcile without compound inflation', () => {
  const data = fixture([
    { id: 'pull', movementPattern: 'pull', movementTaxonomy: metadata() },
    { id: 'broad', movementPattern: 'pull' },
    { id: 'curl', movementPattern: 'pull', movementTaxonomy: metadata({ disposition: 'accessory', pattern: undefined, exerciseLaterality: 'unknown' }) },
  ]);
  const window = buildTrainingExposureContext(data).windows.currentWeekToDate;
  expect(window.taxonomy.accounting).toMatchObject({ pattern: 1, broad_only: 1, accessory: 1 });
  expect(window.taxonomy.specificPatternQualifying).toEqual({ vertical_pull: 1 });
  expect(window.taxonomy.compoundFamilyRollups).toEqual({ pull: 1 });
  expect(window.taxonomy.broadFamilyOnlyQualifying).toEqual({ pull: 1 });
  expect(window.taxonomy.qualifyingProvenance).toEqual({ reviewed_catalog_mapping: 2, legacy_broad_metadata: 1 });
  expect(window.movementPatterns.reduce((sum, row) => sum + row.qualifyingSets, 0)).toBe(2);
  expect(window.movementPatterns.map(row => row.classificationLevel).sort()).toEqual(['broad_only', 'specific_pattern']);
  const diagnostic = buildDualMovementClassificationDiagnostic({ events: buildTrainingExposureEventSource(data).events, candidateMappings: [], classificationMode: 'resolved_events', asOf });
  expect(diagnostic.periods[0]).toMatchObject({ mappedCanonicalExerciseCount: 2, mappedQualifyingSetCount: 2, observedCanonicalExerciseCount: 3 });
});

test('legacy name fallback retains its provenance; invalid persisted evidence cannot silently fall back', () => {
  const source = buildTrainingExposureEventSource(fixture([
    { id: 'fallback', name: 'Push Up' },
    { id: 'invalid', movementPattern: 'pull', movementTaxonomy: metadata({ taxonomyVersion: 'future' }) },
    { id: 'unknown', name: 'Unmapped identity' },
  ]));
  expect(source.events[0]).toMatchObject({ classificationOrigin: 'legacy', movementClassification: { pattern: 'horizontal_push', provenance: 'legacy_name_fallback' } });
  expect(source.events[1]).toMatchObject({ movementPattern: 'pull', classificationOrigin: 'persisted', movementClassification: { state: 'invalid' } });
  expect(source.events[2].movementClassification?.state).toBe('missing');
});

test('canonical terminal identity wins and unresolved references remain explicit', () => {
  const data = fixture([
    { id: 'canonical', movementPattern: 'pull', movementTaxonomy: metadata() },
    { id: 'alias', mergedIntoExerciseId: 'canonical', movementTaxonomy: metadata({ pattern: 'horizontal_push' }) },
    { id: 'broken', mergedIntoExerciseId: 'absent' },
  ]);
  const events = buildTrainingExposureEventSource(data).events;
  expect(events[1]).toMatchObject({ canonicalExerciseId: 'canonical', movementClassification: { pattern: 'vertical_pull' } });
  expect(events[2].canonicalExerciseId).toBeUndefined();
  expect(buildTrainingExposureContext(data).windows.currentWeekToDate.taxonomy.accounting).toMatchObject({ pattern: 2, unresolved_identity: 1 });
});

test('corrective, technique, warmup, conditioning and laterality boundaries preserve performed accounting', () => {
  const data = fixture([
    { id: 'scap', movementTaxonomy: metadata() },
    { id: 'one-arm', movementTaxonomy: metadata({ pattern: 'vertical_push', exerciseLaterality: 'unilateral' }) },
    { id: 'side', name: 'Step Up - Left', movementTaxonomy: metadata({ pattern: 'lunge', exerciseLaterality: 'unilateral' }) },
  ]);
  data.sets.push({ ...data.sets[0], id: 'warmup', setType: 'warmup' });
  data.sets.push({ ...data.sets[1], id: 'conditioning', notes: 'set_type=conditioning' });
  data.sets.push({ ...data.sets[1], id: 'technique', notes: 'set_type=technique' });
  data.tracks[0].trackType = 'corrective';
  const before = JSON.stringify(data);
  const window = buildTrainingExposureContext(data).windows.currentWeekToDate;
  expect(window.taxonomy.qualifyingSetCount).toBe(2);
  expect(window.taxonomy.specificPatternQualifying).toEqual({ vertical_push: 1, lunge: 1 });
  expect(window.taxonomy.specificPatternControls).toEqual({ vertical_pull: 1, vertical_push: 1 });
  expect(window.movementPatterns.find(row => row.movementPattern === 'vertical_push')?.unilateralSideSets).toBe(0);
  expect(window.movementPatterns.find(row => row.movementPattern === 'lunge')?.unilateralSideSets).toBe(1);
  expect(JSON.stringify(data)).toBe(before);
});

test('independent patterns avoid forced family rollups and all six windows reconcile', () => {
  const data = fixture(['core', 'anti_rotation', 'glute_extension'].map(id => ({ id, movementPattern: 'carry', movementTaxonomy: metadata({ pattern: id }) })));
  const context = buildTrainingExposureContext(data);
  expect(Object.values(context.windows)).toHaveLength(6);
  expect(context.windows.currentWeekToDate.taxonomy.compoundFamilyRollups).toEqual({});
  for (const window of Object.values(context.windows)) {
    expect(Object.values(window.taxonomy.accounting).reduce((sum, n) => sum + n, 0)).toBe(window.taxonomy.qualifyingSetCount);
    expect(Object.values(window.taxonomy.controlAccounting).reduce((sum, n) => sum + n, 0)).toBe(window.taxonomy.controlExposureCount);
  }
});
