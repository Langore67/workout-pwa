import { expect, test, type Page } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

const sourceId = "synthetic-retrospective-association";
const exerciseId = "association-press";
const trackId = "association-press-track";
const occurrenceId = "association-occurrence";
const definitionId = "association-definition";

function plan(revision = 1, exerciseOccurrenceIds = ["association-exercise"]) {
  return {
    format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId, name: "Association test cycle", objective: "Synthetic acceptance", startDate: "2027-01-01", endDate: "2027-01-07", revision: { sourceRevisionId: `${sourceId}-r${revision}`, number: revision } },
    weeks: [{ number: 1, startDate: "2027-01-01", endDate: "2027-01-07" }],
    workoutDefinitions: [{ id: definitionId, name: "Association workout", selectionMode: "all", exerciseOccurrences: exerciseOccurrenceIds.map((id, orderIndex) => ({
      id, exerciseId, trackId, orderIndex, prescription: { warmupSets: 0, workingSets: 1, repMin: revision === 1 ? 6 : 8, repMax: revision === 1 ? 10 : 12, rirMin: 2 },
    })) }],
    scheduledOccurrences: [{ id: occurrenceId, workoutDefinitionId: definitionId, weekNumber: 1, date: "2027-01-05", orderIndex: 0 }],
  };
}

async function seed(page: Page, exerciseOccurrenceIds = ["association-exercise"]) {
  await resetDexieDb(page);
  const receipt = await page.evaluate(async ({ document }: { document: ReturnType<typeof plan> }) => {
    const { db } = await import("/src/db.ts");
    await db.exercises.add({ id: "association-press", name: "Synthetic Association Press", normalizedName: "synthetic association press", metricMode: "reps", equipmentTags: [], createdAt: 1 });
    await db.tracks.add({ id: "association-press-track", exerciseId: "association-press", trackType: "strength", displayName: "Synthetic Association Press", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 1, repMin: 6, repMax: 10, restSecondsDefault: 90, weightJumpDefault: 5, createdAt: 1 });
    const { commitMesocycleImport } = await import("/src/domain/mesocycle/persistence.ts");
    const { mesocycleFingerprint } = await import("/src/domain/mesocycle/contract.ts");
    const imported = await commitMesocycleImport(document, await mesocycleFingerprint(document));
    await (await import("/src/domain/mesocycle/persistence.ts")).activateMesocycle(imported.mesocycleId);
    // sourceOccurrenceId is intentionally not a persisted index; resolve it
    // from the small local schedule table without changing the schema.
    const occurrence = (await db.mesocycleOccurrences.toArray()).find((row: { sourceOccurrenceId?: string }) => row.sourceOccurrenceId === "association-occurrence");
    return { receipt: imported, occurrenceId: occurrence?.id };
  }, { document: plan(1, exerciseOccurrenceIds) });
  expect(receipt.occurrenceId).toBeTruthy();
  return receipt.occurrenceId as string;
}

const v2 = "IF Workout\nFormat Version: 2\nSession: Association return\nDate: 2027-01-05\nStart: 08:00\nEnd: 08:30\nSynthetic Association Press\nwork 135x8 @2";

test("V2 import explicitly associates completed evidence without inventing a frozen prescription", async ({ page }) => {
  test.setTimeout(60_000);
  const selectedOccurrenceId = await seed(page);
  await page.goto("/import-activity");
  await page.getByLabel("Completed activity").fill(v2);
  await page.getByRole("combobox", { name: "Exercise for occurrence 1", exact: true }).selectOption(exerciseId);
  await page.getByRole("combobox", { name: "Track for occurrence 1", exact: true }).selectOption(trackId);
  await expect(page.getByRole("region", { name: "Planned workout association" })).toBeVisible();
  await page.getByLabel("Planned occurrence association (optional)").selectOption(selectedOccurrenceId);
  await page.getByLabel("I confirm the completed workout and explicitly associate it with the selected mesocycle revision.").check();
  await page.getByRole("button", { name: "Import activity", exact: true }).click();
  await expect(page).toHaveURL(/\/complete\//);
  const sessionId = new URL(page.url()).pathname.split("/").pop()!;
  const saved = await page.evaluate(async (id: string) => {
    const { db } = await import("/src/db.ts");
    const session = await db.sessions.get(id), occurrence = await db.mesocycleOccurrences.get(session!.plannedOccurrenceId!);
    const items = await db.sessionItems.where("sessionId").equals(id).toArray(), sets = await db.sets.where("sessionId").equals(id).toArray();
    const definition = await db.mesocycleWorkoutDefinitions.get(occurrence!.workoutDefinitionId);
    const comparison = (await import("/src/domain/mesocycle/comparison.ts")).compareMesocycleOccurrence({ occurrence: occurrence!, definition: definition!, session: session!, sessionItems: items, sets });
    return { session, occurrence, items, sets, comparison };
  }, sessionId);
  expect(saved.session?.plannedAssociationMode).toBe("selected_after_completion");
  expect(saved.session?.unresolvedPlannedExerciseOccurrenceIds).toBeUndefined();
  expect(saved.occurrence?.id).toBe(selectedOccurrenceId);
  expect(saved.occurrence?.status).toBe("completed");
  expect(saved.items[0].plannedExerciseOccurrenceId).toBe("association-exercise");
  expect(saved.items[0].prescriptionSnapshot).toBeUndefined();
  expect(saved.items[0].prescriptionAdjustments).toBeUndefined();
  expect(saved.sets).toHaveLength(1);
  expect(saved.sets[0]).toMatchObject({ weight: 135, reps: 8, completedAt: expect.any(Number) });
  expect(saved.comparison.comparisonBasis).toBe("selected_after_completion");
  expect(saved.comparison.exercises[0].status).toBe("completed");
  expect(saved.comparison.exercises[0].comparisons.repetitions).toEqual(["within_or_unbounded_target"]);
  // Actual load is retained in the imported set; because the plan has no
  // starting-load target, comparison correctly reports target_unknown.
  expect(saved.comparison.exercises[0].comparisons.load).toEqual(["target_unknown"]);

  await page.goto(`/session/${sessionId}`);
  await expect(page.getByTestId("session-planned-association")).toContainText("Selected after completion for retrospective comparison");
  await page.goto("/mesocycles");
  await page.getByRole("button", { name: /Association test cycle/ }).click();
  await page.getByText("Planned versus completed evidence", { exact: true }).click();
  await expect(page.getByText("Comparison basis: plan revision explicitly selected after completion; prescription was not frozen before execution")).toBeVisible();
});

test("ambiguous matches remain incomparable, while active Gym occurrences and duplicate V2 returns are protected", async ({ page }) => {
  test.setTimeout(90_000);
  const selectedOccurrenceId = await seed(page, ["association-exercise-a", "association-exercise-b"]);
  await page.goto("/import-activity");
  await page.getByLabel("Completed activity").fill(v2);
  await page.getByRole("combobox", { name: "Exercise for occurrence 1", exact: true }).selectOption(exerciseId);
  await page.getByRole("combobox", { name: "Track for occurrence 1", exact: true }).selectOption(trackId);
  await page.getByLabel("Planned occurrence association (optional)").selectOption(selectedOccurrenceId);
  await page.getByLabel("I confirm the completed workout and explicitly associate it with the selected mesocycle revision.").check();
  await page.getByRole("button", { name: "Import activity", exact: true }).click();
  await expect(page).toHaveURL(/\/complete\//);
  const sessionId = new URL(page.url()).pathname.split("/").pop()!;
  const ambiguous = await page.evaluate(async (id: string) => {
    const { db } = await import("/src/db.ts");
    const session = await db.sessions.get(id), items = await db.sessionItems.where("sessionId").equals(id).toArray();
    const occurrence = await db.mesocycleOccurrences.get(session!.plannedOccurrenceId!);
    const definition = await db.mesocycleWorkoutDefinitions.get(occurrence!.workoutDefinitionId);
    const comparison = (await import("/src/domain/mesocycle/comparison.ts")).compareMesocycleOccurrence({ occurrence: occurrence!, definition: definition!, session: session!, sessionItems: items, sets: await db.sets.where("sessionId").equals(id).toArray() });
    return { session, items, comparison, sessions: await db.sessions.toArray() };
  }, sessionId);
  expect(ambiguous.items[0].plannedExerciseOccurrenceId).toBeUndefined();
  expect(ambiguous.session?.unresolvedPlannedExerciseOccurrenceIds).toEqual(["association-exercise-a", "association-exercise-b"]);
  expect(ambiguous.comparison.exercises.map(row => row.status)).toEqual(["unknown_or_incomparable", "unknown_or_incomparable"]);

  await page.goto("/import-activity");
  await page.getByLabel("Completed activity").fill(v2);
  await page.getByRole("combobox", { name: "Exercise for occurrence 1", exact: true }).selectOption(exerciseId);
  await page.getByRole("combobox", { name: "Track for occurrence 1", exact: true }).selectOption(trackId);
  await page.getByLabel("Planned occurrence association (optional)").selectOption("");
  await page.getByRole("checkbox", { name: /confirm the detected format/i }).check();
  await page.getByRole("button", { name: "Import activity", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Duplicate session; import refused");
  expect(await page.evaluate(async () => (await import("/src/db.ts")).db.sessions.count())).toBe(1);

  const conflict = await page.evaluate(async (id: string) => {
    const { db } = await import("/src/db.ts");
    const occurrence = await db.mesocycleOccurrences.get(id);
    if (!occurrence) throw new Error("Synthetic occurrence missing.");
    const sessionId = "pending-gym-session";
    await db.sessions.add({ id: sessionId, templateName: "Association workout", startedAt: Date.now() });
    await db.mesocycleOccurrences.add({ ...occurrence, id: "pending-gym-occurrence", sourceOccurrenceId: "pending-gym-occurrence-source", status: "started", sessionId });
    const adapter = await import("/src/domain/import/activityImportAdapters.ts");
    const prepared = await adapter.prepareActivityImport("IF Workout\nFormat Version: 2\nSession: Another return\nDate: 2027-01-06\nStart: 09:00\nEnd: 09:30\nSynthetic Association Press\nwork 135x8 @2", { bindings: [{ exerciseIndex: 0, exerciseId: "association-press", trackId: "association-press-track" }], selectedMesocycleOccurrenceId: "pending-gym-occurrence" });
    return { occurrence, prepared, sessions: await db.sessions.count() };
  }, selectedOccurrenceId);
  expect(conflict.prepared.canCommit).toBe(false);
  expect(conflict.prepared.diagnostics.some(row => row.message.includes("already started"))).toBe(true);
  expect(conflict.sessions).toBe(2);
});

test("retrospective association rolls back all writes when occurrence completion fails", async ({ page }) => {
  const selectedOccurrenceId = await seed(page);
  const outcome = await page.evaluate(async ({ text, occurrenceId }: { text: string; occurrenceId: string }) => {
    const { db } = await import("/src/db.ts");
    const adapter = await import("/src/domain/import/activityImportAdapters.ts");
    const prepared = await adapter.prepareActivityImport(text, { bindings: [{ exerciseIndex: 0, exerciseId: "association-press", trackId: "association-press-track" }], selectedMesocycleOccurrenceId: occurrenceId });
    const prsBefore = await db.trackPrs.toArray();
    const updateHook = db.mesocycleOccurrences.hook("updating"), fail = () => { throw new Error("injected occurrence write failure"); };
    updateHook.subscribe(fail);
    let rejected = false;
    try { await adapter.commitActivityImport(prepared, { confirmed: true, preparationId: prepared.id }); }
    catch { rejected = true; }
    finally { updateHook.unsubscribe(fail); }
    const occurrence = await db.mesocycleOccurrences.get(occurrenceId);
    return { rejected, occurrence, sessions: await db.sessions.count(), items: await db.sessionItems.count(), sets: await db.sets.count(), prsBefore, prsAfter: await db.trackPrs.toArray() };
  }, { text: v2, occurrenceId: selectedOccurrenceId });
  expect(outcome.rejected).toBe(true);
  expect(outcome.sessions).toBe(0);
  expect(outcome.items).toBe(0);
  expect(outcome.sets).toBe(0);
  expect(outcome.occurrence?.status).toBe("scheduled");
  expect(outcome.occurrence?.sessionId).toBeUndefined();
  expect(outcome.prsAfter).toEqual(outcome.prsBefore);
});

test("concurrent V2 returns cannot associate two Gym sessions with one occurrence", async ({ page }) => {
  const selectedOccurrenceId = await seed(page);
  const result = await page.evaluate(async ({ text, occurrenceId }: { text: string; occurrenceId: string }) => {
    const { db } = await import("/src/db.ts");
    const adapter = await import("/src/domain/import/activityImportAdapters.ts");
    const binding = [{ exerciseIndex: 0, exerciseId: "association-press", trackId: "association-press-track" }];
    const first = await adapter.prepareActivityImport(text, { bindings: binding, selectedMesocycleOccurrenceId: occurrenceId });
    const second = await adapter.prepareActivityImport(text.replace("Association return", "Concurrent return"), { bindings: binding, selectedMesocycleOccurrenceId: occurrenceId });
    const commit = (prepared: typeof first) => adapter.commitActivityImport(prepared, { confirmed: true, preparationId: prepared.id });
    const outcomes = await Promise.allSettled([commit(first), commit(second)]);
    const occurrence = await db.mesocycleOccurrences.get(occurrenceId);
    return { fulfilled: outcomes.filter(row => row.status === "fulfilled").length, rejected: outcomes.filter(row => row.status === "rejected").length,
      sessions: await db.sessions.toArray(), occurrence };
  }, { text: v2, occurrenceId: selectedOccurrenceId });
  expect(result.fulfilled).toBe(1);
  expect(result.rejected).toBe(1);
  expect(result.sessions).toHaveLength(1);
  expect(result.sessions[0].plannedOccurrenceId).toBe(selectedOccurrenceId);
  expect(result.occurrence?.sessionId).toBe(result.sessions[0].id);
});
