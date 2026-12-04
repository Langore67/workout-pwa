import type { PREvaluation, PRType } from '../../prs';
import { V2_ISOLATED_IMPORT_ENABLED } from '../import/isolatedStructuredTrainingCapability';

// Process memory only. Publish from Gym after the finalization promise commits,
// never from inside a transaction. Reload/direct access has no check history.
let immediate: { sessionId: string; endedAt: number; evaluation: PREvaluation } | undefined;
export function deliverCompletionResult(sessionId: string, result: { endedAt: number; prEvaluation?: PREvaluation }) {
  immediate = V2_ISOLATED_IMPORT_ENABLED && result.prEvaluation ? { sessionId, endedAt: result.endedAt, evaluation: result.prEvaluation } : undefined;
}
export function getCompletionResult(sessionId: string, endedAt?: number) {
  return V2_ISOLATED_IMPORT_ENABLED && immediate?.sessionId === sessionId && immediate.endedAt === endedAt ? immediate.evaluation : undefined;
}

export const prMetricLabels: Record<PRType, string> = { weight: 'Load', volume: 'Volume', e1rm: 'Estimated 1RM' };
const reasons: Record<string, string> = {
  technique_not_ordinary_pr: 'Technique development stays outside ordinary PR evidence.',
  nonproductive_not_ordinary_pr: 'Practice and control work stay outside ordinary PR evidence.',
  unspecified_legacy_intent_exclusion: 'Recorded legacy practice or control work stays outside ordinary PR evidence.',
  existing_pr_set_type_gate: 'This recorded set type is outside the supported PR checks.',
  existing_pr_track_or_metric_gate: 'Check unavailable: this exercise or measurement type has no supported ordinary PR check.',
  assisted_pr_metric_policy_unresolved: 'Check unavailable: Assisted-load PR checks are not supported.',
  unsupported_structured_pr_measurement: 'Check unavailable: the recorded measurements do not support this PR check.',
  track_pr_cannot_preserve_execution_cohort: 'The PR registry cannot retain separate execution cohorts.',
  pr_source_not_resolvable: 'The stored record source could not be verified; historical reconciliation is required.',
  pr_source_requires_historical_reconciliation: 'The stored record source requires historical reconciliation.',
  execution_standard_equivalence_unverified: 'Execution equivalence is unknown.',
  different_cohorts: 'The observations use different execution cohorts.',
  known_unknown: 'Known and unknown execution standards cannot be compared.',
};
/** Labels only: canonical decisions remain authoritative. */
export function presentationReason(reason: string) {
  return reasons[reason] ?? reason.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
}
