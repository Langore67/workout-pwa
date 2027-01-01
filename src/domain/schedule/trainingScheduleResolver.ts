import type {
  Mesocycle,
  MesocycleOccurrence,
  MesocycleRevision,
  MesocycleWorkoutDefinition,
  Session,
  Template,
} from "../../db";
import { db } from "../../db";
import {
  getWeeklyTrainingSchedule,
  getScheduledEntryForDate,
  localWeekdayForDate,
  weekdayName,
  type WeeklyTrainingSchedule,
} from "./weeklyTrainingSchedule";

export type ResolvedOccurrenceState = "scheduled" | "started" | "completed" | "skipped";
export type ResolvedScheduleState = ResolvedOccurrenceState | "multiple_occurrences" | "recovery" | "no_scheduled_occurrence" | "ambiguous" | "unconfigured";

export type ResolvedTrainingOccurrence = {
  occurrenceId: string;
  workoutDefinitionId: string;
  workoutName: string;
  revisionId: string;
  revisionNumber?: number;
  weekNumber: number;
  totalWeeks: number;
  orderIndex: number;
  lifecycle: ResolvedOccurrenceState;
  associatedSessionId?: string;
};

export type TrainingScheduleResolution = {
  selectedLocalDate: string;
  source: "mesocycle" | "weekly_schedule" | "none" | "ambiguous";
  state: ResolvedScheduleState;
  mesocycle?: {
    id: string;
    name: string;
    objective?: string;
    currentRevisionId: string;
    currentRevisionNumber?: number;
    weekNumber?: number;
    totalWeeks: number;
    weekType?: "training" | "recovery";
  };
  activeCandidates?: Array<{ id: string; name: string; startDate: string; endDate: string }>;
  occurrences: ResolvedTrainingOccurrence[];
  weeklyEntry?: {
    dayOfWeek: number;
    dayName: string;
    dayType: "training" | "recovery";
    sessionName?: string;
    focus?: string;
    templateId?: string;
    templateName?: string;
    templateStatus?: "available" | "missing" | "archived";
  };
  /** Completed sessions on this date with no explicit occurrence link; never an inferred association. */
  unlinkedCompletedSessions: Array<{ sessionId: string; workoutName: string; endedAt: number }>;
  limitations: string[];
};

export function localCalendarDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function validDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function sessionDateKey(session: Session): string | undefined {
  const timestamp = session.endedAt;
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return undefined;
  return localCalendarDateKey(new Date(timestamp));
}

function activeCandidates(plans: readonly Mesocycle[], date: string) {
  return plans.filter(plan => plan.status === "active" && plan.startDate <= date && plan.endDate >= date)
    .slice().sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
}

function summarizeState(occurrences: ResolvedTrainingOccurrence[]): ResolvedScheduleState {
  if (!occurrences.length) return "no_scheduled_occurrence";
  if (occurrences.length > 1) return "multiple_occurrences";
  return occurrences[0].lifecycle;
}

/** Resolve one explicit local calendar date. This pure function never writes or infers a session link. */
export function resolveTrainingScheduleForDate(input: {
  selectedLocalDate: string;
  weeklySchedule?: WeeklyTrainingSchedule | null;
  templates?: readonly Template[];
  plans?: readonly Mesocycle[];
  revisions?: readonly MesocycleRevision[];
  definitions?: readonly MesocycleWorkoutDefinition[];
  occurrences?: readonly MesocycleOccurrence[];
  sessions?: readonly Session[];
}): TrainingScheduleResolution {
  const date = input.selectedLocalDate;
  const empty = (source: TrainingScheduleResolution["source"], state: ResolvedScheduleState, limitations: string[] = []): TrainingScheduleResolution => ({
    selectedLocalDate: date,
    source,
    state,
    occurrences: [],
    unlinkedCompletedSessions: [],
    limitations,
  });
  if (!validDateKey(date)) return empty("none", "unconfigured", ["Selected local calendar date is invalid."]);

  const plans = input.plans ?? [];
  const candidates = activeCandidates(plans, date);
  const sessionsForDate = (input.sessions ?? []).filter(session =>
    !session.deletedAt && sessionDateKey(session) === date && !session.plannedOccurrenceId,
  ).filter(session => typeof session.endedAt === "number" && Number.isFinite(session.endedAt))
    .map(session => ({ sessionId: session.id, workoutName: session.templateName?.trim() || "Completed workout", endedAt: session.endedAt! }))
    .sort((a, b) => a.endedAt - b.endedAt || a.sessionId.localeCompare(b.sessionId));

  if (candidates.length > 1) {
    return {
      ...empty("ambiguous", "ambiguous", ["Multiple active mesocycles cover this date; no plan or legacy assignment was selected."]),
      activeCandidates: candidates.map(plan => ({ id: plan.id, name: plan.name, startDate: plan.startDate, endDate: plan.endDate })),
      unlinkedCompletedSessions: sessionsForDate,
    };
  }

  if (candidates.length === 1) {
    const plan = candidates[0];
    const revision = (input.revisions ?? []).find(row => row.id === plan.currentRevisionId && row.mesocycleId === plan.id);
    const week = plan.weeks.find(row => row.startDate <= date && row.endDate >= date);
    const revisionIds = new Set((input.revisions ?? []).filter(row => row.mesocycleId === plan.id).map(row => row.id));
    if (!revision) revisionIds.add(plan.currentRevisionId);
    const definitionsById = new Map((input.definitions ?? []).filter(row => revisionIds.has(row.revisionId)).map(row => [row.id, row]));
    const revisionsById = new Map((input.revisions ?? []).filter(row => row.mesocycleId === plan.id).map(row => [row.id, row]));
    const sameDateRows = (input.occurrences ?? []).filter(row => row.mesocycleId === plan.id && row.date === date && row.status !== "retired");
    const relevantRows = sameDateRows.filter(row => row.revisionId === plan.currentRevisionId || row.status === "started" || row.status === "completed" || row.status === "skipped");
    const limitations: string[] = [];
    if (!revision) limitations.push("The active mesocycle's current revision record is missing or inconsistent.");
    if (!week) limitations.push("The selected date is covered by the plan range but no numbered week contains it.");
    if (sameDateRows.some(row => row.revisionId !== plan.currentRevisionId && row.status === "scheduled")) {
      limitations.push("A scheduled occurrence from a non-current revision is retained but is not treated as the current plan.");
    }
    const occurrences = relevantRows.slice().sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id)).map<ResolvedTrainingOccurrence>(row => {
      const definition = definitionsById.get(row.workoutDefinitionId);
      const rowRevision = revisionsById.get(row.revisionId);
      if (!definition) limitations.push(`Workout definition ${row.workoutDefinitionId} for occurrence ${row.id} is unavailable.`);
      if (!rowRevision) limitations.push(`Revision ${row.revisionId} for occurrence ${row.id} is unavailable.`);
      return {
        occurrenceId: row.id,
        workoutDefinitionId: row.workoutDefinitionId,
        workoutName: definition?.name ?? "Planned workout unavailable",
        revisionId: row.revisionId,
        ...(rowRevision ? { revisionNumber: rowRevision.revisionNumber } : {}),
        weekNumber: row.weekNumber,
        totalWeeks: plan.weeks.length,
        orderIndex: row.orderIndex,
        lifecycle: row.status as ResolvedOccurrenceState,
        ...(row.sessionId ? { associatedSessionId: row.sessionId } : {}),
      };
    });
    for (const occurrence of occurrences) {
      if ((occurrence.lifecycle === "started" || occurrence.lifecycle === "completed") && !occurrence.associatedSessionId) {
        limitations.push(`Occurrence ${occurrence.occurrenceId} is ${occurrence.lifecycle} but has no explicit session link.`);
      }
    }
    let state = summarizeState(occurrences);
    if (!occurrences.length && week?.type === "recovery") state = "recovery";
    return {
      selectedLocalDate: date,
      source: "mesocycle",
      state,
      mesocycle: {
        id: plan.id,
        name: plan.name,
        ...(plan.objective ? { objective: plan.objective } : {}),
        currentRevisionId: plan.currentRevisionId,
        ...(revision ? { currentRevisionNumber: revision.revisionNumber } : {}),
        ...(week ? { weekNumber: week.number } : {}),
        totalWeeks: plan.weeks.length,
        ...(week ? { weekType: week.type } : {}),
      },
      occurrences,
      unlinkedCompletedSessions: sessionsForDate,
      limitations,
    };
  }

  const schedule = input.weeklySchedule;
  if (!schedule?.active) {
    return { ...empty("none", "unconfigured", [schedule ? "The legacy weekly schedule is inactive." : "No active mesocycle or weekly schedule applies to this date."]), unlinkedCompletedSessions: sessionsForDate };
  }
  const dayOfWeek = localWeekdayForDate(new Date(`${date}T12:00:00`));
  const entry = getScheduledEntryForDate(schedule, new Date(`${date}T12:00:00`));
  if (!entry) return { ...empty("weekly_schedule", "no_scheduled_occurrence", ["The active weekly schedule has no entry for the selected date."]), unlinkedCompletedSessions: sessionsForDate };
  if (entry.dayType === "recovery") {
    return {
      ...empty("weekly_schedule", "recovery"),
      weeklyEntry: { dayOfWeek, dayName: weekdayName(dayOfWeek), dayType: "recovery" },
      unlinkedCompletedSessions: sessionsForDate,
    };
  }
  const template = (input.templates ?? []).find(row => row.id === entry.templateId);
  const templateStatus = entry.templateId ? !template ? "missing" : template.archivedAt ? "archived" : "available" : undefined;
  return {
    ...empty("weekly_schedule", "scheduled", templateStatus && templateStatus !== "available" ? [`Linked template is ${templateStatus}; the weekly assignment remains authoritative.`] : []),
    weeklyEntry: {
      dayOfWeek,
      dayName: weekdayName(dayOfWeek),
      dayType: "training",
      sessionName: entry.sessionName,
      ...(entry.focus ? { focus: entry.focus } : {}),
      ...(entry.templateId ? { templateId: entry.templateId } : {}),
      ...(template?.name ? { templateName: template.name } : {}),
      ...(templateStatus ? { templateStatus } : {}),
    },
    unlinkedCompletedSessions: sessionsForDate,
  };
}

/** Load one read-only schedule snapshot and resolve each requested local date through the canonical resolver. */
export async function readTrainingSchedulesForDates(selectedLocalDates: readonly string[]): Promise<TrainingScheduleResolution[]> {
  const [weeklySchedule, templates, plans, revisions, definitions, occurrences, sessions] = await Promise.all([
    getWeeklyTrainingSchedule(),
    db.templates.toArray(),
    db.mesocycles.toArray(),
    db.mesocycleRevisions.toArray(),
    db.mesocycleWorkoutDefinitions.toArray(),
    db.mesocycleOccurrences.toArray(),
    db.sessions.toArray(),
  ]);
  return selectedLocalDates.map(selectedLocalDate => resolveTrainingScheduleForDate({ selectedLocalDate, weeklySchedule, templates, plans, revisions, definitions, occurrences, sessions }));
}

/** Live application read used by today's execution context. */
export async function readTrainingScheduleForDate(selectedLocalDate: string): Promise<TrainingScheduleResolution> {
  return (await readTrainingSchedulesForDates([selectedLocalDate]))[0];
}
