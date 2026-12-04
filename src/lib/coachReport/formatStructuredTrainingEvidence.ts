import type { StructuredTrainingEvidence } from '../coachExport/structuredTrainingEvidence';
import { V2_ISOLATED_IMPORT_ENABLED } from '../../domain/import/isolatedStructuredTrainingCapability';
import type { CoachReport } from './coachReportTypes';

/** Wire-only projection; no canonical fact or decision is recomputed. Exact
 * dictionaries use Map lookup and deterministic first-encounter ordering. */
export function formatStructuredTrainingEvidence(evidence?: StructuredTrainingEvidence, observations?: CoachReport['recentSessionObservations']): string[] {
  if (!V2_ISOLATED_IMPORT_ENABLED || !evidence?.rows.length) return [];
  const definitions: string[] = [];
  const dictionaries = new Map<string, Map<string, string>>();
  const json = (value: unknown) => JSON.stringify(value).replaceAll('|', '\\u007c');
  const ref = (prefix: string, value: unknown): string => {
    const literal = json(value);
    let dictionary = dictionaries.get(prefix);
    if (!dictionary) { dictionary = new Map(); dictionaries.set(prefix, dictionary); }
    const existing = dictionary.get(literal);
    if (existing !== undefined) return existing;
    const name = `${prefix}${dictionary.size + 1}`;
    dictionary.set(literal, name); definitions.push(`${name} = ${literal}`);
    return name;
  };
  const nullable = (prefix: string, value: unknown) => value === null ? null : ref(prefix, value);
  const designation = (value: unknown) => {
    if (value === null) return null;
    // Invalid snapshot shapes and absent properties remain factual evidence.
    const packed = value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, key === 'executionStandard' ? ref('EX', v) : v])) : value;
    return ref('DS', packed);
  };
  const noteEntries = new Map<string, number>();
  observations?.forEach((note, i) => { if (!noteEntries.has(note.evidenceId)) noteEntries.set(note.evidenceId, i + 1); });
  const rows = evidence.rows.map(row => {
    const session = row.session, identity = row.identity, context = row.context, eligibility = row.eligibility;
    const ss = ref('SS', [session.id, session.name, session.startedAt, session.endedAt, session.endedAtIso]);
    const st = ref('ST', [identity.trackId, identity.sourceExerciseId, identity.canonicalExerciseId, identity.exerciseName, identity.trackingMode, identity.metricMode]);
    const mv = [ref('MF', Object.keys(row.measurement)), ...Object.values(row.measurement)];
    const cx = context === null ? null : ref('CX', [context.source, context.state, context.objective, context.exposure, ref('EX', context.executionStandard), ref('CP', context.provenance), ref('DG', context.issues)]);
    const intent = eligibility.intent;
    const ip = intent === null ? null : ref('IP', [intent.qualifyingExposure, intent.ordinaryStrengthComparison, ref('RS', intent.reasons)]);
    const strength = eligibility.strengthSignalMeasurementCandidate, pr = eligibility.prCandidate, cohort = eligibility.prCohortSupport;
    const el = ref('EL', [ip, ref('GP', [strength.eligible, ref('RS', strength.reasons)]), eligibility.comparisonGroup, ref('GP', [pr.eligible, ref('RS', pr.reasons)]), ref('KP', [cohort.compatible, ref('RS', cohort.reasons)]), row.loadMeaning]);
    const event = eligibility.exposureEvent;
    const ev = event === null ? null : [ref('EV', [event.kind, event.canonicalExerciseId]), ...(event.at === row.completedAt ? [] : [event.at])];
    const provenance = row.provenance, snapshot = provenance.snapshot;
    const snapshotRef = snapshot === null ? null : [ref('SO', [snapshot.operation, ref('FC', [snapshot.exerciseId, snapshot.setType, nullable('TR', snapshot.track), designation(snapshot.performedExercise), designation(snapshot.setOverride)])]), ...(snapshot.capturedAt === row.completedAt ? [] : [snapshot.capturedAt])];
    const pv = [nullable('OC', provenance.occurrenceId), provenance.createdAt, snapshotRef];
    const notes = row.rawObservationRefs.map(evidenceId => ref('SN', [evidenceId, noteEntries.get(evidenceId) ?? null]));
    return `|${[json(row.setId), ss, st, json(row.completedAt), json(mv), json(cx), el, json(ev), json(pv), json(notes)].join('|')}|`;
  });
  return [
    'Structured completed observations',
    `Structured evidence: ${evidence.version}; scope=${evidence.scope}; generatedAt=${evidence.generatedAt}; encoding=structured_compact_2. Isolated DEV/E2E only.`,
    'Scope: explicit structured sets in completed sessions within the five canonical exposure windows and their previous comparisons, including invalid/excluded records. No inferred historical intent or truncation. IDs are source identities, not name matches. References expand literally; null is recorded null/unresolved, not zero. Missing properties stay absent. Unix times are milliseconds; ISO is the same session end in readable UTC.',
    'Ordered JSON schemas (Ref means expand that dictionary; all other values are literal):',
    'SS session=[id,name,startedAt,endedAt,endedAtIso]; ST identity=[trackId,sourceExerciseId,canonicalExerciseId,exerciseName,trackingMode,metricMode].',
    'MF=list of stored measurement field names; Measurement=[MFref,...matching values]. Load is external lb, seconds are time, distance keeps distanceUnit; never substitute bodyweight. EL.loadMeaning distinguishes assistance.',
    'EX=literal execution standard; CP=literal effective dimension provenance; DG=literal issues; RS=literal reason list; CX context=[source,state,objective,exposure,EXref,CPref,DGref].',
    'IP intent=[qualifyingExposure,ordinaryStrengthComparison,RSref]; GP=[eligible,RSref]; KP=[compatible,RSref]; EL eligibility=[IPref,strengthSignalMeasurementCandidateGPref,comparisonGroup,prCandidateGPref,prCohortSupportKPref,loadMeaning]. These are independent decisions, not awards or proof of scored-period/benchmark inclusion.',
    'EV=[kind,canonicalExerciseId]; Exposure event=null or [EVref,at]. Omitted at explicitly equals this row Completed at ms; null event means no canonical exposure admission. kind is the actual qualifying/control event.',
    'TR=literal snapshot track; DS=literal snapshot designation except an existing executionStandard property is an EXref. Absent override properties inherit; null is distinct. FC snapshot context=[exerciseId,setType,TRref,performedExerciseDSref,setOverrideDSref]; SO=[operation,FCref]; OC=literal occurrenceId. Provenance=[OCref,createdAt,snapshot]; snapshot=null or [SOref,capturedAt]. Omitted capturedAt explicitly equals this row Completed at ms. Frozen snapshots/overrides, never current defaults, govern completed work.',
    'SN=[source evidenceId,1-based Recent Session Observations entry or null if unresolved]. Raw observation refs preserve order and source identity; verbatim human text remains there once, with its unchanged 21-day scope.',
    'Comparability requires matching canonical exercises: same recorded cohort may compare; different cohorts or known/unknown cannot; unknown/unknown remains practical with execution equivalence unverified. Existing Comparable Strength/Progression is authoritative. PR fields are candidate/cohort checks only; metric-source reconciliation and actual awards belong to the commit service. Known-cohort/structured assisted PRs and duration/distance categories remain unsupported. Technique/practice exclusion is expected. IronForge determines analytical eligibility and committed PRs; Gym Coach interprets evidence.',
    ...definitions,
    '|Set ID|Session ref|Identity ref|Completed at ms|Measurement|Context ref|Eligibility ref|Exposure event|Provenance|Raw observation refs|',
    '|---|---|---|---|---|---|---|---|---|---|', ...rows, '',
  ];
}
