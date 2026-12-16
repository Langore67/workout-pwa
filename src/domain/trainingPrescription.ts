import type { Exercise, TemplateItem, Track } from "../db";

export type PrescriptionSource = "template_override" | "track_default" | "session_adjustment" | "mesocycle" | "none";
export type PrescriptionField<T> =
  | { status: "value"; value: T; source: Exclude<PrescriptionSource, "none"> }
  | { status: "unknown"; source: Exclude<PrescriptionSource, "none"> }
  | { status: "unspecified"; source: "none" }
  | { status: "unsupported"; source: Exclude<PrescriptionSource, "none">; reason: string };

export type LoadUnit = "lb" | "kg";
export type DistanceUnit = "m" | "km" | "mi" | "steps";
export type PrescriptionNumberKey =
  | "warmupSets" | "workingSets" | "repMin" | "repMax" | "rirMin" | "rirMax"
  | "restSeconds" | "startingLoad" | "durationSecondsMin" | "durationSecondsMax"
  | "distanceMin" | "distanceMax";

export interface ResolvedTrainingPrescription {
  warmupSets: PrescriptionField<number>;
  workingSets: PrescriptionField<number>;
  repMin: PrescriptionField<number>;
  repMax: PrescriptionField<number>;
  rirMin: PrescriptionField<number>;
  rirMax: PrescriptionField<number>;
  restSeconds: PrescriptionField<number>;
  startingLoad: PrescriptionField<{ value: number; unit: LoadUnit }>;
  durationSecondsMin: PrescriptionField<number>;
  durationSecondsMax: PrescriptionField<number>;
  distanceMin: PrescriptionField<number>;
  distanceMax: PrescriptionField<number>;
  distanceUnit: PrescriptionField<DistanceUnit>;
  issues: string[];
}

export interface SessionPrescriptionSnapshot {
  version: 1;
  createdAt: number;
  templateId?: string;
  templateName?: string;
  templateItemId?: string;
  source: "template" | "manual_add" | "mesocycle";
  plannedOccurrenceId?: string;
  mesocycleRevisionId?: string;
  plannedExerciseOccurrenceId?: string;
  occurrenceId: string;
  trackId: string;
  sourceExerciseId: string;
  canonicalExerciseId: string | null;
  modeContext: { trackingMode: Track["trackingMode"]; trackType: Track["trackType"]; metricMode?: Exercise["metricMode"] };
  variantId?: string;
  orderIndex: number;
  group?: { id?: string; type?: "superset"; order?: number; withinGroupOrder?: number };
  notes?: string;
  prescription: ResolvedTrainingPrescription;
  behavior: {
    pendingWarmupSets: { count: number; source: "prescription" | "gym_behavior_default" };
    pendingWorkingSets: { count: number; source: "prescription" | "gym_behavior_default" };
    timerSeconds: { value: number; source: "prescription" | "gym_behavior_default" };
  };
}

export type PrescriptionAdjustmentValues = Partial<Record<PrescriptionNumberKey, number | null>> & {
  startingLoadUnit?: LoadUnit | null;
  distanceUnit?: DistanceUnit | null;
};
export interface SessionPrescriptionAdjustment {
  id: string;
  createdAt: number;
  fields: PrescriptionAdjustmentValues;
  resetFields?: Array<keyof PrescriptionAdjustmentValues>;
}

type MetricMode = Exercise["metricMode"] | undefined;
type NumberSource = { value: unknown; source: "template_override" | "track_default" };
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const unit = <T extends string>(v: unknown, values: readonly T[]): v is T => typeof v === "string" && values.includes(v as T);
const loadUnits = ["lb", "kg"] as const;
const distanceUnits = ["m", "km", "mi", "steps"] as const;

function resolveNumber(override: unknown, fallback: unknown): PrescriptionField<number> {
  const chosen: NumberSource | undefined = override !== undefined
    ? { value: override, source: "template_override" }
    : fallback !== undefined ? { value: fallback, source: "track_default" } : undefined;
  if (!chosen) return { status: "unspecified", source: "none" };
  if (chosen.value === null || !finite(chosen.value)) return { status: "unknown", source: chosen.source };
  return { status: "value", value: chosen.value, source: chosen.source };
}

function resolveUnit<T extends string>(override: unknown, fallback: unknown, values: readonly T[]): PrescriptionField<T> {
  const chosen = override !== undefined
    ? { value: override, source: "template_override" as const }
    : fallback !== undefined ? { value: fallback, source: "track_default" as const } : undefined;
  if (!chosen) return { status: "unspecified", source: "none" };
  if (chosen.value === null || !unit(chosen.value, values)) return { status: "unknown", source: chosen.source };
  return { status: "value", value: chosen.value, source: chosen.source };
}

function compatible(key: PrescriptionNumberKey, mode: MetricMode, track: Track): string | undefined {
  if (key === "repMin" || key === "repMax") return mode === "reps" ? undefined : "repetition targets require a repetitions measurement mode";
  if (key === "rirMin" || key === "rirMax") {
    return mode === "reps" && track.trackingMode === "weightedReps" && (track.trackType === "strength" || track.trackType === "hypertrophy")
      ? undefined : "RIR targets require a weighted strength or hypertrophy repetitions track";
  }
  if (key === "startingLoad") return mode !== "time" && track.trackingMode === "weightedReps"
    ? undefined : "starting load requires a weighted repetitions or distance track";
  if (key === "durationSecondsMin" || key === "durationSecondsMax") return mode === "time" || track.trackingMode === "timeSeconds"
    ? undefined : "duration targets require a time measurement mode";
  if (key === "distanceMin" || key === "distanceMax") return mode === "distance"
    ? undefined : "distance targets require a distance measurement mode";
  return undefined;
}

function withCompatibility(field: PrescriptionField<number>, reason: string | undefined): PrescriptionField<number> {
  if (!reason || field.status === "unspecified") return field;
  return { status: "unsupported", source: field.source, reason };
}

/** Normalize the repository's legacy scalar defaults/overrides into a typed, provenance-aware prescription. */
export function resolveTrainingPrescription(item: Partial<TemplateItem>, track: Track, mode: MetricMode): ResolvedTrainingPrescription {
  const fields = {
    warmupSets: resolveNumber(item.warmupSetsOverride, track.warmupSetsDefault),
    workingSets: resolveNumber(item.workingSetsOverride, track.workingSetsDefault),
    repMin: resolveNumber(item.repMinOverride, track.repMin),
    repMax: resolveNumber(item.repMaxOverride, track.repMax),
    rirMin: resolveNumber(item.rirMinOverride, track.rirTargetMin),
    rirMax: resolveNumber(item.rirMaxOverride, track.rirTargetMax),
    restSeconds: resolveNumber(item.restSecondsOverride, track.restSecondsDefault),
    startingLoadValue: resolveNumber(item.startingLoadOverride, track.startingLoadDefault),
    startingLoadUnit: resolveUnit(item.startingLoadUnitOverride, track.startingLoadUnitDefault, loadUnits),
    durationSecondsMin: resolveNumber(item.durationSecondsMinOverride, track.durationSecondsMinDefault),
    durationSecondsMax: resolveNumber(item.durationSecondsMaxOverride, track.durationSecondsMaxDefault),
    distanceMin: resolveNumber(item.distanceMinOverride, track.distanceMinDefault),
    distanceMax: resolveNumber(item.distanceMaxOverride, track.distanceMaxDefault),
    distanceUnit: resolveUnit(item.distanceUnitOverride, track.distanceUnitDefault, distanceUnits),
  };
  const issues: string[] = [];
  for (const key of ["repMin", "repMax", "rirMin", "rirMax", "startingLoadValue", "durationSecondsMin", "durationSecondsMax", "distanceMin", "distanceMax"] as const) {
    const canonicalKey = key === "startingLoadValue" ? "startingLoad" : key;
    const reason = compatible(canonicalKey, mode, track);
    const field = fields[key];
    if (reason && field.status !== "unspecified") {
      fields[key] = { status: "unsupported", source: field.source, reason };
      issues.push(`${canonicalKey}: ${reason}`);
    }
  }
  const loadField = fields.startingLoadValue.status === "value"
    ? fields.startingLoadUnit.status === "value"
      ? { status: "value" as const, source: fields.startingLoadValue.source, value: { value: fields.startingLoadValue.value, unit: fields.startingLoadUnit.value } }
      : { status: "unsupported" as const, source: fields.startingLoadValue.source, reason: "starting load requires an explicit lb or kg unit" }
    : fields.startingLoadValue;
  if (loadField.status === "unsupported") issues.push(`startingLoad: ${loadField.reason}`);
  const repMin = fields.repMin, repMax = fields.repMax;
  const rirMin = fields.rirMin, rirMax = fields.rirMax;
  const durationMin = fields.durationSecondsMin, durationMax = fields.durationSecondsMax;
  const distanceMin = fields.distanceMin, distanceMax = fields.distanceMax;
  for (const [name, low, high] of [["repetition", repMin, repMax], ["RIR", rirMin, rirMax], ["duration", durationMin, durationMax], ["distance", distanceMin, distanceMax]] as const) {
    if (low.status === "value" && high.status === "value" && low.value > high.value) issues.push(`${name} range minimum exceeds maximum`);
  }
  return {
    warmupSets: fields.warmupSets, workingSets: fields.workingSets,
    repMin: fields.repMin, repMax: fields.repMax, rirMin: fields.rirMin, rirMax: fields.rirMax,
    restSeconds: fields.restSeconds, startingLoad: loadField,
    durationSecondsMin: fields.durationSecondsMin, durationSecondsMax: fields.durationSecondsMax,
    distanceMin: fields.distanceMin, distanceMax: fields.distanceMax, distanceUnit: fields.distanceUnit,
    issues,
  };
}

export function buildSessionPrescriptionSnapshot(args: {
  item: Partial<TemplateItem>; track: Track; exercise?: Exercise; mode: MetricMode;
  occurrenceId: string; createdAt: number; templateId?: string; templateName?: string;
  source: "template" | "manual_add" | "mesocycle"; canonicalExerciseId?: string; orderIndex?: number;
  plannedOccurrenceId?: string; mesocycleRevisionId?: string; plannedExerciseOccurrenceId?: string;
}): SessionPrescriptionSnapshot {
  const { item, track } = args;
  const prescription = resolveTrainingPrescription(item, track, args.mode);
  const countValue = (field: PrescriptionField<number>) => field.status === "value" && Number.isFinite(field.value) && field.value >= 0
    ? { count: field.value, source: "prescription" as const }
    : { count: 0, source: "gym_behavior_default" as const };
  const rest = prescription.restSeconds;
  return {
    version: 1, createdAt: args.createdAt, templateId: args.templateId, templateName: args.templateName,
    templateItemId: item.id, source: args.source, occurrenceId: args.occurrenceId, trackId: track.id,
    plannedOccurrenceId: args.plannedOccurrenceId, mesocycleRevisionId: args.mesocycleRevisionId,
    plannedExerciseOccurrenceId: args.plannedExerciseOccurrenceId,
    sourceExerciseId: track.exerciseId, canonicalExerciseId: args.canonicalExerciseId ?? null,
    modeContext: { trackingMode: track.trackingMode, trackType: track.trackType, metricMode: args.mode },
    variantId: track.variantId, orderIndex: args.orderIndex ?? item.orderIndex ?? 0,
    group: item.groupId || item.groupType ? { id: item.groupId, type: item.groupType, order: item.groupOrder, withinGroupOrder: item.inGroupOrder } : undefined,
    notes: item.notes, prescription,
    behavior: {
      pendingWarmupSets: countValue(prescription.warmupSets), pendingWorkingSets: countValue(prescription.workingSets),
      timerSeconds: rest.status === "value" && rest.value >= 0 ? { value: rest.value, source: "prescription" } : { value: 120, source: "gym_behavior_default" },
    },
  };
}

/** Apply in-session edits as a separate effective view; the start-time snapshot is never mutated. */
export function applySessionPrescriptionAdjustments(
  snapshot: SessionPrescriptionSnapshot,
  adjustments: readonly SessionPrescriptionAdjustment[]
): ResolvedTrainingPrescription {
  const effective: ResolvedTrainingPrescription = structuredClone(snapshot.prescription);
  for (const adjustment of adjustments.map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.createdAt - b.row.createdAt || a.index - b.index)
    .map(entry => entry.row)) {
    for (const rawKey of adjustment.resetFields ?? []) {
      const key = String(rawKey) as keyof PrescriptionAdjustmentValues;
      if (key === "startingLoad") effective.startingLoad = structuredClone(snapshot.prescription.startingLoad);
      else if (key === "startingLoadUnit") effective.startingLoad = structuredClone(snapshot.prescription.startingLoad);
      else if (key === "distanceUnit") effective.distanceUnit = structuredClone(snapshot.prescription.distanceUnit);
      else if (key in snapshot.prescription) (effective as any)[key] = structuredClone((snapshot.prescription as any)[key]);
    }
    for (const [rawKey, value] of Object.entries(adjustment.fields)) {
      if (rawKey === "startingLoadUnit" || rawKey === "distanceUnit") continue;
      const key = rawKey as PrescriptionNumberKey;
      const prior = effective[key] as PrescriptionField<number>;
      (effective as any)[key] = value === null
        ? { status: "unknown", source: "session_adjustment" }
        : { status: "value", value, source: "session_adjustment" };
      if (prior.status === "unsupported") effective.issues.push(`${key}: prior field was unsupported; adjustment remains explicit`);
    }
    if (Object.hasOwn(adjustment.fields, "startingLoad")) {
      const value = adjustment.fields.startingLoad;
      const loadUnit = adjustment.fields.startingLoadUnit;
      (effective as any).startingLoad = value === null
        ? { status: "unknown", source: "session_adjustment" }
        : value === undefined ? snapshot.prescription.startingLoad
          : loadUnit === "lb" || loadUnit === "kg"
            ? { status: "value", value: { value, unit: loadUnit }, source: "session_adjustment" }
            : { status: "unsupported", source: "session_adjustment", reason: "starting load adjustment requires explicit lb or kg units" };
    }
    if (Object.hasOwn(adjustment.fields, "startingLoadUnit") && !Object.hasOwn(adjustment.fields, "startingLoad")) {
      const prior = effective.startingLoad;
      const loadUnit = adjustment.fields.startingLoadUnit;
      effective.startingLoad = prior.status !== "value"
        ? prior
        : loadUnit === "lb" || loadUnit === "kg"
          ? { status: "value", source: "session_adjustment", value: { value: prior.value.value, unit: loadUnit } }
          : { status: "unknown", source: "session_adjustment" };
    }
    if (Object.hasOwn(adjustment.fields, "distanceUnit")) {
      const value = adjustment.fields.distanceUnit;
      (effective as any).distanceUnit = value === null
        ? { status: "unknown", source: "session_adjustment" }
        : value === undefined ? snapshot.prescription.distanceUnit
          : unit(value, distanceUnits) ? { status: "value", value, source: "session_adjustment" }
            : { status: "unsupported", source: "session_adjustment", reason: "invalid distance unit" };
    }
  }
  return effective;
}

export function validatePrescriptionValue(key: PrescriptionNumberKey, value: number, track: Track, mode: MetricMode): string | undefined {
  if (!finite(value) || value < 0) return "Enter a finite non-negative value.";
  const modeIssue = compatible(key, mode, track);
  if (modeIssue) return modeIssue;
  if ((key === "warmupSets" || key === "workingSets" || key === "repMin" || key === "repMax") && !Number.isInteger(value)) return "This target must be a whole number.";
  if ((key === "rirMin" || key === "rirMax") && value > 6) return "RIR targets must be between 0 and 6.";
  if ((key === "durationSecondsMin" || key === "durationSecondsMax" || key === "restSeconds") && value > 14400) return "Time targets cannot exceed four hours.";
  if (key === "startingLoad" && !Number.isFinite(value)) return "Enter a valid starting-load target.";
  return undefined;
}

export function isPrescriptionMeasurementCompatible(track: Pick<Track, "trackingMode" | "trackType">, mode: MetricMode, field: PrescriptionNumberKey): boolean {
  return !compatible(field, mode, track as Track);
}
