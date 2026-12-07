import type {
  CardioDailyWalkSummary,
  CardioWalkEvent,
  CardioWalkSummary,
  CardioWalkWindowSummary,
} from "./cardioTypes";
import { getCardioIntentLabel } from "./cardioIntent";
import { CARDIO_ACTIVITY_TYPES, getCardioActivityTypeLabel } from "./cardioActivityType";
import { isAdventureWalk, isFitnessWalk, isRecoveryWalk } from "./cardioTypes";
import { formatDistanceMiKm } from "./formatCardioWalk";
import { getCardioFormatLabel } from "./cardioFormat";
import {
  buildCardioProgressionContext,
  describeCardioProgressionSignal,
  type CardioProgressionObservation,
} from "./cardioProgressionContext";
import { buildAerobicBaseContext, type AerobicBaseContext, type AerobicBaseWindow } from "./aerobicBaseContext";
import type { AerobicBaseGoalProgress } from "./aerobicBaseGoalProgress";

export type BuildCardioExportTextOptions = {
  generatedAt?: Date | number | string;
  aerobicBaseContext?: AerobicBaseContext;
  aerobicBaseGoalProgress?: AerobicBaseGoalProgress;
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatDateKey(value: Date | number | string | undefined): string {
  const date = value == null ? new Date() : new Date(value);
  if (!Number.isFinite(date.getTime())) return formatDateKey(undefined);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateTime(ms: number): string {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return "not available";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${h}:${min}`;
}

function formatDuration(seconds?: number): string {
  if (!isFiniteNumber(seconds) || seconds <= 0) return "not available";
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

function formatClockDuration(seconds: number): string {
  const wholeSeconds = Math.round(seconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const remainder = wholeSeconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function formatDistance(meters?: number): string {
  return formatDistanceMiKm(meters);
}

function formatPace(secondsPerMile?: number): string {
  if (!isFiniteNumber(secondsPerMile) || secondsPerMile <= 0) return "not available";
  const rounded = Math.round(secondsPerMile);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}/mi`;
}

function pluralizeActivityCount(count: number): string {
  return `${count} ${count === 1 ? "activity" : "activities"}`;
}

function cleanInline(value: string | undefined): string | undefined {
  const cleaned = String(value ?? "")
    .replace(/\r/g, "")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || undefined;
}

function extractNotesText(notes: string | undefined): string | undefined {
  const lines = String(notes ?? "").replace(/\r/g, "").split("\n");
  for (const rawLine of lines) {
    const match = rawLine.trim().match(/^(?:notes?|comment):\s*(.*)$/i);
    const value = cleanInline(match?.[1]);
    if (value) return value;
  }
  return undefined;
}

function formatWalkIntent(walk: CardioWalkEvent): string | undefined {
  if (walk.conditioningIntent) return getCardioIntentLabel(walk.conditioningIntent);
  return undefined;
}

function formatActivityType(walk: CardioWalkEvent): string | undefined {
  if (walk.activityType) return getCardioActivityTypeLabel(walk.activityType);
  return undefined;
}

function formatCardioFormat(walk: CardioWalkEvent): string | undefined {
  if (walk.cardioFormat) return getCardioFormatLabel(walk.cardioFormat);
  return undefined;
}

function formatWindow(title: string, window: CardioWalkWindowSummary): string[] {
  return [
    title,
    `- Activities: ${window.count}`,
    `- Total duration: ${formatDuration(window.totalDurationSeconds)}`,
    `- Total distance: ${formatDistance(window.totalDistanceMeters)}`,
    `- Average duration: ${formatDuration(window.averageDurationSeconds)}`,
    `- Average pace: ${formatPace(window.averagePaceSecondsPerMile)}`,
  ];
}

function formatWalkRow(walk: CardioWalkEvent, suspiciousPaceSessionIds: Set<string>): string {
  const heartRateZoneFields = (walk.heartRateZones?.zones ?? []).map(
    (zone) => `HR Zone ${zone.zone}: ${formatClockDuration(zone.seconds)}`
  );
  const fields = [
    walk.cardioEvidence ? `${walk.date} (confirmed activity date)` : formatDateTime(walk.startedAt),
    walk.cardioEvidence ? `Cardio evidence: ${JSON.stringify(walk.cardioEvidence)}` : undefined,
    cleanInline(walk.name) ?? "Walk",
    formatActivityType(walk),
    formatWalkIntent(walk),
    formatCardioFormat(walk),
    walk.structuredMetrics && isFiniteNumber(walk.durationSeconds) ? `Duration ${formatDuration(walk.durationSeconds)}` : formatDuration(walk.durationSeconds),
    walk.structuredMetrics && isFiniteNumber(walk.distance) && walk.distanceUnit ? `Distance ${walk.distance} ${walk.distanceUnit}` : formatDistance(walk.distanceMeters),
    walk.structuredMetrics && isFiniteNumber(walk.paceSecondsPerMile) ? `Pace ${formatPace(walk.paceSecondsPerMile)}` : formatPace(walk.paceSecondsPerMile),
    suspiciousPaceSessionIds.has(walk.sessionId) ? "Suspicious pace" : undefined,
    cleanInline(walk.routeId) ? `Route ID ${cleanInline(walk.routeId)}` : undefined,
    cleanInline(walk.route) ? (walk.structuredMetrics ? `Route Name ${cleanInline(walk.route)}` : cleanInline(walk.route)) : undefined,
    cleanInline(walk.source) ? `Source ${cleanInline(walk.source)}` : undefined,
    cleanInline(walk.elevationText) ? `${walk.structuredMetrics ? "Elevation Gain" : "Elevation"} ${cleanInline(walk.elevationText)}` : undefined,
    isFiniteNumber(walk.avgHr) ? `${walk.structuredMetrics ? "Average HR" : "Avg HR"} ${Math.round(walk.avgHr)}${walk.structuredMetrics ? " bpm" : ""}` : undefined,
    isFiniteNumber(walk.maxHr) ? `${walk.structuredMetrics ? "Maximum HR" : "Max HR"} ${Math.round(walk.maxHr)}${walk.structuredMetrics ? " bpm" : ""}` : undefined,
    cleanInline(walk.provider) ? `Provider: ${cleanInline(walk.provider)}` : undefined,
    cleanInline(walk.providerWorkoutId) ? `Provider Workout ID: ${cleanInline(walk.providerWorkoutId)}` : undefined,
    isFiniteNumber(walk.steps) ? `Steps: ${Math.round(walk.steps)}` : undefined,
    walk.stepsSource ? `Steps Source: ${walk.stepsSource === "recorded" ? "Recorded" : "Estimated"}` : undefined,
    isFiniteNumber(walk.energyKcal) ? `Energy: ${walk.energyKcal} kcal` : undefined,
    ...heartRateZoneFields,
    cleanInline(walk.heartRateZones?.source) ? `HR Zone Source: ${cleanInline(walk.heartRateZones?.source)}` : undefined,
    extractNotesText(walk.notes) ? `Notes ${extractNotesText(walk.notes)}` : undefined,
  ].filter((field): field is string => !!field);

  return `- ${fields.join(" | ")}`;
}

function formatDailyRow(day: CardioDailyWalkSummary): string {
  return `- ${day.date} | ${pluralizeActivityCount(day.count)} | ${formatDuration(day.totalDurationSeconds)} | ${formatDistance(day.totalDistanceMeters)}`;
}

function sumCardioActivity(walks: CardioWalkEvent[]) {
  return {
    count: walks.length,
    totalDurationSeconds: walks.reduce((sum, walk) => sum + (walk.durationSeconds ?? 0), 0),
    totalDistanceMeters: walks.reduce((sum, walk) => sum + (walk.distanceMeters ?? 0), 0),
  };
}

function formatActivityTotals(label: string, totals: ReturnType<typeof sumCardioActivity>): string {
  return `- ${label}: ${pluralizeActivityCount(totals.count)} | ${formatDuration(totals.totalDurationSeconds)} | ${formatDistance(totals.totalDistanceMeters)}`;
}

function formatComparisonPoint(label: string, walk: CardioProgressionObservation): string {
  const hr = isFiniteNumber(walk.avgHr) ? ` @ ${Math.round(walk.avgHr)} avg HR` : "";
  return `- ${label}: ${formatPace(walk.paceSecondsPerMile)}${hr}`;
}

function buildLikeForLikeComparisons(walks: CardioWalkEvent[]): string[] {
  const groups = buildCardioProgressionContext(walks).recentComparableGroups;

  const lines: string[] = [];
  for (const group of groups) {
    if (!group.prior) continue;
    const recent = group.recent;
    const prior = group.prior;
    const intent = group.intent ? getCardioIntentLabel(group.intent) : undefined;
    const titleParts = [cleanInline(group.label) ?? getCardioActivityTypeLabel(group.activityType), intent, getCardioFormatLabel(group.cardioFormat)];
    lines.push(titleParts.filter(Boolean).join(" — "));
    lines.push(formatComparisonPoint("Recent", recent));
    lines.push(formatComparisonPoint("Prior comparable", prior));
    lines.push(`- Signal: ${describeCardioProgressionSignal(group.signal, recent, prior)}`);
    if (recent.elevationText && prior.elevationText && recent.elevationText !== prior.elevationText) {
      lines.push(`- Elevation context differs: recent ${cleanInline(recent.elevationText)}; prior ${cleanInline(prior.elevationText)}.`);
    }
  }
  return lines;
}

function formatAerobicBaseWindow(window: AerobicBaseWindow, label: string) {
  const exposure = window.exposureStatus === "unquantified"
    ? "unquantified (cardio documented; usable Zone 3 proxy unavailable)"
    : window.exposureStatus === "none"
      ? "none documented"
      : `${Math.round(window.totalAerobicBaseSeconds / 60)} min`;
  return [
    `${label} — ${window.status === "in_progress" ? "partial period" : window.status === "complete" ? "complete period" : "rolling period"}`,
    `- Documented aerobic-base proxy exposure: ${exposure}`,
    `- Contributing sessions: ${window.contributingSessions}`,
    `- Cardio sessions missing usable zone evidence: ${window.cardioSessionsWithoutUsableZoneEvidence}`,
  ];
}

export function buildCardioExportText(
  summary: CardioWalkSummary,
  options: BuildCardioExportTextOptions = {}
): string {
  const generatedAt = options.generatedAt == null ? Date.now() : new Date(options.generatedAt).getTime();
  const aerobicBase = options.aerobicBaseContext ?? buildAerobicBaseContext(summary.normalizedWalks, {
    asOf: Number.isFinite(generatedAt) ? generatedAt : Date.now(),
  });
  const suspiciousPaceSessionIds = new Set(summary.dataQuality.suspiciousPaceSessionIds);
  const fitnessWalks = summary.normalizedWalks.filter(
    (walk) => isFitnessWalk(walk) || (!walk.cardioEvidence && !isRecoveryWalk(walk) && !isAdventureWalk(walk))
  );
  const recoveryWalks = summary.normalizedWalks.filter(isRecoveryWalk);
  const adventureWalks = summary.normalizedWalks.filter(isAdventureWalk);
  const fitnessTotals = sumCardioActivity(fitnessWalks);
  const recoveryTotals = sumCardioActivity(recoveryWalks);
  const adventureTotals = sumCardioActivity(adventureWalks);
  const unspecifiedIntentTotals = sumCardioActivity(summary.normalizedWalks.filter(walk => walk.cardioEvidence && walk.conditioningIntent === undefined));
  const activityTypeTotals = CARDIO_ACTIVITY_TYPES.map((activityType) => ({
    label: getCardioActivityTypeLabel(activityType),
    totals: sumCardioActivity(summary.normalizedWalks.filter((walk) => walk.activityType === activityType)),
  })).filter(({ totals }) => totals.count > 0);
  const untypedTotals = sumCardioActivity(summary.normalizedWalks.filter((walk) => walk.activityType === undefined));
  const comparisons = buildLikeForLikeComparisons(summary.normalizedWalks);

  const lines: string[] = [
    "IronForge Cardio Export",
    `Generated: ${formatDateKey(options.generatedAt)}`,
    "",
    "Questions to answer:",
    "1. Is dedicated walking/cardio volume becoming more consistent?",
    "2. Is walking volume building aerobic base and durability without obvious recovery cost?",
    "3. Are pace, duration, distance, route, HR, or elevation signals worth reviewing?",
    "4. Is there enough data to compare like with like?",
    "",
    "Cardio Summary",
    ...formatWindow("Last 7 Days", summary.last7d),
    "",
    ...formatWindow("Last 28 Days", summary.last28d),
    "",
    "Recent Cardio",
  ];

  if (summary.recentWalks.length) {
    lines.push(...summary.recentWalks.map((walk) => formatWalkRow(walk, suspiciousPaceSessionIds)));
  } else {
    lines.push("- No imported cardio sessions were found in History.");
  }

  lines.push("", "Daily Totals");
  if (summary.dailySummaries.length) {
    lines.push(...summary.dailySummaries.map(formatDailyRow));
  } else {
    lines.push("- No imported cardio sessions were found in History.");
  }

  lines.push(
    "",
    "Cardio Intent Summary",
    formatActivityTotals("Fitness + untagged", fitnessTotals),
    formatActivityTotals("Recovery", recoveryTotals),
    formatActivityTotals("Adventure", adventureTotals)
  );
  if (unspecifiedIntentTotals.count) lines.push(formatActivityTotals('Intent unspecified', unspecifiedIntentTotals));

  lines.push("", "Activity Type Summary");
  lines.push(...activityTypeTotals.map(({ label, totals }) => formatActivityTotals(label, totals)));
  if (untypedTotals.count > 0) lines.push(formatActivityTotals("Untyped", untypedTotals));
  if (!activityTypeTotals.length && untypedTotals.count === 0) lines.push("- No activity type data available.");

  lines.push(
    "",
    "Aerobic Base Exposure",
    ...formatAerobicBaseWindow(aerobicBase.currentWeekToDate, "Current week-to-date"),
    "",
    ...formatAerobicBaseWindow(aerobicBase.previousCompleteWeek, "Previous complete week"),
    "",
    ...formatAerobicBaseWindow(aerobicBase.rolling14Days, "Rolling 14 days"),
    "",
    "- Method: MapMyWalk/MapMyFitness Zone 3 proxy; documented exposure only, without physiological-zone interpretation."
  );

  const goalProgress = options.aerobicBaseGoalProgress;
  if (goalProgress) {
    const difference = goalProgress.previousCompleteWeek.differenceMinutes;
    lines.push(
      "",
      "Aerobic Base Goal Progress",
      `Weekly target: ${goalProgress.targetMinutes} min`,
      `- Current week documented: ${goalProgress.currentWeek.documentedMinutes} / ${goalProgress.targetMinutes} min`,
      `- Remaining documented amount: ${goalProgress.currentWeek.remainingDocumentedMinutes} min`,
      `- Current-week missing usable zone evidence: ${goalProgress.currentWeek.missingUsableZoneEvidenceSessions} sessions`,
      `- Previous complete week documented: ${goalProgress.previousCompleteWeek.documentedMinutes} / ${goalProgress.targetMinutes} min`,
      `- Difference from target: ${difference >= 0 ? "+" : ""}${difference} min`,
      `- Previous-week missing usable zone evidence: ${goalProgress.previousCompleteWeek.missingUsableZoneEvidenceSessions} sessions`
    );
  }

  if (comparisons.length) lines.push("", "Like-for-Like Comparisons", ...comparisons);

  lines.push(
    "",
    "Data Quality",
    `- Missing distance: ${summary.dataQuality.missingDistanceCount}`,
    `- Missing duration: ${summary.dataQuality.missingDurationCount}`,
    `- Suspicious pace: ${summary.dataQuality.suspiciousPaceCount}`,
    "- Pace shown only when distance and duration are available.",
    "- Suspicious rows are shown in Recent Cardio and included in activity counts, duration, and distance totals.",
    "- Suspicious rows are excluded from average pace calculations.",
    "- Walk and legacy untyped pace is suspicious below 10:00/mi or above 35:00/mi; other activity types do not inherit walking thresholds.",
    "- Structured route, elevation, HR, source, distance, and duration are used when present; legacy note-derived values remain supported.",
    "- Explicit HR-zone durations, route identity, and cardio/strength proximity evidence are retained when available; this export does not interpret them.",
    "",
    "Source Notes",
    "- Cardio data comes from History-backed conditioning sessions.",
    "- MapMyWalk screenshots should be converted to IF paste format and imported through Paste Workout.",
    "- Manual legacy db.walks rows are not included in this export."
  );

  return lines.join("\n");
}
