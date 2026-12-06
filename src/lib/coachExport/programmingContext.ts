import type { Exercise, Session, SessionItem, SetEntry, Track } from "../../db";
import { TRAINING_ROLES, parseTrainingRole, type TrainingRole } from "../../domain/trainingRole";
import { buildCardioProgressionContext, CARDIO_PROGRESSION_LOOKBACK_DAYS } from "../cardio/cardioProgressionContext";
import { parseCardioActivityType } from "../cardio/cardioActivityType";
import { parseCardioIntent } from "../cardio/cardioIntent";
import { parseCardioFormat } from "../cardio/cardioFormat";
import { cardioInWindow } from '../cardio/cardioEvidence';
import { buildCardioStrengthInterferenceContext } from "./cardioStrengthInterferenceContext";
import { buildTrainingExposureContext } from "../../domain/training/trainingExposureContext";
import { localCalendarDayDifference } from "../../domain/training/trainingCalendarContext";
import type { CoachExportMetrics, CoachProgrammingContext } from "./types";

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function benchmarkText(anchor: CoachExportMetrics["anchorLifts"][number]) {
  const parts = [
    finite(anchor.effectiveWeightLb) ? `${anchor.effectiveWeightLb} lb` : undefined,
    finite(anchor.reps) ? `${anchor.reps} reps` : undefined,
    finite(anchor.e1rm) ? `e1RM ${anchor.e1rm.toFixed(1)} lb` : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(" x ").replace(" x e1RM", " | e1RM") : undefined;
}

function freshness(anchor: CoachExportMetrics["anchorLifts"][number]) {
  if (anchor.recency === "recent") return "fresh" as const;
  if (anchor.recency === "historical") return "aging" as const;
  if (anchor.recency === "stale") return "stale" as const;
  return "unknown" as const;
}

function uniqueDefined(values: Array<string | undefined>) {
  return [...new Set(values.filter((value): value is string => !!value))].sort();
}

function cardioDimensionValues<T extends string>(
  events: CardioExportEvent[],
  select: (event: CardioExportEvent) => T | undefined
): string[] {
  return [...new Set(events.map((event) => select(event) ?? "unknown"))].sort();
}

type CardioExportEvent = NonNullable<CoachExportMetrics["cardioSummary"]>["normalizedWalks"][number];

const DAY_MS = 24 * 60 * 60 * 1000;

export function buildCoachProgrammingContext(args: {
  sessionItems?: readonly SessionItem[];
  metrics: CoachExportMetrics;
  sessions: Session[];
  sets: SetEntry[];
  tracks: Track[];
  exercises?: Exercise[];
  asOf: number;
}): CoachProgrammingContext {
  // Production supplies this once from CoachExportMetrics. Direct legacy
  // callers are upgraded through the shared factual builder rather than a
  // separate Programming Context session counter.
  const trainingExposure = args.metrics.trainingExposure ?? buildTrainingExposureContext({
    sessionItems: args.sessionItems,
    sessions: args.sessions,
    sets: args.sets,
    tracks: args.tracks,
    exercises: args.exercises ?? [],
    asOf: args.asOf,
  });

  const anchors = (args.metrics.anchorLifts ?? []).map((anchor) => ({
    pattern: anchor.pattern,
    ...(anchor.exerciseName ? { exerciseName: anchor.exerciseName } : {}),
    ...(benchmarkText(anchor) ? { benchmark: benchmarkText(anchor) } : {}),
    ...(finite(anchor.ageDays) ? { ageDays: Math.max(0, Math.floor(anchor.ageDays)) } : {}),
    freshness: freshness(anchor),
  }));
  const trainingRoles = TRAINING_ROLES.map((role) => {
    const exercises = (args.exercises ?? [])
      .filter((exercise) => !exercise.archivedAt && !(exercise as any).mergedIntoExerciseId && parseTrainingRole(exercise.trainingRole) === role)
      .sort((a, b) => a.name.localeCompare(b.name));
    return { role, exercises: exercises.slice(0, 5).map((exercise) => exercise.name), totalExercises: exercises.length };
  }).filter((group) => group.totalExercises > 0);
  const constraints: string[] = [];
  for (const anchor of anchors) {
    const label = anchor.exerciseName ?? anchor.pattern;
    if (anchor.freshness === "stale") constraints.push(`${label} benchmark is stale.`);
    if (!anchor.benchmark) constraints.push(`${label} benchmark is unavailable.`);
  }
  if (args.metrics.phaseQuality) {
    constraints.push(`Phase quality: ${args.metrics.phaseQuality.finalStatus}.`);
  }
  if (args.metrics.leanPreservation) {
    constraints.push(`Lean Preservation: ${args.metrics.leanPreservation.status}.`);
  }
  if (args.metrics.hydration?.note) {
    constraints.push(args.metrics.hydration.note);
  }
  const cardioEvents = args.metrics.cardioSummary?.normalizedWalks ?? [];
  const cardioWindowStart = args.asOf - CARDIO_PROGRESSION_LOOKBACK_DAYS * DAY_MS;
  const cardioContextEvents = cardioEvents.filter((event) =>
    cardioInWindow(event, cardioWindowStart, args.asOf)
  );
  const cardio = args.metrics.cardioSummary && args.metrics.cardioSummary.last28d.count > 0
    ? {
        activities7d: args.metrics.cardioSummary.last7d.count,
        duration7dSeconds: args.metrics.cardioSummary.last7d.totalDurationSeconds,
        distance7dMeters: args.metrics.cardioSummary.last7d.totalDistanceMeters,
        activities28d: args.metrics.cardioSummary.last28d.count,
        // Classifications describe the same 28-day population as activities28d.
        // Missing structured fields remain visible as unknown; no values are
        // inferred from activity names or progression eligibility.
        activityTypes: cardioDimensionValues(cardioContextEvents, (event) => parseCardioActivityType(event.activityType)),
        intents: cardioDimensionValues(cardioContextEvents, (event) => parseCardioIntent(event.conditioningIntent)),
        formats: cardioDimensionValues(cardioContextEvents, (event) => parseCardioFormat(event.cardioFormat)),
        // Coach exports provide this once on CoachExportMetrics. The fallback
        // preserves compatibility for direct callers that supply only the
        // older cardio summary shape.
        progression: args.metrics.cardioProgression ?? buildCardioProgressionContext(cardioEvents, { asOf: args.asOf }),
        strengthProximity: buildCardioStrengthInterferenceContext({
          sessionItems: args.sessionItems,
          sessions: args.sessions,
          sets: args.sets,
          tracks: args.tracks,
          exercises: args.exercises ?? [],
          cardioEvents,
          asOf: args.asOf,
          bodyweightLb: args.metrics.strengthSignal?.currentBodyweight ?? undefined,
        }),
      }
    : undefined;

  return {
    strength: {
      ...(finite(args.metrics.strengthSignal?.current) ? { strengthSignal: args.metrics.strengthSignal.current } : {}),
      ...(finite(args.metrics.strengthSignal?.delta14d) ? { strengthSignalDelta14d: args.metrics.strengthSignal.delta14d } : {}),
      ...(args.metrics.coachIntelligence?.performanceTrendStatus
        ? { performanceTrend: args.metrics.coachIntelligence.performanceTrendStatus }
        : {}),
      anchors,
    },
    trainingRoles,
    strengthConsistency: {
      currentWeekToDateSessions: trainingExposure.windows.currentWeekToDate.completedStrengthSessions,
      previousCompleteWeekSessions: trainingExposure.windows.previousCompleteWeek.completedStrengthSessions,
      rolling14DaySessions: trainingExposure.windows.rolling14Days.completedStrengthSessions,
      ...(trainingExposure.latestCompletedStrengthSessionAt != null
        ? {
            latestCompletedStrengthSessionAt: trainingExposure.latestCompletedStrengthSessionAt,
            daysSinceLastCompletedStrengthSession: localCalendarDayDifference(args.asOf, trainingExposure.latestCompletedStrengthSessionAt),
          }
        : {}),
    },
    goals: {
      ...(args.metrics.goalProgress?.status ? { trajectory: args.metrics.goalProgress.status } : {}),
      targets: (args.metrics.goalProgress?.rows ?? []).map((row) => ({
        label: row.label,
        current: row.current,
        target: row.target,
        unit: row.unit,
      })),
    },
    constraints: [...new Set(constraints)],
    exerciseProgression: args.metrics.recentExerciseProgression ?? [],
    strengthGoalProgress: args.metrics.strengthGoalProgress ?? [],
    intendedWeeklySchedule: args.metrics.intendedWeeklySchedule,
    trainingExposure,
    aerobicBase: args.metrics.aerobicBase,
    aerobicBaseGoalProgress: args.metrics.aerobicBaseGoalProgress,
    ...(cardio ? { cardio } : {}),
  };
}
