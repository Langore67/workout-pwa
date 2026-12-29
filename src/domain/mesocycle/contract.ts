import type { Exercise, Track } from "../../db";
import type { ResolvedTrainingPrescription } from "../trainingPrescription";
import { buildExerciseResolverIndex, resolveExerciseFromIndex } from "../exercises/exerciseResolver";

export const MESOCYCLE_FORMAT = "ironforge.mesocycle" as const;
export const mesocycleFormattingInstructions = `Generate one JSON document using the IronForge mesocycle interchange contract. Top-level fields: {format:"ironforge.mesocycle",version:1,mesocycle,weeks,workoutDefinitions,scheduledOccurrences}. The mesocycle object uses {sourceId,name,objective?,startDate,endDate,programmingNotes?:string[],revision:{sourceRevisionId,number,createdAt?}}. Each week uses {number,startDate,endDate,type?:"training"|"recovery",notes?:string[]}; notes are arrays of strings. Each workout definition uses {id,name,templateId?,selectionMode:"all"|"choose_one",exerciseOccurrences:[...]}. Each exercise occurrence uses {id,exerciseId OR exerciseName,trackId,orderIndex,variantId?,group?,selection?:"required"|"optional"|"alternating"|"trial",alternateGroupId?,notes?:string,prescription?}; exercise notes are one descriptive string. Each scheduled occurrence uses {id,workoutDefinitionId,weekNumber,date,orderIndex,prescriptionOverrides?:{[exerciseOccurrenceId]:prescription}}. Number weeks consecutively from 1; each week spans seven days, and inclusive dates cover the full mesocycle without gaps or overlaps. Assign each scheduled occurrence to a week and an explicit date. Use stable IDs and exact existing canonical exercise and compatible track IDs from the supplied catalog when available. If an ID is unavailable, use the exact catalog exercise name or alias with exerciseName plus a track ID; unresolved or ambiguous names require explicit selection in Import Activity. Never invent catalog IDs or duplicate exercises. Omit an unavailable prescription field to inherit its compatible track default; use null only when the value is explicitly unknown. Supported prescription keys: warmupSets, workingSets, repMin, repMax, rirMin, rirMax, restSeconds, startingLoad, startingLoadUnit (lb|kg), durationSecondsMin, durationSecondsMax, distanceMin, distanceMax, distanceUnit (m|km|mi|steps). Keep coaching notes descriptive, not executable. Use selectionMode choose_one for an explicit workout choice; mark optional, alternating (with alternateGroupId), and trial exercise occurrences explicitly. Mark recovery weeks with type recovery. Represent weekly prescription changes in the scheduled occurrence's prescriptionOverrides keyed by stable exercise occurrence ID. Do not encode schedules or targets as ambiguous prose. Return only the JSON document.`;
export type RawMesocyclePrescription = Partial<Record<
  | "warmupSets" | "workingSets" | "repMin" | "repMax" | "rirMin" | "rirMax"
  | "restSeconds" | "startingLoad" | "startingLoadUnit" | "durationSecondsMin"
  | "durationSecondsMax" | "distanceMin" | "distanceMax" | "distanceUnit",
  number | string | null
>>;
export interface MesocyclePlanDocument {
  format: typeof MESOCYCLE_FORMAT;
  version: 1;
  mesocycle: { sourceId: string; name: string; objective?: string; startDate: string; endDate: string; programmingNotes?: string[]; revision: { sourceRevisionId: string; number: number; createdAt?: string } };
  weeks: Array<{ number: number; startDate: string; endDate: string; type?: "training" | "recovery"; notes?: string[] }>;
  workoutDefinitions: Array<{ id: string; name: string; templateId?: string; selectionMode: "all" | "choose_one"; exerciseOccurrences: Array<{ id: string; exerciseId: string; exerciseName?: string; trackId: string; orderIndex: number; variantId?: string; group?: { id?: string; type?: "superset"; order?: number; withinGroupOrder?: number }; selection?: "required" | "optional" | "alternating" | "trial"; alternateGroupId?: string; notes?: string; prescription?: RawMesocyclePrescription }> }>;
  scheduledOccurrences: Array<{ id: string; workoutDefinitionId: string; weekNumber: number; date: string; orderIndex: number; prescriptionOverrides?: Record<string, RawMesocyclePrescription> }>;
}
export type MesocycleIssue = { severity: "error" | "warning"; code: string; message: string; path?: string; candidates?: Array<{ id: string; name: string }> };
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const isoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const nextDate = (v: string) => new Date(Date.parse(`${v}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const weekEnd = (v: string) => new Date(Date.parse(`${v}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);
const text = (v: unknown, max = 200) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const identifier = (v: unknown): v is string => text(v, 160) && /^[\p{L}\p{N}._:-]+$/u.test(String(v));
const positiveInt = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0;

/** A single strict versioned JSON contract; unknown executable fields are rejected. */
export function validateMesocycleDocument(input: unknown): { document?: MesocyclePlanDocument; issues: MesocycleIssue[] } {
  const issues: MesocycleIssue[] = [];
  const error = (code: string, message: string, path?: string) => issues.push({ severity: "error", code, message, ...(path ? { path } : {}) });
  const fields = (row: Record<string, any>, allowed: string[], path: string) => { for (const key of Object.keys(row)) if (!allowed.includes(key)) error("unsupported_field", `Unsupported field “${key}”; keep executable programming data structured.`, `${path}.${key}`); };
  if (!record(input) || input.format !== MESOCYCLE_FORMAT || input.version !== 1) {
    error("format", `Expected ${MESOCYCLE_FORMAT} version 1.`); return { issues };
  }
  fields(input, ["format", "version", "mesocycle", "weeks", "workoutDefinitions", "scheduledOccurrences"], "$");
  const m = input.mesocycle;
  if (!record(m) || !identifier(m.sourceId) || !text(m.name) || !isoDate(m.startDate) || !isoDate(m.endDate) || !record(m.revision) || !identifier(m.revision.sourceRevisionId) || !positiveInt(m.revision.number)) error("mesocycle", "Mesocycle identity, name, dates and revision metadata must be explicit.", "mesocycle");
  if (!Array.isArray(input.weeks) || input.weeks.length < 1) error("weeks", "Provide at least one numbered week.", "weeks");
  if (record(m)) { fields(m, ["sourceId", "name", "objective", "startDate", "endDate", "programmingNotes", "revision"], "mesocycle"); if (record(m.revision)) fields(m.revision, ["sourceRevisionId", "number", "createdAt"], "mesocycle.revision"); }
  const weeks = Array.isArray(input.weeks) ? input.weeks : [];
  const seenWeeks = new Set<number>();
  for (const [i, week] of weeks.entries()) {
    if (record(week)) { fields(week, ["number", "startDate", "endDate", "type", "notes"], `weeks[${i}]`); if (week.type !== undefined && !["training", "recovery"].includes(week.type)) error("week_type", "Week type must be training or recovery.", `weeks[${i}].type`); if (week.notes !== undefined && (!Array.isArray(week.notes) || week.notes.some((note: unknown) => typeof note !== "string"))) error("week_notes", "Week notes must be a list of strings.", `weeks[${i}].notes`); }
    if (!record(week) || !positiveInt(week.number) || seenWeeks.has(week.number) || !isoDate(week.startDate) || !isoDate(week.endDate) || week.endDate < week.startDate) error("week", "Each week needs a unique positive number and valid inclusive dates.", `weeks[${i}]`);
    else seenWeeks.add(week.number);
  }
  const sortedWeeks = weeks.filter(record).slice().sort((a, b) => a.number - b.number);
  if (sortedWeeks.length) {
    if (sortedWeeks[0].number !== 1 || sortedWeeks[0].startDate !== m?.startDate || sortedWeeks.at(-1)?.endDate !== m?.endDate) error("calendar_bounds", "Week 1 and the final week must match the mesocycle start and end dates.", "weeks");
    for (let i = 0; i < sortedWeeks.length; i++) {
      if (sortedWeeks[i].number !== i + 1 || (i > 0 && sortedWeeks[i].startDate !== nextDate(sortedWeeks[i - 1].endDate))) error("calendar_contiguous", "Weeks must be numbered consecutively and cover the calendar without gaps or overlaps.", `weeks[${i}]`);
      if (sortedWeeks[i].endDate !== weekEnd(sortedWeeks[i].startDate)) error("week_length", "Each numbered training week must span seven calendar days.", `weeks[${i}]`);
    }
  }
  if (!Array.isArray(input.workoutDefinitions) || !input.workoutDefinitions.length) error("definitions", "Provide at least one reusable workout definition.", "workoutDefinitions");
  const definitions = Array.isArray(input.workoutDefinitions) ? input.workoutDefinitions : [];
  const definitionIds = new Set<string>(), exerciseIds = new Set<string>();
  for (const [i, def] of definitions.entries()) {
    if (record(def)) fields(def, ["id", "name", "templateId", "selectionMode", "exerciseOccurrences"], `workoutDefinitions[${i}]`);
    if (!record(def) || !identifier(def.id) || definitionIds.has(def.id) || !text(def.name) || !["all", "choose_one"].includes(def.selectionMode) || !Array.isArray(def.exerciseOccurrences)) { error("definition", "Workout definition needs stable identity, name, selection semantics and exercise occurrences.", `workoutDefinitions[${i}]`); continue; }
    definitionIds.add(def.id);
    if (def.selectionMode === "choose_one" && (def.exerciseOccurrences.length < 2 || def.exerciseOccurrences.some(item => item?.selection === "required"))) error("selection_semantics", "Choose-one workouts need at least two explicitly selectable alternatives and no required occurrence.", `workoutDefinitions[${i}]`);
    for (const [j, item] of def.exerciseOccurrences.entries()) {
      if (record(item)) { fields(item, ["id", "exerciseId", "exerciseName", "trackId", "orderIndex", "variantId", "group", "selection", "alternateGroupId", "notes", "prescription"], `workoutDefinitions[${i}].exerciseOccurrences[${j}]`); if (item.group && record(item.group)) fields(item.group, ["id", "type", "order", "withinGroupOrder"], `workoutDefinitions[${i}].exerciseOccurrences[${j}].group`); if (item.selection !== undefined && !["required", "optional", "alternating", "trial"].includes(item.selection)) error("selection", "Unknown exercise selection rule.", `workoutDefinitions[${i}].exerciseOccurrences[${j}].selection`); if (item.selection === "alternating" && !identifier(item.alternateGroupId)) error("alternating_group", "Alternating exercises need an alternateGroupId.", `workoutDefinitions[${i}].exerciseOccurrences[${j}]`); }
      if (!record(item) || !identifier(item.id) || exerciseIds.has(item.id) || !(identifier(item.exerciseId) || text(item.exerciseName, 200)) || !identifier(item.trackId) || !Number.isSafeInteger(item.orderIndex) || item.orderIndex < 0) error("exercise_occurrence", "Every exercise occurrence needs stable identity, an exercise ID or name/alias reference, a track ID, and a nonnegative order.", `workoutDefinitions[${i}].exerciseOccurrences[${j}]`);
      if (item?.exerciseId && item?.exerciseName) error("exercise_reference", "Provide either the canonical exercise ID or a name/alias reference, not both.", `workoutDefinitions[${i}].exerciseOccurrences[${j}]`);
      else exerciseIds.add(item.id);
      if (item?.notes !== undefined && typeof item.notes !== "string") error("notes", "Coaching notes must be text and remain non-executable.", `workoutDefinitions[${i}].exerciseOccurrences[${j}].notes`);
      if (item?.prescription && (!record(item.prescription) || Object.values(item.prescription).some(v => v !== null && typeof v !== "number" && typeof v !== "string"))) error("prescription", "Prescription values must be numeric, explicit units, or null for unknown.", `workoutDefinitions[${i}].exerciseOccurrences[${j}].prescription`);
      if (record(item?.prescription)) fields(item.prescription, ["warmupSets", "workingSets", "repMin", "repMax", "rirMin", "rirMax", "restSeconds", "startingLoad", "startingLoadUnit", "durationSecondsMin", "durationSecondsMax", "distanceMin", "distanceMax", "distanceUnit"], `workoutDefinitions[${i}].exerciseOccurrences[${j}].prescription`);
    }
  }
  if (!Array.isArray(input.scheduledOccurrences)) error("schedule", "scheduledOccurrences must be an explicit array.", "scheduledOccurrences");
  const occurrences = Array.isArray(input.scheduledOccurrences) ? input.scheduledOccurrences : [];
  const occurrenceIds = new Set<string>();
  for (const [i, occurrence] of occurrences.entries()) {
    if (record(occurrence)) { fields(occurrence, ["id", "workoutDefinitionId", "weekNumber", "date", "orderIndex", "prescriptionOverrides"], `scheduledOccurrences[${i}]`); if (occurrence.prescriptionOverrides !== undefined && !record(occurrence.prescriptionOverrides)) error("overrides", "Week-specific prescriptionOverrides must be an object keyed by exercise occurrence identity.", `scheduledOccurrences[${i}].prescriptionOverrides`); }
    const week = record(occurrence) ? weeks.find(row => row?.number === occurrence.weekNumber) : undefined;
    if (!record(occurrence) || !identifier(occurrence.id) || occurrenceIds.has(occurrence.id) || !definitionIds.has(occurrence.workoutDefinitionId) || !positiveInt(occurrence.weekNumber) || !isoDate(occurrence.date) || !Number.isSafeInteger(occurrence.orderIndex) || occurrence.orderIndex < 0 || !week || occurrence.date < week.startDate || occurrence.date > week.endDate) error("scheduled_occurrence", "Scheduled workouts need unique IDs, a known definition, valid week/date assignment and order.", `scheduledOccurrences[${i}]`);
    else occurrenceIds.add(occurrence.id);
    for (const [itemId, prescription] of Object.entries(occurrence?.prescriptionOverrides ?? {})) { if (!exerciseIds.has(itemId)) error("override_identity", `Week-specific override references unknown exercise occurrence ${itemId}.`, `scheduledOccurrences[${i}].prescriptionOverrides`); if (!record(prescription)) error("overrides", "Each week-specific override must be a structured prescription object.", `scheduledOccurrences[${i}].prescriptionOverrides.${itemId}`); else fields(prescription, ["warmupSets", "workingSets", "repMin", "repMax", "rirMin", "rirMax", "restSeconds", "startingLoad", "startingLoadUnit", "durationSecondsMin", "durationSecondsMax", "distanceMin", "distanceMax", "distanceUnit"], `scheduledOccurrences[${i}].prescriptionOverrides.${itemId}`); }
  }
  if (issues.some(row => row.severity === "error")) return { issues };
  return { document: input as MesocyclePlanDocument, issues };
}

export function canonicalMesocycleJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalMesocycleJson).join(",")}]`;
  if (record(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalMesocycleJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
export async function mesocycleFingerprint(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalMesocycleJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export interface MesocycleCatalog { exercises: Exercise[]; tracks: Track[] }
/** Resolve unique aliases/redirects from the existing catalog; ambiguous matches require an explicit choice. */
export function resolveMesocycleExerciseReferences(document: MesocyclePlanDocument, catalog: MesocycleCatalog, choices: Record<string, string> = {}) {
  const normalized = structuredClone(document), issues: MesocycleIssue[] = [], index = buildExerciseResolverIndex(catalog.exercises);
  for (const definition of normalized.workoutDefinitions) for (const item of definition.exerciseOccurrences) {
    if (item.exerciseId) continue;
    const resolution = resolveExerciseFromIndex({ rawName: item.exerciseName ?? "", allowAlias: true, followMerged: true }, index);
    const candidates = resolution.candidates ?? [], choice = choices[item.id];
    const selected = choice ? candidates.find(row => row.id === choice) : undefined;
    const match = selected ?? resolution.canonicalExercise ?? resolution.exercise;
    if (match && ["exact", "alias", "merged_redirect", "ambiguous"].includes(resolution.status)) {
      const canonical = canonicalMesocycleExerciseId(match.id, catalog.exercises);
      if (canonical.canonicalId) { item.exerciseId = canonical.canonicalId; delete item.exerciseName; continue; }
    }
    issues.push({ severity: "error", code: resolution.status === "ambiguous" ? "ambiguous_exercise" : "unresolved_exercise", path: item.id,
      message: resolution.status === "ambiguous" ? `Exercise reference “${item.exerciseName}” matches multiple canonical exercises. Choose one explicitly.` : `Exercise reference “${item.exerciseName}” did not resolve to an active canonical identity.`,
      ...(resolution.status === "ambiguous" ? { candidates: candidates.map(row => ({ id: row.id, name: row.name })) } : {}) });
  }
  return { document: normalized, issues };
}
export function canonicalMesocycleExerciseId(requestedId: string, rows: Exercise[]): { canonicalId?: string; reason?: string } {
  const byId = new Map(rows.map(row => [row.id, row]));
  let current = byId.get(requestedId);
  if (!current || current.archivedAt) return { reason: "missing_or_archived" };
  const seen = new Set<string>();
  while (current.mergedIntoExerciseId) {
    if (seen.has(current.id)) return { reason: "redirect_cycle" };
    seen.add(current.id);
    const next = byId.get(current.mergedIntoExerciseId);
    if (!next || next.archivedAt && !next.mergedIntoExerciseId) return { reason: "broken_redirect" };
    current = next;
  }
  return { canonicalId: current.id };
}
export function validateMesocycleBindings(document: MesocyclePlanDocument, catalog: MesocycleCatalog): MesocycleIssue[] {
  const issues: MesocycleIssue[] = [];
  const exercises = new Map(catalog.exercises.map(row => [row.id, row]));
  const tracks = new Map(catalog.tracks.map(row => [row.id, row]));
  for (const def of document.workoutDefinitions) for (const item of def.exerciseOccurrences) {
    const exercise = exercises.get(item.exerciseId), track = tracks.get(item.trackId), resolvedExercise = canonicalMesocycleExerciseId(item.exerciseId, catalog.exercises);
    const exerciseName = exercise?.name ?? item.exerciseName ?? "selected exercise";
    if (!exercise || !resolvedExercise.canonicalId) issues.push({ severity: "error", code: "unresolved_exercise", path: item.id, message: `Exercise “${exerciseName}” does not resolve to an active canonical identity.` });
    if (!track) issues.push({ severity: "error", code: "unresolved_track", path: item.id, message: `No catalog track was found for exercise “${exerciseName}”. Review the selected track in the catalog.` });
    else if (canonicalMesocycleExerciseId(track.exerciseId, catalog.exercises).canonicalId !== resolvedExercise.canonicalId) issues.push({ severity: "error", code: "incompatible_track", path: item.id, message: `Track “${track.displayName}” does not belong to exercise “${exerciseName}”. Select a compatible track.` });
    if (item.variantId && (!catalog.exercises.some(row => row.id === item.exerciseId) || !track || track.variantId !== item.variantId)) issues.push({ severity: "error", code: "variant_mismatch", path: item.id, message: `Variant “${item.variantId}” does not match the selected track for “${exerciseName}”.` });
  }
  return issues;
}

export function summarizePrescription(value: ResolvedTrainingPrescription): string {
  const field = (key: keyof ResolvedTrainingPrescription) => {
    const row = value[key] as any;
    if (!row || row.status === "unspecified") return `${String(key)}: unspecified`;
    if (row.status === "unknown" || row.status === "unsupported") return `${String(key)}: ${row.status}${row.source ? ` (${row.source})` : ""}`;
    return `${String(key)}: ${typeof row.value === "object" ? `${row.value.value} ${row.value.unit}` : row.value} (${row.source})`;
  };
  return ["warmupSets", "workingSets", "repMin", "repMax", "rirMin", "rirMax", "restSeconds", "startingLoad", "durationSecondsMin", "durationSecondsMax", "distanceMin", "distanceMax"].map(key => field(key as keyof ResolvedTrainingPrescription)).join(" · ");
}
