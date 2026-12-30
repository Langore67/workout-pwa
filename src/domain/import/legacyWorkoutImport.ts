// Existing V1/legacy parser, preview and persistence, extracted without changing semantics.
import { db, Exercise, Session, SessionItem, SetEntry, Track, TrackType, TrackingMode, MetricMode, normalizeName } from "../../db";
import { uuid } from "../../utils";
import { addAppLog } from "../../appLog";
import { appendExerciseAlias, buildExerciseResolverIndex, resolveExerciseFromIndex } from "../../domain/exercises/exerciseResolver";
import { createExerciseRecord } from "../../domain/exercises/createExercise";
import { dispatchCoachDashboardRefresh } from "../../lib/coachDashboardEvents";
import { buildExerciseDuplicateCandidates, type ExerciseDuplicateCandidate } from "../../domain/exercises/exerciseDuplicateCandidates";
import { defaultTrackingModeForTrackIntent, inferTrackTypeFromParsedSetKinds, inferTrackingModeFromSetSignals } from "../../domain/trackingMode";
import { inferSessionCardioActivityType, parseCardioActivityType, type CardioActivityType } from "../../lib/cardio/cardioActivityType";
import { parseCardioIntent, type CardioIntent } from "../../lib/cardio/cardioIntent";
import { parseCardioFormat, type CardioFormat } from "../../lib/cardio/cardioFormat";
import { parseStructuredCardioMetrics, type CardioMetrics } from "../../lib/cardio/cardioMetrics";
import { durationToSeconds, durationTokenToSeconds, distanceToMeters } from "../../domain/import/measurementUnits";
import { parseImportLoadToken } from "../../domain/import/loadParsing";
import { importSetClassToTrackIntentKind, normalizeImportSetClass, type ImportSetClass } from "../../domain/import/setClassParsing";
import { joinImportNoteFragments, normalizeImportNoteText } from "../../domain/import/noteParsing";
import { computeAndStorePRsForSession } from "../../prs";
import { inspectIfWorkoutContract } from "../../domain/import/ifWorkoutContract";

/* ============================================================================
   Breadcrumb 1 — Types
   ============================================================================ */

type ParsedSetKind = ImportSetClass;

type ParsedSet = {
  rawLine: string;
  setKind: ParsedSetKind;
  weight?: number;
  reps?: number;
  seconds?: number;
  distance?: number;
  distanceUnit?: "m" | "km" | "steps";
  rir?: number;
  isBodyweight?: boolean;
  isPerSide?: boolean;
  notes?: string;
};

type ParsedExerciseBlock = {
  exercise: string;
  sets: ParsedSet[];
};

export type ParsedWorkout = {
  formatVersion?: 1;
  programDay: string;
  activityType?: CardioActivityType;
  conditioningIntent?: CardioIntent;
  cardioFormat?: CardioFormat;
  cardioMetrics?: CardioMetrics;
  date: string; // YYYY-MM-DD
  start?: string; // HH:mm
  end?: string; // HH:mm
  sessionNotes?: string;
  exercises: ParsedExerciseBlock[];
  warnings: string[];
  failedLines: string[];
};

type LastPasteImportRecord = {
  importId: string;
  createdAt: number;
  sessionIds: string[];
  summary: string;
};

export type PreviewSummary = {
  exerciseCount: number;
  setCount: number;
  warningCount: number;
  failedLineCount: number;
  newExerciseNames: string[];
  reviewExerciseNames: string[];
  duplicateReviews: {
    exerciseName: string;
    candidates: ExerciseDuplicateCandidate[];
  }[];
  wouldAddExercises: number;
  wouldAddTracks: number;
  wouldAddSessions: number;
  wouldAddSessionItems: number;
  wouldAddSets: number;
  duplicateSessionFound: boolean;
  duplicateSessionId?: string;
  duplicateSessionLabel?: string;
};

type ResultTone = "info" | "success" | "warn";

type ResultStyle = {
  border: string;
  background: string;
  accent: string;
};

/* ============================================================================
   Breadcrumb 2 — Constants
   ============================================================================ */

const LAST_IMPORT_KEY = "workout_last_paste_import_v1";
const PAGE_VERSION = "8";
const BUILD_ID = "2026-03-17-PASTEWORKOUT-08";
const FILE_FOOTER = "src/pages/PasteWorkoutPage.tsx";

const SAMPLE_TEXT = `IF Workout
Format Version: 1
Session: Lower A
Date: 2026-03-17
Start: 07:45
End: 09:18

Session Notes:
Quality-first session. Low back fatigue early.
Cut volume short intentionally.

Clamshell
warmup BWx15/side
warmup BWx15/side

Locked Clams
warmup BWx15/side
warmup BWx15/side

Glute Bridge
warmup BWx15

Knee to Wall
warmup BWx12/side
warmup BWx12/side

Banded Pull-Aparts
warmup x15
warmup x15

Dead Hang
warmup 40sec
warmup 40sec

Y Shoulder Wall Slides
warmup x10
warmup x10

90/90 Hip Rotation
warmup x6/side

Hamstring Walkouts
warmup x6
warmup x6

Good Morning
warmup 45x10
work 95x10 @5
work 105x10 @4
work 105x10 @4`;

/* ============================================================================
   Breadcrumb 3 — Local storage helpers
   ============================================================================ */

function saveLastImport(rec: LastPasteImportRecord) {
  localStorage.setItem(LAST_IMPORT_KEY, JSON.stringify(rec));
}

function loadLastImport(): LastPasteImportRecord | null {
  const raw = localStorage.getItem(LAST_IMPORT_KEY);
  if (!raw) return null;

  try {
    const obj = JSON.parse(raw);
    if (!obj?.importId || !Array.isArray(obj.sessionIds)) return null;
    return obj as LastPasteImportRecord;
  } catch {
    return null;
  }
}

function clearLastImport() {
  localStorage.removeItem(LAST_IMPORT_KEY);
}

/* ============================================================================
   Breadcrumb 4 — Parsing helpers
   ============================================================================ */

function isBlank(line: string): boolean {
  return !line.trim();
}

function isSectionHeader(line: string): boolean {
  const s = line.trim().toLowerCase();

  return [
    "correctives",
    "mobility",
    "activation",
    "warmup",
    "warmups",
    "main lifts",
    "accessories",
    "finisher",
    "finishers",
    "cooldown",
  ].includes(s);
}

function normalizeTimeString(s: string): string | undefined {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return undefined;

  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return undefined;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;

  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function parseDateOnly(dateStr: string): { y: number; m: number; d: number } | null {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;

  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);

  if (!y || !mo || !d) return null;
  return { y, m: mo, d };
}

function dateTimeToMs(dateStr: string, timeStr?: string): number {
  const dt = parseDateOnly(dateStr);
  if (!dt) return Date.now();

  const safeTime = normalizeTimeString(timeStr || "09:00") || "09:00";
  const [hh, mm] = safeTime.split(":").map(Number);

  return new Date(dt.y, dt.m - 1, dt.d, hh, mm, 0, 0).getTime();
}

function sameCalendarDay(ms: number, dateStr: string): boolean {
  const dt = parseDateOnly(dateStr);
  if (!dt) return false;

  const d = new Date(ms);
  return d.getFullYear() === dt.y && d.getMonth() === dt.m - 1 && d.getDate() === dt.d;
}

function minutesFromTimeString(time?: string): number | undefined {
  const safeTime = normalizeTimeString(time || "");
  if (!safeTime) return undefined;
  const [hh, mm] = safeTime.split(":").map(Number);
  return hh * 60 + mm;
}

function minutesFromEpoch(ms?: number): number | undefined {
  if (!Number.isFinite(ms ?? NaN)) return undefined;
  const date = new Date(ms as number);
  return date.getHours() * 60 + date.getMinutes();
}

function similarMinutes(a?: number, b?: number, tolerance = 15): boolean {
  if (a === undefined || b === undefined) return false;
  return Math.abs(a - b) <= tolerance;
}

function parsedSetSignature(exerciseName: string, set: ParsedSet): string {
  const setType = set.setKind === "warmup" ? "warmup" : "working";
  const parts = [
    normalizeName(exerciseName),
    setType,
    set.weight !== undefined && Number.isFinite(set.weight) ? `w${Math.round(set.weight * 100) / 100}` : "",
    set.reps !== undefined && Number.isFinite(set.reps) ? `r${set.reps}` : "",
    set.seconds !== undefined && Number.isFinite(set.seconds) ? `s${set.seconds}` : "",
    set.distance !== undefined && Number.isFinite(set.distance) ? `d${Math.round(set.distance)}` : "",
  ];
  return parts.join("|");
}

function existingSetSignature(trackName: string, set: SetEntry): string {
  const parts = [
    normalizeName(trackName),
    set.setType === "warmup" ? "warmup" : "working",
    set.weight !== undefined && Number.isFinite(set.weight) ? `w${Math.round(set.weight * 100) / 100}` : "",
    set.reps !== undefined && Number.isFinite(set.reps) ? `r${set.reps}` : "",
    set.seconds !== undefined && Number.isFinite(set.seconds) ? `s${set.seconds}` : "",
    set.distance !== undefined && Number.isFinite(set.distance) ? `d${Math.round(set.distance)}` : "",
  ];
  return parts.join("|");
}

function overlapRatio(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const item of a) {
    if (b.has(item)) overlap += 1;
  }
  return overlap / Math.max(a.size, b.size);
}

function setCountsSimilar(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1, Math.ceil(Math.max(a, b) * 0.25));
}

function buildParsedSessionDuplicateFingerprint(parsed: ParsedWorkout) {
  const importableExercises = parsed.exercises.filter((ex) => ex.sets.length > 0);
  return {
    startMinute: minutesFromTimeString(parsed.start),
    endMinute: minutesFromTimeString(parsed.end),
    exerciseKeys: new Set(importableExercises.map((ex) => normalizeName(ex.exercise))),
    setSignatures: new Set(
      importableExercises.flatMap((ex) => ex.sets.map((set) => parsedSetSignature(ex.exercise, set)))
    ),
    setCount: importableExercises.reduce((sum, ex) => sum + ex.sets.length, 0),
  };
}

function buildExistingSessionDuplicateFingerprint(
  session: Session,
  tracksById: Map<string, Track>,
  sessionItems: SessionItem[],
  sets: SetEntry[]
) {
  const sessionTrackIds = new Set(
    sessionItems.filter((item) => item.sessionId === session.id).map((item) => item.trackId)
  );
  for (const set of sets) {
    if (set.sessionId === session.id) sessionTrackIds.add(set.trackId);
  }
  const trackNames = Array.from(sessionTrackIds)
    .map((trackId) => tracksById.get(trackId)?.displayName)
    .filter((name): name is string => !!name);
  const sessionSets = sets.filter((set) => set.sessionId === session.id);
  return {
    pending: !session.endedAt && !session.deletedAt,
    startMinute: minutesFromEpoch(session.startedAt),
    endMinute: minutesFromEpoch(session.endedAt),
    exerciseKeys: new Set(trackNames.map((name) => normalizeName(name))),
    setSignatures: new Set(
      sessionSets.map((set) => existingSetSignature(tracksById.get(set.trackId)?.displayName ?? "", set))
    ),
    setCount: sessionSets.length,
  };
}

function isLikelyDuplicateSession(
  parsed: ReturnType<typeof buildParsedSessionDuplicateFingerprint>,
  existing: ReturnType<typeof buildExistingSessionDuplicateFingerprint>
): boolean {
  const exerciseOverlap = overlapRatio(parsed.exerciseKeys, existing.exerciseKeys);
  const setOverlap = overlapRatio(parsed.setSignatures, existing.setSignatures);
  const countsSimilar = setCountsSimilar(parsed.setCount, existing.setCount);
  const startComparable = parsed.startMinute !== undefined && existing.startMinute !== undefined;
  const endComparable = parsed.endMinute !== undefined && existing.endMinute !== undefined;
  const startSimilar = similarMinutes(parsed.startMinute, existing.startMinute);
  const endSimilar = similarMinutes(parsed.endMinute, existing.endMinute);
  const timeComparable = startComparable || endComparable;
  const timeSimilar = !timeComparable || startSimilar || endSimilar;

  // A same-day in-progress Gym workout is a likely duplicate before it has sets;
  // keep the existing explicit duplicate-review workflow in control.
  if (existing.pending && exerciseOverlap >= 0.8 && timeSimilar) return true;

  if (!parsed.setCount || !existing.setCount) {
    return exerciseOverlap >= 0.8 && timeSimilar;
  }
  if (setOverlap >= 0.7 && countsSimilar && timeSimilar) return true;
  if (exerciseOverlap >= 0.8 && countsSimilar && timeSimilar) return true;
  return false;
}

async function findLikelyDuplicateSession(parsedWorkout: ParsedWorkout): Promise<Session | null> {
  if (!parsedWorkout.date || !parsedWorkout.programDay) return null;

  const [sessions, tracks, sessionItems, sets] = await Promise.all([
    db.sessions.toArray(),
    db.tracks.toArray(),
    db.sessionItems.toArray(),
    db.sets.toArray(),
  ]);
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  const parsedFingerprint = buildParsedSessionDuplicateFingerprint(parsedWorkout);

  return (
    sessions.find((s) => {
      const sameName =
        normalizeName(String(s.templateName || "")) === normalizeName(parsedWorkout.programDay);
      const sameDay = sameCalendarDay(s.startedAt, parsedWorkout.date);
      if (!sameName || !sameDay) return false;
      const existingFingerprint = buildExistingSessionDuplicateFingerprint(s, tracksById, sessionItems, sets);
      return isLikelyDuplicateSession(parsedFingerprint, existingFingerprint);
    }) || null
  );
}

function normalizeExerciseDisplayName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

function inferBetterTrackingModeFromParsedSets(
  exerciseName: string,
  sets: ParsedSet[],
  trackType: TrackType
): TrackingMode {
  if (trackType === "corrective" || trackType === "mobility") {
    const hasSeconds = sets.some(
      (s) => s.seconds !== undefined && Number.isFinite(s.seconds) && s.seconds > 0
    );
    const hasReps = sets.some(
      (s) => s.reps !== undefined && Number.isFinite(s.reps) && s.reps > 0
    );
    if (hasSeconds && !hasReps) return "timeSeconds";
    return defaultTrackingModeForTrackIntent(trackType);
  }

  if (trackType === "conditioning") {
    const hasSeconds = sets.some(
      (s) => s.seconds !== undefined && Number.isFinite(s.seconds) && s.seconds > 0
    );
    const hasDistance = sets.some(
      (s) => s.distance !== undefined && Number.isFinite(s.distance) && s.distance > 0
    );
    if (hasSeconds) return defaultTrackingModeForTrackIntent(trackType);
    if (hasDistance) return "repsOnly";
    return inferTrackingModeFromSetSignals(
      exerciseName,
      {
        hasWeightedLoad: false,
        hasReps: false,
        hasSeconds: true,
      },
      { treatHangAsTime: true }
    );
  }

  const hasWeightedLoad = sets.some(
    (s) => s.weight !== undefined && Number.isFinite(s.weight) && s.weight > 0
  );
  const hasReps = sets.some(
    (s) => s.reps !== undefined && Number.isFinite(s.reps) && s.reps > 0
  );
  const hasSeconds = sets.some(
    (s) => s.seconds !== undefined && Number.isFinite(s.seconds) && s.seconds > 0
  );

  return inferTrackingModeFromSetSignals(
    exerciseName,
    {
      hasWeightedLoad,
      hasReps,
      hasSeconds,
    },
    { treatHangAsTime: true }
  );
}

function inferTrackTypeFromParsedSets(exerciseName: string, sets: ParsedSet[]): TrackType {
  return inferTrackTypeFromParsedSetKinds(
    exerciseName,
    sets.map((set) => importSetClassToTrackIntentKind(set.setKind)),
    {
      extraCorrectiveTerms: [
        "stretch",
        "clamshell",
        "clams",
        "wall slide",
        "hip rotation",
        "walkout",
        "knee to wall",
      ],
      enableCardioTerms: true,
    }
  );
}

function trackIntentKey(displayName: string, trackType: TrackType): string {
  return `${normalizeName(displayName)}::${trackType}`;
}

function buildSetNotes(set: ParsedSet): string | undefined {
  const parts: string[] = [];

  if (set.setKind === "technique") parts.push("technique");
  if (set.setKind === "mobility") parts.push("mobility");
  if (set.setKind === "corrective") parts.push("corrective");
  if (set.setKind === "diagnostic") parts.push("diagnostic");
  if (set.setKind === "rehab") parts.push("rehab");
  if (set.setKind === "conditioning" || set.setKind === "cardio") parts.push("conditioning");
  if (set.setKind === "test") parts.push("test");

  return joinImportNoteFragments([...parts, set.notes]);
}

function parseWeightToken(
  token: string
): {
  weight?: number;
  isBodyweight?: boolean;
} | null {
  return parseImportLoadToken(token);
}

function inferExerciseMetricModeFromParsedSets(sets: ParsedSet[]): MetricMode | undefined {
  const hasDistance = sets.some((set) => set.distance !== undefined && Number.isFinite(set.distance) && set.distance > 0);
  if (hasDistance) return "distance";

  const hasSeconds = sets.some((set) => set.seconds !== undefined && Number.isFinite(set.seconds) && set.seconds > 0);
  if (hasSeconds) return "time";

  return undefined;
}

function syncExerciseMetricMode(
  exercise: Exercise,
  metricMode: MetricMode | undefined,
  updatedAt: number
): Exercise | null {
  if (!metricMode || (exercise as any).metricMode === metricMode) return null;
  return {
    ...exercise,
    metricMode,
    updatedAt,
  } as Exercise;
}

function previewDurationToken(seconds: number): string {
  if (!Number.isFinite(seconds)) return "—";
  if (seconds % 3600 === 0) return `${seconds / 3600}hr`;
  if (seconds % 60 === 0) return `${seconds / 60}min`;
  return `${seconds}s`;
}

function normalizeSetLineForParsing(line: string): string {
  return line
    .trim()
    .replace(/\s*x\s*/gi, "x")
    .replace(/\s*\/\s*side\b/gi, "/side")
    .replace(/\s*@\s*/g, "@");
}

function parseSessionNoteBlockHeader(
  line: string
): { label: string; body: string; isSessionNotes: boolean } | null {
  const sessionNotesMatch = line.match(/^session[\t ]+notes(?:[\t ]*:[\t ]*(.*))?$/i);
  const match = line.match(/^(start state|end verdict|carry forward)\s*:\s*(.*)$/i);
  if (!sessionNotesMatch && !match) return null;

  const rawLabel = sessionNotesMatch ? "session notes" : match![1].trim().toLowerCase();
  const label =
    rawLabel === "session notes"
      ? "Session Notes"
      : rawLabel === "start state"
      ? "Start State"
      : rawLabel === "end verdict"
      ? "End Verdict"
      : "Carry Forward";

  return {
    label,
    body: sessionNotesMatch ? sessionNotesMatch[1] || "" : match![2] || "",
    isSessionNotes: rawLabel === "session notes",
  };
}

function isBareSessionNotesHeading(line: string): boolean {
  return /^session[\t ]+notes$/i.test(line);
}

function appendSessionNotesBlock(
  current: string,
  header: { label: string; body: string; isSessionNotes: boolean }
): string {
  const nextLines: string[] = [];

  if (!header.isSessionNotes) {
    nextLines.push(`${header.label}:`);
  }
  if (header.body) {
    nextLines.push(header.body);
  }

  const next = nextLines.join("\n");
  if (!next) return current;
  return current ? `${current}\n${next}` : next;
}

function parseCardioMetadataLine(line: string): string | null {
  const trimmed = String(line ?? "").trim().replace(/^[-*]\s*/, "");
  if (!trimmed) return null;

  const metadataMatch = trimmed.match(
    /^(avg\s+hr|max\s+hr|hr|steps|calories|elevation\s+gain|elevation|avg\s+cadence|max\s+cadence|cadence|avg\s+pace|max\s+pace|pace|route|distance|duration)\s*:?\s+(.+)$/i
  );
  if (!metadataMatch) return null;

  const value = String(metadataMatch[2] ?? "").trim();
  if (!value) return null;
  return trimmed;
}

function parseSetLine(line: string): ParsedSet | null {
  const trimmed = normalizeSetLineForParsing(line);
  if (!trimmed) return null;

  /* ------------------------------------------------------------------------
     Breadcrumb — Standard weighted / BW / bar sets
     --------------------------------------------------------------------- */
  const standardMatch = trimmed.match(
    /^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test)\s+(BW(?:\s*[+-]\s*\d+(?:\.\d+)?)?|Bar|-?\d+(?:\.\d+)?)x(\d+)(s)?(?:\/(side))?(?:\s*@\s*(\d+(?:\.\d+)?))?(?:\s+(.*))?$/i
  );

  if (standardMatch) {
    const kindRaw = normalizeImportSetClass(standardMatch[1]);
    if (!kindRaw) return null;
    const weightRaw = standardMatch[2];
    const countRaw = standardMatch[3];
    const isSeconds = !!standardMatch[4];
    const isPerSide = !!standardMatch[5];
    const rirRaw = standardMatch[6];
    const notes = normalizeImportNoteText(standardMatch[7]) || undefined;

    const parsedWeight = parseWeightToken(weightRaw);
    if (!parsedWeight) return null;

    const count = Number(countRaw);
    const rir = rirRaw !== undefined ? Number(rirRaw) : undefined;

    return {
      rawLine: line,
      setKind: kindRaw,
      weight: parsedWeight.weight,
      reps: !isSeconds && Number.isFinite(count) ? count : undefined,
      seconds: isSeconds && Number.isFinite(count) ? count : undefined,
      rir: rir !== undefined && Number.isFinite(rir) ? rir : undefined,
      isBodyweight: !!parsedWeight.isBodyweight,
      isPerSide,
      notes,
    };
  }

  /* ------------------------------------------------------------------------
     Breadcrumb — Distance sets
     --------------------------------------------------------------------- */
  const distanceMatch = trimmed.match(
    /^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test)\s+(BW(?:\s*[+-]\s*\d+(?:\.\d+)?)?|Bar|-?\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(mi|mile|miles|km|kilometer|kilometers|m|meter|meters)(?:\/(side))?(?:\s*@\s*(\d+(?:\.\d+)?))?(?:\s+(.*))?$/i
  );

  if (distanceMatch) {
    const kindRaw = normalizeImportSetClass(distanceMatch[1]);
    if (!kindRaw) return null;
    const weightRaw = distanceMatch[2];
    const distanceRaw = distanceMatch[3];
    const unitRaw = distanceMatch[4];
    const isPerSide = !!distanceMatch[5];
    const rirRaw = distanceMatch[6];
    const notesRaw = normalizeImportNoteText(distanceMatch[7]);

    const parsedWeight = parseWeightToken(weightRaw);
    if (!parsedWeight) return null;

    const distanceMeters = distanceToMeters(distanceRaw, unitRaw);
    const rir = rirRaw !== undefined ? Number(rirRaw) : undefined;

    return {
      rawLine: line,
      setKind: kindRaw,
      weight: parsedWeight.weight,
      distance: distanceMeters,
      distanceUnit: distanceMeters !== undefined ? "m" : undefined,
      rir: rir !== undefined && Number.isFinite(rir) ? rir : undefined,
      isBodyweight: !!parsedWeight.isBodyweight,
      isPerSide,
      notes: notesRaw || undefined,
    };
  }

  /* ------------------------------------------------------------------------
     Breadcrumb — Load + duration sets
     Examples
     - conditioning BWx42min
     - conditioning BWx2520s
     --------------------------------------------------------------------- */
  const loadDurationMatch = trimmed.match(
    /^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test)\s+(BW(?:\s*[+-]\s*\d+(?:\.\d+)?)?|Bar|-?\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(s|sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours)(?:\/(side))?(?:\s*@\s*(\d+(?:\.\d+)?))?(?:\s+(.*))?$/i
  );

  if (loadDurationMatch) {
    const kindRaw = normalizeImportSetClass(loadDurationMatch[1]);
    if (!kindRaw) return null;
    const durationRaw = loadDurationMatch[3];
    const unitRaw = loadDurationMatch[4];
    const isPerSide = !!loadDurationMatch[5];
    const rirRaw = loadDurationMatch[6];
    const notesRaw = normalizeImportNoteText(loadDurationMatch[7]) || undefined;

    const seconds = durationToSeconds(durationRaw, unitRaw);
    const rir = rirRaw !== undefined ? Number(rirRaw) : undefined;

    return {
      rawLine: line,
      setKind: kindRaw,
      seconds,
      rir: rir !== undefined && Number.isFinite(rir) ? rir : undefined,
      isPerSide,
      notes: notesRaw,
    };
  }

  /* ------------------------------------------------------------------------
     Breadcrumb — Time-only sets
     --------------------------------------------------------------------- */
    const timeOnlyMatch = trimmed.match(
      /^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test)\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours)(?:\/(side))?(?:\s*@\s*(\d+(?:\.\d+)?))?(?:\s+(.*))?$/i
    );

    if (timeOnlyMatch) {
      const kindRaw = normalizeImportSetClass(timeOnlyMatch[1]);
      if (!kindRaw) return null;
      const durationRaw = timeOnlyMatch[2];
      const unitRaw = timeOnlyMatch[3];
      const isPerSide = !!timeOnlyMatch[4];
      const rirRaw = timeOnlyMatch[5];
      const notesRaw = normalizeImportNoteText(timeOnlyMatch[6]) || undefined;

      const seconds = durationToSeconds(durationRaw, unitRaw);
      const rir = rirRaw !== undefined ? Number(rirRaw) : undefined;

      return {
        rawLine: line,
        setKind: kindRaw,
        seconds,
        rir: rir !== undefined && Number.isFinite(rir) ? rir : undefined,
        isPerSide,
        notes: notesRaw,
      };
  }

  /* ------------------------------------------------------------------------
     Breadcrumb — Loadless rep-only sets
     Examples
     - warmup x15
     - warmup x6/side
     - work x12 @3
     --------------------------------------------------------------------- */
  const repsOnlyNoLoadMatch = trimmed.match(
    /^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test)\s+x(\d+)(?:\/(side))?(?:\s*@\s*(\d+(?:\.\d+)?))?(?:\s+(.*))?$/i
  );

  if (repsOnlyNoLoadMatch) {
    const kindRaw = normalizeImportSetClass(repsOnlyNoLoadMatch[1]);
    if (!kindRaw) return null;
    const repsRaw = repsOnlyNoLoadMatch[2];
    const isPerSide = !!repsOnlyNoLoadMatch[3];
    const rirRaw = repsOnlyNoLoadMatch[4];
    const notesRaw = normalizeImportNoteText(repsOnlyNoLoadMatch[5]) || undefined;

    const reps = Number(repsRaw);
    const rir = rirRaw !== undefined ? Number(rirRaw) : undefined;

    return {
      rawLine: line,
      setKind: kindRaw,
      reps: Number.isFinite(reps) ? reps : undefined,
      rir: rir !== undefined && Number.isFinite(rir) ? rir : undefined,
      isPerSide,
      notes: notesRaw,
    };
  }

  const simpleConditioningDistanceMatch = trimmed.match(
    /^(conditioning|cardio)\s+(\d+(?:\.\d+)?)\s*(mi|mile|miles|km|kilometer|kilometers|m|meter|meters)(?:\s+(.*))?$/i
  );
  if (simpleConditioningDistanceMatch) {
    const distanceMeters = distanceToMeters(simpleConditioningDistanceMatch[2], simpleConditioningDistanceMatch[3]);
    const notesRaw = normalizeImportNoteText(simpleConditioningDistanceMatch[4]);
    return {
      rawLine: line,
      setKind: "conditioning",
      distance: distanceMeters,
      distanceUnit: distanceMeters !== undefined ? "m" : undefined,
      notes: notesRaw || undefined,
    };
  }

  const simpleConditioningDurationMatch = trimmed.match(
    /^(conditioning|cardio)\s+duration\s+(\d{1,2}:\d{2}(?::\d{2})?|\d+(?:\.\d+)?\s*(?:s|sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours))(?:\s+(.*))?$/i
  );
  if (simpleConditioningDurationMatch) {
    const seconds = durationTokenToSeconds(simpleConditioningDurationMatch[2]);
    const notesRaw = normalizeImportNoteText(simpleConditioningDurationMatch[3]);
    return {
      rawLine: line,
      setKind: "conditioning",
      seconds,
      notes: notesRaw || undefined,
    };
  }

  const cardioMatch = trimmed.match(/^(cardio|conditioning)\s+(.+)$/i);
  if (cardioMatch) {
    return {
      rawLine: line,
      setKind: "conditioning",
      notes: cardioMatch[2].trim(),
    };
  }

  return null;
}

function formatParsedSetPreview(set: ParsedSet): string {
  const prefix = `${set.setKind} • `;

  // Cardio note-only preview
  if (set.setKind === "cardio" || set.setKind === "conditioning") {
    return `${prefix}${String(set.notes || "").trim() || "—"}`;
  }

  const hasNumericWeight =
    typeof set.weight === "number" &&
    Number.isFinite(set.weight) &&
    !set.isBodyweight;

  const isTimeOnly =
    set.seconds !== undefined && !hasNumericWeight;

  const loadLabel = hasNumericWeight ? String(set.weight) : "BW";

  const base = isTimeOnly
    ? previewDurationToken(set.seconds as number)
    : `${loadLabel} x ${
        set.seconds !== undefined
          ? previewDurationToken(set.seconds)
          : set.reps ?? "—"
      }`;

  const notesText = String(set.notes || "").trim();

  const shouldHideDuplicateDurationNote =
    isTimeOnly &&
    !!notesText &&
    normalizeName(notesText) ===
      normalizeName(previewDurationToken(set.seconds as number));

  const suffixNotes =
    notesText && !shouldHideDuplicateDurationNote
      ? ` • ${notesText}`
      : "";

  return `${prefix}${base}${set.isPerSide ? " /side" : ""}${
    set.rir !== undefined ? ` @${set.rir}` : ""
  }${suffixNotes}`;
}

export function parseWorkoutText(text: string, contractText = text): ParsedWorkout {
  const contract = inspectIfWorkoutContract(contractText);
  const structuredCardio = parseStructuredCardioMetrics(text);
  const lines = text.replace(/\r/g, "").split("\n");

  let programDay = "";
  let explicitActivityType: CardioActivityType | undefined;
  let conditioningIntent: ParsedWorkout["conditioningIntent"];
  let cardioFormat: ParsedWorkout["cardioFormat"];
  let date = "";
  let start = "";
  let end = "";
  let sessionNotes = "";

  const warnings: string[] = [];
  const failedLines: string[] = [];
  const exercises: ParsedExerciseBlock[] = [];

  let currentExercise: ParsedExerciseBlock | null = null;
  let inSessionNotes = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();

    if (inSessionNotes) {
      // A bare "Session Notes" line inside an existing notes block is ordinary
      // note text. Only colon-delimited labels can start nested note blocks.
      const noteBlockHeader = isBareSessionNotesHeading(line) ? null : parseSessionNoteBlockHeader(line);
      const isMetadataLine =
        /^session\s*:/i.test(line) ||
        /^activity\s+type\s*:/i.test(line) ||
        /^intent\s*:/i.test(line) ||
        /^cardio\s+format\s*:/i.test(line) ||
        /^date\s*:/i.test(line) ||
        /^start\s*:/i.test(line) ||
        /^end\s*:/i.test(line);
      const isExerciseMarker = /^exercises?\s*:?\s*$/i.test(line);
      const nextNonBlankLine = (() => {
        for (let j = i + 1; j < lines.length; j += 1) {
          const candidate = lines[j].trim();
          if (candidate) return candidate;
        }
        return "";
      })();
      const looksLikeExerciseHeader =
        !!line &&
        !isMetadataLine &&
        !isSectionHeader(line) &&
        !line.startsWith("#") &&
        !isBareSessionNotesHeading(line) &&
        !noteBlockHeader &&
        !parseSetLine(line) &&
        !!nextNonBlankLine &&
        !!parseSetLine(nextNonBlankLine);

      if (noteBlockHeader) {
        sessionNotes = appendSessionNotesBlock(sessionNotes, noteBlockHeader);
        currentExercise = null;
        continue;
      }

      if (isMetadataLine || isExerciseMarker || isSectionHeader(line) || line.startsWith("#") || looksLikeExerciseHeader) {
        inSessionNotes = false;
        currentExercise = null;
        i -= 1;
        continue;
      }

      sessionNotes = sessionNotes ? `${sessionNotes}\n${raw}` : raw;
      continue;
    }

    if (isBlank(line)) continue;
    if (structuredCardio.recognizedLines.has(i)) continue;
    if (/^IF Workout$/i.test(line) || /^Format Version\s*:/i.test(line)) continue;

    const sessionMatch = line.match(/^session\s*:\s*(.+)$/i);
    if (sessionMatch) {
      programDay = sessionMatch[1].trim();
      currentExercise = null;
      continue;
    }

    const dateMatch = line.match(/^date\s*:\s*(.+)$/i);
    if (dateMatch) {
      date = dateMatch[1].trim();
      currentExercise = null;
      continue;
    }

    const activityTypeMatch = line.match(/^activity\s+type\s*:\s*(.+)$/i);
    if (activityTypeMatch) {
      explicitActivityType = parseCardioActivityType(activityTypeMatch[1]);
      currentExercise = null;
      continue;
    }

    const intentMatch = line.match(/^intent\s*:\s*(.+)$/i);
    if (intentMatch) {
      conditioningIntent = parseCardioIntent(intentMatch[1]);
      currentExercise = null;
      continue;
    }

    const cardioFormatMatch = line.match(/^cardio\s+format\s*:\s*(.+)$/i);
    if (cardioFormatMatch) {
      cardioFormat = parseCardioFormat(cardioFormatMatch[1]);
      currentExercise = null;
      continue;
    }

    const startMatch = line.match(/^start\s*:\s*(.+)$/i);
    if (startMatch) {
      start = startMatch[1].trim();
      currentExercise = null;
      continue;
    }

    const endMatch = line.match(/^end\s*:\s*(.+)$/i);
    if (endMatch) {
      end = endMatch[1].trim();
      currentExercise = null;
      continue;
    }

    const sessionNotesHeader = parseSessionNoteBlockHeader(line);
    const nextNonBlankLine = (() => {
      for (let j = i + 1; j < lines.length; j += 1) {
        const candidate = lines[j].trim();
        if (candidate) return candidate;
      }
      return "";
    })();
    const bareHeadingIsExerciseName =
      isBareSessionNotesHeading(line) && !!parseSetLine(nextNonBlankLine);
    if (sessionNotesHeader && !bareHeadingIsExerciseName) {
      sessionNotes = appendSessionNotesBlock(sessionNotes, sessionNotesHeader);
      inSessionNotes = true;
      currentExercise = null;
      continue;
    }

    if (isSectionHeader(line) || line.startsWith("#")) {
      currentExercise = null;
      continue;
    }

    const cardioMetadata = parseCardioMetadataLine(line);
    if (cardioMetadata) {
      sessionNotes = sessionNotes ? `${sessionNotes}\n${cardioMetadata}` : cardioMetadata;
      continue;
    }

    const parsedSet = parseSetLine(line);
    if (parsedSet) {
      if (!currentExercise) {
        failedLines.push(raw);
      } else {
        currentExercise.sets.push(parsedSet);
      }
      continue;
    }

    if (/^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test|cardio)\b/i.test(line)) {
      warnings.push(
        `Unsupported set format under ${currentExercise?.exercise ?? "unknown exercise"}: ${line}`
      );
      failedLines.push(raw);
      continue;
    }

    currentExercise = {
      exercise: normalizeExerciseDisplayName(line),
      sets: [],
    };
    exercises.push(currentExercise);
  }

  if (!programDay) warnings.push("Missing Session: line");
  if (!date) warnings.push("Missing Date: line");
  if (date && !parseDateOnly(date)) warnings.push("Date must be YYYY-MM-DD");
  if (start && !normalizeTimeString(start)) {
    warnings.push("Start time should look like HH:mm");
  }
  if (end && !normalizeTimeString(end)) {
    warnings.push("End time should look like HH:mm");
  }

  for (const ex of exercises) {
    if (!ex.sets.length) warnings.push(`Exercise has no parsed sets: ${ex.exercise}`);
  }

  const conditioningExerciseName = exercises.find((ex) =>
    ex.sets.some((set) => set.setKind === "conditioning" || set.setKind === "cardio")
  )?.exercise;
  const activityType =
    explicitActivityType ??
    inferSessionCardioActivityType({
      sessionName: programDay || "Imported Session",
      conditioningExerciseName,
      hasStrengthWork: exercises.some((exercise) =>
        ["strength", "hypertrophy", "technique"].includes(inferTrackTypeFromParsedSets(exercise.exercise, exercise.sets))
      ),
    });

  return {
    formatVersion: contract.formatVersion,
    programDay: programDay || "Imported Session",
    activityType,
    conditioningIntent,
    cardioFormat,
    cardioMetrics: structuredCardio.metrics,
    date,
    start: normalizeTimeString(start),
    end: normalizeTimeString(end),
    sessionNotes: sessionNotes.trim() || undefined,
    exercises,
    warnings,
    failedLines,
  };
}

/* ============================================================================
   Breadcrumb 5 — Page
   ============================================================================ */

export async function buildLegacyWorkoutPreview(parsedWorkout: ParsedWorkout): Promise<PreviewSummary> {
  const existingExercises = await db.exercises.toArray();
  const existingTracks = await db.tracks.toArray();
  const [templateItems, sessionItems, sets] = await Promise.all([
    db.templateItems.toArray(),
    db.sessionItems.toArray(),
    db.sets.toArray(),
  ]);
  const resolverIndex = buildExerciseResolverIndex(existingExercises);

  const trackKeys = new Set(
    existingTracks.map((t) => trackIntentKey(t.displayName, t.trackType as TrackType))
  );

  const importableExercises = parsedWorkout.exercises.filter((ex) => ex.sets.length > 0);
  const newExerciseNames = new Set<string>();
  const reviewExerciseNames = new Set<string>();
  const duplicateReviews: PreviewSummary["duplicateReviews"] = [];

  let wouldAddTracks = 0;
  let wouldAddSessions = 0;
  let wouldAddSessionItems = 0;
  let wouldAddSets = 0;

  for (const ex of importableExercises) {
    const desiredTrackType = inferTrackTypeFromParsedSets(ex.exercise, ex.sets);
    const resolution = resolveExerciseFromIndex(
      {
        rawName: ex.exercise,
        allowAlias: true,
        followMerged: true,
        includeArchived: false,
      },
      resolverIndex
    );
    const isExistingExercise =
      resolution.status === "exact" ||
      resolution.status === "alias" ||
      resolution.status === "merged_redirect";

    if (!isExistingExercise) {
      newExerciseNames.add(ex.exercise);

      const duplicateCandidates = buildExerciseDuplicateCandidates({
        rawName: ex.exercise,
        exercises: existingExercises,
        tracks: existingTracks,
        templateItems,
        sessionItems,
        sets,
        maxCandidates: 3,
      });

      if (duplicateCandidates.length) {
        reviewExerciseNames.add(ex.exercise);
        duplicateReviews.push({
          exerciseName: ex.exercise,
          candidates: duplicateCandidates,
        });
      }
    }

    const trackKey = trackIntentKey(ex.exercise, desiredTrackType);
    if (!trackKeys.has(trackKey)) {
      wouldAddTracks += 1;
      trackKeys.add(trackKey);
    }

    wouldAddSessionItems += 1;
    wouldAddSets += ex.sets.length;
  }

  if (importableExercises.length > 0) {
    wouldAddSessions = 1;
  }

  const existingSession =
    parsedWorkout.date && parsedWorkout.programDay
      ? await findLikelyDuplicateSession(parsedWorkout)
      : null;

  return {
    exerciseCount: parsedWorkout.exercises.length,
    setCount: parsedWorkout.exercises.reduce((sum, ex) => sum + ex.sets.length, 0),
    warningCount: parsedWorkout.warnings.length,
    failedLineCount: parsedWorkout.failedLines.length,
    newExerciseNames: Array.from(newExerciseNames),
    reviewExerciseNames: Array.from(reviewExerciseNames),
    duplicateReviews,
    wouldAddExercises: newExerciseNames.size,
    wouldAddTracks,
    wouldAddSessions: existingSession ? 0 : wouldAddSessions,
    wouldAddSessionItems: existingSession ? 0 : wouldAddSessionItems,
    wouldAddSets: existingSession ? 0 : wouldAddSets,
    duplicateSessionFound: !!existingSession,
    duplicateSessionId: existingSession?.id,
    duplicateSessionLabel: existingSession
      ? `${existingSession.templateName ?? parsedWorkout.programDay} — ${parsedWorkout.date}${parsedWorkout.start ? ` ${parsedWorkout.start}` : ""}`
      : undefined,
  };
}

/** Existing V1 workflow: catalog writes and PR evaluation remain separate writes. */
export async function persistLegacyWorkout({ parsed, preview, dryRun, duplicateAcknowledged,
  unresolvedReviewNames, reviewAcknowledged, selectedExistingByName, rememberAliasByName,
  setStatus, setLastImport }: {
  parsed: ParsedWorkout | null; preview: PreviewSummary | null; dryRun: boolean;
  duplicateAcknowledged: boolean; unresolvedReviewNames: string[]; reviewAcknowledged: boolean;
  selectedExistingByName: Record<string, string>; rememberAliasByName: Record<string, boolean>;
  setStatus: (status: string) => void; setLastImport: (record: LastPasteImportRecord) => void;
}) {
  if (!parsed || !preview) {
    setStatus("Nothing parsed yet.");
    return;
  }

  if (!parsed.date || !parseDateOnly(parsed.date)) {
    setStatus("Import blocked: Date must be YYYY-MM-DD.");
    return;
  }

  if (!parsed.exercises.some((x) => x.sets.length > 0)) {
    setStatus("Import blocked: No parsed sets found.");
    return;
  }

  if (preview.duplicateSessionFound && !duplicateAcknowledged) {
    setStatus(
      `Import blocked: likely duplicate session already exists for ${parsed.programDay} on ${parsed.date}. Confirm intentional duplicate import to continue.`
    );
    return;
  }

  if (unresolvedReviewNames.length > 0 && !reviewAcknowledged) {
    setStatus(
      `Import blocked: review possible duplicate exercises before continuing.\n${unresolvedReviewNames.join(", ")}`
    );
    return;
  }

  setStatus(dryRun ? "Running dry import…" : "Importing pasted workout…");

  const existingExercises = await db.exercises.toArray();
  const existingTracks = await db.tracks.toArray();
  const resolverIndex = buildExerciseResolverIndex(existingExercises);

  const trackByDisplay = new Map<string, Track>();
  for (const t of existingTracks) {
    trackByDisplay.set(trackIntentKey(t.displayName, t.trackType), t);
  }

  const now = Date.now();
  let aliasesRemembered = 0;
  const importableExercises = parsed.exercises.filter((ex) => ex.sets.length > 0);

  const exerciseByImportedName = new Map<string, Exercise>();
  const newExercises: Exercise[] = [];
  const exercisesToUpdate: Exercise[] = [];
  for (const ex of importableExercises) {
    const selectedExistingId = selectedExistingByName[ex.exercise];
    if (selectedExistingId) {
      const selectedExercise = existingExercises.find((exercise) => exercise.id === selectedExistingId);
      if (selectedExercise) {
        if (!dryRun && rememberAliasByName[ex.exercise]) {
          const aliasResult = await appendExerciseAlias(selectedExercise.id, ex.exercise);
          if (aliasResult.added) aliasesRemembered += 1;
        }
        exerciseByImportedName.set(ex.exercise, selectedExercise);
        continue;
      }
    }

    const resolution = resolveExerciseFromIndex(
      {
        rawName: ex.exercise,
        allowAlias: true,
        followMerged: true,
        includeArchived: false,
      },
      resolverIndex
    );

    if (
      resolution.status === "exact" ||
      resolution.status === "alias" ||
      resolution.status === "merged_redirect"
    ) {
      const resolvedExercise = resolution.exercise ?? resolution.canonicalExercise;
      if (resolvedExercise) {
        const metricMode = inferExerciseMetricModeFromParsedSets(ex.sets);
        const updatedExercise = syncExerciseMetricMode(resolvedExercise, metricMode, now);
        if (updatedExercise) {
          exercisesToUpdate.push(updatedExercise);
          exerciseByImportedName.set(ex.exercise, updatedExercise);
        } else {
          exerciseByImportedName.set(ex.exercise, resolvedExercise);
        }
        continue;
      }
    }

    if (resolution.status === "ambiguous" || resolution.status === "archived_match") {
      await addAppLog({
        type: "import",
        level: "error",
        message: "Paste workout import blocked by ambiguous exercise resolution",
        detailsJson: JSON.stringify({
          programDay: parsed.programDay,
          date: parsed.date,
          exerciseName: ex.exercise,
          normalizedInput: resolution.normalizedInput,
          status: resolution.status,
          candidateIds: (resolution.candidates ?? []).map((x) => x.id),
          candidateNames: (resolution.candidates ?? []).map((x) => x.name),
          warnings: resolution.warnings,
        }),
      });

      setStatus(
        `Import blocked: ambiguous exercise match for "${ex.exercise}". Review duplicate/alias data in Exercises before importing.`
      );
      return;
    }

    const metricMode = inferExerciseMetricModeFromParsedSets(ex.sets);
    const newEx = createExerciseRecord({
      name: ex.exercise,
      metricMode,
      now,
    });

    newExercises.push(newEx);
    exerciseByImportedName.set(ex.exercise, newEx);
  }

  const newTracks: Track[] = [];
  const tracksToUpdate: Track[] = [];

  for (const ex of importableExercises) {
    const desiredTrackType = inferTrackTypeFromParsedSets(ex.exercise, ex.sets);
    const existingTrack = trackByDisplay.get(trackIntentKey(ex.exercise, desiredTrackType));

    const desiredTrackingMode = inferBetterTrackingModeFromParsedSets(
      ex.exercise,
      ex.sets,
      desiredTrackType
    );

          if (existingTrack) {
            const shouldUpgradeTrackingMode =
              existingTrack.trackingMode !== desiredTrackingMode;

            if (shouldUpgradeTrackingMode) {
              const updatedTrack: Track = {
                ...existingTrack,
                trackingMode: desiredTrackingMode,
                trackType: existingTrack.trackType,
              };

              tracksToUpdate.push(updatedTrack);
              trackByDisplay.set(trackIntentKey(updatedTrack.displayName, updatedTrack.trackType), updatedTrack);
            }

            continue;
    }

    const exercise = exerciseByImportedName.get(ex.exercise);
    if (!exercise) continue;

    const t: Track = {
      id: uuid(),
      exerciseId: exercise.id,
      displayName: ex.exercise,
      trackType: desiredTrackType,
      trackingMode: desiredTrackingMode,
      warmupSetsDefault:
        desiredTrackType === "strength" || desiredTrackType === "hypertrophy" ? 2 : 0,
      workingSetsDefault:
        desiredTrackType === "strength" || desiredTrackType === "hypertrophy"
          ? 3
          : desiredTrackType === "technique"
            ? 2
            : 1,
      repMin: desiredTrackType === "strength" ? 3 : desiredTrackType === "technique" ? 3 : 1,
      repMax:
        desiredTrackType === "strength"
          ? 6
          : desiredTrackType === "technique"
            ? 8
            : 12,
      restSecondsDefault: desiredTrackType === "strength" ? 180 : desiredTrackType === "technique" ? 90 : 60,
      weightJumpDefault:
        desiredTrackType === "strength" || desiredTrackType === "hypertrophy" ? 5 : 0,
      createdAt: now,
    };

    newTracks.push(t);
    trackByDisplay.set(trackIntentKey(t.displayName, t.trackType), t);
  }

  const importId = `paste_import_${new Date().toISOString()}`;
  const startedAt = dateTimeToMs(parsed.date, parsed.start);
  const endedAt = parsed.end
    ? dateTimeToMs(parsed.date, parsed.end)
    : startedAt + 60 * 60 * 1000;

  const sessionId = uuid();
  const createdSessionIds = [sessionId];

  const safeEndedAt =
    endedAt >= startedAt ? endedAt : startedAt + 60 * 60 * 1000;

  const sessionsToAdd: Session[] = [
    {
      id: sessionId,
      startedAt,
      endedAt: safeEndedAt,
      templateId: undefined,
      templateName: parsed.programDay,
      activityType: parsed.activityType,
      conditioningIntent: parsed.conditioningIntent,
      cardioFormat: parsed.cardioFormat,
      cardioMetrics: parsed.cardioMetrics,
      notes: parsed.sessionNotes?.trim() || undefined,
      updatedAt: safeEndedAt,
    },
  ];

  const sessionItemsToAdd: SessionItem[] = [];
  const setsToAdd: SetEntry[] = [];

  let orderIndex = 0;
  let createdAt = startedAt + 1000;

  for (const ex of importableExercises) {
    const desiredTrackType = inferTrackTypeFromParsedSets(ex.exercise, ex.sets);
    const track = trackByDisplay.get(trackIntentKey(ex.exercise, desiredTrackType));
    if (!track) continue;

    sessionItemsToAdd.push({
      id: uuid(),
      sessionId,
      orderIndex,
      trackId: track.id,
      notes: undefined,
      createdAt: startedAt + orderIndex,
    });

    orderIndex += 1;

    for (const set of ex.sets) {
      const dbSetType: "warmup" | "working" =
        set.setKind === "warmup" ? "warmup" : "working";

      const parsedHasFiniteWeight =
        set.weight !== undefined &&
        Number.isFinite(set.weight);
      const parsedHasFiniteReps =
        set.reps !== undefined &&
        Number.isFinite(set.reps);
      const parsedHasFiniteDistance =
        set.distance !== undefined &&
        Number.isFinite(set.distance);
      const persistedWeight = set.weight;
      // Preserve valid parsed weighted-rep lines even if the resolved track
      // mode is stale or mis-inferred during import.
      const shouldPersistParsedWeightedRepFields =
        persistedWeight !== undefined && parsedHasFiniteReps;

      const seconds =
        track.trackingMode === "timeSeconds" ? set.seconds : undefined;
      const distance = parsedHasFiniteDistance ? set.distance : undefined;
      const distanceUnit = distance !== undefined ? set.distanceUnit ?? "m" : undefined;

      const mergedNotes =
        [buildSetNotes(set), set.isPerSide ? "per-side" : undefined]
          .filter(Boolean)
          .join(" | ") || undefined;

      setsToAdd.push({
        id: uuid(),
        sessionId,
        trackId: track.id,
        createdAt,
        completedAt: createdAt,
        setType: dbSetType,
        weight:
          shouldPersistParsedWeightedRepFields ||
          track.trackingMode === "weightedReps"
            ? persistedWeight
            : undefined,
        reps:
          shouldPersistParsedWeightedRepFields ||
          track.trackingMode === "weightedReps" ||
          track.trackingMode === "repsOnly"
            ? set.reps
            : undefined,
        seconds,
        distance,
        distanceUnit,
        rir: set.rir,
        notes: mergedNotes,
        updatedAt: createdAt,
      });

      createdAt += 1;
    }
  }

  const summary = `Exercises +${newExercises.length}, Tracks +${newTracks.length}, TrackUpdates +${tracksToUpdate.length}, Sessions +${sessionsToAdd.length}, SessionItems +${sessionItemsToAdd.length}, Sets +${setsToAdd.length}`;

  if (dryRun) {
    await addAppLog({
      type: "import",
      level: "info",
      message: "Completed paste workout dry run",
      detailsJson: JSON.stringify({
        programDay: parsed.programDay,
        date: parsed.date,
        duplicateSessionFound: preview.duplicateSessionFound,
        duplicateSessionId: preview.duplicateSessionId,
        exercisesAdded: newExercises.length,
        tracksAdded: newTracks.length,
        trackUpdates: tracksToUpdate.length,
        sessionsAdded: sessionsToAdd.length,
        sessionItemsAdded: sessionItemsToAdd.length,
        setsAdded: setsToAdd.length,
      }),
    });

    setStatus(`Dry run ✓ Would add: ${summary}`);
    return;
  }

  if (newExercises.length) await db.exercises.bulkAdd(newExercises);
  if (exercisesToUpdate.length) await db.exercises.bulkPut(exercisesToUpdate);
  if (newTracks.length) await db.tracks.bulkAdd(newTracks);
  if (tracksToUpdate.length) await db.tracks.bulkPut(tracksToUpdate);
  if (sessionsToAdd.length) await db.sessions.bulkAdd(sessionsToAdd);
  if (sessionItemsToAdd.length) await db.sessionItems.bulkAdd(sessionItemsToAdd);
  if (setsToAdd.length) await db.sets.bulkAdd(setsToAdd);
  for (const importedSessionId of createdSessionIds) {
    const prHits = await computeAndStorePRsForSession(importedSessionId);
    await db.sessions.update(importedSessionId, { prsJson: JSON.stringify(prHits ?? []) });
  }

  const rec: LastPasteImportRecord = {
    importId,
    createdAt: Date.now(),
    sessionIds: createdSessionIds,
    summary,
  };

  saveLastImport(rec);
  setLastImport(rec);

  await addAppLog({
    type: "import",
    level: "info",
    message: "Imported pasted workout successfully",
    detailsJson: JSON.stringify({
      programDay: parsed.programDay,
      date: parsed.date,
      duplicateSessionFound: preview.duplicateSessionFound,
      duplicateSessionId: preview.duplicateSessionId,
      exercisesAdded: newExercises.length,
      tracksAdded: newTracks.length,
      trackUpdates: tracksToUpdate.length,
      sessionsAdded: sessionsToAdd.length,
      sessionItemsAdded: sessionItemsToAdd.length,
      setsAdded: setsToAdd.length,
      importId,
    }),
  });

  setStatus(
    `Imported ✓ ${summary}${
      aliasesRemembered > 0 ? `\nAliases remembered: ${aliasesRemembered}` : ""
    }\nSaved rollback handle: ${importId}`
  );
  dispatchCoachDashboardRefresh("session:add");
  return rec;
}

export type { LastPasteImportRecord };
export type { ResultTone };
export type { ResultStyle };
export { PAGE_VERSION };
export { BUILD_ID };
export { FILE_FOOTER };
export { SAMPLE_TEXT };
export { loadLastImport };
export { clearLastImport };
export { inferTrackTypeFromParsedSets };
export { formatParsedSetPreview };
