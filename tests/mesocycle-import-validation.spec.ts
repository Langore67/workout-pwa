import { expect, test, type Page } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

function plan(sourceId: string, itemPrescription: Record<string, unknown> = {}, override?: Record<string, unknown>, revision = 1) {
  return {
    format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId, name: "Validation test cycle", objective: "Synthetic test", startDate: "2032-01-05", endDate: "2032-01-11", revision: { sourceRevisionId: `${sourceId}-r${revision}`, number: revision } },
    weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11" }],
    workoutDefinitions: [{ id: "validation-workout", name: "Validation workout", selectionMode: "all", exerciseOccurrences: [
      { id: "validation-exercise", exerciseId: "validation-exercise-id", trackId: "validation-track-id", orderIndex: 0, prescription: itemPrescription },
    ] }],
    scheduledOccurrences: [{ id: "validation-occurrence", workoutDefinitionId: "validation-workout", weekNumber: 1, date: "2032-01-06", orderIndex: 0,
      ...(override ? { prescriptionOverrides: { "validation-exercise": override } } : {}) }],
  };
}

async function seed(page: Page, name: string, metricMode: "reps" | "time", trackingMode: "weightedReps" | "repsOnly" | "timeSeconds", trackType: "strength" | "hypertrophy" = "strength") {
  await resetDexieDb(page);
  await page.evaluate(async ({ exerciseName, metric, tracking, type }) => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "validation-exercise-id", name: exerciseName, normalizedName: exerciseName.toLowerCase(), metricMode: metric, equipmentTags: [], createdAt: 1 });
    await db.tracks.add({ id: "validation-track-id", exerciseId: "validation-exercise-id", trackType: type, displayName: `${exerciseName} (${tracking})`, trackingMode: tracking,
      warmupSetsDefault: 1, workingSetsDefault: 3, repMin: 8, repMax: 12, rirTargetMin: 1, rirTargetMax: 2,
      durationSecondsMinDefault: 30, durationSecondsMaxDefault: 60, restSecondsDefault: 90, startingLoadDefault: 20, startingLoadUnitDefault: "lb", createdAt: 1 });
  }, { exerciseName: name, metric: metricMode, tracking: trackingMode, type: trackType });
}

async function prepare(page: Page, document: ReturnType<typeof plan>) {
  return page.evaluate(async (value: any) => {
    const prepared = await (await import("/src/domain/import/activityImportAdapters.ts")).prepareActivityImport(JSON.stringify(value));
    return JSON.parse(JSON.stringify(prepared));
  }, document);
}

async function prepareAndCommit(page: Page, document: ReturnType<typeof plan>) {
  return page.evaluate(async (value: any) => {
    const adapter = await import("/src/domain/import/activityImportAdapters.ts");
    const prepared = await adapter.prepareActivityImport(JSON.stringify(value));
    const snapshot = JSON.parse(JSON.stringify(prepared));
    const receipt = await adapter.commitActivityImport(prepared, { confirmed: true, preparationId: prepared.id });
    return { prepared: snapshot, receipt };
  }, document);
}

test("preview and commit share validation; duration tracks ignore inherited rep defaults but reject explicit targets with names", async ({ page }) => {
  await seed(page, "Plank Hold", "time", "timeSeconds");
  const inherited = plan("duration-inherited", { durationSecondsMin: 30, durationSecondsMax: 60 });
  const { prepared, receipt: saved } = await prepareAndCommit(page, inherited);
  expect(prepared.canCommit).toBe(true);
  expect(prepared.preview?.kind).toBe("mesocycle");
  if (prepared.preview?.kind !== "mesocycle") throw new Error("Expected mesocycle preview.");
  expect(prepared.preview.resolvedPrescriptions[0].prescription.repMin.status).toBe("unspecified");
  expect(prepared.preview.resolvedPrescriptions[0].prescription.rirMin.status).toBe("unspecified");
  expect(saved.status).toBe("draft");

  const invalid = plan("duration-explicit-reps", { repMin: 8, durationSecondsMin: 30 });
  const blocked = await prepare(page, invalid);
  expect(blocked.canCommit).toBe(false);
  const message = blocked.diagnostics.find(row => row.code === "measurement_mode")?.message ?? blocked.diagnostics.find(row => row.code === "prescription")?.message ?? "";
  expect(message).toContain("Plank Hold");
  expect(message).toContain("Plank Hold (timeSeconds)");
  expect(message).toContain("repetition targets");
  expect(message).not.toContain("validation-track-id");
  const commitMessage = await page.evaluate(async (value: any) => {
    const persistence = await import("/src/domain/mesocycle/persistence.ts"), contract = await import("/src/domain/mesocycle/contract.ts"), db = (window as any).__db;
    try { await persistence.commitMesocycleImport(value, await contract.mesocycleFingerprint(value)); return ""; }
    catch (error) { return String(error); }
  }, invalid);
  expect(commitMessage).toContain(message);
  expect(await page.evaluate(async () => (window as any).__db.mesocycles.count())).toBe(1);
});

test("negative starting load is accepted only for an assisted strength identity", async ({ page }) => {
  await seed(page, "Assisted Pull Up", "reps", "weightedReps", "strength");
  const assisted = plan("assisted-negative-start", { workingSets: 3, repMin: 6, repMax: 10, startingLoad: -35, startingLoadUnit: "lb" });
  const accepted = await prepare(page, assisted);
  expect(accepted.canCommit).toBe(true);
  const { receipt } = await prepareAndCommit(page, assisted);
  expect(receipt.status).toBe("draft");
  const stored = await page.evaluate(async () => (window as any).__db.mesocycleWorkoutDefinitions.toCollection().first());
  expect(stored.exerciseOccurrences[0].prescription.startingLoad).toMatchObject({ status: "value", value: { value: -35, unit: "lb" } });

  await seed(page, "Dumbbell Press", "reps", "weightedReps", "strength");
  const invalid = await prepare(page, plan("ordinary-negative-start", { workingSets: 3, startingLoad: -35, startingLoadUnit: "lb" }));
  expect(invalid.canCommit).toBe(false);
  expect(invalid.diagnostics.some(row => row.message.includes("negative starting load is allowed only for a compatible assisted bodyweight strength exercise"))).toBe(true);
});

test("scheduled overrides use preview validation and actionable names", async ({ page }) => {
  await seed(page, "Timed Row Hold", "time", "timeSeconds");
  const document = plan("override-reject", { durationSecondsMin: 30 }, { repMin: 6 });
  const prepared = await prepare(page, document);
  expect(prepared.canCommit).toBe(false);
  const overrideIssue = prepared.diagnostics.find(row => row.code === "measurement_mode" && row.message.includes("scheduled override"));
  expect(overrideIssue?.message).toContain("Timed Row Hold");
  expect(overrideIssue?.message).toContain("Timed Row Hold (timeSeconds)");
  expect(overrideIssue?.message).toContain("repetition targets");
  expect(overrideIssue?.message).not.toContain("validation-exercise");
  const before = await page.evaluate(async () => ({ plans: await (window as any).__db.mesocycles.count(), revisions: await (window as any).__db.mesocycleRevisions.count() }));
  const outcome = await page.evaluate(async (value: any) => {
    const prepared = await (await import("/src/domain/import/activityImportAdapters.ts")).prepareActivityImport(JSON.stringify(value));
    try { await (await import("/src/domain/import/activityImportAdapters.ts")).commitActivityImport(prepared, { confirmed: true, preparationId: prepared.id }); return "unexpected success"; }
    catch (error) { return String(error); }
  }, document);
  expect(outcome).toContain("Confirm an unchanged, valid preparation");
  expect(await page.evaluate(async () => ({ plans: await (window as any).__db.mesocycles.count(), revisions: await (window as any).__db.mesocycleRevisions.count() }))).toEqual(before);
});

test("interchange instructions specify notes arrays without changing the versioned contract", async ({ page }) => {
  await resetDexieDb(page);
  const instructions = await page.evaluate(async () => (await import("/src/domain/mesocycle/contract.ts")).mesocycleFormattingInstructions);
  expect(instructions).toContain("programmingNotes?:string[]");
  expect(instructions).toContain("notes?:string[]");
  expect(instructions).toContain("alternateGroupId?,notes?:string,prescription?");
});

test("duplicate blocking and injected rollback preserve the existing revision and schedule", async ({ page }) => {
  await seed(page, "Stable Press", "reps", "weightedReps");
  const first = plan("revision-preservation", { workingSets: 3, repMin: 6, repMax: 10 });
  const { prepared, receipt: imported } = await prepareAndCommit(page, first);
  expect(prepared.canCommit).toBe(true);
  expect(imported.status).toBe("draft");
  const duplicate = await prepare(page, first);
  expect(duplicate.canCommit).toBe(false);
  expect(duplicate.diagnostics.some(row => row.code === "duplicate_mesocycle")).toBe(true);

  const snapshot = await page.evaluate(async (id: string) => {
    const db = (window as any).__db, planRow = await db.mesocycles.get(id);
    return { plan: planRow, revisions: await db.mesocycleRevisions.where("mesocycleId").equals(id).toArray(), definitions: await db.mesocycleWorkoutDefinitions.toArray(), occurrences: await db.mesocycleOccurrences.toArray() };
  }, imported.mesocycleId);
  const revisionTwo = plan("revision-preservation", { workingSets: 4, repMin: 8, repMax: 12 }, undefined, 2);
  const rollback = await page.evaluate(async (document: any) => {
    const db = (window as any).__db, persistence = await import("/src/domain/mesocycle/persistence.ts"), contract = await import("/src/domain/mesocycle/contract.ts");
    const hook = db.mesocycleOccurrences.hook("creating"), fail = () => { throw new Error("injected occurrence persistence failure"); };
    hook.subscribe(fail);
    try { await persistence.commitMesocycleImport(document, await contract.mesocycleFingerprint(document)); return false; }
    catch { return true; }
    finally { hook.unsubscribe(fail); }
  }, revisionTwo);
  expect(rollback).toBe(true);
  const after = await page.evaluate(async (id: string) => {
    const db = (window as any).__db;
    return { plan: await db.mesocycles.get(id), revisions: await db.mesocycleRevisions.where("mesocycleId").equals(id).toArray(), definitions: await db.mesocycleWorkoutDefinitions.toArray(), occurrences: await db.mesocycleOccurrences.toArray() };
  }, imported.mesocycleId);
  expect(after.plan.currentRevisionId).toBe(snapshot.plan.currentRevisionId);
  expect(after.revisions).toEqual(snapshot.revisions);
  expect(after.definitions).toEqual(snapshot.definitions);
  expect(after.occurrences).toEqual(snapshot.occurrences);
});
