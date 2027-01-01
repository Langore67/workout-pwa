import { buildPlannedWorkoutTemplates } from './plannedWorkoutTemplates';
import { buildMesocycleCoachEvidence } from './mesocyclePlanning';
import {
  db,
  type BodyMetricEntry,
  type Session,
  type SetEntry,
  type Track,
} from "../../db";
import {
  computeStrengthIndexAt,
  computeStrengthTrend,
  type StrengthPattern,
} from "../../strength/Strength";
import { computeStrengthSignalV2 } from "../../strength/v2/computeStrengthSignalV2";
import {
  assessComparableStrengthEvidence,
  buildStrengthComparabilityEvidence,
} from "../../strength/strengthComparabilityEvidence";
import {
  getBodyFatPctRaw,
  getFatMassLb,
  getLeanMassLb,
  getVisceralFatEstimate,
  getWeightLb,
  getWaistIn,
  waistToHeightHealthyWaistTarget,
  waistToHeightRatio,
  waistToHeightStatus,
} from "../../body/bodyCalculations";
import { computeHydrationConfidenceFromBodyRows } from "../../body/hydrationConfidence";
import { pickTime } from "../../body/bodySignalModel";
import { computeSignalConfidence } from "../../body/signalConfidence";
import {
  buildPhaseQualityInputsFromBodyRows,
  evaluateObjectiveAwarePhaseQuality,
} from "../../body/phaseQualityModel";
import { buildBodyConfidence } from "../../body/bodyConfidenceEngine";
import { buildRollingBodyMetric } from "../../body/bodyTrendAverages";
import { buildCardioWalkSummary } from "../cardio/buildCardioWalkSummary";
import { buildCardioProgressionContext } from "../cardio/cardioProgressionContext";
import { buildAerobicBaseContext } from "../cardio/aerobicBaseContext";
import { getAerobicBaseGoal } from "../cardio/aerobicBaseGoal";
import { buildAerobicBaseGoalProgress } from "../cardio/aerobicBaseGoalProgress";
import { buildAnchorIntelligence } from "./anchorIntelligence";
import type { SessionSnapshotTrackSummary } from "../../domain/coaching/sessionSnapshot";
import { buildRecentSessionNoteEvidence } from "../../domain/coaching/recentSessionNotes";
import {
  buildPatternSummary,
  type CompletedSession,
} from "./buildPatternSummary";
import { buildNextWorkoutFocus } from "./buildNextWorkoutFocus";
import { buildCoachIntelligence } from "./coachIntelligence";
import { buildCoachAssessmentProjection } from "./coachAssessment";
import { buildCoachingMemory } from "./coachingMemory";
import { buildExerciseVocabulary } from "./exerciseVocabulary";
import { buildCurrentMovementFocus } from "./currentMovementFocus";
import { buildGoalProgress } from "./goalEngine";
import { buildLeanPreservationComposite } from "./leanPreservationComposite";
import { selectRecentStrengthBuildingSessions } from "./strengthBuildingSessions";
import { buildCoachProgrammingContext } from "./programmingContext";
import { buildRecentExerciseProgressionPacket } from "./recentExerciseProgression";
import type {
  CoachExportAnchorLift,
  CoachExportBodyTrendInputs,
  CoachExportMetric,
  CoachExportMetrics,
  CoachExportRecency,
  CoachExportTrainingSignals,
} from "./types";
import { getCurrentPhase } from "../../config/appConfig";
import { resolveAnalyticalCoachingContext } from "../../profile/coachingContext";
import { getStrengthGoals } from "../../domain/goals/strengthGoals";
import { buildStrengthGoalProgressContexts } from "../../domain/goals/strengthGoalProgress";
import {
  getWeeklyTrainingSchedule,
  resolveIntendedWeeklySchedule,
} from "../../domain/schedule/weeklyTrainingSchedule";
import { localCalendarDateKey, resolveTrainingScheduleForDate } from "../../domain/schedule/trainingScheduleResolver";
import { buildTrainingExposureContext } from "../../domain/training/trainingExposureContext";
import { buildTrainingExposureEvidence } from '../../domain/training/trainingExposureEvidence';
import { buildStructuredTrainingEvidence } from './structuredTrainingEvidence';

const DAY_MS = 24 * 60 * 60 * 1000;
const HEIGHT_META_KEY = "profile.heightIn";

function anchorRecencyFromAgeDays(ageDays: number | null | undefined): CoachExportRecency {
  if (!Number.isFinite(ageDays as number)) return "historical";
  const days = Math.max(0, Math.floor(Number(ageDays)));
  if (days <= 21) return "recent";
  if (days <= 28) return "historical";
  return "stale";
}

function ageDaysBetween(asOf: number, timestamp: number | null | undefined) {
  if (!Number.isFinite(asOf) || !Number.isFinite(timestamp as number)) return null;
  const value = Math.floor(Math.max(0, asOf - Number(timestamp)) / DAY_MS);
  return Number.isFinite(value) ? value : null;
}

function cleanNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sortedBodyRows(rows: BodyMetricEntry[]): BodyMetricEntry[] {
  return (rows ?? [])
    .slice()
    .sort((a, b) => pickTime(b as any) - pickTime(a as any));
}

function findLatestValue(
  rows: BodyMetricEntry[],
  getter: (row: BodyMetricEntry) => number | undefined
): { value: number | null; at: number | null } {
  for (const row of rows) {
    const value = getter(row);
    const at = pickTime(row as any);
    if (value != null && Number.isFinite(value) && Number.isFinite(at) && at > 0) {
      return { value, at };
    }
  }
  return { value: null, at: null };
}

function findBaselineValue(
  rows: BodyMetricEntry[],
  getter: (row: BodyMetricEntry) => number | undefined,
  latestAt: number | null,
  days: number
): number | null {
  if (!latestAt || !Number.isFinite(latestAt)) return null;
  const target = latestAt - days * DAY_MS;

  let bestAfter: { at: number; value: number } | null = null;
  let bestBefore: { at: number; value: number } | null = null;

  for (const row of rows) {
    const value = getter(row);
    const at = pickTime(row as any);
    if (value == null || !Number.isFinite(value) || !Number.isFinite(at) || at <= 0) continue;

    if (at <= target) {
      if (!bestBefore || at > bestBefore.at) bestBefore = { at, value };
      continue;
    }

    if (at < latestAt) {
      if (!bestAfter || at < bestAfter.at) bestAfter = { at, value };
    }
  }

  return bestBefore?.value ?? bestAfter?.value ?? null;
}

function buildMetric(
  rows: BodyMetricEntry[],
  getter: (row: BodyMetricEntry) => number | undefined
): CoachExportMetric {
  const latest = findLatestValue(rows, getter);
  const baseline14d = findBaselineValue(rows, getter, latest.at, 14);

  return {
    latest: latest.value,
    baseline14d,
    delta14d:
      latest.value != null && baseline14d != null ? latest.value - baseline14d : null,
  };
}

async function readProfileHeightIn(): Promise<number | null> {
  try {
    const row = await db.app_meta.get(HEIGHT_META_KEY);
    const parsed = row?.valueJson ? JSON.parse(row.valueJson) : undefined;
    const heightIn = Number(parsed?.heightIn);
    return Number.isFinite(heightIn) && heightIn > 0 ? heightIn : null;
  } catch {
    return null;
  }
}

function buildHydration(rows: BodyMetricEntry[]) {
  const hydration = computeHydrationConfidenceFromBodyRows(rows);
  const latest = rows[0];
  if (!latest || !hydration) {
    return {
      latestWaterPct: null,
      confidenceLabel: "Unknown",
      confidenceScore: null,
      note: "Insufficient Data",
    };
  }

  return {
    latestWaterPct: cleanNumber(latest.bodyWaterPct),
    confidenceLabel: hydration.label || "Unknown",
    confidenceScore: cleanNumber(hydration.score),
    note: hydration.interpretation || hydration.detail || "Unknown",
    distortionLikely: !!(
      hydration.likelyHydrationDistortion || hydration.hydrationBaselineLow
    ),
  };
}

async function buildStrengthSignal(now: number) {
  const [current, prior14d, weeklyTrend] = await Promise.all([
    computeStrengthIndexAt(now, 28),
    computeStrengthIndexAt(now - 14 * DAY_MS, 28),
    computeStrengthTrend(13, 28),
  ]);

  const currentValue = cleanNumber(current.normalizedIndex);
  const priorValue = cleanNumber(prior14d.normalizedIndex);

  const best90d = (weeklyTrend ?? [])
    .filter((row) => now - row.weekEndMs <= 90 * DAY_MS)
    .map((row) => cleanNumber(row.normalizedIndex))
    .filter((value): value is number => value != null)
    .reduce<number | null>((best, value) => (best == null || value > best ? value : best), null);

  const best90dRow = (weeklyTrend ?? []).find((row) =>
    now - row.weekEndMs <= 90 * DAY_MS && row.normalizedIndex === best90d
  ) ?? null;

  return {
    value: {
      current: currentValue,
      delta14d:
        currentValue != null && priorValue != null ? currentValue - priorValue : null,
      vs90dBestPct:
        currentValue != null && best90d != null && best90d > 0
          ? ((currentValue - best90d) / best90d) * 100
          : null,
      currentBodyweight: cleanNumber(current.bodyweight),
      bodyweightDaysUsed: cleanNumber(current.bodyweightDaysUsed),
    },
    snapshots: { current, prior14d, best90d: best90dRow },
  };
}


async function buildAnchorLifts(generatedAt: number): Promise<CoachExportAnchorLift[]> {
  const result = await computeStrengthSignalV2({ persistConfigDefaults: false });

  const anchorForExport = {
    hinge: result.anchors.hinge,
    squat: result.anchors.squat,
    push: result.anchors.push ?? result.anchors.horizontalPush ?? result.anchors.verticalPush,
    pull: result.anchors.pull ?? result.anchors.verticalPull ?? result.anchors.horizontalPull,
  };

  const patterns: StrengthPattern[] = ["hinge", "push", "pull", "squat"];

  return patterns.map((pattern) => {
    const anchor = anchorForExport[pattern];
    const ageDays = ageDaysBetween(generatedAt, anchor?.latestSet?.completedAt ?? null);
    const recency = anchorRecencyFromAgeDays(ageDays);

    return {
      pattern,
      exerciseId: anchor?.exerciseId ?? null,
      exerciseName: anchor?.exerciseName ?? null,
      trackDisplayName: anchor?.exerciseName ?? null,
      effectiveWeightLb: anchor?.latestSet?.effectiveWeightLb ?? null,
      assistedBodyweight: anchor?.latestSet?.assistedBodyweight ?? null,
      reps: anchor?.latestSet?.reps ?? null,
      e1rm: anchor?.benchmarkE1RM ?? anchor?.capacity?.e1RM ?? null,
      performedAt: anchor?.latestSet?.completedAt ?? null,
      ageDays,
      recency,
      isStale: recency === "stale",
      benchmarkSelectionNote: anchor?.benchmarkSelectionNote ?? undefined,
    };
  });
}

function buildReadinessNotes(metrics: {
  hydrationNote: string;
  phaseQuality: CoachExportMetrics["phaseQuality"];
}) {
  const notes: string[] = [];
  notes.push(metrics.phaseQuality ? `Phase quality: ${metrics.phaseQuality.finalStatus}.` : "Phase quality: Insufficient Data.");
  if (metrics.phaseQuality?.quadrantNote) notes.push(metrics.phaseQuality.quadrantNote);
  notes.push(metrics.hydrationNote || "Hydration confidence: Unknown.");
  return notes;
}

function buildExportConfidence(args: {
  bodyComp: {
    weight: CoachExportMetric;
    waist: CoachExportMetric;
  };
  strengthSignal: {
    current: number | null;
    delta14d: number | null;
    vs90dBestPct: number | null;
  };
  waistEntryCount: number;
  waistTargetCount?: number;
}) {
  return computeSignalConfidence({
    waistEntryCount: args.waistEntryCount,
    waistTargetCount: args.waistTargetCount ?? 14,
    weightNow: args.bodyComp.weight.latest ?? undefined,
    weightPrev: args.bodyComp.weight.baseline14d ?? undefined,
    waistNow: args.bodyComp.waist.latest ?? undefined,
    waistPrev: args.bodyComp.waist.baseline14d ?? undefined,
    strengthNow: args.strengthSignal.current ?? undefined,
    strengthPrev:
      args.strengthSignal.current != null && args.strengthSignal.delta14d != null
        ? args.strengthSignal.current - args.strengthSignal.delta14d
        : undefined,
    strengthBest:
      args.strengthSignal.current != null && args.strengthSignal.vs90dBestPct != null
        ? args.strengthSignal.current /
          (1 + args.strengthSignal.vs90dBestPct / 100)
        : undefined,
    weightDelta: args.bodyComp.weight.delta14d ?? undefined,
    waistDelta: args.bodyComp.waist.delta14d ?? undefined,
    strengthDeltaPct:
      args.strengthSignal.current != null &&
      args.strengthSignal.delta14d != null &&
      args.strengthSignal.current - args.strengthSignal.delta14d > 0
        ? (args.strengthSignal.delta14d /
            (args.strengthSignal.current - args.strengthSignal.delta14d)) *
          100
        : undefined,
  });
}

function buildDataNotes(metrics: CoachExportMetrics) {
  const notes: string[] = [];

  if (metrics.bodyComp.weight.latest == null) notes.push("Missing bodyweight data.");
  if (metrics.bodyComp.waist.latest == null) notes.push("Missing waist data.");
  if (metrics.bodyComp.bodyFatPct.latest == null) notes.push("Missing body-fat data.");
  if (metrics.bodyComp.leanMass.latest == null) notes.push("Missing lean-mass data.");
  if (metrics.hydration.latestWaterPct == null) notes.push("Missing hydration/body-water data.");
  if (metrics.strengthSignal.current == null) notes.push("Missing strength signal data.");
  if (!metrics.anchorLifts.some((lift) => lift.e1rm != null)) notes.push("Missing anchor-lift data.");

  return notes;
}

function buildSessionTrackSummariesForExport(args: {
  session: Session;
  sets: SetEntry[];
  tracksById: Map<string, Track>;
}): SessionSnapshotTrackSummary[] {
  const { session, sets, tracksById } = args;
  const byTrackId = new Map<string, SetEntry[]>();

  for (const set of sets) {
    if (set.deletedAt) continue;
    if (set.sessionId !== session.id) continue;
    const bucket = byTrackId.get(set.trackId) ?? [];
    bucket.push(set);
    byTrackId.set(set.trackId, bucket);
  }

  return Array.from(byTrackId.entries())
    .map(([trackId, trackSets]) => {
      const track = tracksById.get(trackId);
      if (!track) return null;
      const completedCount = trackSets.filter((set) => !!set.completedAt && !set.deletedAt).length;
      return {
        displayName: track.displayName,
        trackType: track.trackType,
        trackingMode: track.trackingMode,
        completedSets: completedCount ? [`${completedCount} completed set${completedCount === 1 ? "" : "s"}`] : [],
      } satisfies SessionSnapshotTrackSummary;
    })
    .filter((value): value is SessionSnapshotTrackSummary => value != null);
}

export function buildTrainingSignalsFromRecentSessions(args: {
  sessions: Session[];
  sets: SetEntry[];
  tracks: Track[];
  asOf: number;
}) {
  const tracksById = new Map((args.tracks ?? []).map((track) => [track.id, track]));
  const recentSessions = selectRecentStrengthBuildingSessions({
    sessions: args.sessions,
    sets: args.sets,
    tracks: args.tracks,
    limit: 4,
    asOf: args.asOf,
    maxAgeDays: 21,
  });
  const completedSessions: CompletedSession[] = [];
  const stimulusCoverage: string[] = [];

  for (const session of recentSessions) {
    const trackSummaries = buildSessionTrackSummariesForExport({
      session,
      sets: args.sets,
      tracksById,
    });
    const completedExercises = trackSummaries.filter((summary) => summary.completedSets.length > 0).length;
    const totalExercises = trackSummaries.length;
    // Only objective performed-work counts enter this signal bundle. Human
    // notes remain available through Recent Session Observations.
    if (completedExercises === 0) continue;

    const coverage = `${completedExercises}/${totalExercises} exercises produced completed work`;
    stimulusCoverage.push(coverage);
    completedSessions.push({
      id: session.id,
      endedAt: session.endedAt ?? session.startedAt ?? null,
      trainingSignals: {
        movementQuality: [],
        stimulusCoverage: [coverage],
        fatigueReadiness: [],
        nextWorkoutFocus: [],
        discussWithGaz: [],
      },
    });
  }

  const trainingSignals: CoachExportTrainingSignals = {
    movementQuality: [],
    stimulusCoverage,
    fatigueReadiness: [],
    nextWorkoutFocus: [],
    discussWithGaz: [],
  };

  return {
    trainingSignals,
    completedSessions,
  };
}

export async function buildCoachExportMetrics(): Promise<CoachExportMetrics> {
  const generatedAt = Date.now();
  const currentPhase = await getCurrentPhase({ persistDefaultIfMissing: false });
  const coachingContext = await resolveAnalyticalCoachingContext(generatedAt);
  const heightIn = await readProfileHeightIn();
  const bodyRows = sortedBodyRows(((await db.bodyMetrics.toArray()) ?? []) as BodyMetricEntry[]);

  const waistMetric = buildMetric(bodyRows, getWaistIn);
  const waistToHeightLatest = waistToHeightRatio(waistMetric.latest, heightIn);
  const waistToHeightBaseline = waistToHeightRatio(waistMetric.baseline14d, heightIn);
  const healthyWaistTarget = waistToHeightHealthyWaistTarget(heightIn);
  const waistToHeight =
    waistToHeightLatest != null && healthyWaistTarget != null
      ? {
          latest: waistToHeightLatest,
          baseline14d: waistToHeightBaseline ?? null,
          delta14d:
            waistToHeightBaseline != null ? waistToHeightLatest - waistToHeightBaseline : null,
          status: waistToHeightStatus(waistToHeightLatest)!,
          healthyWaistTargetIn: healthyWaistTarget,
          distanceToThresholdIn:
            waistMetric.latest != null ? waistMetric.latest - healthyWaistTarget : null,
        }
      : undefined;

  const bodyComp = {
    weight: buildMetric(bodyRows, getWeightLb),
    waist: waistMetric,
    bodyFatPct: buildMetric(bodyRows, getBodyFatPctRaw),
    leanMass: buildMetric(bodyRows, getLeanMassLb),
    visceralFat: buildMetric(bodyRows, getVisceralFatEstimate),
    waistToHeight,
    bodyweightDelta7d: (() => {
      const latest = findLatestValue(bodyRows, getWeightLb);
      const baseline7d = findBaselineValue(bodyRows, getWeightLb, latest.at, 7);
      return latest.value != null && baseline7d != null ? latest.value - baseline7d : null;
    })(),
    bodyweightDelta14d: (() => {
      const latest = findLatestValue(bodyRows, getWeightLb);
      const baseline14d = findBaselineValue(bodyRows, getWeightLb, latest.at, 14);
      return latest.value != null && baseline14d != null ? latest.value - baseline14d : null;
    })(),
  };

  const weightTrend7d = buildRollingBodyMetric(bodyRows, getWeightLb, 7);
  const weightTrend14d = buildRollingBodyMetric(bodyRows, getWeightLb, 14);
  const bodyFatTrend14d = buildRollingBodyMetric(bodyRows, getBodyFatPctRaw, 14);
  const visceralFatTrend14d = buildRollingBodyMetric(bodyRows, getVisceralFatEstimate, 14);
  const leanMassTrend14d = buildRollingBodyMetric(bodyRows, getLeanMassLb, 14);
  const fatMassTrend14d = buildRollingBodyMetric(bodyRows, getFatMassLb, 14);
  const bodyWaterTrend14d = buildRollingBodyMetric(
    bodyRows,
    (row) => (typeof row.bodyWaterPct === "number" && Number.isFinite(row.bodyWaterPct) ? row.bodyWaterPct : undefined),
    14
  );
  const latestWaistRow = bodyRows.find((row) => getWaistIn(row) != null) ?? null;
  const waistSampleCount = bodyRows.filter((row) => getWaistIn(row) != null).length;
  const bodyTrendInputs: CoachExportBodyTrendInputs = {
    method: "rolling_5_data_points_except_waist",
    weight7d: weightTrend7d,
    weight14d: weightTrend14d,
    bodyFatPct: bodyFatTrend14d,
    visceralFat: visceralFatTrend14d,
    leanMass: leanMassTrend14d,
    fatMass: fatMassTrend14d,
    bodyWaterPct: bodyWaterTrend14d,
    waist: {
      rawLatest: bodyComp.waist.latest,
      baseline14d: bodyComp.waist.baseline14d,
      delta14d: bodyComp.waist.delta14d,
      sampleCount: waistSampleCount,
      latestAt: latestWaistRow ? pickTime(latestWaistRow as any) : null,
    },
  };
  const metricIsFresh = (latestAt: number | null | undefined) => Number.isFinite(latestAt) && Number(latestAt) <= generatedAt && generatedAt - Number(latestAt) <= 14 * DAY_MS;
  const bodyEvidenceFreshness = {
    weight: metricIsFresh(bodyTrendInputs.weight14d.latestAt),
    waist: metricIsFresh(bodyTrendInputs.waist.latestAt),
    bodyFatPct: metricIsFresh(bodyTrendInputs.bodyFatPct.latestAt),
    visceralFat: metricIsFresh(bodyTrendInputs.visceralFat?.latestAt),
    leanMass: metricIsFresh(bodyTrendInputs.leanMass.latestAt),
  };

  const coachBodyComp = {
    weight: {
      latest: weightTrend14d.rolling5,
      baseline14d: weightTrend14d.baseline14d,
      delta14d: weightTrend14d.delta14d,
    },
    waist: bodyComp.waist,
    bodyFatPct: {
      latest: bodyFatTrend14d.rolling5,
      baseline14d: bodyFatTrend14d.baseline14d,
      delta14d: bodyFatTrend14d.delta14d,
    },
    leanMass: {
      latest: leanMassTrend14d.rolling5,
      baseline14d: leanMassTrend14d.baseline14d,
      delta14d: leanMassTrend14d.delta14d,
    },
    visceralFat: bodyComp.visceralFat,
    waistToHeight,
    bodyweightDelta7d: weightTrend7d.delta14d,
    bodyweightDelta14d: weightTrend14d.delta14d,
  };

  const hydration = buildHydration(bodyRows);
  const bodyConfidence = buildBodyConfidence({
    bodyComp: coachBodyComp,
    hydration,
  });
  const strengthSignalBuild = await buildStrengthSignal(generatedAt);
  const strengthSignal = strengthSignalBuild.value;
  const [sessions, sets, tracks, exercises, strengthGoals, weeklySchedule, templates, aerobicBaseGoal, sessionItems, templateItems, folders, variants, mesocycles, mesocycleRevisions, mesocycleWorkoutDefinitions, mesocycleOccurrences] = await Promise.all([
    db.sessions.toArray(),
    db.sets.toArray(),
    db.tracks.toArray(),
    db.exercises.toArray(),
    getStrengthGoals(),
    getWeeklyTrainingSchedule(),
    db.templates.toArray(),
    getAerobicBaseGoal(),
    db.sessionItems.toArray(),
    db.templateItems.toArray(),
    db.folders.toArray(),
    db.exerciseVariants.toArray(),
    db.mesocycles.toArray(),
    db.mesocycleRevisions.toArray(),
    db.mesocycleWorkoutDefinitions.toArray(),
    db.mesocycleOccurrences.toArray(),
  ]);
  const intendedWeeklySchedule = resolveIntendedWeeklySchedule(weeklySchedule, templates ?? []);
  const dailySchedule = resolveTrainingScheduleForDate({
    selectedLocalDate: localCalendarDateKey(new Date(generatedAt)),
    weeklySchedule,
    templates: templates ?? [],
    plans: mesocycles,
    revisions: mesocycleRevisions,
    definitions: mesocycleWorkoutDefinitions,
    occurrences: mesocycleOccurrences,
    sessions: sessions ?? [],
  });
  const cardioSummary = buildCardioWalkSummary({
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    recentLimit: 5,
  });
  const cardioProgression = buildCardioProgressionContext(cardioSummary.normalizedWalks, { asOf: generatedAt });
  const aerobicBase = buildAerobicBaseContext(cardioSummary.normalizedWalks, { asOf: generatedAt });
  const aerobicBaseGoalProgress = buildAerobicBaseGoalProgress(aerobicBaseGoal, aerobicBase);
  const trainingExposure = buildTrainingExposureContext({
    sessionItems,
    sessions: sessions ?? [], sets: sets ?? [], tracks: tracks ?? [], exercises: exercises ?? [],
    dedicatedCardioObservations: cardioSummary.normalizedWalks,
    intendedWeeklySchedule,
    asOf: generatedAt,
  });
  const sharedStrengthTrend = await computeStrengthTrend(12, 28);
  const anchorLifts = await buildAnchorLifts(generatedAt);
  const anchorIntelligence = buildAnchorIntelligence({
    sessionItems,
    anchors: anchorLifts,
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    asOf: generatedAt,
  });
  const strengthComparabilityEvidence = buildStrengthComparabilityEvidence({
    sessionItems,
    trend: sharedStrengthTrend,
    exercises: exercises ?? [],
    tracks: tracks ?? [],
    sessions: sessions ?? [],
    sets: sets ?? [],
    anchors: anchorIntelligence,
    strengthSignalSnapshots: strengthSignalBuild.snapshots,
    asOf: generatedAt,
  });
  const comparableStrengthAssessment = assessComparableStrengthEvidence(strengthComparabilityEvidence);
  const phaseQualityInputs = buildPhaseQualityInputsFromBodyRows(
    bodyRows,
    10,
    bodyConfidence,
    {
      weight: bodyTrendInputs.weight14d,
      bodyFatPct: bodyTrendInputs.bodyFatPct,
      leanMass: bodyTrendInputs.leanMass,
    }
  );
  phaseQualityInputs.comparableStrength = comparableStrengthAssessment;
  const phaseQuality =
    (phaseQualityInputs.sampleCount ?? 0) > 0 ? evaluateObjectiveAwarePhaseQuality(coachingContext, phaseQualityInputs, {
      weightFresh: bodyEvidenceFreshness.weight,
      waistFresh: bodyEvidenceFreshness.waist,
    }) : null;
  const recentExerciseProgression = buildRecentExerciseProgressionPacket({
    sessionItems,
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    anchorLifts: anchorIntelligence,
    asOf: generatedAt,
  });
  const recentSessionNoteEvidence = buildRecentSessionNoteEvidence(
    {
      sessions: sessions ?? [],
      sets: sets ?? [],
      tracks: tracks ?? [],
      exercises: exercises ?? [],
    },
    { now: generatedAt }
  );
  const strengthGoalProgress = buildStrengthGoalProgressContexts({
    sessionItems,
    goals: strengthGoals,
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    asOf: generatedAt,
  });
  const exerciseVocabulary = buildExerciseVocabulary({
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    anchorLifts: anchorIntelligence,
    asOf: generatedAt,
    limit: 25,
  });
  const trainingSignalBundle = buildTrainingSignalsFromRecentSessions({
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    asOf: generatedAt,
  });
  const leanPreservation = buildLeanPreservationComposite({
    leanMass: coachBodyComp.leanMass,
    weight: coachBodyComp.weight,
    waist: bodyComp.waist,
    bodyFatPct: coachBodyComp.bodyFatPct,
    hydration,
    bodyConfidence,
    strengthSignal,
    comparableStrength: comparableStrengthAssessment,
    coachingContext,
    evidenceFreshness: bodyEvidenceFreshness,
    fatigueSignals: trainingSignalBundle.trainingSignals.fatigueReadiness,
    recentPerformanceSignals: [
      ...trainingSignalBundle.trainingSignals.movementQuality,
      ...trainingSignalBundle.trainingSignals.stimulusCoverage,
      ...trainingSignalBundle.trainingSignals.fatigueReadiness,
      ...trainingSignalBundle.trainingSignals.nextWorkoutFocus,
    ],
  });
  const patternSummary = buildPatternSummary({
    sessions: trainingSignalBundle.completedSessions,
    trainingSignals: trainingSignalBundle.trainingSignals,
  });
  const coachingMemory = buildCoachingMemory({
    completedSessions: trainingSignalBundle.completedSessions,
    trainingSignals: trainingSignalBundle.trainingSignals,
    patternSummary,
  });
  const currentMovementFocus = buildCurrentMovementFocus({
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    exerciseVocabulary,
    coachingMemory,
    anchorLifts: anchorIntelligence,
    asOf: generatedAt,
  });
  const nextWorkoutFocus = buildNextWorkoutFocus({
    trainingSignals: trainingSignalBundle.trainingSignals,
    patternSummary,
    phaseQuality,
  });
  
   const waistEntryCount = bodyRows.filter((row) => Number.isFinite(getWaistIn(row))).length;
  const exportConfidence = buildExportConfidence({
    bodyComp: {
      weight: bodyComp.weight,
      waist: bodyComp.waist,
    },
    strengthSignal: {
      current: strengthSignal.current,
      delta14d: strengthSignal.delta14d,
      vs90dBestPct: strengthSignal.vs90dBestPct,
    },
    waistEntryCount,
    waistTargetCount: 14,
  }); 
  

  const readinessNotes = buildReadinessNotes({
    phaseQuality,
    hydrationNote: hydration.note,
  });
  const goalProgress = buildGoalProgress({
    goals: {},
    context: coachingContext,
    evidenceFreshness: bodyEvidenceFreshness,
    bodyComp: coachBodyComp,
  });

  const trainingExposureEvidence = buildTrainingExposureEvidence({ sessions, sets, tracks, exercises, sessionItems, asOf: generatedAt });
  const structuredTrainingEvidence = buildStructuredTrainingEvidence({ sessions, sets, tracks, exercises, sessionItems, asOf: generatedAt }, trainingExposureEvidence, recentSessionNoteEvidence);
  const metrics: CoachExportMetrics = {
    trainingExposureEvidence,
    ...(structuredTrainingEvidence ? { structuredTrainingEvidence } : {}),
    generatedAt,
    coachingContext,
    bodyEvidenceFreshness,
    currentPhase,
    bodyComp,
    bodyTrendInputs,
    hydration,
    cardioSummary,
    cardioProgression,
    aerobicBase,
    aerobicBaseGoalProgress,
    bodyConfidence,
    goalProgress,
    leanPreservation,
    strengthSignal,
    strengthComparabilityEvidence,
    comparableStrengthAssessment,
    phaseQuality,
    anchorLifts: anchorIntelligence,
    recentExerciseProgression,
    recentSessionNoteEvidence,
    strengthGoalProgress,
    intendedWeeklySchedule,
    trainingExposure,
    currentMovementFocus,
    exerciseVocabulary,
    trainingSignals: trainingSignalBundle.trainingSignals,
    coachingMemory,
    patternSummary,
    nextWorkoutFocus,
    readinessNotes,
    dataNotes: [],
    exportConfidence,
  };

  metrics.coachIntelligence = buildCoachIntelligence({
    ...metrics,
    bodyComp: coachBodyComp,
  });
  metrics.plannedWorkoutTemplates = buildPlannedWorkoutTemplates({
    templates, items: templateItems, folders, tracks, exercises, variants, schedule: intendedWeeklySchedule, dailySchedule,
  });
  metrics.mesocyclePlanning = buildMesocycleCoachEvidence({ asOf: generatedAt, plans: mesocycles, revisions: mesocycleRevisions,
    definitions: mesocycleWorkoutDefinitions, occurrences: mesocycleOccurrences, sessions, sessionItems, sets, tracks, exercises, dailySchedule });
  metrics.programmingContext = buildCoachProgrammingContext({
    sessionItems,
    metrics,
    sessions: sessions ?? [],
    sets: sets ?? [],
    tracks: tracks ?? [],
    exercises: exercises ?? [],
    asOf: generatedAt,
  });
  metrics.assessment = buildCoachAssessmentProjection(metrics, metrics.coachIntelligence?.recommendationEvidence ?? []);
  metrics.dataNotes = buildDataNotes(metrics);
  return metrics;
}
