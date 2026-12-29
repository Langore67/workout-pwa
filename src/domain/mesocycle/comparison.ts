import type { MesocycleOccurrence, MesocycleWorkoutDefinition, Session, SessionItem, SetEntry } from "../../db";
import { applySessionPrescriptionAdjustments, type ResolvedTrainingPrescription } from "../trainingPrescription";

export type MesocyclePerformanceStatus = "not_yet_performed" | "completed" | "partially_completed" | "explicitly_skipped" | "substituted" | "omitted" | "optional_not_selected" | "unplanned" | "unknown_or_incomparable";
export interface PlannedPerformanceComparison {
  occurrenceId: string;
  plannedExerciseOccurrenceId: string;
  exerciseId: string;
  trackId: string;
  status: MesocyclePerformanceStatus;
  originalPrescription: ResolvedTrainingPrescription;
  adjustedTarget?: ResolvedTrainingPrescription;
  actual: Array<Pick<SetEntry, "setType" | "weight" | "reps" | "rir" | "seconds" | "distance" | "distanceUnit" | "completedAt">>;
  targetWorkingSets?: number;
  actualWorkingSets: number;
  comparisons: { repetitions?: string[]; load?: string[]; rir?: string[]; duration?: string[]; distance?: string[] };
}

export function compareMesocycleOccurrence(args: {
  occurrence: MesocycleOccurrence; definition: MesocycleWorkoutDefinition; session?: Session;
  sessionItems?: SessionItem[]; sets?: SetEntry[];
}): { mesocycleId: string; revisionId: string; weekNumber: number; date: string; workoutStatus: "not_yet_performed" | "completed" | "partially_completed"; comparisonBasis: "frozen_before_execution" | "selected_after_completion" | "unknown"; exercises: PlannedPerformanceComparison[]; unplannedOccurrences: string[] } {
  const { occurrence, definition, session } = args, items = args.sessionItems ?? [], sets = args.sets ?? [];
  const planned = occurrence.exercisePrescriptions ?? definition.exerciseOccurrences.map(item => ({ sourceExerciseOccurrenceId: item.id, ...item }));
  const ended = !!session?.endedAt;
  const exercises = planned.map(item => {
    const linked = items.find(row => row.plannedExerciseOccurrenceId === item.sourceExerciseOccurrenceId);
    const substitution = items.find(row => row.substitutesPlannedExerciseOccurrenceId === item.sourceExerciseOccurrenceId);
    const execution = linked ?? substitution;
    const legacyImportMatch = execution && session?.plannedAssociationMode === "selected_after_completion"
      && items.filter(row => row.trackId === execution.trackId).length === 1;
    const actual = execution ? sets.filter(set => (set.sessionItemId === execution.id
      || legacyImportMatch && !set.sessionItemId && set.trackId === execution.trackId) && !!set.completedAt && !set.deletedAt) : [];
    const actualWorking = actual.filter(set => set.setType === "working");
    const plannedCount = item.prescription.workingSets.status === "value" ? item.prescription.workingSets.value : undefined;
    const adjusted = execution?.prescriptionSnapshot ? applySessionPrescriptionAdjustments(execution.prescriptionSnapshot, execution.prescriptionAdjustments ?? []) : undefined;
    const skipped = !!linked?.skippedAt;
    let status: MesocyclePerformanceStatus;
    if (!ended) status = "not_yet_performed";
    else if (substitution) status = "substituted";
    else if (!linked && session?.unresolvedPlannedExerciseOccurrenceIds?.includes(item.sourceExerciseOccurrenceId)) status = "unknown_or_incomparable";
    else if (!linked && ["optional", "alternating", "trial"].includes(item.selection)) status = "optional_not_selected";
    else if (!linked) status = "omitted";
    else if (skipped && !actualWorking.length) status = "explicitly_skipped";
    else if (plannedCount === 0) status = "completed";
    else if (actualWorking.length === 0) status = "unknown_or_incomparable";
    else if (plannedCount !== undefined && actualWorking.length < plannedCount) status = "partially_completed";
    else status = "completed";
    const comparisons: PlannedPerformanceComparison["comparisons"] = {};
    const repMin = item.prescription.repMin, repMax = item.prescription.repMax;
    if (actualWorking.some(set => set.reps !== undefined)) comparisons.repetitions = actualWorking.filter(set => set.reps !== undefined).map(set => {
      const rep = set.reps!; return repMin.status !== "value" && repMax.status !== "value" ? "target_unknown" : repMin.status === "value" && rep < repMin.value ? "below_target" : repMax.status === "value" && rep > repMax.value ? "above_target" : "within_or_unbounded_target";
    });
    const load = item.prescription.startingLoad;
    if (actualWorking.some(set => set.weight !== undefined)) comparisons.load = actualWorking.filter(set => set.weight !== undefined).map(set => load.status === "value"
      ? `actual ${set.weight} lb; target ${load.value.value} ${load.value.unit}${load.value.unit === "kg" ? ` (${(load.value.value * 2.2046226218).toFixed(1)} lb equivalent)` : ""}` : "target_unknown");
    const rir = item.prescription.rirMin, rirMax = item.prescription.rirMax;
    if (actualWorking.some(set => set.rir !== undefined)) comparisons.rir = actualWorking.filter(set => set.rir !== undefined).map(set => rir.status !== "value" && rirMax.status !== "value"
      ? "target_unknown" : `actual ${set.rir}; target ${rir.status === "value" ? rir.value : "unbounded"}${rirMax.status === "value" ? `–${rirMax.value}` : "+"}`);
    const duration = item.prescription.durationSecondsMin, durationMax = item.prescription.durationSecondsMax;
    if (actual.some(set => set.seconds !== undefined)) comparisons.duration = actual.filter(set => set.seconds !== undefined).map(set => duration.status !== "value" && durationMax.status !== "value"
      ? "target_unknown" : `actual ${set.seconds}s; target ${duration.status === "value" ? duration.value : "unbounded"}${durationMax.status === "value" ? `–${durationMax.value}` : "+"}`);
    const distance = item.prescription.distanceMin, distanceMax = item.prescription.distanceMax, distanceUnit = item.prescription.distanceUnit;
    const distanceMeters = (value: number, unit: string) => unit === "m" ? value : unit === "km" ? value*1000 : unit === "mi" ? value*1609.344 : undefined;
    if (actual.some(set => set.distance !== undefined)) comparisons.distance = actual.filter(set => set.distance !== undefined).map(set => {
      if (distance.status !== "value" && distanceMax.status !== "value" || distanceUnit.status !== "value" || !set.distanceUnit) return "target or measurement unit unknown";
      if (distance.status !== "value" && distanceMax.status !== "value") return "target_unknown";
      const sameSteps = distanceUnit.value === "steps" && set.distanceUnit === "steps";
      const actualM = sameSteps ? set.distance : distanceMeters(set.distance!, set.distanceUnit), minM = distance.status === "value" ? (sameSteps ? distance.value : distanceMeters(distance.value, distanceUnit.value)) : undefined, maxM = distanceMax.status === "value" ? (sameSteps ? distanceMax.value : distanceMeters(distanceMax.value, distanceUnit.value)) : undefined;
      if (actualM === undefined || distance.status === "value" && minM === undefined || distanceMax.status === "value" && maxM === undefined) return `actual ${set.distance} ${set.distanceUnit}; target ${distance.status === "value" ? distance.value : "unbounded"}${distanceMax.status === "value" ? `–${distanceMax.value}` : "+"} ${distanceUnit.value}; incomparable units`;
      const result = minM !== undefined && actualM < minM ? "below_target" : maxM !== undefined && actualM > maxM ? "above_target" : "within_or_unbounded_target";
      return `actual ${set.distance} ${set.distanceUnit}; target ${distance.status === "value" ? distance.value : "unbounded"}${distanceMax.status === "value" ? `–${distanceMax.value}` : "+"} ${distanceUnit.value} (${result})`;
    });
    return { occurrenceId: occurrence.id, plannedExerciseOccurrenceId: item.sourceExerciseOccurrenceId, exerciseId: item.exerciseId, trackId: item.trackId,
      status, originalPrescription: structuredClone(item.prescription), ...(adjusted ? { adjustedTarget: adjusted } : {}),
      actual: actual as PlannedPerformanceComparison["actual"], targetWorkingSets: plannedCount, actualWorkingSets: actualWorking.length, comparisons };
  });
  const assignedItems = new Set(items.flatMap(item => [item.plannedExerciseOccurrenceId, item.substitutesPlannedExerciseOccurrenceId].filter((v): v is string => !!v)));
  const unplannedOccurrences = items.filter(item => !item.plannedExerciseOccurrenceId && !item.substitutesPlannedExerciseOccurrenceId).map(item => item.id);
  const allRequiredDone = exercises.every(row => row.status === "completed" || row.status === "optional_not_selected");
  const workoutStatus = !ended ? "not_yet_performed" : allRequiredDone ? "completed" : "partially_completed";
  void assignedItems;
  const comparisonBasis = session?.plannedAssociationMode === "selected_after_completion" ? "selected_after_completion"
    : session?.plannedAssociationMode === "frozen_at_start" || items.some(item => item.prescriptionSnapshot?.mesocycleRevisionId === occurrence.revisionId) ? "frozen_before_execution"
    : "unknown";
  return { mesocycleId: occurrence.mesocycleId, revisionId: occurrence.revisionId, weekNumber: occurrence.weekNumber, date: occurrence.date, workoutStatus, comparisonBasis, exercises, unplannedOccurrences };
}
