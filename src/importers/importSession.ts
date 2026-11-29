// src/importers/importSession.ts
// BUILD_ID: 2026-05-04-IMPORT-SESSION-02

import { db, normalizeName, type MetricMode, type SetEntry, type TrackType, type TrackingMode } from "../db";
import { uuid } from "../utils";
import {
  localMiddayEpochMs,
  normalizeImportedSets as normalizeImportedSetTimestamps,
} from "../data/normalizeTimestamps";
import { findOrCreateReusableTrack } from "../lib/reusableTrackWorkflow";
import { computeAndStorePRsForSession } from "../prs";
import {
  inferSessionCardioActivityType,
  parseCardioActivityType,
  type CardioActivityType,
} from "../lib/cardio/cardioActivityType";
import { parseCardioIntent, type CardioIntent } from "../lib/cardio/cardioIntent";
import { parseCardioFormat, type CardioFormat } from "../lib/cardio/cardioFormat";
import { inspectIfWorkoutContract } from "../domain/import/ifWorkoutContract";
import { parseStructuredCardioMetrics, type CardioMetrics } from "../lib/cardio/cardioMetrics";

type ImportedMetricType = "reps" | "distance" | "duration";

type ImportedSet = Partial<SetEntry> &
  Record<string, any> & {
    exerciseName?: string;
    trackType?: TrackType;
    trackingMode?: TrackingMode;
    metricType?: ImportedMetricType;
  };

export type ParsedIfWorkout = {
  formatVersion?: 1;
  dateISO: string;
  templateName: string;
  activityType?: CardioActivityType;
  conditioningIntent?: CardioIntent;
  cardioFormat?: CardioFormat;
  cardioMetrics?: CardioMetrics;
  start?: string;
  end?: string;
  notes?: string;
  sets: ImportedSet[];
};

function parseClockMs(dateISO: string, rawTime?: string): number | undefined {
  const time = String(rawTime ?? "").trim();
  if (!time) return undefined;
  const match = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return undefined;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  const [y, m, d] = dateISO.split("-").map((x) => Number(x));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return undefined;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function resolveSessionWindow(dateISO: string, start?: string, end?: string) {
  const fallback = localMiddayEpochMs(dateISO);
  const startedAt = parseClockMs(dateISO, start) ?? fallback;
  const resolvedEnd = parseClockMs(dateISO, end);
  const endedAt = resolvedEnd && resolvedEnd >= startedAt ? resolvedEnd : startedAt;
  return { startedAt, endedAt };
}

function parseDurationSeconds(valueRaw: string, unitRaw: string): number | undefined {
  const value = Number(valueRaw);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = unitRaw.trim().toLowerCase();
  if (unit === "s" || unit === "sec" || unit === "secs" || unit === "second" || unit === "seconds") {
    return Math.round(value);
  }
  if (unit === "min" || unit === "mins" || unit === "minute" || unit === "minutes") {
    return Math.round(value * 60);
  }
  return undefined;
}

function parseClockDurationSeconds(valueRaw: string): number | undefined {
  const parts = String(valueRaw ?? "")
    .trim()
    .split(":")
    .map((part) => Number(part));
  if (parts.length !== 2 && parts.length !== 3) return undefined;
  if (parts.some((part) => !Number.isFinite(part))) return undefined;

  const [hours, minutes, seconds] = parts.length === 3 ? parts : [0, parts[0], parts[1]];
  if (hours < 0 || minutes < 0 || seconds < 0 || minutes > 59 || seconds > 59) return undefined;
  return Math.round(hours * 3600 + minutes * 60 + seconds);
}

function parseDurationTokenSeconds(valueRaw: string): number | undefined {
  const text = String(valueRaw ?? "").trim();
  if (!text) return undefined;

  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) {
    return parseClockDurationSeconds(text);
  }

  const match = text.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|min|mins|minute|minutes)$/i);
  if (!match) return undefined;
  return parseDurationSeconds(match[1], match[2]);
}

function parseDistanceMeters(valueRaw: string, unitRaw: string): number | undefined {
  const value = Number(valueRaw);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = unitRaw.trim().toLowerCase();
  if (unit === "mi" || unit === "mile" || unit === "miles") return value * 1609.344;
  if (unit === "km" || unit === "kilometer" || unit === "kilometers") return value * 1000;
  if (unit === "m" || unit === "meter" || unit === "meters") return value;
  return undefined;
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

function parseIfSetLine(line: string): ImportedSet | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const simpleDistanceMatch = trimmed.match(
    /^(conditioning|cardio)\s+(\d+(?:\.\d+)?)\s*(mi|mile|miles|km|kilometer|kilometers|m|meter|meters)(?:\s+(.*))?$/i
  );
  if (simpleDistanceMatch) {
    const distance = parseDistanceMeters(simpleDistanceMatch[2], simpleDistanceMatch[3]);
    if (distance !== undefined) {
      return {
        setType: "working",
        trackType: "conditioning",
        trackingMode: "repsOnly",
        metricType: "distance",
        weight: undefined,
        distance,
        distanceUnit: "m",
        notes: String(simpleDistanceMatch[4] ?? "").trim() || undefined,
      };
    }
  }

  const simpleDurationMatch = trimmed.match(
    /^(conditioning|cardio)\s+duration\s+(\d{1,2}:\d{2}(?::\d{2})?|\d+(?:\.\d+)?\s*(?:min|mins|minute|minutes|s|sec|secs|second|seconds))(?:\s+(.*))?$/i
  );
  if (simpleDurationMatch) {
    const seconds = parseDurationTokenSeconds(simpleDurationMatch[2]);
    if (seconds !== undefined) {
      return {
        setType: "working",
        trackType: "conditioning",
        trackingMode: "timeSeconds",
        metricType: "duration",
        weight: undefined,
        seconds,
        notes: String(simpleDurationMatch[3] ?? "").trim() || undefined,
      };
    }
  }

  const match = trimmed.match(
    /^(warmup|work|technique|mobility|corrective|diagnostic|rehab|conditioning|test)\s+(BW)x(\d+(?:\.\d+)?)(mi|mile|miles|km|kilometer|kilometers|m|meter|meters|min|mins|minute|minutes|s|sec|secs|second|seconds)(?:\s+(.*))?$/i
  );
  if (!match) return null;

  const setKind = String(match[1] ?? "").trim().toLowerCase();
  const valueRaw = String(match[3] ?? "");
  const unitRaw = String(match[4] ?? "");
  const notes = String(match[5] ?? "").trim() || undefined;

  const seconds = parseDurationSeconds(valueRaw, unitRaw);
  if (seconds !== undefined) {
    return {
      setType: setKind === "warmup" ? "warmup" : "working",
      trackType: "conditioning",
      trackingMode: "timeSeconds",
      metricType: "duration",
      weight: undefined,
      seconds,
      notes,
    };
  }

  const distance = parseDistanceMeters(valueRaw, unitRaw);
  if (distance !== undefined) {
    return {
      setType: setKind === "warmup" ? "warmup" : "working",
      trackType: "conditioning",
      trackingMode: "repsOnly",
      metricType: "distance",
      weight: undefined,
      distance,
      distanceUnit: "m",
      notes,
    };
  }

  return null;
}

export function parseIfJournalText(text: string): ParsedIfWorkout {
  const contract = inspectIfWorkoutContract(text);
  const structuredCardio = parseStructuredCardioMetrics(text);
  const lines = String(text ?? "").replace(/\r/g, "").split("\n");
  let templateName = "";
  let explicitActivityType: CardioActivityType | undefined;
  let conditioningIntent: CardioIntent | undefined;
  let cardioFormat: CardioFormat | undefined;
  let dateISO = "";
  let start = "";
  let end = "";
  let notes = "";
  let inNotesBlock = false;
  let currentExercise = "";
  const sets: ImportedSet[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;
    if (structuredCardio.recognizedLines.has(i)) continue;
    if (/^IF Workout$/i.test(line) || /^Format Version\s*:/i.test(line)) continue;

    if (inNotesBlock) {
      const isMetaLine =
        /^session\s*:/i.test(line) ||
        /^activity\s+type\s*:/i.test(line) ||
        /^intent\s*:/i.test(line) ||
        /^cardio\s+format\s*:/i.test(line) ||
        /^date\s*:/i.test(line) ||
        /^start\s*:/i.test(line) ||
        /^end\s*:/i.test(line);
      if (isMetaLine) {
        inNotesBlock = false;
        i -= 1;
        continue;
      }
      const maybeSet = parseIfSetLine(line);
      if (maybeSet || /^exercises?\s*:?\s*$/i.test(line)) {
        inNotesBlock = false;
        i -= 1;
        continue;
      }
      if (currentExercise && !maybeSet) {
        inNotesBlock = false;
        i -= 1;
        continue;
      }
      notes = notes ? `${notes}\n${raw}` : raw;
      continue;
    }

    const sessionMatch = line.match(/^session\s*:\s*(.+)$/i);
    if (sessionMatch) {
      templateName = sessionMatch[1].trim();
      currentExercise = "";
      continue;
    }

    const dateMatch = line.match(/^date\s*:\s*(\d{4}-\d{2}-\d{2})$/i);
    if (dateMatch) {
      dateISO = dateMatch[1].trim();
      currentExercise = "";
      continue;
    }

    const activityTypeMatch = line.match(/^activity\s+type\s*:\s*(.+)$/i);
    if (activityTypeMatch) {
      explicitActivityType = parseCardioActivityType(activityTypeMatch[1]);
      currentExercise = "";
      continue;
    }

    const intentMatch = line.match(/^intent\s*:\s*(.+)$/i);
    if (intentMatch) {
      conditioningIntent = parseCardioIntent(intentMatch[1]);
      currentExercise = "";
      continue;
    }

    const cardioFormatMatch = line.match(/^cardio\s+format\s*:\s*(.+)$/i);
    if (cardioFormatMatch) {
      cardioFormat = parseCardioFormat(cardioFormatMatch[1]);
      currentExercise = "";
      continue;
    }

    const startMatch = line.match(/^start\s*:\s*(.*)$/i);
    if (startMatch) {
      start = startMatch[1].trim();
      currentExercise = "";
      continue;
    }

    const endMatch = line.match(/^end\s*:\s*(.*)$/i);
    if (endMatch) {
      end = endMatch[1].trim();
      currentExercise = "";
      continue;
    }

    const notesInlineMatch = line.match(/^(?:session\s+notes|notes?)\s*:\s*(.*)$/i);
    if (notesInlineMatch) {
      notes = notesInlineMatch[1].trim();
      if (!notes) inNotesBlock = true;
      currentExercise = "";
      continue;
    }

    if (/^exercises?\s*:?\s*$/i.test(line)) {
      currentExercise = "";
      continue;
    }

    const cardioMetadata = parseCardioMetadataLine(line);
    if (cardioMetadata) {
      notes = notes ? `${notes}\n${cardioMetadata}` : cardioMetadata;
      continue;
    }

    const parsedSet = parseIfSetLine(line);
    if (parsedSet) {
      if (!currentExercise) throw new Error(`Set line appeared before an exercise name: ${line}`);
      sets.push({
        ...parsedSet,
        exerciseName: currentExercise,
      });
      continue;
    }

    currentExercise = line;
  }

  if (!dateISO) throw new Error("IF import requires Date: YYYY-MM-DD");
  if (!templateName) templateName = "Imported Session";
  const conditioningExerciseName = sets.find((set) => set.trackType === "conditioning")?.exerciseName;
  const activityType =
    explicitActivityType ??
    inferSessionCardioActivityType({
      sessionName: templateName,
      conditioningExerciseName,
      hasStrengthWork: sets.some((set) => ["strength", "hypertrophy", "technique"].includes(String(set.trackType))),
    });

  return {
    formatVersion: contract.formatVersion,
    dateISO,
    templateName,
    activityType,
    conditioningIntent,
    cardioFormat,
    cardioMetrics: structuredCardio.metrics,
    start: start || undefined,
    end: end || undefined,
    notes: notes.trim() || undefined,
    sets,
  };
}

async function findOrCreateExerciseId(exerciseName: string, metricType?: ImportedMetricType): Promise<string> {
  const name = String(exerciseName ?? "").trim();
  if (!name) throw new Error("Exercise name is required.");
  const normalized = normalizeName(name);
  const now = Date.now();

  const existing = await db.exercises.where("normalizedName").equals(normalized).first();
  if (existing?.id) {
    const metricMode = metricType === "distance" ? "distance" : metricType === "duration" ? "time" : undefined;
    if (metricMode && (existing as any).metricMode !== metricMode) {
      await db.exercises.update(existing.id, { metricMode, updatedAt: now } as any);
    }
    return existing.id;
  }

  const exerciseId = uuid();
  const metricMode: MetricMode = metricType === "distance" ? "distance" : metricType === "duration" ? "time" : "reps";

  await db.exercises.add({
    id: exerciseId,
    name,
    normalizedName: normalized,
    equipmentTags: [],
    metricMode,
    createdAt: now,
    updatedAt: now,
  } as any);

  return exerciseId;
}

async function resolveTrackIdForImportedSet(set: ImportedSet): Promise<string> {
  if (set.trackId) return String(set.trackId);

  const exerciseName = String(set.exerciseName ?? "").trim();
  if (!exerciseName) throw new Error("Imported set is missing exerciseName/trackId.");

  const trackType = (set.trackType ?? "strength") as TrackType;
  const trackingMode =
    set.trackingMode ??
    (set.metricType === "duration"
      ? "timeSeconds"
      : trackType === "conditioning"
        ? "repsOnly"
        : "weightedReps");

  const exerciseId = await findOrCreateExerciseId(exerciseName, set.metricType);
  return findOrCreateReusableTrack({
    exerciseId,
    desiredDisplayName: exerciseName,
    trackType,
    trackingMode,
    preferExactDisplayName: true,
    normalizeDisplayName: normalizeName,
  });
}

async function buildNormalizedImportSets(rawSets: ImportedSet[], startedAt: number) {
  const orderedTrackIds: string[] = [];
  const seenTrackIds = new Set<string>();
  let createdAt = startedAt + 1000;

  const resolved = [];
  for (const rawSet of rawSets) {
    const trackId = await resolveTrackIdForImportedSet(rawSet);
    if (!seenTrackIds.has(trackId)) {
      seenTrackIds.add(trackId);
      orderedTrackIds.push(trackId);
    }

    resolved.push({
      ...rawSet,
      trackId,
      createdAt: rawSet.createdAt ?? createdAt,
      completedAt: rawSet.completedAt ?? createdAt,
      updatedAt: rawSet.updatedAt ?? createdAt,
    });
    createdAt += 1000;
  }

  const { sets: normalized, stats } = normalizeImportedSetTimestamps(resolved as ImportedSet[], {
    startedAt,
  });

  return { normalized, stats, orderedTrackIds };
}

export async function importSessionFromJournal(
  args:
    | {
        text: string;
      }
    | {
        dateISO: string;
        templateId?: string;
        templateName?: string;
        activityType?: CardioActivityType;
        conditioningIntent?: CardioIntent;
        cardioFormat?: CardioFormat;
        cardioMetrics?: CardioMetrics;
        start?: string;
        end?: string;
        notes?: string;
        sets: ImportedSet[];
      }
) {
  // The legacy object API must not bypass the inactive V2 text capability gate
  // or bulk-write new intent metadata without its validated repository/snapshots.
  if (!('text' in args) && (
    ('formatVersion' in args && args.formatVersion !== undefined && args.formatVersion !== 1)
    || ('trainingIntent' in args && args.trainingIntent !== undefined)
    || args.sets.some(set => set.trainingIntent !== undefined)
  )) throw new Error('Structured technique intent / Format Version 2 is unsupported by the legacy journal importer.');
  const parsed = "text" in args
    ? parseIfJournalText(args.text)
    : {
        dateISO: args.dateISO,
        templateId: args.templateId,
        templateName: args.templateName,
        activityType:
          args.activityType ??
          inferSessionCardioActivityType({
            sessionName: args.templateName,
            conditioningExerciseName: args.sets.find((set) => set.trackType === "conditioning")?.exerciseName,
            hasStrengthWork: args.sets.some((set) =>
              ["strength", "hypertrophy", "technique"].includes(String(set.trackType))
            ),
          }),
        conditioningIntent: args.conditioningIntent,
        cardioFormat: args.cardioFormat,
        cardioMetrics: args.cardioMetrics,
        start: args.start,
        end: args.end,
        notes: args.notes,
        sets: args.sets,
      };

  const { startedAt, endedAt } = resolveSessionWindow(parsed.dateISO, parsed.start, parsed.end);
  const sessionId = uuid();

  const { normalized, stats, orderedTrackIds } = await buildNormalizedImportSets(parsed.sets as ImportedSet[], startedAt);

  const toInsert = normalized.map((s) => ({
    ...s,
    id: s.id ?? uuid(),
    sessionId,
  }));

  const sessionItems = orderedTrackIds.map((trackId, index) => ({
    id: uuid(),
    sessionId,
    trackId,
    orderIndex: index,
    createdAt: startedAt + index,
  }));

  await db.transaction("rw", db.sessions, db.sets, db.sessionItems, async () => {
    await db.sessions.add({
      id: sessionId,
      templateId: "templateId" in parsed ? parsed.templateId : undefined,
      templateName: parsed.templateName,
      activityType: parsed.activityType,
      conditioningIntent: parsed.conditioningIntent,
      cardioFormat: parsed.cardioFormat,
      cardioMetrics: parsed.cardioMetrics,
      startedAt,
      endedAt,
      notes: parsed.notes?.trim() || undefined,
      updatedAt: endedAt,
    } as any);

    if (sessionItems.length) {
      await db.sessionItems.bulkAdd(sessionItems as any);
    }

    await db.sets.bulkAdd(toInsert as any);
  });

  const prHits = await computeAndStorePRsForSession(sessionId);
  await db.sessions.update(sessionId, { prsJson: JSON.stringify(prHits ?? []) });

  return {
    sessionId,
    startedAt,
    endedAt,
    stats: {
      scanned: stats.scannedSets,
      fixedCreatedAt: stats.fixedCreatedAt,
      fixedCompletedAt: stats.fixedCompletedAt,
      fixedNegativeCreatedAt: stats.fixedNegativeCreatedAt,
    },
  };
}
