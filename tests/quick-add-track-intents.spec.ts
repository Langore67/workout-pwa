import { expect, test, type Locator, type Page } from "@playwright/test";
import { isPrescriptionMeasurementCompatible } from "../src/domain/trainingPrescription";
import { resetDexieDb } from "./helpers/dbSeed";

const runId = `Quick Add ${Date.now().toString(36)}`;

async function createTemplate(page: Page, name: string) {
  await page.getByRole("link", { name: "Templates", exact: true }).click();
  page.once("dialog", dialog => dialog.accept(name));
  await page.getByRole("button", { name: "New Template", exact: true }).click();
  const editor = page.getByRole("dialog");
  await expect(editor).toBeVisible();
  await expect(editor.getByText(`Edit: ${name}`)).toBeVisible();
  return editor;
}

async function seedExercise(page: Page, exercise: {
  id: string;
  name: string;
  metricMode: "reps" | "distance";
}) {
  await page.evaluate(async (row) => {
    const db = (window as any).__db;
    const normalizedName = row.name.toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
    await db.exercises.add({
      id: row.id,
      name: row.name,
      normalizedName,
      metricMode: row.metricMode,
      equipmentTags: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }, exercise);
}

async function addFromQuickAdd(editor: Locator) {
  await editor.getByRole("button", { name: "Add", exact: true }).first().click();
}

test.beforeEach(async ({ page }) => {
  await resetDexieDb(page);
});

test("Quick Add creates a Hypertrophy weighted-reps track without changing an existing Strength track", async ({ page }) => {
  const exerciseName = `${runId} Curl`;
  const oldTrackId = `${runId}-old-strength-track`;
  await seedExercise(page, { id: `${runId}-curl`, name: exerciseName, metricMode: "reps" });
  await page.evaluate(async ({ exerciseId, trackId }) => {
    const db = (window as any).__db;
    await db.tracks.add({
      id: trackId,
      exerciseId,
      trackType: "strength",
      displayName: "Existing Strength Curl",
      trackingMode: "weightedReps",
      warmupSetsDefault: 2,
      workingSetsDefault: 3,
      repMin: 3,
      repMax: 6,
      restSecondsDefault: 180,
      rirTargetMin: 1,
      rirTargetMax: 2,
      weightJumpDefault: 5,
      createdAt: Date.now(),
    });
  }, { exerciseId: `${runId}-curl`, trackId: oldTrackId });

  const editor = await createTemplate(page, `${runId} Hypertrophy Template`);
  await editor.getByLabel("Track intent").selectOption("hypertrophy");
  await editor.getByPlaceholder(/Search exercises/i).fill(exerciseName);
  await editor.getByRole("button", { name: "Advanced" }).click();
  await expect(editor.getByLabel("Tracking mode")).toHaveValue("weightedReps");
  await addFromQuickAdd(editor);

  const result = await page.evaluate(async ({ exerciseId, oldTrackId }) => {
    const db = (window as any).__db;
    const tracks = await db.tracks.where("exerciseId").equals(exerciseId).toArray();
    const oldTrack = await db.tracks.get(oldTrackId);
    return { tracks, oldTrack };
  }, { exerciseId: `${runId}-curl`, oldTrackId });
  const created = result.tracks.find((track: any) => track.trackType === "hypertrophy");
  expect(created).toMatchObject({
    trackType: "hypertrophy",
    trackingMode: "weightedReps",
    warmupSetsDefault: 2,
    workingSetsDefault: 3,
    repMin: 8,
    repMax: 12,
    restSecondsDefault: 120,
    rirTargetMin: 1,
    rirTargetMax: 2,
  });
  expect(result.oldTrack).toMatchObject({ id: oldTrackId, trackType: "strength", trackingMode: "weightedReps", repMin: 3, repMax: 6 });
});

test("Quick Add allows weighted reps only for Conditioning plus a Distance exercise", async ({ page }) => {
  const repsExerciseName = `${runId} Timed Drill`;
  const distanceExerciseName = `${runId} Loaded Carry`;
  const distanceExerciseId = `${runId}-distance-carry`;
  const oldTrackId = `${runId}-old-conditioning-track`;
  await seedExercise(page, { id: `${runId}-reps-drill`, name: repsExerciseName, metricMode: "reps" });
  await seedExercise(page, { id: distanceExerciseId, name: distanceExerciseName, metricMode: "distance" });
  await page.evaluate(async ({ exerciseId, trackId }) => {
    const db = (window as any).__db;
    await db.tracks.add({
      id: trackId,
      exerciseId,
      trackType: "conditioning",
      displayName: "Existing timed carry",
      trackingMode: "timeSeconds",
      warmupSetsDefault: 0,
      workingSetsDefault: 1,
      repMin: 1,
      repMax: 1,
      restSecondsDefault: 60,
      weightJumpDefault: 0,
      createdAt: Date.now(),
    });
  }, { exerciseId: distanceExerciseId, trackId: oldTrackId });

  const editor = await createTemplate(page, `${runId} Conditioning Template`);
  await editor.getByLabel("Track intent").selectOption("conditioning");
  await editor.getByPlaceholder(/Search exercises/i).fill(repsExerciseName);
  await editor.getByRole("button", { name: "Advanced" }).click();
  await expect(editor.getByLabel("Tracking mode")).toHaveValue("timeSeconds");
  await expect(editor.getByLabel("Tracking mode").locator('option[value="weightedReps"]')).toHaveCount(0);
  await addFromQuickAdd(editor);

  await editor.getByPlaceholder(/Search exercises/i).fill(distanceExerciseName);
  const modeSelect = editor.getByLabel("Tracking mode");
  await expect(modeSelect.locator('option[value="weightedReps"]')).toHaveCount(1);
  await expect(modeSelect).toHaveValue("timeSeconds");
  await modeSelect.selectOption("weightedReps");
  await addFromQuickAdd(editor);

  const result = await page.evaluate(async ({ exerciseId, oldTrackId }) => {
    const db = (window as any).__db;
    const exercise = await db.exercises.get(exerciseId);
    const tracks = await db.tracks.where("exerciseId").equals(exerciseId).toArray();
    return { exercise, tracks, oldTrack: await db.tracks.get(oldTrackId) };
  }, { exerciseId: distanceExerciseId, oldTrackId });
  const created = result.tracks.find((track: any) => track.trackingMode === "weightedReps");
  expect(result.exercise.metricMode).toBe("distance");
  expect(created).toMatchObject({
    trackType: "conditioning",
    trackingMode: "weightedReps",
    warmupSetsDefault: 0,
    workingSetsDefault: 1,
    repMin: 1,
    repMax: 1,
    restSecondsDefault: 60,
    rirTargetMin: undefined,
    rirTargetMax: undefined,
  });
  expect(isPrescriptionMeasurementCompatible(created, "distance", "startingLoad")).toBe(true);
  expect(isPrescriptionMeasurementCompatible(created, "distance", "distanceMin")).toBe(true);
  expect(isPrescriptionMeasurementCompatible(created, "distance", "rirMin")).toBe(false);
  expect(result.oldTrack).toMatchObject({ id: oldTrackId, trackType: "conditioning", trackingMode: "timeSeconds" });
});
