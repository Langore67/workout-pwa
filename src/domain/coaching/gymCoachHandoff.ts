import type { TrainingScheduleResolution } from "../schedule/trainingScheduleResolver";

export type GymCoachTodayIntent = {
  dayLabel?: string;
  assignment: string;
  focus?: string;
  completed?: boolean;
  resolution?: TrainingScheduleResolution;
};

export type BuildGymCoachHandoffInput = {
  coachingInstructions: string;
  todayIntent: GymCoachTodayIntent;
  sessionSpecificNote?: string;
  coachExportText: string;
  workoutReturnInstructions: string;
};

export function formatGymCoachTodayIntent(intent: GymCoachTodayIntent): string {
  const lines = [
    intent.dayLabel ? `Day: ${intent.dayLabel}` : undefined,
    `Scheduled session: ${intent.assignment}`,
    intent.focus ? `Focus: ${intent.focus}` : undefined,
    intent.completed ? "Schedule status: Completed today" : undefined,
  ];
  if (intent.resolution) {
    const resolution = intent.resolution;
    lines.push(`Authoritative source: ${resolution.source}; state: ${resolution.state}; selected date: ${resolution.selectedLocalDate}.`);
    if (resolution.mesocycle) lines.push(`Mesocycle: ${resolution.mesocycle.name}; week ${resolution.mesocycle.weekNumber ?? "unknown"} of ${resolution.mesocycle.totalWeeks}; objective: ${resolution.mesocycle.objective ?? "not specified"}.`);
    for (const occurrence of resolution.occurrences) lines.push(`Occurrence: ${occurrence.workoutName}; lifecycle: ${occurrence.lifecycle}; revision: ${occurrence.revisionNumber ?? "unknown"}; occurrence ID: ${occurrence.occurrenceId}${occurrence.associatedSessionId ? `; explicitly linked session: ${occurrence.associatedSessionId}` : ""}.`);
    if (resolution.weeklyEntry) lines.push(`Weekly assignment: ${resolution.weeklyEntry.dayType === "recovery" ? "recovery" : resolution.weeklyEntry.sessionName}; focus: ${resolution.weeklyEntry.focus ?? "not specified"}.`);
    if (resolution.unlinkedCompletedSessions.length) lines.push(`Completed sessions not linked to an occurrence: ${resolution.unlinkedCompletedSessions.map(row => `${row.workoutName} (${row.sessionId})`).join("; ")}.`);
    for (const limitation of resolution.limitations) lines.push(`Schedule limitation: ${limitation}`);
  }
  return lines.filter((line): line is string => Boolean(line)).join("\n");
}

export function buildGymCoachHandoff(input: BuildGymCoachHandoffInput): string {
  const sessionNote = input.sessionSpecificNote?.trim();
  const sections = [
    "IRONFORGE GYM COACH HANDOFF",
    `COACHING INSTRUCTIONS\n${input.coachingInstructions.trim()}`,
    `TODAY\n${formatGymCoachTodayIntent(input.todayIntent)}`,
    sessionNote ? `TODAY-SPECIFIC USER NOTE\nUser-supplied for this session only:\n${sessionNote}` : undefined,
    `COACH CONTEXT\n${input.coachExportText.trim()}`,
    `WORKOUT COMPLETION / RETURN FORMAT\n${input.workoutReturnInstructions.trim()}`,
  ];

  return `${sections.filter((section): section is string => Boolean(section)).join("\n\n---\n\n")}\n`;
}
