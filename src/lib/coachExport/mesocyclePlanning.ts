import type { Mesocycle, MesocycleOccurrence, MesocycleRevision, MesocycleWorkoutDefinition, Session, SessionItem, SetEntry, Track, Exercise } from "../../db";
import { compareMesocycleOccurrence } from "../../domain/mesocycle/comparison";
import { summarizePrescription } from "../../domain/mesocycle/contract";
import type { TrainingScheduleResolution } from "../../domain/schedule/trainingScheduleResolver";

export interface MesocycleCoachEvidence {
  scope: string;
  status: "active" | "upcoming";
  mesocycle: { id: string; name: string; objective?: string; startDate: string; endDate: string; revisionId: string; revisionNumber: number; currentWeekNumber?: number };
  today?: { date: string; workouts: Array<{ occurrenceId: string; name: string; weekNumber: number; lifecycle: string; revisionId: string; associatedSessionId?: string; exercises: Array<{ exerciseId: string; exerciseName?: string; trackId: string; selection: string; prescription: string }> }> };
  upcoming: Array<{ date: string; name: string; weekNumber: number }>;
  recentComparisons: Array<{ date: string; weekNumber: number; revisionNumber: number; comparisonBasis: "frozen_before_execution" | "selected_after_completion" | "unknown"; status: string; exercises: Array<{ exerciseId: string; status: string; originalPrescription: string; adjustedTarget?: string; completedWorkingSets: number; targetWorkingSets?: number }> }>;
  limitations: string[];
}

function localDate(timestamp: number) {
  const date = new Date(timestamp); return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}

export function buildMesocycleCoachEvidence(input: {
  asOf: number; plans: Mesocycle[]; revisions: MesocycleRevision[]; definitions: MesocycleWorkoutDefinition[]; occurrences: MesocycleOccurrence[];
  sessions: Session[]; sessionItems: SessionItem[]; sets: SetEntry[]; exercises: Exercise[]; tracks: Track[];
  dailySchedule?: TrainingScheduleResolution;
}): MesocycleCoachEvidence | undefined {
  const date = input.dailySchedule?.selectedLocalDate ?? localDate(input.asOf);
  if (input.dailySchedule?.source === "ambiguous") return undefined;
  const currentPlan = input.dailySchedule?.source === "mesocycle"
    ? input.plans.find(row => row.id === input.dailySchedule?.mesocycle?.id)
    : undefined;
  const plan = currentPlan ?? input.plans.filter(row => row.status === "active" && row.startDate > date).sort((a,b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id))[0];
  if (!plan) return undefined;
  const revision = input.revisions.find(row => row.id === plan.currentRevisionId);
  if (!revision) return undefined;
  const allPlanOccurrences = input.occurrences.filter(row => row.mesocycleId === plan.id);
  const planOccurrences = allPlanOccurrences.filter(row => row.revisionId === revision.id);
  const planRevisionIds = new Set(input.revisions.filter(row => row.mesocycleId === plan.id).map(row => row.id));
  const definitions = new Map(input.definitions.filter(row => planRevisionIds.has(row.revisionId)).map(row => [row.id, row]));
  const tracks = new Map(input.tracks.map(row => [row.id, row])), exercises = new Map(input.exercises.map(row => [row.id, row]));
  const week = plan.weeks.find(row => row.startDate <= date && row.endDate >= date)?.number;
  const resolvedTodayIds = new Set(input.dailySchedule?.source === "mesocycle"
    ? input.dailySchedule.occurrences.map(row => row.occurrenceId)
    : []);
  const todayRows = input.dailySchedule?.source === "mesocycle" && plan.id === input.dailySchedule.mesocycle?.id
    ? allPlanOccurrences.filter(row => resolvedTodayIds.has(row.id)).sort((a,b) => a.orderIndex-b.orderIndex || a.id.localeCompare(b.id))
    : [];
  const resolvedRows = new Map(input.dailySchedule?.occurrences.map(row => [row.occurrenceId, row]) ?? []);
  const today = todayRows.length ? { date, workouts: todayRows.flatMap(row => {
    const definition = definitions.get(row.workoutDefinitionId); if (!definition) return [];
    const resolved = resolvedRows.get(row.id);
    const items = row.exercisePrescriptions ?? definition.exerciseOccurrences.map(item => ({ sourceExerciseOccurrenceId: item.id, ...item }));
    return [{ occurrenceId: row.id, name: definition.name, weekNumber: row.weekNumber, lifecycle: resolved?.lifecycle ?? row.status, revisionId: row.revisionId,
      ...(resolved?.associatedSessionId ? { associatedSessionId: resolved.associatedSessionId } : {}), exercises: items.map(item => ({ exerciseId: item.exerciseId,
      exerciseName: exercises.get(item.exerciseId)?.name, trackId: item.trackId, selection: item.selection,
      prescription: summarizePrescription(item.prescription) })) }];
  }) } : undefined;
  const nextDate = new Date(input.asOf); nextDate.setDate(nextDate.getDate()+7); const until = localDate(nextDate.getTime());
  const upcoming = planOccurrences.filter(row => row.date > date && row.date <= until && row.status === "scheduled").sort((a,b) => a.date.localeCompare(b.date) || a.orderIndex-b.orderIndex).slice(0, 8).flatMap(row => {
    const definition = definitions.get(row.workoutDefinitionId); return definition ? [{ date: row.date, name: definition.name, weekNumber: row.weekNumber }] : [];
  });
  const sessionById = new Map(input.sessions.map(row => [row.id, row]));
  const recentComparisons = allPlanOccurrences.filter(row => row.sessionId && sessionById.get(row.sessionId)?.endedAt)
    .sort((a,b) => (sessionById.get(b.sessionId!)?.endedAt ?? 0) - (sessionById.get(a.sessionId!)?.endedAt ?? 0)).slice(0,4).flatMap(row => {
      const definition = definitions.get(row.workoutDefinitionId), session = sessionById.get(row.sessionId!); if (!definition || !session) return [];
      const comparisonRevision = input.revisions.find(item => item.id === row.revisionId);
      const comparison = compareMesocycleOccurrence({ occurrence: row, definition, session,
        sessionItems: input.sessionItems.filter(item => item.sessionId === session.id), sets: input.sets.filter(set => set.sessionId === session.id) });
      return [{ date: localDate(session.endedAt!), weekNumber: row.weekNumber, revisionNumber: comparisonRevision?.revisionNumber ?? 0, comparisonBasis: comparison.comparisonBasis, status: comparison.workoutStatus,
        exercises: comparison.exercises.map(item => ({ exerciseId: item.exerciseId, status: item.status,
          originalPrescription: summarizePrescription(item.originalPrescription), ...(item.adjustedTarget ? { adjustedTarget: summarizePrescription(item.adjustedTarget) } : {}),
          completedWorkingSets: item.actualWorkingSets, ...(item.targetWorkingSets === undefined ? {} : { targetWorkingSets: item.targetWorkingSets }) })) }];
    });
  void tracks;
  return { scope: "Current revision; today's workout; next seven days (up to eight occurrences); latest four linked completed workouts. No future plan beyond this window.",
    status: plan.startDate <= date && plan.endDate >= date ? "active" : "upcoming",
    mesocycle: { id: plan.id, name: plan.name, objective: plan.objective, startDate: plan.startDate, endDate: plan.endDate, revisionId: revision.id, revisionNumber: revision.revisionNumber, currentWeekNumber: week },
    ...(today ? { today } : {}), upcoming, recentComparisons,
    limitations: ["Comparisons use explicitly linked sessions and completed set measurements only.", "No adherence or effectiveness score is calculated.", "Unknown or incompatible fields remain unknown; optional selections are not scored as missed."] };
}

export function formatMesocycleCoachEvidence(evidence?: MesocycleCoachEvidence): string[] {
  if (!evidence) return [];
  const lines = ["Mesocycle Planning Context", `Scope: ${evidence.scope}`, `Plan: ${evidence.mesocycle.name} (${evidence.status}) · ${evidence.mesocycle.startDate} to ${evidence.mesocycle.endDate} · Revision ${evidence.mesocycle.revisionNumber} (${evidence.mesocycle.revisionId})`, `Objective: ${evidence.mesocycle.objective ?? "unknown"}`, `Current week: ${evidence.mesocycle.currentWeekNumber ?? "outside plan date range"}`];
  if (evidence.today) for (const workout of evidence.today.workouts) {
    lines.push(`TODAY OCCURRENCE (${workout.lifecycle}): ${workout.name}, week ${workout.weekNumber}, revision ${workout.revisionId}, occurrence ${workout.occurrenceId}${workout.associatedSessionId ? `, explicitly linked session ${workout.associatedSessionId}` : ""}`);
    for (const item of workout.exercises) lines.push(`  Exercise ${item.exerciseName ?? item.exerciseId} [${item.exerciseId}] · track ${item.trackId} · ${item.selection} · ${item.prescription}`);
  }
  if (evidence.upcoming.length) lines.push("UPCOMING PLANNED: " + evidence.upcoming.map(row => `${row.date} W${row.weekNumber} ${row.name}`).join("; "));
  if (evidence.recentComparisons.length) {
    lines.push("RECENT LINKED COMPLETED VS PLANNED:");
    for (const comparison of evidence.recentComparisons) {
      lines.push(`  ${comparison.date} W${comparison.weekNumber} Rev${comparison.revisionNumber}: ${comparison.status}; basis ${comparison.comparisonBasis === "selected_after_completion" ? "plan revision explicitly selected after completion (not frozen before execution)" : comparison.comparisonBasis === "frozen_before_execution" ? "prescription frozen before execution" : "unknown"}`);
      for (const item of comparison.exercises) lines.push(`    ${item.exerciseId}: ${item.status}; working sets planned ${item.targetWorkingSets ?? "unknown"}, completed ${item.completedWorkingSets}; original ${item.originalPrescription}${item.adjustedTarget ? `; adjusted ${item.adjustedTarget}` : ""}`);
    }
  }
  for (const limitation of evidence.limitations) lines.push(`Evidence limit: ${limitation}`);
  return lines;
}
