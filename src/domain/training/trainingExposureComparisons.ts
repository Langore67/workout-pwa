import { buildTrainingExposureEventSource, type TrainingExposureEventSource, type TrainingExposureWindowKind } from './trainingExposureContext';
import { buildDualMovementClassificationDiagnostic, type DualClassificationPeriodKind, type ProposedExposureAccountingState } from './movementTaxonomyDiagnostic';
import { MOVEMENT_TAXONOMY_FAMILIES, MOVEMENT_TAXONOMY_PATTERNS } from './movementTaxonomyContract';
import { buildTrainingCalendarBoundaries, localDateKey } from './trainingCalendarContext';

export type ExposureComparisonBoundary = Readonly<{
  startAt: number;
  endAt: number;
  endExclusive: boolean;
  startLocalDate: string;
  endLocalDate: string;
  elapsedMilliseconds: number;
}>;
export type ExposureHistoryCoverage = Readonly<{
  state: 'available' | 'partial_history' | 'unavailable';
  recordedHistoryStartAt?: number;
}>;
export type ExposurePeriodCounts = Readonly<{
  qualifyingStrengthSessions: number;
  qualifyingSets: number;
  workingSets: number;
  dropSets: number;
  failureSets: number;
  accessorySets: number;
  controlSets: number;
  performedSideSets: number;
  controlPerformedSideSets: number;
  specificPatterns: Readonly<Record<string, number>>;
  controlSpecificPatterns: Readonly<Record<string, number>>;
  familyRollups: Readonly<Record<string, number>>;
  broadOnly: Readonly<Record<string, number>>;
  accounting: Readonly<Record<ProposedExposureAccountingState, number>>;
  controlAccounting: Readonly<Record<ProposedExposureAccountingState, number>>;
  provenance: Readonly<Record<string, number>>;
  controlProvenance: Readonly<Record<string, number>>;
  completeness: Readonly<{
    denominator: number;
    classified: number;
    movementClassified: number;
    specificPattern: number;
    reviewedPersisted: number;
    controlDenominator: number;
    controlClassified: number;
  }>;
}>;
export type ExposureCountDifference = Readonly<{ current: number | null; previous: number | null; difference: number | null }>;
export type ExposureCountDifferences = {
  readonly [K in keyof ExposurePeriodCounts]: ExposurePeriodCounts[K] extends number
    ? ExposureCountDifference : Readonly<Record<keyof ExposurePeriodCounts[K], ExposureCountDifference>>;
};
export type ExposureComparisonPeriod = Readonly<{
  boundary: ExposureComparisonBoundary;
  coverage: ExposureHistoryCoverage;
  /** Observed records remain inspectable even when full-period coverage is unavailable. */
  observedCounts: ExposurePeriodCounts;
}>;
export type TrainingExposurePeriodComparison = Readonly<{
  kind: TrainingExposureWindowKind;
  semantics: 'equivalent_local_week_progress' | 'preceding_full_week' | 'equivalent_local_rolling_progress' | 'all_history';
  availability: 'available' | 'insufficient_history' | 'all_history';
  current: ExposureComparisonPeriod;
  previous: ExposureComparisonPeriod | null;
  counts: ExposureCountDifferences;
}>;
export type TrainingExposureComparisons = Readonly<{
  generatedAt: number;
  timeZone: string;
  historyCoverageBasis: 'recorded_session_span';
  limitations: readonly string[];
  windows: Readonly<Record<TrainingExposureWindowKind, TrainingExposurePeriodComparison>>;
}>;

function shiftLocalDays(at: number, days: number) {
  const date = new Date(at);
  date.setDate(date.getDate() + days);
  return date.getTime();
}
function boundary(startAt: number, endAt: number, endExclusive = false): ExposureComparisonBoundary {
  return { startAt, endAt, endExclusive, startLocalDate: localDateKey(new Date(startAt)), endLocalDate: localDateKey(new Date(endExclusive ? endAt - 1 : endAt)), elapsedMilliseconds: endAt - startAt };
}
const inRange = (at: number, b: ExposureComparisonBoundary) => at >= b.startAt && (b.endExclusive ? at < b.endAt : at <= b.endAt);
function coverage(b: ExposureComparisonBoundary, historyStartAt?: number): ExposureHistoryCoverage {
  if (historyStartAt === undefined) return { state: 'unavailable' };
  return { state: historyStartAt <= b.startAt ? 'available' : inRange(historyStartAt, b) ? 'partial_history' : 'unavailable', recordedHistoryStartAt: historyStartAt };
}
function dense(keys: readonly string[], values: Readonly<Record<string, number | undefined>>) {
  return Object.fromEntries([...new Set([...keys, ...Object.keys(values)])].sort().map(key => [key, values[key] ?? 0]));
}
const provenanceKeys = ['explicit_metadata', 'reviewed_catalog_mapping', 'legacy_broad_metadata', 'legacy_name_fallback', 'missing_classification', 'invalid_classification', 'conflicting_classification'];

function summarize(source: TrainingExposureEventSource, b: ExposureComparisonBoundary, kind: DualClassificationPeriodKind, asOf: number, historyStartAt?: number): ExposureComparisonPeriod {
  const period = buildDualMovementClassificationDiagnostic({ events: source.events, candidateMappings: [], classificationMode: 'resolved_events', asOf, periodDefinitions: [{ kind, startAt: b.startAt, endAt: b.endAt, endExclusive: b.endExclusive }] }).periods[0];
  const rows = source.events.filter(event => inRange(event.at, b));
  const working = rows.filter(event => event.kind !== 'control');
  const controls = rows.filter(event => event.kind === 'control');
  const controlProvenance: Record<string, number> = {};
  for (const event of controls) {
    const key = event.movementClassification?.provenance ?? 'missing_classification';
    controlProvenance[key] = (controlProvenance[key] ?? 0) + 1;
  }
  const classified = (a: typeof period.accounting) => a.pattern + a.broad_only + a.accessory;
  return {
    boundary: b, coverage: coverage(b, historyStartAt),
    observedCounts: {
      qualifyingStrengthSessions: source.completedStrengthSessions.filter(session => inRange(session.endedAt, b)).length,
      qualifyingSets: period.qualifyingSetCount,
      workingSets: working.filter(event => event.kind === 'working').length,
      dropSets: working.filter(event => event.kind === 'drop').length,
      failureSets: working.filter(event => event.kind === 'failure').length,
      accessorySets: period.accounting.accessory,
      controlSets: period.controlExposureCount,
      performedSideSets: working.filter(event => event.unilateralSide).length,
      controlPerformedSideSets: controls.filter(event => event.unilateralSide).length,
      specificPatterns: dense(MOVEMENT_TAXONOMY_PATTERNS, period.specificPatternQualifying),
      controlSpecificPatterns: dense(MOVEMENT_TAXONOMY_PATTERNS, period.specificPatternControls),
      familyRollups: dense(MOVEMENT_TAXONOMY_FAMILIES, period.compoundFamilyRollups),
      broadOnly: dense(MOVEMENT_TAXONOMY_FAMILIES, period.broadFamilyOnlyQualifying),
      accounting: period.accounting, controlAccounting: period.controlAccounting,
      provenance: dense(provenanceKeys, period.qualifyingProvenance),
      controlProvenance: dense(provenanceKeys, controlProvenance),
      completeness: { denominator: period.qualifyingSetCount, classified: classified(period.accounting), movementClassified: period.accounting.pattern + period.accounting.broad_only, specificPattern: period.accounting.pattern, reviewedPersisted: (period.qualifyingProvenance.reviewed_catalog_mapping ?? 0) + (period.qualifyingProvenance.explicit_metadata ?? 0), controlDenominator: period.controlExposureCount, controlClassified: classified(period.controlAccounting) },
    },
  };
}

function differences(current: ExposureComparisonPeriod, previous: ExposureComparisonPeriod | null): ExposureCountDifferences {
  const count = (a: number, b: number): ExposureCountDifference => {
    const c = current.coverage.state === 'available' ? a : null;
    const p = previous?.coverage.state === 'available' ? b : null;
    return { current: c, previous: p, difference: c !== null && p !== null ? c - p : null };
  };
  return Object.fromEntries(Object.entries(current.observedCounts).map(([key, value]) => {
    const old = previous?.observedCounts[key as keyof ExposurePeriodCounts];
    return [key, typeof value === 'number' ? count(value, typeof old === 'number' ? old : 0) : Object.fromEntries(Object.entries(value).map(([name, n]) => [name, count(n, typeof old === 'object' ? (old as Record<string, number>)[name] ?? 0 : 0)]))];
  })) as ExposureCountDifferences;
}

/** Separate reusable model: existing G.1 current-window contracts stay unchanged. */
export function buildTrainingExposureComparisonsFromSource(args: { source: TrainingExposureEventSource; asOf: number; recordedHistoryStartAt?: number }): TrainingExposureComparisons {
  const asOf = Number.isFinite(args.asOf) ? args.asOf : Date.now();
  const calendar = buildTrainingCalendarBoundaries(asOf);
  const definitions = buildDualMovementClassificationDiagnostic({ events: args.source.events, candidateMappings: [], classificationMode: 'resolved_events', asOf }).periods;
  const kinds: TrainingExposureWindowKind[] = ['week_to_date', 'previous_complete_week', 'rolling_14_days', 'rolling_28_days', 'rolling_90_days', 'all_history'];
  const windows = Object.fromEntries(definitions.map((definition, index) => {
    const kind = kinds[index];
    const current = summarize(args.source, boundary(definition.startAt ?? asOf, definition.endAt, index === 1), definition.kind, asOf, args.recordedHistoryStartAt);
    let prior: ExposureComparisonBoundary | null = null;
    if (index === 0) prior = boundary(calendar.previousWeekStartAt, shiftLocalDays(asOf, -7));
    else if (index === 1) prior = boundary(shiftLocalDays(current.boundary.startAt, -7), current.boundary.startAt, true);
    else if (index < 5) {
      const days = [14, 28, 90][index - 2];
      prior = boundary(shiftLocalDays(current.boundary.startAt, -days), shiftLocalDays(current.boundary.endAt, -days), current.boundary.endExclusive);
    }
    const previous = prior ? summarize(args.source, prior, definition.kind, asOf, args.recordedHistoryStartAt) : null;
    const semantics = index === 0 ? 'equivalent_local_week_progress' : index === 1 ? 'preceding_full_week' : index === 5 ? 'all_history' : 'equivalent_local_rolling_progress';
    return [kind, { kind, semantics, availability: !previous ? 'all_history' : current.coverage.state === 'available' && previous.coverage.state === 'available' ? 'available' : 'insufficient_history', current, previous, counts: differences(current, previous) }];
  })) as Record<TrainingExposureWindowKind, TrainingExposurePeriodComparison>;
  return { generatedAt: asOf, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, historyCoverageBasis: 'recorded_session_span', limitations: ['Coverage describes the recorded session span; it cannot establish whether unlogged training or internal logging gaps exist.', 'Rolling comparisons shift both boundaries by local calendar days, matching the elapsed portion of the final day. Its remaining portion is intentionally excluded. DST can change elapsed hours.', 'Valid classification coverage, specific-pattern coverage, and reviewed-taxonomy provenance are separate measures; complete broad-only classification does not establish complete specific-pattern comparability.'], windows };
}

export function buildTrainingExposureComparisons(args: Parameters<typeof buildTrainingExposureEventSource>[0]): TrainingExposureComparisons {
  const asOf = Number.isFinite(args.asOf) ? args.asOf : Date.now();
  const recorded = args.sessions.filter(session => !session.deletedAt && Number.isFinite(session.endedAt) && Number(session.endedAt) <= asOf);
  const starts = recorded.map(session => Number.isFinite(session.startedAt) ? session.startedAt : Number(session.endedAt));
  return buildTrainingExposureComparisonsFromSource({ source: buildTrainingExposureEventSource({ ...args, asOf }), asOf, ...(starts.length ? { recordedHistoryStartAt: Math.min(...starts) } : {}) });
}
