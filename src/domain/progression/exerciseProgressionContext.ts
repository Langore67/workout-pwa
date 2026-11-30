import type { Exercise, MetricMode, Session, SessionItem, SetEntry, Track } from "../../db";
import { comparableTrainingCandidate, strengthComparisonCompatibility, strengthComparisonGroup, type StrengthComparisonIdentity } from '../strength/comparableTrainingContext';
import {
  buildExerciseResolverIndex,
  resolveExerciseFromIndex,
  type ExerciseResolverIndex,
} from "../exercises/exerciseResolver";
import { computeScoredE1RM } from "../../strength/Strength";
import { resolvePerformedSetIntent } from "../sets/performedSetIntent";

export const EXERCISE_PROGRESSION_LOOKBACK_DAYS = 28;
export const MAX_EXERCISE_PROGRESSION_OBSERVATIONS = 5;
export const EXERCISE_PROGRESSION_SIMILAR_TOLERANCE = 0.03;

export type ExerciseProgressionDirection =
  | "higher"
  | "lower"
  | "similar"
  | "insufficient_context";

export type ExerciseProgressionBestSet = {
  setId: string;
  load?: number;
  isBodyweight?: boolean;
  reps?: number;
  rir?: number;
  e1RM?: number;
  time?: number;
  distance?: number;
  distanceUnit?: "m" | "steps";
};

export type ExerciseProgressionObservation = {
  comparisonIdentity?: StrengthComparisonIdentity;
  sessionId: string;
  observedAt: number;
  bestWorkingSet?: ExerciseProgressionBestSet;
  load?: number;
  reps?: number;
  rir?: number;
  e1RM?: number;
  volume?: number;
  maxReps?: number;
  maxLoad?: number;
  time?: number;
  distance?: number;
  distanceUnit?: "m" | "steps";
};

export type ExerciseProgressionContext = {
  historicalEligibleObservations?: ExerciseProgressionObservation[];
  structuredEvidence?: { latestPerformedAt?: number; productiveTechniqueSetCount: number; excludedSetIds: string[]; incompatibleObservationCount: number; executionEquivalence: 'recorded_cohort' | 'unverified' };
  exerciseId: string;
  exerciseName: string;
  metricMode: MetricMode;
  latestObservationAt?: number;
  observationCount: number;
  recentObservations: ExerciseProgressionObservation[];
  bestRecentObservation?: ExerciseProgressionObservation;
  direction: ExerciseProgressionDirection;
  limitations: string[];
};

export type BuildExerciseProgressionContextInput = {
  sessionItems?: readonly SessionItem[];
  exerciseId: string;
  exercises: readonly Exercise[];
  tracks: readonly Track[];
  sessions: readonly Session[];
  sets: readonly SetEntry[];
  asOf?: number;
  lookbackDays?: number;
  maxObservations?: number;
};

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function positive(value: unknown): value is number {
  return finite(value) && value > 0;
}

function metricMode(exercise: Exercise): MetricMode {
  return exercise.metricMode === "time" || exercise.metricMode === "distance"
    ? exercise.metricMode
    : "reps";
}

function canonicalExercise(exercise: Exercise, index: ExerciseResolverIndex): Exercise | undefined {
  const resolved = resolveExerciseFromIndex(
    { rawName: exercise.name, allowAlias: true, followMerged: true, includeArchived: true },
    index
  );
  return resolved.canonicalExercise ?? resolved.exercise;
}

function completedSessionTime(session: Session): number | undefined {
  return positive(session.endedAt) && !session.deletedAt ? session.endedAt : undefined;
}

function completedWorkingSet(set: SetEntry, track?: Track): boolean {
  return resolvePerformedSetIntent(set, track) === "working" && positive(set.completedAt) && !set.deletedAt;
}

function setSnapshot(set: SetEntry, mode: MetricMode, options: { bodyweight: boolean; repsOnly: boolean }): ExerciseProgressionBestSet {
  const snapshot: ExerciseProgressionBestSet = { setId: set.id };
  if (finite(set.weight) && !options.repsOnly) snapshot.load = set.weight;
  if (options.bodyweight && (set.weight == null || set.weight === 0)) snapshot.isBodyweight = true;
  if (positive(set.reps)) snapshot.reps = set.reps;
  if (finite(set.rir)) snapshot.rir = set.rir;
  if (mode === "reps" && positive(set.weight) && positive(set.reps)) {
    const value = computeScoredE1RM(set.weight, set.reps);
    if (value > 0) snapshot.e1RM = value;
  }
  if (mode === "time" && positive(set.seconds)) snapshot.time = set.seconds;
  if (mode === "distance" && positive(set.distance)) {
    snapshot.distance = set.distance;
    snapshot.distanceUnit = set.distanceUnit ?? "m";
  }
  return snapshot;
}

function bestSet(sets: readonly SetEntry[], mode: MetricMode, tracksById: Map<string, Track>, exercise: Exercise): ExerciseProgressionBestSet | undefined {
  const snapshots = sets.map((set) => setSnapshot(set, mode, {
    bodyweight: exercise.category === "Bodyweight",
    repsOnly: tracksById.get(set.trackId)?.trackingMode === "repsOnly",
  }));
  if (mode === "time") {
    return snapshots.filter((row) => positive(row.time)).sort((a, b) => (b.time as number) - (a.time as number))[0];
  }
  if (mode === "distance") {
    return snapshots.filter((row) => positive(row.distance)).sort((a, b) => (b.distance as number) - (a.distance as number))[0];
  }
  return snapshots.sort((a, b) => {
    const e1Difference = (b.e1RM ?? -Infinity) - (a.e1RM ?? -Infinity);
    if (e1Difference) return e1Difference;
    const repsDifference = (b.reps ?? -Infinity) - (a.reps ?? -Infinity);
    if (repsDifference) return repsDifference;
    return (b.load ?? -Infinity) - (a.load ?? -Infinity);
  })[0];
}

function observation(sessionId: string, observedAt: number, sets: readonly SetEntry[], mode: MetricMode, tracksById: Map<string, Track>, exercise: Exercise) {
  const best = bestSet(sets, mode, tracksById, exercise);
  const row: ExerciseProgressionObservation = { sessionId, observedAt };
  if (best) {
    row.bestWorkingSet = best;
    if (finite(best.load)) row.load = best.load;
    if (positive(best.reps)) row.reps = best.reps;
    if (finite(best.rir)) row.rir = best.rir;
    if (positive(best.e1RM)) row.e1RM = best.e1RM;
    if (positive(best.time)) row.time = best.time;
    if (positive(best.distance)) {
      row.distance = best.distance;
      row.distanceUnit = best.distanceUnit;
    }
  }
  if (mode === "reps") {
    const reps = sets.map((set) => set.reps).filter(positive);
    if (reps.length) row.maxReps = Math.max(...reps);
    const loads = sets.map((set) => set.weight).filter(positive);
    if (loads.length) row.maxLoad = Math.max(...loads);
    const volume = sets.reduce(
      (sum, set) => sum + (positive(set.weight) && positive(set.reps) ? set.weight * set.reps : 0),
      0
    );
    if (volume > 0) row.volume = volume;
  }
  return row;
}

function comparisonValue(row: ExerciseProgressionObservation, mode: MetricMode): number | undefined {
  if (mode === "time") return row.time;
  if (mode === "distance") return row.distance;
  return row.e1RM ?? row.maxReps;
}

function getDirection(rows: readonly ExerciseProgressionObservation[], mode: MetricMode): ExerciseProgressionDirection {
  const latest = rows[0];
  if (!latest) return "insufficient_context";
  const latestValue = comparisonValue(latest, mode);
  if (!positive(latestValue)) return "insufficient_context";

  let prior = rows.slice(1).filter((row) => positive(comparisonValue(row, mode)));
  if (mode === "distance") {
    prior = prior.filter((row) => row.distanceUnit === latest.distanceUnit);
  }
  if (mode === "reps" && !positive(latest.e1RM)) {
    prior = prior.filter((row) => !positive(row.e1RM) && row.load === latest.load);
  } else if (mode === "reps") {
    prior = prior.filter((row) => positive(row.e1RM));
  }
  if (!prior.length) return "insufficient_context";

  const values = prior.map((row) => comparisonValue(row, mode) as number).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const baseline = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  const difference = (latestValue - baseline) / baseline;
  if (Math.abs(difference) <= EXERCISE_PROGRESSION_SIMILAR_TOLERANCE) return "similar";
  return difference > 0 ? "higher" : "lower";
}

export function compatibleProgressionObservations(rows: readonly ExerciseProgressionObservation[], exerciseId: string): ExerciseProgressionObservation[] {
  const identity = (row: ExerciseProgressionObservation): StrengthComparisonIdentity => row.comparisonIdentity ?? { exerciseId, structured: false, executionStandard: { kind: 'unknown' } };
  return rows.length ? rows.filter(row => strengthComparisonCompatibility(identity(rows[0]), identity(row)).comparable) : [];
}

function bestObservation(rows: readonly ExerciseProgressionObservation[], mode: MetricMode) {
  return rows
    .filter((row) => positive(comparisonValue(row, mode)))
    .slice()
    .sort((a, b) => (comparisonValue(b, mode) as number) - (comparisonValue(a, mode) as number))[0];
}

export function buildExerciseProgressionContext(
  input: BuildExerciseProgressionContextInput
): ExerciseProgressionContext | null {
  const exercises = Array.from(input.exercises ?? []);
  const index = buildExerciseResolverIndex(exercises);
  const requested = exercises.find((exercise) => exercise.id === input.exerciseId);
  if (!requested) return null;
  const canonical = canonicalExercise(requested, index);
  if (!canonical) return null;
  const mode = metricMode(canonical);
  const canonicalTrackIds = new Set(
    (input.tracks ?? [])
      .filter((track) => {
        const direct = exercises.find((exercise) => exercise.id === track.exerciseId);
        return direct ? canonicalExercise(direct, index)?.id === canonical.id : false;
      })
      .map((track) => track.id)
  );
  const tracksById = new Map((input.tracks ?? []).map((track) => [track.id, track]));
  const asOf = finite(input.asOf) ? input.asOf : Date.now();
  const lookbackDays = positive(input.lookbackDays)
    ? input.lookbackDays
    : EXERCISE_PROGRESSION_LOOKBACK_DAYS;
  const cutoff = asOf - lookbackDays * 24 * 60 * 60 * 1000;
  const sessions = (input.sessions ?? [])
    .map((session) => ({ session, at: completedSessionTime(session) }))
    .filter((row): row is { session: Session; at: number } => positive(row.at) && row.at >= cutoff && row.at <= asOf)
    .sort((a, b) => b.at - a.at);
  const setsBySession = new Map<string, SetEntry[]>();
  const identities = new Map<string, StrengthComparisonIdentity>();
  const structuredSets: Array<{ set: SetEntry; candidate: ReturnType<typeof comparableTrainingCandidate> }> = [];
  const excludedUnloadedSets: SetEntry[] = [];
  for (const set of input.sets ?? []) {
    if (!canonicalTrackIds.has(set.trackId)) continue;
    const track = tracksById.get(set.trackId);
    if (!track) continue;
    const candidate = comparableTrainingCandidate({ set, track, exerciseId: canonical.id, exercises, sessionItems: input.sessionItems }, completedWorkingSet);
    if (candidate.context) structuredSets.push({ set, candidate });
    if (!candidate.eligible) continue;
    identities.set(set.id, candidate.identity);
    if (mode === "reps") {
      if (!positive(set.reps)) continue;
      const canCompareWithoutPositiveLoad = canonical.category === "Bodyweight" || track?.trackingMode === "repsOnly";
      const hasRecordedLoad = positive(set.weight) || (finite(set.weight) && set.weight < 0);
      if (!hasRecordedLoad && !canCompareWithoutPositiveLoad) {
        excludedUnloadedSets.push(set);
        continue;
      }
    }
    const key = `${set.sessionId}:${strengthComparisonGroup(candidate.identity)}`;
    const group = setsBySession.get(key) ?? [];
    group.push(set);
    setsBySession.set(key, group);
  }
  const allObservations = sessions
    .flatMap(({ session, at }) => [...setsBySession.values()].filter(group => group[0].sessionId === session.id).map(group => {
      const row = observation(session.id, at, group, mode, tracksById, canonical);
      // Preserve historical object shape; mixed known/unknown cohorts never pool volume.
      const identity = identities.get(group.find(set => identities.get(set.id)?.structured)?.id ?? group[0].id)!;
      if (identity.structured) row.comparisonIdentity = identity;
      return row;
    }))
    .filter((row) => positive(comparisonValue(row, mode)));
  const maxObservations = positive(input.maxObservations)
    ? Math.floor(input.maxObservations)
    : MAX_EXERCISE_PROGRESSION_OBSERVATIONS;
  const compatible = compatibleProgressionObservations(allObservations, canonical.id);
  const ambiguousLatest = allObservations.some(row => row.observedAt === allObservations[0]?.observedAt && !compatible.includes(row));
  const comparableObservations = ambiguousLatest ? [] : compatible;
  const recentObservations = comparableObservations.slice(0, maxObservations);
  const limitations: string[] = [];
  if (ambiguousLatest) limitations.push('The latest session contains incompatible execution cohorts; no single current execution standard or direct trend can be selected.');
  if (!recentObservations.length) limitations.push("No comparable completed working-set observations in the recent window.");
  else if (recentObservations.length < 2) limitations.push("Fewer than two comparable observations in the recent window.");
  const recentSessionIds = new Set(sessions.map(({ session }) => session.id));
  const recentStructured = structuredSets.filter(row => recentSessionIds.has(row.set.sessionId));
  const incompatibleCount = allObservations.length - comparableObservations.length;
  if (recentStructured.length && incompatibleCount) limitations.push(`${incompatibleCount} observation(s) have incompatible or unverified execution-cohort relationships and are excluded from direct comparison.`);
  if (recentStructured.length && recentObservations[0]?.comparisonIdentity?.executionStandard.kind !== 'cohort') limitations.push('Execution-standard equivalence is unverified; ordinary unknown-standard observations retain practical comparability.');
  const techniqueCount = recentStructured.filter(row => row.candidate.context?.source === 'structured' && row.candidate.context.resolution.objective === 'technique_development' && row.candidate.context.resolution.exposure === 'productive' && row.candidate.context.resolution.setType !== 'warmup' && positive(row.set.completedAt) && !row.set.deletedAt).length;
  if (techniqueCount) limitations.push(`${techniqueCount} productive technique set(s) record training activity, not ordinary comparable strength evidence.`);
  const excludedUnloadedCount = excludedUnloadedSets.filter((set) => recentSessionIds.has(set.sessionId)).length;
  if (excludedUnloadedCount) limitations.push(`${excludedUnloadedCount} weighted-rep working set${excludedUnloadedCount === 1 ? " had" : "s had"} missing or zero load and were excluded from progression comparison.`);
  if (mode === "reps" && recentObservations.length && !recentObservations.some((row) => positive(row.e1RM))) {
    limitations.push("No valid capped e1RM is available; direction uses directly comparable max reps.");
  }

  return {
    ...(structuredSets.length ? { historicalEligibleObservations: allObservations } : {}),
    ...(recentStructured.length ? { structuredEvidence: {
      latestPerformedAt: recentStructured.filter(row => positive(row.set.completedAt) && !row.set.deletedAt).map(row => row.set.completedAt as number).sort((a, b) => b - a)[0],
      productiveTechniqueSetCount: techniqueCount,
      excludedSetIds: recentStructured.filter(row => !row.candidate.eligible).map(row => row.set.id),
      incompatibleObservationCount: incompatibleCount,
      executionEquivalence: (recentObservations[0]?.comparisonIdentity?.executionStandard.kind === 'cohort' ? 'recorded_cohort' : 'unverified') as 'recorded_cohort' | 'unverified',
    } } : {}),
    exerciseId: canonical.id,
    exerciseName: canonical.name,
    metricMode: mode,
    latestObservationAt: ambiguousLatest ? allObservations[0]?.observedAt : recentObservations[0]?.observedAt,
    observationCount: ambiguousLatest ? allObservations.length : comparableObservations.length,
    recentObservations,
    bestRecentObservation: bestObservation(recentObservations, mode),
    direction: getDirection(recentObservations, mode),
    limitations,
  };
}
