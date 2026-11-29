import { test, expect } from '@playwright/test';
import {
  TRAINING_OBJECTIVES, TRAINING_EXPOSURE_CLASSES, validateTechniqueDesignation,
  resolvePerformedTrainingContract, decideTrainingEligibility, describeLegacyPerformedIntent,
  compareExecutionStandards, type TechniqueDesignation, type ExecutionStandard,
} from '../src/domain/sets/techniqueTrainingContract';
import { resolvePerformedSetIntent } from '../src/domain/sets/performedSetIntent';

const cohort = (cohortId: string, exerciseId = 'rdl'): ExecutionStandard => ({ kind: 'cohort', cohortId, exerciseId });
const ordinary: TechniqueDesignation = { objective: 'ordinary', exposure: 'productive' };
const technique: TechniqueDesignation = { objective: 'technique_development', exposure: 'productive' };
const practice: TechniqueDesignation = { objective: 'technique_development', exposure: 'practice' };
function resolve(performedExercise?: unknown, setOverride?: unknown, extra: Record<string, unknown> = {}) {
  return resolvePerformedTrainingContract({ exerciseId: 'rdl', set: { setType: 'working' }, track: { trackType: 'hypertrophy' }, performedExercise, setOverride, ...extra });
}

test('minimal exact vocabularies and runtime validation, without repair', () => {
  expect(TRAINING_OBJECTIVES).toEqual(['ordinary', 'technique_development', 'unspecified']);
  expect(TRAINING_EXPOSURE_CLASSES).toEqual(['productive', 'practice', 'control', 'conditioning', 'test']);
  for (const objective of TRAINING_OBJECTIVES) expect(validateTechniqueDesignation({ objective }).state).toBe('valid');
  for (const exposure of TRAINING_EXPOSURE_CLASSES) expect(validateTechniqueDesignation({ exposure }).state).toBe('valid');
  expect(validateTechniqueDesignation(undefined).state).toBe('missing');
  for (const value of [null, [], new Date(), new Map(), '', { objective: 'Technique' }, { exposure: 'hard' }, { objective: undefined }, { rir: 2 }, { reason: 'hamstrings' }, { executionStandard: { kind: 'cohort', cohortId: 'x' } }, { executionStandard: { kind: 'unknown', cohortId: 'x' } }]) {
    expect(validateTechniqueDesignation(value).state).toBe('invalid');
  }
});

test('RDL ordinary135x12@3, productive technique125x12@2, and practice45x10 are separate', () => {
  const rows = [
    { designation: ordinary, weight: 135, reps: 12, rir: 3, exposure: 'potentially_eligible', comparison: 'potentially_eligible' },
    { designation: technique, weight: 125, reps: 12, rir: 2, exposure: 'potentially_eligible', comparison: 'excluded' },
    { designation: practice, weight: 45, reps: 10, rir: undefined, exposure: 'excluded', comparison: 'excluded' },
  ];
  for (const row of rows) {
    const result = resolve(row.designation, undefined, { set: { setType: 'working', weight: row.weight, reps: row.reps, rir: row.rir } });
    expect(result.setType).toBe('working');
    expect(decideTrainingEligibility(result)).toMatchObject({ qualifyingExposure: row.exposure, standardStrengthComparison: row.comparison, personalRecords: 'deferred_to_Q2' });
  }
});

test('mixed occurrence inherits each dimension; explicit set objective override resumes ordinary work', () => {
  const occurrence = { ...technique, executionStandard: cohort('original') };
  const first = resolve(occurrence);
  const next = resolve(occurrence);
  const overridden = resolve(occurrence, { objective: 'ordinary' });
  expect(first).toEqual(next);
  expect(first.provenance).toEqual({ objective: 'performed_exercise', exposure: 'performed_exercise', executionStandard: 'performed_exercise' });
  expect(overridden.objective).toBe('ordinary');
  expect(overridden.exposure).toBe('productive');
  expect(overridden.provenance.objective).toBe('set_override');
  expect(overridden.executionStandard).toEqual(cohort('original'));
  expect(decideTrainingEligibility(overridden).standardStrengthComparison).toBe('potentially_eligible');
  expect(resolve(ordinary, { exposure: 'practice' }).exposure).toBe('practice');
});

test('explicit unspecified objective and unknown execution override rather than accidentally inherit', () => {
  const r = resolve({ ...ordinary, executionStandard: cohort('original') }, { objective: 'unspecified', executionStandard: { kind: 'unknown' } });
  expect(r.objective).toBe('unspecified');
  expect(r.executionStandard).toEqual({ kind: 'unknown' });
  expect(decideTrainingEligibility(r).standardStrengthComparison).toBe('legacy_rules');
});

test('partial occurrence and set designations can complete each other without inferring exposure', () => {
  expect(resolve({ objective: 'technique_development' }, { exposure: 'productive' }).state).toBe('resolved');
  expect(resolve({ exposure: 'productive' }, { objective: 'ordinary' }).state).toBe('resolved');
  const onlyCohort = resolve({ executionStandard: cohort('original') });
  expect(onlyCohort.state).toBe('legacy');
  expect(onlyCohort.objective).toBe('unspecified');
  expect(onlyCohort.exposure).toBeUndefined();
  expect(decideTrainingEligibility(onlyCohort).standardStrengthComparison).toBe('legacy_rules');
});

test('Trap Bar285, technique reduction and ordinary resumption do not invent/reset cohorts', () => {
  const original = cohort('original', 'trap');
  const historical = resolve({ ...ordinary, executionStandard: original }, undefined, { exerciseId: 'trap', set: { setType: 'working', weight: 285 } });
  const reduced = resolve(technique, undefined, { exerciseId: 'trap', set: { setType: 'working', weight: 185 } });
  const resumedUnknown = resolve(ordinary, undefined, { exerciseId: 'trap' });
  const resumedOriginal = resolve({ ...ordinary, executionStandard: original }, undefined, { exerciseId: 'trap' });
  const resumedDifferent = resolve({ ...ordinary, executionStandard: cohort('new-depth', 'trap') }, undefined, { exerciseId: 'trap' });
  expect(reduced.executionStandard).toEqual({ kind: 'unknown' });
  expect(compareExecutionStandards(historical.executionStandard, resumedUnknown.executionStandard)).toBe('unknown');
  expect(compareExecutionStandards(historical.executionStandard, resumedOriginal.executionStandard)).toBe('same_recorded_cohort');
  expect(compareExecutionStandards(historical.executionStandard, resumedDifferent.executionStandard)).toBe('different_cohorts');
  expect(historical.executionStandard).toEqual(original);
  expect(compareExecutionStandards(original, cohort('original', 'squat'))).toBe('different_exercises');
});

for (const name of ['Squat depth refinement', 'Bench execution refinement', 'Barbell row mechanics', 'Overhead press path', 'Accessory technique', 'Unilateral exercise', 'Bodyweight exercise']) {
  test(`${name}: objective is explicit, not inferred from identity, load, side, notes or RIR`, () => {
    const r = resolve(technique, undefined, { exerciseId: name, set: { setType: 'working', weight: 0, reps: 100, rir: 0, notes: 'ordinary work felt strong; technique improved' } });
    expect(r.objective).toBe('technique_development');
    expect(decideTrainingEligibility(r).qualifyingExposure).toBe('potentially_eligible');
    expect(decideTrainingEligibility(r).standardStrengthComparison).toBe('excluded');
    expect(resolve(undefined, undefined, { set: { setType: 'working', notes: 'technique felt better at lower load' } }).objective).toBe('unspecified');
  });
}

for (const setType of ['warmup', 'drop', 'failure']) {
  test(`${setType} stays independent and cannot enter standard working comparison`, () => {
    const r = resolve(ordinary, undefined, { set: { setType, notes: 'technique' } });
    expect(r.setType).toBe(setType);
    expect(r.legacy.intent).toBe(setType);
    expect(decideTrainingEligibility(r).standardStrengthComparison).toBe('excluded');
    expect(decideTrainingEligibility(r).qualifyingExposure).toBe(setType === 'warmup' ? 'excluded' : 'potentially_eligible');
  });
}

for (const exposure of ['practice', 'control', 'conditioning', 'test'] as const) {
  test(`explicit ${exposure} does not become productive because load/RIR are demanding`, () => {
    const r = resolve({ objective: 'technique_development', exposure }, undefined, { set: { setType: 'working', weight: 500, reps: 12, rir: 0 } });
    expect(decideTrainingEligibility(r)).toMatchObject({ qualifyingExposure: 'excluded', standardStrengthComparison: 'excluded' });
  });
}

test('missing/partial/invalid new metadata fails closed; invalid parent is not hidden by override', () => {
  expect(resolve().state).toBe('legacy');
  expect(resolve({}).state).toBe('legacy');
  for (const r of [resolve({ objective: 'technique_development' }), resolve({ exposure: 'productive' }), resolve({ objective: 'bad' }, ordinary), resolve(ordinary, { exposure: null }), resolve(null), resolve(ordinary, undefined, { set: null }), resolve(ordinary, undefined, { exerciseId: '' })]) {
    expect(['invalid', 'incomplete']).toContain(r.state);
    expect(decideTrainingEligibility(r)).toMatchObject({ qualifyingExposure: 'excluded', standardStrengthComparison: 'excluded' });
    expect(r.issues.length).toBeGreaterThan(0);
  }
});

test('track/exposure and wrong-exercise cohorts conflict without repair', () => {
  for (const trackType of ['corrective', 'mobility', 'conditioning']) {
    const r = resolve(technique, undefined, { track: { trackType } });
    expect(r.state).toBe('conflicting');
    expect(r.issues[0].code).toBe('track_exposure_conflict');
    expect(decideTrainingEligibility(r).qualifyingExposure).toBe('excluded');
  }
  const r = resolve({ ...ordinary, executionStandard: cohort('original', 'bench') });
  expect(r.state).toBe('conflicting');
  expect(r.executionStandard).toEqual(cohort('original', 'bench'));
});

test('legacy adapter preserves exact resolver behavior for every supported type/track/token combination', () => {
  for (const trackType of [undefined, 'strength', 'hypertrophy', 'technique', 'corrective', 'mobility', 'conditioning', 'lift', 'cardio']) {
    for (const setType of [undefined, 'working', 'warmup', 'drop', 'failure', 'TECHNIQUE']) {
      for (const notes of [undefined, ...['technique', 'mobility', 'corrective', 'diagnostic', 'rehab', 'conditioning', 'test'].flatMap(t => [t, `set_type=${t}`]), 'technique felt better', 'technique | corrective', 'corrective | technique']) {
        const set = { setType, notes };
        const track = { trackType };
        expect(describeLegacyPerformedIntent(set, track).intent).toBe(resolvePerformedSetIntent(set as any, track as any));
        const r = resolve(undefined, undefined, { set, track });
        expect(r.state).toBe('legacy');
        expect(r.objective).toBe('unspecified');
        expect(r.executionStandard.kind).toBe('unknown');
      }
    }
  }
});

test('legacy technique is not silently promoted; provenance and conflicts remain inspectable', () => {
  const track = resolve(undefined, undefined, { track: { trackType: 'technique' } });
  const token = resolve(undefined, undefined, { set: { setType: 'working', notes: 'technique' } });
  const fallback = resolve(undefined, undefined, { track: { trackType: 'lift' } });
  expect(track.legacy.provenance).toBe('legacy_track');
  expect(token.legacy.provenance).toBe('legacy_exact_token');
  expect(fallback.legacy.provenance).toBe('historical_fallback');
  for (const r of [track, token]) expect(decideTrainingEligibility(r)).toMatchObject({ qualifyingExposure: 'excluded', standardStrengthComparison: 'excluded' });
  expect(decideTrainingEligibility(fallback)).toMatchObject({ qualifyingExposure: 'legacy_rules', standardStrengthComparison: 'legacy_rules' });
  const conflict = resolve(undefined, undefined, { set: { setType: 'working', notes: 'technique | corrective' } });
  expect(conflict.legacy.intent).toBe('technique');
  expect(conflict.legacy.issues[0].code).toBe('legacy_token_conflict');
  expect(decideTrainingEligibility(conflict).reasons).toContain('legacy_token_conflict');
});

test('deterministic resolution clones designation values and never mutates inputs', () => {
  const occurrence = { ...technique, executionStandard: cohort('original') };
  const original = JSON.stringify(occurrence);
  const a = resolve(occurrence), b = resolve(occurrence);
  expect(a).toEqual(b);
  a.executionStandard.kind = 'unknown';
  expect(JSON.stringify(occurrence)).toBe(original);
  expect(b.executionStandard).toEqual(cohort('original'));
});
