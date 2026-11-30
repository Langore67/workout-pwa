import type { Exercise, Session, SessionItem, SetEntry, Track } from "../../db";
import { resolveCanonicalPerformedTrainingContext, type CanonicalPerformedTrainingContext } from '../sets/canonicalPerformedTrainingContext';
import { decideTrainingEligibility } from '../sets/techniqueTrainingContract';
import type { CardioWalkEvent } from "../../lib/cardio/cardioTypes";
import { classifyAnchorMovementFamily } from "../../lib/coachExport/anchorIntelligence";
import { buildExerciseResolverIndex, resolveExerciseFromIndex } from "../exercises/exerciseResolver";
import type { IntendedWeeklyScheduleContext } from "../schedule/weeklyTrainingSchedule";
import { parseTrainingRole, type TrainingRole } from "../trainingRole";
import { resolvePerformedSetIntent } from "../sets/performedSetIntent";
import { buildTrainingCalendarBoundaries, buildTrainingCalendarContext, localDateKey, type TrainingCalendarContext } from "./trainingCalendarContext";
import { buildDualMovementClassificationDiagnostic, type DualClassificationPeriod } from './movementTaxonomyDiagnostic';
import { resolveMovementTaxonomyClassification, type MovementTaxonomyResolution } from './movementTaxonomyContract';
import { resolvePersistedMovementTaxonomy } from './persistedMovementTaxonomy';

export type ExposureTrainingRole = TrainingRole | "untagged";
export type TrainingExposureWindowKind = "week_to_date" | "previous_complete_week" | "rolling_14_days" | "rolling_28_days" | "rolling_90_days" | "all_history";

export type MovementExposure = {
  movementPattern: string;
  qualifyingSets: number;
  workingSets: number;
  dropSets: number;
  failureSets: number;
  controlExposures: number;
  unilateralSideSets: number;
  sessionCount: number;
  distinctCanonicalExerciseCount: number;
  latestExposureAt?: number;
  limitations: string[];
  /** Disjoint primary buckets; family roll-ups are never included here. */
  classificationLevel?: 'specific_pattern' | 'broad_only';
  classificationProvenance?: string[];
};

export type TrainingRoleExposure = {
  trainingRole: ExposureTrainingRole;
  qualifyingSets: number;
  controlExposures: number;
  sessionCount: number;
  distinctCanonicalExerciseCount: number;
  latestExposureAt?: number;
};

export type TrainingExposureWindow = {
  kind: TrainingExposureWindowKind;
  startAt: number;
  endAt: number;
  startLocalDate: string;
  endLocalDate: string;
  isCompleteCalendarPeriod: boolean;
  completedStrengthSessions: number;
  movementPatterns: MovementExposure[];
  trainingRoles: TrainingRoleExposure[];
  taxonomy: Pick<DualClassificationPeriod, 'qualifyingSetCount' | 'controlExposureCount' | 'accounting' | 'controlAccounting' | 'specificPatternQualifying' | 'specificPatternControls' | 'compoundFamilyRollups' | 'broadFamilyOnlyQualifying' | 'qualifyingProvenance'>;
  unclassifiedExerciseCount?: number;
  unclassifiedSetCount?: number;
  limitations: string[];
};

export type TrainingExposureContext = {
  generatedAt: number;
  latestCompletedStrengthSessionAt?: number;
  calendar: TrainingCalendarContext;
  windows: {
    currentWeekToDate: TrainingExposureWindow;
    previousCompleteWeek: TrainingExposureWindow;
    rolling14Days: TrainingExposureWindow;
    rolling28Days: TrainingExposureWindow;
    rolling90Days: TrainingExposureWindow;
    allHistory: TrainingExposureWindow;
  };
};

export type TrainingExposureEvent = {
  trainingContext?: CanonicalPerformedTrainingContext;
  at: number;
  setId: string;
  sessionId: string;
  canonicalExerciseId?: string;
  sourceExerciseId?: string;
  movementPattern?: string;
  trainingRole: ExposureTrainingRole;
  kind: "working" | "drop" | "failure" | "control";
  unilateralSide: boolean;
  movementPatternExempt?: boolean;
  limitation?: string;
  /** Legacy movementPattern remains intact for like-for-like diagnostics. */
  movementClassification?: MovementTaxonomyResolution;
  classificationOrigin?: 'persisted' | 'legacy' | 'unresolved';
};

export type TrainingExposureEventSource = Readonly<{
  events: readonly TrainingExposureEvent[];
  completedStrengthSessions: readonly { id: string; endedAt: number }[];
}>;

function meaningfulPayload(set: SetEntry) {
  return (typeof set.reps === "number" && Number.isFinite(set.reps) && set.reps > 0)
    || (typeof set.seconds === "number" && Number.isFinite(set.seconds) && set.seconds > 0)
    || (typeof set.distance === "number" && Number.isFinite(set.distance) && set.distance > 0);
}

function knownAccessoryIsolation(exercise?: Exercise) {
  if (parseTrainingRole(exercise?.trainingRole) === "accessory") return true;
  return /\b(?:curl|lateral raise|hip abduction|calf raise)\b/i.test(String(exercise?.name ?? ""));
}

function explicitlyNamedMobilityOrDrill(exercise?: Exercise) {
  const name = String(exercise?.name ?? "")
    .replace(/[-_]/g, " ")
    .replace(/\s+(?:left|right)$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return /^(?:90\/90 hip rotations?|arm circles?|hip flexor stretch|knee to wall(?: dorsiflexion)?|locked clamshells?|reverse y wall slides?|wall slides? with lift|hinge pattern)$/.test(name);
}

function exactCompoundMovementFallback(exercise?: Exercise) {
  const name = String(exercise?.name ?? "").replace(/[-_]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (/\b(?:parallel bar )?dips?\b/.test(name)) return "vertical_push";
  if (/\b(?:decline|chest)\s+press\b/.test(name)) return "horizontal_push";
  return undefined;
}

function trackKind(track?: { trackType?: unknown }): "work" | "control" | undefined {
  const value = String(track?.trackType ?? "").trim().toLowerCase();
  if (value === "strength" || value === "hypertrophy") return "work";
  if (value === "technique" || value === "corrective" || value === "mobility") return "control";
  return undefined;
}

function isSideSpecificExercise(exercise?: Exercise) {
  return /(?:^|\s|[-–—])(left|right)$/i.test(String(exercise?.name ?? "").trim());
}

function terminalExercise(source: Exercise | undefined, exercisesById: Map<string, Exercise>) {
  if (!source) return { exercise: undefined as Exercise | undefined, limitation: "Exercise identity could not be resolved." };
  let current = source;
  const seen = new Set<string>();
  while (current.mergedIntoExerciseId) {
    if (seen.has(current.id)) return { exercise: undefined, limitation: `Merged exercise ${source.name} contains a cycle.` };
    seen.add(current.id);
    const next = exercisesById.get(current.mergedIntoExerciseId);
    if (!next) return { exercise: undefined, limitation: `Merged exercise ${source.name} references an unavailable canonical exercise.` };
    current = next;
  }
  return { exercise: current, limitation: undefined };
}

function explicitMovement(exercise?: Exercise) {
  const value = String(exercise?.movementPattern ?? "").trim().toLowerCase();
  return value || undefined;
}

function buildWindow(args: {
  kind: TrainingExposureWindowKind;
  startAt: number;
  endAt: number;
  endExclusive?: boolean;
  complete: boolean;
  events: readonly TrainingExposureEvent[];
  completedStrengthSessions: Array<{ id: string; endedAt: number }>;
  taxonomyPeriod: DualClassificationPeriod;
}): TrainingExposureWindow {
  const inRange = (at: number) => at >= args.startAt && (args.endExclusive ? at < args.endAt : at <= args.endAt);
  const events = args.events.filter((event) => inRange(event.at));
  const movement = new Map<string, TrainingExposureEvent[]>();
  const roles = new Map<ExposureTrainingRole, TrainingExposureEvent[]>();
  for (const event of events) {
    const classification = event.movementClassification;
    const bucket = classification?.state === 'classified' ? classification.pattern : classification?.state === 'broad_only' ? classification.family : undefined;
    if (bucket) {
      const key = `${classification!.state}:${bucket}`;
      movement.set(key, [...(movement.get(key) ?? []), event]);
    }
    roles.set(event.trainingRole, [...(roles.get(event.trainingRole) ?? []), event]);
  }
  const unclassified = events.filter((event) => event.kind !== 'control' && !['classified', 'broad_only', 'accessory', 'unsupported'].includes(event.movementClassification?.state ?? 'missing'));
  const exemptAccessoryCount = events.filter((event) => event.kind !== "control" && event.movementClassification?.state === 'accessory').length;
  const unilateralSideCount = events.filter((event) => event.kind !== "control" && event.unilateralSide).length;
  const limitations = [...new Set(events.map((event) => event.limitation).filter((value): value is string => !!value))].sort();
  if (unclassified.length) limitations.push(`${unclassified.length} qualifying set${unclassified.length === 1 ? "" : "s"} could not be classified to a movement pattern.`);
  if (exemptAccessoryCount) limitations.push(`${exemptAccessoryCount} qualifying set${exemptAccessoryCount === 1 ? " belongs" : "s belong"} to identified accessory exercises outside the compound movement-pattern taxonomy.`);
  if (unilateralSideCount) limitations.push(`${unilateralSideCount} side-specific unilateral set${unilateralSideCount === 1 ? " is" : "s are"} counted as performed sides, not bilateral-equivalent working sets.`);
  const movementPatterns = Array.from(movement.values()).map<MovementExposure>((rows) => {
    const work = rows.filter((row) => row.kind !== "control");
    const classification = rows[0].movementClassification!;
    return {
      movementPattern: (classification.state === 'classified' ? classification.pattern : classification.family)!,
      classificationLevel: classification.state === 'classified' ? 'specific_pattern' : 'broad_only',
      classificationProvenance: [...new Set(rows.map(row => row.movementClassification!.provenance))].sort(),
      qualifyingSets: work.length,
      workingSets: work.filter((row) => row.kind === "working").length,
      dropSets: work.filter((row) => row.kind === "drop").length,
      failureSets: work.filter((row) => row.kind === "failure").length,
      controlExposures: rows.filter((row) => row.kind === "control").length,
      unilateralSideSets: work.filter((row) => row.unilateralSide).length,
      sessionCount: new Set(rows.map((row) => row.sessionId)).size,
      distinctCanonicalExerciseCount: new Set(rows.map((row) => row.canonicalExerciseId).filter(Boolean)).size,
      latestExposureAt: Math.max(...rows.map((row) => row.at)),
      limitations: [...new Set(rows.map((row) => row.limitation).filter((value): value is string => !!value))].sort(),
    };
  }).sort((a, b) => a.movementPattern.localeCompare(b.movementPattern));
  const roleOrder: ExposureTrainingRole[] = ["primary", "accessory", "corrective", "deprioritized", "untagged"];
  const trainingRoles = Array.from(roles.entries()).map<TrainingRoleExposure>(([trainingRole, rows]) => ({
    trainingRole,
    qualifyingSets: rows.filter((row) => row.kind !== "control").length,
    controlExposures: rows.filter((row) => row.kind === "control").length,
    sessionCount: new Set(rows.map((row) => row.sessionId)).size,
    distinctCanonicalExerciseCount: new Set(rows.map((row) => row.canonicalExerciseId).filter(Boolean)).size,
    latestExposureAt: Math.max(...rows.map((row) => row.at)),
  })).sort((a, b) => roleOrder.indexOf(a.trainingRole) - roleOrder.indexOf(b.trainingRole));
  return {
    kind: args.kind,
    startAt: args.startAt,
    endAt: args.endAt,
    startLocalDate: localDateKey(new Date(args.startAt)),
    endLocalDate: localDateKey(new Date(args.endExclusive ? args.endAt - 1 : args.endAt)),
    isCompleteCalendarPeriod: args.complete,
    completedStrengthSessions: args.completedStrengthSessions.filter((session) => inRange(session.endedAt)).length,
    movementPatterns,
    trainingRoles,
    taxonomy: {
      qualifyingSetCount: args.taxonomyPeriod.qualifyingSetCount,
      controlExposureCount: args.taxonomyPeriod.controlExposureCount,
      accounting: args.taxonomyPeriod.accounting,
      controlAccounting: args.taxonomyPeriod.controlAccounting,
      specificPatternQualifying: args.taxonomyPeriod.specificPatternQualifying,
      specificPatternControls: args.taxonomyPeriod.specificPatternControls,
      compoundFamilyRollups: args.taxonomyPeriod.compoundFamilyRollups,
      broadFamilyOnlyQualifying: args.taxonomyPeriod.broadFamilyOnlyQualifying,
      qualifyingProvenance: args.taxonomyPeriod.qualifyingProvenance,
    },
    ...(unclassified.length ? {
      unclassifiedExerciseCount: new Set(unclassified.map((row) => row.canonicalExerciseId ?? row.sourceExerciseId ?? `${row.sessionId}:${row.limitation ?? "unresolved"}`)).size,
      unclassifiedSetCount: unclassified.length,
    } : {}),
    limitations,
  };
}

export function buildTrainingExposureContext(args: {
  sessionItems?: readonly SessionItem[];
  sessions: readonly Session[];
  sets: readonly SetEntry[];
  tracks: readonly Track[];
  exercises: readonly Exercise[];
  dedicatedCardioObservations?: readonly CardioWalkEvent[];
  intendedWeeklySchedule?: IntendedWeeklyScheduleContext;
  asOf: number;
}): TrainingExposureContext {
  const asOf = Number.isFinite(args.asOf) ? args.asOf : Date.now();
  const boundaries = buildTrainingCalendarBoundaries(asOf);
  const source = buildTrainingExposureEventSource(args);
  const classification = buildDualMovementClassificationDiagnostic({ events: source.events, candidateMappings: [], classificationMode: 'resolved_events', asOf });
  const events = source.events;
  const completedStrengthSessions = [...source.completedStrengthSessions];
  const cardioTimestamps = (args.dedicatedCardioObservations ?? [])
    .map((event) => event.endedAt)
    .filter((at): at is number => Number.isFinite(at) && Number(at) <= asOf);
  const calendar = buildTrainingCalendarContext({
    asOf,
    completedStrengthSessionTimestamps: completedStrengthSessions.map((session) => session.endedAt),
    completedDedicatedCardioSessionTimestamps: cardioTimestamps,
    intendedWeeklySchedule: args.intendedWeeklySchedule,
  });
  return {
    generatedAt: asOf,
    ...(completedStrengthSessions.length
      ? { latestCompletedStrengthSessionAt: Math.max(...completedStrengthSessions.map((session) => session.endedAt)) }
      : {}),
    calendar,
    windows: {
      currentWeekToDate: buildWindow({ kind: "week_to_date", startAt: boundaries.currentWeekStartAt, endAt: asOf, complete: false, events, completedStrengthSessions, taxonomyPeriod: classification.periods[0] }),
      previousCompleteWeek: buildWindow({ kind: "previous_complete_week", startAt: boundaries.previousWeekStartAt, endAt: boundaries.currentWeekStartAt, endExclusive: true, complete: true, events, completedStrengthSessions, taxonomyPeriod: classification.periods[1] }),
      rolling14Days: buildWindow({ kind: "rolling_14_days", startAt: boundaries.rolling14DaysStartAt, endAt: asOf, complete: false, events, completedStrengthSessions, taxonomyPeriod: classification.periods[2] }),
      rolling28Days: buildWindow({ kind: 'rolling_28_days', startAt: classification.periods[3].startAt ?? asOf, endAt: asOf, complete: false, events, completedStrengthSessions, taxonomyPeriod: classification.periods[3] }),
      rolling90Days: buildWindow({ kind: 'rolling_90_days', startAt: classification.periods[4].startAt ?? asOf, endAt: asOf, complete: false, events, completedStrengthSessions, taxonomyPeriod: classification.periods[4] }),
      allHistory: buildWindow({ kind: 'all_history', startAt: classification.periods[5].startAt ?? asOf, endAt: asOf, complete: false, events, completedStrengthSessions, taxonomyPeriod: classification.periods[5] }),
    },
  };
}

/**
 * Shared read-only source for production Training Exposure and isolated audits.
 * Keeping eligibility and identity resolution here prevents diagnostic drift.
 */
export function buildTrainingExposureEventSource(args: {
  sessionItems?: readonly SessionItem[];
  sessions: readonly Session[];
  sets: readonly SetEntry[];
  tracks: readonly Track[];
  exercises: readonly Exercise[];
  asOf: number;
}): TrainingExposureEventSource {
  const asOf = Number.isFinite(args.asOf) ? args.asOf : Date.now();
  const completedSessions = (args.sessions ?? []).filter((session) => !session.deletedAt && Number.isFinite(session.endedAt) && Number(session.endedAt) <= asOf);
  const sessionsById = new Map(completedSessions.map((session) => [session.id, session]));
  const tracksById = new Map((args.tracks ?? []).map((track) => [track.id, track]));
  const exercises = (args.exercises ?? []).slice();
  const exercisesById = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const resolverIndex = buildExerciseResolverIndex(exercises);
  const events: TrainingExposureEvent[] = [];
  const strengthSessionIds = new Set<string>();

  for (const set of args.sets ?? []) {
    const session = sessionsById.get(set.sessionId);
    if (!session || set.deletedAt || set.setType === "warmup" || !meaningfulPayload(set)) continue;
    const track = tracksById.get(set.trackId);
    if (!track) continue;
    let kind = trackKind(track);
    const performedIntent = resolvePerformedSetIntent(set, track);
    let isControlIntent = performedIntent === "technique" || performedIntent === "control";
    const hasStructured = set.trainingIntent !== undefined || args.sessionItems?.some(i => i.sessionId === set.sessionId && i.trackId === set.trackId && i.trainingIntent !== undefined);
    if (!kind && !hasStructured) continue;
    if (!hasStructured && kind === "work" && !isControlIntent && performedIntent !== "working" && performedIntent !== "drop" && performedIntent !== "failure") continue;
    const source = track.exerciseId ? exercisesById.get(track.exerciseId) : undefined;
    let resolved = terminalExercise(source, exercisesById);
    if (!source && track.displayName) {
      const byName = resolveExerciseFromIndex({ rawName: track.displayName, allowAlias: true, followMerged: true, includeArchived: true }, resolverIndex);
      resolved = { exercise: byName.canonicalExercise ?? byName.exercise, limitation: byName.warnings[0] };
    }
    const canonical = resolved.exercise;
    const context = hasStructured ? resolveCanonicalPerformedTrainingContext({ set, track, exerciseId: canonical?.id ?? '', sessionItems: args.sessionItems }) : undefined;
    if (context) {
      // New metadata requires exact-ID exercise ownership; the legacy name
      // fallback above remains available only to historical records.
      if (!set.completedAt || !source || !canonical || context.source !== 'structured') continue;
      kind = trackKind(set.trainingIntent?.snapshot?.context.track ?? track);
      if (!kind) continue;
      if (context.resolution.state === 'legacy') {
        const intent = context.resolution.legacy.intent;
        isControlIntent = intent === 'technique' || intent === 'control';
        if (kind === 'work' && !isControlIntent && !['working', 'drop', 'failure'].includes(intent)) continue;
      } else {
        isControlIntent = context.resolution.exposure === 'practice' || context.resolution.exposure === 'control';
        if (!isControlIntent && decideTrainingEligibility(context.resolution).qualifyingExposure !== 'potentially_eligible') continue;
        kind = isControlIntent ? 'control' : 'work';
      }
    }
    if (kind === "work" && (
      canonical?.category === "Mobility"
      || canonical?.category === "Warmup"
      || explicitlyNamedMobilityOrDrill(canonical)
    )) continue;
    const fallback = canonical ? classifyAnchorMovementFamily(canonical.name) : "unknown";
    const movementPattern = explicitMovement(canonical) ?? (fallback !== "unknown" ? fallback : exactCompoundMovementFallback(canonical));
    const movementPatternExempt = !movementPattern && kind === "work" && knownAccessoryIsolation(canonical);
    const performedSetLaterality = isSideSpecificExercise(canonical) ? 'unilateral' : 'unknown';
    const hasPersisted = canonical?.movementTaxonomy !== undefined;
    const movementClassification = !canonical ? undefined : hasPersisted
      ? resolvePersistedMovementTaxonomy(canonical.movementTaxonomy, performedSetLaterality)
      : resolveMovementTaxonomyClassification({
        ...(explicitMovement(canonical) ? { family: explicitMovement(canonical) } : movementPattern ? { pattern: movementPattern } : movementPatternExempt ? { disposition: 'accessory' } : {}),
        evidenceSource: explicitMovement(canonical) ? 'legacy_broad_metadata' : 'legacy_name_fallback',
        performedSetLaterality,
      });
    const role = parseTrainingRole(canonical?.trainingRole) ?? "untagged";
    const at = Number(set.completedAt ?? session.endedAt);
    if (!Number.isFinite(at) || at > asOf) continue;
    events.push({
      ...(context ? { trainingContext: context } : {}),
      at,
      setId: set.id,
      sessionId: session.id,
      canonicalExerciseId: canonical?.id,
      sourceExerciseId: source?.id,
      movementPattern,
      movementClassification,
      classificationOrigin: !canonical ? 'unresolved' : hasPersisted ? 'persisted' : 'legacy',
      trainingRole: role,
      kind: kind === "control" || isControlIntent ? "control" : (context ? set.setType : performedIntent) as "working" | "drop" | "failure",
      unilateralSide: isSideSpecificExercise(canonical),
      movementPatternExempt,
      limitation: resolved.limitation ?? (hasPersisted ? movementClassification?.issues.join(' ') || undefined : !movementPattern && !movementPatternExempt && kind === "work" ? `Movement pattern is unavailable for ${canonical?.name ?? track.displayName ?? "an unresolved exercise"}.` : undefined),
    });
    if (kind === "work" && !isControlIntent) strengthSessionIds.add(session.id);
  }

  const completedStrengthSessions = completedSessions
    .filter((session) => strengthSessionIds.has(session.id))
    .map((session) => ({ id: session.id, endedAt: Number(session.endedAt) }));
  return Object.freeze({
    events: Object.freeze(events.map((event) => Object.freeze({ ...event }))),
    completedStrengthSessions: Object.freeze(completedStrengthSessions.map((session) => Object.freeze({ ...session }))),
  });
}
