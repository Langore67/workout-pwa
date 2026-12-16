import { expect, test } from "@playwright/test";
import { canonicalMesocycleJson, mesocycleFingerprint, resolveMesocycleExerciseReferences, validateMesocycleBindings, validateMesocycleDocument } from "../src/domain/mesocycle/contract";

function syntheticEightWeekPlan() {
  const start = Date.UTC(2032, 0, 5);
  const weeks = Array.from({ length: 8 }, (_, index) => {
    const from = new Date(start + index * 7 * 86400000).toISOString().slice(0, 10);
    const to = new Date(start + (index + 1) * 7 * 86400000 - 86400000).toISOString().slice(0, 10);
    return { number: index + 1, startDate: from, endDate: to, ...(index === 7 ? { type: "recovery" as const } : {}) };
  });
  return {
    format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId: "synthetic-cycle", name: "Synthetic eight weeks", objective: "Format validation only", startDate: weeks[0].startDate, endDate: weeks[7].endDate, revision: { sourceRevisionId: "rev-1", number: 1 } },
    weeks,
    workoutDefinitions: [{ id: "upper-a", name: "Upper A", selectionMode: "all", exerciseOccurrences: [
      { id: "press-1", exerciseId: "ex-press", trackId: "track-press", orderIndex: 0, prescription: { warmupSets: 2, workingSets: 3, repMin: 6, repMax: 8, rirMin: 2, restSeconds: 120 } },
      { id: "press-2", exerciseId: "ex-press", trackId: "track-press", orderIndex: 1, selection: "optional", prescription: { workingSets: 0, repMin: 0 } },
      { id: "row-alt-a", exerciseId: "ex-row-a", trackId: "track-row-a", orderIndex: 2, selection: "alternating", alternateGroupId: "row-choice" },
      { id: "row-alt-b", exerciseId: "ex-row-b", trackId: "track-row-b", orderIndex: 3, selection: "alternating", alternateGroupId: "row-choice" },
    ] }],
    scheduledOccurrences: weeks.map((week, index) => ({ id: `upper-a-week-${week.number}`, workoutDefinitionId: "upper-a", weekNumber: week.number, date: week.startDate, orderIndex: 0,
      ...(index === 2 ? { prescriptionOverrides: { "press-1": { workingSets: 4, repMin: 8, repMax: 10 } } } : {}) })),
  };
}

test("versioned eight-week contract supports explicit weeks, repeated tracks, selection semantics and week-specific targets", async () => {
  const plan = syntheticEightWeekPlan();
  const result = validateMesocycleDocument(plan);
  expect(result.issues).toEqual([]);
  expect(result.document?.weeks).toHaveLength(8);
  expect(result.document?.workoutDefinitions[0].exerciseOccurrences[0].trackId).toBe(result.document?.workoutDefinitions[0].exerciseOccurrences[1].trackId);
  expect(result.document?.scheduledOccurrences[2].prescriptionOverrides?.["press-1"]).toMatchObject({ workingSets: 4 });
  expect(await mesocycleFingerprint(plan)).toBe(await mesocycleFingerprint(JSON.parse(canonicalMesocycleJson(plan))));
});

test("calendar gaps, duplicate occurrence identities, ambiguous prose and unsupported fields fail closed", () => {
  const gap = syntheticEightWeekPlan(); gap.weeks[3].startDate = "2032-02-01";
  expect(validateMesocycleDocument(gap).issues.some(issue => issue.code === "calendar_contiguous")).toBeTruthy();
  const duplicate = syntheticEightWeekPlan(); duplicate.scheduledOccurrences[1].id = duplicate.scheduledOccurrences[0].id;
  expect(validateMesocycleDocument(duplicate).issues.some(issue => issue.code === "scheduled_occurrence")).toBeTruthy();
  const prose = syntheticEightWeekPlan() as any; prose.instructions = "alternate every other week";
  expect(validateMesocycleDocument(prose).issues.some(issue => issue.code === "unsupported_field")).toBeTruthy();
  const missing = syntheticEightWeekPlan() as any; missing.workoutDefinitions[0].exerciseOccurrences[2].alternateGroupId = undefined;
  expect(validateMesocycleDocument(missing).issues.some(issue => issue.code === "alternating_group")).toBeTruthy();
});

test("bindings follow canonical redirects without inventing a new identity and reject track mismatches", () => {
  const plan = validateMesocycleDocument(syntheticEightWeekPlan()).document!;
  const issues = validateMesocycleBindings(plan, {
    exercises: [{ id: "ex-press" }, { id: "ex-row-a" }, { id: "ex-row-b", mergedIntoExerciseId: "ex-row-a" }],
    tracks: [{ id: "track-press", exerciseId: "ex-press" }, { id: "track-row-a", exerciseId: "ex-row-a" }, { id: "track-row-b", exerciseId: "ex-row-b" }],
  } as any);
  expect(issues).toEqual([]);
  const mismatch = validateMesocycleBindings(plan, { exercises: [{ id: "ex-press" }, { id: "ex-row-a" }, { id: "ex-row-b", mergedIntoExerciseId: "ex-row-a" }],
    tracks: [{ id: "track-press", exerciseId: "ex-press" }, { id: "track-row-a", exerciseId: "ex-row-a" }, { id: "track-row-b", exerciseId: "ex-press" }] } as any);
  expect(mismatch.map(issue => issue.code)).toContain("incompatible_track");
});

test("unique aliases resolve canonically and ambiguous name bindings require an explicit choice", () => {
  const named = syntheticEightWeekPlan() as any;
  named.workoutDefinitions[0].exerciseOccurrences[0].exerciseName = "Press Alias";
  delete named.workoutDefinitions[0].exerciseOccurrences[0].exerciseId;
  const parsed = validateMesocycleDocument(named);
  expect(parsed.issues).toEqual([]);
  const catalog = { exercises: [{ id: "ex-press", name: "Press", normalizedName: "press", aliases: ["Press Alias"] }, { id: "ex-row-a", name: "Row A" }, { id: "ex-row-b", name: "Row B" }], tracks: [] } as any;
  const alias = resolveMesocycleExerciseReferences(parsed.document!, catalog);
  expect(alias.issues).toEqual([]);
  expect(alias.document.workoutDefinitions[0].exerciseOccurrences[0].exerciseId).toBe("ex-press");

  named.workoutDefinitions[0].exerciseOccurrences[0].exerciseName = "Shared Alias";
  const ambiguousDoc = validateMesocycleDocument(named).document!;
  catalog.exercises[1].aliases = ["Shared Alias"];
  catalog.exercises[2].aliases = ["Shared Alias"];
  const ambiguous = resolveMesocycleExerciseReferences(ambiguousDoc, catalog);
  expect(ambiguous.issues[0].code).toBe("ambiguous_exercise");
  expect(ambiguous.issues[0].candidates).toHaveLength(2);
  const chosen = resolveMesocycleExerciseReferences(ambiguousDoc, catalog, { "press-1": "ex-row-a" });
  expect(chosen.issues).toEqual([]);
  expect(chosen.document.workoutDefinitions[0].exerciseOccurrences[0].exerciseId).toBe("ex-row-a");
});
