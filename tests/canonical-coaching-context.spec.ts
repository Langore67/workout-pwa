import { expect, test } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5173";

async function clean(page: import("@playwright/test").Page) {
  await resetDexieDb(page);
  await page.evaluate(() => localStorage.removeItem("workout_pwa_profile_v1"));
}

test("legacy values remain evidence and do not automatically configure canonical goals", async ({ page }) => {
  await clean(page);
  const result = await page.evaluate(async () => {
    localStorage.setItem("workout_pwa_profile_v1", JSON.stringify({ primaryGoal: "Fat Loss + Strength", targetWeightLb: "167" }));
    const { resolveCanonicalCoachingContext } = await import("/src/profile/coachingContext.ts");
    return resolveCanonicalCoachingContext(Date.parse("2026-12-30T12:00:00"));
  });
  expect(result.configurationSource).toBe("missing");
  expect(result.configuration.primaryObjective.lifecycle).toBe("unconfigured");
  expect(result.configuration.individualGoals.targetWeightLb.lifecycle).toBe("unconfigured");
  expect(result.legacyEvidence).toMatchObject({ primaryObjective: "Fat Loss + Strength", individualGoals: { targetWeightLb: 167 } });
});

test("retired goals are authoritative over conflicting legacy values after reload", async ({ page }) => {
  await clean(page);
  const values = await page.evaluate(async () => {
    localStorage.setItem("workout_pwa_profile_v1", JSON.stringify({ primaryGoal: "Old Strength Target", targetWeightLb: "185" }));
    const { db } = await import("/src/db.ts");
    await db.app_meta.put({ key: "profile.goals.v1", valueJson: JSON.stringify({ targetWeightLb: 181 }), updatedAt: 1 });
    const context = await import("/src/profile/coachingContext.ts");
    const configuration = context.emptyCanonicalGoalConfiguration();
    configuration.primaryObjective = { lifecycle: "active", value: "Maximal Strength" };
    configuration.bodyCompositionStrategy = { lifecycle: "active", value: "Maintain" };
    configuration.individualGoals.targetWeightLb = { lifecycle: "retired", value: 167 };
    await context.setCanonicalGoalConfiguration(configuration);
    const beforeReload = await context.resolveCanonicalCoachingContext(Date.parse("2026-12-30T12:00:00"));
    await db.close();
    const reloaded = await import("/src/db.ts");
    await reloaded.db.open();
    const afterReload = await context.resolveCanonicalCoachingContext(Date.parse("2026-12-30T12:00:00"));
    return { before: beforeReload, after: afterReload };
  });
  expect(values.before.configurationSource).toBe("canonical");
  expect(values.after.configuration.primaryObjective).toEqual({ lifecycle: "active", value: "Maximal Strength" });
  expect(values.after.configuration.bodyCompositionStrategy).toEqual({ lifecycle: "active", value: "Maintain" });
  expect(values.after.configuration.individualGoals.targetWeightLb).toEqual({ lifecycle: "retired", value: 167 });
  expect(values.after.legacyEvidence.individualGoals.targetWeightLb).toBe(185);
  const legacyConsumer = await page.evaluate(async () => (await import("/src/profile/profileGoals.ts")).getProfileGoals());
  expect(legacyConsumer.targetWeightLb).toBeUndefined();
});

test("invalid canonical configuration fails closed and lifecycle transitions retain historical values", async ({ page }) => {
  await clean(page);
  const result = await page.evaluate(async () => {
    const { db } = await import("/src/db.ts");
    const context = await import("/src/profile/coachingContext.ts");
    localStorage.setItem("workout_pwa_profile_v1", JSON.stringify({ targetWeightLb: "185" }));
    await db.app_meta.put({ key: "profile.goals.v1", valueJson: JSON.stringify({ targetWeightLb: 181 }), updatedAt: 1 });
    await db.app_meta.put({ key: context.COACHING_CONTEXT_META_KEY, valueJson: "{broken", updatedAt: 2 });
    const invalid = await context.resolveCanonicalCoachingContext();
    const config = context.emptyCanonicalGoalConfiguration();
    config.individualGoals.targetWeightLb = { lifecycle: "retired", value: 167 };
    await context.setCanonicalGoalConfiguration(config);
    config.individualGoals.targetWeightLb = { lifecycle: "achieved", value: 167 };
    await context.setCanonicalGoalConfiguration(config);
    config.individualGoals.targetWeightLb = { lifecycle: "unconfigured", value: 167 };
    await context.setCanonicalGoalConfiguration(config);
    return { invalid, transitioned: await context.getCanonicalGoalConfiguration() };
  });
  expect(result.invalid.configurationSource).toBe("invalid");
  expect(result.invalid.missingEvidence).toContain("canonical goal configuration is invalid; legacy values were not applied");
  expect(result.transitioned.configuration.individualGoals.targetWeightLb).toEqual({ lifecycle: "unconfigured", value: 167 });
});

test("Profile hydration does not restore defaults or legacy values over a retired target", async ({ page }) => {
  await clean(page);
  await page.evaluate(async () => {
    localStorage.setItem("workout_pwa_profile_v1", JSON.stringify({ targetWeightLb: "185", targetBodyFatPct: "17" }));
    const { db } = await import("/src/db.ts");
    await db.app_meta.put({ key: "profile.goals.v1", valueJson: JSON.stringify({ targetWeightLb: 181, targetBodyFatPct: 16 }), updatedAt: 1 });
    const context = await import("/src/profile/coachingContext.ts");
    const config = context.emptyCanonicalGoalConfiguration();
    config.individualGoals.targetWeightLb = { lifecycle: "retired", value: 167 };
    config.individualGoals.targetBodyFatPct = { lifecycle: "achieved", value: 16 };
    await context.setCanonicalGoalConfiguration(config);
  });
  await page.goto(new URL("/profile", BASE_URL).toString(), { waitUntil: "domcontentloaded" });
  const body = page.locator(".card").filter({ hasText: "BODY TARGETS" }).first();
  await expect(body).toContainText("Target Weight");
  await expect(body).not.toContainText("185 lb");
  await expect(body).not.toContainText("167 lb");
  await expect(body).not.toContainText("17%");
  await expect(body).not.toContainText("16%");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(body).not.toContainText("185 lb");
  await expect(body).not.toContainText("181 lb");
});

test("active mesocycle objective resolves independently; draft and absent plans do not", async ({ page }) => {
  await clean(page);
  const result = await page.evaluate(async () => {
    const { resolveActiveMesocycleObjective } = await import("/src/profile/coachingContext.ts");
    const asOf = Date.parse("2026-12-30T12:00:00");
    const base = { id: "p", sourceId: "p", name: "M1", objective: "Muscle Acquisition", startDate: "2026-12-01", endDate: "2027-01-31", currentRevisionId: "r", createdAt: 1, updatedAt: 1, weeks: [] };
    return {
      active: resolveActiveMesocycleObjective([{ ...base, status: "active" } as any], asOf),
      draft: resolveActiveMesocycleObjective([{ ...base, status: "draft" } as any], asOf),
      absent: resolveActiveMesocycleObjective([], asOf),
      ambiguous: resolveActiveMesocycleObjective([{ ...base, id: "p1", status: "active" }, { ...base, id: "p2", status: "active" }] as any, asOf),
    };
  });
  expect(result.active).toMatchObject({ lifecycle: "active", value: "Muscle Acquisition", provenance: { mesocycleId: "p" } });
  expect(result.draft).toEqual({ lifecycle: "unconfigured" });
  expect(result.absent).toEqual({ lifecycle: "unconfigured" });
  expect(result.ambiguous.lifecycle).toBe("unconfigured");
  expect(result.ambiguous.ambiguousCandidates).toHaveLength(2);
});

test("primary objective, active mesocycle objective and body strategy remain independent", async ({ page }) => {
  await clean(page);
  const result = await page.evaluate(async () => {
    const { db } = await import("/src/db.ts");
    const context = await import("/src/profile/coachingContext.ts");
    const configuration = context.emptyCanonicalGoalConfiguration();
    configuration.primaryObjective = { lifecycle: "active", value: "Maximal Strength" };
    configuration.bodyCompositionStrategy = { lifecycle: "active", value: "Maintain" };
    await context.setCanonicalGoalConfiguration(configuration);
    const now = Date.now();
    await db.mesocycles.add({ id: "independent-plan", sourceId: "m1", name: "M1 Muscle Acquisition", objective: "Muscle Acquisition", startDate: "2026-01-01", endDate: "2027-12-31", status: "active", currentRevisionId: "r1", createdAt: now, updatedAt: now, weeks: [] });
    return context.resolveCanonicalCoachingContext(now);
  });
  expect(result.configuration.primaryObjective.value).toBe("Maximal Strength");
  expect(result.activeMesocycleObjective).toMatchObject({ lifecycle: "active", value: "Muscle Acquisition", provenance: { name: "M1 Muscle Acquisition" } });
  expect(result.configuration.bodyCompositionStrategy.value).toBe("Maintain");
});

test("canonical context survives full backup restore and old backups leave it unconfigured", async ({ page }) => {
  await clean(page);
  const result = await page.evaluate(async () => {
    const { db } = await import("/src/db.ts");
    const context = await import("/src/profile/coachingContext.ts");
    const config = context.emptyCanonicalGoalConfiguration();
    config.individualGoals.targetWeightLb = { lifecycle: "retired", value: 167 };
    await context.setCanonicalGoalConfiguration(config);
    const tableRows = await db.app_meta.toArray();
    const syntheticBackup = JSON.stringify({ meta: { app: "WorkOut App", backupVersion: 3 }, tables: { exercises: [], tracks: [], sessions: [], sets: [], app_meta: tableRows } });
    await db.app_meta.clear();
    await (await import("/src/dbBackup.ts")).restoreDbFromJsonText(syntheticBackup);
    const restored = await context.getCanonicalGoalConfiguration();
    await (await import("/src/dbBackup.ts")).restoreDbFromJsonText(JSON.stringify({ meta: { app: "WorkOut App", backupVersion: 3 }, tables: { exercises: [], tracks: [], sessions: [], sets: [], app_meta: [{ key: "profile.goals.v1", valueJson: '{"targetWeightLb":185}', updatedAt: 1 }] } }));
    const afterOlderRestore = await context.getCanonicalGoalConfiguration();
    await db.app_meta.clear();
    await (await import("/src/dbBackup.ts")).restoreDbFromJsonText(JSON.stringify({ meta: { app: "WorkOut App", backupVersion: 3 }, tables: { exercises: [], tracks: [], sessions: [], sets: [], app_meta: [{ key: "profile.goals.v1", valueJson: '{"targetWeightLb":185}', updatedAt: 1 }] } }));
    const legacyOnly = await context.getCanonicalGoalConfiguration();
    return { restored, afterOlderRestore, legacyOnly };
  });
  expect(result.restored.source).toBe("canonical");
  expect(result.restored.configuration.individualGoals.targetWeightLb).toEqual({ lifecycle: "retired", value: 167 });
  expect(result.afterOlderRestore.source).toBe("canonical");
  expect(result.afterOlderRestore.configuration.individualGoals.targetWeightLb).toEqual({ lifecycle: "retired", value: 167 });
  expect(result.legacyOnly.source).toBe("missing");
  expect(result.legacyOnly.configuration.individualGoals.targetWeightLb.lifecycle).toBe("unconfigured");
});

test("Profile exposes explicit canonical lifecycle and save workflow", async ({ page }) => {
  await clean(page);
  await page.goto(new URL("/profile", BASE_URL).toString(), { waitUntil: "domcontentloaded" });
  const card = page.getByLabel("Canonical coaching context");
  await card.getByRole("textbox", { name: "Primary training objective" }).fill("Maximal Strength");
  await card.getByLabel("Primary training objective lifecycle").selectOption("active");
  await card.getByRole("textbox", { name: "Body-composition strategy" }).fill("Maintain");
  await card.getByLabel("Body-composition strategy lifecycle").selectOption("active");
  await card.getByRole("textbox", { name: "Target weight" }).fill("167");
  await card.getByLabel("Target weight lifecycle").selectOption("retired");
  await card.getByRole("button", { name: "Save canonical context" }).click();
  await expect(card.getByRole("status")).toHaveText("Canonical coaching context saved.");
  const stored = await page.evaluate(async () => (await import("/src/profile/coachingContext.ts")).getCanonicalGoalConfiguration());
  expect(stored.configuration.primaryObjective).toEqual({ lifecycle: "active", value: "Maximal Strength" });
  expect(stored.configuration.bodyCompositionStrategy).toEqual({ lifecycle: "active", value: "Maintain" });
  expect(stored.configuration.individualGoals.targetWeightLb).toEqual({ lifecycle: "retired", value: 167 });
});
