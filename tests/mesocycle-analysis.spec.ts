import { expect, test } from "@playwright/test";
import { compareMesocycleOccurrence } from "../src/domain/mesocycle/comparison";
import { buildSessionPrescriptionSnapshot, resolveTrainingPrescription } from "../src/domain/trainingPrescription";

const track: any = { id: "track-a", exerciseId: "exercise-a", trackType: "strength", trackingMode: "weightedReps", warmupSetsDefault: 1, workingSetsDefault: 2, repMin: 8, repMax: 10, restSecondsDefault: 90, weightJumpDefault: 0, createdAt: 1 };
const exercise: any = { id: "exercise-a", name: "Synthetic Press", metricMode: "reps" };
function model(selection: "required" | "optional" = "required") {
  const prescription = resolveTrainingPrescription({}, track, "reps");
  return {
    occurrence: { id: "occ-a", mesocycleId: "meso-a", revisionId: "rev-a", workoutDefinitionId: "def-a", sourceOccurrenceId: "date-a", weekNumber: 1, date: "2032-01-05", orderIndex: 0, status: "scheduled", createdAt: 1,
      exercisePrescriptions: [{ sourceExerciseOccurrenceId: "ex-occ-a", exerciseId: exercise.id, trackId: track.id, orderIndex: 0, selection, prescription }] } as any,
    definition: { id: "def-a", revisionId: "rev-a", sourceId: "workout-a", name: "Press", selectionMode: "all", exerciseOccurrences: [] } as any,
  };
}

test("future and optional work is never reported as missed", () => {
  const future = model();
  expect(compareMesocycleOccurrence(future).exercises[0].status).toBe("not_yet_performed");
  const optional = model("optional");
  const result = compareMesocycleOccurrence({ ...optional, session: { id: "session-a", startedAt: 1, endedAt: 2 } as any });
  expect(result.exercises[0].status).toBe("optional_not_selected");
});

test("original targets, session adjustments and completed measurements remain separate", () => {
  const { occurrence, definition } = model();
  const session = { id: "session-a", startedAt: 1, endedAt: 10, plannedOccurrenceId: occurrence.id, mesocycleRevisionId: occurrence.revisionId } as any;
  const snapshot = buildSessionPrescriptionSnapshot({ item: { id: "session-item-a", trackId: track.id, orderIndex: 0 }, track, exercise, mode: "reps", occurrenceId: "session-item-a", createdAt: 1, source: "mesocycle", plannedOccurrenceId: occurrence.id, mesocycleRevisionId: occurrence.revisionId, plannedExerciseOccurrenceId: "ex-occ-a" });
  const sessionItem = { id: "session-item-a", sessionId: session.id, trackId: track.id, orderIndex: 0, createdAt: 1, plannedExerciseOccurrenceId: "ex-occ-a", prescriptionSnapshot: snapshot,
    prescriptionAdjustments: [{ id: "adj-a", createdAt: 3, fields: { workingSets: 1 } }] } as any;
  const actual = { id: "set-a", sessionId: session.id, sessionItemId: sessionItem.id, trackId: track.id, setType: "working", reps: 9, weight: 45, completedAt: 9, createdAt: 5 } as any;
  const result = compareMesocycleOccurrence({ occurrence, definition, session, sessionItems: [sessionItem], sets: [actual] });
  expect(result.exercises[0].status).toBe("partially_completed");
  expect(result.exercises[0].originalPrescription.workingSets).toMatchObject({ status: "value", value: 2 });
  expect(result.exercises[0].adjustedTarget?.workingSets).toMatchObject({ status: "value", value: 1, source: "session_adjustment" });
  expect(result.exercises[0].actual).toEqual([actual]);
  expect(result.workoutStatus).toBe("partially_completed");
});

test("substitutions and additional session exercises are explicit evidence", () => {
  const { occurrence, definition } = model();
  const session = { id: "session-a", startedAt: 1, endedAt: 2 } as any;
  const substitute = { id: "sub", sessionId: "session-a", orderIndex: 1, trackId: "other-track", createdAt: 1, substitutesPlannedExerciseOccurrenceId: "ex-occ-a" } as any;
  const extra = { id: "extra", sessionId: "session-a", orderIndex: 2, trackId: "extra-track", createdAt: 1 } as any;
  const result = compareMesocycleOccurrence({ occurrence, definition, session, sessionItems: [substitute, extra] });
  expect(result.exercises[0].status).toBe("substituted");
  expect(result.unplannedOccurrences).toEqual(["extra"]);
});
