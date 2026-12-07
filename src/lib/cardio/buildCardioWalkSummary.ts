import type { Exercise, Session, SetEntry, Track } from "../../db";
import {
  type BuildCardioWalkSummaryInput,
  type CardioDailyWalkSummary,
  type CardioWalkConfidence,
  type CardioWalkDataQuality,
  type CardioWalkEvent,
  type CardioWalkSummary,
  type CardioWalkWindowSummary,
} from "./cardioTypes";
import { inferCardioActivityType, parseCardioActivityType } from "./cardioActivityType";
import { getCardioPaceQuality } from "./cardioPaceQuality";
import { parseCardioSessionNotes } from "./parseCardioSessionNotes";
import { cardioDistanceMeters } from "./cardioMetrics";
import { canonicalCardioEvidence, reportedCardioDuration } from './cardioEvidence';

const DAY_MS = 24 * 60 * 60 * 1000;
const METERS_PER_MILE = 1609.344;

const EXCLUDED_NAME_PATTERNS = [
  /\bfarmer'?s?\s+walk\b/i,
  /\bwalking\s+lunge\b/i,
  /\bwalkout\b/i,
  /\bbody\s*balance\b/i,
  /\byoga\b/i,
  /\bcore\b/i,
  /\bmobility\b/i,
  /\bclass\b/i,
  /\bcarry\b/i,
] as const;

const STRENGTH_TRACK_TYPES = new Set(["strength", "hypertrophy", "technique"]);

const STRENGTH_SESSION_NAME_PATTERNS = [
  /\bupper\b/i,
  /\blower\b/i,
  /\bpush\b/i,
  /\bpull\b/i,
  /\bhinge\b/i,
  /\bsquat\b/i,
  /\bstrength\b/i,
  /\bworkout\b/i,
] as const;

function normalizeLabel(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function localDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function hasExcludedWalkName(value: string): boolean {
  return EXCLUDED_NAME_PATTERNS.some((pattern) => pattern.test(value));
}

function hasWalkLikeName(value: string): boolean {
  const normalized = normalizeLabel(value);
  if (!normalized || hasExcludedWalkName(normalized)) return false;
  return (
    /\btreadmill\s+walk\b/i.test(normalized) ||
    /\bincline\s+walk\b/i.test(normalized) ||
    /\bwalking\b/i.test(normalized) ||
    /\bwalk\b/i.test(normalized)
  );
}

function hasStrengthSessionName(value: string): boolean {
  const normalized = normalizeLabel(value);
  if (!normalized) return false;
  return STRENGTH_SESSION_NAME_PATTERNS.some((pattern) => pattern.test(normalized));
}

function hasSuspiciousPace(walk: Pick<CardioWalkEvent, "activityType" | "paceSecondsPerMile">): boolean {
  return getCardioPaceQuality(walk) === "suspicious";
}

function convertDistanceToMeters(distance?: number, unit?: string): number | undefined {
  if (typeof distance !== "number" || !Number.isFinite(distance) || distance <= 0) return undefined;
  const normalizedUnit = String(unit ?? "m").trim().toLowerCase();
  if (normalizedUnit === "steps") return undefined;
  if (normalizedUnit === "mi" || normalizedUnit === "mile" || normalizedUnit === "miles") return distance * METERS_PER_MILE;
  if (normalizedUnit === "km" || normalizedUnit === "kilometer" || normalizedUnit === "kilometers") return distance * 1000;
  return distance;
}

function getSessionDurationSeconds(session: Session): number | undefined {
  if (canonicalCardioEvidence(session)) return undefined;
  const startedAt = Number(session.startedAt);
  const endedAt = Number(session.endedAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt <= startedAt) return undefined;
  return Math.round((endedAt - startedAt) / 1000);
}

function classifyWalkSession(args: {
  session: Session;
  sets: SetEntry[];
  trackById: Map<string, Track>;
  exerciseById: Map<string, Exercise>;
}): CardioWalkConfidence | null {
  const sessionName = String(args.session.templateName ?? "");
  const sessionNameWalkLike = hasWalkLikeName(sessionName);
  const sessionNameStrengthLike = hasStrengthSessionName(sessionName);
  if (hasExcludedWalkName(sessionName)) return null;

  let hasConditioningEvidence = false;
  let hasWalkLikeConditioningName = false;
  let hasStrengthEvidence = false;

  for (const set of args.sets) {
    const track = args.trackById.get(set.trackId);
    if (!track) continue;
    const exercise = args.exerciseById.get(track.exerciseId);
    const trackType = String(track.trackType ?? "").trim().toLowerCase();
    const combinedName = [track.displayName, exercise?.name].filter(Boolean).join(" ");

    if (STRENGTH_TRACK_TYPES.has(trackType)) hasStrengthEvidence = true;
    if (trackType === "conditioning") {
      hasConditioningEvidence = true;
      if (hasWalkLikeName(combinedName)) hasWalkLikeConditioningName = true;
      if (hasExcludedWalkName(combinedName)) return null;
    }
  }

  if (hasStrengthEvidence && !hasConditioningEvidence) return null;
  if (hasStrengthEvidence && sessionNameStrengthLike && !sessionNameWalkLike) return null;
  if (sessionNameWalkLike && hasConditioningEvidence) return "high";
  if (hasWalkLikeConditioningName) return sessionNameWalkLike ? "high" : "medium";
  return null;
}

function classifyCardioSession(args: {
  session: Session;
  sets: SetEntry[];
  trackById: Map<string, Track>;
  exerciseById: Map<string, Exercise>;
}): CardioWalkConfidence | null {
  if (canonicalCardioEvidence(args.session)) return 'high';
  if (parseCardioActivityType(args.session.activityType)) {
    let hasStrengthEvidence = false;
    let hasConditioningEvidence = false;
    for (const set of args.sets) {
      const trackType = String(args.trackById.get(set.trackId)?.trackType ?? "").trim().toLowerCase();
      if (STRENGTH_TRACK_TYPES.has(trackType)) hasStrengthEvidence = true;
      if (trackType === "conditioning") hasConditioningEvidence = true;
    }

    // Activity type describes embedded cardio too; it does not override the
    // parent session's lifting structure.
    if (hasStrengthEvidence) return null;
    if (hasConditioningEvidence || inferCardioActivityType({ sessionName: args.session.templateName })) return "high";
  }
  return classifyWalkSession(args);
}

function buildWindowSummary(walks: CardioWalkEvent[], now: number, days: number): CardioWalkWindowSummary {
  const start = now - days * DAY_MS;
  const windowWalks = walks.filter((walk) => walk.cardioEvidence
    ? walk.date >= localDateKey(start) && walk.date <= localDateKey(now)
    : walk.startedAt >= start && walk.startedAt <= now);
  const durationWalks = windowWalks.filter((walk) => typeof walk.durationSeconds === "number");
  const distanceWalks = windowWalks.filter((walk) => typeof walk.distanceMeters === "number");
  const paceWalks = windowWalks.filter(
    (walk) =>
      !hasSuspiciousPace(walk) &&
      typeof walk.durationSeconds === "number" &&
      typeof walk.distanceMeters === "number" &&
      walk.distanceMeters > 0
  );

  const totalDurationSeconds = durationWalks.reduce((sum, walk) => sum + (walk.durationSeconds ?? 0), 0);
  const totalDistanceMeters = distanceWalks.reduce((sum, walk) => sum + (walk.distanceMeters ?? 0), 0);
  const paceDurationSeconds = paceWalks.reduce((sum, walk) => sum + (walk.durationSeconds ?? 0), 0);
  const paceDistanceMeters = paceWalks.reduce((sum, walk) => sum + (walk.distanceMeters ?? 0), 0);

  return {
    count: windowWalks.length,
    totalDurationSeconds,
    totalDistanceMeters,
    averageDurationSeconds: durationWalks.length ? totalDurationSeconds / durationWalks.length : undefined,
    averagePaceSecondsPerMile:
      paceDistanceMeters > 0 ? paceDurationSeconds / (paceDistanceMeters / METERS_PER_MILE) : undefined,
  };
}

function buildDailySummaries(walks: CardioWalkEvent[]): CardioDailyWalkSummary[] {
  const byDate = new Map<string, CardioDailyWalkSummary>();

  for (const walk of walks) {
    const current =
      byDate.get(walk.date) ??
      ({
        date: walk.date,
        count: 0,
        totalDurationSeconds: 0,
        totalDistanceMeters: 0,
        sessionIds: [],
      } satisfies CardioDailyWalkSummary);

    current.count += 1;
    current.totalDurationSeconds += walk.durationSeconds ?? 0;
    current.totalDistanceMeters += walk.distanceMeters ?? 0;
    current.sessionIds.push(walk.sessionId);
    byDate.set(walk.date, current);
  }

  return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
}

function buildDataQuality(walks: CardioWalkEvent[]): CardioWalkDataQuality {
  const coverage = {
    source: 0,
    route: 0,
    pace: 0,
    elevation: 0,
    avgHr: 0,
    maxHr: 0,
    notes: 0,
  };

  for (const walk of walks) {
    if (walk.source) coverage.source += 1;
    if (walk.route) coverage.route += 1;
    if (walk.paceSecondsPerMile != null) coverage.pace += 1;
    if (walk.elevationText) coverage.elevation += 1;
    if (walk.avgHr != null) coverage.avgHr += 1;
    if (walk.maxHr != null) coverage.maxHr += 1;
    if (walk.notes) coverage.notes += 1;
  }

  return {
    missingDistanceCount: walks.filter((walk) => walk.distanceMeters == null).length,
    missingDurationCount: walks.filter((walk) => walk.durationSeconds == null).length,
    suspiciousPaceCount: walks.filter(hasSuspiciousPace).length,
    suspiciousPaceSessionIds: walks
      .filter(hasSuspiciousPace)
      .map((walk) => walk.sessionId),
    notesFieldCoverage: coverage,
    unsupportedSignals: [],
  };
}

export function buildCardioWalkSummary(input: BuildCardioWalkSummaryInput): CardioWalkSummary {
  const setsBySessionId = new Map<string, SetEntry[]>();
  const trackById = new Map((input.tracks ?? []).map((track) => [track.id, track]));
  const exerciseById = new Map((input.exercises ?? []).map((exercise) => [exercise.id, exercise]));
  const now = input.now ?? Date.now();
  const recentLimit = Math.max(0, Math.floor(input.recentLimit ?? 10));

  for (const set of input.sets ?? []) {
    if (set.deletedAt) continue;
    const bucket = setsBySessionId.get(set.sessionId) ?? [];
    bucket.push(set);
    setsBySessionId.set(set.sessionId, bucket);
  }

  const normalizedWalks = (input.sessions ?? [])
    .filter((session) => !session.deletedAt)
    .map((session): CardioWalkEvent | null => {
      const sessionSets = setsBySessionId.get(session.id) ?? [];
      const confidence = classifyCardioSession({
        session,
        sets: sessionSets,
        trackById,
        exerciseById,
      });
      if (!confidence) return null;

      let totalDistanceMeters = 0;
      let hasDistance = false;
      let totalDurationSeconds = 0;
      let hasDuration = false;

      for (const set of sessionSets) {
        const track = trackById.get(set.trackId);
        if (track?.trackType !== "conditioning") continue;

        const distanceMeters = convertDistanceToMeters(set.distance, (set as any).distanceUnit);
        if (distanceMeters != null) {
          hasDistance = true;
          totalDistanceMeters += distanceMeters;
        }

        if (typeof set.seconds === "number" && Number.isFinite(set.seconds) && set.seconds > 0) {
          hasDuration = true;
          totalDurationSeconds += set.seconds;
        }
      }

      const fallbackDurationSeconds = hasDuration ? undefined : getSessionDurationSeconds(session);
      const metrics = session.cardioMetrics;
      const structuredActivityDuration = metrics?.activeDurationSeconds ?? metrics?.durationSeconds;
      const evidence = canonicalCardioEvidence(session);
      const durationSeconds = evidence ? reportedCardioDuration(session) : structuredActivityDuration
        ?? (hasDuration ? totalDurationSeconds : metrics?.elapsedDurationSeconds ?? fallbackDurationSeconds);
      const distanceMeters = cardioDistanceMeters(metrics) ?? (hasDistance ? totalDistanceMeters : undefined);
      const parsedNotes = evidence ? {} : parseCardioSessionNotes(session.notes);
      const derivedPace =
        (durationSeconds != null && distanceMeters != null && distanceMeters > 0
          ? durationSeconds / (distanceMeters / METERS_PER_MILE)
          : parsedNotes.paceSecondsPerMile);

      return {
        sessionId: session.id,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        ...(evidence ? { cardioEvidence: evidence } : {}),
        date: evidence?.activityDate ?? localDateKey(session.startedAt),
        name: session.templateName ?? "Walk",
        activityType: session.activityType,
        conditioningIntent: session.conditioningIntent,
        cardioFormat: session.cardioFormat,
        source: metrics?.source ?? parsedNotes.source,
        route: metrics?.routeName ?? parsedNotes.route,
        routeId: metrics?.routeId,
        durationSeconds,
        elapsedDurationSeconds: metrics?.elapsedDurationSeconds,
        distanceMeters,
        distance: metrics?.distance,
        distanceUnit: metrics?.distanceUnit,
        paceSecondsPerMile: derivedPace,
        elevationText: metrics?.elevationGain != null && metrics.elevationUnit ? `${metrics.elevationGain} ${metrics.elevationUnit}` : parsedNotes.elevationText,
        elevationGain: metrics?.elevationGain,
        elevationUnit: metrics?.elevationUnit,
        avgHr: metrics?.avgHrBpm ?? parsedNotes.avgHr,
        maxHr: metrics?.maxHrBpm ?? parsedNotes.maxHr,
        provider: metrics?.provider,
        providerWorkoutId: metrics?.providerWorkoutId,
        steps: metrics?.steps,
        stepsSource: metrics?.stepsSource,
        energyKcal: metrics?.energyKcal,
        heartRateZones: metrics?.heartRateZones
          ? {
              ...(metrics.heartRateZones.source ? { source: metrics.heartRateZones.source } : {}),
              zones: metrics.heartRateZones.zones.map((zone) => ({ ...zone })),
            }
          : undefined,
        notes: session.notes,
        confidence,
        structuredMetrics: !!metrics,
        metricProvenance: {
          ...(metrics?.distance != null ? { distance: "session_structured" as const } : hasDistance ? { distance: "conditioning_sets" as const } : {}),
          ...(structuredActivityDuration != null || (!hasDuration && metrics?.elapsedDurationSeconds != null)
            ? { duration: "session_structured" as const }
            : hasDuration
              ? { duration: "conditioning_sets" as const }
              : fallbackDurationSeconds != null
                ? { duration: "session_timestamps" as const }
                : {}),
          ...(metrics?.avgHrBpm != null || metrics?.maxHrBpm != null ? { heartRate: "session_structured" as const } : parsedNotes.avgHr != null || parsedNotes.maxHr != null ? { heartRate: "legacy_notes" as const } : {}),
          ...(metrics?.elevationGain != null ? { elevation: "session_structured" as const } : parsedNotes.elevationText ? { elevation: "legacy_notes" as const } : {}),
          ...(metrics?.routeId || metrics?.routeName ? { route: "session_structured" as const } : parsedNotes.route ? { route: "legacy_notes" as const } : {}),
          ...(metrics?.source ? { source: "session_structured" as const } : parsedNotes.source ? { source: "legacy_notes" as const } : {}),
        },
      };
    })
    .filter((walk): walk is CardioWalkEvent => walk != null)
    .sort((a, b) => b.startedAt - a.startedAt);

  return {
    normalizedWalks,
    recentWalks: normalizedWalks.slice(0, recentLimit),
    dailySummaries: buildDailySummaries(normalizedWalks),
    last7d: buildWindowSummary(normalizedWalks, now, 7),
    last28d: buildWindowSummary(normalizedWalks, now, 28),
    dataQuality: buildDataQuality(normalizedWalks),
  };
}
