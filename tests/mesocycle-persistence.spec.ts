import { expect, test, type Page } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

function plan(sourceId = "synthetic-persist") {
  return { format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId, name: "Persistence fixture", objective: "Synthetic", startDate: "2032-01-05", endDate: "2032-01-11", revision: { sourceRevisionId: `${sourceId}-r1`, number: 1 } },
    weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11" }],
    workoutDefinitions: [{ id: "def-a", name: "Two presses", selectionMode: "all", exerciseOccurrences: [
      { id: "press-a", exerciseId: "ex-a", trackId: "track-a", orderIndex: 0, prescription: { workingSets: 0, repMin: 0, repMax: 0 } },
      { id: "press-b", exerciseId: "ex-a", trackId: "track-a", orderIndex: 1, prescription: { workingSets: 3, repMin: 6, repMax: 8 } },
    ] }], scheduledOccurrences: [{ id: "occ-a", workoutDefinitionId: "def-a", weekNumber: 1, date: "2032-01-05", orderIndex: 0,
      prescriptionOverrides: { "press-b": { workingSets: 4, repMin: 8, repMax: 10 } } }] };
}

async function seedCatalog(page: Page) {
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "ex-a", name: "Synthetic Press", normalizedName: "synthetic press", metricMode: "reps", equipmentTags: [], createdAt: 1 });
    await db.tracks.add({ id: "track-a", exerciseId: "ex-a", trackType: "strength", displayName: "Synthetic Press", trackingMode: "weightedReps", warmupSetsDefault: 1, workingSetsDefault: 2, repMin: 5, repMax: 8, rirTargetMin: 2, restSecondsDefault: 90, weightJumpDefault: 0, createdAt: 1 });
    await db.templates.add({ id: "template-a", name: "Existing template", createdAt: 1 });
    await db.templateItems.add({ id: "template-item-a", templateId: "template-a", trackId: "track-a", orderIndex: 0, createdAt: 1 });
  });
}

test("mesocycle revisions, occurrence snapshots, rollback, backup restore and old backup compatibility", async ({ page }) => {
  await resetDexieDb(page); await seedCatalog(page);
  const original = plan();
  const receipt = await page.evaluate(async (document: any) => {
    const { commitMesocycleImport } = await import("/src/domain/mesocycle/persistence.ts");
    const { mesocycleFingerprint } = await import("/src/domain/mesocycle/contract.ts");
    return commitMesocycleImport(document, await mesocycleFingerprint(document));
  }, original);
  expect(receipt.status).toBe("draft");
  await page.evaluate(async (id: string) => (await import("/src/domain/mesocycle/persistence.ts")).activateMesocycle(id), receipt.mesocycleId);
  const occurrenceId = await page.evaluate(async (id: string) => (await (window as any).__db.mesocycleOccurrences.where("mesocycleId").equals(id).first()).id, receipt.mesocycleId);
  const launch = await page.evaluate(async (id: string) => (await import("/src/domain/mesocycle/startMesocycleWorkout.ts")).startMesocycleWorkout(id, ["press-a", "press-b"], { now: 100 }), occurrenceId);
  let saved = await page.evaluate(async (id: string) => {
    const db = (window as any).__db;
    return { session: await db.sessions.get(id), items: await db.sessionItems.where("sessionId").equals(id).sortBy("orderIndex"), sets: await db.sets.where("sessionId").equals(id).toArray() };
  }, launch.sessionId);
  expect(saved.session.plannedOccurrenceId).toBe(occurrenceId);
  expect(saved.items.map((row: any) => row.plannedExerciseOccurrenceId)).toEqual(["press-a", "press-b"]);
  expect(saved.items.map((row: any) => row.prescriptionSnapshot.prescription.workingSets)).toMatchObject([
    { status: "value", value: 0, source: "mesocycle" }, { status: "value", value: 4, source: "mesocycle" },
  ]);
  expect(saved.sets.filter((row: any) => row.setType === "working")).toHaveLength(4);
  expect(saved.sets.every((row: any) => !row.completedAt && saved.items.some((item: any) => item.id === row.sessionItemId))).toBeTruthy();
  await page.evaluate(async () => (window as any).__db.tracks.update("track-a", { workingSetsDefault: 9 }));
  saved = await page.evaluate(async (id: string) => ({ items: await (window as any).__db.sessionItems.where("sessionId").equals(id).sortBy("orderIndex") }), launch.sessionId);
  expect(saved.items.map((row: any) => row.prescriptionSnapshot.prescription.workingSets.value)).toEqual([0, 4]);

  await page.evaluate(async (id: string) => {
    const db = (window as any).__db, set = await db.sets.where("sessionId").equals(id).first();
    await db.transaction("rw", [db.sessions, db.sets, db.mesocycleOccurrences], async () => {
      await db.sessions.update(id, { endedAt: 200 });
      await db.sets.update(set.id, { completedAt: 150, weight: 100, reps: 8, rir: 2 });
      await db.mesocycleOccurrences.where("sessionId").equals(id).modify({ status: "completed" });
    });
  }, launch.sessionId);
  await page.goto("/mesocycles");
  await page.getByRole("button", { name: /Persistence fixture/ }).click();
  await expect(page.getByLabel("Mesocycle comparison summary")).toContainText("1 linked completed workout comparison");
  await expect(page.getByText("Planned versus completed evidence", { exact: true })).toBeVisible();

  const failedPlan = plan("synthetic-rollback");
  const rollback = await page.evaluate(async (document: any) => {
    const db = (window as any).__db, { commitMesocycleImport } = await import("/src/domain/mesocycle/persistence.ts"), { mesocycleFingerprint } = await import("/src/domain/mesocycle/contract.ts");
    const event = db.mesocycleOccurrences.hook("creating"), fail = () => { throw new Error("injected transaction failure"); };
    event.subscribe(fail);
    try { await commitMesocycleImport(document, await mesocycleFingerprint(document)); return false; }
    catch { return (await db.mesocycles.where("sourceId").equals(document.mesocycle.sourceId).count()) === 0 && (await db.mesocycleRevisions.count()) === 1 && (await db.mesocycleWorkoutDefinitions.count()) === 1; }
    finally { event.unsubscribe(fail); }
  }, failedPlan);
  expect(rollback).toBeTruthy();

  const backupText = await page.evaluate(async () => {
    const db = (window as any).__db, tables: Record<string, any[]> = {};
    await db.transaction("r", db.tables, async () => { for (const table of db.tables) tables[table.name] = await table.toArray(); });
    return JSON.stringify({ meta: { app: "WorkOut App", backupVersion: 3, exportedAt: new Date().toISOString(), dbName: db.name, tableNames: Object.keys(tables) }, tables });
  });
  await page.evaluate(async (text: string) => (await import("/src/dbBackup.ts")).restoreDbFromJsonText(text), backupText);
  const restored = await page.evaluate(async (id: string) => ({ session: await (window as any).__db.sessions.where("plannedOccurrenceId").equals(id).first(), occurrence: await (window as any).__db.mesocycleOccurrences.get(id),
    revisions: await (window as any).__db.mesocycleRevisions.count(), definitions: await (window as any).__db.mesocycleWorkoutDefinitions.count() }), occurrenceId);
  expect(restored.session.mesocycleRevisionId).toBe(receipt.revisionId);
  expect(restored.occurrence.sessionId).toBe(launch.sessionId);
  expect(restored.revisions).toBe(1); expect(restored.definitions).toBe(1);

  const legacyBackup = await page.evaluate(async () => {
    const db = (window as any).__db, tables: Record<string, any[]> = {};
    for (const table of db.tables) if (!table.name.startsWith("mesocycle")) tables[table.name] = await table.toArray();
    tables.sessions = tables.sessions.map((row: any) => { const { plannedOccurrenceId, mesocycleRevisionId, ...legacy } = row; return legacy; });
    return JSON.stringify({ meta: { app: "WorkOut App", backupVersion: 2, exportedAt: new Date().toISOString(), dbName: db.name, tableNames: Object.keys(tables) }, tables });
  });
  await page.evaluate(async (text: string) => (await import("/src/dbBackup.ts")).restoreDbFromJsonText(text), legacyBackup);
  expect(await page.evaluate(async () => (window as any).__db.mesocycles.count())).toBe(0);
  expect(await page.evaluate(async () => (window as any).__db.templates.get("template-a"))).toMatchObject({ name: "Existing template" });
});
