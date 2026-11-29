import { resolvePerformedSetIntent, type PerformedSetIntent } from './performedSetIntent';

/** Decision contract: persistence may validate it; analytical consumers remain legacy. */
export const TECHNIQUE_TRAINING_CONTRACT_VERSION = '1.0.0' as const;
export const TRAINING_OBJECTIVES = ['ordinary', 'technique_development', 'unspecified'] as const;
export const TRAINING_EXPOSURE_CLASSES = ['productive', 'practice', 'control', 'conditioning', 'test'] as const;
export type TrainingObjective = typeof TRAINING_OBJECTIVES[number];
export type TrainingExposureClass = typeof TRAINING_EXPOSURE_CLASSES[number];
export type ExecutionStandard = { kind: 'unknown' } | { kind: 'cohort'; exerciseId: string; cohortId: string };
export type TechniqueDesignation = {
  objective?: TrainingObjective;
  exposure?: TrainingExposureClass;
  executionStandard?: ExecutionStandard;
};
export type IntentProvenance = 'performed_exercise' | 'set_override' | 'legacy_track'
  | 'legacy_exact_token' | 'historical_fallback' | 'legacy_set_type' | 'not_recorded';
export type ContractIssue = { code: string; path: string; message: string };
export type DesignationValidation = {
  state: 'missing' | 'valid' | 'invalid';
  value?: TechniqueDesignation;
  issues: ContractIssue[];
};
const object = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object'
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const nonempty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const owns = (v: object, key: string) => Object.prototype.hasOwnProperty.call(v, key);

/** Strict validation: no normalization, repair, note interpretation or defaults. */
export function validateTechniqueDesignation(raw: unknown): DesignationValidation {
  if (raw === undefined) return { state: 'missing', issues: [] };
  const issues: ContractIssue[] = [];
  const issue = (code: string, path: string, message: string) => issues.push({ code, path, message });
  if (!object(raw)) return { state: 'invalid', issues: [{ code: 'invalid_object', path: '', message: 'Designation must be an object.' }] };
  for (const key of Object.keys(raw)) {
    if (!['objective', 'exposure', 'executionStandard'].includes(key)) issue('unsupported_field', key, 'Unsupported designation field.');
  }
  if (owns(raw, 'objective') && !TRAINING_OBJECTIVES.includes(raw.objective as TrainingObjective)) issue('invalid_objective', 'objective', 'Unsupported training objective.');
  if (owns(raw, 'exposure') && !TRAINING_EXPOSURE_CLASSES.includes(raw.exposure as TrainingExposureClass)) issue('invalid_exposure', 'exposure', 'Unsupported exposure classification.');
  if (owns(raw, 'executionStandard')) {
    const standard = raw.executionStandard;
    if (!object(standard) || (standard.kind !== 'unknown' && standard.kind !== 'cohort')) {
      issue('invalid_execution_standard', 'executionStandard', 'Expected unknown or an explicit exercise-scoped cohort.');
    } else {
      const keys = standard.kind === 'unknown' ? ['kind'] : ['kind', 'exerciseId', 'cohortId'];
      for (const key of Object.keys(standard)) if (!keys.includes(key)) issue('unsupported_field', `executionStandard.${key}`, 'Unsupported execution-standard field.');
      if (standard.kind === 'cohort') {
        for (const key of ['exerciseId', 'cohortId']) if (!nonempty(standard[key])) issue('missing_cohort_identity', `executionStandard.${key}`, 'Cohort identities must be nonempty strings.');
      }
    }
  }
  if (issues.length) return { state: 'invalid', issues };
  return { state: 'valid', value: structuredClone(raw) as TechniqueDesignation, issues };
}

type LegacySet = { setType?: unknown; notes?: unknown };
type LegacyTrack = { trackType?: unknown };
export type LegacyIntentEvidence = {
  intent: PerformedSetIntent;
  provenance: IntentProvenance;
  exactTokens: readonly { fragment: string; intent: PerformedSetIntent }[];
  issues: ContractIssue[];
};

/** Delegate historical meaning to the unchanged production resolver. The token
 * probe uses that resolver too; this is not another name/prose classifier. */
export function describeLegacyPerformedIntent(set?: LegacySet | null, track?: LegacyTrack | null): LegacyIntentEvidence {
  const tokens = typeof set?.notes === 'string' ? set.notes.split(/\s*\|\s*/).flatMap(fragment => {
    const intent = resolvePerformedSetIntent({ setType: 'working', notes: fragment });
    return ['technique', 'control', 'conditioning', 'test'].includes(intent) ? [{ fragment, intent }] : [];
  }) : [];
  const intent = resolvePerformedSetIntent(set as Parameters<typeof resolvePerformedSetIntent>[0], track as Parameters<typeof resolvePerformedSetIntent>[1]);
  const typeWins = ['warmup', 'drop', 'failure'].includes(String(set?.setType));
  const unknownType = Boolean(set?.setType) && set?.setType !== 'working' && !typeWins;
  const trackType = String(track?.trackType ?? '').trim().toLowerCase();
  const provenance: IntentProvenance = !set || unknownType ? 'historical_fallback' : typeWins ? 'legacy_set_type'
    : tokens.length ? 'legacy_exact_token'
      : ['strength', 'hypertrophy', 'technique', 'mobility', 'corrective', 'conditioning'].includes(trackType) ? 'legacy_track' : 'historical_fallback';
  const issues: ContractIssue[] = [];
  if (new Set(tokens.map(t => t.intent)).size > 1) issues.push({ code: 'legacy_token_conflict', path: 'set.notes', message: 'Conflicting exact tokens; historical first-token precedence is retained.' });
  if (unknownType) issues.push({ code: 'legacy_unknown_set_type', path: 'set.setType', message: 'Unsupported historical set type; production resolver result retained.' });
  if (typeWins && tokens.length) issues.push({ code: 'legacy_token_shadowed', path: 'set.notes', message: 'Stored set type takes precedence over the exact token.' });
  return { intent, provenance, exactTokens: tokens, issues };
}

export type PerformedTrainingResolution = {
  contractVersion: typeof TECHNIQUE_TRAINING_CONTRACT_VERSION;
  state: 'legacy' | 'resolved' | 'incomplete' | 'invalid' | 'conflicting';
  exerciseId: string;
  setType: unknown;
  objective: TrainingObjective;
  exposure?: TrainingExposureClass;
  executionStandard: ExecutionStandard;
  provenance: { objective: IntentProvenance; exposure: IntentProvenance; executionStandard: IntentProvenance };
  legacy: LegacyIntentEvidence;
  issues: ContractIssue[];
};

/** Individual dimensions override independently. Missing override properties
 * inherit; explicit unspecified/unknown clears that dimension, never the catalog. */
export function resolvePerformedTrainingContract(input: {
  exerciseId: string;
  set?: LegacySet | null;
  track?: LegacyTrack | null;
  performedExercise?: unknown;
  setOverride?: unknown;
}): PerformedTrainingResolution {
  const legacy = describeLegacyPerformedIntent(input.set, input.track);
  const occurrence = validateTechniqueDesignation(input.performedExercise);
  const override = validateTechniqueDesignation(input.setOverride);
  const issues = [
    ...occurrence.issues.map(i => ({ ...i, path: `performedExercise${i.path ? `.${i.path}` : ''}` })),
    ...override.issues.map(i => ({ ...i, path: `setOverride${i.path ? `.${i.path}` : ''}` })),
  ];
  const result: PerformedTrainingResolution = {
    contractVersion: TECHNIQUE_TRAINING_CONTRACT_VERSION, state: 'legacy', exerciseId: input.exerciseId,
    setType: input.set?.setType, objective: 'unspecified', executionStandard: { kind: 'unknown' },
    provenance: { objective: 'historical_fallback', exposure: legacy.provenance, executionStandard: 'not_recorded' }, legacy, issues,
  };
  if (!nonempty(input.exerciseId)) issues.push({ code: 'missing_exercise_identity', path: 'exerciseId', message: 'A canonical exercise identity is required.' });
  if (!input.set) issues.push({ code: 'missing_set', path: 'set', message: 'A performed set is required.' });
  if (issues.length) return { ...result, state: 'invalid' };
  for (const key of ['objective', 'exposure', 'executionStandard'] as const) {
    const source = override.value && owns(override.value, key) ? override.value : occurrence.value;
    if (source && owns(source, key)) {
      Object.assign(result, { [key]: source[key] });
      result.provenance[key] = source === override.value ? 'set_override' : 'performed_exercise';
    }
  }
  const explicitClassification = [result.provenance.objective, result.provenance.exposure]
    .some(p => p === 'set_override' || p === 'performed_exercise');
  if (explicitClassification && (!result.exposure || !['set_override', 'performed_exercise'].includes(result.provenance.objective))) {
    issues.push({ code: 'incomplete_classification', path: '', message: 'New classifications require an explicit objective and exposure, possibly inherited.' });
    result.state = 'incomplete';
  } else if (explicitClassification) result.state = 'resolved';
  const standard = result.executionStandard;
  if (standard.kind === 'cohort' && standard.exerciseId !== input.exerciseId) {
    issues.push({ code: 'cohort_exercise_conflict', path: 'executionStandard.exerciseId', message: 'Execution cohort belongs to another canonical exercise.' });
    result.state = 'conflicting';
  }
  const trackType = String(input.track?.trackType ?? '').trim().toLowerCase();
  if (result.exposure === 'productive' && ['mobility', 'corrective', 'conditioning'].includes(trackType)) {
    issues.push({ code: 'track_exposure_conflict', path: 'exposure', message: 'Productive strength exposure conflicts with the existing non-strength track semantics.' });
    result.state = 'conflicting';
  }
  return result;
}

export type EligibilityDisposition = 'potentially_eligible' | 'excluded' | 'legacy_rules';
export type TrainingEligibilityDecision = {
  qualifyingExposure: EligibilityDisposition;
  standardStrengthComparison: EligibilityDisposition;
  personalRecords: 'deferred_to_Q2';
  reasons: string[];
};

/** Candidates only. Completion, payload, track, exercise, window and metric gates
 * remain owned by existing consumers; PRs and termination are deliberately absent. */
export function decideTrainingEligibility(resolution: PerformedTrainingResolution): TrainingEligibilityDecision {
  const decision: TrainingEligibilityDecision = { qualifyingExposure: 'excluded', standardStrengthComparison: 'excluded', personalRecords: 'deferred_to_Q2', reasons: [] };
  if (['invalid', 'incomplete', 'conflicting'].includes(resolution.state)) {
    decision.reasons = resolution.issues.map(i => i.code);
    return decision;
  }
  if (resolution.legacy.intent === 'unknown') { decision.reasons.push('unknown_legacy_set_type'); return decision; }
  if (resolution.setType === 'warmup') { decision.reasons.push('warmup_existing_exclusion'); return decision; }
  if (!resolution.exposure) {
    decision.qualifyingExposure = ['technique', 'control'].includes(resolution.legacy.intent) ? 'excluded' : 'legacy_rules';
    decision.standardStrengthComparison = resolution.legacy.intent === 'working' ? 'legacy_rules' : 'excluded';
    decision.reasons.push(`legacy_${resolution.legacy.intent}`, ...resolution.legacy.issues.map(i => i.code));
    return decision;
  }
  if (resolution.exposure !== 'productive') { decision.reasons.push(`explicit_${resolution.exposure}`); return decision; }
  decision.qualifyingExposure = 'potentially_eligible';
  if (resolution.objective === 'technique_development') decision.reasons.push('technique_objective_not_standard_comparison');
  else if (resolution.setType === 'drop' || resolution.setType === 'failure') decision.reasons.push('set_type_not_standard_working_comparison');
  else if (resolution.objective === 'unspecified') { decision.standardStrengthComparison = 'legacy_rules'; decision.reasons.push('objective_unspecified'); }
  else { decision.standardStrengthComparison = 'potentially_eligible'; decision.reasons.push('ordinary_productive_candidate'); }
  return decision;
}

/** A cohort ID is opaque, scoped to one canonical exercise. Equality is evidence
 * of the recorded cohort assignment, NOT verification of actual execution quality. */
export function compareExecutionStandards(a: ExecutionStandard, b: ExecutionStandard): 'same_recorded_cohort' | 'different_cohorts' | 'different_exercises' | 'unknown' {
  if (a.kind === 'unknown' || b.kind === 'unknown') return 'unknown';
  if (a.exerciseId !== b.exerciseId) return 'different_exercises';
  return a.cohortId === b.cohortId ? 'same_recorded_cohort' : 'different_cohorts';
}
