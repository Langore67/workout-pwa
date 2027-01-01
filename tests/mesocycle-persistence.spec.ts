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
  expect(saved.session.plannedAssociationMode).toBe("frozen_at_start");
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

test("transactional planned start rejects an ambiguous active schedule without writes", async ({ page }) => {
  await resetDexieDb(page); await seedCatalog(page);
  const docs = [plan("ambiguous-a"), plan("ambiguous-b")];
  const receipts = await page.evaluate(async (documents: any[]) => {
    const { commitMesocycleImport, activateMesocycle } = await import("/src/domain/mesocycle/persistence.ts");
    const { mesocycleFingerprint } = await import("/src/domain/mesocycle/contract.ts");
    const first = await commitMesocycleImport(documents[0], await mesocycleFingerprint(documents[0]));
    await activateMesocycle(first.mesocycleId);
    const second = await commitMesocycleImport(documents[1], await mesocycleFingerprint(documents[1]));
    const db = (window as any).__db;
    // Supported activation prevents overlap. Seed the second active row directly
    // to model ambiguous/corrupt legacy state and exercise the start-time guard.
    await db.mesocycles.update(second.mesocycleId, { status: "active" });
    return { occurrenceId: (await db.mesocycleOccurrences.where("mesocycleId").equals(first.mesocycleId).first()).id };
  }, docs);
  const result = await page.evaluate(async (occurrenceId: string) => {
    const db = (window as any).__db;
    const before = { sessions: await db.sessions.count(), sessionItems: await db.sessionItems.count(), sets: await db.sets.count(), status: (await db.mesocycleOccurrences.get(occurrenceId)).status };
    let error = "";
    try { await (await import("/src/domain/mesocycle/startMesocycleWorkout.ts")).startMesocycleWorkout(occurrenceId, ["press-a", "press-b"], { now: 50 }); }
    catch (reason) { error = (reason as Error).message; }
    const after = { sessions: await db.sessions.count(), sessionItems: await db.sessionItems.count(), sets: await db.sets.count(), status: (await db.mesocycleOccurrences.get(occurrenceId)).status };
    return { error, before, after };
  }, receipts.occurrenceId);
  expect(result.error).toContain("not the authoritative scheduled workout");
  expect(result.after).toEqual(result.before);
});

test("distance mesocycles omit inherited repetition and RIR defaults and freeze steps with the load unit", async ({ page }) => {
  await resetDexieDb(page);
  const document = {
    format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId: "synthetic-farmer-carry", name: "Farmer carry distance", objective: "Synthetic", startDate: "2032-01-05", endDate: "2032-01-11", revision: { sourceRevisionId: "farmer-r1", number: 1 } },
    weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11" }],
    workoutDefinitions: [{ id: "carry-day", name: "Farmer carry", selectionMode: "all", exerciseOccurrences: [
      { id: "carry-item", exerciseId: "farmer", trackId: "farmer-track", orderIndex: 0, prescription: { warmupSets: 0, workingSets: 2, distanceMin: 100, distanceMax: 100, distanceUnit: "steps", startingLoad: 32, startingLoadUnit: "kg" } },
    ] }],
    scheduledOccurrences: [{ id: "carry-occurrence", workoutDefinitionId: "carry-day", weekNumber: 1, date: "2032-01-05", orderIndex: 0, prescriptionOverrides: { "carry-item": { workingSets: 2 } } }],
  };
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "farmer", name: "Farmer Carry", normalizedName: "farmer carry", metricMode: "distance", createdAt: 1 });
    await db.tracks.add({ id: "farmer-track", exerciseId: "farmer", trackType: "hypertrophy", displayName: "Farmer Carry", trackingMode: "weightedReps", warmupSetsDefault: 1, workingSetsDefault: 3, repMin: 6, repMax: 12, rirTargetMin: 1, rirTargetMax: 2, restSecondsDefault: 90, weightJumpDefault: 5, startingLoadDefault: 20, startingLoadUnitDefault: "lb", createdAt: 1 });
  });
  const imported = await page.evaluate(async (plan: any) => {
    const persistence = await import("/src/domain/mesocycle/persistence.ts");
    const contract = await import("/src/domain/mesocycle/contract.ts");
    const preview = persistence.previewMesocyclePrescriptions(plan, await (window as any).__db.exercises.toArray(), await (window as any).__db.tracks.toArray());
    const receipt = await persistence.commitMesocycleImport(plan, await contract.mesocycleFingerprint(plan));
    return { preview: preview[0].prescription, receipt,
      definition: await (window as any).__db.mesocycleWorkoutDefinitions.where("revisionId").equals(receipt.revisionId).first(),
      occurrence: await (window as any).__db.mesocycleOccurrences.where("revisionId").equals(receipt.revisionId).first() };
  }, document);
  for (const prescription of [imported.preview, imported.definition.exerciseOccurrences[0].prescription, imported.occurrence.exercisePrescriptions[0].prescription]) {
    expect(prescription.repMin.status).toBe("unspecified");
    expect(prescription.repMax.status).toBe("unspecified");
    expect(prescription.rirMin.status).toBe("unspecified");
    expect(prescription.rirMax.status).toBe("unspecified");
    expect(prescription.distanceMin).toMatchObject({ status: "value", value: 100 });
    expect(prescription.distanceMax).toMatchObject({ status: "value", value: 100 });
    expect(prescription.distanceUnit).toMatchObject({ status: "value", value: "steps" });
    expect(prescription.startingLoad).toMatchObject({ status: "value", value: { value: 32, unit: "kg" } });
  }
  await page.evaluate(async (id: string) => (await import("/src/domain/mesocycle/persistence.ts")).activateMesocycle(id), imported.receipt.mesocycleId);
  const started = await page.evaluate(async (id: string) => {
    const db = (window as any).__db;
    const occurrence = await db.mesocycleOccurrences.get(id);
    const result = await (await import("/src/domain/mesocycle/startMesocycleWorkout.ts")).startMesocycleWorkout(id, ["carry-item"], { now: 500 });
    return { result, occurrence, item: await db.sessionItems.where("sessionId").equals(result.sessionId).first(), sets: await db.sets.where("sessionId").equals(result.sessionId).toArray() };
  }, imported.occurrence.id);
  expect(started.item.prescriptionSnapshot.prescription).toEqual(started.occurrence.exercisePrescriptions[0].prescription);
  expect(started.item.prescriptionSnapshot.prescription.distanceUnit).toMatchObject({ status: "value", value: "steps" });
  expect(started.item.prescriptionSnapshot.prescription.startingLoad).toMatchObject({ status: "value", value: { value: 32, unit: "kg" } });
  expect(started.sets).toHaveLength(2);
  expect(started.sets.every((set: any) => !set.completedAt)).toBeTruthy();
});

test("distance mesocycles reject explicit incompatible repetition or RIR targets atomically", async ({ page }) => {
  await resetDexieDb(page);
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "farmer", name: "Farmer Carry", normalizedName: "farmer carry", metricMode: "distance", createdAt: 1 });
    await db.tracks.add({ id: "farmer-track", exerciseId: "farmer", trackType: "strength", displayName: "Farmer Carry", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 2, repMin: 6, repMax: 12, rirTargetMin: 1, rirTargetMax: 2, restSecondsDefault: 90, weightJumpDefault: 5, createdAt: 1 });
  });
  const rejected = await page.evaluate(async () => {
    const db = (window as any).__db;
    const { commitMesocycleImport } = await import("/src/domain/mesocycle/persistence.ts");
    const { mesocycleFingerprint } = await import("/src/domain/mesocycle/contract.ts");
    const results = [];
    for (const [field, value] of [["repMin", 4], ["rirMin", 2]] as const) {
      const sourceId = `synthetic-invalid-carry-${field}`;
      const plan = { format: "ironforge.mesocycle", version: 1,
        mesocycle: { sourceId, name: "Invalid carry", startDate: "2032-01-05", endDate: "2032-01-11", revision: { sourceRevisionId: `${sourceId}-r1`, number: 1 } },
        weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11" }],
        workoutDefinitions: [{ id: "carry-day", name: "Farmer carry", selectionMode: "all", exerciseOccurrences: [
          { id: "carry-item", exerciseId: "farmer", trackId: "farmer-track", orderIndex: 0, prescription: { workingSets: 2, distanceMin: 100, distanceMax: 100, distanceUnit: "steps" } },
        ] }], scheduledOccurrences: [{ id: "carry-occurrence", workoutDefinitionId: "carry-day", weekNumber: 1, date: "2032-01-05", orderIndex: 0,
          prescriptionOverrides: { "carry-item": { [field]: value } } }] };
      let message = "";
      try { await commitMesocycleImport(plan as any, await mesocycleFingerprint(plan as any)); } catch (error) { message = String(error); }
      results.push({ field, message, mesocycles: await db.mesocycles.count(), revisions: await db.mesocycleRevisions.count(), definitions: await db.mesocycleWorkoutDefinitions.count(), occurrences: await db.mesocycleOccurrences.count() });
    }
    return results;
  });
  expect(rejected[0].message).toContain("repetition targets");
  expect(rejected[1].message).toContain("RIR targets");
  for (const result of rejected) expect(result).toMatchObject({ mesocycles: 0, revisions: 0, definitions: 0, occurrences: 0 });
});

function repsOnlyPlan(sourceId: string, prescription: Record<string, number> = {}) {
  return { format: "ironforge.mesocycle", version: 1,
    mesocycle: { sourceId, name: "Reps-only RIR compatibility", objective: "Synthetic", startDate: "2032-01-05", endDate: "2032-01-11", revision: { sourceRevisionId: `${sourceId}-r1`, number: 1 } },
    weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11" }],
    workoutDefinitions: [{ id: "reps-day", name: "Reps-only work", selectionMode: "all", exerciseOccurrences: [
      { id: "reps-item", exerciseId: "reps-exercise", trackId: "reps-track", orderIndex: 0, prescription },
    ] }],
    scheduledOccurrences: [{ id: "reps-occurrence", workoutDefinitionId: "reps-day", weekNumber: 1, date: "2032-01-05", orderIndex: 0 }],
  };
}

async function seedRepsOnlyTrack(page: Page) {
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "reps-exercise", name: "Reps-only Exercise", normalizedName: "reps-only exercise", metricMode: "reps", createdAt: 1 });
    await db.tracks.add({ id: "reps-track", exerciseId: "reps-exercise", trackType: "hypertrophy", displayName: "Reps-only Exercise", trackingMode: "repsOnly",
      warmupSetsDefault: 1, workingSetsDefault: 3, repMin: 10, repMax: 15, rirTargetMin: 1, rirTargetMax: 2, restSecondsDefault: 90, createdAt: 1 });
  });
}

test("reps-only mesocycles ignore inherited RIR while preserving compatible track defaults", async ({ page }) => {
  await resetDexieDb(page); await seedRepsOnlyTrack(page);
  const document = repsOnlyPlan("synthetic-reps-only-inherited-rir");
  const imported = await page.evaluate(async (plan: any) => {
    const persistence = await import("/src/domain/mesocycle/persistence.ts");
    const contract = await import("/src/domain/mesocycle/contract.ts");
    const db = (window as any).__db;
    const preview = persistence.previewMesocyclePrescriptions(plan, await db.exercises.toArray(), await db.tracks.toArray())[0].prescription;
    const receipt = await persistence.commitMesocycleImport(plan, await contract.mesocycleFingerprint(plan));
    return { preview, receipt,
      definition: await db.mesocycleWorkoutDefinitions.where("revisionId").equals(receipt.revisionId).first(),
      occurrence: await db.mesocycleOccurrences.where("revisionId").equals(receipt.revisionId).first() };
  }, document);
  expect(imported.receipt.status).toBe("draft");
  for (const prescription of [imported.preview, imported.definition.exerciseOccurrences[0].prescription, imported.occurrence.exercisePrescriptions[0].prescription]) {
    expect(prescription.rirMin.status).toBe("unspecified");
    expect(prescription.rirMax.status).toBe("unspecified");
    expect(prescription.warmupSets).toMatchObject({ status: "value", value: 1 });
    expect(prescription.workingSets).toMatchObject({ status: "value", value: 3 });
    expect(prescription.repMin).toMatchObject({ status: "value", value: 10 });
    expect(prescription.repMax).toMatchObject({ status: "value", value: 15 });
    expect(prescription.restSeconds).toMatchObject({ status: "value", value: 90 });
  }
});

test("reps-only mesocycles reject explicit incompatible RIR targets atomically", async ({ page }) => {
  await resetDexieDb(page); await seedRepsOnlyTrack(page);
  const document = repsOnlyPlan("synthetic-reps-only-explicit-rir", { workingSets: 2, repMin: 10, repMax: 15, rirMin: 1, rirMax: 2 });
  const result = await page.evaluate(async (plan: any) => {
    const db = (window as any).__db;
    const { commitMesocycleImport } = await import("/src/domain/mesocycle/persistence.ts");
    const { mesocycleFingerprint } = await import("/src/domain/mesocycle/contract.ts");
    let message = "";
    try { await commitMesocycleImport(plan, await mesocycleFingerprint(plan)); } catch (error) { message = String(error); }
    return { message, mesocycles: await db.mesocycles.count(), revisions: await db.mesocycleRevisions.count(),
      definitions: await db.mesocycleWorkoutDefinitions.count(), occurrences: await db.mesocycleOccurrences.count() };
  }, document);
  expect(result.message).toContain("RIR targets");
  expect(result).toMatchObject({ mesocycles: 0, revisions: 0, definitions: 0, occurrences: 0 });
});
