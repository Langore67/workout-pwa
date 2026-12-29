import { db, type Exercise, type Mesocycle, type MesocycleOccurrence, type MesocycleRevision, type MesocycleWorkoutDefinition, type TemplateItem, type Track } from "../../db";
import { isPrescriptionMeasurementCompatible, resolveTrainingPrescription } from "../trainingPrescription";
import { canonicalMesocycleExerciseId, mesocycleFingerprint, validateMesocycleBindings, type MesocyclePlanDocument, type RawMesocyclePrescription } from "./contract";
import { uuid } from "../../utils";

function isExplicitlyAssistedBodyweightExerciseName(name: string) {
  return /\bassisted\s+(?:(?:pull|chin)[ -]?up|dip)\b/i.test(String(name ?? "").trim());
}

const localIsoDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;

const rawToItem = (raw: RawMesocyclePrescription | undefined): Partial<TemplateItem> => {
  const source = raw ?? {}, item: Partial<TemplateItem> = {};
  const keys = ["warmupSets", "workingSets", "repMin", "repMax", "rirMin", "rirMax", "restSeconds", "startingLoad", "durationSecondsMin", "durationSecondsMax", "distanceMin", "distanceMax"] as const;
  const targets = { warmupSets: "warmupSetsOverride", workingSets: "workingSetsOverride", repMin: "repMinOverride", repMax: "repMaxOverride", rirMin: "rirMinOverride", rirMax: "rirMaxOverride", restSeconds: "restSecondsOverride", startingLoad: "startingLoadOverride", durationSecondsMin: "durationSecondsMinOverride", durationSecondsMax: "durationSecondsMaxOverride", distanceMin: "distanceMinOverride", distanceMax: "distanceMaxOverride" } as const;
  for (const key of keys) if (Object.prototype.hasOwnProperty.call(source, key)) (item as any)[targets[key]] = source[key];
  if (Object.prototype.hasOwnProperty.call(source, "startingLoadUnit")) item.startingLoadUnitOverride = source.startingLoadUnit as any;
  if (Object.prototype.hasOwnProperty.call(source, "distanceUnit")) item.distanceUnitOverride = source.distanceUnit as any;
  return item;
};
function mesocycleProvenance<T extends import("../trainingPrescription").ResolvedTrainingPrescription>(prescription: T): T {
  for (const value of Object.values(prescription)) if (value && typeof value === "object" && "source" in value && value.source === "template_override") (value as any).source = "mesocycle";
  return prescription;
}

/** Ignore only incompatible inherited catalog defaults; explicit targets still reach the shared resolver. */
function trackWithCompatibleDefaults(track: Track, mode: Exercise["metricMode"]): Track {
  const compatible = { ...track };
  const defaults: Array<[keyof Track, Parameters<typeof isPrescriptionMeasurementCompatible>[2]]> = [
    ["repMin", "repMin"], ["repMax", "repMax"], ["rirTargetMin", "rirMin"], ["rirTargetMax", "rirMax"],
    ["startingLoadDefault", "startingLoad"], ["durationSecondsMinDefault", "durationSecondsMin"],
    ["durationSecondsMaxDefault", "durationSecondsMax"], ["distanceMinDefault", "distanceMin"], ["distanceMaxDefault", "distanceMax"],
  ];
  for (const [defaultKey, prescriptionKey] of defaults) {
    if (!isPrescriptionMeasurementCompatible(track, mode, prescriptionKey)) (compatible as any)[defaultKey] = undefined;
  }
  return compatible;
}

/** Resolve defaults consistently for preview and commit while preserving explicit incompatible targets. */
function resolveMesocyclePrescription(item: Partial<TemplateItem>, track: Track, mode: Exercise["metricMode"]) {
  return mesocycleProvenance(resolveTrainingPrescription(item, trackWithCompatibleDefaults(track, mode), mode));
}

function validateRawPrescription(raw: RawMesocyclePrescription | undefined, path: string, allowNegativeStartingLoad = false) {
  const issues: string[] = [];
  if (!raw) return issues;
  for (const [key, value] of Object.entries(raw)) {
    if (!["warmupSets", "workingSets", "repMin", "repMax", "rirMin", "rirMax", "restSeconds", "startingLoad", "startingLoadUnit", "durationSecondsMin", "durationSecondsMax", "distanceMin", "distanceMax", "distanceUnit"].includes(key)) { issues.push(`${path}: unsupported prescription field ${key}.`); continue; }
    if (key.endsWith("Unit")) {
      const allowed = key === "startingLoadUnit" ? ["lb", "kg"] : ["m", "km", "mi", "steps"];
      if (value !== null && !allowed.includes(String(value))) issues.push(`${path}: ${key} has an unsupported unit.`);
    } else if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0 && !(key === "startingLoad" && allowNegativeStartingLoad))) {
      issues.push(key === "startingLoad" && typeof value === "number" && value < 0
        ? `${path}: negative starting load is allowed only for a compatible assisted bodyweight strength exercise.`
        : `${path}: ${key} must be a finite nonnegative number or null.`);
    }
    if (["warmupSets", "workingSets", "repMin", "repMax", "restSeconds", "durationSecondsMin", "durationSecondsMax"].includes(key) && typeof value === "number" && !Number.isInteger(value)) issues.push(`${path}: ${key} must be a whole number.`);
  }
  if (typeof raw.repMin === "number" && typeof raw.repMax === "number" && raw.repMin > raw.repMax) issues.push(`${path}: repMin exceeds repMax.`);
  if (typeof raw.rirMin === "number" && typeof raw.rirMax === "number" && raw.rirMin > raw.rirMax) issues.push(`${path}: rirMin exceeds rirMax.`);
  if (typeof raw.distanceMin === "number" && typeof raw.distanceMax === "number" && raw.distanceMin > raw.distanceMax) issues.push(`${path}: distanceMin exceeds distanceMax.`);
  if (typeof raw.durationSecondsMin === "number" && typeof raw.durationSecondsMax === "number" && raw.durationSecondsMin > raw.durationSecondsMax) issues.push(`${path}: durationSecondsMin exceeds durationSecondsMax.`);
  return issues;
}

type MesocycleImportResolution = {
  issues: ReturnType<typeof validateMesocycleBindings>;
  definitions: MesocycleWorkoutDefinition[];
  scheduled: Array<{ sourceOccurrenceId: string; exercisePrescriptions: MesocycleOccurrence["exercisePrescriptions"] }>;
  prescriptions: Array<{ scheduledOccurrenceId: string; exerciseOccurrenceId: string; exerciseId: string; trackId: string; prescription: ReturnType<typeof resolveMesocyclePrescription> }>;
};

function resolveItems(document: MesocyclePlanDocument, exercises: any[], tracks: any[]): MesocycleImportResolution {
  const issues = validateMesocycleBindings(document, { exercises, tracks });
  const exerciseById = new Map(exercises.map(row => [row.id, row]));
  const trackById = new Map(tracks.map(row => [row.id, row]));
  const definitions: MesocycleWorkoutDefinition[] = [];
  for (const def of document.workoutDefinitions) {
    const exerciseOccurrences: MesocycleWorkoutDefinition["exerciseOccurrences"] = [];
    for (const [index, item] of def.exerciseOccurrences.entries()) {
      const track = trackById.get(item.trackId), exercise = exerciseById.get(item.exerciseId);
      if (!track || !exercise) continue;
      const context = `Workout “${def.name}”, exercise “${exercise.name}”, track “${track.displayName}”`;
      const assistedStrength = track.trackType === "strength" && track.trackingMode === "weightedReps"
        && (exercise.metricMode ?? "reps") === "reps" && isExplicitlyAssistedBodyweightExerciseName(exercise.name);
      issues.push(...validateRawPrescription(item.prescription, context, assistedStrength).map(message => ({ severity: "error" as const, code: "prescription", path: item.id, message })));
      const prescription = resolveMesocyclePrescription(rawToItem(item.prescription), track, exercise.metricMode ?? (track.trackingMode === "timeSeconds" ? "time" : "reps"));
      for (const problem of prescription.issues) issues.push({ severity: "error", code: "measurement_mode", path: item.id, message: `${context}: ${problem}.` });
      exerciseOccurrences.push({ id: item.id, exerciseId: canonicalMesocycleExerciseId(item.exerciseId, exercises).canonicalId ?? item.exerciseId, trackId: item.trackId, orderIndex: item.orderIndex,
        ...(item.variantId ? { variantId: item.variantId } : {}), ...(item.group ? { group: item.group } : {}), ...(item.notes ? { notes: item.notes } : {}),
        selection: item.selection ?? "required", ...(item.alternateGroupId ? { alternateGroupId: item.alternateGroupId } : {}), prescription });
    }
    definitions.push({ id: uuid(), revisionId: "", sourceId: def.id, name: def.name, ...(def.templateId ? { templateId: def.templateId } : {}), selectionMode: def.selectionMode, exerciseOccurrences });
  }
  const definitionBySource = new Map(definitions.map(row => [row.sourceId, row]));
  const sourceDefinitionById = new Map(document.workoutDefinitions.map(row => [row.id, row]));
  const scheduled: MesocycleImportResolution["scheduled"] = [];
  const prescriptions: MesocycleImportResolution["prescriptions"] = [];
  for (const occurrence of document.scheduledOccurrences) {
    const definition = definitionBySource.get(occurrence.workoutDefinitionId);
    const sourceDefinition = sourceDefinitionById.get(occurrence.workoutDefinitionId);
    if (!definition || !sourceDefinition) continue;
    const exercisePrescriptions: NonNullable<MesocycleOccurrence["exercisePrescriptions"]> = [];
    for (const item of definition.exerciseOccurrences) {
      const sourceItem = sourceDefinition.exerciseOccurrences.find(row => row.id === item.id);
      if (!sourceItem) continue;
      const override = occurrence.prescriptionOverrides?.[item.id];
      let prescription = item.prescription;
      if (override) {
        const track = trackById.get(item.trackId), exercise = exerciseById.get(item.exerciseId);
        if (!track || !exercise) continue;
        const context = `Workout “${definition.name}” on ${occurrence.date}, exercise “${exercise.name}”, track “${track.displayName}”`;
        const assistedStrength = track.trackType === "strength" && track.trackingMode === "weightedReps"
          && (exercise.metricMode ?? "reps") === "reps" && isExplicitlyAssistedBodyweightExerciseName(exercise.name);
        const merged = { ...sourceItem.prescription, ...override };
        issues.push(...validateRawPrescription(merged, `${context} scheduled override`, assistedStrength).map(message => ({ severity: "error" as const, code: "prescription_override", path: item.id, message })));
        prescription = resolveMesocyclePrescription(rawToItem(merged), track, exercise.metricMode ?? (track.trackingMode === "timeSeconds" ? "time" : "reps"));
        for (const problem of prescription.issues) issues.push({ severity: "error", code: "measurement_mode", path: item.id, message: `${context} scheduled override: ${problem}.` });
      }
      exercisePrescriptions.push({ sourceExerciseOccurrenceId: item.id, ...item, prescription });
      prescriptions.push({ scheduledOccurrenceId: occurrence.id, exerciseOccurrenceId: item.id, exerciseId: item.exerciseId, trackId: item.trackId, prescription });
    }
    scheduled.push({ sourceOccurrenceId: occurrence.id, exercisePrescriptions });
  }
  return { issues, definitions, scheduled, prescriptions };
}

/** Commit a reviewed import with fresh catalog/revision checks and atomic rows. */
export async function commitMesocycleImport(document: MesocyclePlanDocument, reviewedFingerprint: string) {
  const fingerprint = await mesocycleFingerprint(document);
  if (fingerprint !== reviewedFingerprint) throw new Error("Reviewed mesocycle content changed. Prepare and confirm it again.");
  const id = uuid(), revisionId = uuid(), now = Date.now();
  let savedMesocycleId = id;
  let importedStatus: Mesocycle["status"] = "draft";
  await db.transaction("rw", [db.exercises, db.tracks, db.templates, db.mesocycles, db.mesocycleRevisions, db.mesocycleWorkoutDefinitions, db.mesocycleOccurrences], async () => {
    const [exercises, tracks, templates] = await Promise.all([db.exercises.toArray(), db.tracks.toArray(), db.templates.toArray()]);
    const resolved = resolveItems(document, exercises, tracks);
    if (resolved.issues.some(issue => issue.severity === "error")) throw new Error(resolved.issues.map(issue => issue.message).join("\n"));
    for (const def of document.workoutDefinitions) if (def.templateId && !templates.some(template => template.id === def.templateId && !template.archivedAt)) throw new Error(`Workout ${def.id} references a missing or archived template.`);
    let plan = await db.mesocycles.where("sourceId").equals(document.mesocycle.sourceId).first();
    savedMesocycleId = plan?.id ?? id;
    const previousRevisionId = plan?.currentRevisionId;
    const previousRevisions = plan ? await db.mesocycleRevisions.where("mesocycleId").equals(plan.id).toArray() : [];
    if (previousRevisions.some(row => row.contentFingerprint === fingerprint)) throw new Error("This exact mesocycle content was already imported.");
    if (previousRevisions.some(row => row.sourceRevisionId === document.mesocycle.revision.sourceRevisionId)) throw new Error("This source revision ID already exists with different content.");
    if (previousRevisions.some(row => row.revisionNumber === document.mesocycle.revision.number)) throw new Error("This revision number already exists.");
    if (previousRevisions.length && document.mesocycle.revision.number <= Math.max(...previousRevisions.map(row => row.revisionNumber))) throw new Error("This mesocycle revision is stale. Import a higher revision number.");
    const revisionNumber = Math.max(document.mesocycle.revision.number, ...previousRevisions.map(row => row.revisionNumber + 1));
    if (!plan) plan = { id, sourceId: document.mesocycle.sourceId, name: document.mesocycle.name, objective: document.mesocycle.objective,
      startDate: document.mesocycle.startDate, endDate: document.mesocycle.endDate, status: "draft", currentRevisionId: revisionId,
      createdAt: now, updatedAt: now, programmingNotes: document.mesocycle.programmingNotes,
      weeks: document.weeks.map(week => ({ ...week, type: week.type ?? "training" })) };
    else plan = { ...plan, name: document.mesocycle.name, objective: document.mesocycle.objective, startDate: document.mesocycle.startDate,
      endDate: document.mesocycle.endDate, currentRevisionId: revisionId, updatedAt: now, programmingNotes: document.mesocycle.programmingNotes,
      weeks: document.weeks.map(week => ({ ...week, type: week.type ?? "training" })) };
    if (plan.status === "active") {
      const activeOther = await db.mesocycles.where("status").equals("active").toArray();
      if (activeOther.some(other => other.id !== plan!.id && document.mesocycle.startDate <= other.endDate && document.mesocycle.endDate >= other.startDate)) throw new Error("This revision overlaps the date range of another active mesocycle. Retire or reschedule the conflicting plan first.");
    }
    const revision: MesocycleRevision = { id: revisionId, mesocycleId: plan.id, revisionNumber, sourceRevisionId: document.mesocycle.revision.sourceRevisionId,
      contentFingerprint: fingerprint, importedAt: now, sourceCreatedAt: document.mesocycle.revision.createdAt, formatVersion: 1 };
    const definitions = resolved.definitions.map(row => ({ ...row, revisionId }));
    const scheduledBySourceId = new Map(resolved.scheduled.map(row => [row.sourceOccurrenceId, row.exercisePrescriptions]));
    const occurrences: MesocycleOccurrence[] = document.scheduledOccurrences.map(source => {
      const exercisePrescriptions = scheduledBySourceId.get(source.id) ?? [];
      const definition = definitions.find(row => row.sourceId === source.workoutDefinitionId)!;
      return { id: uuid(), mesocycleId: plan!.id, revisionId, workoutDefinitionId: definition.id, sourceOccurrenceId: source.id,
        weekNumber: source.weekNumber, date: source.date, orderIndex: source.orderIndex, status: "scheduled", exercisePrescriptions, createdAt: now };
    });
    if (plan.status === "active") await db.mesocycleOccurrences.where("mesocycleId").equals(plan.id).modify(row => {
      if (row.revisionId === previousRevisionId && row.status === "scheduled" && row.date > localIsoDate(new Date())) row.status = "retired";
    });
    await db.mesocycles.put(plan);
    await db.mesocycleRevisions.add(revision);
    await db.mesocycleWorkoutDefinitions.bulkAdd(definitions);
    if (occurrences.length) await db.mesocycleOccurrences.bulkAdd(occurrences);
    importedStatus = plan.status;
  });
  return { mesocycleId: savedMesocycleId, revisionId, status: importedStatus };
}

export function previewMesocyclePrescriptions(document: MesocyclePlanDocument, exercises: any[], tracks: any[]) {
  return resolveItems(document, exercises, tracks).prescriptions.map(row => ({ ...row,
    exerciseId: canonicalMesocycleExerciseId(row.exerciseId, exercises).canonicalId ?? row.exerciseId,
  }));
}

export function validateMesocycleImport(document: MesocyclePlanDocument, exercises: any[], tracks: any[]) {
  const resolution = resolveItems(document, exercises, tracks);
  return { issues: resolution.issues, prescriptions: resolution.prescriptions };
}

export async function activateMesocycle(mesocycleId: string) {
  await db.transaction("rw", [db.mesocycles, db.mesocycleOccurrences], async () => {
    const plan = await db.mesocycles.get(mesocycleId);
    if (!plan || plan.status === "retired" || plan.status === "completed") throw new Error("Only a draft or active mesocycle can be activated.");
    const [plans, occurrences] = await Promise.all([db.mesocycles.toArray(), db.mesocycleOccurrences.toArray()]);
    const dateConflict = plans.find(other => other.id !== plan.id && other.status === "active" && plan.startDate <= other.endDate && plan.endDate >= other.startDate);
    if (dateConflict) throw new Error(`Date range overlaps active mesocycle “${dateConflict.name}”. Retire it before activation.`);
    const current = occurrences.filter(row => row.mesocycleId === plan.id && row.revisionId === plan.currentRevisionId && row.status === "scheduled");
    for (const other of plans.filter(row => row.id !== plan.id && row.status === "active")) {
      const otherDates = new Set(occurrences.filter(row => row.mesocycleId === other.id && row.revisionId === other.currentRevisionId && row.status !== "retired" && row.status !== "skipped").map(row => row.date));
      const conflict = current.find(row => otherDates.has(row.date));
      if (conflict) throw new Error(`Schedule conflict on ${conflict.date} with active mesocycle “${other.name}”. Retire that schedule or resolve the date conflict first.`);
    }
    await db.mesocycles.update(plan.id, { status: "active", updatedAt: Date.now() });
  });
}

export async function retireMesocycle(mesocycleId: string) {
  await db.transaction("rw", [db.mesocycles, db.mesocycleOccurrences], async () => {
    const plan = await db.mesocycles.get(mesocycleId);
    if (!plan) throw new Error("Mesocycle not found.");
    await db.mesocycleOccurrences.where("mesocycleId").equals(plan.id).modify(row => {
      if (row.status === "scheduled") row.status = "retired";
    });
    await db.mesocycles.update(plan.id, { status: "retired", updatedAt: Date.now() });
  });
}

/** Destructive undo is limited to an entirely unexecuted plan and its own rows. */
export async function removeUnexecutedMesocycle(mesocycleId: string) {
  await db.transaction("rw", [db.mesocycles, db.mesocycleRevisions, db.mesocycleWorkoutDefinitions, db.mesocycleOccurrences], async () => {
    const plan = await db.mesocycles.get(mesocycleId);
    if (!plan) return;
    const occurrences = await db.mesocycleOccurrences.where("mesocycleId").equals(plan.id).toArray();
    if (occurrences.some(row => row.sessionId || ["started", "completed"].includes(row.status))) throw new Error("This plan has started or completed workouts. Retire it to preserve its history.");
    const revisions = await db.mesocycleRevisions.where("mesocycleId").equals(plan.id).toArray();
    const revisionIds = new Set(revisions.map(row => row.id));
    await db.mesocycleOccurrences.where("mesocycleId").equals(plan.id).delete();
    await db.mesocycleWorkoutDefinitions.where("revisionId").anyOf([...revisionIds]).delete();
    await db.mesocycleRevisions.where("mesocycleId").equals(plan.id).delete();
    await db.mesocycles.delete(plan.id);
  });
}

export async function rescheduleMesocycleOccurrence(occurrenceId: string, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date) throw new Error("Choose a valid calendar date.");
  await db.transaction("rw", [db.mesocycles, db.mesocycleOccurrences], async () => {
    const occurrence = await db.mesocycleOccurrences.get(occurrenceId), plan = occurrence ? await db.mesocycles.get(occurrence.mesocycleId) : undefined;
    if (!occurrence || !plan || plan.status !== "active" || occurrence.status !== "scheduled" || occurrence.revisionId !== plan.currentRevisionId) throw new Error("Only a future workout in the active revision can be rescheduled.");
    const week = plan.weeks.find(row => row.startDate <= date && row.endDate >= date);
    if (!week) throw new Error("Reschedule the workout within a numbered week of this mesocycle.");
    const plans = await db.mesocycles.toArray(), rows = await db.mesocycleOccurrences.toArray();
    const activeIds = new Set(plans.filter(row => row.status === "active" && row.id !== plan.id).map(row => row.id));
    if (rows.some(row => activeIds.has(row.mesocycleId) && row.revisionId === plans.find(planRow => planRow.id === row.mesocycleId)?.currentRevisionId && row.date === date && row.status !== "retired" && row.status !== "skipped")) throw new Error("That date conflicts with another active mesocycle workout.");
    await db.mesocycleOccurrences.update(occurrence.id, { date, weekNumber: week.number });
  });
}

export async function completeMesocycle(mesocycleId: string) {
  await db.transaction("rw", [db.mesocycles, db.mesocycleOccurrences], async () => {
    const plan = await db.mesocycles.get(mesocycleId);
    if (!plan || plan.status === "retired") throw new Error("This mesocycle cannot be completed.");
    const rows = await db.mesocycleOccurrences.where("mesocycleId").equals(plan.id).toArray();
    if (rows.some(row => row.revisionId === plan.currentRevisionId && ["scheduled", "started"].includes(row.status))) throw new Error("Resolve every scheduled or started workout before completing this mesocycle.");
    await db.mesocycles.update(plan.id, { status: "completed", updatedAt: Date.now() });
  });
}
