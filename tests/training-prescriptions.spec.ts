import { expect, test } from "@playwright/test";
import type { Exercise, TemplateItem, Track } from "../src/db";
import { applySessionPrescriptionAdjustments, buildSessionPrescriptionSnapshot, resolveTrainingPrescription, validatePrescriptionValue } from "../src/domain/trainingPrescription";
import { resetDexieDb } from "./helpers/dbSeed";

const exercise: Exercise = { id: "exercise", name: "Synthetic Press", normalizedName: "synthetic press", metricMode: "reps", createdAt: 1 };
const track: Track = {
  id: "track", exerciseId: exercise.id, trackType: "strength", displayName: "Synthetic Press", trackingMode: "weightedReps",
  warmupSetsDefault: 1, workingSetsDefault: 3, repMin: 5, repMax: 8, rirTargetMin: 1, rirTargetMax: 3,
  restSecondsDefault: 90, startingLoadDefault: 20, startingLoadUnitDefault: "kg", weightJumpDefault: 0, createdAt: 1,
};

test("prescription resolver preserves precedence, unknown, unspecified and explicit zero", () => {
  const resolved = resolveTrainingPrescription({ workingSetsOverride: 0, repMinOverride: null, rirMinOverride: 0, restSecondsOverride: undefined }, track, "reps");
  expect(resolved.workingSets).toEqual({ status: "value", value: 0, source: "template_override" });
  expect(resolved.repMin).toEqual({ status: "unknown", source: "template_override" });
  expect(resolved.repMax).toEqual({ status: "value", value: 8, source: "track_default" });
  expect(resolved.rirMin).toEqual({ status: "value", value: 0, source: "template_override" });
  expect(resolved.restSeconds).toEqual({ status: "value", value: 90, source: "track_default" });
  const missing = resolveTrainingPrescription({}, { ...track, rirTargetMax: undefined, startingLoadDefault: undefined, startingLoadUnitDefault: undefined }, "reps");
  expect(missing.rirMax).toEqual({ status: "unspecified", source: "none" });
  expect(missing.startingLoad).toEqual({ status: "unspecified", source: "none" });
});

test("measurement-mode validation rejects incompatible targets and requires explicit load units", () => {
  const timeTrack = { ...track, trackingMode: "timeSeconds" as const };
  expect(resolveTrainingPrescription({ repMinOverride: 4 }, timeTrack, "time").repMin.status).toBe("unsupported");
  expect(resolveTrainingPrescription({ durationSecondsMinOverride: 0 }, timeTrack, "time").durationSecondsMin).toEqual({ status: "value", value: 0, source: "template_override" });
  expect(resolveTrainingPrescription({ startingLoadOverride: 0, startingLoadUnitOverride: null }, track, "reps").startingLoad.status).toBe("unsupported");
  expect(resolveTrainingPrescription({ distanceMinOverride: 1 }, track, "reps").distanceMin.status).toBe("unsupported");
  expect(validatePrescriptionValue("repMin", 2.5, track, "reps")).toContain("whole number");
  expect(validatePrescriptionValue("rirMin", 7, track, "reps")).toContain("between 0 and 6");
});

test("snapshots preserve occurrence identity, prescription sources and implementation fallbacks", () => {
  const first: TemplateItem = { id: "item-a", templateId: "template", orderIndex: 0, trackId: track.id, workingSetsOverride: 1, repMinOverride: 0, groupId: "pair", groupType: "superset", groupOrder: 0, inGroupOrder: 0, notes: "Pause at bottom", createdAt: 1 };
  const second: TemplateItem = { ...first, id: "item-b", orderIndex: 1, workingSetsOverride: 4, repMinOverride: 6, inGroupOrder: 1 };
  const a = buildSessionPrescriptionSnapshot({ item: first, track, exercise, mode: "reps", occurrenceId: "occ-a", createdAt: 100, templateId: "template", templateName: "M1", source: "template", canonicalExerciseId: exercise.id });
  const b = buildSessionPrescriptionSnapshot({ item: second, track, exercise, mode: "reps", occurrenceId: "occ-b", createdAt: 100, templateId: "template", templateName: "M1", source: "template", canonicalExerciseId: exercise.id });
  expect(a).toMatchObject({ templateItemId: "item-a", occurrenceId: "occ-a", group: { id: "pair", withinGroupOrder: 0 }, notes: "Pause at bottom", prescription: { workingSets: { value: 1, source: "template_override" }, repMin: { value: 0, source: "template_override" }, restSeconds: { value: 90, source: "track_default" } } });
  expect(b.prescription.workingSets).toMatchObject({ value: 4, source: "template_override" });
  expect(a.occurrenceId).not.toBe(b.occurrenceId);
  const unknown = buildSessionPrescriptionSnapshot({ item: { id: "empty", trackId: track.id, orderIndex: 0 }, track: { ...track, warmupSetsDefault: null as any }, mode: "reps", occurrenceId: "empty-occ", createdAt: 100, source: "template" });
  expect(unknown.prescription.warmupSets.status).toBe("unknown");
  expect(unknown.behavior.pendingWarmupSets).toEqual({ count: 0, source: "gym_behavior_default" });
  expect(unknown.behavior.timerSeconds).toEqual({ value: 90, source: "prescription" });
});

test("session adjustments are separate overlays and leave the frozen prescription unchanged", () => {
  const snapshot = buildSessionPrescriptionSnapshot({ item: { id: "item", templateId: "template", trackId: track.id, orderIndex: 0 }, track, exercise, mode: "reps", occurrenceId: "occ", createdAt: 100, source: "template" });
  const before = JSON.stringify(snapshot);
  const adjustments = [
    { id: "adjust-1", createdAt: 200, fields: { workingSets: 5, repMin: 0, restSeconds: null } },
    { id: "adjust-2", createdAt: 300, fields: { workingSets: 2 }, resetFields: ["repMin"] as any[] },
  ];
  const effective = applySessionPrescriptionAdjustments(snapshot, adjustments);
  expect(effective.workingSets).toEqual({ status: "value", value: 2, source: "session_adjustment" });
  expect(effective.repMin).toEqual(snapshot.prescription.repMin);
  expect(effective.restSeconds).toEqual({ status: "unknown", source: "session_adjustment" });
  expect(JSON.stringify(snapshot)).toBe(before);
});

test("template launch atomically freezes repeated occurrences and links only pending sets to their occurrence", async ({ page }) => {
  await resetDexieDb(page);
  const result = await page.evaluate(async () => {
    const db = (window as any).__db;
    const now = 10_000;
    await db.exercises.add({ id: "ex", name: "Synthetic Press", normalizedName: "synthetic press", metricMode: "reps", createdAt: 1 });
    await db.tracks.add({ id: "track", exerciseId: "ex", trackType: "strength", displayName: "Synthetic Press", trackingMode: "weightedReps", warmupSetsDefault: 1, workingSetsDefault: 2, repMin: 5, repMax: 8, rirTargetMin: 1, restSecondsDefault: 90, startingLoadDefault: 20, startingLoadUnitDefault: "kg", weightJumpDefault: 0, createdAt: 1 });
    await db.templates.add({ id: "template", name: "Synthetic M1", createdAt: 1 });
    await db.templateItems.bulkAdd([
      { id: "item-a", templateId: "template", orderIndex: 0, trackId: "track", workingSetsOverride: 1, repMinOverride: 0, groupId: "g", groupType: "superset", inGroupOrder: 0, notes: "First occurrence", createdAt: 1 },
      { id: "item-b", templateId: "template", orderIndex: 1, trackId: "track", workingSetsOverride: 3, repMinOverride: 6, groupId: "g", groupType: "superset", inGroupOrder: 1, notes: "Second occurrence", createdAt: 2 },
    ]);
    const { createTemplateWorkout } = await import("/src/domain/startTemplateWorkout.ts");
    const started = await createTemplateWorkout("template", { now, makeId: (() => { let n = 0; return () => `generated-${++n}`; })() });
    const sessionItems = await db.sessionItems.where("sessionId").equals(started.sessionId).sortBy("orderIndex");
    const sets = await db.sets.where("sessionId").equals(started.sessionId).sortBy("createdAt");
    return { started, session: await db.sessions.get(started.sessionId), sessionItems, sets };
  });
  expect(result.session).toMatchObject({ templateId: "template", templateName: "Synthetic M1", startedAt: 10_000 });
  expect(result.sessionItems.map((item: any) => item.templateItemId)).toEqual(["item-a", "item-b"]);
  expect(new Set(result.sessionItems.map((item: any) => item.id)).size).toBe(2);
  expect(result.sessionItems.map((item: any) => item.prescriptionSnapshot.prescription.workingSets.value)).toEqual([1, 3]);
  expect(result.sessionItems.map((item: any) => item.prescriptionSnapshot.prescription.repMin.value)).toEqual([0, 6]);
  expect(result.sets).toHaveLength(6);
  expect(result.sets.every((set: any) => !set.completedAt && result.sessionItems.some((item: any) => item.id === set.sessionItemId))).toBe(true);
  expect(result.sets.filter((set: any) => set.setType === "working").map((set: any) => set.sessionItemId)).toEqual(["generated-2", "generated-5", "generated-5", "generated-5"]);
});

test("a failed session-item write rolls the whole template launch back", async ({ page }) => {
  await resetDexieDb(page);
  const result = await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "ex", name: "Synthetic Press", normalizedName: "synthetic press", metricMode: "reps", createdAt: 1 });
    await db.tracks.add({ id: "track", exerciseId: "ex", trackType: "strength", displayName: "Synthetic Press", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 2, repMin: 5, repMax: 8, restSecondsDefault: 90, weightJumpDefault: 0, createdAt: 1 });
    await db.templates.add({ id: "template", name: "Rollback", createdAt: 1 });
    await db.templateItems.add({ id: "item", templateId: "template", orderIndex: 0, trackId: "track", createdAt: 1 });
    const hook = (_key: unknown, row: any) => { if (row.sessionId === "bad-session") throw new Error("synthetic transaction fault"); };
    db.sessionItems.hook("creating", hook);
    let message = "";
    try {
      const { createTemplateWorkout } = await import("/src/domain/startTemplateWorkout.ts");
      await createTemplateWorkout("template", { now: 1, makeId: (() => { let n = 0; return () => n++ === 0 ? "bad-session" : `bad-${n}`; })() });
    } catch (error) { message = (error as Error).message; }
    finally { db.sessionItems.hook("creating").unsubscribe(hook); }
    return { message, sessions: await db.sessions.count(), items: await db.sessionItems.count(), sets: await db.sets.count() };
  });
  expect(result.message).toContain("synthetic transaction fault");
  expect(result).toMatchObject({ sessions: 0, items: 0, sets: 0 });
});

test("frozen occurrences survive mutable template changes and backup restore while legacy rows remain valid", async ({ page }) => {
  await resetDexieDb(page);
  const result = await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "ex", name: "Synthetic Press", normalizedName: "synthetic press", metricMode: "reps", createdAt: 1 });
    await db.tracks.add({ id: "track", exerciseId: "ex", trackType: "strength", displayName: "Synthetic Press", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 2, repMin: 5, repMax: 8, restSecondsDefault: 90, weightJumpDefault: 0, createdAt: 1 });
    await db.templates.add({ id: "template", name: "Frozen", createdAt: 1 });
    await db.templateItems.add({ id: "item", templateId: "template", orderIndex: 0, trackId: "track", workingSetsOverride: 3, repMinOverride: 6, createdAt: 1 });
    const { createTemplateWorkout } = await import("/src/domain/startTemplateWorkout.ts");
    const { sessionId } = await createTemplateWorkout("template", { now: 100, makeId: (() => { let n = 0; return () => `frozen-${++n}`; })() });
    const item = await db.sessionItems.where("sessionId").equals(sessionId).first();
    await db.sessionItems.update(item.id, { prescriptionAdjustments: [{ id: "adjust", createdAt: 200, fields: { workingSets: 1 } }] });
    await db.templateItems.update("item", { workingSetsOverride: 0, repMinOverride: 0 });
    await db.tracks.update("track", { workingSetsDefault: 9, repMin: 1 });
    const beforeReload = await db.sessionItems.get(item.id);
    const payload = {
      meta: { app: "WorkOut App", backupVersion: 2, exportedAt: new Date().toISOString(), dbName: db.name, tableNames: db.tables.map((table: any) => table.name) },
      tables: Object.fromEntries(await Promise.all(db.tables.map(async (table: any) => [table.name, await table.toArray()]))),
    };
    await db.sessionItems.clear();
    await (await import("/src/dbBackup.ts")).restoreDbFromJsonText(JSON.stringify(payload));
    const restored = await db.sessionItems.get(item.id);
    const legacyPayload = structuredClone(payload);
    legacyPayload.tables.sessionItems = legacyPayload.tables.sessionItems.map((row: any) => { const { prescriptionSnapshot, prescriptionAdjustments, ...legacy } = row; return legacy; });
    legacyPayload.tables.sets = legacyPayload.tables.sets.map((row: any) => { const { sessionItemId, ...legacy } = row; return legacy; });
    await (await import("/src/dbBackup.ts")).restoreDbFromJsonText(JSON.stringify(legacyPayload));
    return {
      beforeReload: beforeReload.prescriptionSnapshot,
      restored: restored.prescriptionSnapshot,
      adjustments: restored.prescriptionAdjustments,
      legacyItem: await db.sessionItems.get(item.id),
      legacySet: await db.sets.where("sessionId").equals(sessionId).first(),
    };
  });
  expect(result.beforeReload.prescription.workingSets.value).toBe(3);
  expect(result.beforeReload.prescription.repMin.value).toBe(6);
  expect(result.restored).toEqual(result.beforeReload);
  expect(result.adjustments).toEqual([{ id: "adjust", createdAt: 200, fields: { workingSets: 1 } }]);
  expect(result.legacyItem.prescriptionSnapshot).toBeUndefined();
  expect(result.legacySet.sessionItemId).toBeUndefined();
});

test("the template editor exposes distinct target states, validates modes and preserves per-occurrence overrides", async ({ page }) => {
  await resetDexieDb(page);
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "ex", name: "Synthetic Press", normalizedName: "synthetic press", metricMode: "reps", createdAt: 1 });
    await db.tracks.add({ id: "track", exerciseId: "ex", trackType: "strength", displayName: "Synthetic Press", trackingMode: "weightedReps", warmupSetsDefault: 1, workingSetsDefault: 3, repMin: 5, repMax: 8, rirTargetMin: 1, restSecondsDefault: 90, weightJumpDefault: 0, createdAt: 1 });
  });
  page.on("dialog", dialog => dialog.accept("Synthetic M1"));
  await page.goto("/templates");
  await page.getByRole("button", { name: "New Template" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Edit: Synthetic M1")).toBeVisible();
  await dialog.getByPlaceholder(/Search exercises/i).fill("Synthetic Press");
  await dialog.getByRole("button", { name: "Add", exact: true }).nth(1).click();
  await expect(dialog.getByText("Synthetic Press").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Add another occurrence" }).click();
  await dialog.getByText("Structured prescription").first().click();
  await dialog.getByText("Structured prescription").nth(1).click();
  await dialog.getByLabel("Working sets source").first().selectOption("value");
  await dialog.getByRole("spinbutton", { name: "Working sets" }).first().fill("0");
  await dialog.getByLabel("Working sets source").nth(1).selectOption("value");
  await dialog.getByRole("spinbutton", { name: "Working sets" }).nth(1).fill("4");
  await dialog.getByRole("button", { name: "Save prescription" }).first().click();
  await dialog.getByRole("button", { name: "Save prescription" }).nth(1).click();
  await expect.poll(async () => page.evaluate(async () => {
    const db = (window as any).__db;
    const template = await db.templates.where("name").equals("Synthetic M1").first();
    return db.templateItems.where("templateId").equals(template.id).sortBy("orderIndex").then((items: any[]) => items.map((item: any) => item.workingSetsOverride));
  })).toEqual([0, 4]);
  expect(await page.evaluate(async () => {
    const db = (window as any).__db;
    const template = await db.templates.where("name").equals("Synthetic M1").first();
    return db.templateItems.where("templateId").equals(template.id).toArray().then((items: any[]) => new Set(items.map((item: any) => item.id)).size);
  })).toBe(2);
});

test("Start and Gym UI use a frozen prescription occurrence and persist session-only adjustments", async ({ page }) => {
  await resetDexieDb(page);
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.exercises.add({ id: "ui-ex", name: "Synthetic UI Press", normalizedName: "synthetic ui press", metricMode: "reps", createdAt: 1 });
    await db.tracks.add({ id: "ui-track", exerciseId: "ui-ex", trackType: "strength", displayName: "Synthetic UI Press", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 2, repMin: 5, repMax: 8, rirTargetMin: 1, restSecondsDefault: 60, weightJumpDefault: 0, createdAt: 1 });
    await db.templates.add({ id: "ui-template", name: "Synthetic UI M1", createdAt: 1 });
    await db.templateItems.add({ id: "ui-item", templateId: "ui-template", trackId: "ui-track", orderIndex: 0, workingSetsOverride: 3, repMinOverride: 6, createdAt: 1 });
  });
  await page.goto("/");
  await page.getByTestId("start-template-ui-template").click();
  await page.getByRole("button", { name: "Start Workout" }).click();
  await expect(page).toHaveURL(/\/gym\//);
  await expect(page.getByText("Gym Mode")).toBeVisible();
  const started = await page.evaluate(async () => {
    const db = (window as any).__db;
    const sessionId = location.pathname.split("/").pop();
    const item = await db.sessionItems.where("sessionId").equals(sessionId).first();
    return { sessionId, itemId: item.id, snapshot: item.prescriptionSnapshot };
  });
  expect(started.snapshot.prescription).toMatchObject({ workingSets: { value: 3, source: "template_override" }, repMin: { value: 6, source: "template_override" } });
  const adjustment = page.getByTestId(`session-prescription-adjustment:${started.itemId}`);
  await adjustment.locator("summary").click();
  await adjustment.getByLabel("Working sets adjustment").selectOption("value");
  await adjustment.getByLabel("Working sets adjustment value").fill("1");
  await adjustment.getByRole("button", { name: "Save session targets" }).click();
  await expect(adjustment.getByRole("status")).toContainText("start-time prescription is unchanged");
  await page.evaluate(async () => {
    const db = (window as any).__db;
    await db.templateItems.update("ui-item", { workingSetsOverride: 0, repMinOverride: 0 });
    await db.tracks.update("ui-track", { workingSetsDefault: 9, repMin: 1 });
  });
  await page.reload();
  await expect(page.getByText("Gym Mode")).toBeVisible();
  const persisted = await page.evaluate(async (sessionId: string) => {
    const db = (window as any).__db;
    const item = await db.sessionItems.where("sessionId").equals(sessionId).first();
    return { snapshot: item.prescriptionSnapshot, adjustments: item.prescriptionAdjustments, sets: await db.sets.where("sessionId").equals(sessionId).toArray() };
  }, started.sessionId);
  expect(persisted.snapshot).toEqual(started.snapshot);
  expect(persisted.adjustments).toHaveLength(1);
  expect(persisted.sets.filter((set: any) => set.setType === "working")).toHaveLength(1);
  await page.getByTestId(`session-prescription:${started.itemId}`).locator("summary").click();
  await expect(page.getByTestId(`session-prescription:${started.itemId}`)).toContainText("Working sets target: 1 (session adjustment)");
  await expect(page.getByTestId(`session-prescription:${started.itemId}`)).toContainText("Repetition target: 6–8");
});
